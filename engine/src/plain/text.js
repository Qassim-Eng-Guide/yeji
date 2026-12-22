// Plain text, CSV, subtitles and RTF to blocks.

import { LIST_ITEM, OPTION, tidy } from "../text/arabic.js";
import { trimRows } from "../office/table.js";
import { surprise } from "../text/quality.js";

/** Bytes to text. Arabic files without a mark are UTF-8 or the older Windows-1256. */
export function decodeText(b) {
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return new TextDecoder().decode(b);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  const head = b.subarray(0, 4000), zeros = [0, 0];
  head.forEach((c, i) => { if (!c) zeros[i & 1]++; });
  if (zeros[1] > 0.3 * head.length / 2) return new TextDecoder("utf-16le").decode(b);
  if (zeros[0] > 0.3 * head.length / 2) return new TextDecoder("utf-16be").decode(b);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { /* not UTF-8 */ }
  const high = b.subarray(0, 60000).filter((c) => c >= 0x80).length, name = /charset\s*=\s*["']?([\w-]+)/i.exec(String.fromCharCode(...b.subarray(0, 2000)))?.[1];
  if (name && !/utf-?8/i.test(name)) try { return new TextDecoder(name).decode(b); } catch { /* unknown name */ }
  // A few broken bytes in a UTF-8 file do not make it another encoding.
  const loose = new TextDecoder().decode(b), broken = (loose.match(/\ufffd/g) || []).length;
  if (broken < 0.02 * high) return loose;
  const best = ["windows-1256", "iso-8859-6", "windows-1252"].map((e) => { const t = new TextDecoder(e).decode(b.subarray(0, 60000)), q = surprise(t); return { e, cost: (q.arabicLetters > 20 ? q.arabic : 6) + (t.match(/[\ufffd\u0080-\u009f]/g) || []).length / Math.max(1, high) * 10 - (e === "windows-1256" ? 0.2 : 0) }; }).sort((x, y) => x.cost - y.cost)[0];
  return new TextDecoder(best.e).decode(b);
}

export function textBlocks(text) {
  const out = [];
  for (const part of text.replace(/\r\n?/g, "\n").replace(/\f/g, "\n\n").split(/\n[ \t]*\n+/)) {
    const lines = part.split("\n").map(tidy).filter(Boolean);
    if (lines.length) out.push({ kind: "text", text: lines.join("\n"), item: LIST_ITEM.test(lines[0]) || OPTION.test(lines[0]) });
  }
  return out;
}

/** Comma, semicolon or tab separated values. */
export function csvRows(text) {
  const head = text.slice(0, 5000), count = (c) => head.split("\n").slice(0, 20).map((l) => l.replace(/"[^"]*"/g, "").split(c).length - 1);
  const mark = ["\t", ";", ",", "|"].map((c) => { const n = count(c).filter((x) => x); return { c, score: n.length ? Math.min(...n) * n.length : 0 }; }).sort((a, b) => b.score - a.score)[0].c;
  const rows = [[""]];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], row = rows[rows.length - 1];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { row[row.length - 1] += '"'; i++; } else quoted = false; } else row[row.length - 1] += c; }
    else if (c === '"' && !row[row.length - 1].trim()) { quoted = true; row[row.length - 1] = ""; }
    else if (c === mark) row.push("");
    else if (c === "\n") rows.push([""]);
    else if (c !== "\r") row[row.length - 1] += c;
  }
  return trimRows(rows.map((r) => r.map((c) => c.trim().replace(/\n/g, "<br>"))));
}

/** Subtitles without their times; lines that overlap are said once. */
export function subtitles(text) {
  const said = [];
  for (const part of text.replace(/\r\n?/g, "\n").split(/\n[ \t]*\n+/)) {
    const lines = part.split("\n").filter((l) => !/-->/.test(l) && !/^\s*\d+\s*$/.test(l) && !/^(?:WEBVTT|NOTE|STYLE|Kind:|Language:)/.test(l));
    for (const l of lines) { const s = tidy(l.replace(/<[^>]+>/g, "").replace(/\{\\[^}]*\}/g, "")); if (s && s !== said[said.length - 1]) said.push(s); }
  }
  // Full sentences read better than half lines.
  const out = [];
  for (const s of said) { const last = out[out.length - 1]; if (last && last.length < 600 && !/[.!?؟…]$/.test(last)) out[out.length - 1] += ` ${s}`; else out.push(s); }
  return out.map((t) => ({ kind: "text", text: t }));
}

const SKIP = /^(?:fonttbl|colortbl|stylesheet|info|pict|object|themedata|colorschememapping|latentstyles|datastore|xmlnstbl|listtable|listoverridetable|rsidtbl|generator|filetbl|revtbl|mmathPr|fldinst|bkmkstart|bkmkend|header[lrf]?|footer[lrf]?|pntext|pntxta|pntxtb|pnseclvl|ftnsep\w*|aftnsep\w*|wgrffmtfilter|passwordhash|userprops|falt|panose|levelnumbers|leveltext|template|author|operator|sp|sn|sv|shpinst|nonshppict|bkmkpub|atrfstart|atrfend|atnid|atnauthor|annotation|private)$/;
const CHARSETS = { 0: "windows-1252", 1: "windows-1252", 128: "shift_jis", 129: "euc-kr", 134: "gbk", 136: "big5", 161: "windows-1253", 162: "windows-1254", 163: "windows-1258", 177: "windows-1255", 178: "windows-1256", 179: "windows-1256", 180: "windows-1256", 186: "windows-1257", 204: "windows-1251", 222: "windows-874", 238: "windows-1250" };

/** Rich Text Format. */
export function readRtf(b) {
  let s = "";
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); // bytes as they are
  const fonts = new Map(), page = /\\ansicpg(\d+)/.exec(s)?.[1], base = `windows-${page || 1252}`;
  const table = /\{\\fonttbl([\s\S]*?)\}\s*(?:\{\\(?:colortbl|stylesheet|\*)|\\)/.exec(s)?.[1] || "";
  for (const m of table.matchAll(/\\f(\d+)[^{}]*?\\fcharset(\d+)/g)) fonts.set(+m[1], CHARSETS[+m[2]] || base);
  const decoders = new Map(), decoder = (n) => { if (!decoders.has(n)) { let d; try { d = new TextDecoder(n); } catch { d = new TextDecoder("windows-1252"); } decoders.set(n, d); } return decoders.get(n); };
  const out = [], stack = [];
  let state = { skip: false, font: null, uc: 1, hidden: false, table: false }, text = "", raw = [], ignore = 0, row = [], rows = [], pageNo = 1;
  const settle = () => { if (raw.length) { text += decoder(fonts.get(state.font) || base).decode(Uint8Array.from(raw)); raw = []; } };
  const endTable = () => { if (rows.length) { const grid = trimRows(rows); if (grid[0]?.length > 1) out.push({ kind: "table", rows: grid, page: pageNo }); else for (const [t] of grid) out.push({ kind: "text", text: t.replace(/<br>/g, "\n"), page: pageNo }); rows = []; } };
  const endPara = () => { settle(); const t = tidy(text.replace(/ *\n */g, "\n")).replace(/^\n+|\n+$/g, ""); text = ""; return t; };
  const token = /\\([a-zA-Z]+)(-?\d+)? ?|\\'([0-9a-fA-F]{2})|\\([^a-zA-Z])|([{}])|([^\\{}\r\n]+)|[\r\n]+/g;
  let star = false;
  for (let m; (m = token.exec(s)); ) {
    const [, word, num, hex, sign, brace, plain] = m;
    if (brace === "{") { settle(); stack.push({ ...state }); star = false; continue; }
    if (brace === "}") { settle(); state = stack.pop() || state; star = false; continue; }
    if (sign === "*") { star = true; continue; }
    if (word) {
      if (star || SKIP.test(word)) { if ((star && !/^(?:shppict|shptxt|shpinst|shprslt|ud|upr)$/.test(word)) || SKIP.test(word)) state.skip = true; star = false; if (word === "bin") token.lastIndex += +num; continue; }
      const n = num === undefined ? null : +num;
      if (word === "bin") { token.lastIndex += n || 0; continue; }
      if (word === "f") { settle(); state.font = n; }
      else if (word === "uc") state.uc = n ?? 1;
      else if (word === "u") { if (!state.skip && !state.hidden) { settle(); text += String.fromCharCode(n < 0 ? n + 65536 : n); } ignore = state.uc; }
      else if (state.skip) continue;
      else if (word === "v") state.hidden = n !== 0;
      else if (word === "plain") state.hidden = false;
      else if (word === "par" || word === "sect") {
        if (state.table) { settle(); text += "\n"; }
        else { const t = endPara(); if (t) { endTable(); out.push({ kind: "text", text: t, item: LIST_ITEM.test(t) || OPTION.test(t), page: pageNo }); } }
      } else if (word === "line") { settle(); text += "\n"; }
      else if (word === "tab") { settle(); text += " "; }
      else if (word === "page") pageNo++;
      else if (word === "intbl") state.table = true;
      else if (word === "pard") { state.table = false; }
      else if (word === "cell") { row.push(endPara().replace(/\n/g, "<br>")); }
      else if (word === "row") { if (row.length) rows.push(row); row = []; }
      else { const c = { emdash: "—", endash: "–", bullet: "•", lquote: "‘", rquote: "’", ldblquote: "“", rdblquote: "”", emspace: " ", enspace: " " }[word]; if (c) { settle(); text += c; } }
      continue;
    }
    star = false;
    if (state.skip || state.hidden) continue;
    if (hex) { if (ignore > 0) { ignore--; continue; } raw.push(parseInt(hex, 16)); }
    else if (sign) { settle(); if (sign === "~") text += " "; else if (sign === "_") text += "-"; else if (/[\\{}]/.test(sign)) text += sign; else if (sign === "\n" || sign === "\r") text += "\n"; }
    else if (plain) { settle(); let t = plain; if (ignore > 0) { t = t.slice(ignore); ignore = 0; } if (/[\x80-\xff]/.test(t)) text += decoder(fonts.get(state.font) || base).decode(Uint8Array.from(t, (c) => c.charCodeAt(0))); else text += t; }
  }
  const t = endPara();
  endTable();
  if (t) out.push({ kind: "text", text: t, page: pageNo });
  return out.filter(Boolean);
}
