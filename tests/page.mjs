// Both pages in a real browser: node tests/page.mjs chromium|firefox|webkit
// CHROME=/path/to/chrome uses a browser that is installed already.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as playwright from "playwright";
import { server } from "../tools/serve.mjs";
import { makePdf } from "./make-pdf.mjs";

const engine = process.argv[2] || "chromium", folder = mkdtempSync(join(tmpdir(), "yeji-"));
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const home = `http://127.0.0.1:${server.address().port}/`;
const browser = await playwright[engine].launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ["--no-sandbox"] } : {});
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, locale: "ar", acceptDownloads: true }), page = await context.newPage(), errors = [], away = [];
page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
context.on("request", (r) => { if ((!r.url().startsWith(home) && !/^(?:blob|data):/.test(r.url())) || r.method() !== "GET") away.push(`${r.method()} ${r.url()}`); });
const said = (id) => page.textContent(`#${id}`), wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), step = (text) => console.log(`${engine}: ${text}`);

try {
  // the first page
  await page.goto(home); await page.click("#choices button:nth-child(1)"); assert.match(await said("answer"), /65 سلايد/); assert.equal(await page.locator("#choices .on").textContent(), "د65");
  await page.evaluate(() => { const t = document.querySelector("#time"); t.value = 100; t.dispatchEvent(new Event("input")); }); assert.match(await said("time-say"), /أول 100 سلايد/); assert.ok((await wide()) <= 0, "no sideways scrolling"); step("the first page answers");

  // the sample, and its study file
  await page.goto(`${home}app.html#example`); await page.waitForSelector("#step-result:not([hidden])"); assert.match(await said("result-say"), /14 سؤال من نموذجين، وكلها جت من 12 سلايد من أصل 28/); assert.ok((await wide()) <= 0, "no sideways scrolling");
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), page.click("#save")]), file = join(folder, "study.pdf"); await download.saveAs(file);
  const bytes = readFileSync(file).toString("latin1"); assert.ok(bytes.startsWith("%PDF-1.7") && bytes.trimEnd().endsWith("%%EOF")); assert.ok(+/\/Count (\d+)/.exec(bytes)[1] >= 5); step(`study file of ${Math.round(bytes.length / 1000)} kB`);
  await page.check("#hide"); await page.locator("#study-list .q li").first().click(); assert.equal(await page.locator("#study-list .q.seen").count(), 1);

  // a file of 60 MB, read piece by piece
  const topics = ["Conduction", "Convection", "Radiation", "Entropy", "Enthalpy", "Viscosity", "Buoyancy", "Turbulence", "Diffusion", "Cavitation"], lesson = (t, k) => [`${t} ${k}`, `${t} number ${k} is the property called item ${t.toLowerCase()}${k}`, `It is measured with the ${t.toLowerCase()} meter of type ${k * 7}`];
  const pages = [["Chapter 1", "Heat"], ...Array.from({ length: 118 }, (_, k) => lesson(topics[k % 10], k + 1)), ["Summary", "All of the above"]], big = join(folder, "big.pdf"); writeFileSync(big, makePdf(pages, 500_000));
  const paper = (ids) => ids.map((k, i) => `${i + 1}. The meter of type ${k * 7} measures:\nA) nothing\n✓ B) ${topics[(k - 1) % 10].toLowerCase()} number ${k}\nC) time\nD) colour`).join("\n\n"); writeFileSync(join(folder, "first.txt"), paper([3, 14, 27, 58, 91, 116])); writeFileSync(join(folder, "second.txt"), paper([5, 14, 33, 58, 77]));
  const began = Date.now(); await page.setInputFiles("#slides", big); await page.waitForFunction(() => /120 سلايد/.test(document.querySelector("#deck-list p")?.textContent), null, { timeout: 180_000 }); step(`60 MB in ${((Date.now() - began) / 1000).toFixed(1)} s`);
  await page.setInputFiles("#papers", [join(folder, "first.txt"), join(folder, "second.txt")]); await page.waitForSelector("#step-result:not([hidden])", { timeout: 60_000 }); await page.waitForFunction(() => /11 سؤال/.test(document.querySelector("#result-say").textContent)); assert.match(await said("result-say"), /9 سلايدات من أصل 120/);
  await page.locator("#study-list .pic").first().scrollIntoViewIfNeeded(); await page.waitForSelector("#study-list .pic img", { timeout: 60_000 }); assert.ok(await page.locator("#study-list .pic img").first().evaluate((i) => i.decode().then(() => i.naturalWidth > 900))); step("slides are drawn");

  // courses are kept, apart from one another; the sample left with the first file
  assert.equal(await page.locator("#deck-list li").count(), 1); await page.locator("#course").fill("Heat"); await page.waitForFunction(() => location.hash.length > 5); await page.waitForTimeout(900);
  await page.reload(); await page.waitForSelector("#step-result:not([hidden])", { timeout: 60_000 }); assert.equal(await page.inputValue("#course"), "Heat"); assert.match(await said("result-say"), /11 سؤال/); 
  if (/اختره مرة ثانية/.test(await page.textContent("#deck-list p"))) { // Safari keeps no files in a private window, and tests run in one: the slides come back as text until the file is chosen again
    await page.waitForSelector("#study-list .words"); await page.setInputFiles("#slides", big); await page.waitForFunction(() => !/اختره/.test(document.querySelector("#deck-list p").textContent)); assert.equal(await page.locator("#deck-list li").count(), 1); step("the file itself was not kept, and was chosen again");
  }
  await page.waitForFunction(() => document.querySelector("#study-list .pic")); await page.locator("#study-list .pic").first().scrollIntoViewIfNeeded(); await page.waitForSelector("#study-list .pic img", { timeout: 60_000 }); step("comes back after a reload");
  await page.click("#shelf >> text=مادة جديدة"); await page.waitForFunction(() => !document.querySelector("#deck-list li") && document.querySelector("#shelf button")?.textContent === "Heat"); await page.click("#paste"); await page.locator("#paper-list textarea").fill("1- سؤال أول هنا:\nأ) نعم\nب) لا"); await page.waitForTimeout(1300);
  await page.click("#shelf >> text=Heat"); await page.waitForSelector("#step-result:not([hidden])", { timeout: 60_000 }); assert.equal(await page.locator("#shelf button").count(), 2); step("courses are kept apart");
  await page.click("#wipe"); await page.waitForFunction(() => document.querySelectorAll("#paper-list li").length === 1 && !document.querySelector("#deck-list li")); step("one course is wiped, the other stays");

  // files that cannot be read
  writeFileSync(join(folder, "broken.pdf"), "%PDF-1.7\nnothing here"); for (const name of ["one", "two"]) writeFileSync(join(folder, `${name}.pdf`), makePdf([[`Part ${name}`, `The lesson of part ${name}`]])); await page.setInputFiles("#slides", join(folder, "broken.pdf")); await page.waitForSelector("#deck-list .bad", { timeout: 60_000 }); assert.match(await page.textContent("#deck-list .bad"), /تالف/); step("a broken file is told");
  await page.setInputFiles("#slides", [join(folder, "one.pdf"), join(folder, "two.pdf")]); await page.waitForFunction(() => document.querySelectorAll("#deck-list li").length === 3 && !document.querySelector("#deck-list progress")); await page.locator("#deck-list li", { hasText: "one.pdf" }).locator("text=شيله").click(); assert.deepEqual(await page.locator("#deck-list b").allTextContents(), ["broken.pdf", "two.pdf"]); step("one file is taken away, the others stay");
  assert.deepEqual(errors, []); assert.deepEqual(away, []); step(`${browser.version()} ok, nothing left the device`);
} finally { await browser.close(); server.close(); }
