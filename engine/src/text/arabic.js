// Arabic character knowledge and text repair. No dependencies.

export const isMark = (c) => /^[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7\u06e8\u06ea-\u06ed\u08d3-\u08ff\ufe20-\ufe2f\u0300-\u036f\u0591-\u05c7]$/u.test(c);
// Vowel marks encoded as characters of their own; some include a carrier space or tatweel.
const SHOWN_MARK = /^(?:[\ufe70-\ufe7f\ufc5e-\ufc63\ufcf2-\ufcf4]|[ \u0640]?[\u064b-\u065f\u0670]+)$/u;
export const isMarkText = (s) => !!s && (SHOWN_MARK.test(s) || [...s].every(isMark));

export const isRtl = (c) => /[\u0590-\u05ff\u0600-\u0605\u0608\u060b\u060d\u061b-\u064a\u066d-\u066f\u0671-\u06d5\u06e5\u06e6\u06ee\u06ef\u06fa-\u07ff\u0860-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/u.test(c);
export const isLtr = (c) => /[A-Za-z\u00aa\u00b5\u00ba\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u02b8\u0370-\u03ff\u0400-\u052f\u1e00-\u1fff\u2071\u207f\u2090-\u209c\u2102-\u214f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff21-\uff3a\uff41-\uff5a]/u.test(c);
export const isArabicDigit = (c) => /[\u0660-\u0669]/.test(c);
export const isDigit = (c) => /[0-9\u0660-\u0669\u06f0-\u06f9\u00b2\u00b3\u00b9\u2070-\u2079]/.test(c);
export const hasArabic = (s) => /[\u0620-\u064a\u0671-\u06d3\ufb50-\ufdff\ufe70-\ufefc]/.test(s);

/** Shaped letters and ligatures back to plain letters. Other symbols (², ½, ™) keep their meaning. */
export function unshape(s) {
  return s.replace(/[\ufb00-\ufb06\ufb1d-\ufdff\ufe70-\ufefc]+/g, (m) => m.normalize("NFKC"));
}

const MIRROR = { "(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{", "<": ">", ">": "<", "«": "»", "»": "«", "‹": "›", "›": "‹", "﴾": "﴿", "﴿": "﴾", "≤": "≥", "≥": "≤" };
export const mirror = (s) => (s.length === 1 && MIRROR[s]) || s;
export const isBracket = (s) => s in MIRROR;

const TATWEEL = /\u0640(?<=[\u0620-\u063f\u0641-\u064a\u0671-\u06d3][\u064b-\u065f\u0670]*\u0640)\u0640*(?=[\u064b-\u065f\u0670]*[\u0620-\u063f\u0641-\u064a\u0671-\u06d3])/g;
const INVISIBLE = /[\u00ad\u200b\u200c\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;

/** Final clean-up of one line of logical text. */
export function tidy(s) {
  return s
    .replace(INVISIBLE, "")
    .replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000\t]/g, " ")
    .replace(/ {2,}/g, " ") // first of all: a line of a hundred thousand blanks would slow down what follows
    .replace(TATWEEL, "")
    .replace(/ +(?=[\u064b-\u065f\u0670])/g, "") // a mark never stands after a space
    .replace(/(?<=^|\s)[\u064b-\u065f\u0670]+(?=\s|$)/g, "")
    .replace(/([\u064b-\u0650])\u0651/g, "\u0651$1") // shadda first, the standard order
    .replace(/ {2,}/g, " ")
    .trim();
}

// ---- answer options and list items ------------------------------------------------

export const OPTION = /^(?:[✓✔√☑]\s*)?(?:[أ-ي]|[A-Ha-h])[).\-–(](?=\s)/u;
export const LIST_ITEM = /^\s*(?:[•●○▪◦■□☐☒☑✗➢➤✓✔❖◆–*-]\s+|(?:\d{1,3}|[٠-٩]{1,3})\s?[.)\-–](?!\d)\s*|\((?:\d{1,3}|[٠-٩]{1,3}|[أ-ي]|[a-z])\)\s*|(?:[أ-ي]|[A-Ha-h])[).](?=\s)|(?:[أ-ي])\s?[-–]\s)/u;

/** "الإجابة الصحيحة: ب", "Answer: c": it belongs to the question above, whatever its size. Takes normalised text. */
export const ANSWER = /^(?:[✓✔]\s*)?(?:(?:ال)?(?:اجابه|جواب|حل|شرح|توضيح|تعليل|تفسير)(?: [\u0621-\u064a]+){0,2}|(?:(?:the|correct|right|model) ){0,2}(?:answer|ans|explanation|solution|rationale)) ?[:：]/;

// ---- brackets and percent signs -----------------------------------------------------

const pairs = (text, open, close) => {
  let depth = 0, found = 0;
  for (const c of text) {
    if (c === open) depth++;
    else if (c === close && depth) { depth--; found++; }
  }
  return found;
};

/** Turn brackets that face outwards, but only when turning them makes more pairs. */
export function fixBrackets(text) {
  text = text.replace(/^((?:✓\s*)?(?:[\u0621-\u064aA-Ha-h]|\d{1,2}))\((?=\s)/, "$1)");
  // "b)" and "3)" stand alone; keep them out of the count.
  const lone = [];
  let body = text.replace(/(?<=^|\s)(?:\d{1,3}|[٠-٩]{1,3}|[A-Za-z]|[أ-ي])[)\]](?=\s|$)/g, (m) => { lone.push(m); return "\u0001"; });
  for (const [open, close] of ["()", "[]", "«»", "﴿﴾"]) {
    if (!body.includes(close)) continue;
    const turned = body.replace(new RegExp(`[\\${open}\\${close}]`, "g"), (c) => (c === open ? close : open));
    if (pairs(turned, open, close) > pairs(body, open, close)) body = turned;
  }
  return body.replace(/\u0001/g, () => lone.shift());
}

export const fixPercent = (text) => text.replace(/(?<![^\s(])([%٪])\s?(\d+(?:[.,٫]\d+)*|[٠-٩]+(?:[.,٫][٠-٩]+)*)(?![\d٠-٩%٪])/g, "$2$1");

// ---- letters that only look Arabic --------------------------------------------------

/**
 * Apple's PDF export and some fonts store Arabic with Persian or Urdu letters.
 * Real Persian and Urdu use letters that Arabic lacks, so they are left alone.
 */
export function usesLookalikes(text) {
  if (!/[یھہکۀەۃ]/.test(text)) return false;
  const foreign = (text.match(/[پچژگٹڈڑےں]/g) || []).length;
  const letters = (text.match(/[\u0620-\u06d3]/g) || []).length;
  if (foreign > letters / 400) return false;
  return /[ةى]|(?:^|\s)(?:في|فی|من|على|علی|إلى|إلی|التي|التی|هذا|ھذا)(?=\s|$)/.test(text);
}
const SAME = { "ی": "ي", "ھ": "ه", "ہ": "ه", "ە": "ه", "ک": "ك", "ۃ": "ة", "ۀ": "ة" };
export const fixLookalikes = (text) => text.replace(/[یھہکۀەۃ]/g, (c) => SAME[c]);

// ---- search ---------------------------------------------------------------------------

export const stripMarks = (s) => s.replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g, "");
const FOLD = { "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ى": "ي", "ة": "ه", "ؤ": "و", "ئ": "ي", "ی": "ي", "ک": "ك", "ھ": "ه", "ہ": "ه" };
export const latinDigits = (s) => s.replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 0x6f0);
/** Fold spelling variants so that search matches. Not for display. */
export const normalize = (s) => latinDigits(stripMarks(unshape(s))).replace(/[أإآٱىةؤئیکھہ]/g, (c) => FOLD[c]).toLowerCase();
