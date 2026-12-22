// Which slides to study first: those that were asked about, then those most like them.
// What "like them" means is learned from the reader's own papers, and tested on them.

const DEFINES = /(?:^|\n|[:،.] ?)(?:هو|هي|وهو|وهي)(?= )|المراد|المقصود|تعريف|يعرف ب|معني|is defined as|refers to|definition|(?:^|\n)[^\n]{3,40} (?:is|are) (?:a|an|the) /i;
const QUOTES = /[﴿«“"]/, RULES = /واجب|سنه موكده|يحرم|محرم|لا يجوز|يجب|مستحب|حكم|شرط|must|should|required|never|always/i;
const LISTS = /\n\s*(?:\d{1,2}|[أ-ي]|[•▪-])\s?[-.)ـ–]?\s/, NAMES = /قال (?:ابن|ال)|بحسب|according to/i, NUMBERS = /\d{2,}|[%=]/;

/** What can be seen of a slide without knowing the subject. */
function traits(slides) {
  const head = (s) => s.plain.split("\n")[0], terms = new Map();
  for (const s of slides) if (/قا[يئ]مه المصطلحات|glossary|key terms/i.test(s.plain.slice(0, 80))) for (const l of s.plain.split("\n").slice(1)) { const t = l.replace(/[:.،]/g, "").trim(); if (t.length > 2 && t.length < 28 && !/^(?:هو|هي)/.test(t)) terms.set(s.unit, [...(terms.get(s.unit) || []), t]); }
  return slides.map((s, i) => {
    const t = s.plain;
    return [1, DEFINES.test(t), QUOTES.test(s.text), RULES.test(t), LISTS.test(t), Math.log1p(t.length) / 6, i === 0 || head(s) !== head(slides[i - 1]), (terms.get(s.unit) || []).some((w) => t.includes(w)), NAMES.test(t), NUMBERS.test(t)].map(Number);
  });
}

/** Weights that tell asked slides from the others (logistic regression, few steps, held back from extremes). */
function learn(rows, asked) {
  const n = rows.length, w = new Float64Array(rows[0].length), weight = (i) => (asked[i] ? 4 : 1), total = rows.reduce((s, _, i) => s + weight(i), 0);
  for (let step = 0; step < 600; step++) {
    const g = new Float64Array(w.length);
    rows.forEach((x, i) => { let z = 0; for (let k = 0; k < w.length; k++) z += x[k] * w[k]; const d = weight(i) * (1 / (1 + Math.exp(-z)) - (asked[i] ? 1 : 0)); for (let k = 0; k < w.length; k++) g[k] += d * x[k]; });
    for (let k = 0; k < w.length; k++) w[k] -= 0.3 * (g[k] / total + (k ? w[k] / n : 0));
  }
  return w;
}

/**
 * All slides worth reading, the most promising first.
 * @param {object[]} slides from slidesOf
 * @param {number[]} hits the slide of every past question, one entry per question
 */
export function order(slides, hits, seen = traits(slides)) {
  const count = new Map(), size = new Map(), from = new Map();
  for (const id of hits) { count.set(id, (count.get(id) || 0) + 1); from.set(slides[id].unit, (from.get(slides[id].unit) || 0) + 1); }
  for (const s of slides) if (s.kind === "content") size.set(s.unit, (size.get(s.unit) || 0) + 1);
  const pool = slides.filter((s) => s.kind === "content" || count.has(s.id));
  const rows = pool.map((s) => [...seen[s.id], (from.get(s.unit) || 0) / Math.max(1, size.get(s.unit) || 1)]), w = learn(rows, pool.map((s) => count.has(s.id)));
  return pool.map((s, i) => ({ id: s.id, asked: count.get(s.id) || 0, score: rows[i].reduce((z, x, k) => z + x * w[k], 0) })).sort((a, b) => b.asked - a.asked || b.score - a.score);
}

/** Papers that share most of their slides are the same paper told twice; they must not stand in for one another in the test. */
export function families(papers) {
  const sets = papers.map((p) => new Set(p)), out = papers.map((_, i) => i);
  for (let a = 0; a < sets.length; a++) for (let b = 0; b < a; b++) {
    const shared = [...sets[a]].filter((x) => sets[b].has(x)).length;
    if (sets[a].size && sets[b].size && shared / Math.min(sets[a].size, sets[b].size) >= 0.7) { const from = out[a], to = out[b]; out.forEach((f, i) => { if (f === from) out[i] = to; }); }
  }
  return out;
}

/**
 * Hides each paper in turn, orders the slides from the others alone, and counts how much of the hidden paper they would have covered.
 * @param {number[][]} papers the slide of every question, paper by paper
 * @returns {{total:number, curve:number[]}|null} `curve[n]`: questions covered by the first n slides; null with fewer than two papers
 */
export function selfTest(slides, papers) {
  const family = families(papers), seen = traits(slides), curve = new Array(slides.length + 1).fill(0);
  let total = 0;
  if (new Set(family.filter((_, i) => papers[i].length)).size < 2) return null;
  for (const f of new Set(family)) {
    const mine = papers.map((_, i) => i).filter((i) => family[i] === f), hidden = papers[mine.reduce((a, b) => (papers[b].length > papers[a].length ? b : a))]; // the fullest telling of it
    const rest = papers.filter((_, i) => family[i] !== f).flat();
    if (!hidden.length || !rest.length) continue;
    const place = new Map(order(slides, rest, seen).map((s, i) => [s.id, i + 1]));
    total += hidden.length;
    for (const id of hidden) for (let n = place.get(id) ?? Infinity; n < curve.length; n++) curve[n]++;
  }
  return total ? { total, curve } : null;
}
