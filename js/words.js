// Small helpers shared by both pages: elements, and numbers with the right Arabic plural.

export const $ = (id) => document.getElementById(id);
/** Tells helpers such as screen readers about an element; `null` takes it back. */
export const aria = (e, name, value) => (value === null || value === undefined ? e.removeAttribute(`aria-${name}`) : e.setAttribute(`aria-${name}`, value));
export const el = (tag, set = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(set)) if (k.startsWith("aria")) aria(e, k.slice(4).toLowerCase(), v); else if (v !== undefined) e[k] = v; e.append(...kids.flat(2).filter((k) => k != null && k !== false && k !== "")); return e; };

const FORMS = {
  slide: ["سلايد واحد", "سلايدين", "سلايدات", "سلايد"], question: ["سؤال واحد", "سؤالين", "أسئلة", "سؤال"], exam: ["اختبار واحد", "اختبارين", "اختبارات", "اختبار"],
  time: ["مرة", "مرتين", "مرات", "مرة"], unit: ["محاضرة واحدة", "محاضرتين", "محاضرات", "محاضرة"], picture: ["صورة", "صورتين", "صور", "صورة"], minute: ["دقيقة", "دقيقتين", "دقائق", "دقيقة"],
};
/** "سؤال واحد", "سؤالين", "5 أسئلة", "93 سؤال" */
export const count = (n, what) => { const [one, two, few, many] = FORMS[what], rest = n % 100; return n === 1 ? one : n === 2 ? two : `${n} ${rest >= 3 && rest <= 10 ? few : many}`; };
export const size = (bytes) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} كيلوبايت` : `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} ميجابايت`);
export const letters = (text) => { const m = /[\u0590-\u08ff]|[A-Za-z]/.exec(text); return !m || m[0] > "\u0590" ? "أبجدهو" : "ABCDEF"; };
export const direction = (text) => (letters(text) === "ABCDEF" ? "ltr" : "rtl");
/** The words of a slide: its first line, and the rest without table frames. */
export const wordsOn = (slide) => { const lines = slide.text.replace(/^\|(?:-\|)+$/gm, "").replace(/\|/g, "  ").split("\n").map((l) => l.trim()).filter(Boolean); return { title: lines[0] || "", body: lines.slice(1).join("\n") }; };
/** The right answer in words, where the piece of paper itself does not show it (it stood in a key at the end, or the reader gave it). */
export const answerOf = (q) => (!q.cut || q.shown || q.cut.hide || !q.answer || (q.right >= 0 && q.right === q.cut.right) ? "" : `${q.right >= 0 ? `${letters(q.text)[q.right]}) ` : ""}${q.answer}`);
/** "فاينل الفصل الأول، وتكرر في فاينل الفصل الثاني" */
export const fromOf = (q) => { const from = [...new Set([].concat(q.from))]; return from.length > 1 ? `${from[0]}، وتكرر في ${from.slice(1).join("، ")}` : from[0]; };
/** Was its slide only guessed, and nobody said that it is right? */
export const unsure = (q) => q.slide >= 0 && !!q.all?.every((a) => !a.sure && !a.pick);
