// Prepares a photo or a scan for reading: even light, dark text on white.

/**
 * A page as an 8-bit grey PGM file, which Tesseract opens without unpacking, and the
 * table lines that were drawn on it. Shadows and dark panels are evened out when there
 * are any; a clean page is left alone.
 * @param {{data:Uint8ClampedArray,width:number,height:number}} image RGBA pixels
 * @returns {{file:Uint8Array, rules:{h:boolean,at:number,from:number,to:number}[]}}
 */
export function prepare(image) {
  const { data, width, height } = image, plain = new Uint8Array(width * height), tones = new Uint32Array(256);
  for (let i = 0, j = 0; j < plain.length; i += 4, j++) tones[(plain[j] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8)]++;
  // On bright paper dark boxes are plain to see; in a photo they are looked for once the shadows are gone.
  let bright = 0;
  for (let t = 200; t < 256; t++) bright += tones[t];
  if (bright > 0.6 * plain.length) flipBadges(plain, width, height);
  let { grey } = level(plain, width, height);
  if (bright <= 0.6 * plain.length) flipBadges(grey, width, height);
  grey = straighten(grey, width, height);
  const rules = takeLines(grey, width, height);
  return { file: pgm(grey, width, height), rules };
}

/**
 * Brings crooked lines level by sliding the columns of the picture up or down. A photo
 * taken at an angle leans more at one end of the page, so the slope may change on the way.
 */
function straighten(grey, w, h) {
  const F = 4, sw = Math.floor(w / F), sh = Math.floor(h / F), xs = [], ys = [];
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) if (grey[y * F * w + x * F] < 128) { xs.push(x - sw / 2); ys.push(y); }
  if (xs.length < 400 || xs.length > 0.4 * sw * sh) return grey;
  const sums = new Float64Array(sh * 2);
  /** How sharply rows of ink and rows of paper alternate when the page is read along this slope. */
  const sharp = (slope, from, to) => {
    sums.fill(0);
    for (let i = 0; i < xs.length; i++) if (ys[i] >= from && ys[i] < to) sums[Math.round(ys[i] - slope * xs[i]) + (sh >> 1)]++;
    let total = 0;
    for (let k = 1; k < sums.length; k++) total += (sums[k] - sums[k - 1]) ** 2;
    return total;
  };
  const find = (from, to, around = 0, reach = 0.075, step = 0.005) => {
    let best = around, top = -1;
    for (let s = around - reach; s <= around + reach + 1e-9; s += step) { const v = sharp(s, from, to); if (v > top) { top = v; best = s; } }
    return step < 0.002 ? best : find(from, to, best, step, step / 4);
  };
  const all = find(0, sh), level = sharp(0, 0, sh);
  if (sharp(all, 0, sh) < 1.06 * level) return grey;
  const part = (a, b) => { let n = 0; for (const y of ys) if (y >= a * sh && y < b * sh) n++; return n > 0.12 * xs.length ? find(a * sh, b * sh, all, 0.03) : all; };
  const top = part(0, 0.45), low = part(0.55, 1), change = Math.abs(low - top) < 0.045 ? low - top : 0;
  if (Math.abs(all) < 0.0018 && Math.abs(change) < 0.004) return grey;
  const out = new Uint8Array(grey.length).fill(255);
  for (let y = 0; y < h; y++) {
    const slope = change ? top + change * Math.min(1, Math.max(0, (y / h - 0.225) / 0.55)) : all;
    for (let x = 0; x < w; x++) { const from = y + Math.round(slope * (x - w / 2)); if (from >= 0 && from < h) out[y * w + x] = grey[from * w + x]; }
  }
  return out;
}

/**
 * Light numbers on small dark boxes, such as the number of a question. OCR skips them,
 * so each box is turned into dark on white.
 */
function flipBadges(grey, w, h) {
  const T = 8, tx = Math.floor(w / T), ty = Math.floor(h / T), solid = new Uint8Array(tx * ty);
  for (let y = 0; y < ty; y++) for (let x = 0; x < tx; x++) {
    let n = 0;
    for (let j = 0; j < T; j++) for (let i = 0, at = (y * T + j) * w + x * T; i < T; i++) if (grey[at + i] < 140) n++;
    if (n >= T * T * 0.92) solid[y * tx + x] = 1;
  }
  const seen = new Uint8Array(tx * ty);
  for (let start = 0; start < solid.length; start++) {
    if (!solid[start] || seen[start]) continue;
    let x0 = tx, y0 = ty, x1 = 0, y1 = 0, count = 0;
    const todo = [start];
    seen[start] = 1;
    while (todo.length) {
      const t = todo.pop(), x = t % tx, y = (t / tx) | 0;
      count++;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const nx = x + i, ny = y + j, k = ny * tx + nx; if (nx >= 0 && ny >= 0 && nx < tx && ny < ty && solid[k] && !seen[k]) { seen[k] = 1; todo.push(k); } }
    }
    if (count < 5) continue;
    let a = x0 * T, b = (x1 + 1) * T, c = y0 * T, d = (y1 + 1) * T;
    const column = (x) => { let n = 0; for (let y = c; y < d; y++) if (grey[y * w + x] < 140) n++; return n > 0.5 * (d - c); };
    const row = (y) => { let n = 0; for (let x = a; x < b; x++) if (grey[y * w + x] < 140) n++; return n > 0.5 * (b - a); };
    for (let k = 0; k < T && a > 0 && column(a - 1); k++) a--;
    for (let k = 0; k < T && b < w && column(b); k++) b++;
    for (let k = 0; k < T && c > 0 && row(c - 1); k++) c--;
    for (let k = 0; k < T && d < h && row(d); k++) d++;
    const wide = b - a, high = d - c;
    if (wide < 22 || high < 22 || wide * high > 0.12 * w * h || high > 0.12 * h) continue;
    // Light marks inside a full shape; the strokes of a large letter leave the shape open.
    let dark = 0, light = 0, edge = 0;
    for (let y = c; y < d; y++) {
      let from = a, to = b - 1;
      while (from < b && grey[y * w + from] >= 140) from++;
      while (to >= a && grey[y * w + to] >= 140) to--;
      edge += Math.max(0, wide - Math.max(0, to - from + 1));
      for (let x = from; x <= to; x++) if (grey[y * w + x] < 140) dark++; else light++;
    }
    if (light < Math.max(14, 0.004 * (dark + light)) || light > 0.5 * (dark + light) || edge > 0.24 * wide * high || dark < 0.45 * wide * high) continue;
    for (let y = c; y < d; y++) {
      let from = a, to = b - 1;
      while (from < b && grey[y * w + from] >= 140) from++;
      while (to >= a && grey[y * w + to] >= 140) to--;
      for (let x = Math.max(0, a - 2); x < Math.min(w, b + 2); x++) { const k = y * w + x; grey[k] = x < from + 2 || x > to - 2 ? 255 : 255 - grey[k]; }
    }
    // Soft edges above and below would read as lines.
    for (const y of [c - 2, c - 1, c, c + 1, d - 2, d - 1, d, d + 1]) if (y >= 0 && y < h) grey.fill(255, y * w + Math.max(0, a - 2), y * w + Math.min(w, b + 2));
  }
}

/**
 * Finds drawn table lines and wipes them, because they hide the text in the cells.
 * Long strokes inside letters stay: a line must be long or meet a line that crosses it.
 */
function takeLines(grey, w, h) {
  const dark = (i) => grey[i] < 150;
  const find = (across, along, step, next, least) => {
    // Runs of dark pixels, linked with runs that touch them on the row before.
    const lines = [];
    let open = [];
    for (let a = 0; a < across; a++) {
      const runs = [];
      let from = -1, miss = 0;
      for (let b = 0, i = a * next; b <= along; b++, i += step) {
        if (b < along && dark(i)) { if (from < 0) from = b; miss = 0; }
        else if (from >= 0 && (++miss > 2 || b === along)) {
          const to = b - miss + 1;
          if (to - from >= least) runs.push([from, to]);
          from = -1; miss = 0;
        }
      }
      const still = [];
      for (const [f, t] of runs) {
        const known = open.filter((l) => l.lastFrom <= t + 3 && l.lastTo >= f - 3);
        const line = known[0] || { from: f, to: t, a0: a, a1: a, cells: [] };
        if (!known.length) lines.push(line);
        for (const other of known.slice(1)) { // two pieces meet
          line.from = Math.min(line.from, other.from); line.to = Math.max(line.to, other.to);
          line.a0 = Math.min(line.a0, other.a0); line.cells.push(...other.cells); other.gone = true;
        }
        line.from = Math.min(line.from, f); line.to = Math.max(line.to, t); line.a1 = a;
        line.lastFrom = f; line.lastTo = t;
        line.cells.push([a, f, t]);
        if (!still.includes(line)) still.push(line);
      }
      open = still;
    }
    return lines.filter((l) => !l.gone && l.a1 - l.a0 <= Math.max(9, 0.03 * (l.to - l.from)) );
  };
  const unit = Math.max(w, h) / 2200; // sizes below are for a page at 200 dpi
  const H = find(h, w, 1, w, Math.round(38 * unit)).filter((l) => l.to - l.from >= 90 * unit);
  const V = find(w, h, w, 1, Math.round(30 * unit)).filter((l) => l.to - l.from >= 34 * unit);
  const near = 7 * unit;
  const meets = (x, y) => y.a1 >= x.from - near && y.a0 <= x.to + near && x.a1 >= y.from - near && x.a0 <= y.to + near;
  let hs = H, vs = V;
  for (let k = 0; k < 3; k++) {
    hs = hs.filter((l) => l.to - l.from > 260 * unit || vs.filter((v) => meets(l, v)).length >= 2);
    vs = vs.filter((l) => l.to - l.from > 420 * unit || hs.filter((x) => meets(l, x)).length >= 2);
  }
  const rules = [];
  for (const [list, flat] of [[hs, true], [vs, false]]) for (const l of list) {
    for (const [a, f, t] of l.cells) for (let d = -1; d <= 1; d++) {
      const line = a + d;
      if (line < 0 || line >= (flat ? h : w)) continue;
      for (let b = Math.max(0, f - 1); b < Math.min(flat ? w : h, t + 1); b++) grey[flat ? line * w + b : b * w + line] = 255;
    }
    rules.push({ h: flat, at: (l.a0 + l.a1) / 2, from: l.from, to: l.to });
  }
  return rules;
}

function level(grey, w, h) {
  // The ground of each tile is its most common side: bright paper or a dark panel.
  const size = Math.max(24, Math.round(Math.max(w, h) / 90)), tx = Math.ceil(w / size), ty = Math.ceil(h / size);
  const bright = new Float32Array(tx * ty), dim = new Float32Array(tx * ty), side = new Int8Array(tx * ty);
  const hist = new Uint32Array(256);
  let darkTiles = 0, lightTiles = 0;
  for (let y = 0; y < ty; y++) for (let x = 0; x < tx; x++) {
    hist.fill(0);
    let n = 0;
    for (let j = y * size; j < Math.min(h, (y + 1) * size); j += 2) for (let i = x * size; i < Math.min(w, (x + 1) * size); i += 2) { hist[grey[j * w + i]]++; n++; }
    const at = (share) => { let sum = 0, v = 0; while (v < 255 && (sum += hist[v]) < share * n) v++; return v; };
    const low = at(0.03), mid = at(0.5), high = at(0.97), t = y * tx + x;
    bright[t] = at(0.8) + 1;
    dim[t] = at(0.25) + 1;
    if (high - low < 45) continue; // no letters here: follow the neighbours
    side[t] = high - mid > 1.3 * (mid - low) && mid < 170 ? -1 : 1; // light letters on a dark ground, or the usual
    if (side[t] < 0) darkTiles++; else lightTiles++;
  }
  for (let round = 0; round < 6; round++) {
    const before = side.slice();
    for (let y = 0; y < ty; y++) for (let x = 0; x < tx; x++) {
      if (before[y * tx + x]) continue;
      let sum = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (x + i >= 0 && x + i < tx && y + j >= 0 && y + j < ty) sum += before[(y + j) * tx + x + i];
      side[y * tx + x] = Math.sign(sum);
    }
  }
  const usual = darkTiles > lightTiles ? -1 : 1;
  const papers = [...bright.keys()].filter((t) => side[t] > 0).map((t) => bright[t]).sort((a, b) => a - b);
  const spread = papers.length > 8 ? papers[Math.floor(papers.length * 0.95)] - papers[Math.floor(papers.length * 0.05)] : 0;
  if (spread < 48 && Math.min(darkTiles, lightTiles) < 0.03 * (darkTiles + lightTiles)) return { grey: usual < 0 ? grey.map((v) => 255 - v) : grey, width: w, height: h };
  const ground = bright.map((v, t) => ((side[t] || usual) < 0 ? -dim[t] : v));
  // Smooth over neighbours that agree, so that letters do not become ground.
  const even = new Float32Array(tx * ty);
  for (let y = 0; y < ty; y++) for (let x = 0; x < tx; x++) {
    const near = [];
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (x + i >= 0 && x + i < tx && y + j >= 0 && y + j < ty) near.push(ground[(y + j) * tx + x + i]);
    const dark = near.filter((v) => v < 0).length * 2 > near.length, same = near.filter((v) => v < 0 === dark).sort((a, b) => a - b);
    even[y * tx + x] = same[same.length >> 1];
  }
  for (let y = 0; y < h; y++) {
    const fy = Math.min(ty - 1, Math.max(0, y / size - 0.5)), y0 = fy | 0, y1 = Math.min(ty - 1, y0 + 1), wy = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(tx - 1, Math.max(0, x / size - 0.5)), x0 = fx | 0, x1 = Math.min(tx - 1, x0 + 1), wx = fx - x0;
      const here = even[((y / size) | 0) * tx + ((x / size) | 0)], dark = here < 0;
      const a = even[y0 * tx + x0], b = even[y0 * tx + x1], c = even[y1 * tx + x0], d = even[y1 * tx + x1];
      const ka = a < 0 === dark ? (1 - wx) * (1 - wy) : 0, kb = b < 0 === dark ? wx * (1 - wy) : 0, kc = c < 0 === dark ? (1 - wx) * wy : 0, kd = d < 0 === dark ? wx * wy : 0;
      const k = ka + kb + kc + kd, g = Math.abs(k > 0.01 ? (a * ka + b * kb + c * kc + d * kd) / k : here);
      const p = grey[y * w + x];
      let v = dark ? 255 - ((p - g) * 255) / Math.max(60, 235 - g) : (p * 255) / Math.max(40, g);
      v = v > 235 ? 255 : v < 0 ? 0 : v;
      grey[y * w + x] = v;
    }
  }
  return { grey, width: w, height: h };
}

function pgm(grey, w, h) {
  const head = new TextEncoder().encode(`P5\n${w} ${h}\n255\n`), out = new Uint8Array(head.length + grey.length);
  out.set(head);
  out.set(grey, head.length);
  return out;
}
