// Draws text for the study file: question cards, the cover, and slides that have no picture.
// The browser shapes the Arabic letters; the result goes into the PDF as a picture.

import { letters, wordsOn } from "./words.js";

export const INK = "#20242e", SOFT = "#59606d", FORM = "#b4234f", LINE = "#d6dae2", WASH = "#fbeef2", MARK = "#ffe45c";
const FACE = '"Readex Pro",Tahoma,sans-serif', HEAD = 'Changa,"Readex Pro",Tahoma,sans-serif';
export const ready = () => Promise.all([`400 30px ${FACE}`, `600 30px ${FACE}`, `700 40px ${HEAD}`, `500 40px ${HEAD}`].map((f) => document.fonts.load(f, "يجي؟ Aa1").catch(() => {})));
const rtl = (t) => { const m = /[\u0590-\u08ff]|[A-Za-z]/.exec(t); return !m || m[0] > "\u0590"; };

function wrap(ctx, text, max) {
  const out = [];
  for (const line of String(text).split("\n")) {
    let now = "";
    for (const word of line.split(/\s+/)) { const next = now ? `${now} ${word}` : word; if (now && ctx.measureText(next).width > max) { out.push(now); now = word; } else now = next; }
    out.push(now);
  }
  return out;
}
/** A pen that moves down a page as it writes. */
export class Pen {
  constructor(width, height) { this.canvas = document.createElement("canvas"); this.canvas.width = width; this.canvas.height = height; this.ctx = this.canvas.getContext("2d"); this.ctx.fillStyle = "#fff"; this.ctx.fillRect(0, 0, width, height); this.y = 0; }
  text(text, { x = 0, width = this.canvas.width, size = 30, weight = 400, color = INK, head = false, gap = 1.62, align = null, most = 99, move = true } = {}) {
    const c = this.ctx; c.font = `${weight} ${size}px ${head ? HEAD : FACE}`; c.fillStyle = color; c.textBaseline = "alphabetic";
    let lines = wrap(c, text, width), y = this.y;
    if (lines.length > most) { lines = lines.slice(0, most); lines[most - 1] = `${lines[most - 1].replace(/\s*\S*$/, "")}…`; }
    for (const line of lines) {
      const right = rtl(text); c.direction = right ? "rtl" : "ltr"; c.textAlign = align || (right ? "right" : "left");
      y += size * gap; c.fillText(line, c.textAlign === "center" ? x + width / 2 : c.textAlign === "right" ? x + width : x, y - size * (gap - 1) * 0.62);
    }
    if (move) this.y = y;
    return y;
  }
  box(x, y, w, h, { fill, stroke, line = 2, r = 0 } = {}) { const c = this.ctx; c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = line; c.stroke(); } }
  bubble(x, y, r, letter, filled) {
    const c = this.ctx; c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = filled ? INK : "#fff"; c.fill(); c.strokeStyle = filled ? INK : FORM; c.lineWidth = 2; c.stroke();
    c.font = `500 ${r * 1.15}px ${HEAD}`; c.fillStyle = filled ? "#fff" : FORM; c.textAlign = "center"; c.direction = "rtl"; c.fillText(letter, x, y + r * 0.4);
  }
  /** The part that was written on, as a JPEG. */
  async blob(height = this.y, quality = 0.9) {
    const h = Math.max(1, Math.ceil(height)), cut = document.createElement("canvas"); cut.width = this.canvas.width; cut.height = h; cut.getContext("2d").drawImage(this.canvas, 0, 0);
    const blob = await new Promise((done, fail) => cut.toBlob((b) => (b ? done(b) : fail(new Error("canvas"))), "image/jpeg", quality)); const shape = { w: cut.width, h };
    cut.width = cut.height = this.canvas.width = this.canvas.height = 0;
    return Object.assign(blob, { shape });
  }
}

/** One question with its options, as a picture `width` wide. */
export async function card(q, width) {
  const pen = new Pen(width, 2200), pad = 34, right = rtl(q.text), inner = width - 2 * pad; pen.y = 20;
  pen.text(q.text, { x: pad, width: inner, size: 33, weight: 600 }); pen.y += 8;
  if (q.options.length) {
    const two = q.options.every((o) => o.length < 46), w = two ? (inner - 30) / 2 : inner;
    for (let i = 0; i < q.options.length; i += two ? 2 : 1) {
      const y = pen.y; let low = y;
      for (let k = i; k < Math.min(i + (two ? 2 : 1), q.options.length); k++) {
        const first = k === i, x = two && right === first ? pad + w + 30 : pad, on = k === q.right;
        pen.y = y; low = Math.max(low, pen.text(q.options[k], { x: right ? x : x + 58, width: w - 58, size: 29, weight: on ? 600 : 400, color: on ? INK : SOFT, move: false }));
        pen.bubble(right ? x + w - 24 : x + 24, y + 27, 19, letters(q.text)[k], on);
      }
      pen.y = low + 4;
    }
  }
  if (q.right < 0 && q.answer) pen.text(`الجواب: ${q.answer}`, { x: pad, width: inner, size: 30, weight: 600, color: FORM });
  pen.y += 18; pen.box(1.5, 1.5, width - 3, pen.y - 3, { stroke: "#b8c0cc", line: 2.5 });
  return pen.blob();
}
/** A small line under a question: the papers that asked it, and its answer where the paper does not show it. */
export async function note(width, text, answer = "") {
  const pen = new Pen(width, 400), pad = 6; if (answer) pen.text(answer, { x: pad, width: width - 2 * pad, size: 26, weight: 600 });
  pen.text(text, { x: pad, width: width - 2 * pad, size: 23, color: SOFT, most: 2 });
  return pen.blob(pen.y + 4);
}

/** The line above a slide: its number, its lecture, and how often it was asked about. */
export async function strip(width, number, unit, times) {
  const pen = new Pen(width, 66), c = pen.ctx; c.font = `700 34px ${HEAD}`; c.direction = "rtl";
  const w = c.measureText(number).width + 48; pen.box(width - w, 4, w, 54, { fill: INK }); c.fillStyle = "#fff"; c.textAlign = "center"; c.fillText(number, width - w / 2, 42);
  let left = 0; if (times) { c.font = `700 30px ${HEAD}`; c.fillStyle = FORM; c.textAlign = "left"; c.fillText(times, 0, 42); left = c.measureText(times).width + 24; }
  if (unit) { pen.y = -2; pen.text(unit, { x: left, width: width - w - 22 - left, size: 27, color: SOFT, most: 1 }); }
  return pen.blob(66);
}

/** A slide whose file has no pictures (PowerPoint, Word), as its text. */
export async function textSlide(slide, width = 1360) {
  const pad = 40, inner = width - 2 * pad, { title, body } = wordsOn(slide); let size = 31, pen;
  for (; ; size -= 2) { // smaller letters for a crowded slide
    pen = new Pen(width, 2600); pen.y = 24;
    pen.text(title, { x: pad, width: inner, size: size + 9, weight: 700, head: true, gap: 1.5, most: 3 }); pen.y += 6;
    pen.text(body, { x: pad, width: inner, size, gap: 1.62, most: Math.floor((2500 - pen.y) / (size * 1.62)) });
    if (pen.y < 1500 || size <= 19) break;
    pen.canvas.width = 0;
  }
  pen.y += 26; pen.box(1.5, 1.5, width - 3, pen.y - 3, { stroke: "#cfd2d8", line: 3 });
  return pen.blob();
}
