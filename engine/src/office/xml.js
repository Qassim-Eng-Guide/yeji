// A small XML reader. Office files are XML inside a zip; this reads them the same way in Node and in a browser.

const NAMED = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'", nbsp: " " };
const point = (n) => { try { return String.fromCodePoint(n); } catch { return ""; } };
export const decode = (s) => (s.includes("&") ? s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (m, h, d, name) => (h ? point(parseInt(h, 16)) : d ? point(+d) : NAMED[name] ?? m)) : s);

const local = (name) => name.slice(name.indexOf(":") + 1);
const NONE = Object.freeze({});
const ATTRIBUTE = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')\s*/y;

/** Thrown for parts that would not fit in memory. */
export class TooBig extends Error {}

/** Text to a tree of `{name, at, kids}`; names lose their prefix, and text nodes are plain strings. */
export function parseXml(s) {
  if (s.length > 1.2e8) throw new TooBig(); // several thousand pages
  const root = { name: "", full: "", at: {}, kids: [] };
  const stack = [root], known = new Map(); // the same few names, kept once
  const named = (full) => { let n = known.get(full); if (!n) known.set(full, (n = [String(full), local(full)])); return n; };
  let top = root, i = 0;
  for (;;) {
    const lt = s.indexOf("<", i);
    if (lt < 0) break;
    if (lt > i && stack.length > 1) top.kids.push(decode(s.slice(i, lt)));
    const next = s[lt + 1];
    if (next === "!") {
      if (s.startsWith("<!--", lt)) i = after(s, "-->", lt);
      else if (s.startsWith("<![CDATA[", lt)) { i = after(s, "]]>", lt); top.kids.push(s.slice(lt + 9, i - 3)); }
      else i = after(s, ">", lt);
    } else if (next === "?") i = after(s, "?>", lt);
    else if (next === "/") {
      i = after(s, ">", lt);
      const full = s.slice(lt + 2, i - 1).trim();
      const at = stack.findLastIndex((n) => n.full === full);
      if (at > 0) { for (let k = at; k < stack.length; k++) stack[k].kids = stack[k].kids.slice(); stack.length = at; } // give back the room the lists grew
      top = stack[stack.length - 1];
    } else {
      let e = lt + 1;
      while (e < s.length && !/[\s/>]/.test(s[e])) e++;
      const [full, name] = named(s.slice(lt + 1, e)), node = { name, full, at: NONE, kids: [] };
      while (/\s/.test(s[e] || "")) e++;
      ATTRIBUTE.lastIndex = e;
      for (let m; (m = ATTRIBUTE.exec(s)); ) { if (node.at === NONE) node.at = {}; node.at[m[1]] = decode(m[2] ?? m[3]); e = ATTRIBUTE.lastIndex; }
      const gt = s.indexOf(">", e);
      if (gt < 0) break;
      top.kids.push(node);
      if (s[gt - 1] !== "/") { stack.push(node); top = node; }
      i = gt + 1;
    }
  }
  return root;
}
function after(s, mark, from) { const at = s.indexOf(mark, from); return at < 0 ? s.length : at + mark.length; }

/** Value of an attribute by its local name. */
export function attr(node, name) {
  if (!node) return undefined;
  if (name in node.at) return node.at[name];
  for (const k in node.at) if (local(k) === name) return node.at[k];
  return undefined;
}
/** Relationship id: `r:id`, `r:embed` and so on, never a plain `id`. */
export function relation(node, name = "id") {
  for (const k in node?.at || {}) if (k.includes(":") && local(k) === name) return node.at[k];
  return undefined;
}
export const child = (node, name) => node?.kids.find((k) => k.name === name);
export const children = (node, name) => (node ? node.kids.filter((k) => k.name === name) : []);
export const path = (node, ...names) => names.reduce((n, name) => child(n, name), node);
export function find(node, name) {
  for (const k of node?.kids || []) {
    if (k.name === name) return k;
    const deep = typeof k === "string" ? null : find(k, name);
    if (deep) return deep;
  }
  return null;
}
export function findAll(node, name, out = []) {
  for (const k of node?.kids || []) if (typeof k !== "string") { if (k.name === name) out.push(k); findAll(k, name, out); }
  return out;
}
export const textOf = (node) => (typeof node === "string" ? node : (node?.kids || []).map(textOf).join(""));
/** "on" switches: `<w:b/>` is true and `<w:b w:val="0"/>` is false. */
export const isOn = (node) => !!node && !/^(?:0|false|off|none)$/i.test(attr(node, "val") ?? "1");
