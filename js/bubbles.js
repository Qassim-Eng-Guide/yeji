// The answer sheet: one bubble for every slide. Dark ones were asked about, light ones come next.

const INK = "#2f323a", LIGHT = "#9298a4", FORM = "#e08aa2", BAND = "#fdf1f4", TEXT = "#b4234f";
const noise = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** Where every bubble goes on a sheet `w` wide and about `tall` high: from the right, in fives. */
export function lay(total, w, tall = w * (w < 520 ? 0.8 : 0.42), least = w < 520 ? 11 : 14) {
  const side = w < 520 ? 26 : Math.max(38, w * 0.045), wish = Math.min(w < 520 ? 24 : Math.max(32, w * 0.036), Math.max(least, Math.sqrt(((w - side) * tall) / total / 1.09)));
  let fives = 1; while ((w - side) / ((fives + 1) * 5.45) >= wish) fives++;
  const cols = fives * 5, step = (w - side) / (fives * 5.45), rows = Math.ceil(total / cols);
  return { total, w, side, cols, step, rows, h: Math.ceil(rows * step + 4), place: (i) => { const c = i % cols, r = Math.floor(i / cols); return [w - side - (c + Math.floor(c / 5) * 0.45 + 0.5) * step, (r + 0.5) * step + 2]; } };
}

/** @param {(i:number)=>number} mark 2 asked, 1 next, 0 neither @param {(i:number)=>number} [shown] how much of the pencil is drawn, 0 to 1 */
export function draw(c, { total, w, cols, step: s, rows, h, place }, mark, shown = () => 1) {
  const r = s * 0.37;
  c.fillStyle = "#fff"; c.fillRect(0, 0, w, h);
  c.fillStyle = BAND; for (let row = 0; row < rows; row += 2) c.fillRect(0, row * s + 2, w, s);
  c.fillStyle = TEXT; c.font = `500 ${w > 1000 ? s * 0.5 : Math.min(13, s * 0.62)}px Changa,Tahoma,sans-serif`; c.textAlign = "right"; c.textBaseline = "middle"; c.direction = "ltr";
  for (let row = 0; row < rows; row++) c.fillText(row * cols + 1, w - 3, (row + 0.5) * s + 3);
  c.lineCap = "round";
  for (let i = 0; i < total; i++) {
    const [x, y] = place(i), kind = mark(i), on = kind ? shown(i) : 0;
    c.beginPath(); c.arc(x, y, r, 0, 7); c.strokeStyle = FORM; c.lineWidth = Math.max(0.8, s * 0.055); c.stroke();
    if (!on) continue;
    // pencil: a dark middle, and strokes back and forth that leave the line here and there, as hands do
    const dark = kind === 2, tilt = 0.45 + noise(i) * 0.6, dx = Math.cos(tilt), dy = Math.sin(tilt), lines = dark ? 7 : 5, reach = r * (dark ? 1.06 : 0.9);
    if (dark) { c.fillStyle = INK; c.beginPath(); c.arc(x, y, r * 0.9 * on, 0, 7); c.fill(); }
    c.strokeStyle = dark ? INK : LIGHT; c.lineWidth = r * (dark ? 0.24 : 0.25); c.lineJoin = "round"; c.beginPath();
    for (let k = 0; k < lines * on; k++) {
      const o = ((k + 0.5) / lines - 0.5) * 1.9 * r, half = Math.sqrt(Math.max(0.04 * r * r, reach * reach - o * o)) * (0.96 + noise(i + k * 7) * 0.16), flip = k % 2 ? -1 : 1;
      c[k ? "lineTo" : "moveTo"](x - dy * o - dx * half * flip, y + dx * o - dy * half * flip); c.lineTo(x - dy * o + dx * half * flip, y + dx * o + dy * half * flip);
    }
    c.stroke();
  }
}

/** A sheet on the page, which follows the width of its place and tells about the slide that is pointed at. */
export class Sheet {
  constructor(canvas, tell, note, press) {
    Object.assign(this, { canvas, marks: new Map(), shown: null, frame: 0, still: matchMedia("(prefers-reduced-motion:reduce)") });
    const at = (e) => { const b = canvas.getBoundingClientRect(); return this.at(e.clientX - b.left, e.clientY - b.top); }, point = (e) => { const id = at(e); note.textContent = id < 0 ? "" : tell(id); };
    canvas.addEventListener("pointermove", point); canvas.addEventListener("pointerdown", point); canvas.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") note.textContent = ""; });
    if (press) canvas.addEventListener("click", (e) => { const id = at(e); if (id >= 0) press(id); });
    new ResizeObserver(() => this.fit()).observe(canvas.parentElement);
    document.fonts?.ready.then(() => this.paint());
  }
  fit(force) {
    const w = this.canvas.parentElement.clientWidth; if (!w || !this.total || (w === this.plan?.w && !force)) return;
    this.plan = lay(this.total, w);
    const d = Math.min(3, devicePixelRatio || 1); this.canvas.width = Math.round(w * d); this.canvas.height = Math.round(this.plan.h * d); this.canvas.style.height = `${this.plan.h}px`; this.ctx = this.canvas.getContext("2d"); this.ctx.scale(d, d);
    this.paint();
  }
  at(x, y) { const p = this.plan; if (!p) return -1; const r = Math.floor((y - 2) / p.step); for (let i = Math.max(0, r * p.cols); i < Math.min(p.total, (r + 1) * p.cols); i++) if (Math.abs(p.place(i)[0] - x) < p.step / 2) return i; return -1; }
  /** @param {Map<number, 1|2>} marks @param {boolean} slow shade them one after another */
  set(total, marks, slow = false) {
    cancelAnimationFrame(this.frame);
    const before = this.total === total ? this.shown : null; this.shown = new Float32Array(total); this.marks = marks;
    if (this.total !== total) { this.total = total; this.fit(true); }
    if (!slow || this.still.matches) { this.shown.fill(1); return this.paint(); }
    const list = [...marks.keys()].filter((i) => { const old = before?.[i] || 0; this.shown[i] = old; return old < 1; }), began = performance.now(), each = Math.min(28, 1500 / Math.max(1, list.length));
    const tick = (now) => { let busy = false; list.forEach((id, k) => { const t = Math.min(1, Math.max(0, (now - began - k * each) / 170)); this.shown[id] = t; busy ||= t < 1; }); this.paint(); if (busy) this.frame = requestAnimationFrame(tick); else this.shown.fill(1); };
    this.frame = requestAnimationFrame(tick);
  }
  clear() { this.shown?.fill(0); this.marks = new Map(); this.paint(); }
  paint() { if (this.ctx && this.plan) draw(this.ctx, this.plan, (i) => this.marks.get(i) || 0, (i) => this.shown[i]); }
}
