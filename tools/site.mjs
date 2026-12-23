// Puts together what is published: node tools/site.mjs [folder]
//
// Browsers keep files of the site for ten minutes. So that a page never meets code from another day, the code lies in a
// folder that is named after what is in it: when anything in it changes the folder has another name. sw.js gets the list of
// what belongs to this version, for opening the tool without a connection.

import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url)), out = resolve(process.argv[2] || "site"), code = ["css", "engine", "fonts", "js"], pages = ["index.html", "app.html"];
const others = ["manifest.webmanifest", "icon.svg", "icon-180.png", "icon-192.png", "icon-512.png", "share.png", "LICENSE", "THIRD_PARTY.md"];

const files = async (folder) => (await Promise.all((await readdir(join(root, folder), { withFileTypes: true })).map((f) => (f.isDirectory() ? files(`${folder}/${f.name}`) : [`${folder}/${f.name}`])))).flat();
const hash = createHash("sha256"); for (const name of (await Promise.all(code.map(files))).flat().sort()) hash.update(`${name}\n`).update(await readFile(join(root, name)));
const place = hash.digest("hex").slice(0, 10);

await mkdir(out); // (fails where there is something already: nothing is ever wiped)
for (const folder of code) await cp(join(root, folder), join(out, place, folder), { recursive: true });
for (const name of others) await cp(join(root, name), join(out, name));
for (const name of pages) await writeFile(join(out, name), (await readFile(join(root, name), "utf8")).replace(new RegExp(`\\b(href|src)="((?:${code.join("|")})/)`, "g"), `$1="${place}/$2`));
const list = {}, name = (data, path) => `${createHash("sha256").update(data).digest("hex").slice(0, 16)}${extname(path)}`;
for (const path of [...pages, "manifest.webmanifest", "icon.svg", "icon-180.png", "icon-192.png", "icon-512.png"]) list[path] = name(await readFile(join(out, path)), path);
for (const path of (await Promise.all(code.map(files))).flat().sort()) list[path] = name(await readFile(join(root, path)), path);
const worker = await readFile(join(root, "sw.js"), "utf8"), blank = 'PLACE = "", FILES = {}'; if (!worker.includes(blank)) throw new Error("sw.js has no place for the list");
await writeFile(join(out, "sw.js"), worker.replace(blank, () => `PLACE = "${place}", FILES = ${JSON.stringify(list)}`));
console.log(`${out}: ${place}`);
