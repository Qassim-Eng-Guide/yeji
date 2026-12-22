// Word 97–2003 files (.doc) to pages of blocks.

import { Lists } from "./docx.js";
import { cellOf, trimRows } from "./table.js";
import { most } from "../layout/geometry.js";
import { symbolOf } from "../text/symbols.js";
import { OPTION, tidy } from "../text/arabic.js";

const FORMATS = { 0: "decimal", 1: "upperRoman", 2: "lowerRoman", 3: "upperLetter", 4: "lowerLetter", 5: "ordinal", 22: "decimalZero", 23: "bullet", 45: "hebrew1", 46: "arabicAlpha", 47: "hebrew2", 48: "arabicAbjad", 255: "none" };
const CHOICES = /(?:\t|[ \u00a0]{2,})\s*(?=(?:✓\s*)?(?:[أ-ي]|[A-Ha-h])[).\-–(](?:\s|(?=[\u0621-\u064a])))/u;
// 8-bit pieces are Windows-1252 whatever the language of the text.
const LATIN = new TextDecoder("windows-1252"), WIDE = new TextDecoder("utf-16le");

/** Property changes packed one after another. */
function* properties(b, from, to) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let i = from; i + 2 <= to; ) {
    const op = v.getUint16(i, true), kind = op >> 13;
    i += 2;
    let size = [1, 1, 2, 4, 2, 2, 0, 3][kind];
    if (kind === 6) { size = op === 0xd608 ? v.getUint16(i, true) + 1 : b[i] + 1; }
    if (i + size > to + 1) return;
    yield [op, i, v];
    i += size;
  }
}

export function readDoc(file) {
  const main = file.stream("WordDocument");
  if (!main) throw new Error("not a Word document");
  const v = new DataView(main.buffer, main.byteOffset, main.byteLength), flags = v.getUint16(0x0a, true);
  if (flags & 0x0100) throw new Error("password");
  const version = v.getUint16(2, true);
  if (version < 0xc1) return old(main, v);
  const table = file.stream(flags & 0x0200 ? "1Table" : "0Table") || file.stream("1Table") || file.stream("0Table");
  const t = new DataView(table.buffer, table.byteOffset, table.byteLength);
  const count = (at) => v.getInt32(at, true);
  const lengths = { text: count(0x4c), notes: count(0x50), heads: count(0x54), macro: count(0x58), comments: count(0x5c), ends: count(0x60), boxes: count(0x64) };

  // Text is stored in pieces, in the order of the last edits.
  const pieces = [];
  let at = v.getUint32(0x1a2, true);
  const end = at + v.getUint32(0x1a6, true);
  while (at < end && table[at] === 1) at += 3 + t.getUint16(at + 1, true);
  if (table[at] === 2) {
    const size = t.getUint32(at + 1, true), n = (size - 4) / 12, start = at + 5;
    for (let i = 0; i < n; i++) {
      const cp0 = t.getUint32(start + 4 * i, true), cp1 = t.getUint32(start + 4 * i + 4, true), fc = t.getUint32(start + 4 * (n + 1) + 8 * i + 2, true);
      const narrow = !!(fc & 0x40000000), from = narrow ? (fc & 0x3fffffff) / 2 : fc;
      pieces.push({ cp0, cp1, from, step: narrow ? 1 : 2, text: narrow ? LATIN.decode(main.subarray(from, from + cp1 - cp0)) : WIDE.decode(main.subarray(from, from + 2 * (cp1 - cp0))) });
    }
  }
  const all = pieces.map((p) => p.text).join("");
  let piece = null;
  const placeOf = (cp) => {
    if (!piece || cp < piece.cp0 || cp >= piece.cp1) piece = pieces.find((x) => cp >= x.cp0 && cp < x.cp1) || null;
    return piece ? piece.from + (cp - piece.cp0) * piece.step : -1;
  };

  // Runs of equal properties, by position in the file.
  const runs = (offset, read) => {
    const out = [], from = v.getUint32(offset, true), size = v.getUint32(offset + 4, true), n = (size - 4) / 8;
    for (let i = 0; i < n; i++) {
      const page = (t.getUint32(from + 4 * (n + 1) + 4 * i, true) & 0x3fffff) * 512;
      if (page + 512 > main.length) continue;
      const many = main[page + 511];
      for (let k = 0; k < many; k++) out.push({ from: v.getUint32(page + 4 * k, true), to: v.getUint32(page + 4 * k + 4, true), ...read(page, many, k) });
    }
    return out.sort((a, b) => a.from - b.from);
  };
  const seek = (list, fc) => { let lo = 0, hi = list.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (fc < list[m].from) hi = m - 1; else if (fc >= list[m].to) lo = m + 1; else return list[m]; } return null; };
  const paraProps = (b, from, to) => {
    const out = {};
    for (const [op, i, w] of properties(b, from, to)) {
      if (op === 0x2416) out.cell = b[i] === 1; else if (op === 0x2417) out.rowEnd = b[i] === 1;
      else if (op === 0x260a) out.ilvl = b[i]; else if (op === 0x460b) out.numId = w.getInt16(i, true);
      else if (op === 0x2640) out.outline = b[i]; else if (op === 0x6649) out.depth = w.getInt32(i, true);
      else if (op === 0x244b) out.innerCell = b[i] === 1; else if (op === 0x244c) out.innerRow = b[i] === 1; else if (op === 0x2407) out.newPage = b[i] === 1;
    }
    return out;
  };
  const paras = runs(0x102, (page, many, k) => {
    const o = main[page + 4 * (many + 1) + 13 * k] * 2;
    if (!o) return { style: 0 };
    let p = page + o, size = main[p] ? 2 * main[p] - 1 : 2 * main[p + 1];
    p += main[p] ? 1 : 2;
    return { style: v.getUint16(p, true), ...paraProps(main, p + 2, p + size) };
  });
  const chars = runs(0xfa, (page, many, k) => {
    const o = main[page + 4 * (many + 1) + k] * 2, out = {};
    if (!o) return out;
    const p = page + o;
    for (const [op, i, w] of properties(main, p + 1, p + 1 + main[p])) {
      if (op === 0x083c) out.hidden = main[i] === 1; else if (op === 0x0800) out.deleted = main[i] === 1;
      else if (op === 0x0835) out.bold = main[i] === 1; else if (op === 0x085c) out.boldCs = main[i] === 1;
      else if (op === 0x4a43) out.size = w.getUint16(i, true) / 2; else if (op === 0x4a61) out.sizeCs = w.getUint16(i, true) / 2;
      else if (op === 0x6a09) out.symbol = w.getUint16(i + 2, true);
    }
    return out;
  });
  const styles = readStyles(table, t, v, paraProps), lists = readLists(table, t, v);

  const ctx = { page: 1, headings: 0 };
  const out = [], tables = [];
  const emit = (b) => (tables.length ? tables[tables.length - 1].cell : out).push({ ...b, page: ctx.page });
  const readRange = (first, last) => {
    const from = Math.max(0, first), to = Math.min(last, all.length); // a damaged file may promise billions of letters
    let start = from;
    for (let cp = from; cp < to; cp++) {
      const c = all.charCodeAt(cp);
      if (c !== 13 && c !== 7 && c !== 12) continue;
      const p = seek(paras, placeOf(cp)) || { style: 0 }, look = { ...styles.get(p.style), ...p };
      const depth = look.cell || c === 7 ? Math.min(20, look.depth || 1) : 0; // a damaged file may say millions
      while (tables.length > depth) closeTable(tables, emit);
      while (tables.length < depth) tables.push({ rows: [], row: [], cell: [] });
      const top = tables[tables.length - 1];
      if (look.rowEnd || look.innerRow) { if (top?.row.length) top.rows.push(top.row); if (top) { top.row = []; top.cell = []; } start = cp + 1; continue; }
      paragraph(start, cp, look, c === 12);
      if (top && (c === 7 || look.innerCell)) { top.row.push(top.cell); top.cell = []; }
      start = cp + 1;
    }
    while (tables.length) closeTable(tables, emit);
  };
  const paragraph = (from, to, look, breaks) => {
    let text = "", bold = 0, n = 0, code = 0;
    const sizes = new Map(), fields = [];
    let run = null, pictures = 0;
    for (let cp = from; cp < to; cp++) {
      const c = all[cp], x = all.charCodeAt(cp);
      if (x === 0x13) { fields.push(true); code++; continue; }
      if (x === 0x14) { if (fields.pop()) code--; fields.push(false); continue; }
      if (x === 0x15) { if (fields.pop()) code--; continue; }
      if (code > 0) continue;
      const fc = placeOf(cp);
      if (!run || fc < run.from || fc >= run.to) run = seek(chars, fc) || { from: fc, to: fc + 1 };
      if (run.hidden || run.deleted) continue;
      if (run.symbol) { text += symbolOf(String.fromCharCode(run.symbol)) ?? ""; continue; }
      if (x < 32) { if (x === 9) text += "\t"; else if (x === 11 || x === 14) text += "\n"; else if (x === 30) text += "-"; else if (x === 1 || x === 8) pictures++; continue; }
      const s = symbolOf(c) ?? c;
      text += s;
      n++;
      const rtl = x >= 0x590 && x < 0x800, size = (rtl ? run.sizeCs ?? run.size : run.size) || 12;
      sizes.set(size, (sizes.get(size) || 0) + 1);
      if (rtl ? run.boldCs ?? run.bold : run.bold) bold++;
    }
    const number = look.numId > 0 && lists ? lists.next(String(look.numId), look.ilvl ?? 0, null) : null;
    const size = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] || 12;
    const parts = text.split(CHOICES);
    parts.forEach((part, i) => {
      let s = tidy(part.replace(/\t+/g, " ").replace(/ *\n */g, "\n")).replace(/^\n+|\n+$/g, "");
      if (!s) return;
      const label = i === 0 ? number?.text || "" : "";
      const level = look.outline !== undefined && look.outline < 9 && parts.length === 1 && s.length < 200 && /\p{L}/u.test(s) ? Math.min(6, look.outline + 1) : 0;
      if (level) ctx.headings++;
      if (label) s = `${"  ".repeat(number.bullet ? Math.min(8, number.ilvl) : 0)}${label} ${s}`;
      emit({ kind: "text", text: s, size, bold: bold > 0.6 * n, count: Math.ceil(s.length / 90), item: !!label || parts.length > 1, level });
    });
    if (pictures) emit({ kind: "image" });
    if (breaks && !tables.length) ctx.page++;
  };
  readRange(0, Math.min(lengths.text, all.length));
  const first = lengths.text + lengths.notes + lengths.heads + lengths.macro + lengths.comments + lengths.ends;
  readRange(lengths.text, lengths.text + lengths.notes); // footnotes
  readRange(first - lengths.ends, first); // endnotes
  readRange(first, first + lengths.boxes); // text boxes
  return finish(out, ctx);
}

function closeTable(tables, emit) {
  const t = tables.pop();
  if (t.row.length) t.rows.push(t.row);
  if (t.cell.length) t.rows.push([t.cell]);
  const cells = t.rows.flat().filter((c) => c.some((b) => b.kind !== "image")), choices = cells.filter((c) => c[0].text && OPTION.test(`${c[0].text} `)).length;
  const wide = most(t.rows, (r) => r.filter((c) => c.length).length);
  if (wide < 2 || (choices > 1 && choices >= 0.35 * cells.length) || (cells.length <= 4 && cells.some((c) => c.length > 9))) { for (const c of t.rows.flat()) for (const b of c) emit(b); return; }
  const rows = trimRows(t.rows.map((r) => r.map((c) => c.map(cellOf).filter(Boolean).join("<br>"))));
  if (rows.length) emit({ kind: "table", rows });
}

function finish(out, ctx) {
  const pages = [];
  for (const b of out) {
    let p = pages[pages.length - 1];
    if (!p || p.number !== b.page) pages.push((p = { number: b.page, source: "text", styled: ctx.headings > 0, blocks: [], notes: [], width: 0, height: 0 }));
    p.blocks.push(b);
  }
  return { kind: "doc", title: "", total: ctx.page, pages };
}

/** Styles that carry a numbering or an outline level. */
function readStyles(b, t, v, paraProps) {
  const out = new Map(), from = v.getUint32(0xa2, true), size = v.getUint32(0xa6, true);
  if (!size) return out;
  const info = t.getUint16(from, true), many = t.getUint16(from + 2, true), base = t.getUint16(from + 4, true);
  let at = from + 2 + info;
  const parents = new Map();
  for (let i = 0; i < many && at + 2 <= from + size; i++) {
    const length = t.getUint16(at, true), p = at + 2;
    at = p + length;
    if (!length) continue;
    const kind = t.getUint16(p, true) & 0xfff, type = t.getUint16(p + 2, true) & 15, parent = t.getUint16(p + 2, true) >> 4;
    if (type !== 1) continue;
    let q = p + base;
    const letters = t.getUint16(q, true);
    q += 2 + 2 * (letters + 1);
    if ((q - p) % 2) q++;
    const props = {};
    if (q + 4 <= at) { const n = t.getUint16(q, true); if (n >= 2 && q + 2 + n <= at) Object.assign(props, paraProps(b, q + 4, q + 2 + n)); }
    if (kind >= 1 && kind <= 9) props.outline = kind - 1;
    else if (kind === 62) props.outline = 0;
    delete props.cell; delete props.rowEnd;
    parents.set(i, parent);
    out.set(i, props);
  }
  const full = (i, depth = 0) => (depth > 12 || !out.has(i) ? {} : { ...full(parents.get(i), depth + 1), ...out.get(i) });
  return new Map([...out.keys()].map((i) => [i, full(i)]));
}

function readLists(b, t, v) {
  const at = v.getUint32(0x2e2, true), size = v.getUint32(0x2e6, true), lfo = v.getUint32(0x2ea, true), lfoSize = v.getUint32(0x2ee, true);
  if (!size || !lfoSize) return null;
  try {
    const kinds = new Map(), nums = new Map(), many = t.getUint16(at, true);
    let p = at + size;
    const level = () => {
      const start = t.getInt32(p, true), nfc = b[p + 4], flags = b[p + 5], chp = b[p + 24], pap = b[p + 25];
      p += 28 + pap + chp;
      const n = t.getUint16(p, true);
      let text = "";
      for (let i = 0; i < n; i++) { const c = t.getUint16(p + 2 + 2 * i, true); text += c < 9 ? `%${c + 1}` : String.fromCharCode(c); }
      p += 2 + 2 * n;
      return { start, format: FORMATS[nfc] || "decimal", text, legal: !!(flags & 4), restart: flags & 8 ? "0" : undefined, font: "" };
    };
    const heads = [];
    for (let i = 0; i < many; i++) heads.push({ id: String(t.getInt32(at + 2 + 28 * i, true)), simple: !!(b[at + 2 + 28 * i + 26] & 1) });
    for (const h of heads) { const levels = new Map(); for (let i = 0; i < (h.simple ? 1 : 9); i++) levels.set(i, level()); kinds.set(h.id, levels); }
    const total = t.getUint32(lfo, true);
    const list = [];
    for (let i = 0; i < total; i++) list.push({ kind: String(t.getInt32(lfo + 4 + 16 * i, true)), changes: b[lfo + 4 + 16 * i + 12] });
    p = lfo + 4 + 16 * total;
    list.forEach((l, i) => {
      const over = new Map();
      p += 4;
      for (let k = 0; k < l.changes; k++) {
        const start = t.getInt32(p, true), flags = t.getUint32(p + 4, true);
        p += 8;
        const change = { start: flags & 16 ? String(start) : undefined };
        if (flags & 32) change.level = level();
        over.set(flags & 15, change);
      }
      nums.set(String(i + 1), { kind: l.kind, over });
    });
    return new Lists({ kinds, nums });
  } catch { return null; }
}

/** Word 6 and 95 kept the text as plain bytes, in the code page of its language. */
const PAGES = { 0x01: "windows-1256", 0x29: "windows-1256", 0x20: "windows-1256", 0x19: "windows-1251", 0x22: "windows-1251", 0x23: "windows-1251", 0x02: "windows-1251", 0x2f: "windows-1251", 0x08: "windows-1253", 0x0d: "windows-1255", 0x1f: "windows-1254", 0x15: "windows-1250", 0x05: "windows-1250", 0x0e: "windows-1250", 0x1b: "windows-1250", 0x24: "windows-1250", 0x1a: "windows-1250", 0x18: "windows-1250" };
function old(main, v) {
  const from = v.getUint32(0x18, true), n = v.getUint32(0x34, true), bytes = main.subarray(from, from + (n || main.length));
  const high = bytes.filter((c) => c >= 0xc0), count = (list) => high.filter((c) => list.includes(c)).length;
  let page = main[0x12] === 1 ? "macintosh" : PAGES[v.getUint16(6, true) & 0x3ff] || "windows-1252";
  // The language on file can be wrong. Text that is mostly high letters is not Latin: ask its commonest letters.
  if (high.length > 0.3 * bytes.length) page = count([0xc7, 0xe1, 0xed, 0xe4, 0xe3, 0xca, 0xd1, 0xc9]) > 0.35 * high.length ? "windows-1256" : count([0xee, 0xe5, 0xe0, 0xe8, 0xed, 0xf2, 0xf1, 0xf0]) > 0.35 * high.length ? "windows-1251" : page;
  const text = new TextDecoder(page).decode(bytes).replace(/\x13[^\x14\x15]*\x14?/g, "").replace(/\x15/g, "");
  const out = text.split(/[\r\x07\x0c]/).map((s) => tidy(s.replace(/[\x00-\x08\x0e-\x1f]/g, "").replace(/\x0b/g, "\n"))).filter(Boolean).map((s) => ({ kind: "text", text: s, size: 12, page: 1 }));
  return finish(out, { page: 1, headings: 0 });
}
