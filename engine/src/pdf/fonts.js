// Fonts that name their letters wrongly, in ways that can be undone.

import { surprise } from "../text/quality.js";

const CP1256 = "€پ‚ƒ„…†‡ˆ‰ٹ‹Œچژڈگ‘’“”•–—ک™ڑ›œ\u200c\u200dں\u00a0،¢£¤¥¦§¨©ھ«¬\u00ad®¯°±²³´µ¶·¸¹؛»¼½¾؟ہءآأؤإئابةتثجحخدذرزسشصض×طظعغـفقكàلâمنهوçèéêëىيîïًٌٍَôُِ÷ّùْûü\u200e\u200fے";
const LATIN1 = new Map([...CP1256].map((c, i) => [i + 0x80, c]));

const REPAIRS = [
  // Shaped letters U+FE80.. stored as U+0380..: Arabic that looks Greek.
  { suits: (s) => count(s, /[\u037f-\u0383\u038b\u038d\u03a2\u03cf-\u03ff]/g) > 0.06 * s.length, map: (c) => (c >= 0x370 && c <= 0x3fc ? String.fromCharCode(c + 0xfb00) : null) },
  // Windows Arabic read as Western letters: "ÇáÓáÇã".
  { suits: (s) => count(s, /[\u00c0-\u00ff]/g) > 0.3 * s.length, map: (c) => LATIN1.get(c) || null },
  // Glyph numbers in place of letters: "7KLV" for "This".
  { suits: (s) => s.length > 12 && count(s, /[\u0003-\u0060]/g) > 0.85 * s.length, map: (c) => (c >= 3 && c <= 0x5f ? String.fromCharCode(c + 29) : null), latin: true },
];
const count = (s, re) => (s.match(re) || []).length;

/** Correct the text of wrongly named glyphs in place. Returns true when something changed. */
export function repairFonts(glyphs) {
  const byFont = new Map();
  for (const g of glyphs) {
    if (g.stated || !g.s) continue;
    // Old Word fonts store the stretching bar as a Cyrillic letter.
    if (/^[\u0460-\u0481]$/.test(g.s)) g.s = "\u0640";
    if (!byFont.has(g.font.id)) byFont.set(g.font.id, []);
    byFont.get(g.font.id).push(g);
  }
  let changed = false;
  for (const list of byFont.values()) {
    const text = list.map((g) => g.s).join("");
    for (const { suits, map, latin } of REPAIRS) {
      if (!suits(text)) continue;
      const fixed = list.map((g) => [...g.s].map((c) => map(c.charCodeAt(0)) ?? c).join(""));
      // Letters may come in either direction; judge the better one.
      const cost = (parts) => {
        const a = surprise(parts.join("")), b = surprise([...parts].reverse().join(""));
        return latin ? (a.latinLetters > 8 ? a.latin : 99) : a.arabicLetters > 8 ? Math.min(a.arabic, b.arabic) : 99;
      };
      const after = cost(fixed);
      if (after > (latin ? 4.2 : 4.4) || (latin && after > cost(list.map((g) => g.s)) - 0.8)) continue;
      list.forEach((g, i) => { g.s = fixed[i]; });
      changed = true;
      break;
    }
  }
  return changed;
}
