// A PDF file to pages of blocks. Decides for each page whether its stored text can
// be trusted, and reads the page as a picture when it cannot.

import { readGlyphs } from "./glyphs.js";
import { clusters } from "./lines.js";
import { repairFonts } from "./fonts.js";
import { layoutPage } from "../layout/page.js";
import { most } from "../layout/geometry.js";
import { gutterOf, byColumns } from "../layout/columns.js";
import { readPicture } from "../read-picture.js";
import { judge, blocksText } from "../text/quality.js";
import { TooBig } from "../office/xml.js";

/** Drawing commands arrive in pieces. A page that sends millions of them is a trap, not a page. */
async function drawing(page, env, layers) {
  const take = page._renderPageChunk;
  let stop;
  const over = new Promise((_, fail) => { stop = () => fail(new TooBig()); });
  if (take) page._renderPageChunk = function (chunk, state) { if (state.operatorList?.fnArray.length < 6e6) take.call(this, chunk, state); else stop(); };
  try { return await Promise.race([readGlyphs(page, env.OPS, layers), over]); } finally { delete page._renderPageChunk; }
}

/** Letters drawn from left to right by a program that does not know Arabic: mirror their places. */
const reversed = (list) => {
  const right = most(list, (c) => c.x1);
  return list.map((c) => ({ ...c, x0: right - c.x1, x1: right - c.x0, forward: true }));
};

function inspect(raw) {
  let seen = 0, hidden = 0, lost = 0;
  for (const g of raw.glyphs) {
    if (g.s && !g.s.trim()) continue;
    if (!g.s || /[\u0000-\u001f\ufffd]/.test(g.s) || (/[\ue000-\uf8ff]/.test(g.s) && !g.font.symbolic)) lost++;
    else if (g.mode === 3) hidden++;
    else seen++;
  }
  const page = raw.width * raw.height;
  const pictures = Math.min(1, raw.images.reduce((n, i) => n + (i.x1 - i.x0) * (i.y1 - i.y0), 0) / page);
  return { seen, hidden, lost, pictures, drawings: raw.boxes.length + raw.rules.length };
}

/**
 * @param doc an open pdf.js document
 * @param env { OPS, render(page, scale), reader }
 */
export async function readPage(doc, number, env, { ocr = "auto", layers = null, exam = false } = {}) {
  const page = await doc.getPage(number);
  const raw = await drawing(page, env, layers);
  repairFonts(raw.glyphs);
  const info = inspect(raw);
  const stored = info.seen + info.hidden;
  let list = clusters(raw), result = layoutPage({ ...raw, clusters: list }, { exam });
  const letters = exam && list.filter((c) => !c.space && !c.turn), gutter = exam && gutterOf(letters, result.rtl);
  if (gutter) { const parts = byColumns(list.filter((c) => !c.turn), gutter, result.rtl).map((own) => layoutPage({ ...raw, clusters: own, images: [] }, { rtl: result.rtl, exam: { gutter } })); result = { ...result, blocks: parts.flatMap((p) => p.blocks) }; } // (an exam in two columns)
  let text = blocksText(result.blocks), quality = judge(text);
  if (quality.badArabic) {
    const other = layoutPage({ ...raw, clusters: reversed(clusters(raw, true)), rules: [], boxes: [], images: [] }, { exam });
    const better = judge(blocksText(other.blocks));
    if (better.arabic < quality.arabic - 0.5) { result = other; quality = better; text = blocksText(other.blocks); }
  }
  const out = { number, width: raw.width, height: raw.height, source: "text", blocks: result.blocks, rtl: result.rtl, figures: result.images.length, notes: [] };

  const empty = stored < 12;
  const drawn = info.pictures > 0.06 || info.drawings > 30 || info.lost > 20;
  const damaged = info.lost > 0.08 * (stored + info.lost) && info.lost > 5;
  const mostlyPicture = info.pictures > 0.45 && info.seen < 260;
  const need = (empty && drawn) || quality.bad || damaged || mostlyPicture || ocr === "always";
  if (empty && !drawn) { if (!text.trim()) out.source = "empty"; }
  else if (need && ocr !== "never" && env.reader) {
    const read = await readPicture(page.getViewport({ scale: 1 }), (scale, turn) => env.render(page, scale, turn), env);
    const found = judge(blocksText(read.blocks));
    const usable = found.letters >= 8 && read.confidence >= 45;
    const wins = usable && (empty || ocr === "always" || (quality.bad && (found.arabic || found.latin) < (quality.badArabic ? quality.arabic : quality.latin) - 0.2) || (damaged && !found.bad) || (mostlyPicture && !quality.bad && found.letters > 1.6 * quality.letters) );
    if (wins) Object.assign(out, { source: "ocr", blocks: read.blocks, rtl: read.rtl, confidence: read.confidence, view: read.view });
    else if (quality.bad || (empty && found.letters > 30)) out.source = "unreadable";
    else if (empty) out.source = text.trim() ? "text" : "picture";
  } else if (need) out.source = quality.bad || empty ? "unreadable" : "text";
  if (out.source === "text" && info.lost > 0) out.notes.push("lost-letters");
  page.cleanup();
  return out;
}
