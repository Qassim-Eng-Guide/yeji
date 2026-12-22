// Small helpers shared by both pages: elements, and numbers with the right Arabic plural.

export const $ = (id) => document.getElementById(id);
export const el = (tag, set = {}, ...kids) => { const { data, ...rest } = set, e = Object.assign(document.createElement(tag), rest); if (data) Object.assign(e.dataset, data); e.append(...kids.flat(2).filter((k) => k != null && k !== false && k !== "")); return e; };

const FORMS = {
  slide: ["سلايد واحد", "سلايدين", "سلايدات", "سلايد"], question: ["سؤال واحد", "سؤالين", "أسئلة", "سؤال"], paper: ["نموذج واحد", "نموذجين", "نماذج", "نموذج"],
  time: ["مرة", "مرتين", "مرات", "مرة"], unit: ["محاضرة واحدة", "محاضرتين", "محاضرات", "محاضرة"], picture: ["صورة", "صورتين", "صور", "صورة"], minute: ["دقيقة", "دقيقتين", "دقائق", "دقيقة"],
};
/** "سؤال واحد", "سؤالين", "5 أسئلة", "93 سؤال" */
export const count = (n, what) => { const [one, two, few, many] = FORMS[what], rest = n % 100; return n === 1 ? one : n === 2 ? two : `${n} ${rest >= 3 && rest <= 10 ? few : many}`; };
export const size = (bytes) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} كيلوبايت` : `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} ميجابايت`);
export const letters = (text) => { const m = /[\u0590-\u08ff]|[A-Za-z]/.exec(text); return !m || m[0] > "\u0590" ? "أبجدهو" : "ABCDEF"; };
export const direction = (text) => (letters(text) === "ABCDEF" ? "ltr" : "rtl");
/** The words of a slide: its first line, and the rest without table frames. */
export const wordsOn = (slide) => { const lines = slide.text.replace(/^\|(?:-\|)+$/gm, "").replace(/\|/g, "  ").split("\n").map((l) => l.trim()).filter(Boolean); return { title: lines[0] || "", body: lines.slice(1).join("\n") }; };
