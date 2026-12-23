// A page that exists only as a picture: find its size and direction, read it, lay it out.

import { layoutPage } from "./layout/page.js";
import { asPage } from "./ocr.js";

const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1] || 0;

/**
 * @param view size of the page in points
 * @param draw (scale, turn) => Promise<{file, rules}> renders the page for reading
 */
export async function readPicture(view, draw, env) {
  const long = Math.max(view.width, view.height), short = Math.min(view.width, view.height);
  const fit = (dpi) => Math.min(dpi / 72, 4200 / long, 3400 / short);
  const first = Math.max(fit(200), Math.min(fit(400), 1200 / short)); // small pages are often phone pictures
  let best = null;
  const value = (r) => r.confidence * Math.min(200, r.words.length), began = Date.now(), turns = [0, 90, 270, 180];
  for (let k = 0; k < turns.length; k++) {
    const turn = turns[k], read = await env.reader.read(await draw(first, turn));
    if (!k && read.confidence < 36 && read.words.length > 20 && middle(read.words.map((w) => (100 * (w.x1 - w.x0)) / Math.max(1, w.y1 - w.y0))) > 150) turns.splice(1, 3, 180, 90, 270); // its lines run across: it stands on its head
    if (!best || value(read) > value(best) * 1.15) best = { ...read, turn, scale: first };
    if (best.confidence >= 62 && best.words.length > 3) break;
    if (best.confidence >= 36 && best.words.length >= 60) break; // (turned the wrong way, a page of words gives under 10)
    if (turn === 0 && read.words.length < 2) break; // no text to turn
    if (Date.now() - began > (env.patient ? (best.confidence < 36 ? 300000 : 45000) : best.confidence < 25 ? 7000 : 25000)) break; // a drawing that takes long and says nothing (but an exam says something: on a slow device its other directions are waited for)
  }
  // Small print needs a closer look.
  const high = middle(best.words.map((w) => w.high));
  const closer = Math.min(first * Math.min(3, Math.max(1.5, 32 / Math.max(8, high))), fit(450));
  if (best.words.length > 1 && best.confidence > 20 && (best.confidence < 74 || high < 21) && closer > first * 1.2 && Date.now() - began < 40000) {
    const read = await env.reader.read(await draw(closer, best.turn));
    if (read.confidence > best.confidence + 1.5) best = { ...read, turn: best.turn, scale: closer };
  }
  const sideways = best.turn % 180 !== 0;
  const size = { width: sideways ? view.height : view.width, height: sideways ? view.width : view.height };
  const { places, ...sheet } = asPage(best, best.scale), result = layoutPage({ ...size, glyphs: [], boxes: [], images: [], ...sheet, ocr: true });
  return { ...result, ...size, confidence: best.confidence, view: { ...size, turn: best.turn, tilt: best.tilt, lines: places } };
}
