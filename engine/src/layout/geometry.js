// Small helpers shared by the layout steps. Boxes are {x0,y0,x1,y1}, y grows downwards.

export const width = (b) => b.x1 - b.x0;
export const height = (b) => b.y1 - b.y0;
export const area = (b) => Math.max(0, width(b)) * Math.max(0, height(b));
export const overlap = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);
export const inside = (a, b, slack = 1.5) => a.x0 >= b.x0 - slack && a.x1 <= b.x1 + slack && a.y0 >= b.y0 - slack && a.y1 <= b.y1 + slack;
export const union = (list) => list.reduce((u, b) => ({ x0: Math.min(u.x0, b.x0), y0: Math.min(u.y0, b.y0), x1: Math.max(u.x1, b.x1), y1: Math.max(u.y1, b.y1) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
/** The largest value over a list of any length: a sheet can have a million rows, and Math.max(...list) cannot. */
export const most = (list, of) => list.reduce((n, x) => Math.max(n, of(x)), 0);
export const median = (list) => (list.length ? [...list].sort((a, b) => a - b)[list.length >> 1] : 0);

/** Groups of connected indices, given a function that joins pairs. */
export class Groups {
  constructor(n) { this.parent = Array.from({ length: n }, (_, i) => i); }
  find(i) { while (this.parent[i] !== i) i = this.parent[i] = this.parent[this.parent[i]]; return i; }
  join(a, b) { this.parent[this.find(a)] = this.find(b); }
  lists() {
    const out = new Map();
    this.parent.forEach((_, i) => { const r = this.find(i); if (!out.has(r)) out.set(r, []); out.get(r).push(i); });
    return [...out.values()];
  }
}
