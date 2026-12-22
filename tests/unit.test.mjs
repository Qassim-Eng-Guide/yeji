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
import { real } from "../js/real.js";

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
test("the numbers written on the first page are those of the real course", () => {
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8"), percent = Math.round((100 * real.curve[160]) / real.hidden);
  assert.equal(real.asked.length, 65); assert.equal(real.total, 427); assert.equal(new Set([...real.asked, ...real.next]).size, real.asked.length + real.next.length);
  assert.ok(page.includes(`أول 160 سلايد في ترتيب الأداة فيها جواب ${percent}%`)); assert.equal(Math.round((100 * 65) / 427), 15);
});
