// A sheet of cells to its separate tables.

import { TooBig } from "./xml.js";

/** Sheets often hold several tables, set apart by empty rows and columns, with titles over them. */
export function sheetBlocks({ rows, merges }) {
  if (!rows.size) return [];
  let length = 0; // one long text may stand in a million cells
  for (const row of rows.values()) for (const v of row.values()) length += v.length;
  if (length > 1.2e8) throw new TooBig();
  // A merged label belongs to every row it spans, or its rows lose their meaning.
  for (const m of merges) {
    const text = rows.get(m.r0)?.get(m.c0);
    if (!text || text.length > 60 || m.r1 - m.r0 > 40 || m.r1 === m.r0) continue;
    for (let r = m.r0 + 1; r <= m.r1; r++) if (rows.has(r) && !rows.get(r).get(m.c0)) rows.get(r).set(m.c0, text);
  }
  const order = [...rows.keys()].filter((r) => rows.get(r).size).sort((a, b) => a - b);
  const bands = [];
  order.forEach((r, i) => { if (!i || r - order[i - 1] > 1) bands.push([]); bands[bands.length - 1].push(r); });
  return join(bands.flatMap((band) => sides(band, rows))).flatMap(finish);
}

/** Tables beside each other, apart by an empty column. */
function sides(band, rows) {
  const used = new Set();
  for (const r of band) for (const c of rows.get(r).keys()) used.add(c);
  const cols = [...used].sort((a, b) => a - b), groups = [], area = band.length * cols.length;
  // Millions of places with little in them never become a grid.
  if (area > 2e6 && band.reduce((n, r) => n + rows.get(r).size, 0) < (area > 2e7 ? 0.4 : 0.06) * area) return [{ cols: [], rows: [], lines: named(band.map((r) => rows.get(r)), cols.length) }];
  cols.forEach((c, i) => { if (!i || c - cols[i - 1] > 1) groups.push([]); groups[groups.length - 1].push(c); });
  // One empty column inside a wide, regular table is only spacing.
  const apart = groups.length > 1 && groups.length <= 6 && band.length > 2 && groups.every((g) => g.length > 1);
  return (apart ? groups : [cols]).map((g) => ({ cols: g, rows: band.map((r) => g.map((c) => rows.get(r).get(c) || "")).filter((r) => r.some(Boolean)) })).filter((t) => t.rows.length);
}

/** An empty row inside one table does not end it when the columns go on. */
function join(tables) {
  const out = [];
  for (const t of tables) {
    const last = out[out.length - 1];
    const same = last && !t.lines && last.cols.length > 1 && last.cols.length === t.cols.length && last.cols.every((c, i) => c === t.cols[i]);
    const full = (rows) => rows.filter((r) => r.filter(Boolean).length > 0.6 * r.length).length;
    if (same && full(last.rows) && full(t.rows) && !t.rows[0].every((c) => c && !/^[\d.,%-]+$/.test(c))) for (const r of t.rows) last.rows.push(r);
    else out.push({ ...t, rows: [...t.rows] });
  }
  return out;
}

/** Titles over a table come out of it, so that its first row is its header. */
function finish({ rows, lines = [] }) {
  const out = lines.map((text) => ({ kind: "text", text, item: true }));
  while (rows.length && rows[0].filter(Boolean).length === 1 && (rows.length === 1 || rows[1].filter(Boolean).length !== 1 || rows[0].length > 1)) out.push({ kind: "text", text: rows.shift().find(Boolean) });
  const tail = [];
  while (rows.length > 2 && rows[rows.length - 1].filter(Boolean).length === 1 && rows[rows.length - 1].find(Boolean).length > 25) tail.unshift({ kind: "text", text: rows.pop().find(Boolean) });
  if (rows.length) {
    const some = rows[0].map((_, i) => rows.some((r) => r[i])), kept = rows.map((r) => r.filter((_, i) => some[i]));
    if (kept[0].length === 1) for (const [text] of kept) out.push({ kind: "text", text, item: true });
    else if (loose(kept)) for (const text of named(kept.map((r) => new Map(r.map((v, i) => [i, v]))), kept[0].length)) out.push({ kind: "text", text, item: true });
    else out.push({ kind: "table", rows: kept.map((r) => r.map((c) => c.replace(/\r?\n/g, "<br>"))) });
  }
  return [...out, ...tail];
}

/** Far more gaps than values: as a table it would be nearly all empty cells. */
const loose = (rows) => rows.length * rows[0].length > 4000 && rows.reduce((n, r) => n + r.filter(Boolean).length, 0) < 0.06 * rows.length * rows[0].length;
/** Each row as the values it has, named by the header when there is one. */
function named(rows, width) {
  const full = (r) => [...r].filter(([, v]) => v), headed = full(rows[0]).length > 0.5 * width;
  return rows.slice(headed ? 1 : 0).map((r) => full(r).sort((a, b) => a[0] - b[0]).map(([c, v]) => (headed && rows[0].get(c) ? `${rows[0].get(c)}: ${v}` : v)).join(" · ")).filter(Boolean);
}
