// A small server for trying the site on this computer: node tools/serve.mjs, then open the address it prints.
// SITE=folder serves what tools/site.mjs put together instead.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = process.env.SITE ? resolve(process.env.SITE) : fileURLToPath(new URL("..", import.meta.url)), port = Number(process.env.PORT || 8080);
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".wasm": "application/wasm", ".json": "application/json", ".webmanifest": "application/manifest+json" };
export const server = createServer(async (ask, answer) => {
  let path; try { path = normalize(decodeURIComponent(new URL(ask.url, "http://x").pathname)); } catch { path = "/"; }
  if (path.includes("..") || path.includes("/.")) { answer.writeHead(404).end(); return; }
  if (path.endsWith("/")) path += "index.html";
  try { const data = await readFile(join(root, path)); answer.writeHead(200, { "content-type": types[extname(path)] || "application/octet-stream", "cache-control": "no-store" }).end(data); } catch { answer.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("غير موجود"); }
});
if (process.argv[1] === fileURLToPath(import.meta.url)) server.listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}`));
