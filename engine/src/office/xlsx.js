// Excel files (.xlsx, .xlsm) to one page for each sheet, holding its tables.

import { attr, child, children, decode, findAll, relation, textOf, TooBig } from "./xml.js";
import { chartTable } from "./drawing.js";
import { show } from "./number.js";
import { sheetBlocks } from "./sheet.js";

const column = (ref) => { let n = 0; for (let i = 0; i < ref.length; i++) { const c = ref.charCodeAt(i); if (c < 65 || c > 90) break; n = n * 26 + c - 64; } return n - 1; };
const at = (s, name) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(s)?.[1];

export function readXlsx(pack) {
  const main = pack.main("xl/workbook.xml"), book = child(pack.xml(main), "workbook");
  if (!book) throw new Error("not an Excel workbook");
  const links = pack.links(main), byType = (t) => [...links.values()].find((l) => l.type === t)?.target;
  const shared = strings(pack.text(byType("sharedStrings") || "xl/sharedStrings.xml"));
  const formats = cellFormats(child(pack.xml(byType("styles") || "xl/styles.xml"), "styleSheet"));
  const from1904 = /^(?:1|true)$/.test(attr(child(book, "workbookPr"), "date1904") || "");
  const sheets = children(child(book, "sheets"), "sheet").map((s) => ({ name: attr(s, "name"), hidden: /hidden/i.test(attr(s, "state") || ""), file: links.get(relation(s))?.target })).filter((s) => s.file && pack.has(s.file));
  let big = null;
  const pages = sheets.map((s, i) => {
    const page = { number: i + 1, label: `ورقة: ${s.name}${s.hidden ? " (مخفية)" : ""}`, source: "text", styled: true, blocks: [], notes: [], width: 0, height: 0 };
    try {
      if (/chartsheets\//i.test(s.file)) page.blocks = charts(pack, s.file);
      else page.blocks = [...sheetBlocks(cells(pack.text(s.file), shared, formats, from1904)), ...charts(pack, s.file)];
    } catch (error) { page.source = "unreadable"; page.notes.push(String(error?.message || error)); if (error instanceof TooBig) big = error; }
    if (!page.blocks.length && page.source === "text") page.source = "empty";
    return page;
  });
  if (big && !pages.some((p) => p.source === "text")) throw big;
  return { kind: "xlsx", title: pack.title(), total: pages.length, pages, unit: "sheet" };
}

/** Shared strings; phonetic guides are left out. */
function strings(xml) {
  const out = [];
  if (!xml) return out;
  const item = /<(?:\w+:)?si(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g;
  for (let m; (m = item.exec(xml)); ) out.push(pieces(m[1] || ""));
  return out;
}
const pieces = (xml) => {
  const body = xml.includes("rPh") ? xml.replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, "") : xml;
  let s = "";
  const t = /<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)</g;
  for (let m; (m = t.exec(body)); ) s += m[1];
  return decode(s).replace(/_x([0-9A-F]{4})_/g, (_, h) => (h === "000D" ? "" : String.fromCharCode(parseInt(h, 16)))).trim();
};

function cellFormats(root) {
  const own = new Map(children(child(root, "numFmts"), "numFmt").map((f) => [+attr(f, "numFmtId"), attr(f, "formatCode")]));
  return children(child(root, "cellXfs"), "xf").map((x) => { const id = +(attr(x, "numFmtId") || 0); return own.get(id) ?? id; });
}

/** Cells as a sparse map: row → column → text. Merged cells keep their text in the first one. */
function cells(xml, shared, formats, from1904) {
  const rows = new Map();
  const body = xml.search(/<(?:\w+:)?sheetData/), end = xml.lastIndexOf("sheetData>");
  if (body < 0) return { rows, merges: [] };
  const data = xml.slice(body, end < 0 ? xml.length : end);
  const token = /<(?:\w+:)?(row|c)((?:\s+[\w:]+\s*=\s*"[^"]*")*)\s*(\/?)>/g;
  let r = -1, c = -1;
  for (let m; (m = token.exec(data)); ) {
    if (m[1] === "row") { const n = at(m[2], "r"); r = n ? +n - 1 : r + 1; c = -1; continue; }
    const ref = at(m[2], "r");
    c = ref ? column(ref) : c + 1;
    if (ref) { const n = +ref.replace(/^[A-Z]+/, "") - 1; if (n >= 0) r = n; }
    if (m[3]) continue;
    const close = data.indexOf("</", token.lastIndex) < 0 ? data.length : findClose(data, token.lastIndex);
    const inner = data.slice(token.lastIndex, close);
    token.lastIndex = close;
    const type = at(m[2], "t") || "n", v = /<(?:\w+:)?v(?:\s[^>]*)?>([^<]*)</.exec(inner)?.[1];
    let text = "";
    if (type === "s") text = shared[+v] ?? "";
    else if (type === "inlineStr") text = pieces(inner);
    else if (type === "b") text = v === undefined ? "" : v === "1" ? "TRUE" : "FALSE";
    else if (type === "str" || type === "e") text = decode(v || "").trim();
    else if (type === "d") text = (v || "").replace(/T00:00:00(?:\.0+)?Z?$/, "");
    else if (v !== undefined && v !== "") text = show(+v, formats[+(at(m[2], "s") || 0)] ?? 0, from1904);
    if (!text && v === undefined) { const f = /<(?:\w+:)?f(?:\s[^>]*)?>([^<]+)</.exec(inner)?.[1]; if (f) text = `=${decode(f)}`; }
    if (!text) continue;
    if (!rows.has(r)) rows.set(r, new Map());
    rows.get(r).set(c, text);
  }
  const merges = [];
  const merge = /<(?:\w+:)?mergeCell\s[^>]*ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"/g;
  for (let m; (m = merge.exec(xml)); ) merges.push({ r0: +m[2] - 1, c0: column(m[1]), r1: +m[4] - 1, c1: column(m[3]) });
  return { rows, merges };
}
const findClose = (s, from) => { const m = /<\/(?:\w+:)?c>/g; m.lastIndex = from; const hit = m.exec(s); return hit ? hit.index : s.length; };

/** Charts and text boxes that float over a sheet. */
function charts(pack, file) {
  const out = [];
  for (const l of pack.links(file).values()) {
    if (l.type !== "drawing" || !pack.has(l.target)) continue;
    const links = pack.links(l.target);
    for (const c of findAll(pack.xml(l.target), "chart")) { const t = links.get(relation(c)); if (t && pack.has(t.target)) out.push(...(chartTable(pack, t.target) || []).slice(0, /chartsheets/i.test(file) ? 2 : 1)); } // the numbers are already in the cells
    for (const b of findAll(pack.xml(l.target), "txBody")) { const t = children(b, "p").map((p) => findAll(p, "t").map(textOf).join("")).filter((s) => s.trim()).join("\n"); if (t) out.push({ kind: "text", text: t }); }
    for (const p of findAll(pack.xml(l.target), "blip")) { const t = links.get(relation(p, "embed")); if (t && !t.external && pack.has(t.target)) out.push({ kind: "image", file: t.target, share: 0.1 }); }
  }
  return out;
}
