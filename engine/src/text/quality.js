// Is this text real, or did the file store nonsense behind the picture of the text?

import { arabic, persian, latin } from "./model.js";
import { stripMarks, unshape } from "./arabic.js";

const CODE = new Map([..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"].map((c, i) => [c, i / 4]));
for (const m of [arabic, persian, latin]) {
  m.index = new Map([...m.letters].map((c, i) => [c, i]));
  m.cost = Float32Array.from(m.bits, (c) => CODE.get(c));
}
const AR = { "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ى": "ي", "ة": "ه", "ؤ": "و", "ئ": "ي", "ک": "ك", "ی": "ي", "ھ": "ه", "ہ": "ه", "ە": "ه" };
const FA = { "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ى": "ی", "ي": "ی", "ة": "ه", "ؤ": "و", "ئ": "ی", "ك": "ک", "ھ": "ه", "ہ": "ه" };

function cost(words, model, fold) {
  const n = model.letters.length;
  let bits = 0, letters = 0;
  for (const word of words) {
    let a = 0, b = 0, sum = 0, seen = 0, foreign = 0;
    for (const ch of word) {
      const c = model.index.get(fold ? fold[ch] || ch : ch);
      if (c === undefined) { foreign++; a = b = 0; continue; }
      sum += model.cost[(a * n + b) * n + c];
      seen++;
      a = b; b = c;
    }
    if (!seen) { bits += foreign * 9; letters += foreign; continue; }
    sum += model.cost[(a * n + b) * n]; // how likely the word ends here
    bits += sum + foreign * 9; letters += seen + 1 + foreign;
  }
  return letters ? bits / letters : 0;
}

/**
 * Mean surprise per letter, in bits. Real text stays low.
 * @returns {{arabic:number, latin:number, arabicLetters:number, latinLetters:number}}
 */
export function surprise(text) {
  const plain = stripMarks(unshape(text));
  const ar = plain.match(/[\u0620-\u064a\u066e-\u06d3]+/g) || [];
  const la = plain.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[a-z]{2,}/g) || [];
  return {
    arabic: ar.length ? Math.min(cost(ar, arabic, AR), cost(ar, persian, FA) + 0.25) : 0,
    latin: la.length ? cost(la, latin) : 0,
    arabicLetters: ar.join("").length, latinLetters: la.join("").length,
  };
}

export const blocksText = (blocks) => blocks.map((b) => b.text || (b.rows || []).map((r) => r.join(" ")).join("\n")).join("\n");

/** Is this text nonsense? Short texts get more slack. */
export function judge(text) {
  const q = surprise(text);
  const slack = (n) => 3 / Math.sqrt(Math.max(1, n));
  q.badArabic = q.arabicLetters >= 25 && q.arabic > 3.8 + slack(q.arabicLetters);
  q.badLatin = q.latinLetters >= 40 && q.latinLetters > 0.6 * (q.arabicLetters + q.latinLetters) && q.latin > 4.7 + slack(q.latinLetters);
  q.letters = q.arabicLetters + q.latinLetters;
  q.bad = q.badArabic || q.badLatin;
  return q;
}
