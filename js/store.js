// Courses are kept in this browser only. What the reader saved stays until they delete it. What they did not save is kept
// just so that a reload, or a phone that puts the page aside, loses nothing; it is wiped when the tool is opened anew.
//
// "courses" lists the saved ones; "course-<course>" is what was read of a course, "file-<course>-<deck>" a file whose
// slides are drawn, and "cuts-<course>-<paper>" the questions cut out of a paper.

const open = () => new Promise((done, fail) => { const r = indexedDB.open("yeji", 1); r.onupgradeneeded = () => r.result.createObjectStore("all"); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
let base = null;
// Safari puts a page that is left to sleep as it stands. What it had begun would never end, and every other page of the tool would wait for it.
const sleeps = /apple/i.test(globalThis.navigator?.vendor || ""), running = new Set();
/** @param work asks the store for something. It gives back the request, or a box whose `result` it fills in as the answers to several requests come. */
async function run(mode, work) {
  const db = await (base ??= open().catch((e) => { base = null; throw e; }));
  return new Promise((done, fail) => {
    const t = db.transaction("all", mode), r = work(t.objectStore("all")), over = (then) => () => { running.delete(t); then(); }; running.add(t);
    t.oncomplete = over(() => done(r?.result)); t.onerror = t.onabort = over(() => fail(t.error));
    if (sleeps && (!r || r instanceof IDBRequest)) t.commit?.(); // nothing more is coming, so it ends by itself (elsewhere it does so anyway, and Chrome 109 never ends a large file that is hurried)
  });
}
if (sleeps) addEventListener("pagehide", () => { for (const t of running) try { t.abort(); } catch { /* it is ending already */ } });
const quiet = (p) => p.catch(() => undefined); // a private window or a full disk: the page works, it only forgets
/** Gives nothing when there was no room. */
export const keep = (key, value) => quiet(run("readwrite", (s) => s.put(value, key)));
export const recall = (key) => quiet(run("readonly", (s) => s.get(key)));
export const has = async (key) => !!(await quiet(run("readonly", (s) => s.count(key))));
export const drop = (...keys) => quiet(run("readwrite", (s) => { for (const k of keys) s.delete(k); }));

const each = (request, next) => { request.onsuccess = () => next(request.result); }, courseOf = (key) => String(key).split("-")[1];
/** What belongs to a saved course. The first version named its files without the name of their course. */
const keysOf = (id, old) => [`course-${id}`, ...(old?.decks || []).map((d) => `file-${d.id}`), ...(old?.papers || []).map((p) => `cuts-${p.id}`)];

/** Puts a course on the list of saved ones (`anew`), or changes how it is listed: what another tab deleted meanwhile stays deleted. @returns the list */
export const enlist = (entry, anew) => quiet(run("readwrite", (s) => {
  const box = {}; each(s.get("courses"), (list = []) => { const rest = list.filter((c) => c.id !== entry.id); box.result = anew || rest.length < list.length ? [entry, ...rest] : list; if (box.result !== list) s.put(box.result, "courses"); }); return box;
}));

/** Takes a course away for good, with everything that was kept for it. @returns the list of saved ones */
export const wipe = (id) => quiet(run("readwrite", (s) => {
  const box = {};
  each(s.get(`course-${id}`), (old) => {
    for (const k of keysOf(id, old)) s.delete(k);
    each(s.getAllKeys(), (keys) => { for (const k of keys) if (courseOf(k) === id) s.delete(k); });
    each(s.get("courses"), (list = []) => { box.result = list.filter((c) => c.id !== id); s.put(box.result, "courses"); });
  });
  return box;
}));

/**
 * Wipes what nobody saved. @returns the list of saved courses
 * @param {Set<string>} open courses that are open in a tab, which stay
 * @param {number} grace where a browser cannot tell what is open in other tabs: for how long, in milliseconds, everything stays
 */
export const sweep = (open, grace = 0) => quiet(run("readwrite", (s) => {
  const box = {};
  each(s.get("courses"), (list = []) => {
    box.result = list; const saved = new Set(["courses"]), left = [...list], young = (id) => grace > 0 && Date.now() - parseInt(String(id).slice(0, 8), 36) < grace; // (a name begins with the time it was given)
    const next = () => {
      const c = left.pop(); if (c) return each(s.get(`course-${c.id}`), (old) => { for (const k of keysOf(c.id, old)) saved.add(k); next(); });
      each(s.getAllKeys(), (keys) => { for (const k of keys) if (!saved.has(k) && !open.has(courseOf(k)) && !young(courseOf(k))) s.delete(k); });
    };
    next();
  });
  return box;
}));
