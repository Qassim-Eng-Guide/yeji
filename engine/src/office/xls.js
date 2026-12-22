// Excel 97–2003 files (.xls) to one page for each sheet.

import { show } from "./number.js";
import { sheetBlocks } from "./sheet.js";

const ERRORS = { 0: "#NULL!", 7: "#DIV/0!", 15: "#VALUE!", 23: "#REF!", 29: "#NAME?", 36: "#NUM!", 42: "#N/A" };
const WIDE = new TextDecoder("utf-16le");

export function readXls(file) {
  const b = file.stream("Workbook") || file.stream("Book");
  if (!b) throw new Error("not an Excel workbook");
  return readBiff(b);
}

export function readBiff(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), records = [];
  for (let p = 0; p + 4 <= b.length; ) { const type = v.getUint16(p, true), size = v.getUint16(p + 2, true); records.push({ type, at: p, from: p + 4, to: Math.min(b.length, p + 4 + size) }); p += 4 + size; }
  const modern = records[0]?.type === 0x809 && v.getUint16(records[0].from, true) >= 0x600;
  let narrow = new TextDecoder("windows-1252"), from1904 = false;
  const sheets = [], shared = [], formats = new Map(), looks = [], u16 = (p) => v.getUint16(p, true);

  /** A string whose letters may take one byte or two. */
  const string = (p, wide) => {
    const n = wide ? u16(p) : b[p];
    p += wide ? 2 : 1;
    if (!modern) return narrow.decode(b.subarray(p, p + n));
    const flags = b[p++], rich = flags & 8 ? u16(p) : 0;
    p += (flags & 8 ? 2 : 0) + (flags & 4 ? 4 : 0);
    return flags & 1 ? WIDE.decode(b.subarray(p, p + 2 * n)) : String.fromCharCode(...b.subarray(p, p + n));
  };

  const sst = (i) => {
    // The table runs over several records; a string may break anywhere.
    const parts = [records[i]];
    while (records[i + parts.length]?.type === 0x3c) parts.push(records[i + parts.length]);
    let k = 0, p = parts[0].from + 8;
    const many = v.getUint32(parts[0].from + 4, true);
    const next = () => { k++; if (parts[k]) p = parts[k].from; return !!parts[k]; };
    const skip = (n) => { while (n > 0 && parts[k]) { const room = parts[k].to - p; if (n <= room) { p += n; return; } n -= room; if (!next()) return; } };
    for (let s = 0; s < many && parts[k]; s++) {
      if (p >= parts[k].to && !next()) break;
      let n = u16(p), flags = b[p + 2];
      p += 3;
      const rich = flags & 8 ? u16(p) : 0;
      if (flags & 8) p += 2;
      const extra = flags & 4 ? v.getUint32(p, true) : 0;
      if (flags & 4) p += 4;
      let text = "";
      while (n > 0 && parts[k]) {
        const step = flags & 1 ? 2 : 1, take = Math.min(n, Math.floor((parts[k].to - p) / step));
        const bytes = b.subarray(p, p + take * step);
        text += step === 2 ? WIDE.decode(bytes) : Array.from(bytes, (c) => String.fromCharCode(c)).join("");
        p += take * step;
        n -= take;
        if (n > 0) { if (!next()) break; flags = (flags & ~1) | (b[p++] & 1); }
      }
      skip(4 * rich + extra);
      shared.push(text);
    }
  };

  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    if (r.type === 0x2f) throw new Error("password");
    if (r.type === 0x42) { const page = u16(r.from); try { narrow = new TextDecoder(page === 1200 || page === 32769 ? "windows-1252" : `windows-${page}`); } catch { /* keep the usual one */ } }
    else if (r.type === 0x22) from1904 = u16(r.from) === 1;
    else if (r.type === 0x85) sheets.push({ at: v.getUint32(r.from, true), hidden: (b[r.from + 4] & 3) !== 0, kind: b[r.from + 5], name: string(r.from + 6, false) });
    else if (r.type === 0xfc) sst(i);
    else if (r.type === 0x41e) formats.set(u16(r.from), string(r.from + 2, modern));
    else if (r.type === 0xe0) looks.push(u16(r.from + 2));
    else if (r.type === 0x0a && sheets.length) break;
  }
  const real = (raw) => { let n; if (raw & 2) n = raw >> 2; else { const t = new DataView(new ArrayBuffer(8)); t.setUint32(4, raw & ~3, true); n = t.getFloat64(0, true); } return raw & 1 ? n / 100 : n; };
  const byPlace = new Map(records.map((r, i) => [r.at, i]));
  if (!sheets.length) sheets.push({ at: 0, name: "1", kind: 0 });

  const pages = sheets.filter((s) => s.kind !== 6).map((s, number) => {
    const rows = new Map(), merges = [];
    const put = (r, c, look, text) => { if (text === "" || text === undefined) return; if (!rows.has(r)) rows.set(r, new Map()); rows.get(r).set(c, String(text).trim()); };
    const value = (n, look) => { const f = looks[look] ?? 0; return show(n, formats.get(f) ?? f, from1904); };
    let deep = 0, waiting = null;
    for (let i = byPlace.get(s.at) ?? 0; i < records.length; i++) {
      const r = records[i], p = r.from;
      if (r.type === 0x809) { deep++; continue; }
      if (r.type === 0x0a) { if (--deep <= 0) break; continue; }
      if (deep > 1) continue; // a chart inside the sheet
      const row = r.to - p >= 6 ? u16(p) : 0, col = r.to - p >= 6 ? u16(p + 2) : 0, look = r.to - p >= 6 ? u16(p + 4) : 0;
      switch (r.type) {
        case 0xfd: put(row, col, look, shared[v.getUint32(p + 6, true)]); break;
        case 0x204: case 0xd6: put(row, col, look, string(p + 6, true)); break;
        case 0x203: put(row, col, look, value(v.getFloat64(p + 6, true), look)); break;
        case 0x27e: put(row, col, look, value(real(v.getInt32(p + 6, true)), look)); break;
        case 0xbd: for (let q = p + 4, c = col; q + 6 <= r.to - 2; q += 6, c++) put(row, c, 0, value(real(v.getInt32(q + 2, true)), u16(q))); break;
        case 0x205: put(row, col, look, b[p + 7] ? ERRORS[b[p + 6]] || "#ERR" : b[p + 6] ? "TRUE" : "FALSE"); break;
        case 0x06: case 0x406:
          if (u16(p + 12) !== 0xffff) put(row, col, look, value(v.getFloat64(p + 6, true), look));
          else if (b[p + 6] === 0) waiting = [row, col, look];
          else if (b[p + 6] === 1) put(row, col, look, b[p + 8] ? "TRUE" : "FALSE");
          else if (b[p + 6] === 2) put(row, col, look, ERRORS[b[p + 8]] || "#ERR");
          break;
        case 0x207: if (waiting) { put(...waiting, string(p, true)); waiting = null; } break;
        case 0xe5: for (let k = 0, q = p + 2; k < u16(p) && q + 8 <= r.to; k++, q += 8) merges.push({ r0: u16(q), r1: u16(q + 2), c0: u16(q + 4), c1: u16(q + 6) }); break;
        default: break;
      }
    }
    const blocks = sheetBlocks({ rows, merges });
    return { number: number + 1, label: `ورقة: ${s.name}${s.hidden ? " (مخفية)" : ""}`, source: blocks.length ? "text" : "empty", styled: true, blocks, notes: [], width: 0, height: 0 };
  });
  return { kind: "xls", title: "", total: pages.length, pages, unit: "sheet" };
}
