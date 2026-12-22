// Any file to clean text: finds out what the file is and hands it to the right reader.

import { readPdf } from "./pdf/index.js";
import { Package } from "./office/package.js";
import { readDocx } from "./office/docx.js";
import { readPptx } from "./office/pptx.js";
import { readXlsx } from "./office/xlsx.js";
import { Compound, isCompound } from "./office/cfb.js";
import { readDoc } from "./office/doc.js";
import { readPpt } from "./office/ppt.js";
import { readXls, readBiff } from "./office/xls.js";
import { readOdf } from "./plain/odf.js";
import { readHtml } from "./plain/html.js";
import { decodeText, textBlocks, csvRows, subtitles, readRtf } from "./plain/text.js";
import { readImageFile, readInnerPictures } from "./images.js";
import { child, children, attr, findAll, TooBig } from "./office/xml.js";
import { assemble, toMarkdown } from "./document.js";

/** A problem worth telling the user about. `code` is stable; the message is for people. */
export class FileError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const problem = {
  password: () => new FileError("password", "الملف محمي بكلمة مرور"),
  damaged: (why) => new FileError("damaged", `الملف تالف أو ناقص${why ? ` (${why})` : ""}`),
  unknown: () => new FileError("unknown", "نوع الملف غير مدعوم"),
  empty: () => new FileError("empty", "الملف فارغ"),
  huge: () => new FileError("huge", "الملف أكبر أو أعقد من أن يُقرأ هنا"),
};

const starts = (b, text, at = 0) => [...text].every((c, i) => b[at + i] === c.charCodeAt(0));
const extension = (name) => (/\.([a-z0-9]{1,8})$/i.exec(name || "")?.[1] || "").toLowerCase();

/** What a file really is; its name is only a hint. */
export function kindOf(b, name = "") {
  const ext = extension(name);
  if (starts(b, "%PDF") || String.fromCharCode(...b.subarray(0, 1024)).includes("%PDF-")) return "pdf";
  if (starts(b, "PK\u0003\u0004") || starts(b, "PK\u0005\u0006")) return "zip";
  if (isCompound(b)) return "compound";
  if (starts(b, "\x89PNG")) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (starts(b, "GIF8")) return "image/gif";
  if (starts(b, "RIFF") && starts(b, "WEBP", 8)) return "image/webp";
  if (starts(b, "BM") && ext === "bmp") return "image/bmp";
  if (starts(b, "ftyp", 4) && /^(?:heic|heix|mif1|msf1|avif|hevc)/.test(String.fromCharCode(...b.subarray(8, 12)))) return String.fromCharCode(...b.subarray(8, 12)) === "avif" ? "image/avif" : "image/heic";
  if (starts(b, "II*\0") || starts(b, "MM\0*")) return "image/tiff";
  if (starts(b, "{\\rtf")) return "rtf";
  if (b[0] === 0x09 && (b[1] === 0x08 || b[1] === 0x04 || b[1] === 0x02) && b[2] < 0x20) return "biff";
  const head = b.subarray(0, 3000), odd = head.filter((c) => c < 9 || (c > 13 && c < 32 && c !== 27)).length;
  const wide = (b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff);
  if (odd > 0.02 * head.length && !wide && !(head.filter((c, i) => !c && i & 1).length > 0.3 * (head.length / 2))) return "unknown";
  return "text";
}

/**
 * Reads a file.
 * @param {Uint8Array} bytes
 * @param {string} name file name; only its extension is used
 * @param {object} env from env-node.js or env-browser.js
 * @param {{ocr?:"auto"|"never"|"always", password?:string, pages?:number[], onPage?:Function, signal?:AbortSignal}} options
 * @returns {Promise<{kind:string,title:string,total:number,pages:object[]}>}
 */
export async function readFile(bytes, name, env, options = {}) {
  if (!bytes.length) throw problem.empty();
  const kind = kindOf(bytes, name);
  try {
    if (kind === "pdf") return await readPdf(bytes, env, options);
    if (kind.startsWith("image/")) return ready(await readImageFile(bytes, kind, env, options));
    if (kind === "zip") return await readZip(bytes, name, env, options);
    if (kind === "compound") return readCompound(bytes);
    if (kind === "biff") return ready(readBiff(bytes));
    if (kind === "rtf") return ready(single("rtf", readRtf(bytes)));
    if (kind === "text") return ready(readText(decodeText(bytes), extension(name)));
  } catch (error) {
    if (error instanceof FileError) throw error;
    const why = String(error?.message || error);
    if (/password/i.test(why) || error?.name === "PasswordException") throw problem.password();
    if (error instanceof TooBig || error instanceof RangeError) throw problem.huge(); // too much text, or lists inside lists without end
    throw problem.damaged(why.slice(0, 120));
  }
  throw problem.unknown();
}

const ready = (doc) => ({ ...doc, ...assemble(doc.pages) });
const single = (kind, blocks, extra = {}) => {
  const pages = [];
  for (const b of blocks) {
    const n = b.page || 1;
    if (pages[pages.length - 1]?.number !== n) pages.push({ number: n, source: "text", styled: true, blocks: [], notes: [], width: 0, height: 0 });
    pages[pages.length - 1].blocks.push(b);
  }
  return { kind, title: "", total: pages.length || 1, pages, ...extra };
};

async function readZip(bytes, name, env, options) {
  const pack = new Package(bytes);
  let doc = null;
  if (pack.has("content.xml") && (pack.has("mimetype") || pack.has("META-INF/manifest.xml"))) doc = readOdf(pack);
  else if (pack.has("META-INF/container.xml")) return ready(readEpub(pack));
  else {
    const main = pack.main("");
    if (/^word\//i.test(main) || pack.has("word/document.xml")) doc = readDocx(pack);
    else if (/^ppt\//i.test(main) || pack.has("ppt/presentation.xml")) doc = readPptx(pack);
    else if (/\.bin$/i.test(main)) throw new FileError("unknown", "صيغة xlsb غير مدعومة؛ احفظ الملف بصيغة xlsx");
    else if (/^xl\//i.test(main) || pack.has("xl/workbook.xml")) doc = readXlsx(pack);
  }
  if (doc) {
    await readInnerPictures(doc, (file) => pack.read(file), env, options);
    for (const p of doc.pages) await options.onPage?.(p.number, doc.total, p);
    return ready(doc);
  }
  if (options.nested) throw problem.unknown();
  // A plain zip: read what is inside, one level deep.
  const names = [...pack.names.values()].filter((n) => !/\/$|(?:^|\/)(?:\.|__MACOSX)/.test(n)).sort((a, b) => a.localeCompare(b, "ar", { numeric: true }));
  const pages = [];
  for (const inner of names.slice(0, 200)) {
    if (options.signal?.aborted) break;
    const data = pack.read(inner), label = inner.split("/").pop();
    if (!data?.length || kindOf(data, inner) === "unknown") continue;
    try {
      const got = await readFile(data, inner, env, { ...options, nested: true, onPage: null });
      got.pages.forEach((p) => pages.push({ ...p, number: pages.length + 1, label: got.pages.length > 1 ? `${label} · ${p.label || `ص ${p.number}`}` : label }));
    } catch (error) { pages.push({ number: pages.length + 1, label, source: "unreadable", blocks: [], notes: [error.message], width: 0, height: 0 }); }
    await options.onPage?.(pages.length, names.length, pages[pages.length - 1]);
  }
  if (!pages.length) throw problem.unknown();
  return { kind: "zip", title: "", total: pages.length, pages, repeated: [] };
}

function readCompound(bytes) {
  const file = new Compound(bytes);
  if (file.has("EncryptedPackage")) throw problem.password();
  if (file.has("WordDocument")) return ready(readDoc(file));
  if (file.has("PowerPoint Document")) return ready(readPpt(file));
  if (file.has("Workbook") || file.has("Book")) return ready(readXls(file));
  throw problem.unknown();
}

function readEpub(pack) {
  const main = attr(findAll(pack.xml("META-INF/container.xml"), "rootfile")[0], "full-path"), book = child(pack.xml(main), "package");
  const dir = main.slice(0, main.lastIndexOf("/") + 1), items = new Map(children(child(book, "manifest"), "item").map((i) => [attr(i, "id"), i]));
  const title = findAll(child(book, "metadata") || { kids: [] }, "title")[0]?.kids.join("") || "", pages = [];
  for (const ref of children(child(book, "spine"), "itemref")) {
    const item = items.get(attr(ref, "idref")), text = item && pack.text(dir + decodeURIComponent(attr(item, "href")).split("#")[0]);
    if (!text) continue;
    const { blocks } = readHtml(text);
    if (blocks.length) pages.push({ number: pages.length + 1, label: `جزء ${pages.length + 1}`, source: "text", styled: true, blocks, notes: [], width: 0, height: 0 });
  }
  return { kind: "epub", title, total: pages.length, pages };
}

function readText(text, ext) {
  if (/^(?:csv|tsv|tab)$/.test(ext)) { const rows = csvRows(text); return single(ext, rows.length ? [rows[0].length > 1 ? { kind: "table", rows } : { kind: "text", text: rows.map((r) => r[0]).join("\n") }] : []); }
  if (/^(?:srt|vtt|ass)$/.test(ext) || /^WEBVTT|^\s*\d+\s*\n\d\d:\d\d:\d\d[,.]\d+ -->/.test(text)) return single("subtitles", subtitles(text));
  if (/^(?:html?|xhtml|mht|mhtml|xls|doc)$/.test(ext) || /^\s*(?:<!doctype html|<html|<\?xml[^>]*>\s*<html)/i.test(text)) { const h = readHtml(text); return single("html", h.blocks, { title: h.title }); }
  const code = /^(?:md|markdown|json|js|ts|py|java|c|h|cpp|cs|m|css|xml|yaml|yml|tex|sql|sh|ini|log|r|php|go|rs|kt|swift)$/.test(ext);
  if (code) return single(ext === "markdown" ? "md" : ext, [{ kind: "text", text: text.replace(/\r\n?/g, "\n").replace(/^\ufeff/, "").replace(/\s+$/, "") }]);
  return single("txt", textBlocks(text));
}

export { toMarkdown };
