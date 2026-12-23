// Makes the exams of the sample course: a printed sheet, and one photographed with the answers highlighted. The questions
// are then cut out of them by the tool itself and kept in js/example-cuts.js, so that the sample opens at once.
//   node tools/make-example.mjs        (needs playwright and the Noto Naskh Arabic font)

import { chromium } from "playwright";
import { writeFileSync } from "node:fs";
import { example } from "../js/example.js";
import { questionsOf } from "../js/questions.js";
import { server } from "./serve.mjs";

const at = await new Promise((ready) => server.listen(0, "127.0.0.1", () => ready(`http://127.0.0.1:${server.address().port}`)));
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ["--allow-file-access-from-files"] }), page = await browser.newPage({ viewport: { width: 900, height: 1273 }, deviceScaleFactor: 2 });
const arabic = (n) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]), [[firstName, first], [secondName, second]] = example.papers;

const sheet = (name, list, marked) => `<!doctype html><html lang=ar dir=rtl><meta charset=utf8><style>
body{margin:0;background:#fff;color:#111;font:${marked ? 25 : 12.5}${marked ? "px" : "pt"}/1.9 "Noto Naskh Arabic","Traditional Arabic",serif}
.page{padding:${marked ? "44px 52px" : "0"}}.head{display:flex;justify-content:space-between;border:2px solid #111;padding:6px 14px;margin-bottom:14px}.ask{font-weight:700;margin:.5em 0 0}.options{display:flex;gap:1.9em;flex-wrap:wrap;margin:0}.options span{white-space:nowrap;padding:0 .2em}
.on{background:linear-gradient(178.6deg,transparent 12%,rgba(255,214,0,.92) 13% 88%,transparent 90%)}@page{size:A4;margin:17mm}</style>
<div class=page><div class=head><b>مقرر: ${example.name}</b><b>${name}</b><b>الزمن: ساعة</b></div><p style="margin:0 0 6px"><u>اختر الإجابة الصحيحة من الأسئلة التالية:</u></p>
${questionsOf(list).map((q, i) => `<p class=ask>${arabic(i + 1)}- ${q.text}</p><p class=options>${q.options.map((o, k) => `<span${marked && k === q.right ? " class=on" : ""}>${"أبجد"[k]}- ${o}.</span>`).join("")}</p>`).join("\n")}
<p style="text-align:center;margin-top:1.6em">انتهت الأسئلة، مع التمنيات بالتوفيق</p></div>`;

await page.goto("about:blank"); await page.setContent(sheet(secondName, second, false)); await page.evaluate(() => document.fonts.ready);
const printed = await page.pdf({ preferCSSPageSize: true, printBackground: true });

// The photo: the sheet on a table, a little turned and bent, lit from one side.
await page.setContent(sheet(firstName, first, true)); await page.evaluate(() => document.fonts.ready);
const flat = await page.screenshot({ type: "png" });
const photo = Buffer.from(await page.evaluate(async (src) => {
  const image = new Image(); image.src = src; await image.decode(); const W = 1700, H = 2300, c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d");
  x.fillStyle = "#6d5a48"; x.fillRect(0, 0, W, H); for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(${40 + (i % 5) * 8},${30 + (i % 7) * 5},20,.10)`; x.fillRect(0, (i * 97) % H, W, 6 + (i % 9)); }
  const w = 1500, h = (w * image.height) / image.width; // strip by strip: the far end is narrower, and the paper curls a little
  for (let i = 0; i < w; i += 2) { const t = i / w, bend = 14 * Math.sin(t * 3.1), lean = -34 * t, high = h * (0.985 + 0.03 * t); x.drawImage(image, (i * image.width) / w, 0, (2 * image.width) / w + 1, image.height, 105 + i, 95 + bend + lean, 3, high); }
  const light = x.createLinearGradient(0, 0, W, H); light.addColorStop(0, "rgba(255,246,226,.10)"); light.addColorStop(0.55, "rgba(120,104,84,.14)"); light.addColorStop(1, "rgba(48,38,30,.46)"); x.fillStyle = light; x.fillRect(0, 0, W, H);
  const p = x.getImageData(0, 0, W, H), d = p.data; let r = 7; for (let i = 0; i < d.length; i += 4) { r = (r * 16807) % 2147483647; const n = ((r % 13) - 6) * 0.9; d[i] += n; d[i + 1] += n; d[i + 2] += n; } x.putImageData(p, 0, 0);
  return c.toDataURL("image/jpeg", 0.82).split(",")[1];
}, `data:image/png;base64,${flat.toString("base64")}`), "base64");
writeFileSync(new URL("../example/exam-photo.jpg", import.meta.url), photo); writeFileSync(new URL("../example/exam.pdf", import.meta.url), printed);

// Cut by the tool.
await page.goto(`${at}/app.html#new`); await page.evaluate(() => { const i = document.createElement("input"); i.type = "file"; i.id = "try"; document.body.append(i); });
const cutOut = async (name, type, bytes) => { await page.setInputFiles("#try", { name, mimeType: type, buffer: bytes }); return page.evaluate(async () => { const { readPaper } = await import("./js/files.js"), { cuts, questions } = await readPaper(document.querySelector("#try").files[0], {}), text = (u) => u && btoa(String.fromCharCode(...u)); return { cuts: cuts.map((c) => c && { ...c, jpeg: text(c.jpeg), bare: text(c.bare) }), questions }; }); };
const a = await cutOut("exam-photo.jpg", "image/jpeg", photo), b = await cutOut("exam.pdf", "application/pdf", printed), wanted = [questionsOf(first), questionsOf(second)];
[a, b].forEach((got, k) => { if (got.cuts.length !== wanted[k].length || got.cuts.some((c) => !c)) throw new Error(`paper ${k + 1}: ${got.cuts.filter(Boolean).length} of ${wanted[k].length} questions`); });
b.questions.forEach((q, i) => { if (q.options.join() !== wanted[1][i].options.join()) throw new Error(`printed question ${i + 1}: ${q.options.join(" / ")}`); });
a.cuts.forEach((c, i) => { if (c.right !== wanted[0][i].right) throw new Error(`question ${i + 1}: answer ${c.right}, not ${wanted[0][i].right}`); });
writeFileSync(new URL("../js/example-cuts.js", import.meta.url), `// The questions of the sample exams, cut out of example/ by the tool. Made by tools/make-example.mjs.\nconst bytes = (text) => text && Uint8Array.from(atob(text), (c) => c.charCodeAt(0));\nexport const cuts = ${JSON.stringify([a.cuts, b.cuts])}.map((list) => list.map((c) => ({ ...c, jpeg: bytes(c.jpeg), bare: bytes(c.bare) })));\n`);
writeFileSync(new URL("../js/demo-cut.js", import.meta.url), `// One question of the sample, for the first page. Made by tools/make-example.mjs.\nconst bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)), cut = ${JSON.stringify(a.cuts[5])};\nexport const demo = { ...cut, jpeg: bytes(cut.jpeg), bare: bytes(cut.bare) };\n`);
console.log("cut", a.cuts.length, "from the photo and", b.cuts.length, "from the print"); await browser.close(); server.close();
