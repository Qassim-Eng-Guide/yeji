// Word and PowerPoint equations to short LaTeX, which assistants read best.

import { attr, child, children, isOn, textOf } from "./xml.js";

const ACCENT = { "\u0302": "\\hat", "\u0303": "\\tilde", "\u0304": "\\bar", "\u0305": "\\overline", "\u0307": "\\dot", "\u0308": "\\ddot", "\u20d7": "\\vec", "\u20d6": "\\overleftarrow", "\u0301": "\\acute", "\u0300": "\\grave", "\u0306": "\\breve", "\u030c": "\\check", "\u20db": "\\dddot" };
const NAMES = /^(?:sin|cos|tan|cot|sec|csc|sinh|cosh|tanh|arcsin|arccos|arctan|log|ln|exp|lim|max|min|det)$/;

const group = (s) => (/^(?:.|\\[a-z]+)$/u.test(s) ? s : `{${s}}`);
const script = (mark, s) => (s ? `${mark}${s.length === 1 ? s : `{${s}}`}` : "");
const base = (s) => (/^(?:.|\\[a-z]+(?:\{[^{}]*\})?)$/u.test(s) || /^[\p{L}\d]+$/u.test(s) ? s : /^\(.*\)$|^\\left/.test(s) ? s : `{${s}}`);

/** One math element. */
export function mathText(node) {
  if (typeof node === "string") return "";
  const part = (name) => inner(child(node, name));
  const setup = child(node, `${node.name}Pr`);
  const chosen = (name) => attr(child(setup, name), "val");
  switch (node.name) {
    case "r": return children(node, "t").map((t) => plain(textOf(t))).join("");
    case "f": {
      const kind = chosen("type"), num = part("num"), den = part("den");
      if (kind === "lin" || kind === "skw") return `${group(num)}/${group(den)}`;
      return kind === "noBar" ? `\\binom{${num}}{${den}}` : `\\frac{${num}}{${den}}`;
    }
    case "sSup": return base(part("e")) + script("^", part("sup"));
    case "sSub": return base(part("e")) + script("_", part("sub"));
    case "sSubSup": return base(part("e")) + script("_", part("sub")) + script("^", part("sup"));
    case "sPre": return `{}${script("_", part("sub"))}${script("^", part("sup"))}${part("e")}`;
    case "rad": { const deg = part("deg"); return `\\sqrt${deg && !isOn(child(setup, "degHide")) ? `[${deg}]` : ""}{${part("e")}}`; }
    case "nary": return `${chosen("chr") ?? "∫"}${script("_", part("sub"))}${script("^", part("sup"))} ${part("e")}`;
    case "d": {
      const open = chosen("begChr") ?? "(", close = chosen("endChr") ?? ")", body = children(node, "e").map(inner).join(chosen("sepChr") || "|");
      return `${open === "{" ? "\\{" : open}${body}${close === "}" ? "\\}" : close}`;
    }
    case "func": { const f = part("fName"); return `${NAMES.test(f) ? `\\${f}` : f} ${part("e")}`; }
    case "acc": { const c = chosen("chr") ?? "\u0302"; return ACCENT[c] ? `${ACCENT[c]}{${part("e")}}` : part("e") + c; }
    case "bar": return `${chosen("pos") === "bot" ? "\\underline" : "\\overline"}{${part("e")}}`;
    case "limLow": { const f = part("e"); return `${NAMES.test(f) ? `\\${f}` : f}_{${part("lim")}}`; }
    case "limUpp": return `${part("e")}^{${part("lim")}}`;
    case "groupChr": return part("e");
    case "m": return `\\begin{matrix}${children(node, "mr").map((r) => children(r, "e").map(inner).join(" & ")).join(" \\\\ ")}\\end{matrix}`;
    case "eqArr": { const rows = children(node, "e").map(inner); return rows.length > 1 ? `\\begin{cases}${rows.join(" \\\\ ")}\\end{cases}` : rows.join(""); }
    default: return /Pr$/.test(node.name) ? "" : inner(node);
  }
}
const inner = (node) => (node ? node.kids.map(mathText).join("").replace(/ {2,}/g, " ").trim() : "");

// Styled math letters (𝑥, 𝐹) cost several tokens each and mean the plain letter.
const plain = (s) => s.replace(/[\u{1d400}-\u{1d7ff}]/gu, (c) => c.normalize("NFKC")).replace(/ℎ/g, "h").replace(/[\u2061-\u2064]/g, "").replace(/\s+/g, " ");

/** `oMath` or `oMathPara` as `$…$`; one symbol alone needs no dollars. */
export function equation(node) {
  const lines = node.name === "oMathPara" ? children(node, "oMath").map(inner) : [inner(node)];
  const text = lines.filter(Boolean).join(" \\\\ ");
  if (!text) return "";
  return /^[\p{L}\d.,°%=+\-−×<>≤≥ ]{1,24}$/u.test(text) ? text : `$${text}$`;
}
