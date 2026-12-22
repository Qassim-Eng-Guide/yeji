import { readPage } from "./read.js";
import { assemble } from "../document.js";
import { TooBig } from "../office/xml.js";

/**
 * Reads a PDF file.
 * @param {Uint8Array} bytes
 * @param {object} env from env-node.js or env-browser.js
 * @param {{ocr?: "auto"|"never"|"always", password?: string, pages?: number[], onPage?: Function, signal?: AbortSignal}} options
 *   `onPage(done, total, page)` runs after every page
 */
export async function readPdf(bytes, env, { onPage, signal, password, pages: only, ...options } = {}) {
  const doc = await env.openPdf(bytes, password);
  let over = false;
  try {
    const wanted = Array.from({ length: doc.numPages }, (_, i) => i + 1).filter((n) => !only || only.includes(n)), read = [];
    let next = 0, done = 0, layers = null;
    const lost = (n, why) => ({ number: n, source: "unreadable", blocks: [], notes: [why], width: 0, height: 0 });
    const one = async (n) => {
      try {
        return await readPage(doc, n, env, { ...options, layers });
      } catch (error) { // one bad page must not cost the rest of the file
        if (error instanceof TooBig) throw error;
        return lost(n, String(error?.message || error));
      }
    };
    // Scanned pages take seconds each, so a few are read at the same time where the device allows it.
    const lane = async () => {
      while (next < wanted.length && !over) {
        const k = next++, page = await one(wanted[k]);
        if (over) return;
        read[k] = page;
        await onPage?.(++done, wanted.length, page);
      }
    };
    const reading = (async () => {
      layers = await doc.getOptionalContentConfig().catch(() => null);
      await Promise.all(Array.from({ length: Math.max(1, Math.min(env.lanes || 1, wanted.length)) }, lane));
    })();
    const stopped = new Promise((stop) => { if (signal?.aborted) stop(); signal?.addEventListener("abort", stop, { once: true }); });
    let pages;
    try {
      await Promise.race([doc.within ? doc.within(reading) : reading, stopped]);
      pages = read.filter(Boolean);
    } catch (error) { // a page that never ends: keep what came before it
      if (!(error instanceof TooBig) || !done) throw error;
      pages = wanted.map((n, k) => read[k] || lost(n, "too big"));
      over = true;
    }
    const meta = over || signal?.aborted ? null : await doc.getMetadata().catch(() => null);
    return { kind: "pdf", total: doc.numPages, title: meta?.info?.Title || "", ...assemble(pages) };
  } finally {
    const caught = over || signal?.aborted; // the engine may never answer again, so do not wait for it
    over = true;
    const closing = doc.close();
    if (!caught) await closing;
  }
}
