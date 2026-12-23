// What the reader brought, and what came of it: files are read here, questions tied to slides, and all of it kept on the device.

import { count } from "./words.js";
import { questionsOf, questionsText } from "./questions.js";
import { slidesOf, prepare, link, merge } from "./match.js";
import { order, selfTest } from "./rank.js";
import { keep, recall, drop } from "./store.js";

let last = 0, turn = 0;
const files = () => import("./files.js"); export const warm = () => files().then((f) => f.warm()).catch(() => {});
const id = () => `${Date.now().toString(36)}${(last++).toString(36)}`;
const blank = () => ({ id: id(), name: "", decks: [], papers: [], picks: {}, done: {}, missed: {} });
/** `course` is what was brought, `base` the slides made ready, `result` the outcome, `shelf` the saved courses with the latest first. */
export const state = { course: blank(), base: null, result: null, demo: false, shelf: [], say: "", trouble: "" };
/** Heard by the page: "files" when a list changed, "tick" while a file is read, "say" while questions are tied, "result", "shelf" and "toast". */
export const news = new EventTarget();
const tell = (type, detail) => news.dispatchEvent(Object.assign(new Event(type), { detail }));

// ---- kept on the device ---------------------------------------------------------------

let saver;
export function save() { clearTimeout(saver); saver = setTimeout(store, 500); }
export async function store() {
  clearTimeout(saver); const { course } = state, decks = course.decks.filter((d) => d.doc), papers = course.papers.filter((p) => p.text), known = state.shelf.some((c) => c.id === course.id); if (state.demo) return;
  if (!(decks.length || papers.length)) { if (known && !waiting().length) await leave(course.id); return; } // everything was taken away again
  await keep(`course-${course.id}`, { ...course, decks: decks.map(({ id, name, size, pdf, password, secret, doc }) => ({ id, name, size, pdf, secret: !!(password || secret), doc })), papers: papers.map(({ id, name, text, photo, questions, old }) => ({ id, name, text, photo, questions, ...(old && { old }) })) });
  if (!known) { navigator.storage?.persist?.().catch(() => {}); history.replaceState(history.state, "", `#${course.id}`); }
  state.shelf = [{ id: course.id, name: course.name }, ...state.shelf.filter((c) => c.id !== course.id)]; await keep("courses", state.shelf); tell("shelf");
}
addEventListener("visibilitychange", () => { if (document.hidden) store(); });
/** Another course, a new one, or the sample: each opens on a fresh page. */
export async function go(where) { await store(); location.hash = where; location.reload(); }
async function leave(which) {
  const old = await recall(`course-${which}`); await drop(`course-${which}`, ...(old?.decks || []).map((d) => `file-${d.id}`), ...(old?.papers || []).map((p) => `cuts-${p.id}`));
  state.shelf = state.shelf.filter((c) => c.id !== which); await keep("courses", state.shelf); tell("shelf");
}
/** Takes a course off this device for good, with the files that were kept for it. */
export async function forget(which) {
  clearTimeout(saver); await leave(which); if (which !== state.course.id) return;
  for (const f of waiting()) f.stop?.abort(); state.course.decks = []; state.course.papers = []; location.hash = state.shelf[0]?.id || "new"; location.reload();
}
export async function begin() {
  const want = location.hash.slice(1); state.shelf = (await recall("courses")) || []; if (want === "example") return sample();
  const which = want !== "new" && (state.shelf.find((c) => c.id === want) || state.shelf[0]), old = which && (await recall(`course-${which.id}`)), { course } = state;
  if (old && !course.decks.length && !course.papers.length) { // (unless the reader was faster)
    Object.assign(course, { missed: {} }, old);
    for (const p of course.papers) { if (!p.questions) Object.assign(p, { questions: questionsOf(p.text), old: true }); // (from before questions were cut out)
      if (p.questions.some((q) => q.cut !== undefined)) dress(p, (await recall(`cuts-${p.id}`)) || []); }
    tell("files");
    for (const d of course.decks) { const kept = !d.secret && (await recall(`file-${d.id}`)); d.file = kept && (await (await files()).alive(kept)) ? kept : null; }
    refresh();
  }
  tell("files");
}
async function sample() {
  const [{ example }, { cuts }] = await Promise.all([import("./example.js"), import("./example-cuts.js")]); state.demo = true;
  Object.assign(state.course, blank(), { name: example.name, decks: [{ id: "example", name: `${example.name}.pptx`, size: 41000, pdf: false, doc: example.doc }], papers: example.papers.map(([name, text], k) => { const p = { id: `example${k}`, name, text, questions: questionsOf(text).map((q, i) => ({ ...q, cut: i })) }; dress(p, cuts[k]); return p; }) });
  tell("files"); await refresh();
}
/** Leaves the sample as soon as someone brings files of their own. */
function own() { if (!state.demo) return; state.demo = false; Object.assign(state.course, blank()); state.base = state.result = null; history.replaceState(history.state, "", "#new"); tell("files"); tell("result"); }

/** Each question takes the picture that was cut out for it. */
function dress(paper, cuts) { paper.cuts = cuts; for (const q of paper.questions) if (q.cut !== undefined && !cuts[q.cut]) delete q.cut; }

let lock = null, awake = 0; // the screen stays on while files are read or written
export async function stayAwake(on) { awake += on ? 1 : -1; if (awake && !lock) lock = await navigator.wakeLock?.request("screen").catch(() => null); else if (!awake) { lock?.release().catch(() => {}); lock = null; } }

// ---- files ----------------------------------------------------------------------------

const listOf = (kind) => (kind === "deck" ? state.course.decks : state.course.papers);
export const isPicture = (f) => f.type.startsWith("image/") || /\.(?:jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(f.name);
const bareName = (f) => f.name.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").trim();
let line = Promise.resolve(); // one file at a time: phones cannot do more
const chain = (work) => { line = line.then(work, work); };
export function remove(item, kind) { const list = listOf(kind); item.stop?.abort(); item.gone = true; list.splice(list.indexOf(item), 1); drop(`${kind === "deck" ? "file" : "cuts"}-${item.id}`); if (kind === "deck") state.base = null; tell("files"); refresh(); }
export function unlock(item, kind, password) { item.password = password; chain(() => read(item, kind)); }

export function add(kind, list) {
  list = [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })); if (!list.length) return; own(); const { course } = state;
  if (kind === "deck") {
    for (const file of list) {
      const old = course.decks.find((d) => d.name === file.name && d.size === file.size);
      if (old?.doc) { if (old.file) tell("toast", "هذا الملف موجود"); else { old.file = file; state.base = null; if (old.secret) chain(() => read(old, "deck")); else keep(`file-${old.id}`, file); } refresh(); continue; }
      const deck = { id: id(), name: file.name, size: file.size, pdf: /\.pdf$/i.test(file.name) || file.type === "application/pdf", file, reading: "ينتظر دوره" }; course.decks.push(deck); chain(() => read(deck, "deck"));
    }
    if (!course.name && list.length === 1) course.name = bareName(list[0]).replace(/[-]+/g, " ").trim().slice(0, 80);
  } else {
    const pictures = list.filter(isPicture), groups = [...list.filter((f) => !isPicture(f)).map((f) => [f]), ...(pictures.length ? [pictures] : [])]; // pictures chosen together are pages of one paper
    for (const group of groups) { const paper = { id: id(), name: isPicture(group[0]) ? `اختبار ${course.papers.length + 1}` : bareName(group[0]).slice(0, 60), files: group, text: "", questions: [], cuts: [], reading: "ينتظر دوره" }; course.papers.push(paper); chain(() => read(paper, "paper")); }
  }
  tell("files");
}
export function paste() { own(); const { papers } = state.course, paper = { id: id(), name: `اختبار ${papers.length + 1}`, text: "", questions: [], cuts: [] }; papers.push(paper); tell("files"); return paper; }

async function read(item, kind) {
  if (item.gone) return;
  Object.assign(item, { error: "", locked: false, reading: "أفتح الملف", at: 0, of: 0, stop: new AbortController() }); tell("files");
  const { signal } = item.stop; let began = performance.now(), what = "";
  const step = (doing, at, of) => {
    if (doing !== what) { what = doing; began = performance.now(); } item.at = at; item.of = of; const left = at ? (((performance.now() - began) / at) * (of - at)) / 60000 : 0;
    item.reading = `${doing} ${at} من ${of}${at > 12 && left > 1.2 ? `، باقي تقريبًا ${count(Math.round(left), "minute")}` : ""}`; tell("tick", item);
  };
  stayAwake(true);
  try {
    const { readSlides, readPaper } = await files();
    if (kind === "deck") {
      const doc = await readSlides(item.file, { signal, password: item.password, onPage: (at, of, _, photo) => step(photo ? "أقرأ الصور" : "قرأت", at, of) });
      if (signal.aborted) return;
      item.doc = { pages: doc.pages.map(({ number, blocks, width, height }) => ({ number, blocks: blocks.map(({ parts, ...b }) => b), ratio: width && height ? Math.round((1000 * width) / height) / 1000 : 0 })) };
      if (!item.doc.pages.length) throw new Error("ما لقيت سلايدات في الملف");
      state.base = null; if (!item.password) keep(`file-${item.id}`, item.file); // a locked file is asked for again: passwords are never kept
    } else {
      const questions = [], cuts = [], many = item.files.length; item.photo = false;
      for (const [k, file] of item.files.entries()) {
        const got = await readPaper(file, { signal, password: item.password, onPage: (at, of) => (many > 1 ? step("أقرأ الصور", k + 1, many) : step("أقرأ الورقة", at, of)), onCut: (at, of) => many === 1 && step("أقص الأسئلة، صفحة", at, of) });
        if (signal.aborted) return; const first = cuts.length; cuts.push(...got.cuts); item.photo ||= got.photo;
        for (const q of got.questions) questions.push({ ...q, no: q.n, n: questions.length + 1, ...(q.cut !== undefined && { cut: first + q.cut }) });
      }
      Object.assign(item, { questions, text: questionsText(questions), files: null }); dress(item, cuts); if (cuts.length) keep(`cuts-${item.id}`, cuts);
      if (!questions.length) item.error = "ما لقيت أسئلة في هذا الملف. إذا كان صورة، صوّرها أوضح، أو الصق الأسئلة كنص";
    }
    item.reading = "";
  } catch (error) { item.reading = ""; item.locked = error.code === "password"; item.error = item.locked && item.password ? "كلمة المرور غير صحيحة" : error.code ? error.message : `ما قدرت أقرأ الملف (${String(error.message || error).slice(0, 80)})`; }
  stayAwake(false); tell("files"); refresh();
}

/** Takes a corrected text. A question that is still the same one keeps its picture and its answer. */
export function rewrite(paper, text) {
  const before = paper.questions, words = (t) => new Set(t.match(/\p{L}{2,}/gu) || []), like = (a, b) => { const x = words(a), y = words(b), n = [...x].filter((w) => y.has(w)).length; return n / Math.max(1, Math.min(x.size, y.size)); };
  paper.text = text; paper.questions = questionsOf(text).map((q) => { const old = before.find((o) => o.n === q.n && like(o.text, q.text) >= 0.4); return old ? { ...q, no: old.no, ...(old.shown && { shown: true }), ...(old.cut !== undefined && { cut: old.cut }) } : q; });
  if (paper.questions.length) paper.error = ""; refresh();
}

// ---- from files to a result -----------------------------------------------------------

export const keyOf = (slide) => `${state.base.decks[slide.file].id}:${slide.page}`, nameOf = (slide) => `سلايد ${slide.page}`;
export const fileOf = (slide) => (state.base.decks.length > 1 ? state.base.decks[slide.file].name.replace(/\.[^.]+$/, "") : "");
export const unitOf = (slide) => [...new Set([state.base.units[slide.unit]?.name, fileOf(slide)])].filter(Boolean).join("، ");
export const headOf = (slide) => slide.text.split("\n").find((l) => l.trim())?.replace(/[|*]/g, " ").trim().slice(0, 80) || "بدون كلام";
export async function picture(slide, width) {
  const { pictures } = state.base; if (pictures?.has(slide)) return pictures.of(slide, width);
  const { textSlide, ready } = await import("./draw.js"); await ready(); return textSlide(slide, width);
}
/** A slide's own file was moved or changed since it was chosen: its text stays, and the reader is told. */
export function lost(slide) { state.base.decks[slide.file].file = null; tell("files"); refresh(); }

const breathe = () => new Promise((next) => setTimeout(next)), saying = (text, trouble = "") => { state.say = text; state.trouble = trouble; tell("say"); };
export const waiting = () => [...state.course.decks, ...state.course.papers].filter((f) => f.reading);
export async function refresh() {
  const mine = ++turn, { course } = state, decks = course.decks.filter((d) => d.doc && !d.reading), papers = course.papers.filter((p) => p.questions?.length && !p.reading);
  save(); if (!decks.length || !papers.length) { state.result = null; saying(""); return tell("result"); }
  const key = decks.map((d) => `${d.id}${d.file ? "+" : ""}`).join();
  if (state.base?.key !== key) {
    saying("أرتب السلايدات"); await breathe();
    const list = decks.map((d) => ({ name: d.name, doc: d.doc })), { slides, units } = slidesOf(list), { Pictures } = await files().catch(() => ({})); if (mine !== turn) return;
    state.base?.pictures?.close(); state.base = { key, decks, slides, units, ready: prepare(list, slides), links: new Map(), pictures: Pictures ? new Pictures(decks) : null };
  }
  const { base } = state, place = new Map(base.slides.map((s) => [keyOf(s), s.id])), asks = [], all = papers.reduce((n, p) => n + p.questions.length, 0); let pause = performance.now();
  for (const paper of papers) for (const q of paper.questions) {
    const text = `${q.text}|${q.answer || q.options.join()}`; let found = base.links.get(text); if (!found) { found = link(base.ready, q); base.links.set(text, found); }
    const name = `${paper.id}|${q.text.slice(0, 90)}`, pick = course.picks[name], slide = pick === "none" ? -1 : place.get(pick) ?? (found.found ? found.list[0].id : -1);
    asks.push({ ...q, cut: q.cut === undefined ? null : paper.cuts?.[q.cut] || null, paper, name, from: paper.name, list: found.list, sure: found.sure, pick, slide });
    if (performance.now() - pause > 60) { saying(`أربط الأسئلة بسلايداتها: ${asks.length} من ${all}`); await breathe(); if (mine !== turn) return; pause = performance.now(); }
  }
  const lists = papers.map((p) => asks.filter((a) => a.paper === p && a.slide >= 0).map((a) => a.slide)), hits = lists.flat();
  if (!hits.length) { state.result = null; saying("", "ما لقيت لأي سؤال سلايد. تأكد إن السلايدات والاختبارات لنفس المادة."); return tell("result"); }
  const ranked = order(base.slides, hits), test = selfTest(base.slides, lists); if (mine !== turn) return;
  state.result = { asks, papers, ranked, test, asked: ranked.filter((r) => r.asked).length, lost: asks.length - hits.length }; saying(""); tell("result");
}

export const cardsOf = (slideId) => merge(state.result.asks.filter((a) => a.slide === slideId));
/** The slides that were asked about, in the order of the course. */
export const top = () => state.result.ranked.slice(0, state.result.asked).sort((a, b) => a.id - b.id).map((r) => ({ slide: state.base.slides[r.id], times: r.asked }));
/** The slides most like them: enough to cover four of five questions of a hidden paper, where that could be tested. */
export function next() {
  const { ranked, asked, test } = state.result; let n = test ? test.curve.findIndex((c) => c >= 0.8 * test.total) : Math.round(asked * 2.2); if (n < 0) n = ranked.length; n = Math.max(asked, Math.min(ranked.length, n));
  return { n, slides: ranked.slice(asked, n).map((r) => state.base.slides[r.id]).sort((a, b) => a.id - b.id) };
}
export function tested(n) {
  const { test, papers } = state.result, percent = test && Math.round((100 * test.curve[Math.min(n, test.curve.length - 1)]) / test.total);
  return test ? `اختبرت الأداة نفسها على نماذجك: أخفت كل نموذج ورتبت السلايدات من الباقي، وأول ${count(n, "slide")} كان فيها جواب ${percent}% من الأسئلة المخفية. هذا ترجيح وليس ضمانًا.` : papers.length > 1 ? "نماذجك تتشابه كثير، فما تقدر الأداة تختبر نفسها بها. والترتيب ترجيح وليس ضمانًا." : "أضف نموذجًا ثانيًا، وتختبر الأداة نفسها وتقول لك كم تغطي. والترتيب ترجيح وليس ضمانًا.";
}
export function units() {
  const { base, result } = state;
  return base.units.map((u, k) => { const own = base.slides.filter((s) => s.unit === k), ids = new Set(own.map((s) => s.id)), asks = result.asks.filter((a) => ids.has(a.slide)); return { id: k, name: u.name || `محاضرة ${k + 1}`, slides: own.length, asked: new Set(asks.map((a) => a.slide)).size, questions: asks.length }; });
}
export function marks(withNext = true) { const map = new Map(withNext ? next().slides.map((s) => [s.id, 1]) : []); for (const r of state.result.ranked.slice(0, state.result.asked)) map.set(r.id, 2); return new Map([...map].sort((a, b) => a[0] - b[0])); }
/** The reader's word on where a question belongs: the key of a slide, or "none". The same question elsewhere follows. */
export function pick(ask, value) { state.course.picks[ask.name] = value; for (const a of state.result.asks) if (a.text === ask.text && a.answer === ask.answer) state.course.picks[a.name] = value; return refresh(); }
