// Word files (.docx) to pages of blocks.

import { attr, child, children, find, findAll, isOn, relation, textOf } from "./xml.js";
import { equation } from "./math.js";
import { counter } from "./numbering.js";
import { chartTable, smartArt } from "./drawing.js";
import { cellOf, trimRows, span } from "./table.js";
import { most } from "../layout/geometry.js";
import { isSymbolFont, symbolOf } from "../text/symbols.js";
import { OPTION, isRtl, tidy } from "../text/arabic.js";

const SKIP = new Set(["del", "moveFrom", "pPr", "rPr", "tblPr", "tblGrid", "trPr", "tcPr", "sectPr", "sdtPr", "sdtEndPr", "instrText", "delText", "bookmarkStart", "bookmarkEnd", "proofErr", "commentReference", "annotationRef", "permStart", "permEnd"]);
// Several choices typed on one line, set apart with tabs or spaces.
const CHOICES = /(?:\t|[ \u00a0]{2,})\s*(?=(?:✓\s*)?(?:[أ-ي]|[A-Ha-h])[).\-–(](?:\s|(?=[\u0621-\u064a])))/u;

// ---- styles and lists ----------------------------------------------------------------

/** What a style or a paragraph says about letters: size in points, weight, numbering, outline level. */
function lettersOf(pPr, rPr) {
  const out = {};
  const size = attr(child(rPr, "sz"), "val"), sizeCs = attr(child(rPr, "szCs"), "val");
  if (size) out.size = +size / 2;
  if (sizeCs) out.sizeCs = +sizeCs / 2;
  if (child(rPr, "b")) out.bold = isOn(child(rPr, "b"));
  if (child(rPr, "bCs")) out.boldCs = isOn(child(rPr, "bCs"));
  if (child(rPr, "vanish")) out.hidden = isOn(child(rPr, "vanish"));
  const font = attr(child(rPr, "rFonts"), "ascii");
  if (font) out.font = font;
  const level = attr(child(pPr, "outlineLvl"), "val");
  if (level !== undefined) out.outline = +level;
  const num = child(pPr, "numPr");
  if (num) {
    const id = attr(child(num, "numId"), "val"), lvl = attr(child(num, "ilvl"), "val");
    if (id !== undefined) out.numId = id;
    if (lvl !== undefined) out.ilvl = +lvl;
  }
  if (child(pPr, "pageBreakBefore")) out.newPage = isOn(child(pPr, "pageBreakBefore"));
  return out;
}

function readStyles(tree) {
  const root = child(tree, "styles"), raw = new Map(), ready = new Map();
  const base = lettersOf(null, child(child(child(root, "docDefaults"), "rPrDefault"), "rPr"));
  let usual = null;
  for (const s of children(root, "style")) {
    const id = attr(s, "styleId");
    raw.set(id, s);
    if (attr(s, "type") === "paragraph" && isOn({ at: { val: attr(s, "default") ?? "0" } })) usual = id;
  }
  const get = (id, seen = 0) => {
    if (ready.has(id)) return ready.get(id);
    const s = raw.get(id);
    if (!s) return { ...base };
    const parent = attr(child(s, "basedOn"), "val");
    const own = lettersOf(child(s, "pPr"), child(s, "rPr"));
    const name = (attr(child(s, "name"), "val") || "").toLowerCase();
    const from = parent && seen < 12 ? get(parent, seen + 1) : base;
    const out = { ...from, ...own, name, id };
    const heading = /^heading (\d)/.exec(name);
    if (heading) out.outline = +heading[1] - 1;
    else if (name === "title") out.outline = -1;
    else if (own.outline === undefined && from.name && /^(?:heading|title)/.test(from.name) && !own.numId) out.outline = from.outline;
    ready.set(id, out);
    return out;
  };
  return { paragraph: (id) => get(id ?? usual), run: (id) => (id && raw.has(id) ? lettersOf(null, child(raw.get(id), "rPr")) : {}) };
}

export class Lists {
  /** @param tree numbering.xml, or `{kinds, nums}` already read from an older file */
  constructor(tree) {
    this.counts = new Map();
    this.begun = new Set();
    if (tree?.kinds) { Object.assign(this, tree); return; }
    const root = child(tree, "numbering");
    this.kinds = new Map(children(root, "abstractNum").map((a) => [attr(a, "abstractNumId"), this.levels(a)]));
    this.nums = new Map(children(root, "num").map((n) => {
      const over = new Map(children(n, "lvlOverride").map((o) => [+attr(o, "ilvl"), { start: attr(child(o, "startOverride"), "val"), level: child(o, "lvl") }]));
      return [attr(n, "numId"), { kind: attr(child(n, "abstractNumId"), "val"), over }];
    }));
    this.links = new Map(children(root, "abstractNum").map((a) => [attr(child(a, "styleLink"), "val"), attr(a, "abstractNumId")]).filter(([k]) => k));
    for (const a of children(root, "abstractNum")) { // a list defined through a style points to another list
      const to = attr(child(a, "numStyleLink"), "val");
      if (to && this.links.has(to)) this.kinds.set(attr(a, "abstractNumId"), this.kinds.get(this.links.get(to)));
    }
  }
  level(l) {
    if (!l.kids) return l;
    return {
      format: attr(child(l, "numFmt") || find(l, "numFmt"), "val") || "decimal", text: attr(child(l, "lvlText"), "val") ?? "",
      start: +(attr(child(l, "start"), "val") ?? 1), restart: attr(child(l, "lvlRestart"), "val"), legal: isOn(child(l, "isLgl")),
      style: attr(child(l, "pStyle"), "val"), font: attr(child(child(l, "rPr"), "rFonts"), "ascii") || "",
    };
  }
  levels(a) { return new Map(children(a, "lvl").map((l) => [+attr(l, "ilvl"), this.level(l)])); }

  /** Number of the next item, written the way Word shows it. */
  next(numId, ilvl, styleId) {
    const num = this.nums.get(numId);
    const levels = num && this.kinds.get(num.kind);
    if (!levels) return null;
    if (ilvl === undefined) ilvl = [...levels].find(([, l]) => l.style && l.style === styleId)?.[0] ?? 0;
    const at = (i) => { const o = num.over.get(i), l = o?.level ? this.level(o.level) : levels.get(i); return l && o?.start !== undefined ? { ...l, start: +o.start } : l; };
    const mine = at(ilvl);
    if (!mine) return null;
    if (mine.format === "bullet") return { text: bullet(mine), ilvl, bullet: true };
    if (!this.counts.has(num.kind)) this.counts.set(num.kind, []);
    const counts = this.counts.get(num.kind);
    if (!this.begun.has(numId)) {
      this.begun.add(numId);
      for (const [i, o] of num.over) if (o.start !== undefined) counts.length = Math.min(counts.length, i); // this list starts afresh
    }
    counts[ilvl] = (counts[ilvl] ?? mine.start - 1) + 1;
    for (let i = ilvl + 1; i < 9; i++) if (at(i)?.restart !== "0") counts[i] = undefined;
    const text = mine.text.replace(/%(\d)/g, (_, d) => {
      const i = +d - 1, l = at(i);
      if (!l) return "";
      counts[i] ??= l.start;
      return counter(counts[i], mine.legal && i < ilvl ? "decimal" : l.format);
    });
    return { text: text.trim(), ilvl, bullet: false };
  }
}
const bullet = (l) => {
  const c = l.text.trim();
  if (!c) return "";
  const s = symbolOf(c[0], l.font) ?? c;
  return /^[✓✗☑☒□➢→]$/u.test(s) ? s : /^[-–—*]$/.test(s) ? "-" : "•";
};

// ---- the document --------------------------------------------------------------------

export function readDocx(pack) {
  const main = pack.main("word/document.xml"), tree = pack.xml(main);
  const body = child(child(tree, "document"), "body");
  if (!body) throw new Error("not a Word document");
  const links = pack.links(main);
  const part = (type) => { const l = [...links.values()].find((r) => r.type === type); return l ? pack.xml(l.target) : null; };
  const ctx = {
    pack, main, links, styles: readStyles(part("styles")), lists: new Lists(part("numbering")),
    notes: new Map(), page: 1, printed: !!find(body, "lastRenderedPageBreak"), headings: 0,
  };
  for (const type of ["footnotes", "endnotes"]) {
    const l = [...links.values()].find((r) => r.type === type), root = l && child(pack.xml(l.target), type);
    for (const n of root?.kids || []) if (n.name && !attr(n, "type")) ctx.notes.set(`${type[0]}${attr(n, "id")}`, plainBlocks(n, { ...ctx, links: pack.links(l.target), quiet: true }));
  }
  const out = [];
  walk(body, ctx, out);
  const first = findAll(body, "sectPr")[0];
  const edge = (type) => {
    const refs = children(first, `${type}Reference`), ref = refs.find((r) => attr(r, "type") === "first" && isOn(child(first, "titlePg"))) || refs.find((r) => attr(r, "type") === "default");
    const l = ref && links.get(relation(ref));
    const root = l && child(pack.xml(l.target), type === "header" ? "hdr" : "ftr");
    if (!root) return [];
    const list = [];
    walk(root, { ...ctx, links: pack.links(l.target), quiet: true }, list);
    return list.filter((b) => b.kind === "table" || (b.text && (b.text.match(/\p{L}/gu) || []).length > 3 && !/^(?:page|صفحة|الصفحة)?\s*\d*\s*(?:of|من)?\s*\d*$/i.test(b.text))).map((b) => ({ ...b, page: 1, level: 0 }));
  };
  const all = [...edge("header"), ...out, ...edge("footer").map((b) => ({ ...b, page: ctx.page }))];
  const pages = [];
  for (const b of all) {
    let p = pages[pages.length - 1];
    if (!p || p.number !== b.page) pages.push((p = { number: b.page, source: "text", styled: ctx.headings > 0, blocks: [], notes: [], width: 0, height: 0 }));
    p.blocks.push(b);
  }
  return { kind: "docx", title: pack.title(), total: ctx.page, pages };
}

const plainBlocks = (node, ctx) => { const list = []; walk(node, ctx, list); return list.map(cellOf).filter(Boolean).join(" "); };

function walk(node, ctx, out) {
  for (const k of node.kids) {
    if (typeof k === "string" || SKIP.has(k.name)) continue;
    if (k.name === "p") paragraph(k, ctx, out);
    else if (k.name === "tbl") table(k, ctx, out);
    else if (k.name === "oMathPara" || k.name === "oMath") out.push({ kind: "text", text: equation(k), page: ctx.page });
    else if (k.name === "AlternateContent") { const c = alternative(k); if (c) walk(c, ctx, out); }
    else walk(k, ctx, out);
  }
}

/** Newer drawings come with an older copy of themselves; read one of the two. */
function alternative(node) {
  const useful = (n) => n && (find(n, "txbxContent") || find(n, "blip") || find(n, "oMath") || find(n, "chart") || find(n, "relIds") || find(n, "t") || find(n, "imagedata") || find(n, "p"));
  return children(node, "Choice").find(useful) || (useful(child(node, "Fallback")) ? child(node, "Fallback") : null);
}

function paragraph(p, ctx, out) {
  const pPr = child(p, "pPr"), styleId = attr(child(pPr, "pStyle"), "val");
  const own = { ...ctx.styles.paragraph(styleId), ...lettersOf(pPr, null) };
  const line = { text: "", sizes: new Map(), bold: 0, count: 0, after: [], notes: [], own, breaks: 0 };
  if (!ctx.printed && own.newPage && out.length && !ctx.quiet) ctx.page++;
  inline(p, ctx, line);

  const number = own.numId && own.numId !== "0" ? ctx.lists.next(own.numId, own.ilvl, styleId) : null;
  const size = [...line.sizes].sort((a, b) => b[1] - a[1])[0]?.[0] || own.size || 10;
  const level = own.outline === undefined || own.outline > 8 ? 0 : own.outline < 0 ? 1 : Math.min(6, own.outline + 1);
  const parts = line.text.split(CHOICES), page = ctx.page;
  parts.forEach((part, i) => {
    let text = tidy(part.replace(/\t+/g, " ").replace(/ *\n */g, "\n")).replace(/^\n+|\n+$/g, "");
    const label = i === 0 && number?.text && (text || line.after.length) ? number.text : "";
    if (label) text = `${"  ".repeat(number.bullet ? Math.min(8, number.ilvl) : 0)}${label} ${text}`.trimEnd();
    if (!text) return;
    const heading = level && parts.length === 1 && text.length < 200 && /\p{L}/u.test(text);
    if (heading) ctx.headings++;
    out.push({ kind: "text", text, size, bold: line.bold > 0.6 * line.count, count: Math.ceil(text.length / 90), item: !!label || parts.length > 1, level: heading ? level : 0, page });
  });
  for (const b of line.after) out.push({ ...b, page: ctx.page });
  for (const n of line.notes) if (ctx.notes.get(n.id)) out.push({ kind: "text", text: `[${n.label}] ${ctx.notes.get(n.id)}`, size: Math.min(size, 9), page: ctx.page });
  ctx.page += line.breaks;
}

/** Runs of a paragraph, in order. */
function inline(node, ctx, line) {
  for (const k of node.kids) {
    if (typeof k === "string" || SKIP.has(k.name)) continue;
    if (k.name === "r") run(k, ctx, line);
    else if (k.name === "oMath" || k.name === "oMathPara") { line.text += `${line.math && line.text.endsWith(line.math) ? "," : ""} ${equation(k)} `; line.math = `${equation(k)} `; }
    else if (k.name === "AlternateContent") { const c = alternative(k); if (c) inline(c, ctx, line); }
    else if (k.name === "p" || k.name === "tbl") walk({ kids: [k] }, ctx, line.after);
    else inline(k, ctx, line);
  }
}

function run(r, ctx, line) {
  const rPr = child(r, "rPr");
  const look = { ...line.own, ...ctx.styles.run(attr(child(rPr, "rStyle"), "val")), ...lettersOf(null, rPr) };
  if (look.hidden) return;
  const symbolic = isSymbolFont(look.font);
  for (const k of r.kids) {
    if (typeof k === "string") continue;
    switch (k.name) {
      case "t": {
        let s = textOf(k);
        if (symbolic || /[\uf000-\uf0ff]/.test(s)) s = [...s].map((c) => symbolOf(c, look.font) ?? c).join("");
        if (!s) break;
        const complex = isOn(child(rPr, "rtl")) || [...s].some(isRtl);
        const size = (complex ? look.sizeCs ?? look.size : look.size) || 10, n = s.trim().length;
        line.text += s;
        line.count += n;
        line.sizes.set(size, (line.sizes.get(size) || 0) + n);
        if (complex ? look.boldCs ?? look.bold : look.bold) line.bold += n;
        break;
      }
      case "tab": case "ptab": line.text += "\t"; break;
      case "cr": line.text += "\n"; break;
      case "br":
        if (attr(k, "type") === "page") { if (!ctx.printed && !ctx.quiet) turnPage(ctx, line); } else line.text += "\n";
        break;
      case "lastRenderedPageBreak": if (!ctx.quiet) turnPage(ctx, line); break;
      case "noBreakHyphen": line.text += "-"; break;
      case "sym": line.text += symbolOf(String.fromCharCode(parseInt(attr(k, "char") || "0", 16) || 32), attr(k, "font")) ?? ""; break;
      case "footnoteReference": case "endnoteReference": {
        const id = attr(k, "id"), label = attr(k, "customMarkFollows") ? "" : id;
        if (ctx.quiet) break;
        line.text += label ? `[${label}]` : "";
        line.notes.push({ id: `${k.name[0]}${id}`, label: label || "*" });
        break;
      }
      case "fldChar": { const box = find(k, "checkBox"); if (box) line.text += isOn(child(box, "checked") || (child(box, "default") ?? { at: { val: "0" } })) ? "☑" : "☐"; break; }
      case "drawing": case "pict": case "object": media(k, ctx, line); break;
      case "AlternateContent": { const c = alternative(k); if (c) { const t = child(c, "drawing") || child(c, "pict"); if (t) media(t, ctx, line); else run({ kids: c.kids }, ctx, line); } break; }
      case "oMath": line.text += ` ${equation(k)} `; break;
      default: break;
    }
  }
}

/** A page ends before this paragraph, or somewhere inside it. */
function turnPage(ctx, line) { if (line.text.trim()) line.breaks++; else ctx.page++; }

/** Text boxes, pictures, charts and diagrams that hang on a paragraph. */
function media(node, ctx, line) {
  const boxes = outer(node, "txbxContent");
  for (const b of boxes) walk(b, { ...ctx, get page() { return ctx.page; }, set page(v) { /* a box stays on its page */ }, quiet: true }, line.after);
  const chart = find(node, "chart"), link = chart && ctx.links.get(relation(chart));
  if (link) { const t = chartTable(ctx.pack, link.target); if (t) line.after.push(...t); }
  const art = find(node, "relIds"), data = art && ctx.links.get(relation(art, "dm"));
  if (data) line.after.push(...smartArt(ctx.pack, data.target));
  const extent = find(node, "extent"), wide = +(attr(extent, "cx") || 0) / 12700, high = +(attr(extent, "cy") || 0) / 12700;
  for (const pic of [...findAll(node, "blip"), ...findAll(node, "imagedata")]) {
    const l = ctx.links.get(relation(pic, "embed") || relation(pic, "id"));
    if (l && !l.external && ctx.pack.has(l.target)) line.after.push({ kind: "image", file: l.target, share: wide && high ? (wide * high) / (468 * 648) : 0.1 });
  }
  for (const t of findAll(node, "textpath")) if (attr(t, "string") && !ctx.quiet) line.after.push({ kind: "text", text: attr(t, "string") });
}
function outer(node, name, out = []) {
  for (const k of node.kids) if (typeof k !== "string") {
    if (k.name === name) out.push(k);
    else if (k.name === "AlternateContent") { const c = alternative(k); if (c) outer(c, name, out); }
    else outer(k, name, out);
  }
  return out;
}

// ---- tables --------------------------------------------------------------------------

/** Rows and cells may sit inside content controls or tracked insertions. */
function inside(node, name, out = []) {
  for (const k of node.kids) if (typeof k !== "string" && !SKIP.has(k.name)) { if (k.name === name) out.push(k); else if (k.name !== "tbl" && k.name !== "p") inside(k, name, out); }
  return out;
}

function table(tbl, ctx, out) {
  const rows = [], cells = [], above = [];
  for (const tr of inside(tbl, "tr")) {
    const trPr = child(tr, "trPr");
    if (child(trPr, "del")) continue;
    const row = Array(span(attr(child(trPr, "gridBefore"), "val"), 0)).fill("");
    let turned = 0;
    for (const tc of inside(tr, "tc")) {
      const tcPr = child(tc, "tcPr"), wide = span(attr(child(tcPr, "gridSpan"), "val")), merge = child(tcPr, "vMerge");
      const at = row.length, list = [];
      const sub = { ...ctx, page: ctx.page };
      walk(tc, sub, list);
      ctx.headings = Math.max(ctx.headings, sub.headings);
      turned = Math.max(turned, sub.page - ctx.page);
      const joined = merge && attr(merge, "val") !== "restart";
      if (!joined) { cells.push(list); above[at] = list.map(cellOf).filter(Boolean).join("<br>"); }
      row.push(joined ? (above[at] || "").length <= 60 ? above[at] || "" : "" : above[at], ...Array(wide - 1).fill(""));
    }
    rows.push(row);
    ctx.page += turned;
  }
  const filled = cells.filter((c) => c.length), choices = filled.filter((c) => c[0].kind === "text" && OPTION.test(`${c[0].text} `)).length;
  const wide = most(rows, (r) => r.filter(Boolean).length);
  const layout = wide < 2 || (choices > 1 && choices >= 0.35 * filled.length)
    || (filled.length <= 4 && filled.some((c) => c.length > 9)) || filled.filter((c) => c.some((b) => b.kind === "table")).length > 0.3 * filled.length;
  if (layout) { for (const c of cells) out.push(...c.map((b) => ({ ...b, page: b.page ?? ctx.page }))); return; }
  const kept = trimRows(rows);
  if (kept.length) out.push({ kind: "table", rows: kept, page: ctx.page });
  for (const c of cells) for (const b of c) if (b.kind === "image") out.push({ ...b, page: ctx.page });
}
