// What the reader brought, and what came of it: files are read here, and questions tied to slides, all on the device.

import { count } from "./words.js";
import { questionsOf, questionsText } from "./questions.js";
import { slidesOf, prepare, link, merge } from "./match.js";
import { order, selfTest } from "./rank.js";
import { keep, recall, has, drop, enlist, wipe, sweep } from "./store.js";

let last = 0, turn = 0;
const files = () => import("./files.js"); export const warm = () => Promise.all([files().then((f) => f.warm()), import("./study.js"), import("./draw.js")]).catch(() => {}); // (all of it now: a page that stays open must not meet newer code later)
const id = () => `${Date.now().toString(36)}${(last++).toString(36)}`;
const blank = () => ({ id: id(), name: "", decks: [], papers: [], picks: {}, done: {}, missed: {}, kept: false });
/** `course` is what was brought (`kept` when the reader saved it), `named` whether it is on the device, under its name in the address; `base` the slides made ready, `result` the outcome, `shelf` the saved courses with the latest first, `before` what this tab was busy with and nobody saved. */
export const state = { course: blank(), named: false, base: null, result: null, demo: false, shelf: [], before: "", say: "", trouble: "", working: false, chosen: false };
/** Heard by the page: "files" when a list changed, "tick" while a file is read, "say" while questions are tied, "result", "shelf" and "toast". */
export const news = new EventTarget();
const tell = (type, detail) => news.dispatchEvent(Object.assign(new Event(type), { detail }));

// ---- on the device --------------------------------------------------------------------

/** The course that this tab is busy with, for when the page is loaded again. It is forgotten with the tab; the tool on a home screen is a tab that never ends. */
export const installed = () => navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const tab = { store: () => (installed() ? localStorage : sessionStorage), get id() { try { return tab.store().getItem("yeji") || ""; } catch { return ""; } }, set id(value) { try { tab.store().setItem("yeji", value); } catch { /* the browser forbids it */ } } };
let locks = [];
/** Tells other tabs of the tool what is open here. */
function hold(...names) {
  for (const free of locks) free();
  locks = names.filter(Boolean).map((name) => { let free; const over = new Promise((done) => { free = done; }); navigator.locks?.request(`yeji-${name}`, { mode: "shared" }, () => over).catch(() => {}); return free; });
}
const listed = (list) => { if (!list || JSON.stringify(list) === JSON.stringify(state.shelf)) return; state.shelf = list; tell("shelf"); };
const weigh = ({ decks, papers }) => decks.reduce((n, d) => n + (d.pdf && d.file ? d.size : 0), 0) + papers.flatMap((p) => p.cuts || []).reduce((n, c) => n + (c?.jpeg?.length || 0) + (c?.bare?.length || 0), 0);

let saver, leaving = false;
export function save() { clearTimeout(saver); saver = setTimeout(store, 500); }
/** Puts the course on the device: for good when the reader saved it, and otherwise until the tool is opened anew. @returns {Promise<boolean>} whether there was room for it */
export async function store(anew) {
  clearTimeout(saver); const { course } = state, decks = course.decks.filter((d) => d.doc), papers = course.papers.filter((p) => p.text); if (state.demo) return true;
  if (!decks.length && !papers.length) { if (state.named && !waiting().length) { state.named = course.kept = false; listed(await wipe(course.id)); } return true; } // everything was taken away again
  const done = (await keep(`course-${course.id}`, { ...course, decks: decks.map(({ id, name, size, pdf, password, secret, doc }) => ({ id, name, size, pdf, secret: !!(password || secret), doc })), papers: papers.map(({ id, name, sign, text, photo, questions, old }) => ({ id, name, sign, text, photo, questions, ...(old && { old }) })) })) !== undefined;
  if (done && !leaving) { state.named = true; tab.id = course.id; if (location.hash.slice(1) !== course.id) history.replaceState({ ...history.state, id: course.id }, "", `#${course.id}`); }
  if (done && course.kept) { const list = await enlist({ id: course.id, name: course.name, size: weigh(course) }, anew === true); if (list) { course.kept = list.some((c) => c.id === course.id); listed(list); } }
  return done;
}
addEventListener("visibilitychange", () => { if (document.hidden) store(); });
addEventListener("pageshow", (e) => { if (e.persisted) shelf().then(save); }); // the reader came back to a page that was asleep: others may have changed the list
/** The reader's own wish: this course stays in this browser until they delete it. */
export async function keepHere() {
  const { course } = state; course.kept = true; let whole = await store(true); const done = whole && state.shelf.some((c) => c.id === course.id); if (!done) course.kept = false;
  if (done) {
    navigator.storage?.persist?.().catch(() => {});
    for (const [key, value] of [...course.decks.map((d) => [`file-${d.id}`, d.doc && d.pdf && !d.password && d.file]), ...course.papers.map((p) => [`cuts-${p.id}`, p.cuts?.length > 0 && p.cuts])]) if (value && !(await has(key))) whole = (await keep(key, value)) !== undefined && whole;
  }
  tell("shelf"); tell("toast", !done ? "ما انحفظت. مساحة المتصفح ما تكفي، أو الصفحة مفتوحة في وضع خاص" : whole ? "انحفظت، وتلقاها في «موادي»" : "انحفظت بدون صورها، مساحة المتصفح ما تكفي");
}
/** Loads the page again, on the course that the address names. */
export function leave() { leaving = true; location.reload(); }
addEventListener("beforeunload", (e) => { if (!leaving && waiting().length) { e.preventDefault(); e.returnValue = true; } });
/** Another course, a new one, or the sample: each opens on a fresh page. */
export async function go(where) { if (waiting().length && !confirm("فيه ملفات تنقرأ الحين، وتضيع إذا طلعت. تطلع؟")) return; await store(); location.hash = where; leave(); }
/** Takes a course off this device for good, with the files that were kept for it. */
export async function forget(which) {
  const { course } = state, here = which === course.id; if (here) { leaving = true; clearTimeout(saver); for (const f of waiting()) f.stop?.abort(); course.decks = []; course.papers = []; }
  const list = await wipe(which); if (here) { location.hash = "new"; leave(); } else listed(list);
}
/** The list of saved courses as it is now: another tab may have changed it. */
export const shelf = async () => listed(await recall("courses"));
/** Opens the course whose name is in the address, and otherwise a new one: what was opened before is never shown unasked. */
export async function begin() {
  const want = location.hash.slice(1), named = /^\w{8,16}$/.test(want), before = tab.id, held = (await navigator.locks?.query?.().catch(() => null))?.held.map((l) => l.name.replace(/^yeji-/, "")); hold(state.course.id, named && want, before);
  const swept = sweep(new Set([want, before, state.course.id, ...(held || [])]), held ? 0 : 12 * 3600 * 1000).then(listed); await Promise.race([swept, new Promise((next) => setTimeout(next, 5000))]); if (want === "example") return sample(); // (the page never waits long for what is kept)
  const old = named && (await recall(`course-${want}`)), { course } = state, faster = course.decks.length + course.papers.length > 0; // (the reader may have chosen files already)
  if (old && !faster) {
    Object.assign(course, { missed: {} }, old, { kept: state.shelf.some((c) => c.id === want) }); state.named = true; tab.id = want;
    for (const p of course.papers) { if (!p.questions) Object.assign(p, { questions: questionsOf(p.text), old: true }); // (from before questions were cut out)
      if (p.questions.some((q) => q.cut !== undefined)) dress(p, (await recall(`cuts-${p.id}`)) || []); }
    tell("files");
    for (const d of course.decks) { const kept = !d.secret && (await recall(`file-${d.id}`)); d.file = kept && (await (await files()).alive(kept)) ? kept : null; }
    refresh();
  } else if (!old) {
    if (named) history.replaceState(history.state, "", "#new");
    if (before && before !== want && !faster && !state.shelf.some((c) => c.id === before) && (await has(`course-${before}`))) state.before = before;
  }
  tell("files");
}
async function sample() {
  const [{ example }, { cuts }] = await Promise.all([import("./example.js"), import("./example-cuts.js")]); state.demo = true;
  Object.assign(state.course, blank(), { name: example.name, decks: [{ id: "example", name: `${example.name}.pptx`, size: 41000, pdf: false, doc: example.doc }], papers: example.papers.map(([name, text], k) => { const p = { id: `example${k}`, name, text, questions: questionsOf(text).map((q, i) => ({ ...q, cut: i })) }; dress(p, cuts[k]); return p; }) });
  tell("files"); await refresh();
}
/** Leaves the sample as soon as someone brings files of their own. */
function own() { state.before = ""; state.chosen = true; if (!state.demo) return; state.demo = false; Object.assign(state.course, blank()); hold(state.course.id); state.base = state.result = null; history.replaceState({ ...history.state, id: state.course.id }, "", "#new"); tell("files"); tell("result"); }

/** Each question takes the picture that was cut out for it. */
function dress(paper, cuts) { paper.cuts = cuts; for (const q of paper.questions) if (q.cut !== undefined && !cuts[q.cut]) delete q.cut; }

let lock = null, awake = 0; // the screen stays on while files are read or written
const wake = async () => { if (!awake || lock || document.hidden) return; lock = (await navigator.wakeLock?.request("screen").catch(() => null)) || null; lock?.addEventListener("release", () => { lock = null; }); if (!awake) lock?.release(); };
export function stayAwake(on) { awake += on ? 1 : -1; if (awake) wake(); else lock?.release().catch(() => {}); }
addEventListener("visibilitychange", wake); // (a phone takes the wish back when the page is left)

// ---- files ----------------------------------------------------------------------------

const listOf = (kind) => (kind === "deck" ? state.course.decks : state.course.papers);
export const isPicture = (f) => f.type.startsWith("image/") || /\.(?:jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(f.name);
const bareName = (f) => f.name.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").trim();
let line = Promise.resolve(); // one file at a time: phones cannot do more
const chain = (work) => { line = line.then(work, work); };
const part = () => `${state.course.id}-${id()}`; // files are kept under the name of their course
export function remove(item, kind) { const list = listOf(kind), at = list.indexOf(item); if (at < 0) return; item.stop?.abort(); item.gone = true; list.splice(at, 1); drop(`${kind === "deck" ? "file" : "cuts"}-${item.id}`); if (kind === "deck") state.base = null; tell("files"); refresh(); }
export function unlock(item, kind, password) { item.password = password; chain(() => read(item, kind)); }

export function add(kind, list) {
  list = [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })); if (!list.length) return; own(); const { course } = state;
  if (kind === "deck") {
    for (const file of list) {
      const old = course.decks.find((d) => d.name === file.name && d.size === file.size);
      if (old && (old.reading || (old.doc && old.file))) { tell("toast", "هذا الملف موجود"); continue; } if (old && !old.doc) remove(old, kind); // (it failed before: another try)
      if (old?.doc) { old.file = file; state.base = null; if (old.secret) chain(() => read(old, "deck")); else keep(`file-${old.id}`, file); refresh(); continue; }
      const deck = { id: part(), name: file.name, size: file.size, pdf: /\.pdf$/i.test(file.name) || file.type === "application/pdf", file, reading: "ينتظر دوره" }; course.decks.push(deck); chain(() => read(deck, "deck"));
    }
    if (!course.name && list.length === 1) course.name = bareName(list[0]).replace(/[-]+/g, " ").trim().slice(0, 80);
  } else {
    const pictures = list.filter(isPicture), groups = [...list.filter((f) => !isPicture(f)).map((f) => [f]), ...(pictures.length ? [pictures] : [])]; // pictures chosen together are pages of one paper
    for (const group of groups) {
      const sign = group.map((f) => `${f.name}:${f.size}`).join("|"), twin = course.papers.find((p) => p.sign === sign); if (twin && !twin.error) { tell("toast", "هذا الاختبار موجود"); continue; } if (twin) remove(twin, kind);
      const paper = { id: part(), sign, name: isPicture(group[0]) ? fresh() : bareName(group[0]).slice(0, 60), files: group, text: "", questions: [], cuts: [], reading: "ينتظر دوره" }; course.papers.push(paper); chain(() => read(paper, "paper"));
    }
  }
  tell("files");
}
/** A name that no paper of this course has: "اختبار 3". */
const fresh = () => { let n = state.course.papers.length + 1; while (state.course.papers.some((p) => p.name === `اختبار ${n}`)) n++; return `اختبار ${n}`; };
export function paste() { own(); const { papers } = state.course, paper = { id: part(), name: fresh(), text: "", questions: [], cuts: [] }; papers.push(paper); tell("files"); return paper; }

async function read(item, kind) {
  if (item.gone) return;
  Object.assign(item, { error: "", locked: false, offline: false, reading: "أفتح الملف", at: 0, of: 0, stop: new AbortController() }); tell("files");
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
        const got = await readPaper(file, { signal, password: item.password, onPage: (at, of) => (many > 1 ? step("أقرأ الصور", k + 1, many) : step("أقرأ الورقة", at, of)), onCut: (at, of) => many === 1 && step("أقص الأسئلة، صفحة", at, of) }).catch((e) => { if (many > 1) e.message = `${file.name}: ${e.message}`; throw e; });
        if (signal.aborted) return; const first = cuts.length; cuts.push(...got.cuts); item.photo ||= got.photo;
        for (const q of got.questions) questions.push({ ...q, no: q.n, n: questions.length + 1, ...(q.cut !== undefined && { cut: first + q.cut }) });
      }
      Object.assign(item, { questions, text: questionsText(questions), files: null }); dress(item, cuts); if (cuts.length) keep(`cuts-${item.id}`, cuts);
      if (!questions.length) item.error = "ما لقيت أسئلة في هذا الملف. إذا كان صورة، صوّرها أوضح، أو الصق الأسئلة كنص";
    }
    item.reading = "";
  } catch (error) { item.reading = ""; item.locked = error.code === "password"; item.offline = error.code === "offline" || /imported module|importing a module|failed to fetch/i.test(error.message); item.error = item.locked && item.password ? "كلمة المرور غير صحيحة" : error.code ? error.message : item.offline ? "ما اكتمل تحميل الأداة. تأكد من اتصالك بالإنترنت ثم حدّث الصفحة" : `ما قدرت أقرأ الملف (${String(error.message || error).slice(0, 80)})`; } finally { stayAwake(false); }
  if (item.gone) return; refresh(); tell("files"); // (in this order: a result without this file is not shown any more)
}

/** Takes a corrected text. A question that is still the same one keeps its picture and its answer. */
export function rewrite(paper, text) {
  const before = paper.questions, words = (t) => new Set(t.match(/\p{L}{2,}/gu) || []), like = (a, b) => { const x = words(a), y = words(b), n = [...x].filter((w) => y.has(w)).length; return n / Math.max(1, Math.min(x.size, y.size)); };
  paper.text = text; paper.questions = questionsOf(text).map((q) => { const old = before.find((o) => o.n === q.n && like(o.text, q.text) >= 0.4); return old ? { ...q, no: old.no, ...(old.shown && { shown: true }), ...(old.photo && old.text === q.text && { photo: true }), ...(old.cut !== undefined && { cut: old.cut }) } : q; });
  if (paper.questions.length) paper.error = ""; refresh();
}

// ---- from files to a result -----------------------------------------------------------

export const keyOf = (slide) => slide.key, nameOf = (slide) => `سلايد ${slide.page}`;
export const fileOf = (slide) => (state.base.decks.length > 1 ? slide.deck.name.replace(/\.[^.]+$/, "") : "");
export const unitOf = (slide) => [...new Set([state.base.units[slide.unit]?.name, fileOf(slide)])].filter(Boolean).join("، ");
export const headOf = (slide) => slide.text.split("\n").find((l) => l.trim())?.replace(/[|*]/g, " ").trim().slice(0, 80) || "بدون كلام";
export async function picture(slide, width) {
  const { pictures } = state.base; if (pictures?.has(slide)) return pictures.of(slide, width);
  const { textSlide, ready } = await import("./draw.js"); await ready(); return textSlide(slide, width);
}
/** A slide's own file was moved or changed since it was chosen: its text stays, and the reader is told. */
export function lost(slide) { slide.deck.file = null; tell("files"); refresh(); }

const breathe = () => new Promise((next) => setTimeout(next)), saying = (text, trouble = "") => { state.say = text; state.trouble = trouble; tell("say"); };
export const waiting = () => [...state.course.decks, ...state.course.papers].filter((f) => f.reading);
export async function refresh() {
  const mine = ++turn; state.working = true; try { await work(mine); } finally { if (mine === turn && state.working) { state.working = false; tell("result"); } }
}
/** From what was read to a result; a newer turn stops an older one. */
async function work(mine) {
  const { course } = state, decks = course.decks.filter((d) => d.doc && !d.reading), papers = course.papers.filter((p) => p.questions?.length && !p.reading);
  save(); if (!decks.length || !papers.length) { state.result = null; return saying(""); }
  const key = decks.map((d) => `${d.id}${d.file ? "+" : ""}`).join();
  if (state.base?.key !== key) {
    saying("أرتب السلايدات"); await breathe();
    const list = decks.map((d) => ({ name: d.name, doc: d.doc })), { slides, units } = slidesOf(list), { Pictures } = await files().catch(() => ({})); if (mine !== turn) return;
    for (const s of slides) { s.deck = decks[s.file]; s.key = `${s.deck.id}:${s.page}`; } state.base?.pictures?.close(); state.base = { key, decks, slides, units, ready: prepare(list, slides), links: new Map(), pictures: Pictures ? new Pictures(decks) : null };
  }
  const { base } = state, place = new Map(base.slides.map((s) => [keyOf(s), s.id])), asks = [], all = papers.reduce((n, p) => n + p.questions.length, 0); let pause = performance.now();
  for (const paper of papers) {
    const links = []; for (const q of paper.questions) {
      const text = `${q.text}|${q.answer || q.options.join()}`; let found = base.links.get(text); if (!found) { found = link(base.ready, q); base.links.set(text, found); } links.push(found);
      if (performance.now() - pause > 60) { saying(`أربط الأسئلة بسلايداتها: ${asks.length + links.length} من ${all}`); await breathe(); if (mine !== turn) return; pause = performance.now(); }
    }
    const ours = links.filter((l) => l.found).length >= 0.4 * links.length; // most of it is of this course, so the rest is too: the best slide is shown, to be confirmed
    paper.questions.forEach((q, i) => {
      const found = links[i], name = `${paper.id}|${q.text.slice(0, 90)}`, pick = course.picks[name], slide = pick === "none" ? -1 : place.get(pick) ?? (found.found || (ours && found.maybe) ? found.list[0].id : -1);
      asks.push({ ...q, cut: q.cut === undefined ? null : paper.cuts?.[q.cut] || null, paper, name, from: paper.name, list: found.list, sure: found.sure, pick, slide });
    });
  }
  const lists = papers.map((p) => asks.filter((a) => a.paper === p && a.slide >= 0).map((a) => a.slide)), hits = lists.flat();
  if (!hits.length) { state.result = null; return saying("", "ما لقيت لأي سؤال سلايد. تأكد إن السلايدات والاختبارات لنفس المادة."); }
  const ranked = order(base.slides, hits), test = selfTest(base.slides, lists); if (mine !== turn) return;
  state.result = { asks, papers, ranked, test, asked: ranked.filter((r) => r.asked).length, lost: asks.length - hits.length }; saying("");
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
export function pick(ask, value) { state.course.picks[ask.name] = value; for (const a of state.result?.asks || []) if (a.text === ask.text && a.answer === ask.answer) state.course.picks[a.name] = value; return refresh(); }
