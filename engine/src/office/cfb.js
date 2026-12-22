// The container of old Office files (.doc, .xls, .ppt): a small file system in one file.

export const isCompound = (b) => b.length > 512 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;

export class Compound {
  constructor(bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const size = 1 << v.getUint16(0x1e, true), small = 1 << v.getUint16(0x20, true);
    const sector = (n) => bytes.subarray((n + 1) * size, (n + 2) * size);
    const u32 = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
    const good = (n) => n < 0xfffffffa && (n + 1) * size < bytes.length;
    const fatSectors = [];
    for (let i = 0; i < 109; i++) { const n = v.getUint32(0x4c + 4 * i, true); if (good(n)) fatSectors.push(n); }
    for (let n = v.getUint32(0x44, true), guard = 0; good(n) && guard < 10000; guard++) {
      const d = u32(sector(n));
      for (let i = 0; i + 8 <= d.byteLength; i += 4) { const s = d.getUint32(i, true); if (good(s)) fatSectors.push(s); }
      n = d.getUint32(d.byteLength - 4, true);
    }
    const fat = [];
    for (const n of fatSectors) { const d = u32(sector(n)); for (let i = 0; i + 4 <= d.byteLength; i += 4) fat.push(d.getUint32(i, true)); }
    const chain = (start, table, read) => {
      const parts = [], seen = new Set();
      for (let n = start; n < 0xfffffffa && !seen.has(n); n = table[n] ?? 0xfffffffe) { seen.add(n); parts.push(read(n)); }
      const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
      let at = 0;
      for (const p of parts) { out.set(p, at); at += p.length; }
      return out;
    };
    const big = (start) => chain(start, fat, sector);
    const directory = big(v.getUint32(0x30, true)), dv = u32(directory);
    this.entries = [];
    for (let i = 0; i + 128 <= directory.length; i += 128) {
      const length = dv.getUint16(i + 64, true), type = directory[i + 66];
      if (!type || length < 2) { this.entries.push(null); continue; }
      let name = "";
      for (let j = 0; j < Math.min(length, 64) - 2; j += 2) name += String.fromCharCode(dv.getUint16(i + j, true));
      this.entries.push({ name, type, left: dv.getUint32(i + 68, true), right: dv.getUint32(i + 72, true), child: dv.getUint32(i + 76, true), start: dv.getUint32(i + 116, true), size: dv.getUint32(i + 120, true) });
    }
    const root = this.entries.find((e) => e?.type === 5);
    if (!root) throw new Error("no directory");
    // Embedded files bring streams of the same names; only those at the top belong to this file.
    const level = (from) => { const out = [], todo = [from.child], seen = new Set(); while (todo.length) { const i = todo.pop(), e = this.entries[i]; if (!e || seen.has(i)) continue; seen.add(i); out.push(e); todo.push(e.left, e.right); } return out; };
    this.top = level(root);
    const twin = this.top.find((e) => e.type === 1 && e.name === "PP97_DUALSTORAGE"); // PowerPoint 95 and 97 in one file
    if (twin) this.top = level(twin);
    const cutoff = v.getUint32(0x38, true) || 4096;
    let mini = null, miniFat = null;
    this.read = (entry) => {
      if (entry.size >= cutoff) return big(entry.start).subarray(0, entry.size);
      if (!mini) {
        mini = big(root.start);
        const t = u32(big(v.getUint32(0x3c, true)));
        miniFat = [];
        for (let i = 0; i + 4 <= t.byteLength; i += 4) miniFat.push(t.getUint32(i, true));
      }
      return chain(entry.start, miniFat, (n) => mini.subarray(n * small, (n + 1) * small)).subarray(0, entry.size);
    };
  }
  find(name) { const same = (e) => e?.type === 2 && e.name.toLowerCase() === name.toLowerCase(); return this.top.find(same) || (this.top.length < 2 ? this.entries.find(same) : null); }
  has(name) { return !!this.find(name); }
  stream(name) { const e = this.find(name); return e ? this.read(e) : null; }
}
