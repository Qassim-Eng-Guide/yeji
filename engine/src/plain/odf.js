// OpenDocument files (.odt, .ods, .odp), used by LibreOffice.

import { attr, child, children, findAll, textOf } from "../office/xml.js";
import { sheetBlocks } from "../office/sheet.js";
import { cellOf, trimRows } from "../office/table.js";
import { counter } from "../office/numbering.js";
import { OPTION, tidy } from "../text/arabic.js";

const FORMAT = { 1: "decimal", a: "lowerLetter", A: "upperLetter", i: "lowerRoman", I: "upperRoman" };
const formatOf = (f) => FORMAT[f] || (/^[اأ], ب, ت/.test(f) ? "arabicAlpha" : /^[اأ], ب, ج/.test(f) ? "arabicAbjad" : f ? "decimal" : "none");

export function readOdf(pack) {
  const root = child(pack.xml("content.xml"), "document-content"), body = child(child(root, "body"), "text") || child(child(root, "body"), "spreadsheet") || child(child(root, "body"), "presentation") || child(child(root, "body"), "drawing");
  if (!body) throw new Error("not an OpenDocument file");
  const ctx = { styles: new Map(), counts: [], hidden: new Set(), page: 1, headings: 0 };
  for (const st of findAll(pack.xml("content.xml"), "style")) if (attr(child(st, "text-properties"), "display") === "none") ctx.hidden.add(attr(st, "name"));
  for (const file of ["styles.xml", "content.xml"]) for (const l of findAll(pack.xml(file) || { kids: [] }, "list-style")) ctx.styles.set(attr(l, "name"), new Map(l.kids.filter((k) => k.name).map((k) => [+attr(k, "level"), { bullet: k.name !== "list-level-style-number", format: formatOf(attr(k, "num-format") || ""), prefix: attr(k, "num-prefix") || "", suffix: attr(k, "num-suffix") || "", start: +(attr(k, "start-value") || 1), show: +(attr(k, "display-levels") || 1), char: attr(k, "bullet-char") || "•" }])));
  const page = (number, label, blocks) => ({ number, label, source: blocks.length ? "text" : "empty", styled: true, blocks, notes: [], width: 0, height: 0 });
  if (body.name === "text") {
    const out = [];
    walk(body, ctx, out);
    const p = page(1, "", out);
    p.styled = ctx.headings > 0;
    return { kind: "odt", title: "", total: 1, pages: [p] };
  }
  if (body.name === "spreadsheet") {
    const pages = children(body, "table").map((t, i) => page(i + 1, `ورقة: ${attr(t, "name")}`, sheetBlocks(sheet(t, ctx))));
    return { kind: "ods", title: "", total: pages.length, pages, unit: "sheet" };
  }
  const pages = children(body, "page").map((s, i) => { const out = []; walk(s, ctx, out); return page(i + 1, `شريحة ${i + 1}`, out); });
  return { kind: "odp", title: "", total: pages.length, pages, unit: "slide" };
}

function inline(node, after, ctx) {
  let s = "";
  for (const k of node.kids) {
    if (typeof k === "string") { s += k.replace(/\s+/g, " "); continue; }
    if (k.name === "s") s += " ".repeat(Math.min(80, +(attr(k, "c") || 1)));
    else if (k.name === "tab") s += "\t";
    else if (k.name === "line-break") s += "\n";
    else if (k.name === "note") { const mark = textOf(child(k, "note-citation")), list = []; walk(child(k, "note-body") || { kids: [] }, ctx, list); s += `[${mark}]`; after.push({ kind: "text", text: `[${mark}] ${list.map(cellOf).join(" ")}` }); }
    else if (k.name === "frame" || k.name === "custom-shape" || k.name === "text-box") walk({ kids: [k] }, ctx, after);
    else if (/^(?:annotation|tracked-changes|ruby-text|page-number|slide-name)$/.test(k.name) || (k.name === "span" && ctx.hidden.has(attr(k, "style-name")))) continue;
    else s += inline(k, after, ctx);
  }
  return s;
}

function walk(node, ctx, out, depth = 0, style = "", label = "") {
  for (const k of node.kids) {
    if (typeof k === "string") continue;
    if (k.name === "frame" && attr(k, "class") === "title") { // the title of a slide
      const list = [];
      walk({ kids: k.kids }, ctx, list);
      out.push(...list.map((b) => (b.kind === "text" ? { ...b, level: 2, item: false } : b)));
      continue;
    }
    if (k.name === "p" || k.name === "h") {
      const after = [], level = k.name === "h" ? Math.min(6, +(attr(k, "outline-level") || 1)) : 0;
      const parts = inline(k, after, ctx).split(/(?:\t|\s{3,})\s*(?=(?:[أ-ي]|[A-Ha-h])[).]\s)/u);
      for (const part of parts) {
        const text = tidy(part.replace(/\t/g, " ")).replace(/^\n+|\n+$/g, "");
        if (!text) continue;
        if (level) ctx.headings++;
        out.push({ kind: "text", text: label ? `${label} ${text}` : text, level, item: !!label || OPTION.test(text), size: 12 });
        label = "";
      }
      out.push(...after);
    } else if (k.name === "list") {
      const name = attr(k, "style-name") || style, levels = ctx.styles.get(name), l = levels?.get(depth + 1);
      if (!depth && !/true/.test(attr(k, "continue-numbering") || "") && !attr(k, "continue-list")) ctx.counts = [];
      for (const item of k.kids) {
        if (item.name !== "list-item" && item.name !== "list-header") continue;
        let mark = "";
        const empty = !item.kids.some((x) => x.name === "p" || x.name === "h");
        if (item.name === "list-item" && !empty) {
          ctx.counts.length = depth + 1;
          ctx.counts[depth] = attr(item, "start-value") ? +attr(item, "start-value") : (ctx.counts[depth] ?? (l?.start ?? 1) - 1) + 1;
          if (!l || l.bullet) mark = "•";
          else { const from = Math.max(0, depth + 1 - l.show); mark = l.prefix + ctx.counts.slice(from, depth + 1).map((n, i) => counter(n ?? 1, levels.get(from + i + 1)?.format)).join(".") + l.suffix; }
        }
        walk(item, ctx, out, depth + 1, name, mark ? `${!l || l.bullet ? "  ".repeat(depth) : ""}${mark}` : "");
      }
    } else if (k.name === "table") out.push(...table(k, ctx));
    else if (k.name === "tracked-changes" || k.name === "forms" || k.name === "sequence-decls" || k.name === "annotation" || k.name === "thumbnail" || (k.name === "notes" && !textOf(k).trim())) continue;
    else if (k.name === "notes") { const list = []; walk(k, ctx, list); if (list.length) out.push({ kind: "text", text: `ملاحظات المتحدث: ${list.map(cellOf).join("\n")}` }); }
    else if (k.name === "image") out.push({ kind: "image" });
    else walk(k, ctx, out, depth, style);
  }
}

function rowsOf(t, out = []) { for (const k of t.kids) if (k.name === "table-row") out.push(k); else if (/^table-(?:header-rows|rows|row-group)$/.test(k.name || "")) rowsOf(k, out); return out; }

function table(t, ctx) {
  const rows = [], cells = [];
  for (const r of rowsOf(t)) {
    const row = [];
    for (const c of r.kids) if (c.name === "table-cell" || c.name === "covered-table-cell") { const list = []; walk(c, ctx, list); if (list.length === 1 && list[0].text) list[0].text = list[0].text.replace(/^\s*•\s+/, ""); cells.push(list); for (let i = Math.min(60, +(attr(c, "number-columns-repeated") || 1)); i > 0; i--) row.push(list.map(cellOf).filter(Boolean).join("<br>")); }
    rows.push(row);
  }
  const kept = trimRows(rows), filled = cells.filter((c) => c.length);
  if (!kept.length) return cells.flat().filter((b) => b.kind === "image");
  if (kept[0].length < 2 || (filled.length <= 4 && filled.some((c) => c.length > 9))) return cells.flat();
  return [{ kind: "table", rows: kept }];
}

function sheet(t, ctx) {
  const rows = new Map(), merges = [];
  let r = 0;
  for (const tr of rowsOf(t)) {
    const cells = new Map(), again = +(attr(tr, "number-rows-repeated") || 1);
    let c = 0;
    for (const td of tr.kids) {
      if (td.name !== "table-cell" && td.name !== "covered-table-cell") continue;
      const list = [], n = +(attr(td, "number-columns-repeated") || 1);
      walk(td, ctx, list);
      const text = list.map(cellOf).filter(Boolean).join("\n");
      if (text) for (let i = 0; i < Math.min(n, 500); i++) cells.set(c + i, text);
      const down = +(attr(td, "number-rows-spanned") || 1);
      if (down > 1) merges.push({ r0: r, r1: r + down - 1, c0: c, c1: c });
      c += n;
    }
    if (cells.size) for (let i = 0; i < Math.min(again, 200); i++) rows.set(r + i, new Map(cells));
    r += again;
  }
  return { rows, merges };
}
