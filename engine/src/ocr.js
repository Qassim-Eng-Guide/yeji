// Reads text from a picture of a page. Tesseract runs on the device; nothing is uploaded.
//
// The Arabic-script model also knows Latin letters but is weak at them, so words
// it is unsure of are read a second time with the English model.

import { hasArabic } from "./text/arabic.js";

const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const LATIN_WORD = /^["'(\[]?[A-Za-z][A-Za-z0-9'’\-/.&+]*[)\]"',.:;?!%]*$/;
const clean = (s) => s.replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "").trim();

function wordsOf(data) {
  const out = [];
  for (const block of data.blocks || []) for (const par of block.paragraphs) for (const line of par.lines) {
    const base = line.baseline, slope = (base.y1 - base.y0) / Math.max(1, base.x1 - base.x0);
    for (const w of line.words) {
      const text = clean(w.text);
      if (!text) continue;
      const middle = (w.bbox.x0 + w.bbox.x1) / 2;
      out.push({ text, conf: w.confidence, ...w.bbox, y: base.y0 + slope * (middle - base.x0), high: line.rowAttributes?.rowHeight || w.bbox.y1 - w.bbox.y0, line });
    }
  }
  return out;
}

const cover = (a, b) => {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 0 && h > 0 ? (w * h) / Math.max(1, (b.x1 - b.x0) * (b.y1 - b.y0)) : 0;
};

const NUMBER = /^[(\["']?[+\-–]?\d[\d.,:/%\-–]*[)\]"'.,:;%]*$/, PLAIN = /^[\d.,:/%()[\]"'+\-–;\s]+$/;

/** Width, height and first pixel of a PGM picture. */
function pixels(bytes) {
  const head = [];
  let at = 0;
  for (let k = 0; k < 4; k++) { const from = at; while (bytes[at] > 32) at++; head.push(String.fromCharCode(...bytes.subarray(from, at))); at++; }
  return { w: +head[1], h: +head[2], at };
}

/** Lines of ink that no word covers: Tesseract now and then drops a whole line of a crowded page. */
function missed(image, words) {
  const bytes = image.file, { w, h, at } = pixels(bytes), C = 8, cw = Math.floor(w / C), ch = Math.floor(h / C), ink = new Uint8Array(cw * ch);
  let own = 0; // the ink of the words that were read: the table around a sheet is dark too, and says nothing
  for (let y = 0; y < ch * C; y++) for (let x = 0, p = at + y * w; x < cw * C; x++, p++) if (bytes[p] < 128) ink[((y / C) | 0) * cw + ((x / C) | 0)]++;
  for (const b of words) for (let y = Math.max(0, ((b.y0 - 5) / C) | 0); y <= Math.min(ch - 1, ((b.y1 + 5) / C) | 0); y++) for (let k = y * cw + Math.max(0, ((b.x0 - 6) / C) | 0), end = y * cw + Math.min(cw, (((b.x1 + 6) / C) | 0) + 1); k < end; k++) { own += ink[k]; ink[k] = 0; }
  const high = middle(words.map((b) => b.high)) || 34, seen = new Uint8Array(ink.length), out = [];
  for (let start = 0; start < ink.length; start++) {
    if (ink[start] < 5 || seen[start]) continue;
    let x0 = cw, x1 = 0, y0 = ch, y1 = 0, dark = 0;
    const todo = [start];
    seen[start] = 1;
    while (todo.length) {
      const t = todo.pop(), x = t % cw, y = (t / cw) | 0;
      dark += ink[t];
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let j = -1; j <= 1; j++) for (let i = -4; i <= 4; i++) { const nx = x + i, ny = y + j, k = ny * cw + nx; if (nx >= 0 && ny >= 0 && nx < cw && ny < ch && ink[k] >= 5 && !seen[k]) { seen[k] = 1; todo.push(k); } }
    }
    const wide = (x1 - x0 + 1) * C, tall = (y1 - y0 + 1) * C, full = dark / (wide * tall);
    if (wide > 1.7 * high && tall > 0.7 * high && tall < 3.6 * high && full > 0.03 && full < 0.42) out.push({ bbox: { x0: x0 * C, x1: (x1 + 1) * C, y0: y0 * C, y1: (y1 + 1) * C }, dark });
  }
  return out.reduce((n, b) => n + b.dark, 0) > 0.004 * own ? out : [];
}

/** One line of a picture, with a white margin. */
function crop(image, { x0, x1, y0, y1 }) {
  const bytes = image.file, { w, h, at } = pixels(bytes), M = 12, wide = x1 - x0 + 2 * M, high = y1 - y0 + 2 * M;
  const head = new TextEncoder().encode(`P5\n${wide} ${high}\n255\n`), out = new Uint8Array(head.length + wide * high).fill(255);
  out.set(head);
  let base = y1, most = 0;
  for (let y = Math.max(0, y0 - 4); y < Math.min(h, y1 + 4); y++) {
    const row = bytes.subarray(at + y * w + x0, at + y * w + Math.min(w, x1));
    out.set(row, head.length + (y - y0 + M) * wide + M);
    let dark = 0;
    for (const v of row) if (v < 128) dark++;
    if (dark > most) { most = dark; base = y + 2; } // Arabic letters join along the baseline, the darkest row
  }
  return { file: alike(bytes, out), dx: x0 - M, dy: y0 - M, base };
}
const alike = (bytes, out) => (typeof Buffer !== "undefined" && Buffer.isBuffer(bytes) ? Buffer.from(out.buffer) : out);

/** The same picture with everything but some lines painted white, so that a second reading costs only those lines. */
function only(image, lines) {
  const bytes = image.file, { w, h, at } = pixels(bytes), out = new Uint8Array(bytes.length).fill(255);
  out.set(bytes.subarray(0, at));
  for (const { bbox } of lines) {
    const x0 = Math.max(0, bbox.x0 - 14), x1 = Math.min(w, bbox.x1 + 14);
    for (let y = Math.max(0, bbox.y0 - 6); y < Math.min(h, bbox.y1 + 6); y++) out.set(bytes.subarray(at + y * w + x0, at + y * w + x1), at + y * w + x0);
  }
  return { ...image, file: alike(bytes, out) };
}

/** Take a word from the English reading where the Arabic one was guessing. */
function mergeLatin(words, english) {
  // Numbers in Latin digits: the English model hardly ever drops one.
  for (const e of english) {
    if (!NUMBER.test(e.text) || e.conf < 80) continue;
    const same = words.filter((w) => cover(e, w) > 0.5), text = same.map((w) => w.text).join("");
    if (!same.length || text === e.text || !PLAIN.test(text)) continue;
    const digits = (t) => t.replace(/\D/g, "").length, conf = Math.min(...same.map((w) => w.conf));
    if (digits(e.text) < digits(text) && conf > 60) continue;
    Object.assign(same[0], { text: e.text, conf: e.conf, x0: Math.min(...same.map((w) => w.x0)), x1: Math.max(...same.map((w) => w.x1)) });
    same.slice(1).forEach((w) => { w.text = ""; });
  }
  words = words.filter((w) => w.text);
  const strong = english.filter((e) => LATIN_WORD.test(e.text) && e.conf >= 78);
  const latinPage = strong.filter((e) => e.text.replace(/[^A-Za-z]/g, "").length > 2 && e.conf >= 86).length > 0.08 * words.length;
  for (const e of strong) {
    const same = words.filter((w) => cover(e, w) > 0.5);
    if (!same.length || cover({ x0: Math.min(...same.map((w) => w.x0)), x1: Math.max(...same.map((w) => w.x1)), y0: e.y0, y1: e.y1 }, e) < 0.6) continue;
    const text = same.map((w) => w.text).join(" "), conf = Math.min(...same.map((w) => w.conf));
    if (text === e.text || (/^[A-Za-z0-9 .,()'-]+$/.test(text) && conf > 60)) continue;
    const word = same.length === 1 && /^[\u0621-\u064a\u064b-\u0652]{3,}[،.؟:]?$/.test(text);
    if (word && conf >= 60) continue; // a clear Arabic word wins
    const single = e.text.replace(/[^A-Za-z]/g, "").length < 3;
    if (conf < 45 ? !single || latinPage : latinPage && e.conf > conf) {
      const [first, ...rest] = same;
      Object.assign(first, { text: e.text, conf: e.conf, x0: Math.min(...same.map((w) => w.x0)), x1: Math.max(...same.map((w) => w.x1)) });
      rest.forEach((w) => { w.text = ""; });
    }
  }
  return words.filter((w) => w.text);
}

/** Mistakes the Arabic model makes often. */
export function fixArabicWord(text) {
  // "٥" and "0" are one shape; the digits beside it tell which was meant.
  if (/[٠-٩]/.test(text) && /^[٠-٩\d.,٫٬/:%()-]+$/.test(text)) text = text.replace(/[0159oO]/g, (d) => ({ 0: "٥", 1: "١", 5: "٥", 9: "٩" })[d] || "٥");
  return text
    .replace(/[۰-۹]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x6f0 + 0x660))
    .replace(/(?<=[\u0628-\u064a\u0627])[»›]$/u, "،") // the comma and the closing quote look alike
    .replace(/(?<=[ةتمنكهعحجسصضظغخثقى])ء$/u, "،")
    .replace(/(?<=\d)٬(?=\d)/g, ",") // this model writes every comma as the thousands mark
    .replace(/٬/g, "،")
    .replace(/^([أ-ي])،\.$/u, "$1.")
    .replace(/—/g, "–")
    .replace(/اللّه/g, "الله")
    .replace(/\u064b([ء-ي])(?=ا(?![ء-ي]))/gu, "$1\u064b") // a tanwin sits on the last letter: يومًا, not يوًما
    .replace(/([\u064b-\u064d])([ةء]|(?<!\u064b)[ء-ي])(?![ء-ي\u064b-\u0652])/gu, "$2$1")
    .replace(/[‹]/g, "«");
}

/**
 * @param load (language) => Promise<worker> with recognize()
 * @param lanes how many pictures may be read at the same time
 */
export function createReader(load, lanes = 1) {
  const workers = new Map(), busy = [];
  // Each lane has its own workers; a picture takes the first lane that is free.
  const worker = (lang, lane) => {
    const key = `${lang}/${lane}`;
    if (!workers.has(key)) workers.set(key, load(lang));
    return workers.get(key);
  };
  /** Reads a picture. A worker that could not start, or that fell over a picture, is replaced by a new one, once. */
  const run = async (lang, image, lane) => {
    for (let again = false; ; again = true) {
      const own = worker(lang, lane), key = `${lang}/${lane}`;
      try { return (await (await own).recognize(image.file, {}, { blocks: true, text: false })).data; } catch (error) {
        if (workers.get(key) === own) workers.delete(key);
        own.then((w) => w.terminate?.()).catch(() => {}); if (again) throw error;
      }
    }
  };
  return {
    /** @returns {Promise<{words:object[], confidence:number}>} positions in pixels of the image */
    async read(image) {
      let lane = 0;
      for (let k = 1; k < lanes; k++) if ((busy[k] || 0) < (busy[lane] || 0)) lane = k;
      busy[lane] = (busy[lane] || 0) + 1;
      try { return await this.readIn(lane, image); } finally { busy[lane]--; }
    },
    async readIn(lane, image) {
      const data = await run("Arabic", image, lane);
      let words = wordsOf(data);
      // A word far too large for its letters is a guess over a line that was not understood.
      const high = middle(words.map((w) => w.high)) || 34, sound = words.filter((w) => w.conf >= 25 && w.y1 - w.y0 < 2.3 * high && w.x1 - w.x0 < (w.text.length + 2) * 1.5 * high);
      const lost = sound.length ? missed(image, sound) : [];
      if (lost.length) {
        const more = [], one = await worker("Arabic", lane);
        let left = lost.sort((p, q) => q.dark - p.dark).slice(0, 30);
        try {
          for (const mode of ["7", "13"]) { // as a line of a page, then as a line whatever it looks like
            if (!left.length) break;
            await one.setParameters({ tessedit_pageseg_mode: mode });
            const again = [];
            for (const piece of left) {
              const part = crop(image, piece.bbox), found = wordsOf((await one.recognize(part.file, {}, { blocks: true, text: false })).data);
              if (!found.length || middle(found.map((w) => w.conf)) < 60) { again.push(piece); continue; }
              const { x0, x1 } = piece.bbox, line = { bbox: piece.bbox, baseline: { x0, y0: part.base, x1, y1: part.base } };
              for (const w of found) more.push({ ...w, x0: w.x0 + part.dx, x1: w.x1 + part.dx, y0: w.y0 + part.dy, y1: w.y1 + part.dy, y: part.base, high, line });
            }
            left = again;
          }
        } finally { await one.setParameters({ tessedit_pageseg_mode: "6" }).catch(() => {}); } // (the next page must not be read as a single line)
        const fresh = more.filter((b) => b.conf >= 45 && !sound.some((a) => cover(a, b) > 0.3 || cover(b, a) > 0.3));
        words = [...words.filter((w) => sound.includes(w) || !fresh.some((m) => cover(m, w) > 0.3)), ...fresh];
      }
      const doubtful = new Set(words.filter((w) => /[A-Za-z0-9]/.test(w.text) || (w.conf < 55 && w.text.length > 1)).map((w) => w.line));
      if (doubtful.size) words = mergeLatin(words, wordsOf(await run("eng", only(image, doubtful), lane)));
      for (const w of words) if (!/[A-Za-z]/.test(w.text)) w.text = fixArabicWord(w.text);
      const real = words.filter((w) => /[\p{L}\d]/u.test(w.text));
      const confidence = real.length ? real.reduce((n, w) => n + w.conf * w.text.length, 0) / real.reduce((n, w) => n + w.text.length, 0) : 0;
      return { words, confidence, rules: image.rules || [], tilt: image.tilt || null };
    },
    async close() { for (const w of workers.values()) await (await w).terminate(); workers.clear(); },
  };
}

/** A word never ends with an opening bracket or starts with a closing one; OCR mirrors them now and then. */
function straighten(text) {
  return text
    .replace(/^[()]?([A-Ha-h]|[أ-ي]|\d{1,3})\($/u, "$1)")
    .replace(/^\)([A-Ha-h]|[أ-ي]|\d{1,3})$/u, "$1)")
    .replace(/^\)([^()]+)\(([.,:،؛]?)$/u, "($1)$2")
    .replace(/^([^()]{2,})\(([.,:،؛]?)$/u, "$1)$2")
    .replace(/^\)([^()]{2,})$/u, "($1");
}

const tallOf = (list) => middle(list.map((w) => w.high));

/**
 * OCR words as letters for the layout engine, in page points. A page that was
 * scanned a little crooked is straightened, and words of one line share its height.
 * `places` keeps the words of every line where they stand on the picture: [text, x0, y0, x1, y1].
 */
export function asPage({ words, rules }, scale) {
  // Specks and stains read as tiny doubtful marks.
  const keep = words.filter((w) => w.conf > 25 || /[\p{L}\d]{3}/u.test(w.text));
  const lines = new Map(), usual = middle(keep.map((w) => w.high)) || 0;
  for (const w of keep) { if (!lines.has(w.line)) lines.set(w.line, []); lines.get(w.line).push(w); }
  // Vowel marks over a line are sometimes read as a line of their own.
  for (const [l, list] of lines) {
    const tall = middle(list.map((w) => w.high)), size = list.reduce((n, w) => n + w.text.length, 0), sure = list.reduce((n, w) => n + w.conf * w.text.length, 0) / size;
    if (tall < 0.62 * usual && (size <= 6 || sure < 58) && keep.some((w) => w.line !== l && w.high > 1.4 * tall && w.y0 < l.bbox.y1 + 0.7 * w.high && w.y1 > l.bbox.y0 - 0.7 * w.high && w.x0 < l.bbox.x1 && w.x1 > l.bbox.x0)) lines.delete(l);
  }
  const long = [...lines.keys()].filter((l) => lines.get(l).length > 4 && l.bbox.x1 - l.bbox.x0 > 300);
  const tilt = long.length > 2 ? middle(long.map((l) => (l.baseline.y1 - l.baseline.y0) / Math.max(1, l.baseline.x1 - l.baseline.x0))) : 0;
  const out = [], places = [];
  for (const [, list] of lines) {
    places.push({ words: list.map((w) => [w.text, ...[w.x0, w.y0, w.x1, w.y1].map((v) => Math.round((10 * v) / scale) / 10)]), y: middle(list.map((w) => w.y)) / scale, high: tallOf(list) / scale });
    // ".2" at the right edge is the number of the item, not part of the Latin words beside it.
    const first = list.reduce((a, b) => (b.x1 > a.x1 ? b : a)), lead = /^\.(\d{1,3}|[٠-٩]{1,3})$/.exec(first.text);
    if (lead && list.length > 1) { first.text = `${lead[1]}.`; first.lead = true; }
    const y = middle(list.map((w) => w.y - tilt * ((w.x0 + w.x1) / 2)));
    for (const w of list) {
      out.push({
        s: straighten(w.text), marks: "", word: true, lead: w.lead, conf: w.conf, order: out.length, turn: 0,
        x0: w.x0 / scale, x1: w.x1 / scale, y: y / scale, size: (0.8 * w.high) / scale,
        font: { name: "", bold: false }, bold: false, color: "#000000", space: false, mark: false,
      });
    }
  }
  // Table lines, straightened with the text.
  const lined = rules.map((r) => ({ h: r.h, at: (r.at - (r.h ? tilt : -tilt) * ((r.from + r.to) / 2)) / scale, from: r.from / scale, to: r.to / scale, w: 1 }));
  return { clusters: out, rules: lined, places };
}
