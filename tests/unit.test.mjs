// node --test: how questions are read, linked to slides and ranked, on a made-up course.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { questionsOf, questionsText } from "../js/questions.js";
import { slidesOf, prepare, link, merge } from "../js/match.js";
import { order, families, selfTest } from "../js/rank.js";
import { count } from "../js/words.js";
import { PdfOut } from "../js/pdf-out.js";
import { example } from "../js/example.js";
import { questionsIn } from "../js/photo.js";
import { mender } from "../js/mend.js";
import { gridOf, ownerOf } from "../engine/src/layout/columns.js";
import { layoutPage } from "../engine/src/layout/page.js";

const files = [{ name: "قهوة.pptx", doc: example.doc }], { slides, units } = slidesOf(files), ready = prepare(files, slides), papers = example.papers.map(([, text]) => questionsOf(text));
const short = (q) => [q.text, q.options.length, q.answer];

test("numbered questions with options and a tick", () => {
  const list = questionsOf("1- عاصمة السعودية:\nأ) جدة\n✓ ب) الرياض\nج) أبها\n\n٢) الجمع بين الأختين\nأ- جائز ب- محرم ✓\nج- مكروه د- مباح");
  assert.deepEqual(list.map(short), [["عاصمة السعودية:", 3, "الرياض"], ["الجمع بين الأختين", 4, "محرم"]]);
});
test("answers on a line of their own, by letter or by words", () => {
  assert.deepEqual(questionsOf("1. Heat needs no medium in:\nA) conduction\nB) radiation\nAnswer: B\n2. Work is measured in:\nA) joule\nB) kelvin\nAnswer: joule").map((q) => q.answer), ["radiation", "joule"]);
});
test("true or false", () => {
  assert.deepEqual(questionsOf("1- القهوة أصلها من اليابان ( خطأ )\n2- البن الخولاني من جازان ( صح )").map((q) => q.answer), ["خطأ", "صح"]);
});
test("questions without numbers", () => {
  assert.equal(questionsOf("ما أول ميناء صدّر القهوة؟\nالإجابة: المخا\n\nما اسم إناء القهوة السعودية؟\nالإجابة: الدلة\n\nما ضغط الإسبريسو؟\nالإجابة: 9 بار").length, 3);
});
test("the text people correct reads back to the same questions", () => {
  for (const list of papers) assert.deepEqual(questionsOf(questionsText(list)), list);
});
test("an answer key at the end, in every shape", () => {
  const paper = "1. وحدة الضغط هي:\nأ) الجول\nب) الباسكال\n2. وحدة القوة هي:\nأ) نيوتن\nب) واط\n3. وحدة القدرة هي:\nأ) جول\nب) واط\n4. القهوة أصلها من اليابان\n", want = ["الباسكال", "نيوتن", "واط", "خطأ"];
  for (const key of ["مفتاح الإجابة\n1. ب) الباسكال\n2. أ) نيوتن\n3. ب\n4. خطأ", "الإجابات:\n1- ب 2- أ 3- ب 4- خطأ", "# نموذج الإجابة\n|1|ب|\n|2|أ|\n|3|ب|\n|4|خطأ|", "الحل\n١- ب\n٢- أ\n٣- ب\n٤- خطأ"]) assert.deepEqual(questionsOf(`${paper}\n${key}`).map((q) => q.answer), want, key);
  assert.deepEqual(questionsOf(`${paper}\nمفتاح الإجابات\n|1|2|3|\n|-|-|-|\n|ب|أ|ب|\n\nنموذج ثانٍ\n1. كثافة الماء هي:\nأ) 10\nب) 1000\n2. وحدة الطاقة هي:\nأ) جول\nب) واط\nالإجابات\n1- ب 2- أ`).map((q) => q.answer), ["الباسكال", "نيوتن", "واط", "", "1000", "جول"]);
});
test("no text can freeze the page", () => {
  const n = 600_000, began = performance.now();
  for (const piece of [" ", "\t", "\n", "-", "|", ".", "✓ ", "أ) \n", "أ) ب) ", "1- 2- ", "\n- ", "-.", "( صح "]) for (const lead of ["", "1- سؤال", "1- سؤال\nأ) ب\n"]) questionsOf(lead + piece.repeat(n / piece.length) + "x");
  assert.ok(performance.now() - began < 60_000, `${Math.round(performance.now() - began)} ms`);
});
test("a paper that is not a paper", () => {
  assert.deepEqual(questionsOf(""), []);
  assert.deepEqual(questionsOf("\n\n  \n"), []);
});

test("lectures and slides that hold no lesson", () => {
  assert.equal(slides.length, 28);
  assert.deepEqual(units.map((u) => u.name), ["حبة القهوة: من أين جاءت؟", "التحميص", "الطحن والتحضير", "القهوة السعودية"]);
  assert.deepEqual(slides.filter((s) => s.kind === "side").map((s) => s.page), [1, 2, 9, 11, 16, 17, 24, 28]); // titles, aims, an exercise, a summary, a glossary
});
test("every question of the sample goes to its slide", () => {
  const want = [[4, 6, 12, 19, 21, 27, 18], [15, 5, 22, 25, 19, 13, 21]];
  papers.forEach((list, p) => assert.deepEqual(list.map((q) => link(ready, q).list[0].id + 1), want[p]));
});
test("a question from another course is not linked", () => {
  for (const q of questionsOf("1. The law of Fourier describes:\n✓ A) conduction\nB) work\n2- من أول من طاف بالبيت؟\nالإجابة: إبراهيم عليه السلام")) assert.equal(link(ready, q).found, false);
});
test("the same question in two papers is shown once, a different one is not swallowed", () => {
  const ask = (text, answer, from) => ({ text, options: [], right: -1, answer, from });
  const list = merge([ask("حرارة الماء المناسبة للتحضير", "90 إلى 96", "أ"), ask("حرارة الماء المناسبة للتحضير هي", "90 إلى 96", "ب"), ask("كوب طعمه حامض السبب غالبًا", "نقص الاستخلاص", "أ"), ask("كوب طعمه مر السبب غالبًا", "زيادة الاستخلاص", "ب")]);
  assert.deepEqual(list.map((q) => q.from), [["أ", "ب"], ["أ"], ["ب"]]);
});

test("asked slides come first, and all others follow", () => {
  const hits = papers.flat().map((q) => link(ready, q).list[0].id), list = order(slides, hits), asked = new Set(hits);
  assert.ok(list.slice(0, asked.size).every((r) => asked.has(r.id)));
  assert.ok(list.slice(asked.size).every((r) => !r.asked));
  assert.equal(new Set(list.map((r) => r.id)).size, list.length);
});
test("the self-test hides a paper and never counts a paper against its own copy", () => {
  const lists = papers.map((list) => list.map((q) => link(ready, q).list[0].id)), test = selfTest(slides, lists);
  assert.equal(test.total, 14);
  assert.ok(test.curve.every((n, i) => !i || n >= test.curve[i - 1]));
  assert.equal(selfTest(slides, [lists[0]]), null);
  assert.equal(selfTest(slides, [lists[0], [...lists[0]]]), null);
  assert.deepEqual(families([[1, 2, 3], [7, 8], [1, 2, 3, 9]]), [0, 1, 0]);
});

test("Arabic plurals", () => {
  assert.deepEqual([1, 2, 5, 10, 11, 103, 427].map((n) => count(n, "slide")), ["سلايد واحد", "سلايدين", "5 سلايدات", "10 سلايدات", "11 سلايد", "103 سلايدات", "427 سلايد"]);
});
test("the study file is a sound PDF", async () => {
  const out = new PdfOut("ملف المذاكرة 🙂", "@x"), picture = out.picture(new Blob([new Uint8Array([255, 216, 255, 217])]), 10, 20);
  out.page(595, 842, [{ id: picture, x: 10, y: 10, w: 100, h: 200 }]); out.page(595, 842, [{ id: picture, x: 0, y: 0, w: 5, h: 5 }]);
  const text = Buffer.from(await out.finish().arrayBuffer()).toString("latin1"), start = +/startxref\n(\d+)/.exec(text)[1], rows = text.slice(start).split("\n").slice(3);
  assert.ok(text.startsWith("%PDF-1.7") && text.slice(start).startsWith("xref"));
  for (let id = 1; id < out.next; id++) assert.ok(text.slice(+rows[id - 1].slice(0, 10)).startsWith(`${id} 0 obj`), `object ${id}`);
  assert.match(text, /\/Count 2/); assert.match(text, /\/Title <FEFF0645/);
});
test("where every question and option stands in the text", () => {
  const where = new Map(), list = questionsOf("عنوان الاختبار\n\n1- عاصمة السعودية:\nأ) جدة\n✓ ب) الرياض\n\n2- البن الخولاني من جازان ( صح )\n3- ما أول ميناء صدّر القهوة؟\nالإجابة: المخا", where), at = list.map((q) => where.get(q));
  assert.deepEqual(at.map((w) => [w.from, w.to]), [[2, 5], [6, 6], [7, 8]]); assert.deepEqual(at[0].options, [[3, 3], [4, 4]]); assert.deepEqual(at[2].answers, [8]);
  assert.deepEqual(at.map((w) => w.shown), [true, true, false]); // the paper gives the answer away by a tick, or by a word between brackets
});
test("options set in two columns are read in the order of their letters", () => {
  assert.deepEqual(questionsOf("1- سؤال أول هنا:\nأ- واحد ج- ثلاثة\nب- اثنان د- أربعة\n2- سؤال ثانٍ هنا:\nأ- نعم\nب- لا").map((q) => q.options), [["واحد", "اثنان", "ثلاثة", "أربعة"], ["نعم", "لا"]]);
});

test("a photographed exam: numbers that go up, and options that belong to them", () => {
  const pages = JSON.parse(readFileSync(new URL("photo.json", import.meta.url), "utf8")), { questions } = questionsIn(pages), bare = (t) => t.replace(/[^\p{L}\d]/gu, "");
  assert.deepEqual(questions.map((q) => q.n), [1, 2, 3, 4, 5, 6, 7]); assert.deepEqual(questions.map((q) => q.options.length), [4, 4, 4, 4, 4, 4, 4]);
  assert.equal(bare(questions[5].options[1].text), "اكتفيت"); assert.equal(bare(questions[4].options[3].text), "تحميصداكن"); // (the last option stands on a line of its own)
});
/** A photographed page of these lines, from the top down; "|" is a wide space, as between options that stand beside each other. */
const photographed = (...lines) => [{ number: 1, view: { width: 612, height: 828, lines: lines.map((line, i) => { let x = 560; const y = 90 + 26 * i, words = []; for (const part of line.split(" ")) { if (part === "|") { x -= 60; continue; } const w = 6.2 * part.length; words.push([part, x - w, y - 12, x, y + 3]); x -= w + 5; } return { words, y, high: 17 }; }) } }];
const readings = (...lines) => questionsIn(photographed(...lines)).questions.map((q) => [q.text, q.options.map((o) => o.text)]);
test("an option that was read on its own goes back into the gap of its line", async () => {
  const { questionsIn } = await import("../js/photo.js"), word = (s, x0, x1, y) => [s, x0, y, x1, y + 14], line = (y, ...words) => ({ y: y + 12, high: 20, words: words.map(([s, x0, x1]) => word(s, x0, x1, y)) });
  const ask = (y, n) => line(y, [`${n}-`, 520, 540], ["لون", 480, 515], ["القهوة", 430, 475], ["هو:", 400, 425]), rest = (y) => line(y, ["أ-", 520, 540], ["أحمر.", 470, 515], ["ب-", 420, 440], ["أسود.", 370, 415], ["ج-", 320, 340], ["أخضر.", 270, 315], ["د-", 220, 240], ["أبيض.", 170, 215]);
  const torn = rest(320), out = { ...torn, y: torn.y - 2, words: torn.words.splice(4, 2) }, page = { number: 1, width: 612, height: 828, view: { width: 612, height: 828, turn: 0, lines: [ask(100, 1), rest(130), ask(200, 2), rest(230), ask(290, 3), torn, out] } };
  assert.deepEqual(questionsIn([page]).questions.map((q) => q.options.length), [4, 4, 4]); page.view.lines.reverse(); assert.deepEqual(questionsIn([page]).questions.map((q) => q.options.length), [4, 4, 4]);
});
test("a photo that stands on its head is read on a slow device too", async () => {
  const now = Date.now; let clock = 0; Date.now = () => clock; const tried = [], words = (confidence) => ({ confidence, rules: [], words: Array.from({ length: 80 }, (_, i) => ({ text: "كلمة", x0: 40 + 90 * (i % 8), y0: 40 + 40 * Math.floor(i / 8), x1: 110 + 90 * (i % 8), y1: 64 + 40 * Math.floor(i / 8), high: 24, conf: confidence, line: Math.floor(i / 8) })) });
  try { const { readPicture } = await import("../engine/src/read-picture.js"); await readPicture({ width: 600, height: 800 }, async (scale, turn) => turn, { patient: true, reader: { read: async (turn) => { tried.push(turn); clock += 50_000; return words(turn === 180 ? 90 : 9); } } }).catch(() => {}); } finally { Date.now = now; }
  assert.deepEqual(tried.slice(0, 2), [0, 180]);
});
test("a page that is put to sleep keeps no other page waiting for the store", async () => {
  const made = [], heard = {}; class Request {} Object.defineProperty(globalThis, "navigator", { configurable: true, value: { vendor: "Apple Computer, Inc." } }); Object.assign(globalThis, { IDBRequest: Request, addEventListener: (name, act) => { heard[name] = act; } });
  const store = { put: () => new Request(), get: () => new Request() }, db = { transaction: () => { const t = { objectStore: () => store, commit: () => { t.ended = "commit"; }, abort: () => { if (t.ended) throw new Error("ended"); t.ended = "abort"; t.onabort(); } }; made.push(t); return t; } };
  globalThis.indexedDB = { open: () => { const r = {}; queueMicrotask(() => { r.result = db; r.onsuccess(); }); return r; } };
  const { keep, enlist } = await import("../js/store.js"), kept = keep("course-a", {}), listing = enlist({ id: "a" }, true); await new Promise((r) => setTimeout(r)); assert.deepEqual(made.map((t) => t.ended), ["commit", undefined]);
  heard.pagehide(); assert.deepEqual(made.map((t) => t.ended), ["commit", "abort"]); assert.equal(await listing, undefined); made[0].oncomplete(); await kept;
});
test("the head of a paper and the ornament at its end are no questions", () => {
  const asked = ["1- أول ميناء صدّر القهوة إلى العالم هو:", "أ- المخا | ب- جدة | ج- عدن | د- ينبع", "2- هز الفنجال عند شرب القهوة السعودية يعني:", "أ- زدني | ب- اكتفيت | ج- القهوة باردة | د- أضف الهيل"], want = [["أول ميناء صدّر القهوة إلى العالم هو:", ["المخا", "جدة", "عدن", "ينبع"]], ["هز الفنجال عند شرب القهوة السعودية يعني:", ["زدني", "اكتفيت", "القهوة باردة", "أضف الهيل"]]];
  assert.deepEqual(readings("جامعة البن | كلية الضيافة | قسم القهوة", "الاختبار النهائي الفصل الدراسي الأول | اسم الطالب: | الرقم الجامعي:", ...asked, "ܓܟܘ ܀ ܓܟܘ", "انتهت الأسئلة مع تمنياتي بالتوفيق"), want); assert.deepEqual(readings(...asked, "سصثق صسثق"), want);
});
test("an option is not lost with its letter", () => {
  assert.deepEqual(readings("1- عدد فناجيل الضيف في العادة:", "أ- واحد", "ثلاثة", "ج- سبعة", "د- عشرة", "2- تُمسك الدلة باليد:", "أ- اليمنى | ب- اليسرى")[0], ["عدد فناجيل الضيف في العادة:", ["واحد", "ثلاثة", "سبعة", "عشرة"]]);
});
test("what is wrapped under an option belongs to it", () => {
  const cells = [{ x0: 300, x1: 400 }, { x0: 150, x1: 250 }], way = { rtl: true, size: 12, end: 40 };
  assert.equal(ownerOf({ x0: 200, x1: 249, first: 30 }, cells, way), 1); // under the second one
  assert.equal(ownerOf({ x0: 360, x1: 400, first: 30 }, cells, way), 0); // the second one had room left: the first was wrapped in its column
  assert.equal(ownerOf({ x0: 360, x1: 400, first: 30 }, [cells[0], { x0: 45, x1: 280 }], way), 1); // the second one ran to the end of the line
  assert.equal(gridOf([300, 301, 300, 299].map((at) => ({ at, size: 12 })), false), 1); assert.equal(gridOf([300, 210, 260].map((at) => ({ at, size: 12 })), false), -1); assert.equal(gridOf([], true), -1);
});
test("lines of an exam run across the page, however far apart its options stand", () => {
  const put = (text, x, y) => [...text].map((s, i) => ({ s, x0: x + 6 * i, x1: x + 6 * i + 5.5, y, size: 11, turn: 0, space: s === " ", marks: "", raw: s, font: {}, order: x + i })), row = (list, y) => list.flatMap(([text, x]) => put(text, x, y));
  const clusters = [...put("1- First question here:", 50, 60), ...row([["A- one", 60], ["B- two", 210], ["C- three", 360]], 80), ...put("2- Second question here:", 50, 120), ...row([["A- alpha and", 60], ["B- beta", 210], ["C- gamma", 360]], 140), ...put("its tail", 60, 155), ...put("3- Third question here:", 50, 190), ...row([["A- red", 60], ["B- green", 210], ["C- blue", 360]], 210)];
  const { blocks } = layoutPage({ width: 600, height: 800, clusters, glyphs: [], rules: [], boxes: [], images: [] }, { rtl: false, exam: true }); assert.deepEqual(blocks.map((b) => b.text), ["1- First question here:", "A- one", "B- two", "C- three", "2- Second question here:", "A- alpha and its tail", "B- beta", "C- gamma", "3- Third question here:", "A- red", "B- green", "C- blue"]);
});
test("words that were misread are mended with the words of the slides", () => {
  const mend = mender(slides); assert.equal(mend("نقص الاستحلاص"), "نقص الاستخلاص"); assert.equal(mend("الاراييكا والروبوسنا"), "الارابيكا والروبوستا"); assert.equal(mend("زلزال"), "زلزال"); // no word of theirs looks like it
  const [q] = questionsOf("1- كوب طعنه حامص، السيب غالبا:\nأ) زيادة الاستحلاص\nب) نفص الاستخلاض"), found = link(ready, { ...q, photo: true }); assert.equal(found.list[0].id + 1, 21); assert.ok(found.found);
});
test("a piece of paper fits every screen: nothing is lost, and options stand under one another", async () => {
  globalThis.ResizeObserver = globalThis.IntersectionObserver = class { observe() {} }; const { plan, optionsIn, STEM } = await import("../js/clip.js"), { cuts } = await import("../js/example-cuts.js");
  for (const c of cuts.flat()) {
    assert.equal(optionsIn(c), 4); const ink = c.lines.flatMap((l) => l.words).length, wide = (m) => m.reduce((n, [, , w]) => n + w, 0), all = wide(plan(c, 900).moves);
    for (const width of [230, 330, 620]) { const p = plan(c, width); assert.ok(p.moves.every(([, , , , x, y, w, h]) => x > -1 && x + w < width + 1 && y >= 0 && y + h <= p.h + 1), "inside its box"); assert.ok(Math.abs(wide(p.moves) - all) < 0.35 * all && ink > 4); }
    const parts = [STEM, 0, 1, 2, 3].map((only) => plan(c, 330, { only })); assert.ok(parts.every((p) => p.moves.length)); assert.ok(parts.reduce((n, p) => n + p.moves.length, 0) >= 5);
  }
  assert.ok(cuts[0].every((c) => c.right >= 0 && c.bare)); // the photo has its answers highlighted, and a copy without them
});
