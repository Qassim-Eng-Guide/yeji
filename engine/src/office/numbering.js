// Automatic numbers. Word and PowerPoint do not store them as text, so tools that
// copy only the text lose "1." and "أ)" from every list and every exam.

const ALPHA = [..."أبتثجحخدذرزسشصضطظعغفقكلمنهوي"], ABJAD = [..."أبجدهوزحطيكلمنسعفصقرشتثخذضظغ"];
const HEBREW = [..."אבגדהוזחטיכלמנסעפצקרשת"];
const cycle = (list, n) => list[(n - 1) % list.length].repeat(Math.floor((n - 1) / list.length) + 1);
const LATIN = [..."abcdefghijklmnopqrstuvwxyz"];
function roman(n) {
  let out = "";
  for (const [v, s] of [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]]) while (n >= v) { out += s; n -= v; }
  return out;
}
const ORDINAL = (n) => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");

/** A counter in the style a file asks for. */
export function counter(n, format = "decimal") {
  if (!(n >= 1 && n < 5000)) return String(n);
  switch (format) {
    case "none": return "";
    case "arabicAlpha": return cycle(ALPHA, n);
    case "arabicAbjad": return cycle(ABJAD, n);
    case "hebrew1": case "hebrew2": return cycle(HEBREW, n);
    case "lowerLetter": return cycle(LATIN, n);
    case "upperLetter": return cycle(LATIN, n).toUpperCase();
    case "lowerRoman": return roman(n);
    case "upperRoman": return roman(n).toUpperCase();
    case "decimalZero": return String(n).padStart(2, "0");
    case "ordinal": return ORDINAL(n);
    default: return String(n);
  }
}
