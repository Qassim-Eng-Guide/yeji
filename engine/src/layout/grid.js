// Tables whose lines are drawn: find the grid, then the cells between the lines.

import { Groups, median, union } from "./geometry.js";

const NEAR = 2.2; // points; drawn lines rarely meet exactly

/** Join pieces of the same line and drop repeats. */
function mergeRules(rules) {
  const out = [];
  for (const h of [true, false]) {
    const list = rules.filter((r) => r.h === h && r.to - r.from > 3).sort((a, b) => a.at - b.at || a.from - b.from);
    let band = [];
    const flush = () => {
      band.sort((a, b) => a.from - b.from);
      let line = null;
      for (const r of band) {
        if (line && r.from <= line.to + 3.5) { line.to = Math.max(line.to, r.to); line.weak &&= !!r.weak; }
        else out.push((line = { h, at: median(band.map((b) => b.at)), from: r.from, to: r.to, weak: !!r.weak }));
      }
      band = [];
    };
    for (const r of list) {
      if (band.length && r.at - band[0].at > NEAR) flush();
      band.push(r);
    }
    flush();
  }
  return out;
}

/** The page's drawn lines, with the edges of filled cells as weaker evidence. */
export function pageRules(page) {
  const rules = page.rules.map((r) => ({ ...r }));
  const seen = new Set();
  if (page.boxes.length < 3000) {
    for (const b of page.boxes) {
      const w = b.x1 - b.x0, h = b.y1 - b.y0;
      if (b.curved || w > page.width * 0.97 || h > page.height * 0.8 || h < 7) continue;
      const key = [b.x0, b.y0, b.x1, b.y1].map(Math.round).join();
      if (seen.has(key)) continue;
      seen.add(key);
      const weak = !b.stroked;
      rules.push({ h: true, at: b.y0, from: b.x0, to: b.x1, weak }, { h: true, at: b.y1, from: b.x0, to: b.x1, weak });
      rules.push({ h: false, at: b.x0, from: b.y0, to: b.y1, weak }, { h: false, at: b.x1, from: b.y0, to: b.y1, weak });
    }
  }
  return mergeRules(rules);
}

const distinct = (values) => {
  const out = [];
  for (const v of values.sort((a, b) => a - b)) if (!out.length || v - out[out.length - 1] > NEAR * 1.6) out.push(v);
  return out;
};

/**
 * Grids of crossing lines. Each has column edges `xs`, row edges `ys` and
 * `cells`: merged areas with their row and column span.
 */
export function findGrids(rules) {
  const H = rules.filter((r) => r.h), V = rules.filter((r) => !r.h);
  if (!H.length || !V.length || H.length * V.length > 4e6) return [];
  const all = [...H, ...V], groups = new Groups(all.length);
  H.forEach((h, i) => V.forEach((v, j) => {
    if (v.at >= h.from - NEAR && v.at <= h.to + NEAR && h.at >= v.from - NEAR && h.at <= v.to + NEAR) groups.join(i, H.length + j);
  }));
  const grids = [];
  for (const ids of groups.lists()) {
    const hs = ids.filter((i) => i < H.length).map((i) => all[i]), vs = ids.filter((i) => i >= H.length).map((i) => all[i]);
    if (hs.length < 2 || vs.length < 1) continue;
    const xs = distinct([...vs.map((v) => v.at)]), ys = distinct([...hs.map((h) => h.at)]);
    // A table may leave its outer sides open.
    const left = Math.min(...hs.map((h) => h.from)), right = Math.max(...hs.map((h) => h.to));
    if (left < xs[0] - 10) xs.unshift(left);
    if (right > xs[xs.length - 1] + 10) xs.push(right);
    const top = Math.min(...vs.map((v) => v.from)), bottom = Math.max(...vs.map((v) => v.to));
    if (top < ys[0] - 10) ys.unshift(top);
    if (bottom > ys[ys.length - 1] + 10) ys.push(bottom);
    const R = ys.length - 1, C = xs.length - 1;
    if (R < 1 || C < 1 || R * C > 20000) continue;
    const wall = (x, y0, y1) => vs.some((v) => Math.abs(v.at - x) <= NEAR * 1.6 && v.from <= y0 + (y1 - y0) * 0.35 && v.to >= y1 - (y1 - y0) * 0.35);
    const floor = (y, x0, x1) => hs.some((h) => Math.abs(h.at - y) <= NEAR * 1.6 && h.from <= x0 + (x1 - x0) * 0.35 && h.to >= x1 - (x1 - x0) * 0.35);
    const cells = new Groups(R * C);
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      if (c + 1 < C && !wall(xs[c + 1], ys[r], ys[r + 1])) cells.join(r * C + c, r * C + c + 1);
      if (r + 1 < R && !floor(ys[r + 1], xs[c], xs[c + 1])) cells.join(r * C + c, (r + 1) * C + c);
    }
    const merged = cells.lists().map((list) => {
      const rr = list.map((i) => Math.floor(i / C)), cc = list.map((i) => i % C);
      const r0 = Math.min(...rr), r1 = Math.max(...rr), c0 = Math.min(...cc), c1 = Math.max(...cc);
      return { r0, r1, c0, c1, x0: xs[c0], x1: xs[c1 + 1], y0: ys[r0], y1: ys[r1 + 1], items: [] };
    });
    const strong = [...hs, ...vs].filter((r) => !r.weak).length / (hs.length + vs.length);
    grids.push({ xs, ys, rows: R, columns: C, cells: merged, strong, x0: xs[0], x1: xs[C], y0: ys[0], y1: ys[R] });
  }
  return dropNested(grids);
}

/** A grid drawn inside a cell of another one belongs to that cell's text flow. */
function dropNested(grids) {
  return grids.sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0));
}
export { union };
