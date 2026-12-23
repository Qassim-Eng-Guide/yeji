// Both pages in a real browser: node tests/page.mjs chromium|firefox|webkit
// CHROME=/path/to/chrome uses a browser that is installed already. OLD=1 is for older versions of playwright, which need to be let past the page's own rules.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as playwright from "playwright";
import { server } from "../tools/serve.mjs";
import { makePdf } from "./make-pdf.mjs";

const engine = process.argv[2] || "chromium", folder = mkdtempSync(join(tmpdir(), "yeji-")), example = (name) => fileURLToPath(new URL(`../example/${name}`, import.meta.url));
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const home = `http://127.0.0.1:${server.address().port}/`;
const browser = await playwright[engine].launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ["--no-sandbox"] } : {});
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, locale: "ar", acceptDownloads: true, bypassCSP: !!process.env.OLD }), page = await context.newPage(), errors = [], away = [];
await context.addInitScript(() => { Object.defineProperty(navigator, "maxTouchPoints", { value: 5 }); Object.defineProperty(navigator, "canShare", { configurable: true, writable: true, value: undefined }); }); // a phone, whose share sheet is tried on its own
const heard = (text) => { if (!/due to access control checks|may only appear (?:in a|at top level of a) module|Error: Worker was terminated/.test(text)) errors.push(text); }; // (so WebKit calls a load that was cut short because the page was left; so a Firefox before 114 says that its workers know no modules; and so pdf.js ends the reading of a file that is not wanted any more)
page.on("pageerror", (e) => heard(e.message)); page.on("console", (m) => { if (m.type() === "error") heard(m.text()); }); page.on("crash", () => console.log(`${engine}: the page crashed`));
context.on("request", (r) => { if ((!r.url().startsWith(home) && !/^(?:blob|data):/.test(r.url())) || r.method() !== "GET") away.push(`${r.method()} ${r.url()}`); });
const said = (id) => page.textContent(`#${id}`), step = (text) => console.log(`${engine}: ${text}`), shown = (id, time = 60_000) => page.waitForSelector(`#${id}:not([hidden])`, { timeout: time });
/** Until something is so on the page; asked again and again, also while it loads. */
const until = async (is, given) => { for (const end = Date.now() + 60_000; Date.now() < end; await page.waitForTimeout(100)) if (await page.evaluate(is, given).catch(() => false)) return; assert.fail(`never: ${is}`); };
const narrow = async () => assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, "no sideways scrolling");
/** A piece of paper that is really drawn: it holds dark letters. */
const inked = async (where) => {
  const look = (where) => { const c = document.querySelector(`${where} canvas`); if (!c?.width) return { width: c?.width, box: c?.parentElement.getBoundingClientRect().toJSON() }; const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let ink = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 140) ink++; return { ink, width: c.width, height: c.height }; };
  let seen; for (let i = 0; i < 100; i++) { seen = await page.evaluate(look, where); if (seen.ink > 30) return; await page.waitForTimeout(250); }
  assert.fail(`${where} is not drawn: ${JSON.stringify(seen)}`);
};

try {
  // the first page: a question under its slide, which can be answered
  await page.goto(home); await narrow(); await inked("#try"); await page.locator("#try .choice").nth(1).click(); assert.match(await said("try-say"), /صح/); assert.equal(await page.locator("#try .right").count(), 1);
  assert.equal(await page.locator("#how li").count(), 3); await page.locator("#asked summary").first().click(); assert.ok(await page.locator("#asked p").first().isVisible()); step("the first page answers");
  // passing it on: by the phone's own share sheet, or as a link to paste
  const passing = async (share) => { await page.evaluate((share) => { window.passed = ""; Object.defineProperty(navigator, "share", { configurable: true, value: share ? async (d) => { window.passed = d.url; } : undefined }); Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t) => { window.passed = t; } } }); }, share); await page.locator("#support [data-pass]").click(); await until(() => window.passed); assert.match(await page.evaluate(() => window.passed), /https:\/\/[\w-]+\.github\.io\/yeji\/$/); return page.locator("#support [role=status]").textContent(); };
  assert.equal(await passing(true), ""); assert.match(await passing(false), /انسخ/); assert.equal(await page.locator("#support a").count(), 2); step("the tool can be passed on");

  // the sample: questions cut out of their exams, under their slides
  await page.click(".hero .alt"); await shown("outcome"); assert.match(await said("result-say"), /14 سؤال من اختبارين، كلها جت من 12 سلايد بس\. المادة كلها 28 سلايد/); await narrow();
  assert.equal(await page.locator("#study-list > li").count(), 12); assert.equal(await page.locator("#study-list .pasted .clip canvas").count(), 13); await inked("#study-list .pasted"); // (one question came in both)
  await page.locator("#study-list .tick").first().click(); assert.match(await said("done-say"), /ذاكرت 1 من 12/); await page.locator("#study-list .dots").first().click(); await page.waitForSelector("#viewer[open] img"); assert.ok(await page.locator("#viewer img").evaluate((i) => i.decode().then(() => i.naturalWidth > 700))); await page.locator("#viewer .go").click(); step("the sample shows its questions");
  // testing oneself: every question once, corrected at once
  await page.click("#tab-quiz"); assert.equal(await page.locator("#quiz .pick").count(), 3); await page.locator("#quiz .pick").nth(1).click(); let good = 0;
  for (let i = 0; i < 7; i++) {
    await until((i) => document.querySelector("#quiz .run p")?.textContent.startsWith(`سؤال ${i + 1} `), i); assert.equal(await page.locator("#quiz .choice").count(), 4); if (!i) { await inked("#quiz .asks > .clip"); await inked("#quiz .choice"); assert.ok(!(await page.locator(".bar").isVisible())); }
    await page.locator("#quiz .choice").nth(i % 4).click(); assert.equal(await page.locator("#quiz .right").count(), 1); if (/صح/.test(await page.textContent("#quiz .verdict"))) good++; assert.ok(await page.locator("#quiz .source .slide").isVisible()); await page.locator("#quiz .after .go").click();
  }
  assert.equal(await page.textContent("#quiz .big"), `${good} من 7`); assert.equal(await page.locator("#quiz .sheet-row li").count(), 7); assert.ok(good < 7); await page.locator("#quiz .go").click(); assert.match(await page.textContent("#quiz .run p"), new RegExp(`سؤال 1 من ${7 - good}`)); await page.locator("#quiz .run .link").click(); await page.waitForSelector("#quiz .pick"); assert.match(await page.textContent("#quiz .pick"), /غلطت/); step(`a test of 7 questions, ${good} right`);
  // the study file
  await page.click("#tab-study"); await page.click("#save"); const [download] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.locator("#pdf-choices .pick").nth(1).click()]), file = join(folder, "study.pdf"); await download.saveAs(file);
  const bytes = readFileSync(file).toString("latin1"); assert.ok(bytes.startsWith("%PDF-1.7") && bytes.trimEnd().endsWith("%%EOF")); assert.ok(+/\/Count (\d+)/.exec(bytes)[1] >= 5);
  await page.locator("#pdf-choices .thanks .link").click(); assert.ok(await page.locator("#support .ways").isVisible() && !(await page.locator("#pdf").isVisible())); await page.locator("#support [data-close]").click(); step(`study file of ${Math.round(bytes.length / 1000)} kB`);

  // exams as they come: a photo with the answers highlighted, and a print
  await page.goto(`${home}app.html#new`); await page.waitForSelector("#view-slides:not([hidden])"); await page.evaluate(() => { document.body.append(Object.assign(document.createElement("input"), { type: "file", id: "try" })); window.code = (name) => import(new URL(`${name}.js`, document.querySelector("script[type=module]").src)); });
  const read = async (name) => { await page.setInputFiles("#try", example(name)); return page.evaluate(async () => { const { readPaper } = await window.code("files"), { optionsIn } = await window.code("clip"), r = await readPaper(document.querySelector("#try").files[0], {}); return r.questions.map((q) => [q.right, q.cut === undefined ? 0 : optionsIn(r.cuts[q.cut]), !!r.cuts[q.cut]?.bare]); }); };
  const began = Date.now(), print = await read("exam.pdf"), photo = await read("exam-photo.jpg"); assert.deepEqual(photo.map((q) => q[0]), [1, 1, 0, 2, 1, 1, 3]); assert.ok(photo.every((q) => q[1] === 4 && q[2]), "every option of the photo, and a picture without the answers");
  const turned = await page.evaluate(async () => { // the same photo, taken from the other side of the table
    const { readPaper } = await window.code("files"), from = await createImageBitmap(document.querySelector("#try").files[0]).catch(() => null); if (!from) return null; const c = document.createElement("canvas"); c.width = from.width; c.height = from.height; const x = c.getContext("2d"); x.translate(c.width, c.height); x.rotate(Math.PI); x.drawImage(from, 0, 0);
    const blob = await new Promise((done) => c.toBlob(done, "image/jpeg", 0.85)); return (await readPaper(new File([blob], "turned.jpg", { type: "image/jpeg" }), {})).questions.map((q) => q.right);
  }); assert.deepEqual(turned, [1, 1, 0, 2, 1, 1, 3], "upside down"); assert.deepEqual(print.map((q) => q[1]), [4, 4, 4, 4, 4, 4, 4]);   const pen = await page.evaluate(async () => { // a print that somebody solved with a red pen: it stays on the piece of paper, and the quiz does not show it
    await document.fonts.load('30px "Readex Pro"', "Aa1"); const { readPaper } = await window.code("files"), c = Object.assign(document.createElement("canvas"), { width: 1240, height: 900 }), x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, 1240, 900); x.font = '30px "Readex Pro"'; x.lineWidth = 5; x.strokeStyle = "#d3202b";
    [["Which city stands on the river Tagus?", "Porto", "Lisbon", "Faro", "Braga"], ["What do you grind before you brew it?", "Tea", "Milk", "Coffee", "Water"], ["Which of these is a metal?", "Copper", "Amber", "Cotton", "Paper"], ["How many days are in a week?", "Five", "Six", "Seven", "Eight"]].forEach(([ask, ...options], i) => { const y = 110 + 190 * i, right = [1, 2, 0, 2][i]; x.fillStyle = "#161616"; x.fillText(`${i + 1}. ${ask}`, 90, y); options.forEach((o, k) => x.fillText(`${"ABCD"[k]}) ${o}`, 120 + 270 * k, y + 66)); x.beginPath(); x.ellipse(185 + 270 * right, y + 56, 100, 32, 0, 0, 7); x.stroke(); });
    const paper = await readPaper(new File([await new Promise((done) => c.toBlob(done, "image/jpeg", 0.9))], "solved.jpg", { type: "image/jpeg" }), {}), red = async (jpeg) => { const image = await createImageBitmap(new Blob([jpeg], { type: "image/jpeg" })), t = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }).getContext("2d"); t.drawImage(image, 0, 0); const d = t.getImageData(0, 0, image.width, image.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > d[i + 1] + 60 && d[i] > d[i + 2] + 60) n++; return n; };
    return Promise.all(paper.questions.map(async (q) => { const cut = paper.cuts[q.cut]; return [q.options.join(" ").toLowerCase(), (await red(cut.jpeg)) > 200, (await red(cut.bare || cut.jpeg)) < 20]; }));
  }); assert.deepEqual(pen, [["porto lisbon faro braga", true, true], ["tea milk coffee water", true, true], ["copper amber cotton paper", true, true], ["five six seven eight", true, true]]);
  await page.evaluate(() => document.querySelector("#try").remove()); step(`an exam from a photo and one from a print in ${((Date.now() - began) / 1000).toFixed(1)} s`);

  // step by step: slides of 60 MB read piece by piece, then exams, then the result
  const topics = ["Conduction", "Convection", "Radiation", "Entropy", "Enthalpy", "Viscosity", "Buoyancy", "Turbulence", "Diffusion", "Cavitation"], lesson = (t, k) => [`${t} ${k}`, `${t} number ${k} is the property called item ${t.toLowerCase()}${k}`, `It is measured with the ${t.toLowerCase()} meter of type ${k * 7}`];
  const pages = [["Chapter 1", "Heat"], ...Array.from({ length: 118 }, (_, k) => lesson(topics[k % 10], k + 1)), ["Summary", "All of the above"]], big = join(folder, "big.pdf"); writeFileSync(big, makePdf(pages, 500_000));
  const ask = (k, i) => [`${i + 1}. The meter of type ${k * 7} measures:`, "A) nothing", `B) ${topics[(k - 1) % 10].toLowerCase()} number ${k}`, "C) time", "D) colour"]; writeFileSync(join(folder, "first.pdf"), makePdf([[3, 14], [27, 58], [91, 116]].map((ids, p) => ["Exam", ...ids.flatMap((k, i) => ask(k, 2 * p + i))]))); writeFileSync(join(folder, "second.txt"), [5, 14, 33, 58, 77].map((k, i) => ask(k, i).join("\n").replace("B)", "✓ B)")).join("\n\n"));
  await page.evaluate(() => { // the second paper takes its time: a result without it must not show in between
    const own = Blob.prototype.arrayBuffer, says = document.querySelector("#result-say"); Blob.prototype.arrayBuffer = async function () { if (this.name === "second.txt") await new Promise((r) => setTimeout(r, 1200)); return own.call(this); };
    window.told = []; new MutationObserver(() => window.told.push(says.textContent)).observe(says, { childList: true });
  });
  assert.ok(!(await page.locator("#to-papers").isVisible())); const from = Date.now(); await page.setInputFiles("#slides", big); await page.click("#to-papers"); await page.setInputFiles("#papers", [join(folder, "first.pdf"), join(folder, "second.txt")]); await page.click("#to-result"); await shown("outcome", 180_000); step(`60 MB and two exams in ${((Date.now() - from) / 1000).toFixed(1)} s`);
  assert.match(await said("result-say"), /11 سؤال من اختبارين، كلها جت من 9 سلايدات بس\. المادة كلها 120 سلايد/); assert.deepEqual(await page.evaluate(() => window.told.filter((t) => !/من اختبارين/.test(t))), []); await page.waitForSelector("#study-list .slide img", { timeout: 60_000 }); assert.ok(await page.locator("#study-list .slide img").first().evaluate((i) => i.decode().then(() => i.naturalWidth > 900))); await inked("#study-list .pasted"); step("slides are drawn, with pieces of the exam under them");
  await until(() => location.hash.length > 5); await page.goBack(); await page.waitForSelector("#view-papers:not([hidden])"); await page.waitForTimeout(300); assert.equal(await page.locator("#paper-list li").count(), 2); assert.match(await page.locator("#paper-list p").last().textContent(), /5 أسئلة بأجوبتها/); await page.goForward(); await shown("outcome");

  // a page that is loaded again loses nothing, but the tool always begins empty
  const kept = (p = page) => p.evaluate(() => new Promise((done) => { const r = indexedDB.open("yeji", 1); r.onsuccess = () => { const q = r.result.transaction("all").objectStore("all").getAllKeys(); q.onsuccess = () => { r.result.close(); done(q.result.filter((k) => k !== "courses")); }; }; }));
  const start = async (p = page) => { await p.goto(home); await p.click(".hero .go"); await p.waitForSelector("#view-slides:not([hidden])"); await p.waitForTimeout(600); assert.equal(await p.locator(".files li").count(), 0, "a clean page"); };
  await page.locator("#course").fill("Heat"); await page.waitForTimeout(900);
  await page.reload(); await shown("outcome"); assert.equal(await page.inputValue("#course"), "Heat"); assert.match(await said("result-say"), /11 سؤال/); await inked("#study-list .pasted"); step("comes back after a reload");
  if (/اختره مرة ثانية/.test(await page.textContent("#deck-list p"))) { // Safari keeps no files in a private window, and tests run in one: the slides come back as text until the file is chosen again
    await page.waitForSelector("#study-list .words"); await page.setInputFiles("#slides", big); await until(() => !/اختره/.test(document.querySelector("#deck-list p").textContent)); assert.equal(await page.locator("#deck-list li").count(), 1); step("the file itself was not kept, and was chosen again");
  }
  await page.waitForSelector("#study-list .slide img", { timeout: 60_000 }); await start(); assert.ok(!(await page.locator("#open-shelf").isVisible())); await page.locator("#before button").click(); await shown("outcome"); assert.equal(await page.inputValue("#course"), "Heat"); step("begins empty, and goes on where it was if asked to");
  await page.goto("about:blank"); const other = await context.newPage(); other.on("pageerror", (e) => heard(e.message)); await start(other); assert.ok(!(await other.locator("#before").isVisible())); assert.deepEqual(await kept(other), []); await other.close(); step("what nobody saved is gone when the tool is opened anew");

  // courses are saved when the reader says so, apart from one another
  await page.goto(`${home}app.html`); writeFileSync(join(folder, "small.pdf"), makePdf(pages.slice(0, 30)));
  const course = async (name) => { await page.setInputFiles("#slides", join(folder, "small.pdf")); await page.click("#to-papers"); await page.click("#paste"); await page.locator("#asked textarea").fill(`${ask(9, 0).join("\n")}\n\n${ask(21, 1).join("\n").replace("B)", "✓ B)")}`); await page.locator("#asked .go").click(); await page.click("#to-result"); await shown("outcome"); await page.locator("#course").fill(name); await page.click("#keep"); await page.waitForSelector("#keep", { state: "hidden" }); assert.match(await said("keep-say"), /محفوظة/); };
  await course("Coffee"); await start(); assert.ok(!(await page.locator("#before").isVisible())); await course("Dates"); await page.locator("#study-list .tick").first().click(); await page.waitForTimeout(900); await start();
  await page.click("#open-shelf"); assert.equal(await page.locator("#shelf-list li").count(), 2); await page.locator("#shelf-list .pick", { hasText: "Coffee" }).click(); await shown("outcome"); assert.equal(await page.inputValue("#course"), "Coffee"); assert.equal(await said("done-say"), "");
  await page.click("#open-shelf"); await page.locator("#shelf-list .pick", { hasText: "Dates" }).click(); await until(() => document.querySelector("#course").value === "Dates"); await shown("outcome"); assert.match(await said("done-say"), /ذاكرت/); step("saved courses are kept apart");
  await page.click("#open-shelf"); const row = page.locator("#shelf-list li", { hasText: "Coffee" }).locator(".link"); await row.click(); assert.match(await row.textContent(), /متأكد/); await row.click(); await until(() => document.querySelectorAll("#shelf-list li").length === 1); assert.equal(await page.inputValue("#course"), "Dates"); await page.locator("#shelf [data-close]").click(); assert.equal(new Set((await kept()).map((k) => k.split("-")[1])).size, 1); step("one course is wiped, the other stays");

  // a question that belongs to no slide is not lost: it is told, and the study file holds it; a phone hands the file to its share sheet
  const leaves = async () => { await page.click("#save"); const [d] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.locator("#pdf-choices .pick").first().click()]); await d.saveAs(join(folder, "leaves.pdf")); return +/\/Count (\d+)/.exec(readFileSync(join(folder, "leaves.pdf")).toString("latin1"))[1]; };
  const before = await leaves(); await page.locator("#pdf-close").click(); await page.click("[data-view=papers]"); await page.click("#paste"); await page.locator("#asked textarea").fill("1. Lisbon stands on which river?\nA) Tagus\nB) Douro\nC) Minho\nD) Ebro"); await page.locator("#asked .go").click(); await page.click("#to-result"); await page.waitForSelector("#study-list .strays .pasted"); assert.match(await page.textContent("#study-list .strays h2"), /سؤال واحد ما لقيت له سلايد/);
  assert.equal(await leaves(), before + 1); await page.locator("#pdf-close").click(); await page.evaluate(() => { navigator.canShare = (d) => d.files?.length === 1; Object.defineProperty(navigator, "share", { configurable: true, value: async (d) => { window.passed = `${d.files[0].type} ${d.files[0].name}`; } }); });
  await page.click("#save"); await page.locator("#pdf-choices .pick").first().click(); await page.locator("#pdf-choices button:not(.link)").click({ timeout: 120_000 }); await until(() => window.passed); assert.equal(await page.evaluate(() => window.passed), "application/pdf Dates - يجي.pdf"); await page.locator("#pdf-close").click(); step("the study file holds what has no slide, and can be shared");

  // files that cannot be read
  await page.click("[data-view=slides]"); writeFileSync(join(folder, "broken.pdf"), "%PDF-1.7\nnothing here"); await page.setInputFiles("#slides", join(folder, "broken.pdf")); await page.waitForSelector("#deck-list .bad", { timeout: 60_000 }); assert.match(await page.textContent("#deck-list .bad"), /تالف/); step("a broken file is told");
  await page.locator("#deck-list li", { hasText: "broken" }).locator("text=شيله").click(); assert.equal(await page.locator("#deck-list li").count(), 1); await page.click("#open-help"); assert.equal(await page.locator("#help li").count(), 3); await page.locator("#help .go").click(); await narrow();
  await page.click("#open-install"); assert.equal(await page.locator("#devices li").count(), 3); await page.locator("#install [data-close]").click(); await narrow(); assert.deepEqual(errors, []);

  // as it is published the tool is kept on the device: it opens, and reads a photo, when the site is out of reach
  if (process.env.SITE && engine !== "firefox") { // (see js/install.js)
    await page.goto("about:blank"); await page.goto(`${home}app.html`); await until(() => !!navigator.serviceWorker.controller); const photo = [...readFileSync(example("exam-photo.jpg"))];
    assert.equal(await page.evaluate(() => new Promise((done) => { navigator.serviceWorker.addEventListener("message", (e) => done(e.data.all), { once: true }); navigator.serviceWorker.controller.postMessage("all"); })), true); server.close(); server.closeAllConnections();
    await page.goto("about:blank"); await page.goto(home); await inked("#try"); await page.goto(`${home}app.html`); await page.setInputFiles("#slides", join(folder, "small.pdf")); await page.waitForSelector("#to-papers:not([hidden])"); await until(() => /30 سلايد/.test(document.querySelector("#deck-list").textContent)); await page.click("#to-papers");
    const read = await page.evaluate(async (bytes) => { const code = (name) => import(new URL(`${name}.js`, document.querySelector("script[type=module]").src)), { readPaper } = await code("files"); return (await readPaper(new File([Uint8Array.from(bytes)], "exam-photo.jpg", { type: "image/jpeg" }), {})).questions.length; }, photo); assert.ok(read >= 5, `${read} questions`); step("opens and works without a connection");
  }
  assert.deepEqual(away, []); step(`${browser.version()} ok, nothing left the device`);
} finally { await browser.close(); server.close(); }
