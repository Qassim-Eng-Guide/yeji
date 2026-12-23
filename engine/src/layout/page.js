// One page: from positioned letters to blocks in reading order.

import { clusters, rows, readLine, bracketsAreShapes } from "../pdf/lines.js";
import { isRtl, isLtr, fixBrackets, fixPercent, latinDigits, LIST_ITEM, OPTION } from "../text/arabic.js";
import { pageRules, findGrids } from "./grid.js";
import { inside, area, median, overlap, union } from "./geometry.js";
import { ownerOf, gridOf } from "./columns.js";

const SPLIT = 1.0; // a gap this wide, in letter heights, may separate columns

const letters = (items) => {
  let rtl = 0, ltr = 0;
  for (const c of items) for (const ch of c.s) { if (isRtl(ch)) rtl++; else if (isLtr(ch)) ltr++; }
  return { rtl, ltr };
};
/** In an Arabic setting a short line such as "c) الـ tailstock" is Arabic, though most of its letters are Latin. */
const isRtlText = ({ rtl, ltr }, fallback) => (rtl + ltr === 0 ? fallback : rtl >= ltr * (fallback && ltr < 24 ? 0.1 : 0.4) && rtl > 0);

/** Turn drawn lines and boxes with the text when the whole page is sideways. */
function turnPage(page, turn) {
  if (!turn) return { ...page, frame: { x0: 0, y0: 0, x1: page.width, y1: page.height } };
  const a = (turn * Math.PI) / 180, cos = Math.round(Math.cos(a)), sin = Math.round(Math.sin(a));
  const box = (b) => {
    const p = [[b.x0, b.y0], [b.x1, b.y1]].map(([x, y]) => [x * cos + y * sin, -x * sin + y * cos]);
    return { ...b, x0: Math.min(p[0][0], p[1][0]), x1: Math.max(p[0][0], p[1][0]), y0: Math.min(p[0][1], p[1][1]), y1: Math.max(p[0][1], p[1][1]) };
  };
  const rules = page.rules.map((r) => {
    const b = box(r.h ? { x0: r.from, x1: r.to, y0: r.at, y1: r.at } : { x0: r.at, x1: r.at, y0: r.from, y1: r.to });
    const h = sin ? !r.h : r.h;
    return { ...r, h, at: h ? b.y0 : b.x0, from: h ? b.x0 : b.y0, to: h ? b.x1 : b.y1 };
  });
  return { ...page, rules, boxes: page.boxes.map(box), images: page.images.map(box), frame: box({ x0: 0, y0: 0, x1: page.width, y1: page.height }) };
}

const ALPHABETS = ["abcdefgh", "أبجده", "أبتثج"];
/**
 * Where answer choices begin in a row, "a) … b) … c) …", however close they stand: each reads
 * for itself. The letters must follow one another with words in between; with full stops they
 * must run from the first letter to the third, because names have initials too.
 */
function choicesIn({ items }, exam) {
  if (items.length < 8 || items.length > 400 || items[0].word) return null;
  const gap = (i, j) => (items[i] && items[j] ? (items[j].x0 - items[i].x1) / (Math.min(items[i].size, items[j].size) || 1) : Infinity);
  for (const rtl of [true, false]) {
    const inner = rtl ? -1 : 1, found = [];
    items.forEach((c, i) => {
      const stop = items[i + inner];
      if (!/^[أ-يA-Ha-h]$/.test(c.s) || !stop || !/^[().\-–]$/.test(stop.s)) return;
      const between = (a, b) => gap(Math.min(a, b), Math.max(a, b));
      if (between(i, i + inner) < 0.3 && between(i - inner, i) > 0.2 && between(i + inner, i + 2 * inner) > 0.08) found.push({ i, letter: c.s.toLowerCase(), firm: /[()]/.test(stop.s), apart: between(i - inner, i) > 0.6 });
    });
    if (rtl) found.reverse();
    const starts = new Set();
    for (const alphabet of ALPHABETS) for (let k = 0; k < found.length; k++) {
      const first = alphabet.indexOf(found[k].letter), { firm } = found[k];
      let n = 1;
      while (first >= 0 && found[k + n]?.firm === firm && alphabet[first + n] === found[k + n].letter && Math.abs(found[k + n].i - found[k + n - 1].i) > 3) n++;
      if (firm || (exam && found.slice(k, k + n).every((f) => f.apart)) ? n > 1 : n > 2 && !first) for (let j = 0; j < n; j++) starts.add(found[k + j].i);
    }
    if (starts.size > 1) return { rtl, starts };
  }
  return null;
}

/** Pieces of a row that no gap, drawn line, panel edge or answer choice cuts. */
function segments(row, walls, exam) {
  const out = [], choices = choicesIn(row, exam);
  let run = [], right = null;
  if (choices) row.choices = choices.rtl ? "rtl" : "ltr";
  const flush = () => {
    if (run.length) out.push({ ...segment(run, row), starts: !!choices && choices.starts.has(row.items.indexOf(choices.rtl ? run[run.length - 1] : run[0])) });
    run = []; right = null;
  };
  row.items.forEach((c, i) => {
    if (choices && (choices.rtl ? choices.starts.has(i - 1) : choices.starts.has(i))) flush();
    if (right) {
      const gap = c.x0 - right.x1, size = Math.min(c.size, right.size);
      const wall = gap > -1 && walls.some((w) => w.at > right.x1 - 1.5 && w.at < c.x0 + 1.5 && w.from < row.y - 0.3 * size && w.to > row.y - 0.4 * size);
      if (gap > (c.word ? 1.7 : size > 16 ? 0.62 : SPLIT) * size || wall) flush();
    }
    run.push(c);
    if (!right || c.x1 > right.x1) right = c;
  });
  flush();
  return out;
}

function segment(items, row) {
  const x0 = Math.min(...items.map((c) => c.x0)), x1 = Math.max(...items.map((c) => c.x1));
  const size = median(items.map((c) => c.size));
  return {
    kind: "text", items, row, size, x0, x1, y: row.y, y0: row.y - 0.8 * size, y1: row.y + 0.25 * size,
    spaces: row.spaces?.filter((s) => s.x1 > x0 - size && s.x0 < x1 + size) || [],
    bold: items.filter((c) => c.bold).length > items.length * 0.6, chars: items.reduce((n, c) => n + c.s.length, 0),
  };
}

const numeral = (s) => { const d = latinDigits(s).match(/\d+/); return d ? +d[0] : null; };

/** Put list numbers and bullets back on the text they introduce, however far apart they stand. */
function joinMarkers(segs, rtl) {
  const label = (n) => n.items.map((c) => c.s).join("").trim();
  const pairs = [];
  for (const row of toRows(segs)) {
    row.sort((a, b) => a.x0 - b.x0);
    row.forEach((m, i) => {
      if (!MARKER.test(label(m))) return;
      for (const [host, outer] of [[row[i - 1], i === row.length - 1], [row[i + 1], i === 0]]) {
        if (!host || MARKER.test(label(host)) || /^[\d٠-٩.,%٫٬/\s-]+$/.test(label(host))) continue;
        const right = host === row[i - 1]; // the marker stands to the right of its text
        if (isRtlText(letters(host.items), rtl) !== right) continue;
        pairs.push({ m, host, outer: outer && row.length === 2, gap: right ? m.x0 - host.x1 : host.x0 - m.x1, value: numeral(label(m)) });
      }
    });
  }
  // A column of rising numbers is a numbering, whatever the distance.
  const rising = (p) => {
    const same = pairs.filter((q) => q.outer && Math.abs(q.m.x1 - p.m.x1) < 6 && q.value !== null);
    return same.length >= 3 && same.every((q, i) => !i || q.value === same[i - 1].value + 1);
  };
  const gone = new Set();
  for (const p of pairs) {
    if (gone.has(p.m) || gone.has(p.host)) continue;
    if (p.gap > 3.2 * p.host.size && !(p.outer && rising(p))) continue;
    const { host, m } = p;
    host.items = [...host.items, ...m.items].sort((a, b) => a.x0 - b.x0);
    host.spaces = [...host.spaces, ...m.spaces];
    host.x0 = Math.min(host.x0, m.x0); host.x1 = Math.max(host.x1, m.x1);
    host.chars += m.chars;
    host.led = true;
    host.starts ||= m.starts;
    gone.add(m);
  }
  return segs.filter((n) => !gone.has(n));
}

/** Read one line whose pieces may stand far apart. */
function lineText(line, rtl, ctx) {
  const groups = [];
  let right = null;
  for (const c of line.items) {
    if (right && c.x0 - right.x1 > 2.6 * Math.min(c.size, right.size) && !line.tight) groups.push([]);
    if (!groups.length) groups.push([]);
    groups[groups.length - 1].push(c);
    if (!right || c.x1 > right.x1) right = c;
  }
  const parts = groups.map((g) => readLine(g, line.spaces, line.settled ? rtl : isRtlText(letters(g), rtl), ctx.turned)).filter(Boolean);
  if (rtl) parts.reverse();
  // In a scan the full stop after a Latin word sticks to the front of that word.
  if (ctx.ocr && rtl) parts.forEach((t, i) => { parts[i] = t.replace(/^\.(\d{1,3})(?=\s)/, "$1.").replace(/(^|\s)([.,:;،؛])([A-Za-z][A-Za-z\d '’-]*?)(?=\s*$|\s+[\u0600-\u06ff])/g, (_, a, stop, word) => `${a}${word}${stop === "," ? "،" : stop}`); });
  // A list number set apart from its text is still one line.
  if (parts.length > 1 && (line.led || parts[0].length <= 4 || LIST_ITEM.test(parts[0] + " "))) parts.splice(0, 2, `${parts[0]} ${parts[1]}`);
  return parts.join(" | ");
}

const clean = (text) => fixPercent(fixBrackets(text.replace(/(?:[.…·•_ـ]\s?){5,}/g, " … ").replace(/ {2,}/g, " ").trim()));

/** Lines of one column to paragraphs. */
function paragraphs(lines, ctx) {
  if (!lines.length) return [];
  const main = isRtlText(letters(lines.flatMap((l) => l.items)), ctx.rtl);
  const x0 = Math.min(...lines.map((l) => l.x0)), x1 = Math.max(...lines.map((l) => l.x1));
  const steps = lines.slice(1).map((l, i) => (Math.abs(l.size - lines[i].size) < ctx.slack * l.size ? l.y - lines[i].y : 0)).filter((d) => d > 0);
  const usual = steps.length > 2 ? steps.sort((a, b) => a - b)[Math.floor(steps.length * 0.4)] : 0;
  const out = [];
  let block = null, previous = null, rtl = main;
  for (const line of lines) {
    line.count = letters(line.items);
    // A paragraph that opens in Latin at the left edge reads left to right to its end, Arabic lines included.
    const latin = line.count.ltr > 12 && !line.count.rtl && line.x0 - x0 < 1.5 * line.size;
    const goesOn = block && rtl !== main && line.x0 - previous.x0 < 1.5 * line.size && x1 - previous.x1 < 0.25 * (x1 - x0) && line.y - previous.y < 2 * line.size;
    rtl = latin ? false : goesOn ? rtl : main;
    line.settled = rtl !== main;
    line.text = lineText(line, rtl, ctx);
    if (!line.text) continue;
    const size = line.size;
    let fresh = !block;
    if (block) {
      const p = previous, step = line.y - p.y;
      const free = rtl ? p.x0 - x0 : x1 - p.x1; // room left at the end of the line before
      const first = line.text.split(" ")[0].length * size * 0.5 + 0.5 * size;
      const indent = rtl ? p.x1 - line.x1 : line.x0 - p.x0;
      fresh =
        Math.abs(size - p.size) > ctx.slack * Math.max(size, p.size) ||
        step > Math.max(1.4 * Math.min(usual || ctx.leading * size, 1.3 * ctx.leading * size), 1.25 * size) ||
        step < -0.5 * size || overlap(p.x0, p.x1, line.x0, line.x1) < 0 ||
        LIST_ITEM.test(line.text) || OPTION.test(line.text) ||
        (line.x0 - x0 > 3 * size && x1 - p.x1 > 3 * size && x1 - line.x1 < size && p.x0 - x0 < size && !line.settled) || // from one edge to the other
        (line.bold !== p.bold && (p.bold || free > first)) ||
        free > first + 0.06 * (x1 - x0) ||
        (indent > 1.1 * size && !block.item && block.lines.length > 1 && indent < 0.35 * (x1 - x0)) ||
        line.text.includes(" | ") || p.text.includes(" | ");
    }
    if (fresh) out.push((block = { kind: "text", lines: [], item: LIST_ITEM.test(line.text) || OPTION.test(line.text), rtl }));
    block.lines.push(line);
    previous = line;
  }
  for (const b of out) {
    b.text = clean(b.lines.map((l) => l.text).reduce((t, l) => (/[a-z]-$/.test(t) && /^[a-z]/.test(l) ? t.slice(0, -1) + l : `${t} ${l}`)));
    b.size = median(b.lines.flatMap((l) => l.items.map((c) => c.size)));
    b.bold = b.lines.every((l) => l.bold);
    Object.assign(b, union(b.lines));
    b.count = b.lines.length;
    b.parts = b.lines.map((l) => ({ text: l.text, x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y1, ...(ctx.ocr && { words: l.items.map((c) => [c.s, c.x0, c.x1]) }) }));
    b.middle = b.lines.every((l) => Math.abs((l.x0 + l.x1) / 2 - (ctx.frame.x0 + ctx.frame.x1) / 2) < 0.03 * (ctx.frame.x1 - ctx.frame.x0));
    delete b.lines;
  }
  return out;
}

/** Segments on one baseline become one line; answer choices stay apart, in reading order. */
function toLines(segs) {
  const out = [], place = (a, b) => (a.row === b.row && a.row.choices === "rtl" ? b.x1 - a.x1 : a.y - b.y || a.x0 - b.x0);
  for (const s of [...segs].sort(place)) {
    const last = out[out.length - 1];
    if (last && !s.starts && Math.abs(last.y - s.y) < 0.3 * Math.min(last.size, s.size) && overlap(last.x0, last.x1, s.x0, s.x1) < s.size) {
      last.items = [...last.items, ...s.items].sort((a, b) => a.x0 - b.x0);
      last.spaces = [...new Set([...last.spaces, ...s.spaces])].sort((a, b) => a.x0 - b.x0);
      last.x0 = Math.min(last.x0, s.x0); last.x1 = Math.max(last.x1, s.x1);
      last.y0 = Math.min(last.y0, s.y0); last.y1 = Math.max(last.y1, s.y1);
      if (s.chars > last.chars) { last.size = s.size; last.bold = s.bold; }
      last.chars += s.chars;
    } else out.push({ ...s });
  }
  return out;
}

/** Text of a table cell. */
function cellText(items, ctx, spaces) {
  if (!items.length) return "";
  const list = rowsOf(items, spaces).flatMap((r) => segments(r, []));
  return paragraphs(toLines(list), ctx).map((p) => p.text).join("<br>");
}
const rowsOf = (items, spaces) => rows([...items, ...spaces]);

// ---- tables with drawn lines ---------------------------------------------------------

function drawnTables(grids, items, spaces, ctx) {
  const tables = [], frames = [];
  const taken = new Set();
  for (const g of grids) {
    if (tables.some((t) => inside(g, t, 4))) continue;
    const mine = items.filter((c) => !taken.has(c) && (c.x0 + c.x1) / 2 > g.x0 - 1 && (c.x0 + c.x1) / 2 < g.x1 + 1 && c.y - 0.3 * c.size > g.y0 - 1 && c.y - 0.3 * c.size < g.y1 + 1);
    if (!mine.length) continue;
    const at = (list, v) => { let i = 0; while (i < list.length - 2 && v >= list[i + 1]) i++; return i; };
    const owner = new Map();
    for (const cell of g.cells) for (let r = cell.r0; r <= cell.r1; r++) for (let c = cell.c0; c <= cell.c1; c++) owner.set(r * g.columns + c, cell);
    for (const cell of g.cells) { cell.items = []; cell.spaces = []; }
    for (const c of mine) owner.get(at(g.ys, c.y - 0.3 * c.size) * g.columns + at(g.xs, (c.x0 + c.x1) / 2))?.items.push(c);
    const filled = g.cells.filter((c) => c.items.length);
    const lines = (cell) => new Set(cell.items.map((c) => Math.round(c.y / (0.6 * c.size)))).size;
    const longest = Math.max(...filled.map(lines));
    const real = g.rows >= 2 && g.columns >= 2 && filled.length >= 3 && new Set(filled.map((c) => c.r0)).size >= 2 && new Set(filled.map((c) => c.c0)).size >= 2;
    const covered = filled.reduce((n, c) => n + (c.r1 - c.r0 + 1) * (c.c1 - c.c0 + 1), 0);
    const drawing = filled.length < 4 ? mine.length < 12 : filled.length < 9 && (mine.length < 2.2 * filled.length || covered > 5 * filled.length);
    const crowded = filled.some((c) => c.items.length > mine.length * 0.72 && lines(c) > 6);
    const sparse = filled.length < g.cells.length * 0.12 && g.cells.length > 12;
    const options = filled.filter((c) => OPTION.test(c.items.length < 400 ? firstText(c.items) : "")).length;
    if (real && options >= 0.35 * filled.length && options > 1) continue; // answer choices read better as lines
    if (!real || crowded || sparse || drawing || (g.strong < 0.35 && !regular(g, filled)) || (g.rows <= 2 && longest > 9) || crossing(mine, g) > 0.08) {
      // Lines used for layout: each cell is a panel of its own.
      if (g.strong < 0.35) continue;
      if (g.rows * g.columns > 1 && g.cells.length <= 60) for (const c of filled) frames.push({ x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1 });
      else frames.push({ x0: g.x0, y0: g.y0, x1: g.x1, y1: g.y1 });
      continue;
    }
    for (const s of spaces) if (s.x0 > g.x0 && s.x1 < g.x1 && s.y > g.y0 && s.y < g.y1 + s.size) owner.get(at(g.ys, s.y - 0.3 * s.size) * g.columns + at(g.xs, (s.x0 + s.x1) / 2))?.spaces.push(s);
    const rtl = isRtlText(letters(mine), ctx.rtl);
    const grid = Array.from({ length: g.rows }, () => Array(g.columns).fill(""));
    for (const cell of filled) {
      const text = cellText(cell.items, { ...ctx, rtl }, cell.spaces);
      // A cell that spans rows belongs to each of them.
      const spans = text.length <= 60 && cell.r1 - cell.r0 < 8;
      for (let r = cell.r0; r <= (spans ? cell.r1 : cell.r0); r++) grid[r][rtl ? cell.c1 : cell.c0] = text;
    }
    const kept = trimGrid(rtl ? grid.map((r) => r.reverse()) : grid), parts = grid.flatMap((r, i) => (r.some(Boolean) ? [{ x0: g.x0, x1: g.x1, y0: g.ys[i], y1: g.ys[i + 1] }] : []));
    if (!kept.length) continue;
    mine.forEach((c) => taken.add(c));
    tables.push({ kind: "table", rows: kept, parts, rtl, size: median(mine.map((c) => c.size)), x0: g.x0, y0: g.y0, x1: g.x1, y1: g.y1 });
  }
  return { tables, frames, taken };
}

/** The start of a cell's text, as read. */
function firstText(items) {
  const top = rows(items)[0]?.items || [];
  const rtl = isRtlText(letters(top), true);
  return (rtl ? [...top].reverse() : top).slice(0, 4).map((c) => c.s).join("").replace(/^([أ-يA-Ha-h])[()]/u, "$1) ") + " ";
}

/** Coloured boxes alone make a table only when they tile it evenly. */
function regular(g, filled) {
  if (g.rows < 3 || filled.length < 0.6 * g.cells.length) return false;
  if (g.xs.some((x, i) => i && x - g.xs[i - 1] < 9) || g.ys.some((y, i) => i && y - g.ys[i - 1] < 7)) return false;
  const shape = new Map();
  for (let r = 0; r < g.rows; r++) {
    const key = g.cells.filter((c) => c.r0 <= r && c.r1 >= r).map((c) => `${c.c0}-${c.c1}`).sort().join();
    shape.set(key, (shape.get(key) || 0) + 1);
  }
  return Math.max(...shape.values()) >= 0.7 * g.rows;
}

/** Share of neighbouring letters that a grid line would cut apart. */
function crossing(items, g) {
  let cut = 0, all = 0;
  for (const row of rows(items)) {
    for (let i = 1; i < row.items.length; i++) {
      const a = row.items[i - 1], b = row.items[i];
      if (b.x0 - a.x1 > 0.25 * a.size) continue;
      all++;
      const mid = (a.x1 + b.x0) / 2;
      const cell = (x, y) => g.cells.find((c) => x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1);
      if (g.xs.some((x) => Math.abs(x - mid) < 0.15 * a.size) && cell((a.x0 + a.x1) / 2, row.y - 0.3 * a.size) !== cell((b.x0 + b.x1) / 2, row.y - 0.3 * a.size)) cut++;
    }
  }
  return all ? cut / all : 0;
}

/** Drop empty rows and columns. */
function trimGrid(grid) {
  const some = grid[0].map((_, c) => grid.some((r) => r[c]));
  return grid.map((r) => r.filter((_, c) => some[c])).filter((r) => r.some(Boolean));
}

// ---- reading order -------------------------------------------------------------------

/**
 * Rows of nodes that overlap vertically. Two lines beside each other also share a
 * row when they are closer than lines of one text ever are: they belong to columns.
 */
function strips(nodes, leading = 1.5) {
  const out = [];
  for (const n of [...nodes].sort((a, b) => a.y0 - b.y0)) {
    const last = out[out.length - 1];
    const slack = Math.max(0, 0.8 * leading - 1.05) * (n.size || 0);
    const apart = last && n.kind === "text" && n.y0 < last.y1 + slack
      && last.nodes.every((m) => m.y1 < n.y0 - slack || (m.kind === "text" && overlap(m.x0, m.x1, n.x0, n.x1) < 0));
    if (last && (apart || n.y0 < last.y1 - 0.25 * Math.min(n.y1 - n.y0, 12))) { last.nodes.push(n); last.y1 = Math.max(last.y1, n.y1); }
    else out.push({ nodes: [n], y0: n.y0, y1: n.y1 });
  }
  return out;
}

const letterOf = (n) => (n.kind === "text" ? /[أ-يA-Ha-h]/u.exec(OPTION.exec(firstText(n.items))?.[0] || "")?.[0].toLowerCase() : null);
const ORDER = "أبجدهوabcdefgh";

/** A choice that takes several lines leaves its neighbours lower down; they still share one row. */
function joinChoices(bands) {
  const out = [], rank = (list) => list.filter(Boolean).map((c) => ORDER.indexOf(c));
  const onlyText = (b) => b?.nodes.every((n) => n.kind === "text");
  for (let i = 0; i < bands.length; i++) {
    const b = bands[i], last = out[out.length - 1], mine = b.nodes.map(letterOf), before = last?.nodes.map(letterOf) || [];
    if (last && before.some(Boolean) && onlyText(b) && b.y0 - last.y1 < 0.6 * (b.nodes[0].size || 10)) {
      const under = (n) => last.nodes.some((m, k) => (before[k] || last.joined) && overlap(m.x0, m.x1, n.x0, n.x1) > 0);
      const loose = b.nodes.filter((n, k) => !mine[k]), marked = b.nodes.filter((n, k) => mine[k]);
      const swapped = marked.length && Math.min(...rank(mine)) < Math.max(...rank(before));
      const fits = marked.every((n) => !under(n)) && !mine.some((c) => c && before.includes(c)) && loose.every(under);
      // More of the same choice, with its neighbours still to come.
      const next = bands[i + 1], later = !marked.length && onlyText(next) ? rank(next.nodes.map(letterOf)) : [];
      const waits = later.length > 0 && Math.min(...later) < Math.max(...rank(before)) && !next.nodes.map(letterOf).some((c) => c && before.includes(c));
      if (fits && (swapped || (marked.length && loose.length) || (last.joined && loose.length) || waits)) {
        last.nodes.push(...b.nodes);
        last.y1 = Math.max(last.y1, b.y1);
        last.joined = true;
        continue;
      }
    }
    out.push({ ...b, nodes: [...b.nodes] });
  }
  return out;
}

/** x-ranges that hold no node. */
function free(nodes, x0, x1) {
  const out = [];
  let at = x0;
  for (const n of [...nodes].sort((a, b) => a.x0 - b.x0)) {
    if (n.x0 > at) out.push([at, n.x0]);
    at = Math.max(at, n.x1);
  }
  if (x1 > at) out.push([at, x1]);
  return out;
}
const common = (a, b, least) => a.flatMap(([p, q]) => b.map(([r, s]) => [Math.max(p, r), Math.min(q, s)])).filter(([p, q]) => q - p >= least);

function columnsOf(nodes, gutters) {
  const cuts = gutters.map(([a, b]) => (a + b) / 2).sort((a, b) => a - b);
  const out = Array.from({ length: cuts.length + 1 }, () => []);
  for (const n of nodes) out[cuts.filter((c) => c < (n.x0 + n.x1) / 2).length].push(n);
  return out.filter((c) => c.length);
}

export const MARKER = /^(?:[•●○▪◦■□➢➤✓✔❖◆*–-]|\(?(?:\d{1,3}|[٠-٩]{1,3}|[أ-ي]|[A-Za-z])[.)\-–(]?|[.)\-–(]?(?:\d{1,3}|[٠-٩]{1,3}|[أ-ي]|[A-Za-z])\)?)$/u;

/**
 * Cut a region into bands of plain text and stretches of columns.
 *
 * Every stretch of rows that keeps a gutter open is a candidate. A stretch earns
 * points for rows with text on both sides of its gutters and loses them for rows
 * that stand alone or have gaps elsewhere. The best set of stretches wins, so a
 * title above a table or a line under two columns stays out of them.
 */
function partition(bands, x0, x1, room) {
  const n = bands.length;
  const gaps = bands.map((b) => {
    const least = b.nodes.length > 1 && b.nodes.every((m) => m.kind !== "text") ? 1.5 : room; // panels may stand close
    return { all: free(b.nodes, x0, x1).filter(([p, q]) => q - p >= least), least };
  });
  const inner = (i) => gaps[i].all.filter(([p, q]) => p > x0 && q < x1);
  // Cutting through running text or an even list costs: the next row goes on where this one stopped.
  const follows = (m, k) => m.kind === "text" && k.kind === "text" && Math.abs(m.size - k.size) < 0.1 * m.size && m.bold === k.bold && (Math.abs(m.x1 - k.x1) < m.size || Math.abs(m.x0 - k.x0) < m.size);
  const cut = bands.map((b, i) => {
    if (i + 1 === n || bands[i + 1].nodes.filter((k) => k.kind === "text" && OPTION.test(firstText(k.items))).length > 1) return 0;
    const before = bands.slice(Math.max(0, i - 3), i + 1).flatMap((x) => x.nodes);
    const goesOn = bands[i + 1].nodes.some((k) => {
      const column = before.filter((m) => m.y < k.y && follows(m, k)).sort((p, q) => q.y - p.y);
      if (!column.length) return false;
      const step = k.y - column[0].y;
      return step < 1.9 * k.size || (column[1] && step < 1.12 * (column[0].y - column[1].y));
    });
    return goesOn ? 2.5 : 0;
  });
  const best = [{ score: 0 }];
  for (let end = 1; end <= n; end++) {
    const alone = bands[end - 1].nodes.length;
    let top = { score: best[end - 1].score - (alone > 1 ? 0.8 * (alone - 1) : 0), from: end - 1 };
    let gutters = gaps[end - 1].all, nodes = [];
    for (let start = end - 1; start >= 0 && end - start < 200; start--) {
      if (start < end - 1) gutters = common(gutters, gaps[start].all, Math.min(gaps[start].least, room));
      if (!gutters.length) break;
      nodes = nodes.concat(bands[start].nodes);
      const real = gutters.filter(([p, q]) => nodes.some((m) => m.x1 <= p + 1) && nodes.some((m) => m.x0 >= q - 1));
      if (!real.length) continue;
      const cuts = real.map(([p, q]) => (p + q) / 2).sort((p, q) => p - q);
      let score = -1;
      for (let i = start; i < end; i++) {
        const count = Array(cuts.length + 1).fill(0);
        for (const m of bands[i].nodes) count[cuts.filter((c) => c < (m.x0 + m.x1) / 2).length]++;
        const pairs = count.sort((p, q) => q - p)[1];
        const misfit = inner(i).filter(([p, q]) => !real.some(([r, t]) => Math.min(q, t) - Math.max(p, r) > 0.5 * Math.min(q - p, t - r))).length;
        score += pairs ? 2 * pairs + 0.5 * (count.filter(Boolean).length - 2) : i > start && cut[i - 1] ? -0.05 : -0.9; // the longer column runs on
        score -= 1.5 * misfit;
      }
      score -= (start > 0 ? cut[start - 1] : 0) + (end < n ? cut[end - 1] : 0);
      if (best[start].score + score > top.score) top = { score: best[start].score + score, from: start, gutters: real };
    }
    best.push(top);
  }
  const out = [];
  for (let end = n; end > 0; end = best[end].from) {
    const list = bands.slice(best[end].from, end).flatMap((b) => b.nodes);
    out.unshift({ nodes: list, gutters: best[end].gutters });
  }
  return out;
}

/** Nodes of one region, in reading order, as blocks. */
function flow(nodes, ctx, depth = 0) {
  if (!nodes.length) return [];
  const { x0, x1 } = union(nodes);
  const room = Math.max(6, 0.75 * (median(nodes.filter((n) => n.size).map((n) => n.size)) || 10));
  const out = [];
  let plain = [];
  const flush = () => { if (plain.length) out.push(...column(plain, ctx, depth)); plain = []; };
  for (const part of partition(joinChoices(strips(nodes, ctx.leading)), x0, x1, room)) {
    const parts = part.gutters && divide(part, ctx, depth);
    if (parts) { flush(); out.push(...parts); }
    else plain.push(...part.nodes);
  }
  flush();
  return out;
}

/** Lines on two sharp edges, the long ones pushed in: an index or a list of references, not cells. */
function hanging(texts, rtl) {
  const size = median(texts.map((n) => n.size)), edges = texts.map((n) => (rtl ? -n.x1 : n.x0)), first = Math.min(...edges);
  const pushed = edges.filter((x) => x - first > 0.6 * size && x - first < 3.5 * size), level = median(pushed);
  const near = (list, at) => list.filter((x) => Math.abs(x - at) < 0.15 * size).length, out = near(edges, first), inside = near(pushed, level);
  return texts.length > 7 && out >= 0.25 * texts.length && inside >= 0.15 * texts.length && out + inside >= 0.75 * texts.length;
}

/** A stretch with gutters: a table without lines, side-by-side columns, or just spaced lines (null). */
function divide({ nodes, gutters }, ctx, depth) {
  let cols = columnsOf(nodes, gutters);
  if (cols.length < 2) return null;
  const texts = nodes.filter((n) => n.kind === "text");
  const onlyText = texts.length === nodes.length;
  const label = (n) => n.items.map((c) => c.s).join("");
  const rtl = isRtlText(letters(texts.flatMap((n) => n.items)), ctx.rtl);
  // Bullets and numbers belong to the text beside them; they are not a column.
  for (let i = 0; i < cols.length && cols.length > 1; ) {
    const lone = cols[i].every((n) => n.kind === "text" && MARKER.test(label(n).trim()));
    const next = rtl ? i - 1 : i + 1;
    if (lone && cols[next]?.every((n) => n.kind === "text") && !cols[next].every((n) => MARKER.test(label(n).trim()) || /^[\d٠-٩.,%٫٬\s]+$/.test(label(n)))) {
      cols[next].push(...cols[i]);
      cols.splice(i, 1);
      if (rtl) i = 0;
    } else i++;
  }
  if (cols.length < 2) return null;
  const options = texts.filter((n) => OPTION.test(firstText(n.items))).length;
  // The lines of an exam run across the page, however far apart its options stand; only questions stand side by side.
  if (ctx.exam && onlyText) {
    const count = (sign) => cols.filter((c) => c.some((n) => sign.test(latinDigits(firstText(n.items))))).length;
    if (count(/^[-–—(]?\s*\d{1,3}\s?[-–—.):/]/) > 1) return depth > 12 ? null : (rtl ? cols.reverse() : cols).flatMap((c) => flow(c, ctx, depth + 1));
    if (texts.some((n) => n.starts) || count(CHOICE)) return null;
  }
  if (onlyText && options > 1 && options >= 0.3 * texts.length) return choices(texts, cols, rtl, { ...ctx, rtl });
  if (onlyText) {
    const lines = toRows(texts);
    if (lines.length < 2) return null;
    const place = new Map();
    cols.forEach((c, i) => c.forEach((n) => place.set(n, i)));
    const used = lines.map((l) => new Set(l.map((n) => place.get(n))).size);
    const shared = used.filter((n) => n > 1).length / lines.length;
    const info = cols.map((c) => {
      const w = Math.max(...c.map((n) => n.x1)) - Math.min(...c.map((n) => n.x0));
      return { n: c.length, chars: c.reduce((t, n) => t + n.chars, 0) / c.length, full: c.filter((n) => n.x1 - n.x0 > 0.75 * w).length / c.length };
    });
    const prose = info.filter((c, i) => (c.chars > 24 && c.full > 0.45 && c.n > 2) || (c.chars > 15 && c.full > 0.72 && c.n > 6) || (c.chars > 12 && hanging(cols[i], rtl))).length;
    const sizes = lines.map((l) => median(l.map((n) => n.size)));
    const fill = used.reduce((a, b) => a + b, 0) / (lines.length * cols.length);
    if (cols.length > 3 && fill < 0.5) return null; // labels of a drawing
    const cards = Math.max(...sizes) > 1.35 * Math.min(...sizes) && lines.length <= 6 && fill > 0.7;
    if (!cards && shared >= 0.5 && prose < Math.min(2, cols.length)) {
      if (cols.length === 2 && lines.length < 3 && shared < 1) return null;
      // Cells that never line up are labels of a drawing, not a table.
      if (cols.length > 2 && fill < (lines.length < 3 ? 0.8 : 0.6)) return null;
      return [openTable(lines, cols, ctx)];
    }
    if (lines.length < 3 && !cards) return null;
    // One wide gap in one line of a text is not a column.
    if (!cards && shared < 0.5 && info.filter((c) => c.n < 2).length === cols.length - 1 && Math.max(...texts.map((n) => n.size)) < 1.6 * Math.min(...texts.map((n) => n.size))) return null;
    if (!cards && !prose && shared < 0.5 && cols.length > 2) return null;
  }
  if (depth > 12) return null;
  // A grid of panels is read row by row.
  const grid = strips(nodes);
  if (!onlyText && grid.length > 1 && nodes.every((n) => n.kind !== "text") && grid.every((g) => Math.max(...g.nodes.map((n) => n.y0)) - Math.min(...g.nodes.map((n) => n.y0)) < 8)) {
    return grid.flatMap((g) => [...g.nodes].sort((a, b) => (rtl ? b.x0 - a.x0 : a.x0 - b.x0)).flatMap((n) => column([n], ctx, depth + 1)));
  }
  if (rtl) cols = cols.reverse();
  return cols.flatMap((c) => card(flow(c, ctx, depth + 1)));
}

/** A big number over its label reads better as one line. */
function card(blocks) {
  const small = blocks.length > 1 && blocks.length <= 4 && blocks.every((b) => b.kind === "text" && b.text.length < 60 && !b.text.includes(" | "));
  const sizes = blocks.map((b) => b.size);
  if (!small || Math.max(...sizes) < 1.3 * Math.min(...sizes) || !/^[\d٠-٩$€+\-–(]/.test(blocks[0].text)) return blocks;
  const [first, ...rest] = blocks.map((b) => b.text);
  const wrapped = rest.reduce((list, t) => { if (list.length && /\([^)]*$/.test(list[list.length - 1])) list[list.length - 1] += ` ${t}`; else list.push(t); return list; }, []);
  return [{ ...blocks[0], parts: blocks.flatMap((b) => b.parts || []), text: clean(`${first} ${wrapped.join(" — ")}`), size: Math.min(...sizes), bold: false, count: 1, ...union(blocks) }];
}

/** Answer choices set side by side: one line each, in the order of their letters. */
function choices(texts, cols, rtl, ctx) {
  const place = new Map();
  cols.forEach((c, i) => c.forEach((n) => place.set(n, i)));
  const out = [];
  let cells = new Map();
  const flush = () => {
    const list = [...cells].sort((a, b) => (rtl ? b[0] - a[0] : a[0] - b[0])).flatMap(([, c]) => paragraphs(toLines(c), ctx));
    const marks = list.map((b) => /^(?:✓\s*)?([أ-يA-Ha-h])[).]/u.exec(b.text)?.[1]);
    const rank = (m) => ("أبجدهو".indexOf(m) >= 0 ? "أبجدهو".indexOf(m) : "abcdefgh".indexOf(m?.toLowerCase()));
    out.push(...(marks.every(Boolean) ? list.map((b, i) => [b, rank(marks[i])]).sort((a, b) => a[1] - b[1]).map(([b]) => b) : list));
    cells = new Map();
  };
  for (const row of toRows(texts)) {
    const starts = row.filter((n) => OPTION.test(firstText(n.items)));
    const taken = starts.some((n) => (cells.get(place.get(n)) || []).some((m) => OPTION.test(firstText(m.items))));
    const alone = row.length === 1 && !starts.length && !cells.has(place.get(row[0]));
    const last = Math.max(-Infinity, ...[...cells.values()].flat().map((n) => n.y));
    const stale = starts.length && [...cells.values()].some((c) => !OPTION.test(firstText(c[0].items)));
    if (taken || stale || (alone && cells.size) || row[0].y - last > 2.6 * row[0].size) flush();
    for (const n of row) { const k = place.get(n); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(n); }
  }
  flush();
  return out;
}

const CHOICE = /^[✓✔√☑]?\s?\(?(?:[أإابجدهو]|[A-Fa-f])\s?[-–—.)ـ]/;

/**
 * Lines of an exam. Its options stand under one another, beside one another, or in a grid; each becomes a block of its
 * own with all that is wrapped under it, in the order of their letters.
 */
function questions(segs, ctx) {
  const out = [], { rtl } = ctx, end = ctx.ends[rtl ? 0 : 1], first = /^[أإاAa]$/, number = /^[-–—(]?\s*\d{1,3}\s?[-–—.):/]/, start = (n) => (rtl ? -n.x1 : n.x0), stop = (n) => (rtl ? -n.x0 : n.x1);
  const letter = (n) => CHOICE.exec(firstText(n.items))?.[0].replace(/[^أإابجدهوA-Fa-f]/g, ""), list = toRows(segs).map((row) => row.sort((a, b) => start(a) - start(b)));
  const fixed = gridOf(list.map((row) => row.filter(letter)[1]).filter(Boolean).map((n) => ({ at: start(n), size: n.size })), list.some((row, i) => i && !letter(row[0]) && row.some(letter) && !number.test(latinDigits(firstText(row[0].items))) && list[i - 1].some(letter) && row[0].y - list[i - 1][0].y < 1.9 * row[0].size));
  let plain = [], cells = [], above = null; // `cells`: the options since the last question
  const flush = () => {
    if (plain.length) out.push(...paragraphs(toLines(plain), ctx)); plain = [];
    const place = (c) => { const k = "أبجدهو".indexOf(c.letter.replace(/[إا]/, "أ")); return k < 0 ? "abcdef".indexOf(c.letter.toLowerCase()) : k; }, order = cells.map(place), whole = new Set(order).size === order.length && Math.max(...order) === order.length - 1;
    for (const c of whole ? [...cells].sort((a, b) => place(a) - place(b)) : cells) { const parts = paragraphs(toLines(c.segs).sort((a, b) => a.y - b.y), ctx); if (parts.length) out.push({ ...parts[0], ...union(parts), text: parts.map((p) => p.text).join(" ").replace(/^([✓✔√☑]?\s?[أإابجدهوA-Fa-f])\s?\((?=\s)/u, "$1)"), parts: parts.flatMap((p) => p.parts), count: parts.length, item: true }); }
    cells = [];
  };
  for (const row of list) {
    const { y, size } = row[0], near = above && y - above.y < 1.9 * size, open = near ? above.cells : [], mine = [], marks = row.map(letter); let now = null; // `open`: only what stands in the line above can go on in this one
    const pieces = marks.some(Boolean) ? 1 : row.filter((n, i) => !i || start(n) - stop(row[i - 1]) > 1.6 * size).length; let grid = fixed > 0 || (near && above.grid) || pieces > 1; // (several pieces that go on: every option has its own column)
    row.forEach((n, i) => {
      if (marks[i]) { if (first.test(marks[i]) && cells.some((c) => first.test(c.letter))) flush(); if (plain.length) flush(); now = { letter: marks[i], segs: [n] }; cells.push(now); mine.push(now); return; }
      if (now && (start(n) - stop(now.segs.at(-1)) < 2.2 * size || !open.length)) { now.segs.push(n); return; }
      if (open.length && !number.test(latinDigits(firstText(n.items)))) {
        const from = open.map((c) => union(c.segs.filter((s) => Math.abs(s.y - above.y) < 0.35 * size))), words = rtl ? [...n.items].reverse() : n.items; let wide = 0;
        for (let k = 0; k < words.length; k++) { if (k && (rtl ? words[k - 1].x0 - words[k].x1 : words[k].x0 - words[k - 1].x1) > 0.18 * size) break; wide = rtl ? n.x1 - words[k].x0 : words[k].x1 - n.x0; }
        const c = open[ownerOf({ x0: n.x0, x1: n.x1, first: wide }, from, { rtl, size, end, grid: grid ? 1 : marks.some(Boolean) || fixed < 0 ? -1 : 0 })]; if (c !== open.at(-1)) grid = true; c.segs.push(n); if (!mine.includes(c)) mine.push(c); return;
      }
      if (cells.length) flush(); plain.push(n);
    });
    above = { y, cells: mine, grid };
  }
  flush();
  return out;
}

function toRows(texts) {
  const out = [];
  for (const n of [...texts].sort((a, b) => a.y - b.y)) {
    const last = out[out.length - 1];
    if (last && Math.abs(last[0].y - n.y) < 0.35 * Math.min(last[0].size, n.size)) last.push(n);
    else out.push([n]);
  }
  return out;
}

/** A table that is only aligned, not drawn. */
function openTable(lines, cols, ctx) {
  const rtl = isRtlText(letters(lines.flat().flatMap((n) => n.items)), ctx.rtl);
  const place = new Map();
  cols.forEach((c, i) => c.forEach((n) => place.set(n, i)));
  // A wrapped cell continues on a line that sits closer than the next row does.
  const steps = lines.slice(1).map((l, i) => l[0].y - lines[i][0].y);
  const whole = steps.filter((_, i) => lines[i + 1].length === cols.length);
  const usual = whole.length ? median(whole) : median(steps);
  const grid = [];
  const ruled = (a, b) => ctx.rules.some((r) => r.h && r.at > a && r.at < b - 2 && r.from < Math.max(...lines.flat().map((n) => n.x1)) && r.to > Math.min(...lines.flat().map((n) => n.x0)));
  lines.forEach((line, i) => {
    const cells = Array.from({ length: cols.length }, () => []);
    line.forEach((n) => cells[place.get(n)].push(n));
    const wraps = i > 0 && line.length < cols.length && steps[i - 1] < 0.82 * usual && !ruled(lines[i - 1][0].y, line[0].y);
    if (wraps) cells.forEach((c, k) => grid[grid.length - 1][k].push(...c));
    else grid.push(cells);
  });
  const text = grid.map((r) => {
    const cells = r.map((c) => (c.length ? paragraphs(toLines(c), { ...ctx, rtl }).map((p) => p.text).join(" ") : ""));
    return rtl ? cells.reverse() : cells;
  });
  return { kind: cols.length === 2 ? "pairs" : "table", rows: trimGrid(text), parts: grid.flatMap((r, i) => (text[i].some(Boolean) ? [union(r.flat())] : [])), rtl, open: true, size: median(lines.flat().map((n) => n.size)), ...union(lines.flat()) };
}

/** A single column: text lines become paragraphs, everything else keeps its place. */
function column(nodes, ctx, depth) {
  const out = [];
  let segs = [];
  const flush = () => { if (segs.length) out.push(...(ctx.exam ? questions(segs, ctx) : paragraphs(toLines(segs), ctx))); segs = []; };
  for (const n of [...nodes].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)) {
    if (n.kind === "text") segs.push(n);
    else {
      flush();
      if (n.kind === "panel") out.push(...card(flow(n.nodes, ctx, depth + 1)));
      else out.push(n);
    }
  }
  flush();
  return out;
}

/** Panels: drawn boxes that hold several lines, nested as they are drawn. */
function nest(nodes, boxes, frame) {
  const page = area(frame), byContent = new Map();
  for (const b of boxes) {
    const a = area(b);
    if (a > 0.85 * page || a < 0.002 * page) continue;
    const held = nodes.flatMap((n, i) => (inside(n, b, 2) ? [i] : []));
    if (held.length < 2 || new Set(held.map((i) => Math.round(nodes[i].y0 / 5))).size < 2) continue;
    // A shadow, a border and a background share their content; the tightest box is the panel.
    const key = held.join(), known = byContent.get(key);
    if (!known || a < area(known)) byContent.set(key, b);
    if (byContent.size > 400) break;
  }
  const panels = [];
  for (const b of [...byContent.values()].sort((a, c) => area(c) - area(a))) {
    // Text that crosses the edge means the box is decoration, not a container.
    if (nodes.some((n) => !inside(n, b, 2) && overlap(n.x0, n.x1, b.x0, b.x1) > 6 && overlap(n.y0, n.y1, b.y0, b.y1) > 4)) continue;
    panels.push({ kind: "panel", x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, nodes: [] });
  }
  const top = [];
  const home = (n, among) => among.filter((p) => p !== n && inside(n, p, 2) && area(p) > area(n)).sort((a, b) => area(a) - area(b))[0];
  for (const n of nodes) (home(n, panels)?.nodes || top).push(n);
  for (const p of panels) if (p.nodes.length || panels.some((q) => q !== p && home(q, panels) === p)) (home(p, panels)?.nodes || top).push(p);
  return top;
}

/** Usual distance between lines, in letter heights. */
function leading(lines) {
  const ratios = [];
  for (let i = 1; i < lines.length; i++) {
    const a = lines[i - 1], b = lines[i], r = (b.y - a.y) / b.size;
    if (a.items.length > 8 && b.items.length > 8 && Math.abs(a.size - b.size) < 0.1 * b.size && r > 0.9 && r < 3) ratios.push(r);
  }
  return ratios.length > 2 ? ratios.sort((p, q) => p - q)[Math.floor(ratios.length * 0.35)] : 1.55;
}

/**
 * @param page glyphs, rules, boxes and images of one page
 * @returns {{blocks: object[], rtl: boolean, frame: object, letters: object}}
 */
/** @param options `exam`: the page is a sheet of questions, whose options may stand far apart on their lines; `{ gutter }` when it is one of two columns */
export function layoutPage(page, { rtl: fallback = true, prepare, exam = false } = {}) {
  let all = page.clusters || clusters(page);
  if (prepare) all = prepare(all);
  const turns = new Map();
  for (const c of all) if (!c.space) turns.set(c.turn, (turns.get(c.turn) || 0) + 1);
  const main = [...turns].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  const turn = main % 90 === 0 ? main : 0;
  const view = turnPage(page, turn);
  const here = all.filter((c) => c.turn === turn), ink = here.filter((c) => !c.space), spaces = here.filter((c) => c.space);
  const count = letters(ink);
  // OCR measures the height of a line roughly, so sizes are compared with more slack there.
  const ctx = { rtl: isRtlText(count, fallback), frame: view.frame, rules: pageRules(view), slack: page.ocr ? 0.38 : 0.12, ocr: !!page.ocr, exam };
  const lines = rows(here);
  ctx.turned = page.ocr ? false : bracketsAreShapes(lines.map((r) => r.items));

  ctx.leading = leading(lines);

  const { tables, frames, taken } = drawnTables(findGrids(ctx.rules), ink, spaces, ctx);
  const walls = ctx.rules.filter((r) => !r.h && r.to - r.from < 0.95 * (view.frame.y1 - view.frame.y0));
  const segs = joinMarkers(rows(here.filter((c) => !taken.has(c))).flatMap((r) => segments(r, walls, exam)), ctx.rtl);
  const images = view.images.filter((i) => area(i) > 0.01 * area(view.frame)).map((i) => ({ kind: "image", ...i }));
  const placed = images.filter((i) => area(i) < 0.7 * area(view.frame) && !segs.some((s) => overlap(s.x0, s.x1, i.x0, i.x1) > 4 && overlap(s.y0, s.y1, i.y0, i.y1) > 4));
  if (exam) { // where its lines begin and end: margins are alike, and between two columns is the place that parts them
    const x0 = Math.min(...segs.map((n) => n.x0)), x1 = Math.max(...segs.map((n) => n.x1)), margin = Math.min(x0 - view.frame.x0, view.frame.x1 - x1), gutter = exam.gutter || 0;
    ctx.ends = !gutter ? [view.frame.x0 + margin, view.frame.x1 - margin] : (x0 + x1) / 2 < gutter ? [view.frame.x0 + margin, Math.max(x1, gutter - 6)] : [Math.min(x0, gutter + 6), view.frame.x1 - margin];
  }
  const nodes = nest([...segs, ...tables, ...placed], [...view.boxes, ...frames], view.frame);
  // Running titles and footers are not part of the columns above or below them.
  const high = view.frame.y1 - view.frame.y0, top = view.frame.y0 + 0.075 * high, low = view.frame.y1 - 0.075 * high;
  const zone = (n) => (n.kind === "panel" ? 1 : n.y1 < top ? 0 : n.y0 > low ? 2 : 1);
  const blocks = [0, 1, 2].flatMap((z) => flow(nodes.filter((n) => zone(n) === z), ctx)).filter((b) => b.kind !== "text" || b.text);

  // Text that runs another way is kept at the end: side labels, notes on a drawing, a page printed aslant.
  const usual = median(ink.map((c) => c.size)) || 0;
  for (const [other] of [...turns].sort((a, b) => b[1] - a[1]).slice(0, 60)) {
    if (other === turn) continue;
    const items = all.filter((c) => c.turn === other && !c.faint), letters = items.filter((c) => !c.space);
    // A few large letters across a full page are a watermark.
    if (!letters.length || (other % 90 !== 0 && ink.length > 200 && letters.length < 60 && median(letters.map((c) => c.size)) > 1.8 * usual)) continue;
    const list = rows(items).flatMap((r) => segments(r, []));
    blocks.push(...paragraphs(toLines(list), ctx).map((b) => ({ ...b, sideways: true })));
  }
  return { blocks, rtl: ctx.rtl, frame: view.frame, letters: count, images };
}
