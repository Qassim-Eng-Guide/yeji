// The tool: slides and past papers in, the slides worth studying out.

import { $, el, count, size, letters, direction, wordsOn } from "./words.js";
import { questionsOf, questionsText } from "./questions.js";
import { slidesOf, prepare, link, merge } from "./match.js";
import { order, selfTest } from "./rank.js";
import { Sheet } from "./bubbles.js";
import { keep, recall, drop } from "./store.js";

const PROMPT = `اكتب أسئلة الاختبار الموجودة في الصور كما هي، بدون تغيير ولا حذف ولا شرح، بهذا الشكل بالضبط:

1- نص السؤال
أ) الخيار الأول
✓ ب) الخيار المحدد في الصورة
ج) الخيار الثالث
د) الخيار الرابع

ضع علامة ✓ قبل الخيار المحدد في الصورة فقط، وإن لم يكن محددًا فلا تضع علامة ولا تخمّن. اترك سطرًا فارغًا بين كل سؤال والذي بعده.`;

let base = null, result = null, turn = 0, last = 0, demo = false, shelf = []; // shelf: the saved courses, the latest first
const files = () => import("./files.js"), id = () => `${Date.now().toString(36)}${(last++).toString(36)}`;
const blank = () => ({ id: id(), name: "", decks: [], papers: [], picks: {}, done: {}, budget: 0 }), course = blank();
const percent = (a, b) => `${Math.round((100 * a) / b)}%`;

// ---- small things ---------------------------------------------------------------------

let toastTimer;
function toast(text) { const t = $("toast"); t.textContent = text; t.classList.add("on"); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), 3200); }
async function copy(text) {
  try { await navigator.clipboard.writeText(text); } catch { const a = el("textarea", { value: text }); document.body.append(a); a.select(); document.execCommand("copy"); a.remove(); }
  toast("انتسخ");
}
let saver;
function save() { clearTimeout(saver); saver = setTimeout(store, 500); }
async function store() {
  clearTimeout(saver);
  const decks = course.decks.filter((d) => d.doc), papers = course.papers.filter((p) => p.text); if (demo || !(decks.length || papers.length)) return;
  await keep(`course-${course.id}`, { ...course, decks: decks.map(({ id, name, size, pdf, password, secret, doc }) => ({ id, name, size, pdf, secret: !!(password || secret), doc })), papers: papers.map(({ id, name, text, photo }) => ({ id, name, text, photo })) });
  if (!shelf.some((c) => c.id === course.id)) { navigator.storage?.persist?.().catch(() => {}); history.replaceState(null, "", `#${course.id}`); }
  shelf = [{ id: course.id, name: course.name }, ...shelf.filter((c) => c.id !== course.id)]; await keep("courses", shelf); drawShelf();
}
addEventListener("visibilitychange", () => { if (document.hidden) store(); });
/** Another course, a new one, or the sample: each opens on a fresh page. */
async function go(where) { await store(); location.hash = where; location.reload(); }
function drawShelf() {
  const others = shelf.filter((c) => c.id !== course.id), full = course.decks.length + course.papers.length > 0;
  $("shelf").hidden = !demo && !others.length && !full;
  $("shelf").replaceChildren(...[demo && el("span", {}, "هذا مثال على مادة مخترعة."), !demo && others.length > 0 && el("span", {}, "موادك:"), ...(demo ? [] : others.map((c) => el("button", { className: "oval small", onclick: () => go(c.id) }, c.name || "بدون اسم"))), (demo || full) && el("button", { className: demo ? "oval small" : "link", onclick: () => go(demo ? "" : "new") }, demo ? "ابدأ بمادتك" : "مادة جديدة")].filter(Boolean));
}
/** Leaves the sample as soon as someone brings files of their own. */
function own() { if (!demo) return; demo = false; Object.assign(course, blank()); base = result = null; $("course").value = ""; history.replaceState(null, "", "#new"); drawFiles(); show(); }

let lock = null, awake = 0; // the screen stays on while files are read or written
async function stayAwake(on) { awake += on ? 1 : -1; if (awake && !lock) lock = await navigator.wakeLock?.request("screen").catch(() => null); else if (!awake) { lock?.release().catch(() => {}); lock = null; } }

// ---- pictures of slides, drawn when they come near the screen --------------------------

const shown = new Map(), queue = []; // slide key -> address of its picture
let busy = false;
const keyOf = (slide) => `${base.decks[slide.file].id}:${slide.page}`;
async function picture(slide, width) {
  if (base.pictures?.has(slide)) return base.pictures.of(slide, width);
  const { textSlide, ready } = await import("./draw.js"); await ready();
  return textSlide(slide, width);
}
async function pump() {
  if (busy) return; busy = true;
  while (queue.length) {
    const box = queue.pop(); if (!box.near || !box.isConnected || box.done) continue;
    try { const key = box.key; let url = shown.get(key); if (!url) { url = URL.createObjectURL(await picture(box.slide, 960)); shown.set(key, url); } if (box.key === key) box.put(url); } catch (error) {
      box.lastChild.textContent = "ما قدرت أعرض هذا السلايد"; box.done = true;
      if (/NotReadable|NotFound/.test(error?.name)) { base.decks[box.slide.file].file = null; drawFiles("deck"); refresh(); } // moved or changed since it was chosen: its text stays, and the reader is told
    }
  }
  busy = false;
}
const near = new IntersectionObserver((list) => { for (const { target, isIntersecting } of list) { target.near = isIntersecting; if (isIntersecting && !target.done) { queue.push(target); pump(); } } }, { rootMargin: "500px" });
function pic(slide, set = {}) {
  const { bare, ...rest } = set, tag = set.onclick ? "button" : "div", key = keyOf(slide), sign = !bare && el("small", {}, [nameOf(slide), fileOf(slide)].filter(Boolean).join("، "));
  if (!base.pictures?.has(slide)) { const { title, body } = wordsOn(slide); return el(tag, { className: "pic words", dir: direction(slide.text), ...rest }, sign, el("strong", {}, title), el("span", {}, body)); }
  const box = el(tag, { className: "pic", ...rest }, sign, el("span", {}, "أرسم السلايد")); if (slide.ratio) box.style.aspectRatio = slide.ratio;
  Object.assign(box, { slide, key, done: false, put(url) { box.done = true; box.lastChild.replaceWith(el("img", { src: url, alt: `سلايد ${slide.page}: ${headOf(slide)}`, decoding: "async" })); near.unobserve(box); } });
  if (shown.has(key)) box.put(shown.get(key)); else near.observe(box);
  return box;
}
const nameOf = (slide) => `سلايد ${slide.page}`, fileOf = (slide) => (base.decks.length > 1 ? base.decks[slide.file].name.replace(/\.[^.]+$/, "") : "");
const headOf = (slide) => slide.text.split("\n").find((l) => l.trim())?.replace(/[|*]/g, " ").trim().slice(0, 80) || "بدون كلام";
const unitOf = (slide) => [...new Set([base.units[slide.unit]?.name, fileOf(slide)])].filter(Boolean).join("، ");

// ---- files ----------------------------------------------------------------------------

function row(item, kind) {
  const list = kind === "deck" ? course.decks : course.papers, remove = () => { item.stop?.abort(); list.splice(list.indexOf(item), 1); if (kind === "deck") drop(`file-${item.id}`); drawFiles(kind); refresh(); };
  const title = kind === "deck" ? el("b", {}, item.name) : el("b", {}, el("input", { value: item.name, className: "title", maxLength: 60, ariaLabel: "اسم النموذج", oninput: (e) => { item.name = e.target.value.trim() || "نموذج"; save(); later(); } }));
  const [say, look] = sayOf(item, kind), state = el("p", { className: look }, say), side = el("div", { className: "side" });
  if (kind === "paper" && !item.reading && !item.error) side.append(el("button", { className: "link", ariaExpanded: !!item.open, onclick: () => { item.open = !item.open; item.row = null; drawFiles(kind); if (item.open) $(`text-${item.id}`).focus(); } }, item.open ? "تم" : "راجعها"));
  side.append(el("button", { className: "link", onclick: remove }, item.reading ? "أوقف" : "شيله"));
  const li = el("li", {}, title, state, side);
  if (item.reading) { const bar = el("progress", item.of ? { max: item.of, value: item.at } : {}); li.append(bar); item.tick = () => { state.textContent = item.reading; if (item.of) { bar.max = item.of; bar.value = item.at; } }; }
  if (item.locked) { const input = el("input", { type: "password", className: "field", placeholder: "كلمة مرور الملف", ariaLabel: "كلمة مرور الملف", autocomplete: "off" }), go = () => { item.password = input.value; read(item, kind); }; input.onkeydown = (e) => { if (e.key === "Enter") go(); }; li.append(el("div", { className: "row" }, input, el("button", { className: "oval small", onclick: go }, "افتح"))); }
  if (item.open) {
    const area = el("textarea", { id: `text-${item.id}`, value: item.text, dir: "auto", spellcheck: false, ariaLabel: `أسئلة ${item.name}`, placeholder: "1- نص السؤال\nأ) خيار\n✓ ب) الخيار الصحيح\nج) خيار\nد) خيار\n\n2- السؤال الثاني..." });
    let wait; area.oninput = () => { item.text = area.value; clearTimeout(wait); wait = setTimeout(() => { item.questions = questionsOf(item.text); [state.textContent, state.className] = sayOf(item, kind); refresh(); }, 600); };
    li.append(area); item.row = li; // stays as it is while someone is writing in it
  }
  return li;
}
/** What the line under a file says, and whether something is wrong. */
function sayOf(item, kind) {
  if (item.error) return [item.error, "bad"];
  if (item.reading) return [item.reading, ""];
  if (kind === "deck") return [[count(item.doc.pages.length, "slide"), size(item.size), item.pdf && !item.file ? "اختره مرة ثانية عشان تظهر صوره" : ""].filter(Boolean).join("، "), ""];
  if (!item.text.trim()) return ["الصق الأسئلة هنا، أو اكتبها", ""];
  const all = item.questions.length, right = item.questions.filter((q) => q.answer).length;
  return all ? [`${count(all, "question")}${right === all ? " بأجوبتها" : right ? `، ${right} منها بأجوبتها` : " بدون أجوبة"}${item.photo ? ". مقروءة من صورة، راجعها" : ""}`, ""] : ["ما لقيت أسئلة في هذا النص", "bad"];
}
/** Draws one list, or both. The other list stays untouched: someone may be writing in it. */
function drawFiles(kind) {
  if (kind !== "paper") $("deck-list").replaceChildren(...course.decks.map((d) => row(d, "deck")));
  if (kind !== "deck") $("paper-list").replaceChildren(...course.papers.map((p) => (p.open && p.row && !p.reading && !p.error ? p.row : row(p, "paper"))));
  $("example").hidden = course.decks.length + course.papers.length > 0;
  $("wipe").hidden = demo || !$("example").hidden; drawShelf();
}

async function read(item, kind) {
  Object.assign(item, { error: "", locked: false, reading: "أفتح الملف", at: 0, of: 0, stop: new AbortController() }); drawFiles(kind);
  const { signal } = item.stop, began = performance.now(), tell = (at, of, photo) => {
    item.at = at; item.of = of; const left = ((performance.now() - began) / at) * (of - at) / 60000;
    item.reading = `${photo ? "أقرأ الصور" : "قرأت"} ${at} من ${of}${at > 12 && left > 1.2 ? `، باقي تقريبًا ${count(Math.round(left), "minute")}` : ""}`; item.tick?.();
  };
  stayAwake(true);
  try {
    const { readSlides, readPaper } = await files();
    if (kind === "deck") {
      const doc = await readSlides(item.file, { signal, password: item.password, onPage: (at, of, _, photo) => tell(at, of, photo) });
      if (signal.aborted) return;
      item.doc = { pages: doc.pages.map(({ number, blocks, width, height }) => ({ number, blocks, ratio: width && height ? Math.round((1000 * width) / height) / 1000 : 0 })) };
      if (!item.doc.pages.length) throw new Error("ما لقيت سلايدات في الملف");
      base = null; if (!item.password) keep(`file-${item.id}`, item.file); // a locked file is asked for again: passwords are never kept
    } else {
      let text = "";
      for (const [k, file] of item.files.entries()) {
        const got = await readPaper(file, { signal, password: item.password, onPage: (at, of) => { if (item.files.length === 1) tell(at, of); } });
        if (signal.aborted) return;
        text += `${text ? "\n\n" : ""}${got.text}`; item.photo ||= got.photo; if (item.files.length > 1) tell(k + 1, item.files.length, true);
      }
      const questions = questionsOf(text); Object.assign(item, { questions, text: questions.length ? questionsText(questions) : text, open: item.photo || !questions.length, files: null, row: null });
      if (item.photo) $("photo-tips").open = true;
    }
    item.reading = "";
  } catch (error) { item.reading = ""; item.locked = error.code === "password"; item.error = item.locked && item.password ? "كلمة المرور غير صحيحة" : error.code ? error.message : `ما قدرت أقرأ الملف (${String(error.message || error).slice(0, 80)})`; }
  stayAwake(false); drawFiles(kind); refresh();
}
const isPicture = (f) => f.type.startsWith("image/") || /\.(?:jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(f.name), bareName = (f) => f.name.replace(/\.[^.]+$/, "");
function add(kind, list) {
  list = [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })); if (!list.length) return; own();
  if (kind === "deck") {
    for (const file of list) {
      const old = course.decks.find((d) => d.name === file.name && d.size === file.size);
      if (old?.doc) { if (old.file) toast("هذا الملف موجود"); else { old.file = file; base = null; if (old.secret) chain(() => read(old, "deck")); else keep(`file-${old.id}`, file); } refresh(); continue; }
      const deck = { id: id(), name: file.name, size: file.size, pdf: /\.pdf$/i.test(file.name) || file.type === "application/pdf", file, reading: "ينتظر دوره" }; course.decks.push(deck); chain(() => read(deck, "deck"));
    }
    if (!course.name && list.length === 1) { course.name = bareName(list[0]).replace(/[_-]+/g, " ").trim().slice(0, 80); $("course").value = course.name; }
  } else {
    const pictures = list.filter(isPicture), groups = [...list.filter((f) => !isPicture(f)).map((f) => [f]), ...(pictures.length ? [pictures] : [])];
    for (const group of groups) { const paper = { id: id(), name: isPicture(group[0]) ? `نموذج ${course.papers.length + 1}` : bareName(group[0]).slice(0, 60), files: group, text: "", questions: [], reading: "ينتظر دوره" }; course.papers.push(paper); chain(() => read(paper, "paper")); }
  }
  drawFiles(kind);
}
let line = Promise.resolve(); // one file at a time: phones cannot do more
const chain = (work) => { line = line.then(work, work); };

// ---- from files to a result -----------------------------------------------------------

const breathe = () => new Promise((next) => setTimeout(next));
let timer; const later = () => { clearTimeout(timer); timer = setTimeout(show, 700); };
const working = (text) => { $("working").hidden = !text; $("working").textContent = text || ""; };

async function refresh() {
  const mine = ++turn, decks = course.decks.filter((d) => d.doc && !d.reading), papers = course.papers.filter((p) => p.questions?.length && !p.reading);
  save();
  if (!decks.length || !papers.length) { result = null; show(); return working(decks.length && !course.papers.length ? "باقي أسئلة السنوات السابقة، وتطلع لك النتيجة." : ""); }
  const key = decks.map((d) => `${d.id}${d.file ? "+" : ""}`).join();
  if (base?.key !== key) {
    working("أرتب السلايدات"); await breathe();
    const list = decks.map((d) => ({ name: d.name, doc: d.doc })), { slides, units } = slidesOf(list), { Pictures } = await files().catch(() => ({}));
    if (mine !== turn) return;
    base?.pictures?.close(); base = { key, decks, slides, units, ready: prepare(list, slides), links: new Map(), pictures: Pictures ? new Pictures(decks) : null };
  }
  const place = new Map(base.slides.map((s) => [keyOf(s), s.id])), asks = [], all = papers.reduce((n, p) => n + p.questions.length, 0); let pause = performance.now();
  for (const paper of papers) for (const q of paper.questions) {
    const text = `${q.text}|${q.answer || q.options.join()}`; let found = base.links.get(text);
    if (!found) { found = link(base.ready, q); base.links.set(text, found); }
    const name = `${paper.id}|${q.text.slice(0, 90)}`, pick = course.picks[name], slide = pick === "none" ? -1 : place.get(pick) ?? (found.found ? found.list[0].id : -1);
    asks.push({ ...q, paper, name, from: `${paper.name} س${q.n}`, list: found.list, sure: found.sure, pick, slide });
    if (performance.now() - pause > 60) { working(`أربط الأسئلة بسلايداتها: ${asks.length} من ${all}`); await breathe(); if (mine !== turn) return; pause = performance.now(); }
  }
  const lists = papers.map((p) => asks.filter((a) => a.paper === p && a.slide >= 0).map((a) => a.slide)), hits = lists.flat();
  if (!hits.length) { result = null; show(); return working("ما لقيت لأي سؤال سلايد. تأكد إن السلايدات والاختبارات لنفس المادة."); }
  const ranked = order(base.slides, hits), test = selfTest(base.slides, lists);
  if (mine !== turn) return;
  result = { asks, papers, ranked, test, asked: ranked.filter((r) => r.asked).length, lost: asks.length - hits.length };
  working(""); show();
}

function chosen() {
  const { ranked, asked, test } = result; let n = course.budget;
  if (!n && test) { n = test.curve.findIndex((c) => c >= 0.8 * test.total); if (n < 0) n = ranked.length; }
  n = Math.max(asked, Math.min(ranked.length, n || Math.round(asked * 2.2)));
  return { n, next: ranked.slice(asked, n).map((r) => base.slides[r.id]).sort((a, b) => a.id - b.id) };
}
const cardsOf = (slideId) => merge(result.asks.filter((a) => a.slide === slideId));
const tested = (n) => { const { test } = result; return test ? `اختبرت الأداة نفسها: أخفت كل نموذج، ورتبت السلايدات من باقي النماذج، وأول ${n} سلايد كان فيها جواب ${test.curve[Math.min(n, test.curve.length - 1)]} من ${count(test.total, "question")} مخفي (${percent(test.curve[Math.min(n, test.curve.length - 1)], test.total)}).` : ""; };

// ---- what is on the page --------------------------------------------------------------

let sheet = null, first = true;
function question(ask, tools = true) {
  const box = el("div", { className: "q", dir: direction(ask.text) }, el("h4", {}, ask.text)), marks = letters(ask.text);
  if (ask.options.length) box.append(el("ol", {}, ask.options.map((o, k) => el("li", { className: k === ask.right ? "on" : "", onclick: (e) => { if (!$("step-result").classList.contains("hide") || box.classList.contains("seen") || ask.right < 0) return; box.classList.add("seen"); if (k !== ask.right) e.currentTarget.classList.add("wrong"); } }, el("i", {}, marks[k]), el("span", {}, o)))));
  if (ask.right < 0 && ask.answer) box.append(el("p", { className: "right" }, `الجواب: ${ask.answer}`));
  if (tools) box.append(el("p", { className: "from" }, [].concat(ask.from).join("، "), ask.answer && el("button", { className: "link reveal", onclick: () => box.classList.add("seen") }, "أظهر الجواب"), el("button", { className: "link", onclick: () => choose(ask) }, "مو من هذا السلايد؟")));
  return box;
}

function show() {
  clearTimeout(timer);
  $("step-result").hidden = !result; if (!result) { $("step-check").hidden = true; first = true; return; }
  showCheck(); showResult();
}
function showCheck() {
  const open = result.asks.filter((a) => !a.sure && !a.pick), unsure = result.asks.filter((a) => !a.sure).length, ask = open[0];
  $("step-check").hidden = !unsure;
  $("check-say").textContent = !open.length ? "راجعت كل المشكوك فيه." : `${result.lost > result.asks.length / 2 ? "أغلب الأسئلة ما لقيت لها سلايد. تأكد إن السلايدات والاختبارات لنفس المادة. " : ""}${count(open.length, "question")} من ${result.asks.length} ما أنا متأكد من سلايداتها. راجعها إذا تبي نتيجة أدق.`;
  if (!ask) return $("check-card").replaceChildren();
  const decide = (value) => { course.picks[ask.name] = value; refresh(); }, slide = base.slides[ask.slide];
  $("check-card").replaceChildren(el("div", { className: "check" },
    el("div", {}, question(ask, false), el("p", { className: "from" }, ask.from)),
    slide ? pic(slide) : el("p", { className: "quiet" }, "ما لقيت له سلايد واضح."),
    el("div", { className: "row" },
      slide ? el("button", { className: "oval full small", onclick: () => decide(keyOf(slide)) }, "إيه، هذا سلايده") : el("button", { className: "oval full small", onclick: () => choose(ask) }, "ورني الأقرب له"),
      slide ? el("button", { className: "oval small", onclick: () => choose(ask) }, "لا، ورني غيره") : el("button", { className: "oval small", onclick: () => decide("none") }, "ما هو في السلايدات"),
      el("button", { className: "link", onclick: () => { for (const a of open) course.picks[a.name] = a.slide < 0 ? "none" : keyOf(base.slides[a.slide]); refresh(); } }, "اعتمدها كلها"))));
}

/** Another slide for a question: the next likely ones, or any number. */
function choose(ask) {
  const box = $("chooser"), done = (value) => { course.picks[ask.name] = value; for (const a of result.asks) if (a.text === ask.text && a.answer === ask.answer) course.picks[a.name] = value; box.close(); refresh(); };
  const decks = base.decks.length > 1 ? el("select", { className: "field", ariaLabel: "الملف" }, base.decks.map((d, k) => el("option", { value: k }, d.name))) : null, input = el("input", { type: "number", min: 1, inputMode: "numeric", className: "field", placeholder: "رقم السلايد", ariaLabel: "رقم السلايد" });
  const go = () => { const slide = base.slides.find((s) => s.file === +(decks?.value || 0) && s.page === +input.value); if (slide) done(keyOf(slide)); else toast("ما فيه سلايد بهذا الرقم"); };
  input.onkeydown = (e) => { if (e.key === "Enter") go(); };
  box.replaceChildren(el("h2", { id: "chooser-head" }, "من أي سلايد؟"), question(ask, false),
    el("div", { className: "more" }, ask.list.filter((l) => l.id !== ask.slide).slice(0, 5).map((l) => pic(base.slides[l.id], { onclick: () => done(keyOf(base.slides[l.id])) }))),
    el("div", { className: "row" }, decks, input, el("button", { className: "oval small", onclick: go }, "اختره")),
    el("div", { className: "row" }, el("button", { className: "oval small", onclick: () => done("none") }, "ما هو في السلايدات"), el("button", { className: "link", onclick: () => box.close() }, "رجوع")));
  box.showModal();
}

function showResult() {
  const { asked, ranked, asks, papers, lost } = result, total = base.slides.length, top = ranked.slice(0, asked).sort((a, b) => a.id - b.id), { n } = chosen(), range = $("budget");
  $("result-say").textContent = `${count(asks.length - lost, "question")} من ${count(papers.length, "paper")}، ${asks.length - lost === 1 ? "جا" : "وكلها جت"} من ${count(asked, "slide")} من أصل ${total}.${lost ? ` وباقي ${count(lost, "question")} بدون سلايد.` : ""}`;
  Object.assign(range, { min: asked, max: ranked.length }); range.value = n; range.hidden = asked === ranked.length;
  $("sheet").ariaLabel = `كل سلايدات المادة. المظلل منها جت منه أسئلة: ${top.map((r) => base.slides[r.id].page).join("، ")}`;
  sheet ??= new Sheet($("sheet"), (k) => { const s = base.slides[k], hits = result.asks.filter((a) => a.slide === k).length; return `${nameOf(s)}: ${headOf(s)}${hits ? ` (انسأل ${count(hits, "time")})` : ""}`; }, $("sheet-note"), (k) => document.getElementById(`slide-${k}`)?.scrollIntoView({ block: "start" }));
  // what each lecture was asked
  const rows = unitRows(); $("units").replaceChildren(...(rows.length < 2 ? [] : [el("table", { className: "units" }, el("thead", {}, el("tr", {}, el("th", {}, "المحاضرة"), el("th", {}, "سلايداتها"), el("th", {}, "انسأل عن"), el("th", {}, "الأسئلة"), el("th", { className: "bar" }))), el("tbody", {}, rows.map((r) => el("tr", {}, el("td", { dir: "auto" }, r.name), el("td", {}, r.slides), el("td", {}, r.asked), el("td", {}, r.questions), el("td", { className: "bar" }, el("i", { style: `width:${(100 * r.questions) / Math.max(...rows.map((x) => x.questions), 1)}%` }))))))]));
  $("asked-head").textContent = `ابدأ بهذي: ${count(asked, "slide")} جت منها الأسئلة`;
  $("study-list").replaceChildren(...top.map((r) => {
    const slide = base.slides[r.id], key = keyOf(slide), li = el("li", { id: `slide-${slide.id}`, className: course.done[key] ? "done" : "" });
    const tick = el("input", { type: "checkbox", checked: !!course.done[key], onchange: () => { if (tick.checked) course.done[key] = 1; else delete course.done[key]; li.classList.toggle("done", tick.checked); save(); progress(); } });
    li.append(el("div", { className: "top" }, el("b", {}, nameOf(slide)), el("span", {}, unitOf(slide)), el("em", {}, `انسأل ${count(r.asked, "time")}`), el("label", {}, tick, "ذاكرته")), pic(slide, { bare: true }), ...cardsOf(slide.id).map((c) => question(c)));
    return li;
  }));
  budget(first); first = false; progress();
}
const progress = () => { const { asked, ranked } = result, n = ranked.slice(0, asked).filter((r) => course.done[keyOf(base.slides[r.id])]).length; $("done-say").textContent = n ? `ذاكرت ${n} من ${asked}` : ""; };
function unitRows() {
  return base.units.map((u, k) => { const own = base.slides.filter((s) => s.unit === k), ids = new Set(own.map((s) => s.id)), asks = result.asks.filter((a) => ids.has(a.slide)); return { name: u.name || `محاضرة ${k + 1}`, slides: own.length, asked: new Set(asks.map((a) => a.slide)).size, questions: asks.length }; });
}
function marks() { const { next } = chosen(), map = new Map(next.map((s) => [s.id, 1])); for (const r of result.ranked.slice(0, result.asked)) map.set(r.id, 2); return new Map([...map].sort((a, b) => a[0] - b[0])); }
let drawn;
function budget(slow) {
  const { n, next } = chosen(), { test, asked } = result;
  $("budget-say").textContent = next.length ? `بتذاكر ${count(n, "slide")}؟` : "";
  $("test-say").textContent = test ? `${tested(n)} هذا ترجيح من أسئلتك السابقة، وليس ضمانًا.` : result.papers.length > 1 ? "نماذجك تتشابه كثير، فما أقدر أختبر نفسي بها. أضف نموذجًا مختلفًا وأقول لك كم يغطي الترتيب." : "أضف نموذجًا ثانيًا، وتختبر الأداة نفسها وتقول لك كم تغطي. والترتيب ترجيح من أسئلتك السابقة، وليس ضمانًا.";
  sheet.set(base.slides.length, marks(), slow);
  clearTimeout(drawn); drawn = setTimeout(() => { $("more-head").textContent = next.length ? `وبعدها هذي: ${count(next.length, "slide")} تشبهها، ما جا منها شيء للحين` : ""; $("more-list").replaceChildren(...next.map((s) => el("li", {}, pic(s)))); }, slow ? 0 : 250);
  range(asked);
}
const range = (asked) => { const r = $("budget"); r.ariaValueText = `${r.value} سلايد`; r.style.setProperty("--at", `${(100 * (r.value - asked)) / Math.max(1, r.max - asked)}%`); };

// ---- the study file -------------------------------------------------------------------

let making = null;
async function download() {
  if (making) { making.abort(); return; }
  making = new AbortController(); const { signal } = making, button = $("save"), say = $("save-say"); button.textContent = "أوقف"; say.textContent = "أجهز الملف"; stayAwake(true);
  try {
    const { studyPdf } = await import("./study.js"), { next, n } = chosen(), top = result.ranked.slice(0, result.asked).sort((a, b) => a.id - b.id).map((r) => ({ slide: base.slides[r.id], cards: cardsOf(r.id), times: r.asked }));
    const blob = await studyPdf({ name: course.name, slides: base.slides, marks: marks(), rows: unitRows().filter((r) => r.questions || base.units.length > 1), papers: result.papers.map((p) => p.name), tested: tested(n), asked: top, next }, (slide) => picture(slide, 1360), { signal, label: (s) => ({ number: nameOf(s), unit: unitOf(s) }), onStep: (k, of) => { say.textContent = `رسمت ${k} من ${of}`; } });
    const url = URL.createObjectURL(blob), name = `${(course.name || "ملف المذاكرة").replace(/[\\/:*?"<>|]+/g, " ").trim()} - يجي.pdf`, a = el("a", { href: url, download: name, className: "oval" }, `احفظ الملف (${size(blob.size)})`);
    say.replaceChildren(a); a.click();
  } catch (error) { say.textContent = error.name === "AbortError" ? "" : `ما اكتمل الملف (${String(error.message || error).slice(0, 80)}). قلل عدد السلايدات وجرب مرة ثانية.`; }
  making = null; stayAwake(false); button.textContent = "حمّل ملف المذاكرة PDF";
}

// ---- beginning ------------------------------------------------------------------------

async function sample() {
  const { example } = await import("./example.js"), deck = { id: "example", name: `${example.name}.pptx`, size: 41000, pdf: false, doc: example.doc }; demo = true;
  Object.assign(course, blank(), { name: example.name, decks: [deck], papers: example.papers.map(([name, text], k) => ({ id: `example${k}`, name, text, questions: questionsOf(text) })) });
  $("course").value = course.name; drawFiles(); await refresh(); $("step-result").scrollIntoView({ block: "start" });
}
async function begin() {
  const want = location.hash.slice(1); shelf = (await recall("courses")) || [];
  if (want === "example") return sample();
  const which = want !== "new" && (shelf.find((c) => c.id === want) || shelf[0]), old = which && (await recall(`course-${which.id}`));
  if (old && !course.decks.length && !course.papers.length) { // (unless the reader was faster)
    Object.assign(course, old); $("course").value = course.name || "";
    for (const p of course.papers) p.questions = questionsOf(p.text);
    drawFiles();
    for (const d of course.decks) { const kept = !d.secret && (await recall(`file-${d.id}`)); d.file = kept && (await (await files()).alive(kept)) ? kept : null; }
    refresh();
  }
  drawFiles();
}

for (const [input, kind] of [["slides", "deck"], ["papers", "paper"]]) {
  $(input).onchange = (e) => { const list = [...e.target.files]; e.target.value = ""; add(kind, list); };
  const zone = document.querySelector(`[data-for=${input}]`);
  zone.ondragover = (e) => { e.preventDefault(); zone.classList.add("over"); }; zone.ondragleave = () => zone.classList.remove("over");
  zone.ondrop = (e) => { e.preventDefault(); zone.classList.remove("over"); add(kind, e.dataTransfer.files); };
}
addEventListener("dragover", (e) => e.preventDefault()); addEventListener("drop", (e) => e.preventDefault());
$("paste").onclick = () => { own(); const paper = { id: id(), name: `نموذج ${course.papers.length + 1}`, text: "", questions: [], open: true }; course.papers.push(paper); drawFiles("paper"); $(`text-${paper.id}`).focus(); };
$("copy-ask").onclick = () => copy(PROMPT);
$("course").oninput = (e) => { course.name = e.target.value.trim(); save(); };
$("budget").oninput = (e) => { course.budget = +e.target.value; save(); budget(false); };
$("hide").onchange = (e) => { $("step-result").classList.toggle("hide", e.target.checked); for (const q of document.querySelectorAll(".q.seen")) { q.classList.remove("seen"); q.querySelector(".wrong")?.classList.remove("wrong"); } };
$("save").onclick = download; $("example").onclick = () => go("example");
$("wipe").onclick = async () => {
  for (const i of [...course.decks, ...course.papers]) i.stop?.abort(); clearTimeout(saver);
  shelf = shelf.filter((c) => c.id !== course.id); await keep("courses", shelf); await drop(`course-${course.id}`, ...course.decks.map((d) => `file-${d.id}`)); demo = true; // nothing more to save
  location.hash = ""; location.reload();
};
addEventListener("hashchange", () => location.reload());
drawFiles(); begin();
(window.requestIdleCallback || setTimeout)(() => files().then((f) => f.warm()).catch(() => {}));
