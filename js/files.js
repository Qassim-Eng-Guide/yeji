// Files of the reader's device to text and pictures. Nothing leaves the device.

import { readFile, FileError, toMarkdown } from "../engine/src/index.js";
import { readPdf } from "../engine/src/pdf/index.js";

let engine = null;
const load = () => (engine ??= import("../engine/src/env-browser.js").then((m) => ({ ...m, env: m.env() })).catch((e) => { engine = null; throw e; }));
export const warm = () => load().catch(() => {});

const isPdf = async (file) => String.fromCharCode(...new Uint8Array(await file.slice(0, 1024).arrayBuffer())).includes("%PDF-");
const bare = (page) => !page.blocks.some((b) => b.kind !== "image" && (b.text || b.rows));
const plainError = (error) => {
  const why = String(error?.message || error);
  if (error instanceof FileError) return error;
  if (/NotReadable|NotFound/.test(error?.name)) return new FileError("lost", "الملف تغيّر أو انتقل من مكانه. اختره مرة ثانية");
  if (/password/i.test(why) || error?.name === "PasswordException") return new FileError("password", "الملف محمي بكلمة مرور");
  if (/fake worker|imported module|importing a module|failed to fetch|networkerror|load failed/i.test(why)) return new FileError("offline", "ما اكتمل تحميل قارئ الملفات. تأكد من الاتصال ثم حدّث الصفحة");
  if (/invalid pdf|invalidpdf|missing pdf|bad (?:end|xref)|xref/i.test(why)) return new FileError("damaged", "الملف تالف أو ناقص. نزّله مرة ثانية وجرب");
  return new FileError("damaged", `ما قدرت أقرأ الملف (${why.slice(0, 80)})`);
};

/**
 * Slides as text. A PDF is read from the disk piece by piece, and its pictures are left packed.
 * Pages that are only a picture are read as pictures when the file is mostly made of them.
 */
export async function readSlides(file, { onPage, signal, password } = {}) {
  try {
    const { env, openPdf } = await load();
    if (!(await isPdf(file))) return await readFile(new Uint8Array(await file.arrayBuffer()), file.name, env, { onPage, signal });
    const words = { ...env, lanes: 1, openPdf: (data, key) => openPdf(data, key, { maxImageSize: 1 }) }; // the text alone: pictures are not even unpacked
    const doc = await readPdf(file, words, { ocr: "never", onPage, signal, password }), empty = doc.pages.filter(bare).map((p) => p.number);
    if (empty.length > 0.4 * doc.pages.length && !signal?.aborted) {
      const again = await readPdf(file, env, { ocr: "auto", pages: empty, signal, password, onPage: (n, of) => onPage?.(n, of, null, true) }), read = new Map(again.pages.map((p) => [p.number, p]));
      doc.pages = doc.pages.map((p) => read.get(p.number) || p);
    }
    return doc;
  } catch (error) { throw plainError(error); }
}

/** A paper of past questions as text, and whether it had to be read from a picture. */
export async function readPaper(file, { onPage, onPicture, signal, password } = {}) {
  try {
    const { env } = await load();
    const doc = (await isPdf(file)) ? await readPdf(file, env, { ocr: "auto", onPage, signal, password }) : await readFile(new Uint8Array(await file.arrayBuffer()), file.name, env, { ocr: "auto", onPage, onPicture, signal, password });
    return { text: toMarkdown(doc, { marks: false }), photo: doc.pages.some((p) => p.source === "ocr" || p.read) };
  } catch (error) { throw plainError(error); }
}

const LIGHT = { canvasMaxAreaInBytes: 4 * 1600 * 1000 }; // photos larger than any screen are made smaller before they are unpacked

/** Whether a file that was kept can still be read; some browsers lose files that were kept in a private window. */
export const alive = (file) => file.slice(0, 16).arrayBuffer().then((b) => b.byteLength > 0, () => false);

/** Pictures of slides, one at a time: phones have little memory for canvases. */
export class Pictures {
  constructor(files) { this.files = files; this.open = null; this.line = Promise.resolve(); }
  has(slide) { const f = this.files[slide.file]; return !!f?.file && f.pdf && !f.locked && !f.reading; }
  /** The open file. It is opened anew after some slides, which gives back all the memory it took. */
  async doc(file) {
    if (this.open?.file === file && this.open.made++ < 40) return this.open.doc;
    this.close(); const { openPdf } = await load(), { file: data, password } = this.files[file];
    this.open = { file, made: 1, doc: await openPdf(data, password, LIGHT) };
    return this.open.doc;
  }
  /** @returns {Promise<Blob>} */
  of(slide, width = 1360) {
    const job = this.line.then(async () => {
      const { paint } = await load(), doc = await this.doc(slide.file), { page, canvas } = await doc.sound((async () => { const page = await doc.getPage(slide.page); return { page, ...(await paint(page, width / page.getViewport({ scale: 1 }).width)) }; })());
      const blob = await new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error("canvas"))), "image/jpeg", 0.8)), shape = { w: canvas.width, h: canvas.height };
      canvas.width = canvas.height = 0;
      page.cleanup();
      return Object.assign(blob, { shape });
    });
    this.line = job.catch(() => {});
    return job;
  }
  close() { this.open?.doc.close?.(); this.open = null; }
}
