// The reader asks themselves: one question at a time, as it was printed, without its answer.

import { el, count, letters, direction } from "./words.js";
import { clip, optionsIn, STEM } from "./clip.js";
import { merge } from "./match.js";
import { state, save, nameOf } from "./course.js";
import { bubble, slideView, questionView, fromOf, thanks } from "./show.js";

const TRUTH = /^(?:صح|خطأ|خطا|true|false)$/i, shuffle = (list) => { for (let i = list.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [list[i], list[k]] = [list[k], list[i]]; } return list; };
let root = null, round = null;

/** Every question once, with all the papers that asked it. */
const questions = (paper) => merge(state.result.asks.filter((a) => !paper || a.paper === paper));
const missed = () => questions().filter((q) => q.all.some((a) => state.course.missed[a.name]));

/** The ways to begin: everything, one paper, or what was missed before. */
export function quizStart(box) {
  root = box; round = null; alone(); const { papers } = state.result, all = questions(), again = missed();
  const begin = (list, name) => el("button", { className: "pick", onclick: () => play(list) }, el("b", {}, name), el("span", {}, count(list.length, "question")));
  root.replaceChildren(el("h2", {}, "وش تبي تختبر نفسك فيه؟"), el("div", { className: "stack" }, again.length > 0 && begin(again, "اللي غلطت فيها قبل"), begin(all, papers.length > 1 ? "كل الاختبارات" : papers[0].name), papers.length > 1 && papers.map((p) => begin(questions(p), p.name))),
    el("p", { className: "quiet" }, "كل سؤال يطلع لك زي ما جا في الاختبار، تختار جوابك ويتصحح على طول، وتشوف السلايد اللي جا منه."));
}
/** Whether a round is going on, which a new result must not throw away. While it goes on nothing else is on the screen. */
export const playing = () => !!round;
export const quizEnd = () => { round = null; alone(); };
export const alone = (on = playing()) => document.body.classList.toggle("alone", on);

function play(list) { round = { list: shuffle([...list]), at: 0, marks: [] }; alone(); ask(); }

function ask() {
  const { list, at } = round, q = list[at], place = () => state.base.slides[state.result.asks.find((a) => a.name === q.name)?.slide]; let answered = false; // (its slide may have been changed, or taken away, meanwhile)
  const truth = TRUTH.test(q.answer || ""), typed = !q.cut || !!q.shown; // (a tick on the paper cannot be hidden: its question is asked in words)
  const parts = typed ? 0 : optionsIn(q.cut), usual = q.options.length || 0;
  const head = el("div", { className: "run" }, el("p", {}, `سؤال ${at + 1} من ${list.length}`), el("progress", { max: list.length, value: at, ariaLabel: "تقدمك" }), el("button", { className: "link", onclick: finish }, "أنهِ"));
  const body = el("div", { className: "asks" }), after = el("div", { className: "after", hidden: true }), verdict = el("p", { className: "verdict", role: "status", tabIndex: -1 });
  const signs = typed ? letters(q.text) : q.cut.rtl ? "أبجدهو" : "abcdef";

  /** Closes the question: shows what was right, and the slide it came from. */
  const close = (good, words) => {
    answered = true; if (good !== null) mark(q, good); verdict.textContent = words; verdict.className = `verdict ${good === null ? "" : good ? "good" : "bad"}`;
    const next = el("button", { className: "go", onclick: () => { round.at++; if (round.at < round.list.length) ask(); else finish(); } }, at + 1 < list.length ? "السؤال التالي" : "شف درجتك");
    const slide = place(); after.replaceChildren(slide ? el("figure", { className: "source" }, el("figcaption", {}, `جا من ${nameOf(slide)}`), slideView(slide)) : "", el("p", { className: "from" }, fromOf(q)), next); after.hidden = false;
    if (good === null) { next.hidden = true; const own = (value, text) => el("button", { className: value ? "alt good" : "alt bad", onclick: () => { mark(q, value); judge.remove(); next.hidden = false; next.focus({ preventScroll: true }); verdict.textContent = value ? "تمام" : "ترجع لك في «اللي غلطت فيها»"; } }, text), judge = el("div", { className: "row" }, own(1, "عرفته"), own(0, "ما عرفته")); verdict.after(judge); }
    verdict.focus({ preventScroll: true }); (body.getBoundingClientRect().bottom > innerHeight * 0.8 ? verdict : after).scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const judge = (k, buttons, right) => { // after a choice among options
    if (answered) return; buttons.forEach((b, i) => { b.disabled = true; b.classList.toggle("on", i === k); b.classList.toggle("right", i === right); b.classList.toggle("wrong", i === k && right >= 0 && k !== right); b.querySelector(".clip")?.reveal(); }); body.querySelector(":scope > .clip")?.reveal?.();
    if (right < 0) close(null, "قارن جوابك بالورقة والسلايد. كيف كنت؟"); else close(k === right ? 1 : 0, k === right ? "صح عليك" : `لا، الجواب: ${truth ? q.answer : signs[right]}`);
  };
  const choices = (n, face, right, row = false) => { const buttons = Array.from({ length: n }, (_, k) => el("button", { className: "choice", onclick: () => judge(k, buttons, right) }, bubble(face.sign?.(k) ?? signs[k]), face.view?.(k))); return el("div", { className: row ? "choices across" : "choices", role: "group", ariaLabel: "الخيارات" }, buttons); };

  if (truth) body.append(questionView({ ...q, cut: typed ? null : q.cut, options: [], answer: "" }, { answer: false }), choices(2, { sign: () => "", view: (k) => el("span", {}, k ? "خطأ" : "صح") }, /^(?:صح|true)$/i.test(q.answer) ? 0 : 1));
  else if (parts) body.append(clip(q.cut, { only: STEM, bare: true, label: q.text }), choices(parts, { sign: () => "", view: (k) => clip(q.cut, { only: k, bare: true, label: q.options[k] || `الخيار ${signs[k]}`, tag: "span" }) }, q.right));
  else if (typed && usual) body.append(questionView({ ...q, cut: null, options: [], answer: "" }), choices(usual, { view: (k) => el("span", { dir: direction(q.options[k]) }, q.options[k]) }, q.right));
  else if (usual) body.append(questionView(q, { answer: false }), choices(Math.max(usual, 4), {}, q.right, true));
  else { // an open question
    const cut = typed ? null : q.cut, paper = questionView({ ...q, cut }, { answer: false }), show = el("button", { className: "go", onclick: () => { show.remove(); if (cut) paper.reveal(); else paper.replaceWith(questionView({ ...q, cut })); close(null, "كيف كان جوابك؟"); } }, "ورني الجواب");
    body.append(paper, show);
  }
  root.replaceChildren(head, body, verdict, after); root.scrollIntoView({ block: "start" }); root.focus({ preventScroll: true });
}

function mark(q, good) { round.marks[round.at] = good; for (const a of q.all) if (good) delete state.course.missed[a.name]; else state.course.missed[a.name] = 1; save(); }

function finish() {
  const { list, marks } = round, done = marks.filter((m) => m !== undefined).length, good = marks.filter(Boolean).length, wrong = list.filter((_, i) => marks[i] === 0); round = null; alone(); if (!done) return quizStart(root);
  const share = good / done, words = share === 1 ? "كاملة! ما غلطت ولا سؤال." : share >= 0.85 ? "ممتاز. باقي لك القليل." : share >= 0.6 ? "زين. راجع اللي غلطت فيها وترتفع." : "لسى فيه وقت. ارجع للسلايدات وجرب مرة ثانية.";
  root.replaceChildren(el("div", { className: "score" }, el("p", { className: "big" }, `${good} من ${done}`), el("p", {}, words), el("ol", { className: "sheet-row", ariaLabel: "إجاباتك" }, marks.map((m, i) => (m === undefined ? "" : el("li", { className: m ? "on" : "wrong", ariaLabel: `سؤال ${i + 1}: ${m ? "صح" : "غلط"}` }, bubble("")))))),
    el("div", { className: "stack" }, wrong.length > 0 && el("button", { className: "go", onclick: () => play(wrong) }, `أعد اللي غلطت فيها (${wrong.length})`), el("button", { className: wrong.length ? "alt" : "go", onclick: () => quizStart(root) }, "اختبار جديد")), thanks());
  root.scrollIntoView({ block: "start" });
}
