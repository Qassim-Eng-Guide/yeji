// Shows a question as it was cut out of its paper. Where the paper was wider than the screen its lines break between
// words, as they would on a narrower sheet, so that the print stays large enough to read. Every letter is the paper's own.

import { el } from "./words.js";

export const STEM = -1, ANSWER = -2;

/** The words of a cut in the order of reading; each knows its line, and the option it belongs to. */
function wordsIn(cut) {
  const out = []; let k = STEM;
  cut.lines.forEach((line, row) => {
    if (line.figure) { k = line.k; out.push({ line, row, x0: line.words[0][0], x1: line.words[0][1], k, figure: true }); return; }
    k = line.k === ANSWER ? ANSWER : line.k >= 0 ? line.k : k; const words = [...line.words].sort((a, b) => (cut.rtl ? b[1] - a[1] : a[0] - b[0]));
    words.forEach(([x0, x1, own], i) => { k = own ?? k; out.push({ line, row, x0, x1, k, gap: i ? (cut.rtl ? words[i - 1][0] - x1 : x0 - words[i - 1][1]) : null }); });
  });
  // Options in two columns, or wrapped in a column of their own, are put one after the other.
  const first = out.findIndex((w) => w.k >= 0), own = out.filter((w) => w.k >= 0); if (!complete(own)) return out;
  return [...out.slice(0, first), ...own.sort((a, b) => a.k - b.k), ...out.slice(first).filter((w) => w.k < 0)];
}
const complete = (words) => { const found = new Set(words.map((w) => w.k)); return found.size > 1 && Math.max(...found) === found.size - 1; };

/** The options that can be shown one by one: all of them, or none. */
export function optionsIn(cut) {
  if (!cut || cut.whole) return 0; const own = wordsIn(cut).filter((w) => w.k >= 0);
  return complete(own) ? new Set(own.map((w) => w.k)).size : 0;
}

/**
 * Where every piece of the cut goes in a box of a given width.
 * @param only an option, STEM for the question without its options, or null for all of it
 * @returns {{w:number, h:number, moves:number[][]}} moves: from x, y, w, h to x, y, w, h
 */
export function plan(cut, width, { only = null, size = 17, answer = true } = {}) {
  const { high } = cut, natural = size / high;
  if (cut.whole) { const h = !answer && cut.hide ? cut.hide : cut.h, s = Math.min(width / cut.w, natural * 1.2); return { w: width, h: h * s, moves: [[0, 0, cut.w, h, cut.rtl ? width - cut.w * s : 0, 0, cut.w * s, h * s]] }; }
  const words = wordsIn(cut).filter((w) => (only === null ? answer || w.k !== ANSWER : w.k === only)), edge = 0.16 * high, room = width / natural - 2 * edge, rows = []; let row = null, before = null;
  for (const w of words) {
    const wide = w.x1 - w.x0, joined = before && !w.figure && !before.figure && before.row === w.row && w.gap !== null, gap = joined ? Math.min(w.gap, 1.3 * high) : 0.34 * high;
    const short = before && before.row !== w.row && !before.figure && (cut.rtl ? before.x0 : cut.w - before.x1) > 0.4 * cut.w && w.k === before.k && w.k < 0; // the line before ended early: this one began anew on the paper as well
    if (!row || w.figure || before.figure || w.k !== before.k || short || row.x + gap + wide > room) { row = { x: 0, k: w.k, first: !before || w.k !== before.k || w.figure || before.figure, up: 0, down: 0, runs: [], figure: w.figure }; rows.push(row); }
    const run = row.runs.at(-1);
    if (row.runs.length && joined && run.last === before) { row.x += gap + wide; run.x0 = Math.min(run.x0, w.x0); run.x1 = Math.max(run.x1, w.x1); run.wide += gap + wide; run.last = w; } else { if (row.runs.length) row.x += gap; row.runs.push({ line: w.line, at: row.x, x0: w.x0, x1: w.x1, wide, last: w }); row.x += wide; }
    if (w.figure) { row.up = w.line.y1 - w.line.y0; row.down = 0; } else { row.up = Math.max(row.up, w.line.base - w.line.y0); row.down = Math.max(row.down, w.line.y1 - w.line.base); }
    before = w;
  }
  const moves = [], pad = 0.1 * high; let y = 0;
  rows.forEach((r, i) => {
    const s = natural * Math.min(1, room / Math.max(1, r.x)); if (i) y += (r.first ? 0.42 : 0.12) * high * natural;
    for (const run of r.runs) {
      const { line } = run, x = run.at * s, w = (run.x1 - run.x0 + 2 * pad) * s, h = (line.y1 - line.y0) * s, top = r.figure ? y : y + (r.up - (line.base - line.y0)) * s;
      moves.push([run.x0 - pad, line.y0, run.x1 - run.x0 + 2 * pad, line.y1 - line.y0, r.figure && r.k < 0 ? (width - w) / 2 : cut.rtl ? width - edge * natural - x - w + pad * s : edge * natural + x - pad * s, top, w, h]);
    }
    y += (r.up + r.down) * s;
  });
  return { w: width, h: Math.max(1, y), moves };
}

const open = async (bytes) => createImageBitmap(new Blob([bytes], { type: "image/jpeg" })); // decoded each time it is needed: phones have little memory for pictures
let line = Promise.resolve();

const sizes = new ResizeObserver((list) => { for (const { target } of list) target.box?.clip.lay(); }); // of a line without height: what is laid out must not change what is measured
const near = new IntersectionObserver((list) => { for (const { target, isIntersecting } of list) target.clip?.seen(isIntersecting); }, { rootMargin: "900px" });

/** An element that shows a cut, or a part of it. `bare` leaves out what gives the answer away; `reveal()` brings it back. */
export function clip(cut, { only = null, bare = false, answer = true, size, label = "", tag = "div", ...rest } = {}) {
  const canvas = el("canvas", { role: "img", ariaLabel: label }), gauge = el("i", { className: "gauge" }), box = el(tag, { ...rest, className: `clip ${rest.className || ""}`.trim() }, gauge, canvas); let laid = null, wide = 0, close = false, hidden = bare;
  const draw = () => {
    const mine = laid; line = line.then(async () => {
      if (mine !== laid || !close || !box.isConnected) return;
      const picture = await open((hidden && cut.bare) || cut.jpeg), scale = Math.min(2.5, devicePixelRatio || 1), c = canvas.getContext("2d");
      if (mine === laid) { canvas.width = Math.round(laid.w * scale); canvas.height = Math.round(laid.h * scale); c.imageSmoothingQuality = "high"; c.fillStyle = "#fff"; c.fillRect(0, 0, canvas.width, canvas.height); for (const [a, b, w, h, x, y, ww, hh] of laid.moves) c.drawImage(picture, a, b, w, h, x * scale, y * scale, ww * scale, hh * scale); }
      picture.close?.();
    }).catch(() => {});
  };
  box.clip = {
    lay() { const w = Math.floor(gauge.clientWidth); if (w < 40 || w === wide) return; wide = w; laid = plan(cut, w, { only, answer: answer || !hidden, size: size || (innerWidth < 560 ? 17 : 19) }); canvas.style.height = `${laid.h}px`; if (close) draw(); },
    seen(on) { close = on; if (on) draw(); else { canvas.width = canvas.height = 0; } },
  };
  box.reveal = () => { hidden = false; answer = true; wide = 0; box.clip.lay(); };
  gauge.box = box; sizes.observe(gauge); near.observe(box);
  return box;
}
