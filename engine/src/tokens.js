// A close guess of how many tokens an assistant counts for a text. Fitted to the o200k
// vocabulary on Arabic and English documents; other assistants differ somewhat.

const PIECE = /[\u0621-\u064a\u0671-\u06d3]+|[\u064b-\u065f\u0670]|[A-Za-z\u00c0-\u024f]+|[\u0370-\u05ff]+|\d+|[^\S\n]+|\n+|[^\p{L}\d\s]+|\p{L}/gu;

export function countTokens(text) {
  let n = 0;
  for (const [p] of text.matchAll(PIECE)) {
    const c = p.charCodeAt(0);
    if (c >= 0x621 && c <= 0x6d3 && !(c >= 0x64b && c <= 0x670)) n += p.length < 3 ? 1 : 0.375 * p.length + 0.2;
    else if (c >= 0x64b && c <= 0x670) n += 0.95;
    else if (c < 58 && c > 47) n += Math.ceil(p.length / 3);
    else if ((c > 64 && c < 123) || (c >= 0xc0 && c < 0x250)) n += p.length < 8 ? 1.1 : 0.25 * p.length - 0.6;
    else if (c >= 0x370 && c < 0x600) n += 0.35 * p.length + 0.3; // Greek, Cyrillic, Hebrew
    else if (p[0] === "\n") n += 0.8;
    else if (/^\s/.test(p)) n += p.length > 1 ? 1 : 0;
    else if (/^[\x21-\x7f]+$/.test(p)) n += Math.max(1, 0.45 * p.length);
    else n += 1.1 * [...p].length;
  }
  return Math.round(n);
}
