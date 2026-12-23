// Questions on a photographed page. The words of a photo are read with mistakes, numbers most of all, so where a
// question begins is decided for the whole paper at once: numbers go up by one, options follow their question.

import { gutterOf, gridOf, ownerOf } from "../engine/src/layout/columns.js";
import { wordsOf } from "../engine/src/search.js";
import { mender } from "./mend.js";

const latin = (s) => s.replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 0x6f0);
const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1] || 0;
const letters = (s) => (s.match(/\p{L}/gu) || []).length;
const seems = (k, letter) => [...letter].some((c) => LOOKS[k].test(c));
const DASH = "[-–—_ـ]", ENDS = /[:؟?]["”»)]*$/, HEAD = /اختر|(?:^|\s)[أا]جب\s|الإجابة الصحيحة|علامة|السؤال (?:الأول|الثاني|الثالث|الرابع|الخامس)|لكل (?:فقرة|سؤال)|choose|answer (?:all|the)|circle/i;
/** Words that leave a sentence open, as a question does before its options. */
const OPEN = /(?:^|\s)(?:ب|هو|هي|هم|من|على|عن|في|أن|إلى|الى|منها|يلي|التالية|به|بها|له|لها|بـ|لـ|is|are|of|the|to|by|a|an)[\s.:|…]*$/i, BRACKETED = /^\(.*\)\.?$/;
/** Words that questions begin with, and options hardly ever do. */
const ASKS = /^(?:قال|فال|قل|قوله|فوله|ما|أي|اي|معنى|حكم|المقصود|المراد|تعريف|عرف|اذكر|هل|كم|متى|لماذا|كيف|بين|علل|which|what|how|why|when|who|define|explain|find|calculate|determine)(?=\s)/i;
const FOOT = /انتهت|اتتهت|الصفحة|بالتوفيق|وفقك|تمنيات|scanned|camscanner|page \d|good luck|^\D{0,3}\d{1,2}\s*(?:من|\/|of)\s*\d{1,2}\D{0,2}$/i;
const END = /(?:^|\s)ا[نت]ت?ه[تث](?=\s|$)|بالتوفيق|وفقكم|(?:^|\s)و?وف[قفك]{1,2}[كق]?\s+الل|لما يحبه|good luck|end of (?:exam|questions)/i; // nothing after it is a question
/** What stands at the top of an exam, where names and dates are filled in and the rules are told. */
const TITLE = "جامعة كلية قسم الفصل الدراسي الاختبار النهائي النصفي الشهري أستاذ أساتذة المقرر رمز اسم الطالب الطالبة الطلاب والطالبات الرقم الجامعي الشعبة الزمن ساعات ساعتان تاريخ التاريخ اليوم الفترة الدرجة التوقيع مستعينا بالله مراعيا سلامة اللغة والإملاء وجودة الخط ووضوحه يأتي وزارة التعليم final exam name student section date time university college department course", TITLES = new Set(wordsOf(TITLE)), titled = mender([{ text: TITLE }]);
const isTitle = (text) => { const words = titled(text).split(" ").filter((w) => w.length > 2), own = words.filter((w) => TITLES.has(w)); return new Set(own).size > 2 && own.length >= 0.4 * words.length; };
/** Letters that a marker is read as: "ج-" comes out as "ح-" or "خ-" when its dot is lost. */
const LOOKS = [/^[أاإآٱAai]$/u, /^[بيتنپBb]$/u, /^[جحخعCc]$/u, /^[دذرDd]$/u, /^(?:هـ?|ة|[Ee])$/u, /^[وFf]$/u];

/** Lines of a page in the order of reading, one column after the other where there are two. */
function linesOf(view) {
  const rtl = view.lines.reduce((n, l) => n + l.words.reduce((k, w) => k + (/[\u0621-\u064a]/.test(w[0]) ? 1 : /[a-z]{2}/i.test(w[0]) ? -1 : 0), 0), 0) >= 0;
  const x = gutterOf(view.lines.flatMap((l) => l.words.map((w) => ({ s: `${w[0]} `, x0: w[1], x1: w[3], y: l.y, size: 0.8 * l.high }))), rtl); if (!x) return measured(joined(view.lines, rtl));
  // What runs over both columns stands above them, or under them.
  const over = view.lines.filter((l) => { const list = [...l.words].sort((a, b) => a[1] - b[1]), k = list.findIndex((w) => (w[1] + w[3]) / 2 >= x); return list.some((w) => w[1] < x - 3 && w[3] > x + 3) || (k > 0 && list[k][1] - list[k - 1][3] < 0.9 * l.high); }), rest = view.lines.filter((l) => !over.includes(l)), top = Math.min(...rest.map((l) => l.y)), low = Math.max(...rest.map((l) => l.y));
  const outside = (l) => over.includes(l) && (l.y < top || l.y > low), side = (keep) => joined(view.lines.filter((l) => !outside(l)).map((l) => ({ ...l, words: l.words.filter((w) => keep((w[1] + w[3]) / 2)) })), rtl), left = measured(side((c) => c < x), 0, x), right = measured(side((c) => c >= x), x), apart = (keep) => joined(over.filter(keep), rtl);
  return [...apart((l) => l.y < top), ...(rtl ? [...right, ...left] : [...left, ...right]), ...apart((l) => l.y > low)];
}
/** Where the lines of a column begin and end, what each line looks like, and how its options stand. */
function measured(lines, from = 0, to = 0) {
  const long = lines.filter((l) => l.words.length > 4), all = long.length ? long : lines, x0 = Math.min(...all.map((l) => l.x0)), x1 = Math.max(...all.map((l) => l.x1)), seconds = []; let runs = false;
  lines.forEach((l, i) => {
    l.look = lookAt(l); const marks = l.look.markers.filter((m) => m.sure > 0.6 || (m.i && l.gaps[m.i] > 1.25)), sure = marks.filter((m) => m.sure > 0.6), second = marks.filter((m) => m.i)[0], up = lines[i - 1]; if (sure.length && second) seconds.push({ at: l.arabic ? -l.words[second.i][3] : l.words[second.i][1], size: 1.3 * l.high });
    if (up && sure.length && sure[0].i > 0 && !l.look.digits && !l.look.ends && l.gaps[sure[0].i] > 1.25 && up.look.strong > 1 && l.y - up.y < 1.75 * l.high && letters(l.words[0][0]) > 1) runs = true;
  });
  const grid = gridOf(seconds, false) || (runs ? -1 : 0); for (const l of lines) Object.assign(l, { ends: [from ? Math.min(x0, from + l.high / 2) : x0, to ? Math.max(x1, to - l.high / 2) : x1], grid });
  return lines;
}
/** How much of a piece stands where a line has words already: nothing of it when it was read on its own out of a gap in the line. */
const taken = (line, piece) => piece.words.reduce((n, w) => n + Math.max(0, ...line.words.map((o) => Math.min(o[3], w[3]) - Math.max(o[1], w[1]))), 0) / Math.max(1, piece.words.reduce((n, w) => n + w[3] - w[1], 0));
/** Pieces of one line are joined, and marks of the frame around the sheet are left out. */
function joined(list, arabic) {
  const pieces = list.map((l) => ({ words: l.words.filter((w) => w[0].trim()), high: l.high, base: l.y })).filter((l) => l.words.length).map((l) => {
    const y = (w) => (w[2] + w[4]) / 2; return { ...l, y: middle(l.words.map(y)), x0: Math.min(...l.words.map((w) => w[1])), x1: Math.max(...l.words.map((w) => w[3])) };
  }).sort((a, b) => a.y - b.y);
  const usual = middle(pieces.filter((l) => l.words.length > 3).map((l) => l.high)) || 10, out = [];
  for (const p of pieces) {
    const same = out.filter((l) => Math.abs(l.y - p.y) < 0.62 * usual && Math.max(taken(l, p), taken(p, l)) < 0.35).sort((a, b) => Math.abs(a.y - p.y) - Math.abs(b.y - p.y))[0];
    if (out.some((l) => Math.abs(l.y - p.y) < 0.7 * usual && taken(l, p) > 0.6 && l.words.length >= p.words.length)) continue; // (a line that was read twice)
    if (same) { const n = same.words.length, m = p.words.length; same.y = (same.y * n + p.y * m) / (n + m); same.base = (same.base * n + p.base * m) / (n + m); same.words.push(...p.words); same.x0 = Math.min(same.x0, p.x0); same.x1 = Math.max(same.x1, p.x1); } else out.push({ ...p, words: [...p.words] });
  }
  for (const l of out) {
    l.words.sort((a, b) => (arabic ? b[1] + b[3] - a[1] - a[3] : a[1] + a[3] - b[1] - b[3]));
    const gap = (a, b) => (arabic ? a[1] - b[3] : b[1] - a[3]), speck = (w) => letters(w[0]) < 2 && w[0].length < 3;
    while (l.words.length > 2 && speck(l.words[0]) && gap(l.words[0], l.words[1]) > 1.6 * usual) l.words.shift();
    while (l.words.length > 2 && speck(l.words.at(-1)) && gap(l.words.at(-2), l.words.at(-1)) > 1.6 * usual) l.words.pop();
    Object.assign(l, { high: usual, x0: Math.min(...l.words.map((w) => w[1])), x1: Math.max(...l.words.map((w) => w[3])), y0: Math.min(...l.words.map((w) => w[2])), y1: Math.max(...l.words.map((w) => w[4])), arabic });
    l.gaps = l.words.map((w, i) => (i ? gap(l.words[i - 1], w) / usual : 9));
    const turned = /^(\p{L}{2,})([-–—_]+)([\d٠-٩]{1,3})$/u.exec(l.words[0][0]); if (turned) l.words[0] = [`${turned[3]}${turned[2]}${[...turned[1]].reverse().join("")}`, ...l.words[0].slice(1)]; // (a number and its word that were read back to front)
    l.text = l.words.map((w) => w[0]).join(" ");
  }
  return out.filter((l) => letters(l.text) > 1).sort((a, b) => a.y - b.y);
}

/** What a line looks like: its number, the markers of options on it, and how it ends. */
function lookAt(line) {
  const text = latin(line.text); let lead = /^[\s|./:'"“,،]*(?:1\s+(?=[-–—_]?\s*\d))?[-–—_.]?\s*(\d{1,2}(?:\s\d(?=\s*[-–—_.]))?)\s*([-–—_.)،,]*)/.exec(text);
  const markers = [];
  line.words.forEach(([word], i) => {
    const m = new RegExp(`^[^\\p{L}\\d]{0,2}(\\p{L}\\p{M}*[اـ]?)${DASH}+(.*)$`, "u").exec(word), open = line.gaps[i] > 0.75, pair = open && new RegExp(`^[^\\p{L}\\d]{0,2}(\\p{L}{2,3})${DASH}+$`, "u").exec(word); // (a marker is now and then read as two letters)
    const alone = /^[^\p{L}\d]?(\p{L})[^\p{L}\d]?$/u.exec(word)?.[1];
    if (m) markers.push({ i, letter: m[1][0], sure: 1, rest: m[2] });
    else if (pair) markers.push({ i, letter: pair[1], sure: 0.8, rest: "" });
    else if (alone && !/[وم]/.test(alone) && (open || !i || (line.gaps[i] > 0.3 && LOOKS.slice(0, 4).some((r) => r.test(alone))))) markers.push({ i, letter: alone, sure: 0.7, rest: "" });
    else if (i && open && new RegExp(`^${DASH}$`).test(word)) markers.push({ i, letter: "", sure: 0.65, rest: "" });
    else if (line.gaps[i] > 0.95 && i && letters(word)) markers.push({ i, letter: "", sure: 0.45, rest: word });
  });
  const one = /^(?:[^\p{L}\d]{0,2}1[-–—_ـ.]+|[-–—_]+1$)/u; // "أ-" is easily read as "١-": it is one when the line goes on with "ب-" or "ج-"
  if (one.test(latin(line.words[0][0])) && !markers.some((m) => LOOKS[0].test(m.letter)) && markers.some((m) => m.i && m.sure > 0.6 && [1, 2, 3].some((k) => seems(k, m.letter)))) { lead = null; markers.unshift({ i: 0, letter: "أ", sure: 0.9, rest: latin(line.words[0][0]).replace(one, "") }); }
  const ends = /[:؟?]\s+\S{1,4}$/u.test(line.text) || ENDS.test(line.text.replace(/[\s|.,،'1١/_-]+$/u, "")) || ENDS.test(line.words.slice(-3).map((w) => w[0]).join(" ").replace(/(?:\s+\S{1,2}){0,2}$/u, "")), first = markers[0]?.i === 0 && markers[0].sure > 0.6 && LOOKS[0].test(markers[0].letter);
  const known = markers.filter((m) => m.sure > 0.6).map((m) => ({ i: m.i, k: [0, 1, 2, 3].findIndex((k) => seems(k, m.letter)) })).filter((m) => m.k >= 0), wide = markers.filter((m) => m.i && (m.sure > 0.6 || line.gaps[m.i] > 1.25)); // (options stand far apart)
  const bare = line.text.replace(/[\s|.,،'/_-]+$/u, "");
  const plain = text.replace(/^[\s|./:'"“,،\-–—_\d)]+/, "");
  return { asks: !markers.some((m) => !m.i && m.sure > 0.6) && ASKS.test(plain), brief: line.words.length < 4 && !lead, from: known.length ? known[0].k : -1, to: known.length ? Math.max(...known.map((m) => m.k)) : -1, wide: known.length ? wide.filter((m) => m.i > known.at(-1).i).length : wide.length, open: !ends && OPEN.test(bare), bracketed: BRACKETED.test(line.text.trim()), digits: lead ? lead[1].replace(/\s/g, "") : "", dash: !!lead?.[2] || /^[\s|./:]*[-–—]/.test(text), markers, weight: markers.reduce((n, m) => n + m.sure, 0), strong: markers.filter((m) => m.sure > 0.6 && [0, 1, 2, 3, 4].some((k) => seems(k, m.letter))).length, ends, first, title: isTitle(line.text), head: HEAD.test(line.text), foot: FOOT.test(line.text) };
}

/** How well digits that were read fit a number: photos turn "14" into "41", and lose a digit now and then. */
function fits(digits, n) {
  const want = String(n); if (!digits) return -0.8;
  if (digits === want) return 3; if (digits === [...want].reverse().join("")) return 2.5;
  if (want.length === 2 && digits.length === 1 && want.includes(digits)) return digits === want[1] ? 2.6 : 1.4;
  if (digits.length >= 2 && want.length === 1 && digits.includes(want)) return 1;
  if (digits.length === 2 && want.length === 2 && [...digits].some((d) => want.includes(d))) return 0.8;
  return -0.4; // a number, though not the one that is due
}

const Q = 0, MORE = 1, OTHER = 2, OPTION = 3, KINDS = 8; // the first line of a question, more of it, a line of no question, and its options: up to OPTION + 1 for أ and so on
/** The best reading of all lines together: every line takes a number and a kind. */
function label(lines) {
  const top = Math.min(150, lines.length + 45), width = top * KINDS, back = [], worst = -1e9; let score = new Float64Array(width).fill(worst);
  lines.forEach((line, i) => {
    const s = line.look, next = new Float64Array(width).fill(worst), from = new Int32Array(width).fill(-1), marks = Math.min(3, s.weight), strong = Math.min(3, s.strong);
    const numbered = !!s.digits && s.dash, turn = i > 0 && line.page !== lines[i - 1].page, small = line.brink && line.words.length < 6 && letters(line.text) < 15 && !numbered && !strong;
    const after = i > 0 && lines[i - 1].look.bracketed, ended = i > 0 && lines[i - 1].look.ends; // an answer between brackets, alone under its question, ends that question
    const q = (s.title ? -4 : 0) + (s.ends ? 1.3 : s.open ? 0.8 : s.brief ? -1 : 0) + (s.asks ? 0.7 : 0) + (after ? 1 : 0) - (s.bracketed && !after ? 1 : 0) - 1.25 * strong - (s.first ? 1 : 0) - (s.head ? 1.5 : 0) - (s.foot ? 2 : 0);
    const more = (s.ends ? 0.9 : s.open ? 0.4 : -0.2) - (s.bracketed ? 1.2 : 0) - 1.1 * strong - (s.head ? 1 : 0) - (s.foot ? 2 : 0) - (numbered ? 0.6 : 0) - (turn ? 1.5 : 0) - (ended ? 1.4 : 0);
    const option = (s.title ? -4 : 0) + (strong ? 1.25 : 0.55) * marks - (s.digits && !s.first ? 0.6 : 0) + (s.bracketed ? (after ? -2.5 : 1.5) : after ? -1.5 : 0) + (s.first ? 0.8 : 0) - (s.ends ? 1.2 : 0) - (s.foot ? 2.5 : 0) - (marks ? 0 : i && !lines[i - 1].look.weight ? 1 : 0.35) - (s.head ? 1 : 0) - (numbered && !s.first ? 1.6 : 0) - (s.asks ? 0.5 : 0) - (turn && !strong ? 2 : 0) + (s.under ? 0.9 : 0);
    const other = (s.title ? 3 : s.head ? 1.8 : 0) + (s.foot ? 2.5 : 0) + (small ? 1.8 : line.edge ? 0.5 : 0) - 0.5 - 0.5 * strong;
    const put = (n, kind, value, at) => { const k = n * KINDS + kind; if (value > next[k]) { next[k] = value; from[k] = at; } }, had = (n, kind) => (n >= 0 && score[n * KINDS + kind] > worst / 2 ? score[n * KINDS + kind] : null);
    for (let n = 0; n < top; n++) {
      if (!i) { if (n) put(n, Q, fits(s.digits, n) + q - (n === 1 ? 0 : 1.2), -2); else put(0, OTHER, other + 0.4, -2); continue; }
      if (n) {
        const fit = fits(s.digits, n) * (s.dash || s.ends || s.open ? 1 : 0.85) + q, lone = !numbered && fits(s.digits, n) < 2;
        const before = (m, less) => { for (let kind = 0; kind < KINDS; kind++) { const v = had(m, kind); if (v !== null) put(n, Q, v + fit - less - (kind === Q ? 1.1 : kind === MORE ? 0.9 : kind === OTHER && lone ? (line.top ? 0.3 : 1.2) : 0) - (line.over ? 8 : 0), m * KINDS + kind); } };
        const lost = i && (line.page !== lines[Math.max(0, i - 4)].page) ? 0.45 : 1; // (at the top of a photo whole questions may be out of the light)
        before(n - 1, 0); before(n - 2, 2.2 * lost); before(n - 3, 3.4 * lost); before(n - 4, 4.4 * lost); if (lost < 1) before(n - 5, 2.4);
        if (n === 1) for (let m = 3; m < top; m++) before(m, s.digits === "1" && s.dash ? 4.5 : 9); // the paper after it begins
        if (n > 1) before(0, 1.2); // a paper whose first page is not there
        const at = s.to < 0 ? -1 : Math.min(3, s.to + s.wide);
        for (const kind of [Q, MORE]) { const v = had(n, kind); if (v !== null) { put(n, MORE, v + more, n * KINDS + kind); put(n, OPTION + 1 + (at < 0 ? Math.min(3, s.wide) : at), v + option, n * KINDS + kind); } }
        for (let k = 0; k < 5; k++) { // options go on: their letters only go up, and nothing much comes after the last one
          const v = had(n, OPTION + k); if (v !== null) put(n, OPTION + (at < 0 ? Math.min(4, k + s.wide) : at + 1), v + option - (s.to < 0 ? (k === 4 ? (s.brief ? 0.3 : 0.7) : 0) + (k + s.wide > 5 ? 1 : 0) : s.from <= k - 1 ? (s.from === k - 1 && s.from > 0 ? 1.1 : 2.4) : 0), n * KINDS + OPTION + k);
        }
        const none = had(n, OTHER); if (none !== null && line.top && strong) put(n, OPTION + 1 + at, none + option - 1, n * KINDS + OTHER);
      }
      for (let kind = 0; kind < KINDS; kind++) { const v = had(n, kind); if (v !== null) put(n, OTHER, v + other + (n ? 0 : 0.4) - (kind === OTHER ? 0 : 0.4), n * KINDS + kind); } // (every paper has lines before its first question)
    }
    score = next; back.push(from);
  });
  let k = 0; for (let j = 1; j < width; j++) if (score[j] > score[k]) k = j;
  const out = []; for (let i = lines.length - 1; i >= 0; i--) { out[i] = { n: (k / KINDS) | 0, kind: Math.min(OPTION, k % KINDS) }; k = back[i][k]; }
  return out;
}

/** Where each option begins: markers in the order of their letters, with the ones that were misread put where they must be. */
function optionsOf(lines, usual = 9) {
  const words = lines.flatMap((line) => line.words.map((w, i) => ({ w, line, i, mark: line.look.markers.find((m) => m.i === i) }))), marks = words.map((x, at) => (x.mark ? { at, ...x.mark } : null)).filter(Boolean);
  if (!words.length) return [];
  // A line whose marker was not read is an option all the same, where the line above it ended so early that nothing had to go on below.
  const early = (above, line) => { const rtl = line.arabic, rest = rtl ? above.x0 - line.ends[0] : line.ends[1] - above.x1, [, x0, , x1] = line.words[0]; return rest > x1 - x0 + 0.8 * line.high; };
  words.forEach((x, at) => { if (x.i || !at || x.mark || x.line.look.under) return; const above = words[at - 1].line; if (above.page === x.line.page && x.line.y - above.y < 2.4 * x.line.high && early(above, x.line)) marks.push({ at, letter: "", sure: 0.4, rest: x.w[0], drawn: true }); }); marks.sort((a, b) => a.at - b.at);
  if (!marks.length || marks[0].at > 0) marks.unshift({ at: 0, letter: "", sure: 0.4, rest: words[0].w[0] });
  // The chain of letters أ ب ج د that takes most of the markers.
  const like = (m, k) => (k > 3 && (m.sure < 1 || !seems(k, m.letter)) ? -9 : !m.letter ? 0.3 : seems(k, m.letter) ? 1.5 : -0.9), best = marks.map(() => new Float64Array(6).fill(-1e9)), from = marks.map(() => new Int32Array(6).fill(-1));
  marks.forEach((m, i) => { for (let k = 0; k < 6; k++) {
    const own = like(m, k) * m.sure; if (k === 0) best[i][0] = own - 0.9 * i;
    for (let j = 0; j < i; j++) for (const [step, less] of [[1, 0], [2, 1]]) if (k >= step && best[j][k - step] > -1e8) { const v = best[j][k - step] + own - less - 0.5 * (i - j - 1); if (v > best[i][k]) { best[i][k] = v; from[i][k] = j * 6 + k - step; } }
  } });
  let end = [0, 0], most = -1e9; marks.forEach((_, i) => { for (let k = 0; k < 6; k++) { const v = best[i][k] - 0.4 * (marks.length - 1 - i) + (k === 3 ? 0.5 : 0); if (v > most) { most = v; end = [i, k]; } } });
  const chain = []; for (let [i, k] = end; ; ) { chain.unshift({ ...marks[i], k }); const f = from[i][k]; if (f < 0) break; i = (f / 6) | 0; k = f % 6; }
  const known = marks.filter((m) => m.sure > 0.6).map((m) => ({ ...m, k: [0, 1, 2, 3, 4, 5].filter((k) => seems(k, m.letter)) })), two = known.length > 2 && known.length < 7 && known[0].at === 0 && known.every((m) => m.k.length === 1) && new Set(known.map((m) => m.k[0])).size === known.length && Math.max(...known.map((m) => m.k[0])) === known.length - 1 && known.some((m, i) => i && m.k[0] < known[i - 1].k[0]); // set in two columns: أ ج, then ب د
  if (two) chain.splice(0, chain.length, ...known.map((m) => ({ ...m, k: m.k[0] })));
  if (chain.length < 2) return [];
  const read = (m) => m.sure > 0.6 && seems(m.k, m.letter), whole = chain.length > 3 && (two || chain.every((m, j) => m.k === j)) && chain.filter(read).length > 1; // (otherwise only an option whose own letter was read is sure)
  chain.forEach((m, j) => { for (const x of words.slice(m.at, chain[j + 1]?.at ?? words.length)) { x.w[5] = m.k; x.w[6] = !whole && !read(m); } });
  if ((two || chain.every((m, j) => m.k === j)) && chain.filter((m) => !read(m)).length < 2 && (chain.length >= usual || lines[0].grid > 0)) wrapped(lines, words.filter((x, at) => chain.some((m) => m.at === at)).map((x) => x.w));
  return chain.sort((a, b) => a.k - b.k).map((m) => {
    const part = words.filter((x) => x.w[5] === m.k), own = words[m.at], text = [m.sure > 0.6 ? m.rest : own.w[0], ...part.filter((x) => x !== own).map((x) => x.w[0])].join(" ").replace(/\s+/g, " ").replace(/^[\s|.\-–—،:]+|[\s|.\-–—،]+$/g, "");
    return { k: m.k, text };
  });
}
/** Where options stand beside each other, what goes on in the next line belongs to the one it stands under. */
function wrapped(lines, heads) {
  lines.forEach((line, i) => {
    const above = lines[i - 1], begin = line.words.findIndex((w) => heads.includes(w)), piece = begin < 0 ? line.words : line.words.slice(0, begin); if (!above || !piece.length || above.page !== line.page || line.y - above.y > 2.4 * line.high) return;
    const rtl = line.arabic, cells = []; for (const w of above.words) { const last = cells.at(-1); if (last && last.k === w[5]) { last.x0 = Math.min(last.x0, w[1]); last.x1 = Math.max(last.x1, w[3]); } else cells.push({ k: w[5], x0: w[1], x1: w[3] }); } if (!cells.length || cells.some((c) => c.k === undefined)) return;
    const parts = []; piece.forEach((w, at) => { if (!at || line.gaps[at] > 1.25) parts.push([]); parts.at(-1).push(w); });
    for (const part of parts) { const x0 = Math.min(...part.map((w) => w[1])), x1 = Math.max(...part.map((w) => w[3])), c = cells[ownerOf({ x0, x1, first: part[0][3] - part[0][1] }, cells, { rtl, size: line.high, end: line.ends[rtl ? 0 : 1], grid: line.grid || (parts.length > 1 ? 1 : begin < 0 ? 0 : -1) })]; for (const w of part) { w[5] = c.k; w[6] = false; } }
  });
}

/**
 * @param {{number:number, view:object}[]} pages photographed pages, in order
 * @returns {{questions:{n:number, text:string, options:{k:number,text:string}[], answer:string, lines:object[]}[], lines:object[]}} every
 *   word of a line is [text, x0, y0, x1, y1, option], with -2 for an answer that is written under its question
 */
export function questionsIn(pages) {
  const lines = pages.flatMap((p) => {
    const { height } = p.view, all = linesOf(p.view); let over = false; for (const l of all) l.look ??= lookAt(l);
    const own = all.filter((l, i) => ![all[i - 1], all[i + 1]].some((o) => o && Math.abs(o.y - l.y) < 0.95 * l.high && letters(l.text) < 0.5 * letters(o.text) && !l.look.strong && !l.look.digits)); // (marks over a line, read as a line of their own)
    own.forEach((l, i) => {
      const { look } = l, up = own[i - 1]; over ||= END.test(l.text); Object.assign(l, { over, page: p.number, edge: l.y < 0.07 * height || l.y > 0.93 * height, brink: l.y < 0.1 * height || l.y > 0.85 * height || i > own.length - 3, top: i < 4 });
      const near = (k) => Math.abs(l.arabic ? up.words[k][3] - l.x1 : up.words[k][1] - l.x0) < 1.6 * l.high, beside = up?.look.markers.filter((m) => m.i && m.sure > 0.6).map((m) => m.i) || [];
      look.under = beside.length > 0 && up.look.strong > 1 && !look.strong && !look.digits && !look.ends && !look.asks && l.y - up.y < 1.75 * l.high && (beside.some(near) || (l.grid > 0 && near(0) && (l.arabic ? l.x0 > up.words[beside[0]][3] : l.x1 < up.words[beside[0]][1]))); // it goes on under one of the options above it
    });
    return own;
  });
  if (!lines.length) return { questions: [], lines };
  const labels = label(lines), out = []; let open = null;
  lines.forEach((line, i) => {
    const { n, kind } = labels[i]; line.kind = kind; line.n = n;
    if (kind === Q) out.push((open = { n, lines: [line], stem: [line], choices: [] })); else if (kind !== OTHER && open) { open.lines.push(line); (kind === OPTION ? open.choices : open.stem).push(line); }
  });
  const usual = middle(out.map((q) => optionsOf(q.choices).length).filter((n) => n > 1)); // (an option too few: its letter was not read, and what follows is not wrapped but its text)
  // A line without number, options or anything of a question, close under the options of another, is the end of those options.
  for (let i = out.length - 1; i > 0; i--) {
    const [line] = out[i].lines, { look } = line, up = out[i - 1], last = up.lines.at(-1);
    if (out[i].lines.length < 2 && up.choices.length && last.page === line.page && line.y - last.y > 0 && line.y - last.y < 1.9 * line.high && !look.ends && !look.asks && !look.open && !(look.dash && look.digits)) { up.lines.push(line); up.choices.push(line); line.kind = OPTION; line.n = up.n; out.splice(i, 1); }
  }
  // What stands before the first question of a paper (its title, the names, the rules) was taken for questions where it is followed by a new "1" and has no options.
  const runs = []; for (const q of out) { if (!runs.length || q.n <= runs.at(-1).at(-1).n) runs.push([]); runs.at(-1).push(q); } const real = runs.filter((run, i) => i === runs.length - 1 || run.length > 5 || run.some((q) => q.choices.length)).flat();
  return { lines, questions: real.map((q) => {
    const text = q.stem.map((l) => l.text).join(" ").replace(/^[\s|./:'",،]*(?:[1١]\s+(?=[-–—_]?\s*[\d٠-٩]))?[-–—_.]?\s*(?:[\d٠-٩]{1,3}(?:\s[\d٠-٩](?=\s*[-–—_.]))?\s*[-–—_.)]*)?\s*/u, "").replace(/[\s|.\-–—1١/]+$/u, "").trim();
    const said = q.choices.length && q.choices.every((l) => l.look.bracketed) ? q.choices : []; for (const l of said) for (const w of l.words) w[5] = -2;
    return { n: q.n, text, options: said.length ? [] : optionsOf(q.choices, usual), answer: said.map((l) => l.text).join(" ").replace(/^\(|\)\.?$/g, "").trim(), lines: q.lines };
  }).filter((q) => q.options.length || q.answer || letters(q.text) > 11 || (q.lines[0].look.dash && fits(q.lines[0].look.digits, q.n) > 1.3)) }; // (an ornament under the last question is none)
}
