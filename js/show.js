// Pieces that several screens show: slides and questions.

import { el, letters, direction, wordsOn } from "./words.js";
export { answerOf, fromOf } from "./words.js";
import { clip } from "./clip.js";
export { bubble } from "./bubble.js";
import { state, keyOf, nameOf, fileOf, headOf, picture, lost } from "./course.js";

// ---- slides, drawn when they come near the screen -------------------------------------

const shown = new Map(), queue = []; let busy = false; // key of a slide -> address of its picture
async function pump() {
  if (busy) return; busy = true;
  const far = (box) => Math.abs(box.getBoundingClientRect().top - 0.2 * innerHeight);
  while (queue.length) { // the nearest to the eye first
    const box = queue.splice(queue.reduce((best, b, i) => (far(b) < far(queue[best]) ? i : best), 0), 1)[0]; if (!box.near || !box.isConnected || box.done) continue;
    try { const { key } = box; let url = shown.get(key); if (!url) { url = URL.createObjectURL(await picture(box.slide, 960)); shown.set(key, url); } if (box.key === key) box.put(url); } catch (error) {
      const gone = /NotReadable|NotFound/.test(error?.name); box.tries = (box.tries || 0) + 1;
      if (!gone && box.tries < 3) setTimeout(() => { if (box.near && !box.done) { queue.push(box); pump(); } }, 1500); // (a phone that is short of memory draws nothing for a moment)
      else { box.lastChild.textContent = "ما قدرت أعرض هذا السلايد"; box.done = true; if (gone) lost(box.slide); }
    }
  }
  busy = false;
}
const near = new IntersectionObserver((list) => { for (const { target, isIntersecting } of list) { target.near = isIntersecting; if (isIntersecting && !target.done) { queue.push(target); pump(); } } }, { rootMargin: "600px" });
export function slideView(slide, { caption = false, ...rest } = {}) {
  const tag = rest.onclick ? "button" : "div", sign = caption && el("small", {}, [nameOf(slide), fileOf(slide)].filter(Boolean).join("، "));
  if (!state.base.pictures?.has(slide)) { const { title, body } = wordsOn(slide); return el(tag, { ...rest, className: "slide words", dir: direction(slide.text) }, sign, el("strong", {}, title), el("span", {}, body)); }
  const box = el(tag, { ...rest, className: "slide" }, sign, el("span", {}, "أرسم السلايد")), key = keyOf(slide); if (slide.ratio) box.style.aspectRatio = slide.ratio;
  Object.assign(box, { slide, key, done: false, put(url) { box.done = true; box.lastChild.replaceWith(el("img", { src: url, alt: `سلايد ${slide.page}: ${headOf(slide)}`, decoding: "async" })); near.unobserve(box); } });
  if (shown.has(key)) box.put(shown.get(key)); else near.observe(box);
  return box;
}

// ---- questions ------------------------------------------------------------------------

const say = (q) => [q.text, ...q.options.map((o, k) => `${letters(q.text)[k]}) ${o}`)].join(" ");
/** A question as it stands in its paper: the piece that was cut out, or the same words where the paper had no pages. */
export function questionView(q, { answer = true, ...rest } = {}) {
  if (q.cut) return clip(q.cut, { ...rest, label: say(q), bare: !answer, answer });
  const marks = letters(q.text), box = el(rest.tag || "div", { ...rest, className: `clip typed ${rest.className || ""}`.trim(), dir: direction(q.text) }, el("strong", {}, q.text));
  if (q.options.length) box.append(el("ol", {}, q.options.map((o, k) => el("li", { className: answer && k === q.right ? "on" : "" }, el("i", {}, `${marks[k]})`), el("span", {}, o)))));
  if (answer && q.right < 0 && q.answer) box.append(el("p", { className: "on" }, el("span", {}, q.answer)));
  return box;
}
/** The one place where the tool asks for something, once it has been of use. */
export const thanks = () => { const button = el("button", { className: "link" }, "ادعمها"); button.dataset.support = ""; return el("p", { className: "quiet thanks" }, "فادتك الأداة؟ ", button); };
let timer;
export function toast(text) { const t = document.getElementById("toast"); t.textContent = text; t.classList.add("on"); clearTimeout(timer); timer = setTimeout(() => t.classList.remove("on"), 3200); }
