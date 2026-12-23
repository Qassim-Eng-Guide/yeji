// Past questions out of any text: numbered or not, with options or without, with the answer marked or not.

const latin = (s) => s.replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 0x6f0);
/** What is written under the last question. */
const END = /^[\s*_()\-–—]*(?:انتهت الأسئلة|انتهت الاسئلة|انتهى الاختبار|مع (?:أطيب |خالص )?(?:التمنيات|تمنياتي|الأمنيات)|(?:بالتوفيق|وفقكم الله|وفقك الله)|good luck|best of luck|end of (?:the )?(?:exam|test|questions))/i;
const TICK = "✓✔☑✅√";
const START = /^\s*(?:(?:س|سؤال|السؤال|q|question)\s*[.:]?\s*)?[-–—]?\s*(\d{1,3})\s*([-–—.):ـ/]+|\s)\s*(\S.*)$/i;
const LETTERS = [["أ", "ا", "إ", "a"], ["ب", "b"], ["ج", "c"], ["د", "d"], ["ه", "هـ", "e"], ["و", "f"]];
const MARKER = new RegExp(`(^|[\\s|،.])([${TICK}*][ \\t]*)?\\(?(هـ|[أاإبجدهوa-f])\\s*[-–—.)ـ]\\s*(?=\\S)`, "giu");
const ANSWER = /^\s*(?:الإجابة|الاجابة|الجواب|الحل|answer|ans|key)\s*(?:الصحيحة|الصحيح|correct)?\s*(?:هي|هو|is)?\s*[:：=–-]\s*(.+)$/iu;
const TRUTH = /\(\s*(صح|خطأ|خطا|true|false|t|f|[✓✔√]|[✗✘×x])\s*\)/iu;
const tidy = (s) => s.replace(/\s+/g, " ").replace(/^[\s|:،.–—-]+|[\s|–—-]+$/g, "").trim();
const same = (a, b) => a.replace(/[^\p{L}\d]/gu, "") === b.replace(/[^\p{L}\d]/gu, "");

/** Lines of a document without page labels, heading signs and table frames, and where each stood. */
function linesOf(text) {
  const all = text.replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "").replace(/\r/g, "").slice(0, 600_000).replace(/[^\S\n]{2,}/g, " ").replace(/([^\p{L}\p{N}\s])\1{4,}/gu, "$1$1$1").split("\n").map((l) => l.slice(0, 4000)); // (no paper is longer, and nothing built to be slow gets through)
  const at = [], lines = all.filter((l, i) => !/^\s*\[[^\]]{1,40}\]\s*$/.test(l) && !/^\s*\|(?:-\|)+\s*$/.test(l) && !/^\s*-{3,}\s*$/.test(l) && !END.test(l) && at.push(i))
    .map((l) => l.replace(/([\s|،.(]|^)([أبجدهو])[il](?=\s*[-–.)])/gu, "$1$2").replace(/^\s*#{1,6}\s+/, "").replace(/\*\*/g, "").replace(/^\s*\|(.*)\|\s*$/, (_, c) => c.replace(/\|/g, "  ")));
  return { lines, at };
}

/** Where questions begin: numbers that follow one another. A new "1" begins another paper. */
function starts(lines) {
  const out = [];
  let last = 0;
  lines.forEach((line, i) => {
    let text = latin(line);
    if (last >= 9) text = text.replace(/^(\s*[-–—]?\s*)(\d) (\d)\b/, (all, a, b, c) => (+`${b}${c}` === last + 1 ? `${a}${b}${c}` : all)); // a two-figure number read as two
    const alone = /^\s*[-–—]?\s*(\d{1,3})\s*[-–—.):ـ]*\s*$/.exec(text);
    if (alone && last && +alone[1] === last + 1) { out.push({ i, n: last + 1, text: "" }); last++; return; } // (its text is on the next line)
    const m = START.exec(text);
    if (!m) return;
    const n = +m[1], loose = !m[2].trim(), words = m[3].trim().split(/\s+/).length;
    const next = n === last + 1 || (!loose && n > last && n <= last + 4) || (n === 1 && last >= 3 && !loose);
    if (!next || (loose && words < 2) || !/\p{L}/u.test(m[3])) return;
    out.push({ i, n, text: line.slice(line.length - (text.length - text.indexOf(m[3], m.index))) });
    last = n;
  });
  return out;
}

/** Where questions begin in a badly read photo, whose numbers cannot be trusted: at lines that end like a question. */
function stems(lines) {
  const out = [];
  let open = false; // the question so far has got its options
  lines.forEach((line, i) => {
    const text = line.replace(/[\s|.\d٠-٩]+$/u, ""), option = new RegExp(MARKER.source, "iu").test(line), ends = /[:؟?]$/.test(text) && (text.match(/\p{L}{2,}/gu) || []).length >= 2;
    const numbered = /^\s*[-–—]?\s*\d{1,2}\s?\d?\s*[-–—.):ـ ]\s*\p{L}{2,}/u.test(latin(line)) && !option;
    if (!out.length ? ends || numbered : (ends && !option) || (numbered && open)) { if (!out.length || open || ends) { out.push({ i, n: out.length + 1, text: line.replace(/^\s*[-–—]?\s*[\d٠-٩]{1,2}(?:\s\d)?\s*[-–—.):ـ]*\s*/u, "") }); open = false; return; } }
    if (option) open = true;
  });
  return out;
}

/** The question, its options and its answer. `where` takes the lines of the block that each of them stands on. */
function parse(block, n, where) {
  let answer = "", body = []; const rows = [], answers = [];
  let waits = false; // "الإجابة:" alone, with the answer on the next line
  block.forEach((line, i) => {
    const m = ANSWER.exec(line);
    if (waits && line.trim()) { answer ||= tidy(line); waits = false; answers.push(i); } else if (m && body.length) { answer = tidy(m[1]); answers.push(i); } else if (body.length && /[:：]\s*$/.test(line) && KEY.test(line.trim())) { waits = true; answers.push(i); } else { body.push(line); rows.push(i); }
  });
  if (body.length > 1 && !answer) { // (the answer alone between brackets, under its question)
    const last = body.map((l) => l.trim()).filter(Boolean).pop(), m = /^\((.+)\)\.?$/.exec(last);
    if (m) { const k = body.map((l) => l.trim()).lastIndexOf(last); answer = tidy(m[1]); answers.push(rows[k]); body = body.slice(0, k); }
  }
  const text = body.join("\n"), marks = [...text.slice(0, 20_000).matchAll(MARKER)].slice(0, 200).map((m) => ({ at: m.index + m[1].length, end: m.index + m[0].length, tick: !!m[2], k: LETTERS.findIndex((l) => l.includes(m[3].toLowerCase())) }));
  let chain = [];
  for (let s = 0; s < marks.length; s++) if (marks[s].k === 0) {
    const run = [marks[s]];
    for (const m of marks.slice(s + 1)) if (m.k === run.length) run.push(m); else if (m.k === run.length + 1 && run.length > 1) { run.push(null, m); }
    if (run.length > chain.length) chain = run;
  }
  chain = chain.filter(Boolean);
  const mixed = marks.length > chain.length && marks.length < 7 && marks[0].k === 0 && new Set(marks.map((m) => m.k)).size === marks.length && Math.max(...marks.map((m) => m.k)) === marks.length - 1; // set in two columns: أ ج, then ب د
  if (mixed) chain = marks;
  let options = [], right = -1, question = text, shown = false;
  if (chain.length >= 2) {
    question = text.slice(0, chain[0].at);
    chain.forEach((m, i) => {
      const piece = text.slice(m.end, chain[i + 1]?.at ?? text.length), k = mixed ? m.k : i;
      if (m.tick || new RegExp(`[${TICK}]`, "u").test(piece)) { right = k; shown = true; }
      options[k] = tidy(piece.replace(new RegExp(`[${TICK}]`, "gu"), "")).replace(/[.،]$/, "");
    });
  }
  const truth = !options.length && TRUTH.exec(question);
  if (truth) { shown = true; answer ||= /^(صح|true|t|[✓✔√])$/iu.test(truth[1]) ? "صح" : "خطأ"; question = question.replace(truth[0], " "); }
  if (options.length && right < 0 && answer) {
    const letter = /^\(?(هـ|[أاإبجدهوa-f])\)?(?:\s*[-–—.):]|\s*$)/iu.exec(answer), k = letter ? LETTERS.findIndex((l) => l.includes(letter[1].toLowerCase())) : -1;
    right = k >= 0 && k < options.length ? k : options.findIndex((o) => same(o, answer) || (answer.length > 5 && (o.includes(answer) || answer.includes(o))));
  }
  const q = { n, text: tidy(question), options, right, answer: right >= 0 ? options[right] : answer }, rowOf = (at) => rows[text.slice(0, at).split("\n").length - 1];
  where?.set(q, { answers, shown, options: options.length ? chain.map((m, i) => [rowOf(m.at), rowOf(chain[i + 1] ? chain[i + 1].at - 1 : text.trimEnd().length), m.k]).sort((a, b) => (mixed ? a[2] - b[2] : 0)).map(([a, b]) => [a, b]) : [] });
  return q;
}

const KEY = /^(?:(?:مفتاح|نموذج|جدول|ورقة)\s+)?(?:ال)?(?:إجابات|اجابات|إجابة|اجابة|إجابه|اجابه|أجوبة|اجوبة|حلول|حل)(?:\s+(?:النموذجية|الصحيحة|الأسئلة|الاسئلة|الاختبار))*\s*:?$|^(?:the\s+)?(?:(?:answers?|solutions?)(?:\s+key)?|key)\s*:?$/iu;
const ENTRY = /(?:^|[\s,،])\(?(\d{1,3})\)?\s?[-–—.):ـ=]*\s?\(?(هـ|[أاإبجدهوa-f]|صح|خطأ|خطا|true|false|[✓✔✗✘])(?=[\s.,،):–-]|$)/giu;

/** The answers under a heading such as "مفتاح الإجابة": "1- ب 2- ج", one on a line, or a row of numbers above a row of letters. */
function keyOf(lines, from) {
  const list = []; let i = from, numbers = null;
  for (; i < lines.length; i++) {
    const line = latin(lines[i]).trim(); if (!line) continue;
    const found = [...line.matchAll(ENTRY)].map((m) => [+m[1], m[2].toLowerCase()]), cells = line.split(/\s+/);
    if (found.length) { list.push(...found); numbers = null; } else if (cells.length > 2 && cells.every((c) => /^\d{1,3}$/.test(c))) numbers = cells.map(Number);
    else if (numbers && cells.length === numbers.length && cells.every((c) => /^(?:هـ|[أاإبجدهوa-f])$/iu.test(c))) { list.push(...numbers.map((n, k) => [n, cells[k].toLowerCase()])); numbers = null; } else break;
  }
  return { list, end: i };
}
function answer(questions, key) {
  let at = 0;
  for (const [n, said] of key) {
    const k = questions.findIndex((q, i) => i >= at && q.n === n); if (k < 0) continue;
    const q = questions[k], letter = LETTERS.findIndex((l) => l.includes(said)); at = k + 1; if (q.answer) continue;
    if (/^(?:صح|true|[✓✔])$/iu.test(said)) q.answer = "صح"; else if (/^(?:خطأ|خطا|false|[✗✘])$/iu.test(said)) q.answer = "خطأ"; else if (q.options[letter]) { q.right = letter; q.answer = q.options[letter]; }
  }
}

/**
 * @param where a Map that takes, for each question, the lines of the text it stands on: { from, to, options: [from, to][], answers: number[], shown },
 *   `shown` when a tick or a word between brackets gives its answer away
 * @returns {{n:number,text:string,options:string[],right:number,answer:string}[]}
 */
export function questionsOf(text, where) {
  const { lines, at } = linesOf(text), out = [], note = where && new Map(), read = (a, b) => readIn(lines.slice(a, b), note, (q, i) => { const own = note.get(q); if (!own) return; const line = (k) => at[a + i + k] ?? at.at(-1); where.set(q, { from: line(0), to: line(own.size - 1), options: own.options.map((o) => o.map(line)), answers: own.answers.map(line), shown: own.shown }); }); let from = 0;
  for (let i = 0; i < lines.length; i++) {
    if (!KEY.test(lines[i].trim())) continue;
    const key = keyOf(lines, i + 1); if (key.list.length < 2) continue; // only a line that says "الجواب"
    const part = read(from, i); answer(part, key.list); out.push(...part); from = key.end; i = key.end - 1;
  }
  return [...out, ...read(from, lines.length)];
}
function readIn(lines, note, place) {
  const take = (block, n, i) => { const q = parse(block, n, note); if (note) { note.get(q).size = block.length; place(q, i); } return q; };
  const numbers = starts(lines), ends = stems(lines), at = ends.length >= 5 && ends.length > 1.7 * numbers.length ? ends : numbers, out = [];
  if (at.length >= 2) at.forEach((s, k) => out.push(take([s.text, ...lines.slice(s.i + 1, at[k + 1]?.i ?? lines.length)], s.n, s.i)));
  else { // no numbers: a blank line, or a line that ends like a question, parts them
    let block = [], first = 0;
    const flush = (next) => { if (block.join("").trim()) out.push(take(block, out.length + 1, first)); block = []; first = next; };
    const gaps = lines.filter((l) => !l.trim()).length >= 2;
    lines.forEach((line, i) => {
      if (!line.trim()) { if (gaps) flush(i + 1); else block.push(""); return; }
      if (!gaps && block.some((l) => l.trim()) && /[؟?:]\s*$/.test(line) && !MARKER.test(line)) flush(i);
      MARKER.lastIndex = 0;
      block.push(line);
    });
    flush(0);
  }
  return out.filter((q) => (q.text.match(/\p{L}{2,}/gu) || []).length >= 2 || (q.text && q.answer));
}

/** The same questions as text that people can correct, and that reads back to the same questions. */
export const questionsText = (list) => list.map((q, i) => [`${i + 1}- ${q.text}`, ...q.options.map((o, k) => `${k === q.right ? "✓ " : ""}${"أبجدهو"[k]}) ${o}`), ...(q.right < 0 && q.answer ? [`الإجابة: ${q.answer}`] : [])].join("\n")).join("\n\n");
