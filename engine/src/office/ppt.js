// PowerPoint 97–2003 files (.ppt) to one page for each slide.

import { tidy, isRtl, isLtr } from "../text/arabic.js";
import { symbolOf } from "../text/symbols.js";
import { arrange } from "./pptx.js";
import { trimRows } from "./table.js";

const WIDE = new TextDecoder("utf-16le"), LATIN = new TextDecoder("windows-1252");

export function readPpt(file) {
  const b = file.stream("PowerPoint Document"), user = file.stream("Current User");
  if (!b) throw new Error("not a PowerPoint file");
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const record = (at) => { const head = v.getUint16(at, true); return { at, open: (head & 15) === 15, instance: head >> 4, type: v.getUint16(at + 2, true), from: at + 8, to: Math.min(b.length, at + 8 + v.getUint32(at + 4, true)) }; };
  const kids = (r) => { const out = []; for (let p = r.from; p + 8 <= r.to; ) { const k = record(p); out.push(k); p = k.to; } return out; };
  const textIn = (r) => (r.type === 4000 ? WIDE.decode(b.subarray(r.from, r.to)) : LATIN.decode(b.subarray(r.from, r.to)));

  // Every save adds a list of where the objects went; the newest wins.
  const place = new Map();
  let doc = 0;
  if (user) {
    const u = new DataView(user.buffer, user.byteOffset, user.byteLength);
    if (u.getUint32(12, true) === 0xf3d1c4df) throw new Error("password");
    for (let at = u.getUint32(16, true), guard = 0; at && at + 28 < b.length && guard < 5000; guard++) {
      const e = record(at);
      if (e.type !== 4085) break;
      doc ||= v.getUint32(e.from + 16, true);
      const dir = record(v.getUint32(e.from + 12, true));
      for (let p = dir.from; p + 4 <= dir.to; ) {
        const head = v.getUint32(p, true), id = head & 0xfffff, n = head >>> 20;
        p += 4;
        for (let i = 0; i < n && p + 4 <= dir.to; i++, p += 4) if (!place.has(id + i)) place.set(id + i, v.getUint32(p, true));
      }
      at = v.getUint32(e.from + 8, true);
    }
  }
  const top = [];
  for (let p = 0; p + 8 <= b.length; ) { const r = record(p); if (r.to <= p) break; top.push(r); p = r.to; }
  const root = place.has(doc) ? record(place.get(doc)) : top.filter((r) => r.type === 1000).pop();
  if (!root) throw new Error("no slides");

  const slides = [];
  const list = kids(root).find((r) => r.type === 4080 && r.instance === 0);
  for (const r of list ? kids(list) : []) {
    if (r.type === 1011) slides.push({ id: v.getUint32(r.from, true), texts: [] });
    else if (slides.length && r.type === 3999) slides[slides.length - 1].texts.push({ kind: v.getUint32(r.from, true), text: "" });
    else if (slides.length && (r.type === 4000 || r.type === 4008)) { const t = slides[slides.length - 1].texts; if (t.length) t[t.length - 1].text = textIn(r); }
  }
  if (!slides.length) for (const r of top.filter((x) => x.type === 1006)) slides.push({ at: r.at, texts: [] });

  const pages = slides.map((s, i) => {
    const page = { number: i + 1, label: `شريحة ${i + 1}`, source: "text", styled: true, blocks: [], notes: [], width: 0, height: 0 };
    const at = s.at ?? place.get(s.id), items = [], used = new Set();
    if (at !== undefined && at + 8 < b.length) {
      const drawing = kids(record(at)).find((r) => r.type === 1036), dg = drawing && kids(drawing).find((r) => r.type === 0xf002);
      for (const g of dg ? kids(dg) : []) if (g.type === 0xf003) shapes(g, s, used, items); else if (g.type === 0xf004) shape(g, s, used, items);
    }
    s.texts.forEach((t, k) => { if (!used.has(k) && t.text.trim()) items.push({ box: null, title: t.kind === 0 || t.kind === 6, blocks: lines(t.text, t.kind) }); });
    page.blocks = arrange(items).flatMap((x) => x.blocks);
    if (!page.blocks.length) page.source = "empty";
    return page;
  });
  return { kind: "ppt", title: "", total: pages.length, pages, unit: "slide" };

  function shapes(group, s, used, items) {
    const mine = [], list = kids(group);
    const isTable = kids(list[0] || group).some((r) => { if (r.type !== 0xf122) return false; for (let p = r.from; p + 6 <= r.to; p += 6) if ((v.getUint16(p, true) & 0x3fff) === 0x39f) return true; return false; });
    for (const k of list) if (k.type === 0xf004) shape(k, s, used, mine); else if (k.type === 0xf003) shapes(k, s, used, mine);
    const grid = mine.length > 3 ? asTable(mine, isTable) : null;
    if (grid) items.push(grid); else items.push(...mine);
  }
  function shape(sp, s, used, items) {
    let box = null, kind = null, text = "", picture = false;
    for (const r of kids(sp)) {
      if (r.type === 0xf010 && r.to - r.from === 8) box = { y0: v.getInt16(r.from, true), x0: v.getInt16(r.from + 2, true), x1: v.getInt16(r.from + 4, true), y1: v.getInt16(r.from + 6, true) };
      else if (r.type === 0xf010 && r.to - r.from >= 16) box = { y0: v.getInt32(r.from, true), x0: v.getInt32(r.from + 4, true), x1: v.getInt32(r.from + 8, true), y1: v.getInt32(r.from + 12, true) };
      else if (r.type === 0xf00f && r.to - r.from >= 16) box = { x0: v.getInt32(r.from, true), y0: v.getInt32(r.from + 4, true), x1: v.getInt32(r.from + 8, true), y1: v.getInt32(r.from + 12, true), child: true };
      else if (r.type === 0xf00a && r.instance === 75) picture = true;
      else if (r.type === 0xf00d) for (const x of kids(r)) {
        if (x.type === 3999) kind = v.getUint32(x.from, true);
        else if (x.type === 3998) { const k = v.getUint32(x.from, true), t = s.texts[k]; if (t) { text = t.text; kind = t.kind; used.add(k); } }
        else if (x.type === 4000 || x.type === 4008) text = textIn(x);
      }
    }
    const blocks = text.trim() ? lines(text, kind) : [];
    if (picture) blocks.push({ kind: "image" });
    if (blocks.length) items.push({ box, title: kind === 0 || kind === 6, blocks });
  }
}

function lines(text, kind) {
  const list = text.replace(/\x0b/g, kind === 0 || kind === 6 ? " " : "\n").split("\r").map((s) => tidy([...s].map((c) => symbolOf(c) ?? c).join("").replace(/[\x00-\x09\x0c-\x1f]/g, " "))).filter(Boolean);
  if (kind === 0 || kind === 6) return list.length ? [{ kind: "text", text: list.join(" "), level: 2 }] : [];
  return list.map((t, i) => ({ kind: "text", text: t, item: i > 0 }));
}

/** Tables were groups of boxes; boxes that fill a grid become a table again. */
function asTable(items, sure) {
  if (items.some((i) => !i.box || i.blocks.some((b) => b.kind !== "text"))) return null;
  const near = (list) => { const out = []; for (const x of [...list].sort((a, b) => a - b)) if (!out.length || x - out[out.length - 1] > 12) out.push(x); return out; };
  const xs = near(items.map((i) => i.box.x0)), ys = near(items.map((i) => i.box.y0));
  if (xs.length < 2 || ys.length < 2 || (!sure && items.length < 0.7 * xs.length * ys.length)) return null;
  const at = (list, x) => list.reduce((best, y, i) => (Math.abs(y - x) < Math.abs(list[best] - x) ? i : best), 0);
  const rows = ys.map(() => xs.map(() => ""));
  let r = 0, l = 0;
  for (const i of items) {
    const y = at(ys, i.box.y0), x = at(xs, i.box.x0), text = i.blocks.map((b) => b.text).join("<br>");
    if (rows[y][x] && !sure) return null;
    rows[y][x] += (rows[y][x] ? " " : "") + text;
    for (const c of text) if (isRtl(c)) r++; else if (isLtr(c)) l++;
  }
  const box = { x0: Math.min(...items.map((i) => i.box.x0)), y0: Math.min(...items.map((i) => i.box.y0)), x1: Math.max(...items.map((i) => i.box.x1)), y1: Math.max(...items.map((i) => i.box.y1)) };
  return { box, title: false, blocks: [{ kind: "table", rows: trimRows(r >= 0.4 * l && r ? rows.map((x) => x.reverse()) : rows) }] };
}
