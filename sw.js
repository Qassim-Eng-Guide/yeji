// Keeps the tool itself on the device, so that it opens without a connection. tools/site.mjs fills in the two constants.
//
// A file is kept once, under a name made from what is in it, and only if that is what this version was made of: another
// version brings what changed and nothing else. While there is a connection a page always comes from the site, so nobody is
// left with an old one. What the reader puts into the tool never passes here: it goes nowhere, so it is never asked for.

const PLACE = "", FILES = {}; // the folder of this version, and its files with the names they are kept under
const STORE = "yeji", home = registration.scope, NOT_CODE = /^[\w-]+\.\w+$/; // (the pages, the icons and the manifest lie beside that folder)
const FIRST = /^(?:[\w-]+\.\w+$|css\/|fonts\/|js\/|engine\/src\/)/; // what every visit needs, 1.5 MB; the rest is kept once it was used, or all of it when the tool is installed
const SPARE = /LICENSE|_nowasm_|core-lstm/; // for browsers that lack something, and never asked for by the others

const kept = (name) => `${home}~/${FILES[name]}`, address = (name) => home + (NOT_CODE.test(name) ? name : `${PLACE}/${name}`);
const have = async (name) => (await caches.open(STORE)).match(kept(name));
async function keep(name, answer) {
  const bytes = await answer.clone().arrayBuffer(), hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (!FILES[name].startsWith(hash.slice(0, 16))) throw new Error(`${name} is of another version`);
  await (await caches.open(STORE)).put(kept(name), new Response(bytes, { headers: { "content-type": answer.headers.get("content-type") || "application/octet-stream" } }));
}
const ask = (name) => fetch(address(name), { cache: NOT_CODE.test(name) ? "no-cache" : "default" }); // (a page is asked for anew each time: one from ten minutes ago may want code that is gone)
async function bring(name) { if (await have(name)) return; const answer = await ask(name); if (!answer.ok) throw new Error(`${name}: ${answer.status}`); await keep(name, answer); }

addEventListener("install", (event) => event.waitUntil(Promise.all(Object.keys(FILES).filter((name) => FIRST.test(name)).map(bring))));
addEventListener("activate", (event) => event.waitUntil((async () => {
  const store = await caches.open(STORE), mine = new Set(Object.keys(FILES).map(kept)); for (const { url } of await store.keys()) if (!mine.has(url)) await store.delete(url);
  await clients.claim();
})()));

addEventListener("fetch", (event) => {
  const { request } = event; if (request.method !== "GET" || !request.url.startsWith(home)) return;
  const path = request.url.slice(home.length).replace(/[?#].*$/, ""), page = request.mode === "navigate", name = page && !path ? "index.html" : path.startsWith(`${PLACE}/`) ? path.slice(PLACE.length + 1) : NOT_CODE.test(path) ? path : "";
  if (FILES[name]) event.respondWith(NOT_CODE.test(name) ? fresh(name) : fixed(event, name));
});
/** What can change under its name: from the site, and from the device when the site does not answer. */
async function fresh(name) {
  const asked = ask(name), late = new Promise((_, no) => setTimeout(no, 6000));
  try { const answer = await Promise.race([asked, late]); return answer.status < 500 ? answer : (await have(name)) || answer; } catch { return (await have(name)) || asked; }
}
/** What never changes under its name: from the device, or from the site and then from the device. */
async function fixed(event, name) {
  const here = await have(name).catch(() => null); if (here) return here;
  const answer = await fetch(event.request); if (answer.ok) { const copy = answer.clone(); event.waitUntil(keep(name, copy).catch(() => {})); } return answer; // (no room, or another version: it works all the same)
}

addEventListener("message", (event) => { // the installed tool asks for everything, so that it can read any file without a connection
  if (event.data !== "all") return;
  event.waitUntil((async () => { let done = true; for (const name of Object.keys(FILES)) if (!SPARE.test(name)) try { await bring(name); } catch { done = false; } event.source?.postMessage({ all: done }); })());
});
