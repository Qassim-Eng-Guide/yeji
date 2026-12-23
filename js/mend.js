// The words of a photo are read with mistakes. The slides and their exam speak the same words, so a word that the slides
// do not know is taken for the one of theirs that looks most like it. This is only for finding the slide: what the reader
// sees is the piece of paper itself.

import { wordsOf, stem } from "../engine/src/search.js";

const SHAPES = ["بتثنيئ", "جحخ", "دذ", "رز", "سش", "صض", "طظ", "عغ", "فق"], NEAR = ["نل", "ئل", "غف", "غق", "عم", "مه", "ور", "وز", "كل", "ال", "هع", "در", "ذز", "يه", "سي", "شت"]; // the same letter but for its dots; letters that a blurred print makes alike
const group = new Map(SHAPES.flatMap((s, k) => [...s].map((c) => [c, k]))), pairs = new Set(NEAR.flatMap((p) => [p, p[1] + p[0]]));
const swap = (a, b) => (a === b ? 0 : group.has(a) && group.get(a) === group.get(b) ? 0.3 : pairs.has(a + b) ? 0.6 : 1), slip = (c) => (c === "ا" || c === "ل" ? 0.7 : 0.9);
const room = (n) => (n < 4 ? 0.3 : n < 5 ? 0.95 : n < 6 ? 1.2 : Math.min(2.4, 0.27 * n));
const sign = (w) => { let m = 0; for (const c of w) m |= 1 << (group.get(c) ?? 9 + (c.charCodeAt(0) % 22)); return m; }, bits = (n) => { let k = 0; for (n >>>= 0; n; n &= n - 1) k++; return k; };

/** How far one word is from another, given up once it is further than `most`. */
function distance(a, b, most) {
  let row = [0]; for (const c of b) row.push(row.at(-1) + slip(c));
  for (let i = 0; i < a.length; i++) {
    const next = [row[0] + slip(a[i])]; let least = next[0];
    for (let j = 0; j < b.length; j++) { const v = Math.min(row[j] + swap(a[i], b[j]), row[j + 1] + slip(a[i]), next[j] + slip(b[j])); next.push(v); if (v < least) least = v; }
    if (least > most) return Infinity; row = next;
  }
  return row.at(-1);
}

/** @param {{text:string}[]} slides @returns {(text:string)=>string} the text in words that the slides know */
export function mender(slides) {
  const count = new Map(), stems = new Set(), sizes = new Map(), done = new Map();
  for (const s of slides) for (const w of wordsOf(s.text)) if (/^\p{L}{3,}$/u.test(w)) count.set(w, (count.get(w) || 0) + 1);
  for (const [w, n] of count) { stems.add(stem(w)); if (!sizes.has(w.length)) sizes.set(w.length, []); sizes.get(w.length).push({ w, n, m: sign(w) }); }
  const mend = (w) => {
    if (w.length < 3 || w.length > 20 || !/^\p{L}+$/u.test(w) || count.has(w) || stems.has(stem(w))) return w;
    const most = room(w.length), m = sign(w); let best = null, least = Infinity;
    for (let n = w.length - (w.length > 3 ? 1 : 0) - (w.length > 7 ? 1 : 0); n <= w.length + (w.length > 3 ? 1 : 0) + (w.length > 7 ? 1 : 0); n++) for (const c of sizes.get(n) || []) {
      if (bits(c.m ^ m) > 2 * Math.ceil(most / 0.6)) continue; const d = distance(w, c.w, Math.min(most, least)); if (d <= most && (d < least || (d === least && c.n > best.n))) { least = d; best = c; }
    }
    return best ? best.w : w;
  };
  return (text) => wordsOf(text).map((w) => { if (!done.has(w)) done.set(w, mend(w)); return done.get(w); }).join(" ");
}
