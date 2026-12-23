// Slides, what they are for, and which of them answers a question.

import { passages, buildIndex, search, wordsOf, stem } from "../engine/src/search.js";
import { normalize } from "../engine/src/text/arabic.js";
import { pageMarkdown } from "../engine/src/document.js";
import { mender } from "./mend.js";

const SIDE = /(?:^|\n)\s*(?:ال)?(?:اهداف|محتويات|محتوي|خارطه|خريطه|مقدمه|تمهيد|نشاط|انشطه|تمرين|تمارين|تدريب|خلاصه|ملخص|مراجعه|قا[يئ]مه المصطلحات|مصطلحات|مراجع|مصادر|شكرا|اس[يئ]له|objectives?|learning outcomes?|outcomes?|(?:table of )?contents?|outline|agenda|overview|introduction|activity|exercises?|quiz|review|summary|recap|references|bibliography|further reading|thank you|any questions)(?![\p{L}])/iu;
const ORDINALS = ["اولي", "ثاني", "ثالث", "رابع", "خامس", "سادس", "سابع", "ثامن", "تاسع", "عاشر", "حادي عشر", "ثاني عشر", "ثالث عشر", "رابع عشر", "خامس عشر", "سادس عشر"];
const UNIT = /(?:^|[^\p{L}])(?:ال)?(?:محاضره|وحده|فصل|باب|درس|موضوع رقم|اسبوع|lecture|chapter|unit|week|module|part|ch\.?|lec\.?)\s*(?:رقم)?\s*[:#–-]?\s*(\d{1,2}|(?:ال)?(?:حادي عشر|اولي?|ثاني|ثالث|رابع|خامس|سادس|سابع|ثامن|تاسع|عاشر)ه?(?:\s+عشر)?ه?)(?![\p{L}\d])/iu;
const ordinal = (w) => { if (/^\d/.test(w)) return +w; const t = w.replace(/^ال/, "").replace(/ه$/, "").replace(/ عشره?$/, " عشر"); const k = ORDINALS.findIndex((o) => o === t || (o === "اولي" && /^اول/.test(t))); return k + 1; };

/**
 * All slides of the chosen files in one row.
 * @param {{name:string, doc:object}[]} files
 */
export function slidesOf(files) {
  const slides = [], units = [];
  files.forEach(({ name, doc }, file) => {
    let current = 0;
    const own = units.length;
    for (const p of doc.pages) {
      const text = pageMarkdown({ ...p, blocks: p.blocks.filter((b) => b.kind !== "image") }).replace(/^[^\S\n]*#{1,6}\s+/gm, "").replace(/[^\S\n]{2,}/g, " ").replace(/(?:\n[^\S\n]?){3,}/g, "\n\n").trim().slice(0, 30_000), plain = normalize(text), words = plain.match(/\p{L}{2,}|\d+/gu) || [];
      const m = words.length < 60 ? UNIT.exec(plain) : null, n = m ? ordinal(m[1].trim()) : 0;
      if (n && n !== current) {
        current = n;
        const lines = text.split("\n").map((l) => l.trim()).filter(Boolean), at = lines.findIndex((l) => UNIT.test(normalize(l))), rest = lines[at]?.replace(/^.*?[:–-]\s*/, "") || "";
        units.push({ name: tidy(lines[at + 1] || (normalize(rest) !== normalize(lines[at] || "") ? rest : "") || lines[at] || ""), from: slides.length });
      } else if (units.length === own) units.push({ name: files.length > 1 ? name.replace(/\.[^.]+$/, "") : "", from: slides.length });
      const letters = (plain.match(/\p{L}/gu) || []).length;
      slides.push({ id: slides.length, file, page: p.number, ratio: p.ratio || 0, text, plain, unit: units.length - 1, kind: letters < 25 ? "empty" : SIDE.test(plain.slice(0, 90)) || (m && words.length < 40) ? "side" : "content" });
    }
  });
  return { slides, units: units.length > 1 || units[0]?.name ? units : [] };
}
const tidy = (s) => s.replace(/[|*#]/g, " ").replace(/\s+/g, " ").replace(/^[\s:.–-]+|[\s:.–-]+$/g, "").slice(0, 70);

/** Prepares slides for {@link link}. */
export function prepare(files, slides) {
  const first = files.map((_, f) => slides.findIndex((s) => s.file === f)), df = new Map();
  for (const s of slides) { s.stems = new Set(wordsOf(s.text).map(stem)); for (const w of s.stems) df.set(w, (df.get(w) || 0) + 1); }
  return { slides, first, mend: mender(slides), index: buildIndex(passages(files.map((f) => f.doc))), idf: (w) => Math.log(1 + slides.length / (1 + (df.get(w) || 0))) };
}

/** The slides that most likely answer a question, best first. `found` when the first really speaks of it, `sure` when it also stands clear of the rest. */
export function link({ slides, first, index, idf, mend }, question, many = 6) {
  if (question.photo) question = { ...question, text: mend(question.text), options: question.options.map(mend), answer: mend(question.answer || "") }; // its words were read from a picture
  const hits = new Map(), right = question.answer && !/^(?:صح|خطأ|جميع|كل ما|لا شيء)/.test(question.answer) ? question.answer : "";
  const queries = [[`${question.text} ${right || question.options.join(" ")}`, 1], [question.text, 0.6]];
  for (const [text, weight] of queries) for (const p of search(index, text).slice(0, 40)) {
    for (let page = p.page; page <= (p.to || p.page); page++) {
      let id = first[p.doc] + page - 1;
      if (slides[id]?.page !== page) id = slides.findIndex((s) => s.file === p.doc && s.page === page);
      if (id >= 0) hits.set(id, (hits.get(id) || 0) + weight * p.score);
    }
  }
  const words = (text) => [...new Set(wordsOf(text).map(stem))], weigh = (list) => list.reduce((n, w) => n + idf(w), 0), share = (list, s) => (list.length ? weigh(list.filter((w) => s.stems.has(w))) / (weigh(list) || 1) : 0);
  const want = words(`${question.text} ${right}`), key = words(right);
  const list = [...hits].map(([id, score]) => {
    const s = slides[id];
    return { id, score: score * (0.35 + share(want, s)) * (1 + 0.6 * share(key, s)) * (s.kind === "content" ? 1 : s.kind === "side" ? 0.5 : 0.05) };
  }).sort((a, b) => b.score - a.score).slice(0, many);
  // A question from outside the slides shares only a few common words with its best slide.
  const near = list.length ? Math.max(...(right || !question.options.length ? [want] : [want, ...question.options.map((o) => words(`${question.text} ${o}`))]).map((w) => share(w, slides[list[0].id]))) : 0;
  return { list, found: near >= FOUND, sure: near >= FOUND && list[0].score > CLEAR * (list[1]?.score || 0) };
}
const FOUND = 0.3, CLEAR = 1.3; // (measured on real papers: nine of ten that stand this clear of the next slide are right, in photos too)

/** Questions that came back in another paper are shown once, with every paper that asked them. */
export function merge(asks) {
  const out = [], words = (t) => new Set(wordsOf(t).map(stem)), shared = (a, b) => { const n = [...a].filter((w) => b.has(w)).length; return n / Math.max(1, Math.min(a.size, b.size)); };
  for (const a of asks) {
    const text = words(a.text), right = words(a.answer), twin = out.find((c) => { const near = shared(text, c.words); return right.size && c.said.size ? near > 0.62 && shared(right, c.said) > 0.6 : near > 0.8; });
    if (!twin) { out.push({ ...a, from: [a.from], words: text, said: right, all: [a] }); continue; }
    twin.all.push(a);
    if (!twin.from.includes(a.from)) twin.from.push(a.from);
    if ((a.options.length > twin.options.length && !(twin.cut && !a.cut)) || (!twin.answer && a.answer)) Object.assign(twin, { text: a.text, options: a.options, right: a.right, answer: a.answer, cut: a.cut, shown: a.shown, said: right });
  }
  return out;
}
