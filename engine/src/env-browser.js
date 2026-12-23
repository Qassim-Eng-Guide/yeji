// What the engine needs from a browser: pdf.js, a canvas and OCR workers. Everything
// comes from this site; no file and no text is ever sent anywhere.

import * as pdfjs from "../vendor/pdfjs/pdf.mjs";
import tesseract from "../vendor/tesseract/tesseract.js";
import { createReader } from "./ocr.js";
import { prepare, sheet as sheetOf } from "./picture.js";
import { TooBig } from "./office/xml.js";

const vendor = new URL("../vendor/", import.meta.url).href;
pdfjs.GlobalWorkerOptions.workerSrc = `${vendor}pdfjs/pdf.worker.mjs`;

const packs = new Map(); let tries = 0; // (a browser remembers an address that failed once: another try needs another address)
/** A data file of this site. Small binary files are packed together in one script, `pack.js`. */
async function load(folder, name) {
  if (!folder.endsWith("wasm")) {
    if (!packs.has(folder)) packs.set(folder, import(new URL(`../${folder}/pack.js${tries ? `?${tries}` : ""}`, import.meta.url).href).catch((e) => { packs.delete(folder); tries++; throw e; }));
    const text = (await packs.get(folder)).default[name];
    if (text) return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  }
  const answer = await fetch(new URL(`../${folder}/${name}`, import.meta.url));
  if (!answer.ok) throw new Error(`failed to fetch ${name}`);
  return new Uint8Array(await answer.arrayBuffer());
}

const folders = { cMapUrl: "cmaps", standardFontDataUrl: "standard_fonts", wasmUrl: "wasm" };
class Data {
  fetch({ kind, filename }) { return load(`vendor/pdfjs/${folders[kind]}`, filename); }
}

/** `work`, or a failure when the PDF engine gives no sign of life for a minute and a half. The ticks stop while the device sleeps. */
function within(work, alive) {
  let silent = 0, timer;
  const lost = new Promise((_, fail) => {
    timer = setInterval(() => { if (++silent > 30) fail(new TooBig()); else alive?.().then(() => { silent = 0; }, () => {}); }, 3000);
  });
  return Promise.race([work, lost]).finally(() => clearInterval(timer));
}

/** Hands a file to the PDF engine piece by piece, as the engine asks for them: the pictures of a large file are never even read for its text. */
class Pieces extends pdfjs.PDFDataRangeTransport {
  constructor(file) { super(file.size, null); this.file = file; this.failed = new Promise((_, fail) => { this.fail = fail; }); this.failed.catch(() => {}); } // `failed`: the file was moved, changed or lost meanwhile
  async requestDataRange(begin, end) { try { this.onDataRange(begin, new Uint8Array(await this.file.slice(begin, end).arrayBuffer())); } catch (error) { this.fail(error); } }
}

/** Opens a PDF in a thread of its own, which can be ended even when a file keeps it busy for ever. */
export async function openPdf(data, password, more = {}) {
  const range = data instanceof Blob ? new Pieces(data) : null, sound = (work) => { if (!range) return work; work.catch(() => {}); return Promise.race([work, range.failed]); };
  const worker = new pdfjs.PDFWorker({ verbosity: 0 }), task = pdfjs.getDocument({
    worker, ...(range ? { range, rangeChunkSize: 2 ** 17, disableAutoFetch: true, disableStream: true } : { data: data.slice() }), password, fontExtraProperties: true, verbosity: 0, isEvalSupported: false, maxImageSize: 1.5e8, useWorkerFetch: false, BinaryDataFactory: Data,
    cMapUrl: `${vendor}pdfjs/cmaps/`, cMapPacked: true, standardFontDataUrl: `${vendor}pdfjs/standard_fonts/`, wasmUrl: `${vendor}pdfjs/wasm/`, ...more,
  });
  const close = async () => { await Promise.race([task.destroy().catch(() => {}), new Promise((next) => setTimeout(next, 1000))]); worker.destroy(); };
  task.promise.catch(() => {}); // heard below
  try {
    await worker.promise; // over a slow connection the engine itself may take minutes to arrive
    const doc = await within(sound(task.promise));
    doc.close = close;
    doc.sound = sound; doc.within = (work) => within(sound(work), () => doc.getPageLayout());
    return doc;
  } catch (error) { close(); throw error; }
}

// ---- pictures -------------------------------------------------------------------------

let helper = null, count = 0;
const waiting = new Map();
function clean(image, { look, paper } = {}) {
  helper ??= (() => {
    try {
      const w = new Worker(new URL("./picture-worker.js", import.meta.url), { type: "module" });
      w.onmessage = ({ data }) => { waiting.get(data.id)?.done(data); waiting.delete(data.id); };
      w.onerror = () => { helper = false; for (const j of waiting.values()) j.fail(); waiting.clear(); };
      return w;
    } catch { return false; }
  })();
  const { width, height } = image;
  if (!helper) return look ? sheetOf(image, look) : prepare(image, paper);
  return new Promise((done, fail) => {
    const id = ++count;
    waiting.set(id, { done, fail: () => fail(new Error("picture worker")) });
    helper.postMessage({ id, pixels: image.data.buffer, width, height, look, paper }, [image.data.buffer]);
  });
}

function sheet(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(width));
  canvas.height = Math.max(1, Math.ceil(height));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}
async function finish({ canvas, ctx }, paper) {
  const take = () => ctx.getImageData(0, 0, canvas.width, canvas.height);
  let ready;
  try { ready = await clean(take(), { paper }); } catch { ready = prepare(take(), paper); }
  canvas.width = canvas.height = 0; // phones run out of canvas memory quickly
  return { ...ready, file: ready.file };
}

/** The picture of a page as a scanner would give it. See `sheet` in picture.js. */
export async function scan({ canvas, ctx }, look) {
  const { width, height } = canvas, take = () => ctx.getImageData(0, 0, width, height); let seen;
  try { seen = await clean(take(), { look }); } catch { seen = sheetOf(take(), look); }
  canvas.width = canvas.height = 0;
  return { ...seen, width, height };
}

export async function render(page, scale, turn = 0, paper = false) {
  const s = await paint(page, scale, turn);
  return finish(s, paper);
}
/** A page as a canvas, also used to show the original beside its text. */
export async function paint(page, scale, turn = 0) {
  const view = page.getViewport({ scale, rotation: (page.rotate + turn) % 360 }), s = sheet(view.width, view.height);
  await page.render({ canvas: s.canvas, canvasContext: s.ctx, viewport: view, intent: "print" }).promise; // (drawing for the screen stops while the tab is hidden)
  return s;
}

export async function openImage(bytes, type) {
  const blob = new Blob([bytes], { type });
  let image;
  try { image = await createImageBitmap(blob, { imageOrientation: "from-image" }); } catch {
    image = new Image();
    const url = URL.createObjectURL(blob);
    try { image.src = url; await image.decode(); } catch { throw new Error(/heic|tiff/.test(type) ? "المتصفح لا يفتح هذا النوع من الصور؛ احفظها JPG" : "الصورة لا تفتح"); } finally { setTimeout(() => URL.revokeObjectURL(url), 60000); }
  }
  const width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
  return {
    width, height,
    close: () => image.close?.(),
    async draw(scale, turn = 0, paper = false) { return finish(this.paint(scale, turn), paper); },
    paint(scale, turn = 0) {
      const w = width * scale, h = height * scale, side = turn % 180 !== 0, s = sheet(side ? h : w, side ? w : h);
      s.ctx.imageSmoothingQuality = "high";
      s.ctx.translate(s.canvas.width / 2, s.canvas.height / 2);
      s.ctx.rotate((turn * Math.PI) / 180);
      s.ctx.drawImage(image, -w / 2, -h / 2, w, h);
      return s;
    },
  };
}

// ---- OCR ------------------------------------------------------------------------------

const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

// Two pages at a time on a phone or laptop with the cores and memory for it, three on a larger computer.
const cores = navigator.hardwareConcurrency || 2, memory = navigator.deviceMemory || (cores > 4 ? 6 : 2);
const lanes = cores >= 8 && memory >= 8 && matchMedia("(pointer:fine)").matches ? 3 : cores >= 4 && memory >= 4 ? 2 : 1;

export const reader = () => createReader(async (lang) => {
  const core = WebAssembly.validate(SIMD) ? "tesseract-core-simd-lstm.wasm.js" : "tesseract-core-lstm.wasm.js";
  const worker = await (async () => tesseract.createWorker([{ code: lang, data: await load("models", `${lang}.traineddata`) }], 1, {
    workerPath: `${vendor}tesseract/worker.js`, corePath: `${vendor}tesseract/${core}`, gzip: false, cacheMethod: "none", workerBlobURL: false,
  }))().catch((error) => { throw new Error(`failed to fetch the picture reader (${error?.message || error})`); });
  await worker.setParameters({ user_defined_dpi: "200" });
  return worker;
}, lanes);

export const env = () => ({ OPS: pdfjs.OPS, openPdf, openImage, render, reader: reader(), lanes });
