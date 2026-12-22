// Numbers and dates the way a spreadsheet shows them, without separators that cost tokens.

const DATES = { 14: "d/m/yyyy", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm", 19: "h:mm:ss", 20: "h:mm", 21: "h:mm:ss", 22: "d/m/yyyy h:mm", 45: "mm:ss", 46: "[h]:mm:ss", 47: "mm:ss" };
const FIXED = { 1: "0", 2: "0.00", 3: "0", 4: "0.00", 9: "0%", 10: "0.00%", 11: "0.00E+00", 37: "0", 38: "0", 39: "0.00", 40: "0.00", 41: "0", 42: "0", 43: "0.00", 44: "0.00" };
const strip = (f) => f.replace(/"[^"]*"|\\.|\[(?!h|m|s)[^\]]*\]|_.|\*./gi, "");

export const isDate = (format) => (typeof format === "number" ? format in DATES || (format >= 27 && format <= 36) || (format >= 50 && format <= 58) : /[dmyhs]/i.test(strip(format.split(";")[0])) && !/[#0?]/.test(strip(format.split(";")[0]).replace(/s+\.0+/gi, "")));

/** @param format a built-in format number or a format string */
export function show(n, format, from1904 = false) {
  if (!Number.isFinite(n)) return "";
  if (isDate(format)) return date(n, typeof format === "number" ? DATES[format] || "d/m/yyyy" : strip(format.split(";")[0]), from1904);
  const pattern = typeof format === "number" ? FIXED[format] || "" : strip(format.split(";")[0]);
  const plain = () => String(Number.isInteger(n) ? n : +n.toPrecision(Math.max(10, Math.trunc(Math.abs(n)).toString().length + 2))); // whole numbers keep every digit
  if (!pattern || /general|@/i.test(pattern) || !/[0#?]/.test(pattern)) return plain();
  const percent = pattern.includes("%"), places = /\.([0#?]*)/.exec(pattern)?.[1].length || 0;
  if (/e[+-]/i.test(pattern)) return n.toExponential(Math.min(places, 6)).replace("e", "E");
  if (/[/]/.test(pattern)) return plain();
  const v = percent ? n * 100 : n;
  const must = /\.(0*)/.exec(pattern)?.[1].length || 0;
  let s = (Math.abs(v) >= 1e15 ? String(v) : v.toFixed(Math.min(places, 10)));
  if (places > must && s.includes(".")) s = s.replace(new RegExp(`0{1,${places - must}}$`), "").replace(/\.$/, "");
  if (/^-0(?:\.0*)?$/.test(s)) s = s.slice(1);
  const width = /^[^.#?,]*?(0+)(?:\.|$)/.exec(pattern.replace("%", ""))?.[1].length || 1; // 00012
  if (width > 1) s = s.replace(/^(-?)(\d+)/, (_, sign, d) => sign + d.padStart(width, "0"));
  return percent ? `${s}%` : s;
}

function date(n, format, from1904) {
  const pad = (v) => String(v).padStart(2, "0");
  const length = /\[h+\]/i.test(format);
  const total = Math.round((n % 1) * 86400), h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  if (length) return `${Math.floor(Math.round(n * 86400) / 3600)}:${pad(m)}:${pad(s)}`;
  const day = /[dy]/i.test(format) || /m{3}/i.test(format), time = /[hs]/i.test(format);
  const clock = time ? `${pad(h)}:${pad(m)}${/s/i.test(format) ? `:${pad(s)}` : ""}` : "";
  if (!day && (time || n < 1)) return clock || `${pad(h)}:${pad(m)}`;
  // Day 60 is 29 February 1900, which never was.
  const days = Math.floor(n) + (from1904 ? 1462 : 0), d = new Date(Date.UTC(1899, 11, days < 60 ? 31 : 30) + days * 86400000);
  if (Number.isNaN(d.getTime())) return String(n);
  const iso = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  return clock && total ? `${iso} ${clock}` : iso;
}
