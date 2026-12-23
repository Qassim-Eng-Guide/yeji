// Pictures: photos and scans opened on their own, and pictures inside Office files.

import { readPicture } from "./read-picture.js";
import { judge, blocksText } from "./text/quality.js";

/** Size on paper of a picture of a page: a screenshot keeps its pixels, a large photo is an A4 sheet. */
function sizeOf(image) {
  const nominal = Math.max(200, 200 * Math.sqrt((image.width * image.height) / 4.4e6));
  return { width: (image.width * 72) / nominal, height: (image.height * 72) / nominal, dots: nominal / 72 };
}

export async function readImage(image, env) {
  const view = sizeOf(image);
  return readPicture(view, (scale, turn) => image.draw(scale / view.dots, turn), env);
}

/** An image file as a document of one page. */
export async function readImageFile(bytes, type, env, { ocr = "auto", onPage } = {}) {
  const image = await env.openImage(bytes, type), page = { number: 1, width: 0, height: 0, source: "picture", blocks: [], notes: [] };
  try {
    if (ocr !== "never" && env.reader) {
      const read = await readImage(image, env), found = judge(blocksText(read.blocks));
      if (found.letters >= 4 && read.confidence >= 40) Object.assign(page, { source: "ocr", blocks: read.blocks, confidence: read.confidence, width: read.width, height: read.height, rtl: read.rtl, view: read.view });
    }
  } finally { image.close?.(); }
  await onPage?.(1, 1, page);
  return { kind: "image", title: "", total: 1, pages: [page] };
}

const TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", bmp: "image/bmp", webp: "image/webp", jfif: "image/jpeg" };

/**
 * Reads the pictures inside a Word, PowerPoint or Excel file, where screenshots of
 * questions and scanned sheets hide. Logos, icons and photos without words are left as "[صورة]".
 */
export async function readInnerPictures(doc, load, env, { ocr = "auto", signal, onPicture } = {}) {
  const uses = new Map();
  for (const p of doc.pages) for (const b of p.blocks) if (b.kind === "image" && b.file) uses.set(b.file, (uses.get(b.file) || 0) + 1);
  if (ocr === "never" || !env.reader) return;
  const wanted = [];
  for (const p of doc.pages) {
    const own = blocksText(p.blocks).replace(/[^\p{L}\d]/gu, "").length;
    for (const b of p.blocks) {
      if (b.kind !== "image" || !b.file || uses.get(b.file) > 2 || !TYPES[b.file.split(".").pop().toLowerCase()]) continue;
      if (ocr === "always" || b.share > 0.25 || (b.share > 0.07 && own < 400)) wanted.push({ p, b });
    }
  }
  const known = new Map();
  let done = 0;
  for (const { p, b } of wanted) {
    if (signal?.aborted) return;
    if (!known.has(b.file)) known.set(b.file, await words(load(b.file), TYPES[b.file.split(".").pop().toLowerCase()], env));
    const found = known.get(b.file);
    if (found) { b.kind = "picture"; b.blocks = found.blocks; p.read = true; }
    await onPicture?.(++done, wanted.length);
  }
  for (const p of doc.pages) p.blocks = p.blocks.flatMap((b) => (b.kind === "picture" ? [{ kind: "text", text: "[نص من صورة]" }, ...b.blocks.map((x) => ({ ...x, level: 0 }))] : [b]));
}

async function words(bytes, type, env) {
  if (!bytes || bytes.length < 2500) return null;
  let image;
  try { image = await env.openImage(bytes, type); } catch { return null; }
  try {
    if (image.width * image.height < 24000 || Math.min(image.width, image.height) < 40) return null;
    const read = await readImage(image, env), found = judge(blocksText(read.blocks));
    return found.letters >= 12 && read.confidence >= 62 && !found.bad ? read : null;
  } catch { return null; } finally { image.close?.(); }
}
