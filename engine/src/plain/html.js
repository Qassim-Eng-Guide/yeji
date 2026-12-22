// Web pages and e-books to blocks. A forgiving reader: real pages are rarely valid.

import { decode } from "../office/xml.js";
import { trimRows } from "../office/table.js";
import { most } from "../layout/geometry.js";
import { LIST_ITEM, tidy } from "../text/arabic.js";

const NAMED = { nbsp: " ", ensp: " ", emsp: " ", thinsp: " ", copy: "©", reg: "®", trade: "™", laquo: "«", raquo: "»", ndash: "–", mdash: "—", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•", middot: "·", times: "×", divide: "÷", plusmn: "±", deg: "°", micro: "µ", para: "¶", sect: "§", euro: "€", pound: "£", cent: "¢", yen: "¥", frac12: "½", frac14: "¼", frac34: "¾", sup2: "²", sup3: "³", sup1: "¹", larr: "←", rarr: "→", uarr: "↑", darr: "↓", harr: "↔", rArr: "⇒", lArr: "⇐", hArr: "⇔", le: "≤", ge: "≥", ne: "≠", asymp: "≈", equiv: "≡", infin: "∞", sum: "∑", prod: "∏", radic: "√", int: "∫", part: "∂", alpha: "α", beta: "β", gamma: "γ", delta: "δ", Delta: "Δ", epsilon: "ε", eta: "η", theta: "θ", lambda: "λ", mu: "μ", pi: "π", rho: "ρ", sigma: "σ", Sigma: "Σ", tau: "τ", phi: "φ", omega: "ω", Omega: "Ω", zwnj: "", zwj: "", lrm: "", rlm: "", shy: "", eacute: "é", egrave: "è", agrave: "à", ccedil: "ç", uuml: "ü", ouml: "ö", auml: "ä", szlig: "ß", ntilde: "ñ", check: "✓", dagger: "†" };
const entities = (s) => decode(s).replace(/&(\w+);/g, (m, n) => NAMED[n] ?? m);

const DROP = /^(?:script|style|noscript|template|svg|head|iframe|object|canvas|select|button|nav|title)$/;
const BLOCK = /^(?:address|article|aside|blockquote|body|center|dd|details|dialog|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|html|legend|li|main|ol|p|pre|section|summary|table|tbody|td|tfoot|th|thead|tr|ul|caption)$/;
const EMPTY = /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/;
const TOKEN = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[([\s\S]*?)\]\]>|<[!?][^>]*>|<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s=>"'/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?|\s*\/(?!>)|\s+)*)\s*(\/?)>|[^<]+|</g;

export function readHtml(html) {
  const root = { rows: null, out: [] }, title = entities(/<title[^>]*>([^<]*)</i.exec(html)?.[1] || "").trim();
  const lists = [], tables = [];
  let mark = 0, text = "", level = 0, label = "", pre = 0, out = root.out, dropped = null, depth = 0;
  const flush = () => {
    const s = pre ? text.replace(/^\n+|\s+$/g, "") : tidy(text.replace(/[ \t\r\f]*\n[ \t\r\f]*/g, "\n").replace(/[ \t\r\f]+/g, " ")).replace(/^\n+|\n+$/g, "");
    text = "";
    if (!s) return;
    out.push({ kind: "text", text: (label ? `${label} ` : "") + s, level, item: !!label || LIST_ITEM.test(s) });
    label = "";
  };
  const endCell = () => { const t = tables[tables.length - 1]; if (!t?.cell) return; flush(); t.row.push({ blocks: t.cell, span: t.span }); t.cell = null; out = t.outer; };
  const endRow = () => { const t = tables[tables.length - 1]; if (!t) return; endCell(); if (t.row?.length) t.rows.push(t.row); t.row = []; };
  TOKEN.lastIndex = 0;
  for (let m; (m = TOKEN.exec(html)); ) {
    const [all, cdata, close, name] = m;
    if (cdata !== undefined) { if (!dropped) text += cdata; continue; }
    if (name === undefined) {
      if (all[0] === "<" && all.length > 1) continue;
      if (!dropped) text += entities(pre ? all : all.replace(/\s+/g, " "));
      continue;
    }
    const tag = name.toLowerCase().replace(/^\w+:/, ""), attrs = m[4] || "";
    if (dropped) { if (tag === dropped) { depth += close ? -1 : m[5] ? 0 : 1; if (depth <= 0) dropped = null; } continue; }
    if (DROP.test(tag) && !close && !m[5]) {
      dropped = tag; depth = 1;
      if (/^(?:script|style)$/.test(tag)) { const end = html.toLowerCase().indexOf(`</${tag}`, TOKEN.lastIndex); TOKEN.lastIndex = end < 0 ? html.length : end; }
      continue;
    }
    if (tag === "br") { text += "\n"; continue; }
    if (tag === "img") { const alt = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs); const s = entities(alt?.[1] ?? alt?.[2] ?? "").trim(); if (s.length > 2) text += ` [صورة: ${s}] `; continue; }
    if (tag === "sup" || tag === "sub") { if (!close) mark = text.length; else { const s = text.slice(mark).trim(); if (/^[\w+−-]{1,4}$/.test(s) && /[\w)]$/.test(text.slice(0, mark))) text = text.slice(0, mark) + (tag === "sup" ? "^" : "_") + s; } continue; }
    if (!BLOCK.test(tag)) continue;
    if (/^h[1-6]$/.test(tag)) { flush(); level = close ? 0 : +tag[1]; continue; }
    if (tag === "pre") { flush(); pre += close ? -1 : 1; pre = Math.max(0, pre); continue; }
    if (tag === "ul" || tag === "ol") { flush(); if (close) lists.pop(); else lists.push({ ordered: tag === "ol", n: +(/\bstart\s*=\s*["']?(\d+)/i.exec(attrs)?.[1] || 1) - 1, type: /\btype\s*=\s*["']?([aAiI1])/.exec(attrs)?.[1] }); continue; }
    if (tag === "li") {
      flush();
      if (!close) { const l = lists[lists.length - 1]; label = `${"  ".repeat(Math.max(0, lists.length - 1))}${l?.ordered ? `${++l.n}.` : "•"}`; } else label = "";
      continue;
    }
    if (tag === "table") {
      flush();
      if (!close) { tables.push({ rows: [], row: [], cell: null, outer: out }); continue; }
      endRow();
      const t = tables.pop();
      if (t) { out = t.outer; for (const b of asBlocks(t.rows)) out.push(b); }
      continue;
    }
    if (tag === "tr") { flush(); endRow(); continue; }
    if (tag === "td" || tag === "th") { flush(); endCell(); const t = tables[tables.length - 1]; if (!close && t) { t.cell = []; t.span = +(/\bcolspan\s*=\s*["']?(\d+)/i.exec(attrs)?.[1] || 1); out = t.cell; } continue; }
    if (EMPTY.test(tag) || BLOCK.test(tag)) flush();
  }
  flush();
  while (tables.length) { endRow(); const t = tables.pop(); out = t.outer; for (const b of asBlocks(t.rows)) out.push(b); }
  return { title, blocks: root.out };
}
const inCell = (blocks) => blocks.map((b) => (b.kind === "table" ? b.rows.map((r) => r.filter(Boolean).join(" / ")).join("<br>") : b.text.replace(/\n/g, "<br>"))).join("<br>");

/** Real tables stay tables; tables used to place things on a page become plain blocks. */
function asBlocks(rows) {
  const cells = rows.flat().filter((c) => c.blocks.length), wide = most(rows, (r) => r.filter((c) => c.blocks.length).length);
  const layout = wide < 2 || cells.some((c) => c.blocks.length > 12) || (cells.length < 4 && cells.some((c) => c.blocks.some((b) => b.kind === "table")));
  if (layout) return cells.flatMap((c) => c.blocks);
  const grid = trimRows(rows.map((r) => r.flatMap((c) => [inCell(c.blocks), ...Array(Math.min(50, c.span) - 1).fill("")])));
  return grid.length ? [{ kind: "table", rows: grid }] : [];
}
