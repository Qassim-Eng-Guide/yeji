// Pages of blocks to one clean document: headings, repeated headers and footers,
// spelling of the letters, and Markdown.

import { most } from "./layout/geometry.js";
import { usesLookalikes, fixLookalikes, stripMarks, normalize, LIST_ITEM, OPTION, ANSWER } from "./text/arabic.js";

const NUMBER = "[\\d٠-٩۰-۹]{1,4}";
const PAGE_NUMBER = new RegExp(`^[-–—\\s|.()\\[\\]]*(?:صفحة|الصفحة|ص|page|pg|p)?\\.?\\s*:?\\s*${NUMBER}(?:\\s*(?:من|/|of|\\|)\\s*${NUMBER})?[-–—\\s|.()\\[\\]]*$`, "i");
// "السؤال ٥", "الفصل الثاني" and "Chapter 3" are headings whatever their size.
const SECTION = /^(?:السؤال|سؤال|الفصل|الباب|المادة|مادة|القسم|الوحدة|الدرس|المبحث|المطلب|الفرع|الملحق|المحور|Question|Chapter|Section|Article|Unit|Lesson|Part|Appendix)\s+[^\s.،]+(?:\s[^\s.،]+)?\s*:?$/i;

// Numbers and letters written on a drawing: "550", "38% 41%", "A", "B C".
const LABEL = /^(?:(?:[+\-–(]*[\d٠-٩][\d٠-٩.,٫٬%٪)/×-]*|[A-Za-z][\d'′]?|[أ-ي])(?:\s*[|·]?\s+|$))+$/u;

/** Labels scattered over a chart or a figure make one short line. */
function joinLabels(blocks) {
  const out = [];
  for (const b of blocks) {
    const last = out[out.length - 1];
    const label = b.kind === "text" && b.text.length < 60 && LABEL.test(b.text);
    if (label && last?.label) { last.text += ` · ${b.text.replace(/ \| /g, " · ")}`; last.parts = [...(last.parts || []), ...(b.parts || [])]; }
    else out.push(label ? { ...b, label } : b);
  }
  return out;
}

const key = (text) => text.replace(/[\d٠-٩۰-۹]+/g, "#").replace(/\s+/g, " ").trim();
const letters = (text) => (text.match(/\p{L}/gu) || []).length;
const half = (size) => Math.round(size * 2) / 2;
const atEdge = (b, p) => b.y1 < p.height * 0.13 || b.y0 > p.height * 0.87;

/** Text near the edge that returns on many pages: running titles and footers. */
function running(pages) {
  const seen = new Map();
  for (const p of pages) for (const b of p.blocks) {
    if (b.kind !== "text" || !atEdge(b, p)) continue;
    const k = key(b.text);
    if (!seen.has(k)) seen.set(k, new Set());
    seen.get(k).add(p.number);
  }
  const full = pages.filter((p) => p.blocks.length).length;
  return new Set([...seen].filter(([, on]) => on.size >= Math.max(3, 0.34 * full)).map(([k]) => k));
}

/** Sizes clearly larger than the body text, largest first, as heading levels. */
function headingSizes(pages) {
  const weight = new Map(), lengths = new Map();
  let bold = 0, all = 0;
  for (const p of pages) for (const b of p.blocks) {
    if (b.kind !== "text") continue;
    const s = half(b.size);
    weight.set(s, (weight.get(s) || 0) + b.text.length);
    all += b.text.length;
    if (b.bold) bold += b.text.length;
    if (letters(b.text) < 3 || b.text.includes("://")) continue;
    if (!lengths.has(s)) lengths.set(s, []);
    lengths.get(s).push(b.text.length);
  }
  const levels = new Map();
  if (!weight.size) return { levels, body: 0, boldBody: false };
  const body = [...weight].sort((a, b) => b[1] - a[1])[0][0];
  let level = 0, tier = 0;
  for (const s of [...lengths.keys()].sort((a, b) => b - a)) {
    const list = lengths.get(s);
    if (s < body * 1.14 || list.reduce((a, b) => a + b, 0) / list.length > 90) continue;
    if (!tier || s < tier * 0.88) { level = Math.min(4, level + 1); tier = s; } // close sizes share a level
    levels.set(s, level);
  }
  return { levels, body, boldBody: bold > 0.4 * all };
}

function headingLevel(b, { levels, boldBody }, scanned) {
  const t = b.text;
  if (t.length > 160 || b.count > 3 || t.includes("://") || t.includes(" | ") || letters(t) < 3) return 0;
  const deepest = Math.max(0, ...levels.values()), bySize = levels.get(half(b.size)) || 0;
  if (SECTION.test(t)) return bySize || Math.min(4, deepest + 1);
  if (/[.،؛,;]$/.test(t) || (OPTION.test(t) && !bySize) || ANSWER.test(normalize(t))) return 0;
  if (scanned) return t.length < 90 && !/:$/.test(t) ? bySize : 0;
  if (bySize) return bySize;
  if (b.bold && !boldBody && t.length <= 90 && (!LIST_ITEM.test(t) || /^[\d٠-٩]/.test(t))) return Math.min(4, deepest + 1);
  return 0;
}

/**
 * @param {object[]} pages results of the readers, in order. Blocks may carry a `level`
 *   of their own when the file states its headings, as Word files do.
 * @returns {{pages:object[], repeated:string[]}}
 */
export function assemble(pages) {
  const everything = pages.flatMap((p) => p.blocks.map((b) => b.text || (b.rows || []).flat().join(" "))).join("\n");
  const look = usesLookalikes(everything);
  const fix = (t) => (look ? fixLookalikes(t) : t).normalize("NFC");
  for (const p of pages) for (const b of p.blocks) {
    if (b.text) b.text = fix(b.text);
    if (b.rows) b.rows = b.rows.map((r) => r.map(fix));
  }
  const repeated = pages.length >= 3 ? running(pages) : new Set();
  const print = headingSizes(pages.filter((p) => p.source === "text" && !p.styled));
  const scan = headingSizes(pages.filter((p) => p.source === "ocr"));
  // A scan gives rough sizes, so only much larger lines count as headings there.
  for (const s of [...scan.levels.keys()]) if (s < scan.body * 1.4) scan.levels.delete(s);

  const said = new Set();
  const out = pages.map((p) => {
    const blocks = [];
    for (const b of p.blocks) {
      if (b.kind === "image") { blocks.push({ kind: "image" }); continue; }
      if (b.kind !== "text") { blocks.push({ kind: "table", rows: b.rows, rtl: b.rtl, parts: b.parts }); continue; }
      const edge = p.height && atEdge(b, p);
      if (edge && pages.length > 1 && PAGE_NUMBER.test(b.text)) continue;
      const k = key(b.text);
      if (edge && repeated.has(k)) { // say a running title once
        if (!said.has(k)) blocks.push({ kind: "text", text: b.text, parts: b.parts });
        said.add(k);
        continue;
      }
      const level = p.styled ? b.level || 0 : headingLevel(b, p.source === "ocr" ? scan : print, p.source === "ocr");
      if (level) blocks.push({ kind: "heading", level, text: b.text, parts: b.parts });
      else blocks.push({ kind: "text", text: b.text, parts: b.parts, item: b.item || LIST_ITEM.test(b.text) || OPTION.test(b.text) });
    }
    return { ...p, blocks: joinLabels(blocks) };
  });
  return { pages: out, repeated: [...said] };
}

/** A compact pipe table: no padding, because padding costs tokens. */
export function tableText(rows) {
  if (!rows.length) return "";
  const width = most(rows, (r) => r.length);
  const line = (r) => `|${Array.from({ length: width }, (_, i) => (r[i] || "").replace(/\|/g, "\\|").replace(/\n/g, "<br>")).join("|")}|`;
  return [line(rows[0]), `|${"-|".repeat(width)}`, ...rows.slice(1).map(line)].join("\n");
}

export function blockText(b) {
  if (b.kind === "heading") return `${"#".repeat(b.level)} ${b.text}`;
  if (b.kind === "table") return tableText(b.rows);
  return b.kind === "image" ? "[صورة]" : b.text;
}

export function pageMarkdown(page) {
  let out = "", last = null;
  for (const b of page.blocks) {
    const text = blockText(b);
    if (!text || (b.kind === "image" && last?.kind === "image")) continue;
    const near = last && ((last.item && b.item) || (last.kind === "text" && b.item && /[:؟?]$/.test(last.text)));
    out += (last ? (near ? "\n" : "\n\n") : "") + text;
    last = b;
  }
  return out;
}

/** The whole document. Page marks let an assistant name the page; they cost a few tokens each. */
export function toMarkdown(doc, { marks = true, tashkeel = true, images = false } = {}) {
  const parts = [];
  for (const p of doc.pages) {
    const text = pageMarkdown(images ? p : { ...p, blocks: p.blocks.filter((b) => b.kind !== "image") });
    const label = p.label || (doc.pages.length > 1 ? `ص ${p.number}` : "");
    const note = p.source === "unreadable" || p.source === "picture" ? "(صورة أو نص غير مقروء)" : "";
    if (!text && !note) continue;
    parts.push((marks && label ? `[${label}]\n` : "") + [text, note].filter(Boolean).join("\n"));
  }
  const text = parts.join("\n\n");
  return `${tashkeel ? text : stripMarks(text)}\n`;
}
