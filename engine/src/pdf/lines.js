// Glyphs to rows of clusters, and clusters to text in reading order.
//
// A PDF stores ink, not text: letters sit at positions, in whatever order the
// program drew them. Positions are the truth here, so every line is rebuilt
// from left to right as the eye sees it and then turned into reading order.

import { isMarkText, isRtl, isLtr, isDigit, isArabicDigit, unshape, mirror, isBracket, tidy } from "../text/arabic.js";
import { symbolOf } from "../text/symbols.js";

const letter = (s) => /[\p{L}]/u.test(s);

/** Text of one glyph, cleaned. Empty means "draws nothing worth reading". */
function glyphText(g) {
  let s = g.s;
  if (!s) return "";
  s = [...s].map((c) => symbolOf(c, g.font.symbolic ? g.font.name : "") ?? c).join("");
  s = unshape(s).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\ufeff\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "");
  // No single shape reads "alef lam": alef never joins what follows it. The file stores the pair backwards.
  return s.replace(/^([اأإآٱ])ل$/, "ل$1");
}

/**
 * Letters with their marks attached, in upright coordinates.
 * `turn` is the direction of the text in degrees. `drawnForward` says that the file
 * draws Arabic in reading order from left to right, which looks reversed on the page.
 */
export function clusters(page, drawnForward = false) {
  const all = [];
  for (const g of page.glyphs) {
    if (g.x < -20 || g.y < -20 || g.x > page.width + 20 || g.y > page.height + 20) continue;
    const s = glyphText(g);
    if (!s) continue;
    let turn = Math.round((g.angle * 180) / Math.PI);
    if (turn < 0) turn += 360;
    for (const right of [0, 90, 180, 270, 360]) if (Math.abs(turn - right) <= 3) turn = right % 360;
    const a = turn % 90 ? g.angle : (turn * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
    const at = g.x * cos + g.y * sin, down = -g.x * sin + g.y * cos, wide = g.dx * cos + g.dy * sin;
    all.push({
      s, x0: Math.min(at, at + wide), x1: Math.max(at, at + wide), y: down, size: g.size, turn,
      font: g.font, bold: g.font.bold || g.mode === 2, color: g.color, invisible: g.mode === 3, faint: g.faint,
      space: !s.trim(), mark: isMarkText(s), marks: "", order: all.length, raw: g.s, code: g.code, op: g.op,
    });
  }
  return attachMarks(dropDoubles(all), drawnForward);
}

/** The same letter drawn twice almost on the spot is a shadow or a fake bold. */
function dropDoubles(all) {
  const seen = new Map();
  return all.filter((c) => {
    if (c.space) return true;
    const step = Math.max(1, c.size * 0.1);
    const cx = Math.round(c.x0 / step), cy = Math.round(c.y / step);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const twin = seen.get(`${c.s}|${cx + i}|${cy + j}`);
      if (twin && Math.abs(twin.x0 - c.x0) < step && Math.abs(twin.y - c.y) < step && c.order - twin.order > 0) return false;
    }
    seen.set(`${c.s}|${cx}|${cy}`, c);
    return true;
  });
}

/**
 * Give every vowel mark to its letter.
 *
 * A mark sits between two letters, close to both. Position alone cannot tell
 * them apart, but the drawing order can: a mark follows its letter in reading
 * order. A file that draws right to left has it after the letter, a file that
 * draws left to right has it before.
 */
function attachMarks(all, drawnForward) {
  const base = (i, step) => {
    for (let j = i + step, n = 0; j >= 0 && j < all.length && n < 6; j += step) {
      if (all[j].mark) continue;
      n++;
      if (all[j].space) continue;
      return all[j].turn === all[i].turn && Math.abs(all[j].y - all[i].y) < all[i].size * 1.2 ? all[j] : null;
    }
    return null;
  };
  const away = (m, c) => (c ? Math.max(0, c.x0 - m.x0, m.x0 - c.x1) / m.size : Infinity);
  for (let i = 0; i < all.length; i++) {
    const m = all[i];
    if (!m.mark) continue;
    const before = base(i, -1), after = base(i, 1);
    const a = away(m, before), b = away(m, after);
    let host;
    if (a > 1.2 && b > 1.2) host = null;
    else if (a > b + 0.25) host = after;
    else if (b > a + 0.25) host = before;
    else {
      const rtl = [before, after].some((c) => c && [...c.s].some(isRtl));
      host = rtl && !drawnForward && before.x0 < after.x0 ? after : before;
    }
    if (host) { (host.found ||= []).push(m); m.gone = true; }
  }
  for (const c of all) {
    if (!c.found) continue;
    // Marks of one letter, in the order they are read.
    const reversed = c.found[0].order < c.order;
    const marks = c.found.map((m) => m.s.replace(/[ \u0640]/g, ""));
    c.marks = (reversed ? marks.reverse() : marks).join("");
  }
  return all.filter((c) => !c.gone);
}

/** Rows of clusters that share a baseline, from top to bottom, each from left to right. */
export function rows(all) {
  const ink = all.filter((c) => !c.space).sort((a, b) => a.y - b.y || a.x0 - b.x0);
  const out = [];
  for (const c of ink) {
    let row = out[out.length - 1];
    if (!row || c.y - row.y > 0.28 * Math.min(c.size, row.size * 1.5)) out.push((row = { y: c.y, size: c.size, items: [] }));
    row.items.push(c);
    if (row.items.length < 40) { // follow the main baseline, not a stray first glyph
      const sizes = row.items.map((i) => i.size).sort((p, q) => p - q);
      row.size = sizes[sizes.length >> 1];
      const ys = row.items.map((i) => i.y).sort((p, q) => p - q);
      row.y = ys[ys.length >> 1];
    }
  }
  raiseSmall(out);
  const spaces = all.filter((c) => c.space);
  for (const row of out) row.items.sort((a, b) => a.x0 - b.x0 || a.order - b.order);
  placeSpaces(out, spaces);
  return out.filter((r) => r.items.length);
}

/**
 * Bring back what sits just off its line: superscripts, subscripts, and letters
 * that some Arabic fonts raise a little. Each is a short run in a place that the
 * main line leaves free.
 */
function raiseSmall(list) {
  for (let i = 0; i < list.length; i++) {
    const row = list[i];
    for (const near of [list[i - 1], list[i + 1], list[i - 2], list[i + 2]]) {
      if (!near || near.items.length < 2 || !row.items.length) continue;
      const small = row.size <= near.size * 0.82;
      if (!small && row.items.length >= near.items.length) continue;
      const shift = row.y - near.y; // negative: above
      if (Math.abs(shift) > near.size * (small ? 0.6 : 0.5)) continue;
      const items = [...row.items].sort((a, b) => a.x0 - b.x0);
      const runs = [];
      for (const c of items) {
        const last = runs[runs.length - 1];
        if (last && c.x0 - last[last.length - 1].x1 < 0.4 * c.size) last.push(c);
        else runs.push([c]);
      }
      for (const run of runs) {
        if (run.length > (small ? 6 : 3)) continue;
        const x0 = run[0].x0, x1 = Math.max(...run.map((c) => c.x1)), big = near.items.filter((n) => !n.script);
        const covered = big.some((n) => Math.min(n.x1, x1) - Math.max(n.x0, x0) > 0.35 * Math.max(x1 - x0, 1));
        const beside = big.some((n) => Math.abs(x0 - n.x1) < 0.35 * near.size || Math.abs(n.x0 - x1) < 0.2 * near.size);
        if (covered || !beside) continue;
        if (small) for (const c of run) c.script = shift < 0 ? "up" : "down";
        near.items.push(...run);
        row.items = row.items.filter((c) => !run.includes(c));
      }
    }
  }
}

/** Note where the file drew a space, so that words are cut where the author cut them. */
function placeSpaces(list, spaces) {
  const ordered = list.filter((r) => r.items.length);
  for (const sp of spaces) {
    let best = null;
    // Rows are sorted, so a binary search would do; pages hold few rows.
    for (const row of ordered) {
      const d = Math.abs(row.y - sp.y);
      if (d < 0.5 * Math.max(row.size, sp.size) && (!best || d < Math.abs(best.y - sp.y))) best = row;
    }
    if (best) (best.spaces ||= []).push(sp);
  }
  for (const row of ordered) row.spaces?.sort((a, b) => a.x0 - b.x0);
}

/** Is there a word break between two neighbours (a on the left)? */
function wordBreak(a, b, spaces, drawn, least = 0.17) {
  const size = Math.min(a.size, b.size) || 1;
  const gap = b.x0 - a.x1;
  if (a.word || b.word) return true; // OCR words
  const sp = spaces?.find((s) => {
    const middle = (s.x0 + s.x1) / 2;
    return middle > a.x1 - 0.12 * size && middle < b.x0 + 0.12 * size;
  });
  if (sp) return gap > 0.06 * size;
  // Numbers written one by one along an axis or a table row stand close, but apart.
  if (a.op !== b.op && /^\d$/.test(a.s) && /^\d$/.test(b.s)) return gap > 0.09 * size;
  const arabic = [...a.s, ...b.s].some(isRtl);
  return gap > (arabic ? (drawn ? 0.28 : 0.17) : least) * size;
}

const SUPER = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const cased = (c) => {
  let s = c.s;
  // Apple stores the joined shape of "لله" as a brace; vowel marks on a brace give it away.
  if (/^[{}]$/.test(s) && c.marks.includes("\u0651")) {
    const vowels = c.marks.replace(/[^\u064b-\u0650\u0652]/g, "");
    return `لل\u0651${vowels.length > 1 ? vowels[0] : "\u064e"}ه${vowels.slice(-1)}`;
  }
  // Marks drawn over one shape for two letters: the alef of "لا" carries none, and a sukun before "أ" is the lam's.
  // No word has "لُا", so a damma there belongs to an alef written without its hamza.
  if (c.marks && /^ل[اآ]$/.test(s) && !/[\u064b-\u064d]/.test(c.marks)) return `ل${c.marks.replaceAll("\u064f", "")}${s[1]}${c.marks.includes("\u064f") ? "\u064f" : ""}`;
  if (c.marks.length > 1 && /^ل[أإٱ]$/.test(s) && c.marks.includes("\u0652")) return `ل\u0652${s[1]}${c.marks.replace("\u0652", "")}`;
  if (c.script === "up" && /^[0-9+\-−n]$/.test(s)) s = /\d/.test(s) ? SUPER[+s] : s === "+" ? "⁺" : s === "n" ? "ⁿ" : "⁻";
  return s + c.marks;
};

const UNIT = /^(?:k?g|mg|µg|mcg|[kcmµn]?m|[kmc]?m[²³23]|m?l|cc|[kmg]?b|[kmgt]b|[kmg]?w|[km]?v|m?a|[kmg]?pa|[kmg]?n|[kmg]?j|[kmg]?hz|kwh|psi|bar|rpm|°c|°f|k|cal|kcal|sar|sr|usd|aed|km\/h|m\/s|ppm|dpi|px|pt|h|min|s|sec|hr|hrs|kw|hp|tr|ton|tons|btu)$/i;

/**
 * One visual line (left to right) as text in reading order.
 * `rtl` is the direction of the paragraph.
 */
export function readLine(items, spaces, rtl, turned = true) {
  if (!items.length) return "";
  const drawn = (spaces?.length || 0) > 0;
  // Letter-spaced titles: what counts is the gap beyond the usual one.
  const gaps = items.slice(1).map((c, i) => (c.x0 - items[i].x1) / (Math.min(c.size, items[i].size) || 1)).filter((g) => g > -0.1 && g < 0.6).sort((a, b) => a - b);
  const at = (share) => gaps[Math.floor(share * (gaps.length - 1))], usual = gaps.length > 3 ? Math.max(0, at(0.5)) : 0;
  // Well-set type keeps its letters at even distances, so even a narrow space stands out.
  const least = gaps.length > 9 && at(0.7) - at(0.15) < 0.035 ? usual + 0.095 : usual + 0.17;
  // Words first: a token is a run of touching clusters of one kind.
  const tokens = [];
  let right = null;
  for (const c of items) {
    const kind = c.lead ? "R" : c.word ? kindOf(c.s) : [...c.s].some(isRtl) ? "R" : [...c.s].some(isLtr) ? "L" : isDigit(c.s[0]) ? (isArabicDigit(c.s[0]) ? "A" : "N") : "-";
    const gapped = right && wordBreak(right, c, spaces, drawn, least);
    if (gapped) tokens.push({ kind: " ", parts: [" "] });
    const last = tokens[tokens.length - 1];
    if (last && last.kind === kind && kind !== "-" && !c.word) last.parts.push(cased(c));
    else tokens.push({ kind, parts: [cased(c)], script: c.script });
    if (!right || c.x1 > right.x1 || c.x0 > right.x1) right = c;
  }
  // Drawn from left to right in reading order and mirrored since: everything reads one way, numbers too.
  if (items[0].forward) return tidy(tokens.reverse().map((t) => [...t.parts].reverse().join("")).join(""));
  return tidy(order(joinNumbers(tokens), rtl, turned).join(""));
}

const kindOf = (s) => ([...s].some(isRtl) ? "R" : [...s].some(isLtr) ? "L" : /[٠-٩]/.test(s) ? "A" : /\d/.test(s) ? "N" : "-");

/** "1,250.5", "15/03/2026" and "10:30" are one number, read left to right in every script. */
function joinNumbers(tokens) {
  const out = [];
  const digits = (t) => t && (t.kind === "N" || t.kind === "A");
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i], last = out[out.length - 1], next = tokens[i + 1];
    if (digits(last) && t.kind === "-" && /^[.,:/٫٬،]$/.test(t.parts[0]) && digits(next)) {
      last.parts.push(t.parts[0], ...next.parts);
      i++;
    } else if (digits(last) && digits(t)) last.parts.push(...t.parts); // one number in two digit styles
    else out.push(t);
  }
  return out;
}

const forward = (run) => run.map((t) => (t.kind === "R" ? [...t.parts].reverse().join("") : t.parts.join("")));

const NUMBERED = /^(?:ال)?(?:مادة|فصل|باب|بند|سؤال|شكل|جدول|صفحة|رقم|مرحلة|مستوى|وحدة|قسم|ملحق|عام|سنة)$/;

/** Visual tokens to reading order. */
function order(tokens, rtl, turned) {
  if (!rtl) {
    // Left to right, with every Arabic stretch read from its right end.
    const out = [];
    for (let i = 0; i < tokens.length; ) {
      if (tokens[i].kind !== "R") { out.push(tokens[i].parts.join("")); i++; continue; }
      let end = i;
      for (let j = i; j < tokens.length && tokens[j].kind !== "L"; j++) if (tokens[j].kind === "R") end = j;
      const run = backward(tokens.slice(i, end + 1), turned);
      // "المادة 12" in an English line is drawn as "12 المادة".
      if (NUMBERED.test(run[0]) && out[out.length - 1] === " " && /^\d+$/.test(out[out.length - 2] || "")) run.push(...out.splice(-2).reverse());
      out.push(...run);
      i = end + 1;
    }
    return out;
  }
  // Right to left, with every Latin stretch read from its left end.
  const out = [];
  for (let i = tokens.length - 1; i >= 0; ) {
    if (tokens[i].kind === "L" || latinNumber(tokens, i) || closesLatin(tokens, i)) {
      let end = i;
      const outer = tokens[i + 1]?.kind === "-" && isBracket(tokens[i + 1].parts[0]) ? mirror(tokens[i + 1].parts[0]) : null;
      for (let j = i, held = 0; j >= 0 && tokens[j].kind !== "R"; j--) {
        if (tokens[j].kind === "L") end = j;
        else if (tokens[j].kind === "A") break;
        else if (outer && tokens[j].parts[0] === outer && !held) break; // the run is what stands inside the brackets
        else if (outer && tokens[j].parts[0] === mirror(outer)) held++;
        else if (outer && tokens[j].parts[0] === outer) held--;
      }

      let run = tokens.slice(end, i + 1);
      // "30 kg" inside Arabic is drawn as "kg 30".
      if (run.length === 3 && run[0].kind === "L" && run[2].kind === "N" && UNIT.test(run[0].parts.join(""))) run = [run[2], run[1], run[0]];
      out.push(...forward(run));
      i = end - 1;
    } else {
      let end = i;
      while (end >= 0 && tokens[end].kind !== "L" && !latinNumber(tokens, end) && !closesLatin(tokens, end)) end--;
      out.push(...backward(tokens.slice(end + 1, i + 1), turned));
      i = end;
    }
  }
  return out;
}

/** A number that belongs to the Latin word on its left: "ISO 9001", "H2O", "SA03 8000 0000 6080". */
function latinNumber(tokens, i) {
  if (tokens[i].kind !== "N") return false;
  let j = i - 1;
  if (j >= 0 && tokens[j].kind === " ") {
    if (tokens[j - 1]?.kind === "L") return true;
    let groups = 1; // a long code in groups
    while (tokens[j]?.kind === " " && tokens[j - 1]?.kind === "N") { j -= 2; groups++; }
    return groups > 2 && (tokens[j]?.kind === "L" || (tokens[j]?.kind === " " && tokens[j - 1]?.kind === "L"));
  }
  while (j >= 0 && tokens[j].kind === "-" && /^[-–._/#:&+]$/.test(tokens[j].parts[0])) j--;
  if (j >= 0 && tokens[j].kind === "N") return latinNumber(tokens, j);
  return j >= 0 && tokens[j].kind === "L";
}

const PARTNER = { ")": "(", "]": "[", "}": "{" };
/** "unit (GPU)": the last bracket belongs to the Latin words, not to the Arabic after them. */
function closesLatin(tokens, i) {
  const open = tokens[i].kind === "-" && PARTNER[tokens[i].parts[0]];
  if (!open || i === 0 || !(tokens[i - 1].kind === "L" || latinNumber(tokens, i - 1))) return false;
  let before = false;
  for (let j = i - 1; j >= 0 && tokens[j].kind !== "R" && tokens[j].kind !== "A"; j--) {
    if (before) { if (tokens[j].kind === "L") return true; if (tokens[j].kind !== " ") return false; }
    else if (tokens[j].kind === "-" && tokens[j].parts[0] === open) before = true;
    else if (tokens[j].kind === "-" && tokens[j].parts[0] in PARTNER) return false;
  }
  return false;
}
/** An Arabic stretch: tokens from right to left, numbers kept as they are. */
function backward(run, turned) {
  const out = [];
  for (let i = run.length - 1; i >= 0; i--) {
    const t = run[i];
    if (t.kind === "R") out.push([...t.parts].reverse().join(""));
    else if (t.kind === "-") out.push([...t.parts].reverse().map((p) => (turned && isBracket(p) ? mirror(p) : p)).join(""));
    else out.push(t.parts.join(""));
  }
  return out;
}

/**
 * Do the brackets on this page store the shape they draw or their meaning?
 * In Arabic text the shape ")" on the right opens the bracket.
 */
export function bracketVotes(lines) {
  let shapes = 0, meanings = 0;
  for (const items of lines) {
    if (!items.some((c) => [...c.s].some(isRtl))) continue;
    // From the right, as the line is read. "b)" and "3)" stand alone and say nothing.
    const list = [...items].reverse();
    const seen = [];
    list.forEach((c, i) => {
      if (!/^[()[\]«»]$/.test(c.s)) return;
      const one = list[i - 1], two = list[i - 2];
      if (one && /^[\p{L}\d]$/u.test(one.s) && (!two || !/^[\p{L}\d]/u.test(two.s) || two.x0 - one.x1 > 0.12 * c.size)) return;
      seen.push([c.s, i]);
    });
    for (let k = 1; k < seen.length; k++) {
      const [a, i] = seen[k - 1], [b, j] = seen[k];
      if (j - i < 2) continue;
      if (/[)\]»]/.test(a) && /[([«]/.test(b)) { shapes++; k++; }
      else if (/[([«]/.test(a) && /[)\]»]/.test(b)) { meanings++; k++; }
    }
  }
  return shapes - meanings;
}
export const bracketsAreShapes = (lines) => bracketVotes(lines) >= 0;
export { letter };
