// Picture fonts: Symbol and Wingdings put signs on the codes of ordinary letters.

const span = (from, text) => Object.fromEntries([...text].map((c, i) => [from + i, c]).filter(([, c]) => c !== " "));

const SYMBOL = {
  ...span(0x22, "∀#∃%&∋()∗+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼"),
  ...span(0xa0, "€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…|−↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊⟨®©™∑"),
  0xf1: "⟩", 0xf2: "∫",
};
const WINGDINGS = {
  0x28: "☎", 0x2a: "✉", 0x41: "✌", 0x43: "👍", 0x44: "👎", 0x45: "☜", 0x46: "☞", 0x47: "☝", 0x4a: "☺", 0x4c: "☹", 0x5a: "☪",
  0x6c: "●", 0x6d: "○", 0x6e: "■", 0x6f: "□", 0x71: "□", 0x72: "□", 0x73: "◆", 0x74: "◆", 0x75: "◆", 0x76: "❖", 0x77: "◆", 0x78: "☒",
  ...span(0x81, "①②③④⑤⑥⑦⑧⑨⑩"), ...span(0x8c, "❶❷❸❹❺❻❼❽❾❿"),
  0x9e: "·", 0x9f: "•", 0xa1: "○", 0xa4: "◉", 0xa7: "▪", 0xa8: "□", 0xab: "★", 0xd8: "➢", 0xdf: "←", 0xe0: "→", 0xe1: "↑", 0xe2: "↓", 0xe8: "→", 0xef: "←", 0xf0: "→",
  0xfb: "✗", 0xfc: "✓", 0xfd: "☒", 0xfe: "☑",
};
// Without a font name, take what each code most often stands for.
const EITHER = { ...SYMBOL, 0xa7: "▪", 0xa8: "□", 0xd8: "➢", 0xdf: "←", 0xe0: "→", 0xfc: "✓", 0xfe: "☑", 0x6f: "□" };

export const isSymbolFont = (name) => /symbol|wingding|webding|dingbat/i.test(name || "") && !/segoe|emoji/i.test(name);

/** The sign a picture font draws for a character, or null when it is not one of its codes. */
export function symbolOf(char, font = "") {
  const code = char.charCodeAt(0), own = code >= 0xf000 && code <= 0xf0ff;
  if (!own && !(isSymbolFont(font) && code < 0x100)) return null;
  const table = /wingding|webding|dingbat/i.test(font) ? WINGDINGS : /symbol/i.test(font) ? SYMBOL : EITHER;
  return table[code & 0xff] || (own ? "•" : null);
}
