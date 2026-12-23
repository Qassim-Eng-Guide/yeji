// The tool, one step at a time: slides, past exams, and what came of them.

import { $, el, aria, count, size, unsure } from "./words.js";
import { state, news, begin, go, leave, forget, save, store, keepHere, shelf, installed, add, paste, remove, unlock, rewrite, waiting, top, next, cardsOf, tested, units, marks, pick, picture, keyOf, nameOf, unitOf, headOf, stayAwake, warm } from "./course.js";
import { bubble, slideView, questionView, answerOf, fromOf, toast, thanks } from "./show.js";
import { quizStart, quizEnd, playing, alone } from "./quiz.js";
import { Sheet } from "./bubbles.js";
import { support } from "./support.js";
import { install } from "./install.js";

const { course } = state, VIEWS = ["slides", "papers", "result"]; let view = "", stale = true, unit = "";
const put = (box, ...kids) => box.replaceChildren(...kids.flat().filter(Boolean)), fill = (id, ...kids) => put($(id), ...kids), say = (id, text) => { $(id).textContent = text; $(id).hidden = !text; };

// ---- from step to step ----------------------------------------------------------------

function open(name, how) {
  if (name === "result" && !(course.decks.length && course.papers.length)) name = course.decks.length ? "papers" : "slides";
  if (how === "replace" || (how && name !== view)) history[`${how}State`]({ ...(how === "replace" && history.state), view: name, id: course.id }, ""); view = name; for (const v of VIEWS) $(`view-${v}`).hidden = v !== name;
  drawSteps(); if (name === "result") drawResult(); alone(name === "result" && tab() === "quiz" && playing()); if (how === "push") { scrollTo(0, 0); $(`view-${name}`).querySelector("h1").focus({ preventScroll: true }); }
}
function drawSteps() {
  const done = { slides: course.decks.some((d) => d.doc), papers: course.papers.some((p) => p.questions.length), result: !!state.result };
  for (const b of $("steps").querySelectorAll("button")) { const v = b.dataset.view; b.classList.toggle("on", done[v]); aria(b, "current", v === view ? "step" : null); b.disabled = (v === "result" && !(course.decks.length && course.papers.length)) || (v === "papers" && !course.decks.length && !course.papers.length); }
}
for (const [k, b] of [...$("steps").querySelectorAll("button")].entries()) { b.querySelector(".bubble").replaceWith(bubble(k + 1)); b.onclick = () => open(b.dataset.view, "push"); }
$("to-papers").onclick = () => open("papers", "push"); $("to-result").onclick = () => open("result", "push"); $("back-papers").onclick = () => open("papers", "push");
const same = () => history.state?.id === course.id;
addEventListener("popstate", () => { if (same() && history.state.view) open(history.state.view); });
addEventListener("hashchange", () => { // another course is another page; an earlier step of this one, from before it had its own address, is not
  if (location.hash.slice(1) === course.id) return; if (!same()) leave(); else if (state.named) history.replaceState(history.state, "", `#${course.id}`);
});

// ---- files ----------------------------------------------------------------------------

/** What the line under a file says, and whether something is wrong. */
function sayOf(item, kind) {
  if (item.error) return [item.error, "bad"]; if (item.reading) return [item.reading, ""];
  if (kind === "deck") return [[count(item.doc.pages.length, "slide"), size(item.size), item.pdf && !item.file ? "اختره مرة ثانية عشان تظهر صوره" : ""].filter(Boolean).join("، "), ""];
  const all = item.questions.length, known = item.questions.filter((q) => q.answer).length; if (!all) return [item.text.trim() ? "ما لقيت أسئلة في هذا النص" : "ما فيه أسئلة للحين", item.text.trim() ? "bad" : ""];
  return [`${count(all, "question")}${known === all ? " بأجوبتها" : known ? `، ${known} منها بأجوبتها` : " بدون أجوبة"}${item.old ? ". إذا هو ملف أو صور، حطه مرة ثانية عشان تطلع أسئلته مقصوصة من ورقته" : ""}`, ""];
}
function row(item, kind, acts = true) {
  const [text, look] = sayOf(item, kind), line = el("p", { className: look }, text), li = el("li", {}, el("b", { dir: "auto" }, item.name), line);
  if (acts) li.append(el("div", { className: "side" }, kind === "paper" && !item.reading && !item.error && el("button", { className: "link", onclick: () => showPaper(item) }, "شف الأسئلة"), el("button", { className: "link", ariaLabel: `${item.reading ? "أوقف" : "شيل"} ${item.name}`, onclick: () => remove(item, kind) }, item.reading ? "أوقف" : "شيله")));
  if (item.reading) { const bar = el("progress", { max: item.of || 1, value: item.at || 0, ariaLabel: item.name, hidden: !item.of }); li.append(bar); Object.assign(li, { item, tick() { line.textContent = item.reading; bar.hidden = !item.of; if (item.of) { bar.max = item.of; bar.value = item.at; } } }); }
  if (item.offline && acts) li.append(el("div", { className: "row" }, el("button", { className: "alt", onclick: async () => { if (navigator.onLine === false) toast("ما فيه اتصال بالإنترنت للحين"); else { await store(); leave(); } } }, "حدّث الصفحة")));
  if (item.locked && acts) { const input = el("input", { type: "password", className: "field", placeholder: "كلمة مرور الملف", ariaLabel: "كلمة مرور الملف", autocomplete: "off" }), send = () => input.value && unlock(item, kind, input.value); input.onkeydown = (e) => { if (e.key === "Enter") send(); }; li.append(el("div", { className: "row" }, input, el("button", { className: "alt", onclick: send }, "افتحه"))); }
  return li;
}
function drawFiles() {
  const { decks, papers } = course, usable = (list) => list.some((f) => f.reading || f.doc || f.questions?.length), typing = document.activeElement?.type === "password" && document.activeElement.value;
  if (!typing) { fill("deck-list", decks.map((d) => row(d, "deck"))); fill("paper-list", papers.map((p) => row(p, "paper"))); } // (nobody loses a password half written)
  for (const [id, list, first, more] of [["slides", decks, "اختر السلايدات", "أضف ملف ثاني"], ["papers", papers, "اختر الاختبارات", "أضف اختبار ثاني"]]) { const label = $(`${id}-label`); label.textContent = list.length ? more : first; label.className = usable(list) ? "alt" : "go"; label.parentElement.classList.toggle("small", list.length > 0); }
  $("to-papers").hidden = !usable(decks); $("to-result").hidden = !usable(papers) || !usable(decks); $("before").hidden = !state.before; $("first-time").hidden = decks.length + papers.length > 0 || !!state.before; $("demo").hidden = !state.demo; drawShelf(); drawSteps(); if (view === "result") drawResult();
}
for (const [id, kind] of [["slides", "deck"], ["papers", "paper"]]) {
  $(id).onchange = (e) => { const list = [...e.target.files]; e.target.value = ""; add(kind, list); };
  const zone = document.querySelector(`[data-for=${id}]`); zone.ondragover = (e) => { e.preventDefault(); zone.classList.add("over"); }; zone.ondragleave = () => zone.classList.remove("over"); zone.ondrop = (e) => { e.preventDefault(); zone.classList.remove("over"); add(kind, e.dataTransfer.files); };
}
addEventListener("dragover", (e) => e.preventDefault()); addEventListener("drop", (e) => e.preventDefault());
$("paste").onclick = () => showPaper(paste()); $("example").onclick = () => go("example"); $("leave-demo").onclick = () => go("new"); $("before").querySelector("button").onclick = () => go(state.before);

/** The questions of one paper as they were cut out of it, or its text, for whoever wants to correct it. */
function showPaper(paper, writing = !paper.questions.length) {
  const box = $("asked"), name = el("input", { className: "name", value: paper.name, maxLength: 60, ariaLabel: "اسم الاختبار", autocomplete: "off", oninput: () => { paper.name = name.value.trim() || "اختبار"; stale = true; save(); } });
  const area = writing && el("textarea", { value: paper.text, dir: "auto", spellcheck: false, ariaLabel: "الأسئلة", placeholder: "1- نص السؤال\nأ) خيار\n✓ ب) الخيار الصحيح\nج) خيار\nد) خيار\n\n2- السؤال الثاني" });
  const done = () => { if (area && area.value !== paper.text) rewrite(paper, area.value); if (!paper.text.trim() && !paper.questions.length) remove(paper, "paper"); box.close(); drawFiles(); };
  put(box, el("h2", { id: "asked-head", className: "unseen" }, "أسئلة الاختبار"), name,
    el("p", { className: "quiet" }, writing ? "كل سؤال برقمه، وكل خيار في سطر، وعلامة ✓ قبل الجواب الصحيح." : paper.questions.some((q) => q.cut !== undefined) ? "مقصوصة من الورقة نفسها." : "بنفس نص الملف."),
    writing ? area : el("ol", { className: "pile" }, paper.questions.map((q) => { const one = { ...q, cut: q.cut === undefined ? null : paper.cuts[q.cut] }, words = answerOf(one); return el("li", {}, questionView(one), words && el("p", { className: "from" }, `الجواب: ${words}`)); })),
    el("div", { className: "stack" }, el("button", { className: "go", onclick: done }, writing ? "احفظ الأسئلة" : "تم"), !writing && el("button", { className: "link", onclick: () => showPaper(paper, true) }, "عدّل النص")));
  box.oncancel = (e) => { e.preventDefault(); done(); }; if (!box.open) box.showModal(); box.scrollTop = 0; if (area) area.focus();
}

// ---- the result -----------------------------------------------------------------------

let sheet = null, seen = false; // `seen`: the result was shown once; until then it waits for all the files
function drawResult() {
  if (view !== "result") return; const { trouble, working } = state, busy = waiting(), result = (busy.length || working) && !seen ? null : state.result;
  $("wait").hidden = !!result || (!!trouble && !busy.length && !working) || !(busy.length || working); $("trouble").hidden = !!result || !trouble || busy.length > 0 || working; $("outcome").hidden = !result; $("trouble-say").textContent = trouble; $("peek").hidden = !busy.length || !state.result;
  $("wait-say").textContent = busy.length ? "خل الصفحة مفتوحة لين تخلص." : state.say; say("more-say", result && busy.length ? "أقرأ ملف جديد، والنتيجة تتحدث لحالها." : "");
  if (!result) { stale = true; fill("wait-list", busy.map((f) => row(f, "", false))); if (!busy.length && !working && !trouble) { const empty = course.papers.length > 0; $("trouble").hidden = false; $("trouble-say").textContent = empty ? "ما فيه أسئلة مقروءة للحين. تأكد من ملفات الاختبارات." : ""; } return; }
  seen = true; fill("wait-list"); $("refile").hidden = !course.decks.some((d) => d.doc && d.pdf && !d.file && !d.reading); if (!stale) return; stale = false;
  const { asks, lost, asked, papers } = result, y = scrollY, all = asks.length, total = state.base.slides.length;
  $("course").value = course.name; drawKept(); $("result-say").textContent = `${count(all - lost, "question")} من ${count(papers.length, "exam")}، ${all - lost === 1 ? "جا" : "كلها جت"} من ${count(asked, "slide")}${asked <= total / 2 ? " بس" : ""}. المادة كلها ${count(total, "slide")}.`;
  const open = asks.filter((a) => a.slide >= 0 && !a.sure && !a.pick), rows = units().filter((u) => u.questions); if (!rows.some((u) => `${u.id}` === unit)) unit = "";
  fill("unsure", open.length > 0 && el("span", {}, `${count(open.length, "question")} ${open.length === 1 ? "يبي" : "تبي"} تأكيدك: ${open.length === 1 ? "هل هذا سلايده" : "هل هذي سلايداتها"}؟ `), open.length > 0 && el("button", { className: "link", onclick: () => choose(open[0], open) }, open.length === 1 ? "راجعه" : "راجعها")); $("unsure").hidden = !open.length;
  fill("unit", el("option", { value: "" }, "كل المحاضرات"), rows.map((u) => el("option", { value: u.id, selected: `${u.id}` === unit }, `${u.name} (${u.questions})`))); $("unit").hidden = rows.length < 2;
  drawStudy(); drawAlike(); drawFacts(); showTab(tab()); if (y) requestAnimationFrame(() => requestAnimationFrame(() => scrollTo(0, y)));
}
function drawStudy() {
  const list = top().filter(({ slide }) => !unit || slide.unit === +unit), lost = unit ? [] : state.result.asks.filter((a) => a.slide < 0);
  fill("study-list", list.map(({ slide, times }) => {
    const key = keyOf(slide), tick = el("button", { className: "tick", ariaPressed: !!course.done[key], onclick: () => { if (course.done[key]) delete course.done[key]; else course.done[key] = 1; aria(tick, "pressed", !!course.done[key]); li.classList.toggle("done", !!course.done[key]); save(); progress(); } }, bubble(""), "ذاكرته");
    const li = el("li", { id: `slide-${slide.id}`, className: course.done[key] ? "done" : "" }, el("header", {}, el("h2", {}, nameOf(slide)), el("p", {}, unitOf(slide)), times > 1 && el("em", {}, `جا ${count(times, "time")}`)), slideView(slide), cardsOf(slide.id).map(pasted), tick); return li;
  }), lost.length > 0 && el("li", { className: "strays" }, el("header", {}, el("h2", {}, `${count(lost.length, "question")} ما لقيت ${lost.length === 1 ? "له" : "لها"} سلايد`), el("button", { className: "link", onclick: () => choose(lost[0], lost) }, lost.length === 1 ? "اختر سلايده" : "اختر سلايداتها")), lost.map(pasted)));
  progress();
}
/** A question under its slide; pressing it shows it as it stood on its paper, and lets it be moved. */
function pasted(q) { const words = answerOf(q); return el("article", { className: "pasted" }, questionView(q), el("p", { className: "from" }, el("span", {}, words && el("b", {}, `الجواب: ${words}`), fromOf(q), unsure(q) && el("em", {}, "سلايده غير مؤكد")), el("button", { className: "dots", ariaLabel: "أصل السؤال، وتغيير سلايده", onclick: () => look(q) }))); }
const progress = () => { const list = top(), n = list.filter(({ slide }) => course.done[keyOf(slide)]).length; say("done-say", n ? (n === list.length ? "ذاكرتها كلها. جرب «اختبر نفسك»." : `ذاكرت ${n} من ${list.length}`) : ""); };
function drawAlike() { const { slides } = next(); $("alike").hidden = !slides.length; $("alike-say").textContent = `${count(slides.length, "slide")} تشبهها`; if ($("alike").open) fill("alike-list", slides.map((s) => el("li", {}, slideView(s, { caption: true })))); else fill("alike-list"); }
function drawFacts() {
  const rows = units(), most = Math.max(1, ...rows.map((r) => r.questions)), { n } = next(); $("test-say").textContent = tested(n);
  fill("units", rows.length > 1 && el("table", {}, el("thead", {}, el("tr", {}, ["المحاضرة", "سلايداتها", "جا منها", "الأسئلة"].map((h) => el("th", { scope: "col" }, h)))), el("tbody", {}, rows.map((r) => el("tr", {}, el("th", { scope: "row", dir: "auto" }, r.name, el("i", { style: `width:${(100 * r.questions) / most}%` })), el("td", {}, r.slides), el("td", {}, r.asked), el("td", {}, r.questions))))));
  sheet ??= new Sheet($("sheet"), (k) => { const s = state.base.slides[k], hits = state.result.asks.filter((a) => a.slide === k).length; return `${nameOf(s)}: ${headOf(s)}${hits ? ` (جا ${count(hits, "time")})` : ""}`; }, $("sheet-note"), (k) => document.getElementById(`slide-${k}`)?.scrollIntoView({ block: "start" }));
  aria($("sheet"), "label", `سلايدات المادة. المظلل منها جت منه أسئلة: ${top().map(({ slide }) => slide.page).join("، ")}`); sheet.set(state.base.slides.length, marks());
}
$("refile").querySelector("button").onclick = () => $("slides").click(); $("peek").onclick = () => { seen = true; drawResult(); }; $("alike").ontoggle = drawAlike; $("unit").onchange = (e) => { unit = e.target.value; drawStudy(); }; $("course").oninput = (e) => { course.name = e.target.value.trim(); save(); };
/** Nothing stays on the device unless the reader says so. */
function drawKept() { $("keep").hidden = course.kept || state.demo; $("keep-say").hidden = state.demo; $("keep-say").textContent = course.kept ? "محفوظة في هذا الجهاز، وتلقاها في «موادي»." : "ما تنحفظ هنا إلا إذا ضغطت «احفظها في موادي»."; }
$("keep").onclick = async () => { $("keep").disabled = true; await keepHere(); $("keep").disabled = false; };

const TABS = ["study", "quiz"], tab = () => history.state?.tab || "study";
function showTab(name) {
  for (const t of TABS) { const b = $(`tab-${t}`); aria(b, "selected", t === name); b.tabIndex = t === name ? 0 : -1; $(t).hidden = t !== name; }
  if (name === "quiz" && state.result && !playing()) quizStart($("quiz")); alone(name === "quiz" && playing());
}
for (const t of TABS) { $(`tab-${t}`).onclick = () => { history.replaceState({ ...history.state, tab: t }, ""); showTab(t); }; $(`tab-${t}`).onkeydown = (e) => { if (/^Arrow(?:Left|Right)$/.test(e.key)) { const other = $(`tab-${TABS.find((x) => x !== t)}`); other.click(); other.focus(); } }; }

// ---- one question ---------------------------------------------------------------------

/** The question on its own piece of paper, uncut by the narrow screen. */
function look(q) {
  const box = $("viewer"), { cut } = q, url = cut && URL.createObjectURL(new Blob([cut.jpeg], { type: "image/jpeg" })), least = cut && Math.round((cut.w * 13) / cut.high), number = [].concat(q.all || q).map((a) => `${a.paper.name}، سؤال ${a.no ?? a.n}`);
  put(box, el("h2", {}, cut ? "من الورقة نفسها" : "السؤال"), cut ? el("div", { className: "strip", dir: cut.rtl ? "rtl" : "ltr", tabIndex: 0 }, el("img", { src: url, alt: q.text, style: `min-width:${least}px` })) : questionView(q), el("p", { className: "from" }, [...new Set(number)].map((n) => el("span", {}, n))),
    el("div", { className: "stack" }, el("button", { className: "go", onclick: () => box.close() }, "تم"), el("button", { className: "link", onclick: () => { box.close(); choose(q); } }, q.slide < 0 ? "اختر سلايده" : "مو من هذا السلايد؟ غيّره")));
  box.onclose = () => url && URL.revokeObjectURL(url); box.showModal();
}
/** Which slide does it belong to? One question, or all the doubtful ones in turn. */
function choose(q, list = null) {
  if (!state.base) return; const box = $("chooser"), { slides, decks } = state.base, at = list ? list.indexOf(q) : 0, slide = slides[q.slide];
  const turn = () => { const more = list?.slice(at + 1).find((a) => !course.picks[a.name]); if (more) choose(more, list); else { box.close(); if (list) toast("راجعتها كلها"); } };
  const done = (value) => { for (const a of q.all || [q]) pick(a, value); turn(); };
  const file = decks.length > 1 && el("select", { className: "field", ariaLabel: "الملف" }, decks.map((d, k) => el("option", { value: k }, d.name))), number = el("input", { type: "number", min: 1, inputMode: "numeric", className: "field", placeholder: "رقم السلايد", ariaLabel: "رقم السلايد" });
  const send = () => { const s = slides.find((x) => x.file === +(file?.value || 0) && x.page === +number.value); if (s) done(keyOf(s)); else toast("ما فيه سلايد بهذا الرقم"); }; number.onkeydown = (e) => { if (e.key === "Enter") send(); };
  const others = q.list.filter((l) => l.id !== q.slide).slice(0, 6).map((l) => el("li", {}, slideView(slides[l.id], { caption: true, onclick: () => done(keyOf(slides[l.id])) })));
  put(box, el("h2", { id: "chooser-head" }, `${list && slide ? "هذا سلايده؟" : "من أي سلايد؟"}${list?.length > 1 ? ` (${at + 1} من ${list.length})` : ""}`), questionView(q), slide && list && slideView(slide, { caption: true }), el("div", { className: "stack" }, slide && list && el("button", { className: "go", onclick: () => done(keyOf(slide)) }, "إيه، هذا هو")),
    others.length > 0 && el("p", {}, list && slide ? "إذا لا، اضغط على سلايده:" : "اضغط على سلايده:"), el("ul", { className: "grid" }, others), el("p", {}, "أو اكتب رقمه:"), el("div", { className: "row" }, file, number, el("button", { className: "alt", onclick: send }, "اختره")),
    el("div", { className: "stack" }, el("button", { className: "link", onclick: () => done("none") }, "ما هو في السلايدات"), el("button", { className: "link", onclick: () => box.close() }, "رجوع")));
  if (!box.open) box.showModal(); box.scrollTop = 0;
}

// ---- the study file -------------------------------------------------------------------

let making = null;
const TOUCH = navigator.maxTouchPoints > 0, IPHONE = TOUCH && /apple/i.test(navigator.vendor || "");
function pdfChoices() {
  const { asked, asks } = state.result, { n } = next(), choice = (name, text, all) => el("button", { className: "pick", onclick: () => makePdf(all) }, el("b", {}, name), el("span", {}, text));
  $("pdf-say").textContent = "ملف تذاكر منه أو تطبعه: كل سلايد وتحته أسئلته."; $("pdf-close").textContent = "رجوع"; fill("pdf-choices", choice("السلايدات اللي جا منها", `${count(asked, "slide")} و${count(asks.length, "question")}`, false), n > asked && choice("ومعها اللي تشبهها", count(n, "slide"), true));
}
async function makePdf(all) {
  making = new AbortController(); const { signal } = making, bar = el("progress", { ariaLabel: "تجهيز الملف" }); $("pdf-say").textContent = "أجهّز الملف"; $("pdf-close").textContent = "أوقف"; fill("pdf-choices", bar); stayAwake(true);
  try {
    const { studyPdf } = await import("./study.js"), { slides } = all ? next() : { slides: [] }, n = all ? next().n : state.result.asked, blob = await studyPdf({ name: course.name, slides: state.base.slides, marks: marks(all), rows: units().filter((r) => r.questions || state.base.units.length > 1), papers: state.result.papers.map((p) => p.name), tested: state.result.test ? tested(n) : "", asked: top().map(({ slide, times }) => ({ slide, times, cards: cardsOf(slide.id) })), lost: state.result.asks.filter((a) => a.slide < 0), next: slides }, (slide) => picture(slide, 1360), { signal, label: (s) => ({ number: nameOf(s), unit: unitOf(s) }), onStep: (k, of) => { bar.max = of; bar.value = k; $("pdf-say").textContent = `رسمت ${k} من ${of}`; } });
    handOver(blob);
  } catch (error) { if (error.name !== "AbortError") { pdfChoices(); $("pdf-say").textContent = `ما اكتمل الملف (${String(error.message || error).slice(0, 80)}). جرب مرة ثانية.`; } }
  making = null; stayAwake(false); $("pdf-close").textContent = "رجوع";
}
/** The finished file: a phone can also send it, print it, or put it where its files are; the share sheet needs a press of its own. */
function handOver(blob) {
  const file = new File([blob], `${(course.name || "ملف المذاكرة").replace(/[\\/:*?"<>|]+/g, " ").trim()} - يجي.pdf`, { type: "application/pdf" }), link = el("a", { href: URL.createObjectURL(blob), download: file.name, className: "go" }, `نزّله (${size(blob.size)})`);
  const send = TOUCH && navigator.canShare?.({ files: [file] }) && el("button", { className: "alt", onclick: () => navigator.share({ files: [file] }).catch((error) => { if (error.name !== "AbortError") link.click(); }) }, IPHONE ? "احفظه أو أرسله" : "أرسله أو اطبعه");
  if (send && IPHONE) { link.className = "alt"; send.className = "go"; }
  $("pdf-say").textContent = send && IPHONE ? "الملف جاهز. احفظه في «الملفات»، أو أرسله واتساب، أو اطبعه." : "الملف جاهز."; fill("pdf-choices", IPHONE ? [send, link] : [link, send]); $("pdf-choices").append(thanks()); if (!(send && IPHONE)) link.click();
}
$("save").onclick = () => { if (!making) pdfChoices(); $("pdf").showModal(); }; $("pdf").onclose = () => making?.abort();

// ---- saved courses, and the rest ------------------------------------------------------

const APPLE = /apple/i.test(navigator.vendor || "") && !installed(); // Safari forgets what was not opened for a week, except for what is on the home screen
function drawShelf() {
  const list = state.shelf; $("open-shelf").hidden = !list.length; drawKept(); if (!list.length && $("shelf").open) $("shelf").close();
  $("shelf-say").textContent = `محفوظة في هذا الجهاز بس، وتبقى لين تحذفها.${APPLE ? " وسفاري يمسح المواقع اللي ما انفتحت أسبوع، فاحفظها PDF أو أضف الأداة إلى الشاشة الرئيسية." : ""}`;
  fill("shelf-list", list.map((c) => { const name = c.name || "بدون اسم", here = c.id === course.id && !state.demo, off = el("button", { className: "link", ariaLabel: `احذف ${name}`, onclick: () => { if (off.sure) forget(c.id); else { off.sure = true; off.textContent = "متأكد؟"; off.classList.add("bad"); } } }, "احذفها"); return el("li", {}, el("button", { className: "pick", ariaCurrent: here ? "true" : null, onclick: () => (here ? $("shelf").close() : go(c.id)) }, el("b", { dir: "auto" }, name), el("span", {}, [here && "المفتوحة الحين", c.size > 0 && size(c.size)].filter(Boolean).join("، "))), off); }));
}
$("open-shelf").onclick = async () => { await shelf(); if (!state.shelf.length) return; drawShelf(); $("shelf").showModal(); }; $("open-help").onclick = () => $("help").showModal(); $("new-course").onclick = () => go("new");
install(); support($("support")); document.addEventListener("click", (e) => { if (!e.target.closest?.("[data-support]")) return; for (const box of document.querySelectorAll("dialog[open]")) box.close(); $("support").showModal(); });
for (const b of document.querySelectorAll("dialog [data-close]")) b.onclick = () => b.closest("dialog").close();
for (const box of document.querySelectorAll("dialog")) box.addEventListener("click", (e) => { if (e.target === box && box.id !== "asked") box.close(); });

news.addEventListener("files", drawFiles); news.addEventListener("shelf", drawShelf); news.addEventListener("toast", (e) => toast(e.detail));
news.addEventListener("tick", (e) => { for (const li of document.querySelectorAll(".files li")) if (li.item === e.detail) li.tick(); });
news.addEventListener("say", () => { if (!state.result) drawResult(); }); news.addEventListener("result", () => { stale = true; if (!state.result) quizEnd(); drawSteps(); drawResult(); });
drawFiles(); if (!/^#(?:\w{8,16}|example)$/.test(location.hash)) open("slides", "replace"); // (a course that is being fetched shows itself when it is here)
const show = () => state.chosen && view ? null : open(history.state?.view && (history.state.view !== "slides" || !course.decks.length) ? history.state.view : course.decks.length && course.papers.length ? "result" : course.decks.length ? "papers" : "slides", "replace");
begin().then(show, show);
(window.requestIdleCallback || setTimeout)(() => warm());
