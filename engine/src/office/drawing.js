// Charts and SmartArt keep their numbers and words in files of their own.

import { attr, child, children, find, findAll, textOf } from "./xml.js";
import { trimRows } from "./table.js";
import { show } from "./number.js";

const points = (node) => {
  const out = [];
  const cache = find(node, "numCache") || find(node, "strCache") || find(node, "numLit") || find(node, "strLit") || find(node, "multiLvlStrCache");
  const list = cache?.name === "multiLvlStrCache" ? children(child(cache, "lvl"), "pt") : children(cache, "pt");
  const format = cache?.name === "numCache" ? textOf(child(cache, "formatCode")) : "";
  for (const p of list) { const raw = textOf(child(p, "v")).trim(), n = Number(raw); out[+attr(p, "idx")] = format && raw && Number.isFinite(n) ? show(n, format) : number(raw); }
  return out;
};
const number = (s) => { const n = Number(s); return s.trim() !== "" && Number.isFinite(n) && /\d\.\d{4,}/.test(s) ? String(+n.toPrecision(6)) : s; };
const words = (node) => findAll(node, "t").map(textOf).join("").trim();

/** Numbers of a chart as a table: one row for each category, one column for each series. */
export function chartTable(pack, target) {
  const chart = child(child(pack.xml(target), "chartSpace"), "chart"), plot = child(chart, "plotArea");
  if (!plot) return null;
  const series = findAll(plot, "ser").map((s, i) => ({
    name: points(child(s, "tx"))[0] || textOf(child(child(s, "tx"), "v")) || `${i + 1}`,
    names: points(child(s, "cat") || child(s, "xVal")), values: points(child(s, "val") || child(s, "yVal")),
  })).filter((s) => s.values.length);
  if (!series.length) return null;
  const title = findAll(child(chart, "title") || { kids: [] }, "p").map(words).filter(Boolean).join(" ");
  const names = series.map((s) => s.names).sort((a, b) => b.length - a.length)[0], n = Math.max(names.length, ...series.map((s) => s.values.length));
  const rows = [["", ...series.map((s) => s.name)]];
  for (let i = 0; i < Math.min(n, 400); i++) rows.push([names[i] ?? String(i + 1), ...series.map((s) => s.values[i] ?? "")]);
  return [{ kind: "text", text: title ? `[رسم بياني] ${title}` : "[رسم بياني]" }, { kind: "table", rows: trimRows(rows) }];
}

/** Words of a SmartArt diagram, indented by level. */
export function smartArt(pack, target) {
  const model = child(pack.xml(target), "dataModel");
  if (!model) return [];
  const all = new Map(children(child(model, "ptLst"), "pt").map((p) => [attr(p, "modelId"), p]));
  const kids = new Map(), below = new Set();
  for (const c of children(child(model, "cxnLst"), "cxn")) {
    if ((attr(c, "type") || "parOf") !== "parOf") continue;
    const from = attr(c, "srcId");
    if (!kids.has(from)) kids.set(from, []);
    kids.get(from).push([+(attr(c, "srcOrd") || 0), attr(c, "destId")]);
    below.add(attr(c, "destId"));
  }
  const out = [], seen = new Set();
  const visit = (id, depth) => {
    if (seen.has(id) || depth > 12) return;
    seen.add(id);
    const p = all.get(id), kind = attr(p, "type") || "node";
    const text = kind === "node" || kind === "asst" ? children(child(p, "t"), "p").map(words).filter(Boolean).join(" ") : "";
    if (text) out.push({ kind: "text", text: `${"  ".repeat(Math.max(0, depth - 1))}- ${text}`, item: true });
    for (const [, k] of (kids.get(id) || []).sort((a, b) => a[0] - b[0])) visit(k, depth + 1);
  };
  for (const [id, p] of all) if (attr(p, "type") === "doc" || !below.has(id)) visit(id, attr(p, "type") === "doc" ? 0 : 1);
  return out;
}
