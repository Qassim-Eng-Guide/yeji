// Small helpers shared by the readers of tables.

import { most } from "../layout/geometry.js";

/** A block as the text of a table cell. */
export function cellOf(b) {
  if (b.kind === "text") return b.text.replace(/\n/g, "<br>");
  if (b.kind === "table") return b.rows.map((r) => r.filter(Boolean).join(" / ")).join("<br>");
  return "";
}

/** How many columns a cell covers. A damaged or hostile file may say anything. */
export const span = (value, least = 1) => Math.min(100, Math.max(least, Math.floor(+value) || least));

/** Drop rows and columns that hold nothing. */
export function trimRows(rows) {
  const width = most(rows, (r) => r.length);
  const some = Array.from({ length: width }, (_, i) => rows.some((r) => r[i]));
  return rows.filter((r) => r.some(Boolean)).map((r) => some.flatMap((s, i) => (s ? [r[i] || ""] : [])));
}
