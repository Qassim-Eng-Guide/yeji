// PowerPoint files (.pptx) to one page for each slide.

import { attr, child, children, find, findAll, isOn, path, relation, textOf } from "./xml.js";
import { equation } from "./math.js";
import { counter } from "./numbering.js";
import { chartTable, smartArt } from "./drawing.js";
import { cellOf, trimRows, span } from "./table.js";
import { isSymbolFont, symbolOf } from "../text/symbols.js";
import { isRtl, isLtr, tidy } from "../text/arabic.js";

const AUTO = { arabicPeriod: ["decimal", "", "."], arabicParenR: ["decimal", "", ")"], arabicParenBoth: ["decimal", "(", ")"], arabicPlain: ["decimal", "", ""], alphaLcPeriod: ["lowerLetter", "", "."], alphaLcParenR: ["lowerLetter", "", ")"], alphaLcParenBoth: ["lowerLetter", "(", ")"], alphaUcPeriod: ["upperLetter", "", "."], alphaUcParenR: ["upperLetter", "", ")"], alphaUcParenBoth: ["upperLetter", "(", ")"], romanLcPeriod: ["lowerRoman", "", "."], romanLcParenR: ["lowerRoman", "", ")"], romanLcParenBoth: ["lowerRoman", "(", ")"], romanUcPeriod: ["upperRoman", "", "."], romanUcParenR: ["upperRoman", "", ")"], romanUcParenBoth: ["upperRoman", "(", ")"], arabic1Minus: ["arabicAlpha", "", "-"], arabic2Minus: ["arabicAbjad", "", "-"], arabicDbPeriod: ["decimal", "", "."], arabicDbPlain: ["decimal", "", ""], hebrew2Minus: ["hebrew1", "", "-"] };

export function readPptx(pack) {
  const main = pack.main("ppt/presentation.xml"), show = child(pack.xml(main), "presentation");
  if (!show) throw new Error("not a PowerPoint file");
  const links = pack.links(main);
  const size = child(show, "sldSz"), ctx = { pack, width: +(attr(size, "cx") || 9144000), height: +(attr(size, "cy") || 6858000), layouts: new Map() };
  const list = children(child(show, "sldIdLst"), "sldId").map((s) => links.get(relation(s))?.target).filter((t) => t && pack.has(t));
  const files = list.length ? list : pack.list(/^ppt\/slides\/slide\d+\.xml$/).sort((a, b) => a.match(/\d+/) - b.match(/\d+/));
  const pages = files.map((file, i) => {
    try { return slide(file, i + 1, ctx); } catch (error) {
      return { number: i + 1, source: "unreadable", blocks: [], notes: [String(error?.message || error)], styled: true };
    }
  });
  return { kind: "pptx", title: pack.title(), total: files.length, pages, unit: "slide" };
}

function slide(file, number, ctx) {
  const root = child(ctx.pack.xml(file), "sld"), links = ctx.pack.links(file);
  const layout = [...links.values()].find((l) => l.type === "slideLayout")?.target;
  const here = { ...ctx, links, holders: placeholders(layout, ctx) };
  const items = shapes(path(root, "cSld", "spTree"), here, (b) => b);
  const blocks = arrange(items).flatMap((s) => s.blocks);
  const notes = [...links.values()].find((l) => l.type === "notesSlide")?.target;
  if (notes && ctx.pack.has(notes)) {
    const tree = path(child(ctx.pack.xml(notes), "notes"), "cSld", "spTree");
    const said = children(tree, "sp").filter((s) => attr(find(s, "ph"), "type") === "body").flatMap((s) => textBody(child(s, "txBody"), here, null)).map((b) => b.text).join("\n").trim();
    if (said) blocks.push({ kind: "text", text: `ملاحظات المتحدث: ${said}` });
  }
  return { number, label: `شريحة ${number}`, source: blocks.length ? "text" : "empty", styled: true, blocks, notes: [], hidden: attr(root, "show") === "0", width: 0, height: 0 };
}

/** Places that a slide inherits from its layout and master. */
function placeholders(layout, ctx) {
  if (!layout || !ctx.pack.has(layout)) return new Map();
  if (ctx.layouts.has(layout)) return ctx.layouts.get(layout);
  const out = new Map();
  const master = [...ctx.pack.links(layout).values()].find((l) => l.type === "slideMaster")?.target;
  for (const [file, name] of [[master, "sldMaster"], [layout, "sldLayout"]]) {
    if (!file || !ctx.pack.has(file)) continue;
    for (const s of children(path(child(ctx.pack.xml(file), name), "cSld", "spTree"), "sp")) {
      const ph = find(child(s, "nvSpPr"), "ph"), box = place(child(s, "spPr"));
      if (!ph) continue;
      const type = attr(ph, "type") || "obj", list = path(s, "txBody", "lstStyle");
      const known = { box: box || out.get(type)?.box, list };
      out.set(type, known);
      if (attr(ph, "idx") !== undefined) out.set(`#${attr(ph, "idx")}`, known);
    }
  }
  ctx.layouts.set(layout, out);
  return out;
}

function place(spPr) {
  const x = child(spPr, "xfrm"), off = child(x, "off"), ext = child(x, "ext");
  if (!off || !ext) return null;
  const x0 = +attr(off, "x"), y0 = +attr(off, "y");
  return { x0, y0, x1: x0 + +attr(ext, "cx"), y1: y0 + +attr(ext, "cy") };
}

/** Everything on a slide that carries words: `{box, title, blocks}`. */
function shapes(tree, ctx, move) {
  const out = [];
  for (const s of tree?.kids || []) {
    if (typeof s === "string") continue;
    const hidden = attr(find(child(s, "nvSpPr") || child(s, "nvPicPr") || child(s, "nvGrpSpPr") || child(s, "nvGraphicFramePr"), "cNvPr"), "hidden");
    if (hidden === "1" || hidden === "true") continue;
    if (s.name === "sp" || s.name === "cxnSp") {
      const ph = find(child(s, "nvSpPr"), "ph"), type = ph && (attr(ph, "type") || "obj");
      if (/^(?:sldNum|dt|ftr|hdr)$/.test(type || "")) continue;
      const from = ph && (ctx.holders.get(`#${attr(ph, "idx")}`) || ctx.holders.get(type) || ctx.holders.get({ ctrTitle: "title", subTitle: "body", obj: "body" }[type]));
      const title = type === "title" || type === "ctrTitle";
      const blocks = textBody(child(s, "txBody"), ctx, title);
      const fill = relation(find(child(s, "spPr"), "blip"), "embed");
      const box = place(child(s, "spPr"));
      if (fill && ctx.links.get(fill)) blocks.push(picture(ctx.links.get(fill), box && move(box), ctx));
      if (blocks.length) out.push({ box: box ? move(box) : from?.box || null, title, blocks });
    } else if (s.name === "grpSp") {
      const x = path(s, "grpSpPr", "xfrm"), off = child(x, "off"), ext = child(x, "ext"), cOff = child(x, "chOff"), cExt = child(x, "chExt");
      const scale = (a) => { const c = +attr(cExt, a); return c ? +attr(ext, a) / c : 1; };
      const kx = cExt ? scale("cx") : 1, ky = cExt ? scale("cy") : 1;
      const turn = off && cOff ? (b) => move({ x0: +attr(off, "x") + (b.x0 - +attr(cOff, "x")) * kx, x1: +attr(off, "x") + (b.x1 - +attr(cOff, "x")) * kx, y0: +attr(off, "y") + (b.y0 - +attr(cOff, "y")) * ky, y1: +attr(off, "y") + (b.y1 - +attr(cOff, "y")) * ky }) : move;
      const inside = arrange(shapes(s, ctx, turn));
      if (inside.length) out.push({ box: union(inside.map((i) => i.box)), title: false, blocks: inside.flatMap((i) => i.blocks) });
    } else if (s.name === "pic") {
      const l = ctx.links.get(relation(find(s, "blip"), "embed")), box = place(child(s, "spPr"));
      if (l && !l.external) out.push({ box: box && move(box), title: false, blocks: [picture(l, box && move(box), ctx)] });
    } else if (s.name === "graphicFrame") {
      const box = place({ kids: [child(s, "xfrm")].filter(Boolean) }), data = path(s, "graphic", "graphicData"), blocks = [];
      const tbl = child(data, "tbl"), chart = child(data, "chart"), art = child(data, "relIds");
      if (tbl) blocks.push(...table(tbl, ctx));
      else if (chart) blocks.push(...(chartTable(ctx.pack, ctx.links.get(relation(chart))?.target || "") || []));
      else if (art) blocks.push(...smartArt(ctx.pack, ctx.links.get(relation(art, "dm"))?.target || ""));
      else for (const blip of findAll(data, "blip")) { const l = ctx.links.get(relation(blip, "embed")); if (l && !l.external) blocks.push(picture(l, box && move(box), ctx)); }
      if (blocks.length) out.push({ box: box && move(box), title: false, blocks });
    } else if (s.name === "AlternateContent") {
      for (const c of [...children(s, "Choice"), ...children(s, "Fallback")]) { const got = shapes(c, ctx, move); if (got.length) { out.push(...got); break; } }
    }
  }
  return out;
}

const picture = (link, box, ctx) => ({ kind: "image", file: link.target, share: box ? Math.min(1, ((box.x1 - box.x0) * (box.y1 - box.y0)) / (ctx.width * ctx.height)) : 0.1 });
function union(boxes) {
  const b = boxes.filter(Boolean);
  return b.length ? { x0: Math.min(...b.map((x) => x.x0)), y0: Math.min(...b.map((x) => x.y0)), x1: Math.max(...b.map((x) => x.x1)), y1: Math.max(...b.map((x) => x.y1)) } : null;
}

/** Shapes in reading order: the title, then rows from the top, each from the side its language starts. */
export function arrange(items) {
  const text = items.flatMap((i) => i.blocks).map((b) => b.text || (b.rows || []).flat().join(" ")).join(" ");
  let r = 0, l = 0;
  for (const c of text) if (isRtl(c)) r++; else if (isLtr(c)) l++;
  const rtl = r >= 0.4 * l && r > 0;
  const titles = items.filter((i) => i.title), placed = items.filter((i) => !i.title && i.box), loose = items.filter((i) => !i.title && !i.box);
  return [...titles, ...cut(placed, rtl, 0), ...loose];
}

/** Split where nothing crosses: across first, then down, again and again. */
function cut(items, rtl, depth) {
  if (items.length < 2 || depth > 20) return items;
  const split = (from, to) => {
    const sorted = [...items].sort((a, b) => a.box[from] - b.box[from]), groups = [];
    let end = -Infinity;
    for (const i of sorted) {
      const slack = 0.12 * (i.box[to] - i.box[from]);
      if (i.box[from] >= end - slack) groups.push([]);
      groups[groups.length - 1].push(i);
      end = Math.max(end, i.box[to]);
    }
    return groups;
  };
  const rows = split("y0", "y1"), cols = split("x0", "x1");
  // Two tall columns are read one after the other; a grid is read row by row.
  const pairs = rows.length === 2 && cols.length <= 6 && cols.every((c) => c.length === 2); // a heading over each text, or a picture over its caption
  const columns = cols.length > 1 && (pairs || cols.length <= 3) && (pairs || rows.length < 2 || (cols.every((c) => c.length > 1) && !even(rows, cols.length)));
  if (columns) return (rtl ? [...cols].reverse() : cols).flatMap((g) => cut(g, rtl, depth + 1));
  if (rows.length > 1) return rows.flatMap((g) => cut(g, rtl, depth + 1));
  return [...items].sort((a, b) => (Math.abs(a.box.y0 - b.box.y0) > 0.3 * Math.min(a.box.y1 - a.box.y0, b.box.y1 - b.box.y0) ? a.box.y0 - b.box.y0 : rtl ? b.box.x1 - a.box.x1 : a.box.x0 - b.box.x0));
}
const even = (rows, n) => rows.filter((r) => r.length === n).length > 0.6 * rows.length;

/** Paragraphs of a shape with their bullets and automatic numbers. */
function textBody(body, ctx, title) {
  const out = [], counts = [];
  for (const p of children(body, "p")) {
    const pPr = child(p, "pPr"), lvl = span(attr(pPr, "lvl"), 0) % 9, auto = child(pPr, "buAutoNum"), char = child(pPr, "buChar");
    let text = "";
    const add = (node) => {
      for (const k of node.kids) {
        if (typeof k === "string") continue;
        if (k.name === "r" || (k.name === "fld" && !/slidenum|datetime/.test(attr(k, "type") || ""))) {
          // The "sym" font serves private codes only; ordinary letters follow the Latin font.
          const latin = attr(child(child(k, "rPr"), "latin"), "typeface") || "", sign = attr(child(child(k, "rPr"), "sym"), "typeface") || latin;
          const s = children(k, "t").map(textOf).join("");
          text += isSymbolFont(latin) || /[\uf000-\uf0ff]/.test(s) ? [...s].map((c) => symbolOf(c, /[\uf000-\uf0ff]/.test(c) ? sign : latin) ?? c).join("") : s;
        } else if (k.name === "br") text += "\n";
        else if (k.name === "tab") text += " ";
        else if (k.name === "oMath" || k.name === "oMathPara") text += ` ${equation(k)} `;
        else if (k.name === "AlternateContent") { const c = child(k, "Choice") || child(k, "Fallback"); if (c) add(c); }
        else if (k.name === "m") add(k);
      }
    };
    add(p);
    text = tidy(text.replace(/[\v\u2028]/g, "\n").replace(/ *\n */g, "\n")).replace(/^\n+|\n+$/g, "");
    if (!text) { if (!auto) counts.length = 0; continue; }
    if (title) { out.push(text.replace(/\n/g, " ")); continue; }
    let label = "";
    if (auto) {
      const [format, open, close] = AUTO[attr(auto, "type")] || AUTO.arabicPeriod, start = +(attr(auto, "startAt") || 1);
      counts[lvl] = counts[lvl]?.start === start && counts[lvl].type === attr(auto, "type") ? { ...counts[lvl], n: counts[lvl].n + 1 } : { start, type: attr(auto, "type"), n: start };
      counts.length = lvl + 1;
      label = `${open}${counter(counts[lvl].n, format)}${close}`;
    } else {
      counts.length = Math.min(counts.length, lvl);
      if (char) { const s = symbolOf(attr(char, "char") || "", attr(child(pPr, "buFont"), "typeface") || "") ?? attr(char, "char"); label = /^[✓✗☑☒□➢→-]$/u.test(s) ? s : "•"; }
      else if (lvl > 0 && !child(pPr, "buNone")) label = "•";
    }
    out.push({ kind: "text", text: `${"  ".repeat(lvl)}${label ? `${label} ` : ""}${text}`, item: true });
  }
  if (title) return out.length ? [{ kind: "text", text: out.join(" "), level: 2 }] : [];
  if (out.length) out[0].item = /^\s*(?:[•✓✗☑☒□➢→-]|\(?[\p{L}\d]{1,4}[.)-])\s/u.test(out[0].text); // a new shape starts a new paragraph
  return out;
}

function table(tbl, ctx) {
  const rows = [];
  children(tbl, "tr").forEach((tr, r) => {
    const row = [];
    for (const tc of children(tr, "tc")) {
      if (isOn({ at: { val: attr(tc, "hMerge") || "0" } })) { row.push(""); continue; }
      if (isOn({ at: { val: attr(tc, "vMerge") || "0" } })) { const above = rows[r - 1]?.[row.length] || ""; row.push(above.length <= 60 ? above : ""); continue; }
      row.push(textBody(child(tc, "txBody"), ctx, null).map(cellOf).join("<br>"));
    }
    rows.push(row);
  });
  const kept = trimRows(rows);
  if (!kept.length) return [];
  if (kept[0].length === 1) return kept.map(([text]) => ({ kind: "text", text: text.replace(/<br>/g, "\n") }));
  return [{ kind: "table", rows: kept }];
}
