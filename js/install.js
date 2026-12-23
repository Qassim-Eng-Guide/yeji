// The tool as an app of its own: it opens without a connection, and stands among the other apps of the device.

import { $ } from "./words.js";
import { installed } from "./course.js";
import { toast } from "./show.js";

// Only as it is published (tried from its own folder, nothing is kept), and not in Firefox: it does not install such a tool on a computer, and its older versions now and then never finish opening a page that is kept.
const workers = /\/[0-9a-f]{10}\/js\//.test(import.meta.url) && !CSS.supports("-moz-appearance", "none") ? navigator.serviceWorker : null;
const phone = navigator.maxTouchPoints > 0, own = !phone ? "desk" : /apple/i.test(navigator.vendor || "") ? "iphone" : "android";
let offer = null; // what a browser hands over that can install the tool by itself

/** Has everything kept, so that the installed tool reads any file without a connection. It says so once. */
async function whole() {
  if (!workers || navigator.connection?.saveData) return;
  workers.addEventListener("message", ({ data }) => { try { if (data?.all && !localStorage.getItem("yeji-all")) { localStorage.setItem("yeji-all", "1"); toast("صارت تفتح وتقرأ ملفاتك بدون نت"); } } catch { /* the browser forbids it */ } }, { once: true });
  (await workers.ready).active?.postMessage("all");
}
function draw() { $("as-app").hidden = installed(); $("install-now").hidden = !offer; }

export function install() {
  $("devices").prepend($("devices").querySelector(`[data-device=${own}]`)); draw();
  $("open-install").onclick = () => $("install").showModal();
  $("install-now").onclick = async () => { const asked = offer; offer = null; draw(); await asked.prompt(); if ((await asked.userChoice).outcome === "accepted") $("install").close(); };
  addEventListener("beforeinstallprompt", (event) => { event.preventDefault(); offer = event; draw(); });
  addEventListener("appinstalled", () => { offer = null; draw(); $("install").close(); toast("ركبت، وتلقاها مع تطبيقاتك"); whole(); });
  workers?.register(new URL("../../sw.js", import.meta.url)).then(() => installed() && whole(), () => {}); // (without it the tool works as before)
}
