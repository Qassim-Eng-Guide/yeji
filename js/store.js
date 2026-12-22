// Courses are kept in this browser only, so that closing the page loses nothing.

const open = () => new Promise((done, fail) => { const r = indexedDB.open("yeji", 1); r.onupgradeneeded = () => r.result.createObjectStore("all"); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
let base = null;
async function run(mode, work) {
  const db = await (base ??= open().catch((e) => { base = null; throw e; }));
  return new Promise((done, fail) => { const t = db.transaction("all", mode), r = work(t.objectStore("all")); t.oncomplete = () => done(r?.result); t.onerror = t.onabort = () => fail(t.error); });
}
const quiet = (p) => p.catch(() => undefined); // a private window or a full disk: the page works, it only forgets
export const keep = (key, value) => quiet(run("readwrite", (s) => s.put(value, key)));
export const recall = (key) => quiet(run("readonly", (s) => s.get(key)));
export const drop = (...keys) => quiet(run("readwrite", (s) => { for (const k of keys) s.delete(k); }));
