// Cuts every question out of its exam paper, as it was printed, so that it can be pasted under its slide.

const WEIGHT = [0, 6, 0.4]; // paper, ink, and highlighter or pen
const loadEngine = () => import("../engine/src/env-browser.js"), STEM = -1, ANSWER = -2;
const overlap = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);
const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1] || 0;
const jpeg = async (canvas, quality) => { const blob = await new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error("canvas"))), "image/jpeg", quality)); return new Uint8Array(await blob.arrayBuffer()); };
const sheet = (w, h) => { const canvas = document.createElement("canvas"); canvas.width = Math.max(1, Math.round(w)); canvas.height = Math.max(1, Math.round(h)); const ctx = canvas.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height); return { canvas, ctx }; };
const picture = (pixels, w, h) => { const s = sheet(w, h); s.ctx.putImageData(new ImageData(pixels, w, h), 0, 0); return s.canvas; };

/** One page of a paper: where its ink is, and where one line ends and the next begins. */
class Page {
  constructor({ colour, bare, width, height }, lines, high, photo) {
    Object.assign(this, { w: width, h: height, H: high, photo, colour: picture(colour, width, height), pixels: colour, bare: bare && picture(bare, width, height) });
    this.ink = new Uint8Array(width * height); const from = bare || colour;
    for (let i = 0, k = 0; k < this.ink.length; k++, i += 4) if (from[i] * 77 + from[i + 1] * 150 + from[i + 2] * 29 < 150 * 256) this.ink[k] = 1;
    if (bare) for (let k = 0, i = 0; k < this.ink.length; k++, i += 4) if (!this.ink[k] && Math.abs(bare[i] - colour[i]) + Math.abs(bare[i + 1] - colour[i + 1]) + Math.abs(bare[i + 2] - colour[i + 2]) > 90) this.ink[k] = 2; // highlighter or pen: no ink, though not to be cut through without need
    this.lines = lines.map((l) => ({ ...l, c: (l.y0 + l.y1) / 2 })); this.edges = new Map();
  }
  close() { this.colour.width = this.colour.height = 0; if (this.bare) this.bare.width = this.bare.height = 0; }
  row(y, x0, x1) { let n = 0; for (let k = y * this.w + Math.max(0, x0 | 0), end = y * this.w + Math.min(this.w, x1 | 0); k < end; k++) n += this.ink[k] & 1; return n; }
  column(x, y0, y1) { let n = 0; for (let k = (y0 | 0) * this.w + x, end = (y1 | 0) * this.w; k < end; k += this.w) n += this.ink[k] & 1; return n; }
  /** The line next above, or below, in the same column. */
  next(line, down) {
    let best = null;
    for (const l of this.lines) { const gap = down ? l.c - line.c : line.c - l.c; if (l !== line && gap > 0.45 * this.H && overlap(l.x0, l.x1, line.x0, line.x1) > 0.12 * Math.min(l.x1 - l.x0, line.x1 - line.x0) && (!best || gap < Math.abs(best.c - line.c))) best = l; }
    return best;
  }
  /**
   * The path of scissors between two lines, from the left of the page to its right, around the tails and the marks of
   * letters: one row for every other column. `least` and `most` are its highest and lowest points.
   */
  between(a, b) {
    const H = this.H, key = `${a?.c}/${b?.c}/${a?.x0}/${b?.x0}`; if (this.edges.has(key)) return this.edges.get(key);
    // Above the first line of a question the scissors keep close to it: a line in between that nobody could read belongs to the question before.
    const near = a && b && b.y0 - a.y1 < (b.start ? 0.75 : 2.2) * H, from = Math.max(0, Math.round(near ? a.c + 0.12 * (b.c - a.c) : b ? Math.max(b.y0 - 1.1 * H, a ? a.c + 0.3 * H : 0) : a.y1 - 0.2 * H)), to = Math.min(this.h - 1, Math.round(near ? b.c - 0.12 * (b.c - a.c) : b ? b.y0 + 0.2 * H : a.y1 + 0.8 * H));
    const rows = Math.max(1, to - from + 1), cols = this.w >> 1, want = near ? 0.5 * rows : b ? rows * 0.7 : rows * 0.4, cost = new Float32Array(rows), back = new Int8Array(rows * cols); let last = new Float32Array(rows);
    for (let x = 0; x < cols; x++) {
      for (let r = 0; r < rows; r++) {
        const k = (from + r) * this.w + 2 * x; let best = last[r], step = 0; if (r && last[r - 1] + 0.3 < best) { best = last[r - 1] + 0.3; step = -1; } if (r + 1 < rows && last[r + 1] + 0.3 < best) { best = last[r + 1] + 0.3; step = 1; }
        cost[r] = best + WEIGHT[this.ink[k]] + WEIGHT[this.ink[k + 1]] + (0.012 * Math.abs(r - want)) / H; back[x * rows + r] = step;
      }
      last = cost.slice();
    }
    let r = 0; for (let k = 1; k < rows; k++) if (last[k] < last[r]) r = k;
    const path = new Uint16Array(cols); for (let x = cols - 1; x >= 0; x--) { path[x] = from + r; r += back[x * rows + r]; }
    const edge = { path, least: Math.min(...path), most: Math.max(...path) }; this.edges.set(key, edge); return edge;
  }
  /** Has someone marked this place, with a highlighter or a pen? */
  marked(x0, x1, y0, y1) { let n = 0; for (let y = Math.max(0, y0 | 0); y < Math.min(this.h, y1); y++) for (let k = y * this.w + Math.max(0, x0 | 0), end = y * this.w + Math.min(this.w, x1 | 0); k < end; k++) if (this.ink[k] === 2) n++; return n > 0.1 * this.H * this.H; }
  /** A straight edge, where there is nothing to go around. */
  flat(y) { y = Math.max(0, Math.min(this.h, Math.round(y))); return { path: new Uint16Array(this.w >> 1).fill(y), least: y, most: y }; }
  /** How far the ink of these rows reaches beyond a line: numbers in the margin are now and then not read. */
  reach(x, step, y0, y1) {
    let last = x, blank = 0;
    for (let k = x + step; k > 1 && k < this.w - 1 && Math.abs(k - x) < 5 * this.H; k += step) {
      const n = this.column(k, y0, y1); if (n > 0.8 * (y1 - y0)) break; // the frame around the page
      if (n) { last = k; blank = 0; } else if (++blank > 1.7 * this.H) break;
    }
    return last;
  }
  /** Groups of ink on a line, as [x0, x1], from left to right. */
  words(x0, x1, y0, y1, gap) {
    const out = []; let open = null, blank = 0;
    for (let x = Math.max(0, x0 | 0); x <= Math.min(this.w - 1, x1 | 0); x++) { if (this.column(x, y0, y1)) { if (!open) out.push((open = [x, x])); open[1] = x; blank = 0; } else if (open && ++blank > gap) open = null; }
    return out;
  }
  /** Where the ink of a place begins and ends. */
  bounds(x0, x1, y0, y1) {
    let a = x1, b = x0, c = y1, d = y0, n = 0;
    for (let y = Math.max(0, y0 | 0); y < Math.min(this.h, y1); y++) for (let x = Math.max(0, x0 | 0), k = y * this.w + x; x < Math.min(this.w, x1); x++, k++) if (this.ink[k] & 1) { n++; if (x < a) a = x; if (x > b) b = x; if (y < c) c = y; if (y > d) d = y; }
    return n > 0.25 * this.H * this.H && (b - a > 1.5 * this.H || d - c > 1.5 * this.H) ? { x0: a - 2, x1: b + 3, y0: c - 2, y1: d + 3 } : null;
  }
  /** Prints coloured letters black, where their colour gives the answer away. */
  blacken([x0, y0, x1, y1]) {
    if (!this.bare) { const s = sheet(this.w, this.h); s.ctx.drawImage(this.colour, 0, 0); this.bare = s.canvas; }
    const x = Math.max(0, Math.floor(x0) - 2), y = Math.max(0, Math.floor(y0) - 2), w = Math.ceil(x1 - x0) + 4, h = Math.ceil(y1 - y0) + 4, ctx = this.bare.getContext("2d"), part = ctx.getImageData(x, y, w, h), p = part.data;
    for (let i = 0; i < p.length; i += 4) p[i] = p[i + 1] = p[i + 2] = Math.min(p[i], p[i + 1], p[i + 2]);
    ctx.putImageData(part, x, y);
  }
  /** The share of coloured ink among the ink of a place: an answer that is printed in red. */
  tinted([x0, y0, x1, y1]) {
    let ink = 0, tint = 0; const p = this.pixels;
    for (let y = Math.max(0, y0 | 0); y < Math.min(this.h, y1); y++) for (let x = Math.max(0, x0 | 0), i = 4 * (y * this.w + x); x < Math.min(this.w, x1); x++, i += 4) { const most = Math.max(p[i], p[i + 1], p[i + 2]), least = Math.min(p[i], p[i + 1], p[i + 2]); if (least < 140) { ink++; if (most - least > 70) tint++; } }
    return ink > 12 ? tint / ink : 0;
  }
}

/** The pieces of one question on one page, from the lines it stands on. */
function pieces(page, lines) {
  const { H } = page, runs = [];
  if (!page.photo) { // the upper part of a fraction stands before the line it belongs to
    const down = [...lines].sort((a, b) => a.c - b.c);
    for (let i = down.length - 2; i >= 0; i--) { const l = down[i], after = down[i + 1], step = after.c - l.c; if (l.k !== after.k && !l.start && step > 0.2 * H && step < 0.85 * H && (!i || l.c - down[i - 1].c > 1.1 * step) && overlap(l.x0, l.x1, after.x0, after.x1 + 3 * H) > 0) l.k = after.k; }
  }
  for (const line of lines) { if (!runs.length || line.c < runs.at(-1)[0].c - 0.6 * H) runs.push([]); runs.at(-1).push(line); } // (what stands higher than its beginning is in the next column)
  const beside = page.lines.some((a) => page.lines.some((b) => a.q >= 0 && b.q >= 0 && a.q !== b.q && overlap(a.y0, a.y1, b.y0, b.y1) > 0.5 * H && overlap(a.x0, a.x1, b.x0, b.x1) < 0)); // two columns
  return runs.map((run) => {
    const own = new Set(run), within = (edge, x0, x1) => { let least = Infinity, most = 0; for (let x = Math.max(0, x0 >> 1); x < Math.min(edge.path.length, x1 >> 1); x++) { least = Math.min(least, edge.path[x]); most = Math.max(most, edge.path[x]); } return least === Infinity ? edge : { least, most }; }, first = run.reduce((a, b) => (b.y0 < a.y0 ? b : a)), low = run.reduce((a, b) => (b.y1 > a.y1 ? b : a)), x0 = Math.min(...run.map((l) => l.x0)), x1 = Math.max(...run.map((l) => l.x1));
    const span = { x0, x1, c: 0, y0: 0, y1: 0 }, above = page.next({ ...span, c: first.c }, false), below = page.next({ ...span, c: low.c }, true), top = page.between(above, first);
    let bottom, drawn = false;
    if (below && !own.has(below) && (below.start || below.y0 - low.y1 < 2.2 * H)) { bottom = page.between(low, below); drawn = !page.photo && below.y0 - low.y1 > 2.6 * H; }
    else { // nothing follows closely: a figure under the question belongs to it
      const edge = below ? page.between(low, below) : null, end = edge ? edge.least : page.h - 1, rest = page.photo ? Math.min(end, low.y1 + 0.8 * H) : end; let y1 = low.y1 + 0.4 * H;
      for (let y = Math.round(low.y1), blank = 0; y < rest; y++) { if (page.row(y, x0 - 2 * H, x1 + 2 * H) > 1) { y1 = y + 0.4 * H; blank = 0; } else if (++blank > 2.2 * H) break; }
      drawn = y1 > low.y1 + 1.4 * H; bottom = edge && y1 > end ? edge : page.flat(y1);
    }
    // Lines with their words, for narrow screens.
    const list = run.map((line) => {
      const up = page.next(line, false), down = page.next(line, true), a = line === first ? top : page.between(up, line), b = line === low && !drawn ? bottom : down ? page.between(line, down) : page.flat(line.y1 + 0.4 * H);
      const y0 = Math.max(within(top, x0, x1).least, Math.min(within(a, line.x0, line.x1).least, line.y0)), y1 = Math.min(within(bottom, x0, x1).most, Math.max(within(b, line.x0, line.x1).most, line.y1));
      const alone = !page.lines.some((l) => l !== line && Math.abs(l.c - line.c) < 0.5 * H), left = alone ? page.reach(Math.round(line.x0), -1, y0, y1) : line.x0 - 0.2 * H, right = alone ? page.reach(Math.round(line.x1), 1, y0, y1) : line.x1 + 0.2 * H;
      const marks = page.words(left, right, y0, y1, 0.2 * H), words = [];
      for (const [a, b] of marks) { // ink that is one word stays together
        const word = line.words?.reduce((best, w) => (overlap(a, b, w[0], w[2]) > (best ? overlap(a, b, best[0], best[2]) : 0) ? w : best), null), before = words.at(-1), k = word ? word[4] : line.words ? null : line.k;
        if (before && ((word && before.word === word) || a - before.x1 < 0.2 * H)) { before.x1 = b; before.k ??= k; before.word ??= word; } else words.push({ x0: a, x1: b, k, word });
      }
      for (let i = words.length - 1; i >= 0; i--) if (words[i].k === null) { // a letter that nobody could read belongs to what stands closer to it
        const [l, r] = [words[i - 1], words[i + 1]], gl = l ? words[i].x0 - l.x1 : Infinity, gr = r ? r.x0 - words[i].x1 : Infinity, far = words.slice(0, i).reverse().find((w) => w.k !== null); words[i].k = gr < gl ? r.k : (l?.k ?? far?.k ?? null);
      }
      let ink0 = y1, ink1 = y0; for (const w of words) { const a0 = within(a, w.x0, w.x1).most, b0 = within(b, w.x0, w.x1).least; for (let y = Math.max(y0, a0) | 0; y < Math.min(y1, b0); y++) if (page.row(y, w.x0, w.x1 + 1)) { if (y < ink0) ink0 = y; if (y > ink1) ink1 = y; } }
      return { y0, y1, ink0: ink0 < ink1 ? ink0 - 0.12 * H : y0, ink1: ink0 < ink1 ? ink1 + 0.12 * H : y1, x0: Math.min(left, line.x0), x1: Math.max(right, line.x1), words, k: line.k, c: line.c, base: line.base };
    });
    const inner = { x0: Math.min(...list.map((l) => l.x0)) - 0.5 * H, x1: Math.max(...list.map((l) => l.x1)) + 0.5 * H }, peers = page.lines.filter((l) => l.q >= 0 && (!beside || overlap(l.x0, l.x1, x0, x1) > 0.3 * Math.min(l.x1 - l.x0, x1 - x0)));
    const strip = { x0: Math.max(0, Math.min(inner.x0, ...peers.map((l) => l.x0 - 0.5 * H))), x1: Math.min(page.w, Math.max(inner.x1, ...peers.map((l) => l.x1 + 0.5 * H))) };
    // The whole width of the text, for what was not read must not be lost; only the frame of the page and the table beside it stay out.
    const y0 = within(top, x0, x1).most, y1 = within(bottom, x0, x1).least, far = (x, end, step) => { let last = end; if (page.photo) for (let k = Math.round(x); step * (end - k) > 0 && k > 0 && k < page.w; k += step) if (page.column(k, y0, y1) > 0.6 * (y1 - y0)) { last = k - 3 * step; break; } return last; };
    Object.assign(inner, { x0: far(Math.max(0, x0), strip.x0, -1), x1: far(x1, strip.x1, 1) });
    const span0 = within(top, inner.x0, inner.x1).least, span1 = within(bottom, inner.x0, inner.x1).most;
    // What must stay in one piece: drawings, and formulas that stand on several rows. One drawing that stands beside the lines keeps the whole question as it is.
    const rows = [], join = (a, l) => Object.assign(a, { figure: true, x0: Math.min(a.x0, l.x0), x1: Math.max(a.x1, l.x1), ink0: Math.min(a.ink0, l.ink0), ink1: Math.max(a.ink1, l.ink1), c: Math.max(a.c, l.c), y1: Math.max(a.y1, l.y1) });
    list.forEach((l, i) => {
      const from = i ? list[i - 1].y1 : span0, box = l.y0 - from > 1.6 * H && page.bounds(inner.x0, inner.x1, from, l.y0); if (box) rows.push({ figure: true, k: STEM, x0: box.x0, x1: box.x1, ink0: box.y0, ink1: box.y1, c: (box.y0 + box.y1) / 2 });
      if (l.ink1 - l.ink0 > (l.k >= 0 ? 3 : 2.3) * H * (page.photo ? 1.5 : 1)) { const all = page.bounds(inner.x0, inner.x1, l.y0, l.y1); if (all) Object.assign(l, { figure: true, x0: all.x0, x1: all.x1, ink0: all.y0, ink1: all.y1 }); }
      const before = rows.at(-1), step = before ? l.c - before.c : 0, touch = before && before.k === l.k && overlap(l.x0 - 2 * H, l.x1 + 2 * H, before.x0, before.x1) > 0;
      if (touch && ((before.figure && l.figure) || (!page.photo && step > 0.2 * H && step < 0.85 * H))) join(before, l); else rows.push(l);
    });
    const foot = list.length ? list.at(-1).y1 : span0, under = span1 - foot > 1.6 * H && page.bounds(inner.x0, inner.x1, foot, span1); if (under) rows.push({ figure: true, k: STEM, x0: under.x0, x1: under.x1, ink0: under.y0, ink1: under.y1 });
    let whole = !page.photo && !beside && run.some((a) => a.k === STEM && run.some((b) => b.k === STEM && Math.abs(a.c - b.c) < 0.9 * H && b.x0 - a.x1 > 1.5 * H)); if (!beside && !page.photo) for (const l of rows) if (!l.figure) { const loose = l.words.filter((w) => !run.some((r) => overlap(w.x0, w.x1, r.x0 - 0.3 * H, r.x1 + 0.3 * H) > 0)); if (loose.reduce((n, w) => n + w.x1 - w.x0, 0) > 1.5 * H) whole = true; }
    return { top, bottom, y0: span0, y1: span1, inner, strip, rows, whole };
  });
}

/**
 * @param source { file, password, pdf }
 * @param plan [{ number, width, height, view, lines: [{ x0, y0, x1, y1, base, q, k, words }] }] pages in points; `q` is the question a line
 *   belongs to, `k` its option (-1 for the question itself, -2 for a written answer), `words` the same for each word: [x0, y0, x1, y1, k, vague],
 *   vague where the letter of the option had to be guessed
 * @param count how many questions there are
 * @returns {Promise<object[]>} for each question { w, h, high, rtl, lines, jpeg, bare, right, hide, whole }, or nothing where it could not be cut.
 *   `bare` is the picture without what gives the answer away, `hide` the row from which a written answer shows, `whole` tells that it must not be laid out anew
 */
export async function cut(source, plan, count, { signal, onCut, rtl = true } = {}) {
  const { openPdf, openImage, paint, scan } = await loadEngine(), parts = Array.from({ length: count }, () => []), out = Array(count).fill(null), pages = plan.filter((p) => p.lines.some((l) => l.q >= 0));
  if (!pages.length) return out;
  const last = new Map(); for (const p of pages) for (const l of p.lines) if (l.q >= 0) last.set(l.q, p);
  const doc = source.pdf ? await openPdf(source.file, source.password, { canvasMaxAreaInBytes: 4 * 2600 * 2600 }) : null, image = doc ? null : await openImage(await source.file.arrayBuffer(), source.file.type || "image/jpeg");
  try {
    for (const [at, p] of pages.entries()) {
      if (signal?.aborted) return out;
      const high = middle(p.lines.map((l) => l.high || l.y1 - l.y0)) || 12, wide = Math.max(1000, p.view ? Math.min(1700, (p.width * 28) / high) : Math.min(2200, (p.width * 36) / high)), scale = wide / p.width, turn = p.view?.turn || 0, up = (v) => v * scale;
      let drawn;
      if (doc) { const page = await doc.getPage(p.number); drawn = await doc.sound(paint(page, scale, turn)); page.cleanup(); } else drawn = image.paint((scale * p.width) / (turn % 180 ? image.height : image.width), turn);
      const lines = p.lines.map((l) => ({ ...l, x0: up(l.x0), y0: up(l.y0), x1: up(l.x1), y1: up(l.y1), base: up(l.base), words: l.words?.map((w) => [up(w[0]), up(w[1]), up(w[2]), up(w[3]), w[4], w[5]]) }));
      const places = lines.flatMap((l) => (l.q < 0 ? [] : l.words ? l.words.filter((w) => w[4] >= 0).map((w) => ({ q: l.q, k: w[4], vague: w[5], box: w.slice(0, 4) })) : l.k >= 0 ? [{ q: l.q, k: l.k, box: [l.x0, l.y0, l.x1, l.y1] }] : []));
      const seen = await scan(drawn, { photo: !!p.view, tilt: p.view?.tilt || null, places: places.map((s) => s.box), lines: lines.map((l) => [l.x0, l.y0, l.x1, l.y1]) }), page = new Page(seen, lines, up(high), !!p.view);
      places.forEach((s, i) => { s.mark = seen.marks[i]; if (!p.view) s.tint = page.tinted(s.box); }); for (const s of places) if (s.tint > 0.45 && !places.some((o) => o.q === s.q && o.k !== s.k && o.tint > 0.2)) page.blacken(s.box);
      for (const q of new Set(lines.filter((l) => l.q >= 0).map((l) => l.q))) {
        for (const piece of pieces(page, page.lines.filter((l) => l.q === q))) {
          const { strip, inner, y0: top, y1: bottom } = piece, w = strip.x1 - strip.x0, h = bottom - top; if (w < 20 || h < 6) continue;
          const shape = new Path2D(), from = Math.max(0, inner.x0 >> 1), to = Math.min(piece.top.path.length - 1, inner.x1 >> 1); // along the two paths of the scissors
          for (let x = from; x <= to; x++) shape.lineTo(2 * x - strip.x0, piece.top.path[x] - top); for (let x = to; x >= from; x--) shape.lineTo(2 * x - strip.x0, piece.bottom.path[x] - top); shape.closePath();
          const take = (from) => { const s = sheet(w, h); s.ctx.clip(shape); s.ctx.drawImage(from, strip.x0, top, w, h, 0, 0, w, h); return s.canvas; };
          const part = { w, h, high: up(high), whole: piece.whole, colour: take(page.colour), bare: page.bare && take(page.bare), marked: page.bare && page.marked(strip.x0, strip.x1, top, bottom), spots: places.filter((s) => s.q === q), rows: piece.rows.map((l) => ({ figure: !!l.figure, y0: Math.max(0, l.ink0 - top), y1: Math.min(h, l.ink1 - top), base: (l.figure ? l.ink1 : l.base) - top, k: l.k ?? STEM, words: l.figure ? [[l.x0 - strip.x0, l.x1 - strip.x0, null]] : l.words.map((b) => [b.x0 - strip.x0, b.x1 - strip.x0, b.k]) })) };
          parts[q].push(part);
        }
        if (last.get(q) === p && parts[q].length) { out[q] = await join(parts[q], rtl); parts[q] = []; }
      }
      page.close(); onCut?.(at + 1, pages.length);
      await new Promise((next) => setTimeout(next)); // a breath for the screen
    }
  } finally { image?.close(); await doc?.close(); }
  return out;
}

/** Pieces of one question, under one another, as one picture. */
async function join(parts, rtl) {
  const spots = parts.flatMap((p) => p.spots), w = Math.round(Math.max(...parts.map((p) => p.w))), h = Math.round(parts.reduce((n, p) => n + p.h, 0)), whole = sheet(w, h), hidden = parts.some((p) => p.marked) || (parts.some((p) => p.bare) && spots.some((s) => s.mark > 0.05 || s.tint > 0.2)) ? sheet(w, h) : null, lines = []; let y = 0;
  for (const p of parts) {
    const x = rtl ? w - p.w : 0; whole.ctx.drawImage(p.colour, x, y); hidden?.ctx.drawImage(p.bare || p.colour, x, y);
    for (const l of p.rows) lines.push({ ...(l.figure && { figure: true }), y0: Math.round(y + l.y0), y1: Math.round(y + l.y1), base: Math.round(y + l.base), k: l.k, words: l.words.map(([a, b, k]) => [Math.round(x + a), Math.round(x + b), k ?? null]) });
    y += p.h; p.colour.width = p.colour.height = 0; if (p.bare) p.bare.width = p.bare.height = 0;
  }
  // Which option is highlighted, or printed in a colour of its own?
  const of = (what) => { const all = new Map(); for (const s of new Set(spots)) { const area = (s.box[2] - s.box[0]) * (s.box[3] - s.box[1]), a = all.get(s.k) || [0, 0]; a[0] += (s[what] || 0) * area; a[1] += area; all.set(s.k, a); } return [...all].map(([k, [sum, n]]) => ({ k, v: n ? sum / n : 0 })).sort((a, b) => b.v - a.v); };
  const size = (list) => list.reduce((n, s) => n + (s.box[2] - s.box[0]) * (s.box[3] - s.box[1]), 0), covered = (k) => { const own = spots.filter((s) => s.k === k); return size(own.filter((s) => s.mark > 0.35)) / (size(own) || 1); }; // (an option of which only some words are marked is two that were read as one)
  const alone = (list, least, ratio) => (list.length > 1 && list[0].v > least && list[0].v > ratio * list[1].v ? list[0].k : -1), marked = alone(of("mark"), 0.3, 2), found = marked >= 0 ? (covered(marked) > 0.85 ? marked : -1) : alone(of("tint"), 0.45, 3), right = spots.some((s) => s.k === found && s.vague) ? -1 : found, answer = lines.find((l) => l.k === ANSWER || (l.words.length && l.words.every((w) => w[2] === ANSWER)));
  const result = { w, h, high: Math.round(parts[0].high), rtl, right, hide: answer ? answer.y0 : 0, whole: parts.some((p) => p.whole), lines, jpeg: await jpeg(whole.canvas, 0.8), bare: null };
  if (hidden) result.bare = await jpeg(hidden.canvas, 0.8);
  for (const c of [whole, hidden]) if (c) c.canvas.width = c.canvas.height = 0;
  return result;
}
