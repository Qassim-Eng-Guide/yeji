// Files of the reader's device to text and pictures. Nothing leaves the device.

import { readFile, FileError } from "../engine/src/index.js";
import { readPdf } from "../engine/src/pdf/index.js";
import { blockText } from "../engine/src/document.js";
import { TooBig } from "../engine/src/office/xml.js";
import { questionsOf } from "./questions.js";
import { questionsIn } from "./photo.js";
import { cut } from "./cut.js";

let engine = null;
const load = () => (engine ??= import("../engine/src/env-browser.js").then((m) => ({ ...m, env: m.env() })).catch((e) => { engine = null; throw e; }));
export const warm = () => load().catch(() => {});

const isPdf = async (file) => String.fromCharCode(...new Uint8Array(await file.slice(0, 1024).arrayBuffer())).includes("%PDF-");
const bare = (page) => !page.blocks.some((b) => b.kind !== "image" && (b.text || b.rows));
const SAID = {
  offline: "ما اكتمل تحميل قارئ الملفات. تأكد من اتصالك بالإنترنت ثم حدّث الصفحة", lost: "الملف تغيّر أو انتقل من مكانه. اختره مرة ثانية", password: "الملف محمي بكلمة مرور", huge: "الملف أكبر أو أعقد من إن المتصفح يقراه. قسّمه، أو جرب من كمبيوتر",
  damaged: "الملف تالف أو ناقص. نزّله مرة ثانية وجرب", empty: "الملف فاضي", unknown: "هذا النوع من الملفات ما ينقرأ هنا. حوّله PDF وجرب", picture: "المتصفح ما قدر يفتح الصورة. صوّرها من جديد، أو احفظها JPG",
};
/** What went wrong, in the reader's words. `code` tells the page what to offer. */
const plainError = (error) => {
  const why = String(error?.message || error), is = (code) => new FileError(code, SAID[code]);
  if (/fake worker|imported module|importing a module|failed to fetch|networkerror|load failed/i.test(why)) return is("offline");
  if (error instanceof FileError) return is(/الصور/.test(why) ? "picture" : error.code);
  if (/NotReadable|NotFound/.test(error?.name)) return is("lost");
  if (/password/i.test(why) || error?.name === "PasswordException") return is("password");
  if (error instanceof TooBig || error instanceof RangeError) return is("huge");
  if (/invalid pdf|invalidpdf|missing pdf|bad (?:end|xref)|xref/i.test(why)) return is("damaged");
  return new FileError("odd", `ما قدرت أقرأ الملف (${why.slice(0, 80)})`);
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

/** Lines of written pages, and the places on the page that each line of text comes from. */
function written(pages) {
  const lines = [], places = [], put = (text, parts) => { lines.push(text); places.push(parts); };
  for (const p of pages) {
    let last = null; if (lines.length) put("", []);
    for (const b of p.blocks) {
      const text = b.kind === "image" ? "" : blockText(b); if (!text) continue;
      if (last && !((last.item && b.item) || (last.kind === "text" && b.item && /[:؟?]$/.test(last.text)))) put("", []);
      const at = (list) => list.map(({ x0, y0, x1, y1 }) => ({ page: p.number, x0, y0, x1, y1 })), rows = text.split("\n");
      rows.forEach((row, i) => put(row, !b.parts ? [] : b.kind === "table" ? (i === 1 || rows.length !== b.parts.length + 1 ? [] : at([b.parts[i ? i - 1 : 0]])) : i ? [] : at(b.parts)));
      last = b;
    }
  }
  return { text: lines.join("\n"), places };
}

/** The questions of a paper, and the plan by which they can be cut out of its pages. */
export function understand(doc) {
  const questions = [], lines = [], groups = []; let photo = false;
  for (const p of doc.pages) { const kind = !!p.view; if (!groups.length || groups.at(-1).kind !== kind) groups.push({ kind, pages: [] }); groups.at(-1).pages.push(p); }
  for (const { kind, pages } of groups) {
    const { text, places } = written(pages), where = new Map(), list = questionsOf(text, where), first = questions.length;
    if (kind) { // a photo: its numbers cannot be trusted, so the whole page is weighed
      photo = true; let seen = { questions: [], lines: [] }; try { seen = questionsIn(pages); } catch (error) { console.warn(error); } // (their text is still there)
      const usual = [...seen.questions.map((q) => q.options.length)].sort((a, b) => a - b)[seen.questions.length >> 1] || 0;
      if (seen.questions.length >= Math.max(1, 0.5 * list.length)) {
        seen.questions.forEach((q, i) => {
          const size = Math.max(q.options.length ? usual : 0, ...q.options.map((o) => o.k + 1)), options = Array.from({ length: Math.min(6, size) }, (_, k) => q.options.find((o) => o.k === k)?.text || "؟");
          questions.push({ n: q.n, text: q.text, options, right: -1, answer: q.answer || "", photo: true }); for (const l of q.lines) l.q = first + i; q.lines[0].start = true;
        });
        for (const l of seen.lines) lines.push({ page: l.page, x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y1, base: l.base, high: l.high, q: l.q ?? -1, k: -1, start: l.start, words: l.words.map((w) => [w[1], w[2], w[3], w[4], w[5] ?? -1, !!w[6]]) });
        continue;
      }
    }
    if (!kind || list.length) {
      const own = new Map(); // line of text: [question, option]
      list.forEach((q, i) => {
        const w = where.get(q); if (!w) return; if (w.shown) q.shown = true; const begin = w.options[0]?.[0] ?? Infinity, stem = w.options.length && places[begin] && begin === w.from;
        for (let l = w.from; l <= w.to; l++) { const on = w.options.flatMap(([a, b], k) => (l >= a && l <= b ? [k] : [])); own.set(l, [first + i, w.answers.includes(l) ? -2 : on.length === 1 && !stem ? on[0] : -1]); }
      });
      questions.push(...(kind ? list.map((q) => Object.assign(q, { photo: true })) : list));
      const heads = new Set(list.map((q) => where.get(q)?.from)); places.forEach((parts, l) => parts.forEach((p, i) => lines.push({ ...p, base: p.y0 + 0.762 * (p.y1 - p.y0), q: own.get(l)?.[0] ?? -1, k: own.get(l)?.[1] ?? -1, start: !i && heads.has(l) })));
    }
  }
  const plan = doc.pages.map((p) => ({ number: p.number, width: p.view?.width || p.width, height: p.view?.height || p.height, view: p.view, lines: lines.filter((l) => l.page === p.number) })).filter((p) => p.lines.length && p.width);
  return { questions, plan, photo };
}

/** An exam is a sheet of paper: its pictures are cleaned as such. */
const onPaper = (env) => ({ ...env, patient: true, render: (page, scale, turn) => env.render(page, scale, turn, true), openImage: async (...of) => { const image = await env.openImage(...of); return { width: image.width, height: image.height, close: image.close, draw: (scale, turn) => image.draw(scale, turn, true) }; } });

/** A paper of past questions, with every question cut out of its page as it was printed, where it has pages. */
export async function readPaper(file, { onPage, onPicture, onCut, signal, password } = {}) {
  try {
    const env = onPaper((await load()).env), pdf = await isPdf(file), doc = pdf ? await readPdf(file, env, { ocr: "auto", exam: true, onPage, signal, password }) : await readFile(new Uint8Array(await file.arrayBuffer()), file.name, env, { ocr: "auto", onPage, onPicture, signal, password });
    const { questions, plan, photo } = understand(doc), arabic = questions.filter((q) => /[\u0621-\u064a]/.test(q.text)).length * 2 >= questions.length;
    let cuts = []; if (plan.length && !signal?.aborted && (pdf || doc.kind === "image")) try { cuts = await cut({ file, password, pdf }, plan, questions.length, { signal, onCut, rtl: arabic }); } catch (error) { console.warn(error); } // (their words are still there)
    questions.forEach((q, i) => { const c = cuts[i]; if (!c) return; q.cut = i; if (q.right < 0 && !q.answer && c.right >= 0 && c.right < q.options.length) { q.right = c.right; q.answer = q.options[c.right]; } });
    return { questions, cuts, photo: photo || doc.pages.some((p) => p.read) };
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
