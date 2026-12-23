// The study file: a cover, the slides that were asked about with their questions, the questions whose slide was not found, then the next slides, two on a page.

import { PdfOut } from "./pdf-out.js";
import { Pen, card, note, strip, ready, INK, SOFT, FORM, LINE, WASH } from "./draw.js";
import { lay, draw } from "./bubbles.js";
import { count, answerOf, fromOf, unsure } from "./words.js";

const W = 595, H = 842, M = 26, INNER = W - 2 * M, PX = 1360, PAD = 8;

async function cover({ name, total, asked, lost, next, marks, rows, tested, papers }) {
  const pen = new Pen(PX, 1978), c = pen.ctx, questions = rows.reduce((n, r) => n + r.questions, lost);
  pen.box(3, 3, PX - 6, 1972, { stroke: INK, line: 3 }); pen.box(12, 12, PX - 24, 1954, { stroke: INK, line: 3 });
  pen.y = 44; pen.text(name || "ملف المذاكرة", { x: 60, width: PX - 120, size: 78, weight: 700, head: true, gap: 1.35, most: 2 });
  pen.text(`${count(questions, "question")} من ${papers.join("، ")}`, { x: 60, width: PX - 120, size: 30, color: SOFT, most: 2 }); pen.y += 24;
  const line = (n, text, on) => { const y = pen.y; pen.box(60, y, PX - 120, 108, { fill: on ? INK : WASH }); c.direction = "rtl"; c.textAlign = "right"; c.fillStyle = on ? "#fff" : INK; c.font = "700 64px Changa,Tahoma"; c.fillText(n, PX - 90, y + 76); const w = Math.max(130, c.measureText(n).width + 34); c.font = '400 32px "Readex Pro",Tahoma'; c.fillText(text, PX - 90 - w, y + 66); pen.y = y + 122; };
  line(asked, "السلايدات اللي جت منها الأسئلة. ابدأ بها، وتحت كل سلايد أسئلته.", true);
  if (lost) line(lost, `${lost === 1 ? "سؤال ما لقيت له سلايد" : lost === 2 ? "سؤالين ما لقيت لهم سلايد" : "من الأسئلة ما لقيت لها سلايد"}، وتلقاها بعدها.`, false);
  if (next) line(next, "الأقرب لها. ما جا منها شيء للحين، فخلها بعدها.", false);
  pen.y += 10;
  const plan = lay(total, PX - 120, rows.length > 1 ? 480 : 900, 17);
  if (pen.y + plan.h < 1500) { c.save(); c.translate(60, pen.y); draw(c, plan, (i) => marks.get(i) || 0); c.restore(); pen.y += plan.h + 14; }
  if (rows.length > 1) {
    const room = Math.max(6, Math.floor((1978 - pen.y - 270) / 50)), list = rows.length > room ? [...rows].sort((a, b) => b.questions - a.questions).slice(0, room) : rows, high = Math.max(...rows.map((r) => r.questions), 1);
    pen.text("كم سؤال جا من كل محاضرة", { x: 60, width: PX - 120, size: 34, weight: 700, head: true }); pen.y += 6;
    for (const r of list) { const y = pen.y; pen.text(r.name, { x: 480, width: PX - 540, size: 27, most: 1, gap: 1.75, move: false }); c.direction = "rtl"; c.textAlign = "right"; c.fillStyle = INK; c.font = "700 28px Changa,Tahoma"; c.fillText(r.questions, 462, y + 32); pen.box(400 - (330 * r.questions) / high, y + 14, (330 * r.questions) / high, 20, { fill: r.questions ? INK : "#fff" }); c.fillStyle = LINE; c.fillRect(60, y + 48, PX - 120, 1.5); pen.y = y + 50; }
  }
  pen.y += 16; pen.text((tested || "هذا ترجيح وليس ضمانًا.").replace(/\.$/, "، فإن بقي وقت راجع بقية المقرر."), { x: 60, width: PX - 120, size: 27, color: FORM, most: 4 });
  c.direction = "rtl"; c.textAlign = "center"; c.fillStyle = SOFT; c.font = '400 25px "Readex Pro",Tahoma'; c.fillText("أداة «يجي؟» المجانية من منصور ‪@mansouer_‬", PX / 2, 1902); c.direction = "ltr"; c.fillText("mansouer-dev.github.io/yeji", PX / 2, 1940);
  return pen.blob(1978, 0.92);
}

/**
 * @param {{name:string,slides:object[],marks:Map,rows:object[],papers:string[],tested:string,asked:{slide:object,cards:object[],times:number}[],lost:object[],next:object[]}} plan
 * @param {(slide:object)=>Promise<Blob>} picture JPEG of a slide, with its `shape`
 */
export async function studyPdf(plan, picture, { onStep, signal, label }) {
  await ready();
  const out = new PdfOut(plan.name || "ملف المذاكرة", "@mansouer_"), put = (blob) => ({ id: out.picture(blob, blob.shape.w, blob.shape.h), ratio: blob.shape.h / blob.shape.w }), notes = new Map();
  const steps = plan.asked.length + plan.next.length + (plan.lost.length ? 1 : 0); let done = 0;
  const stop = () => { if (signal?.aborted) throw new DOMException("stopped", "AbortError"); };
  const front = put(await cover({ ...plan, total: plan.slides.length, asked: plan.asked.length, lost: plan.lost.length, next: plan.next.length }));
  out.page(W, H, [{ id: front.id, x: M, y: M, w: INNER, h: INNER * front.ratio }]);
  let list = [], y = M;
  const turn = () => { if (list.length) out.page(W, H, list); list = []; y = M; }, place = (p, w = INNER) => { list.push({ id: p.id, x: M + (INNER - w) / 2, y, w, h: w * p.ratio }); y += w * p.ratio; };
  /** A question as it was cut out of its paper, its letters as large as in print, with a thin frame around it. */
  const question = async (q) => {
    const words = answerOf(q), from = `${fromOf(q)}${unsure(q) ? "، وسلايده غير مؤكد" : ""}`, key = `${from}|${words}`; if (!notes.has(key)) notes.set(key, put(await note(PX, from, words && `الجواب: ${words}`))); const under = notes.get(key);
    if (!q.cut) { const c = put(await card(q, PX)); return { pic: c, w: INNER, h: INNER * c.ratio, pad: 0, under }; }
    const { w, h, high, jpeg } = q.cut, pic = put(Object.assign(new Blob([jpeg]), { shape: { w, h } })), wide = Math.min(INNER - 2 * PAD, (w * 11.5) / high), tall = H - 2 * M - 90, k = Math.min(1, tall / (wide * pic.ratio)); return { pic, w: wide * k, h: wide * k * pic.ratio, pad: PAD, rtl: q.cut.rtl, under };
  };
  const tallOf = (q) => q.h + 2 * q.pad + INNER * q.under.ratio + 7;
  /** Questions one after the other, on another page when there are many; `head` is what stands above them there. */
  const follow = async (asks, head) => {
    let again = null;
    for (const q of asks) {
      if (y + tallOf(q) - 7 > H - M + 4) { turn(); again ??= put(await head()); place(again); y += 6; }
      const w = q.pad ? INNER : q.w; if (q.pad) list.push({ x: M, y, w, h: q.h + 2 * q.pad });
      list.push({ id: q.pic.id, x: q.pad ? (q.rtl ? M + INNER - q.pad - q.w : M + q.pad) : M, y: y + q.pad, w: q.w, h: q.h }); y += q.h + 2 * q.pad + 1; place(q.under); y += 6;
    }
  };
  const all = async (cards) => { const asks = []; for (const q of cards) asks.push(await question(q)); return asks; };
  for (const items of [plan.asked, null, plan.next.map((slide) => ({ slide, cards: [], times: 0 }))]) {
    turn();
    if (!items) { // the questions whose slide was not found: they were asked too, so they come right after the others
      if (!plan.lost.length) continue; stop(); const head = () => strip(PX, "أسئلة ما لقيت سلايداتها", "", count(plan.lost.length, "question")); place(put(await head())); y += 8; await follow(await all(plan.lost), head); onStep?.(++done, steps); continue;
    }
    for (const { slide, cards, times } of items) {
      stop();
      const say = label(slide), bar = put(await strip(PX, say.number, say.unit, times > 1 ? `جا ${count(times, "time")}` : "")), pic = put(await picture(slide)), asks = await all(cards);
      const room = H - 2 * M, own = asks.reduce((n, q) => n + tallOf(q), 0), head = INNER * bar.ratio + 10;
      // Two slides on a page wherever they stay readable with their questions; else the slide is as large as the page allows, and gives way so that a short question stays with it.
      const pair = room / 2 - own - head - 14, tall = Math.min(INNER * pic.ratio, pair > 235 ? pair : Math.max(250, Math.min(470, own < room - 300 ? room - own - head - 24 : 470))), wide = Math.min(INNER, tall / pic.ratio), whole = head + wide * pic.ratio + Math.min(own, room - 300);
      if (y > M && y + whole > H - M + 6) turn();
      place(bar); y += 3; list.push({ x: M + (INNER - wide) / 2, y, w: wide, h: wide * pic.ratio }); place(pic, wide); y += 7;
      await follow(asks, () => strip(PX, say.number, "باقي أسئلته", ""));
      y += 12; onStep?.(++done, steps);
    }
  }
  turn();
  return out.finish();
}
