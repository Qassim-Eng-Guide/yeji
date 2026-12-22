// The zip around Office files: parts by name, and the links between them.

import { unzipSync, Unzip, UnzipInflate } from "../../vendor/fflate.js";
import { parseXml, attr, children, child, TooBig } from "./xml.js";

const LIMIT = 400 * 1024 * 1024; // a part that unpacks to more than this is an attack, not a document

export class Package {
  constructor(bytes) {
    this.bytes = bytes;
    this.names = new Map(); // lower case → stored name
    this.trees = new Map();
    this.big = new Set(); // names over the limit
    this.saved = null;
    try {
      unzipSync(bytes, { filter: (f) => { if (f.originalSize < LIMIT) this.names.set(clean(f.name), f.name); else this.big.add(clean(f.name)); return false; } });
    } catch (error) { // the end of the file is missing: save the parts that arrived whole
      this.saved = salvage(bytes);
      for (const name of this.saved.keys()) this.names.set(clean(name), name);
      if (!this.names.size) throw error;
    }
  }
  has(name) { return this.names.has(clean(name)) || this.big.has(clean(name)); }
  list(pattern) { return [...this.names.keys()].filter((n) => pattern.test(n)); }
  read(name) {
    const stored = this.names.get(clean(name));
    if (this.saved) return this.saved.get(stored) || null;
    return stored === undefined ? null : unzipSync(this.bytes, { filter: (f) => f.name === stored })[stored] || null;
  }
  text(name) { if (this.big.has(clean(name))) throw new TooBig(); const b = this.read(name); return b && decodeXml(b); }
  xml(name) {
    if (!this.trees.has(name)) { const t = this.text(name); this.trees.set(name, t === null ? null : parseXml(t)); }
    return this.trees.get(name);
  }
  /** Relationships of a part: id → { type, target, external }. */
  links(name) {
    const at = name.lastIndexOf("/"), dir = name.slice(0, at + 1);
    const tree = this.xml(`${dir}_rels/${name.slice(at + 1)}.rels`);
    const out = new Map();
    for (const r of children(child(tree, "Relationships"), "Relationship")) {
      const external = attr(r, "TargetMode") === "External", target = attr(r, "Target") || "";
      out.set(attr(r, "Id"), { type: (attr(r, "Type") || "").split("/").pop(), external, target: external ? target : resolve(dir, target) });
    }
    return out;
  }
  /** Path of the main part. */
  main(fallback) {
    for (const l of this.links("").values()) if (l.type === "officeDocument" && this.has(l.target)) return l.target;
    return fallback;
  }
  title() {
    const t = this.xml("docProps/core.xml");
    const node = child(child(t, "coreProperties"), "title");
    return node ? node.kids.filter((k) => typeof k === "string").join("").trim() : "";
  }
}

const clean = (name) => { let n = name.replace(/\\/g, "/").replace(/^\/+/, ""); try { n = decodeURIComponent(n); } catch { /* a plain percent sign */ } return n.toLowerCase(); };

function resolve(dir, target) {
  if (target.startsWith("/")) return target.slice(1);
  const parts = (dir + target).split("/"), out = [];
  for (const p of parts) if (p === "..") out.pop(); else if (p !== "." && p) out.push(p);
  return out.join("/");
}

export function decodeXml(b) {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  const head = String.fromCharCode(...b.subarray(0, 120)), name = /encoding\s*=\s*["']([\w-]+)["']/i.exec(head)?.[1] || "utf-8";
  try { return new TextDecoder(name).decode(b); } catch { return new TextDecoder().decode(b); }
}

function salvage(bytes) {
  const out = new Map();
  try {
    const reader = new Unzip((file) => {
      const parts = [];
      let size = 0;
      file.ondata = (error, part, last) => {
        if (error || size > LIMIT) return;
        parts.push(part);
        size += part.length;
        if (!last) return;
        const whole = new Uint8Array(size);
        parts.reduce((at, p) => { whole.set(p, at); return at + p.length; }, 0);
        out.set(file.name, whole);
      };
      file.start();
    });
    reader.register(UnzipInflate);
    reader.push(bytes, true);
  } catch { /* keep what was read before the break */ }
  return out;
}
