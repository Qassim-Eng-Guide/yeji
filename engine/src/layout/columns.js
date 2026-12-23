// Exams set in two columns: questions run down one column and then down the other, even where the lines of both stand side by side.

const latin = (s) => s.replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 0x6f0);
const FIRST = /^\s*[-–—(]?\s*[أاإAa]\s*[-–—.)،,]/;
const NUMBER = /^\s*(?:(?:q|question|س|السؤال|سؤال)\s*[.:]?\s*)?(?:[-–—.،,]?\s*\(?\d{1,3}\s*[-–—.):/،,]|[-–—،]\s*\d{1,3}(?!\d))/i; // (in a photo the dash is often read before its number, and a dot as a comma)

/**
 * The place between two columns of questions, or 0. It is one that hardly any line crosses, with numbered questions on both sides.
 * @param items [{ s, x0, x1, y, size }] letters or words of a page
 * @param rtl whether lines are read from right to left
 */
export function gutterOf(items, rtl) {
  if (items.length < 40) return 0;
  const rows = [];
  for (const c of [...items].sort((a, b) => a.y - b.y)) { const last = rows.at(-1); if (last && Math.abs(last.y - c.y) < 0.35 * c.size) last.items.push(c); else rows.push({ y: c.y, items: [c] }); }
  if (rows.length < 8) return 0;
  const left = Math.min(...items.map((c) => c.x0)), right = Math.max(...items.map((c) => c.x1)), wide = right - left;
  for (const r of rows) { r.items.sort((a, b) => a.x0 - b.x0); r.runs = []; for (const c of r.items) { const run = r.runs.at(-1); if (run && c.x0 - run.x1 < 0.9 * c.size) { run.x1 = Math.max(run.x1, c.x1); run.items.push(c); } else r.runs.push({ x0: c.x0, x1: c.x1, items: [c] }); } }
  let best = 0, least = Infinity;
  for (let x = left + 0.35 * wide; x < left + 0.65 * wide; x += 2) { const n = rows.filter((r) => r.runs.some((run) => run.x0 < x + 3 && run.x1 > x - 3)).length + Math.abs(x - left - wide / 2) / wide; if (n < least) { least = n; best = x; } }
  if (least > 0.16 * rows.length) return 0;
  const begin = (side, sign) => rows.filter((r) => { const runs = r.runs.filter(side); if (!runs.length || runs.length > 3) return false; const first = rtl ? runs.at(-1) : runs[0]; return sign.test(latin((rtl ? [...first.items].reverse() : first.items).slice(0, 8).map((c) => c.s).join(""))); }).length;
  const sides = [(run) => run.x1 < best + 3, (run) => run.x0 > best - 3], numbers = Math.min(...sides.map((side) => begin(side, NUMBER)));
  return numbers >= 2 || (numbers === 1 && sides.every((side) => begin(side, FIRST))) ? best : 0;
}

/** The same letters in the order of reading: what stands over both columns, each column, and what stands under them. */
export function byColumns(items, x, rtl) {
  const rows = new Map(); for (const c of items) { const y = Math.round(c.y / 3); if (!rows.has(y)) rows.set(y, []); rows.get(y).push(c); }
  const across = new Set(); for (const list of rows.values()) { const near = list.filter((c) => c.x0 < x + 3 && c.x1 > x - 3); if (near.length) for (const c of list) across.add(c); }
  const own = items.filter((c) => !across.has(c)), top = Math.min(...own.map((c) => c.y)), left = own.filter((c) => (c.x0 + c.x1) / 2 < x), right = own.filter((c) => (c.x0 + c.x1) / 2 >= x), first = rtl ? right : left, second = rtl ? left : right;
  return [[...across].filter((c) => c.y < top + 1), first, second, [...across].filter((c) => c.y >= top + 1)].filter((list) => list.length);
}

/**
 * Options stand beside each other, and one of them goes on in the line below: which one?
 * @param piece { x0, x1, first } what stands in the line below; `first` is the width of its first word
 * @param cells [{ x0, x1 }] the options of the line above, in the order of reading
 * @param end where the lines of this page end, in the direction of reading
 * @param grid 1 when every option is known to have a column of its own, -1 when they are known to follow one another
 * @returns {number} its place among the cells
 */
export function ownerOf(piece, cells, { rtl, size, end, grid = 0 }) {
  const start = (c) => (rtl ? -c.x1 : c.x0), stop = (c) => (rtl ? -c.x0 : c.x1), last = cells.length - 1, at = start(piece);
  let k = 0; cells.forEach((c, i) => { if (start(c) < at + 1.2 * size) k = i; });
  if (grid < 0) return last; if (k || !last || grid > 0) return k; // under an option that is not the first: they are set in columns
  // Under the first one: it was wrapped in a column of its own, or the last one ran over the end of the line.
  const word = piece.first + 0.3 * size, gaps = cells.slice(1).map((c, i) => start(c) - stop(cells[i])), steps = cells.slice(1).map((c, i) => start(c) - start(cells[i])), even = (list) => Math.max(...list) - Math.min(...list) < 0.6 * size;
  if (last > 1 && even(steps) !== even(gaps)) return even(steps) ? 0 : last;
  if ((rtl ? -end : end) - stop(cells[last]) > word) return 0; // (a word goes to the next line for want of room)
  return gaps[0] > word || gaps[0] < 3 * size ? last : 0;
}

/**
 * How do the options of a paper stand on their lines? In a grid the second one always begins at the same place; when they
 * follow one another it begins anywhere, and only then does a line begin in the middle of an option.
 * @param seconds [{ at, size }] where the second option of each line begins
 * @param runs whether a line begins in the middle of an option and goes on with the next
 * @returns {number} 1 for a grid, -1 when they follow one another, 0 when it cannot be told
 */
export function gridOf(seconds, runs) {
  const alike = Math.max(0, ...seconds.map((a) => seconds.filter((b) => Math.abs(a.at - b.at) < 0.6 * a.size).length));
  return runs ? -1 : alike > 2 && alike > 0.6 * seconds.length ? 1 : seconds.length > 2 && alike < 2 ? -1 : 0;
}
