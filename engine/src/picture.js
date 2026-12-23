// Prepares a photo or a scan for reading: even light, dark text on white.

/**
 * A page as an 8-bit grey PGM file, which Tesseract opens without unpacking, and the
 * table lines that were drawn on it. Shadows and dark panels are evened out when there
 * are any; a clean page is left alone.
 * @param {{data:Uint8ClampedArray,width:number,height:number}} image RGBA pixels
 * @param {boolean} paper it is known to be a sheet of paper, such as an exam: shadows and folds are taken away with a finer map
 * @returns {{file:Uint8Array, rules:{h:boolean,at:number,from:number,to:number}[], tilt:number[]|null}} `tilt` says how crooked lines were brought level
 */
export function prepare(image, paper = false) {
  const { data, width, height } = image, plain = new Uint8Array(width * height), tones = new Uint32Array(256);
  for (let i = 0, j = 0; j < plain.length; i += 4, j++) tones[(plain[j] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8)]++;
  const wiped = wipeMarker(data, plain, width, height);
  // On bright paper dark boxes are plain to see; in a photo they are looked for once the shadows are gone.
  let bright = 0;
  for (let t = 200; t < 256; t++) bright += tones[t];
  if (bright > 0.6 * plain.length) flipBadges(plain, width, height);
  let grey = plain;
  if (paper) {
    const light = lightOf(data, width, height, wiped), ink = new Uint8Array(plain.length), on = markerOn(wiped, "wipe");
    for (let y = 0; y < height; y++) light(y, (x, r, g, b) => {
      const k = y * width + x, v = (plain[k] = even(plain[k], 0.3 * r + 0.59 * g + 0.11 * b)); if (v < 195 && !on(x, y)) ink[k] = inkOf(even(data[4 * k], r), even(data[4 * k + 1], g), even(data[4 * k + 2], b));
    });
    penOf(ink, width, height)?.forEach((k) => { plain[k] = 255; }); sharpen(plain, width, height);
  } else {
    ({ grey } = level(plain, width, height));
    if (bright <= 0.6 * plain.length) flipBadges(grey, width, height);
  }
  const tilt = slopes(grey, width, height);
  if (tilt) grey = straighten(grey, width, height, tilt);
  const rules = takeLines(grey, width, height);
  return { file: pgm(grey, width, height), rules, tilt };
}

/**
 * The same page for people to look at, as a scanner would give it: white paper, level lines, every colour kept.
 * `bare` is the page without its highlighter and without rings and ticks of a coloured pen, for who wants to be asked before
 * seeing the answer, and `marks` tells how much of each of the `places` [x0, y0, x1, y1] is highlighted. A page that was
 * not photographed keeps its light as it is; there `lines` tells where its text stands.
 * @returns {{colour:Uint8ClampedArray, bare:Uint8ClampedArray|null, marks:number[]}} RGBA pixels
 */
export function sheet({ data, width: w, height: h }, { photo = true, tilt = null, places = [], lines = null } = {}) {
  const plain = new Uint8Array(w * h); for (let i = 0, j = 0; j < plain.length; i += 4, j++) plain[j] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
  const wiped = wipeMarker(data, plain, w, h), on = markerOn(wiped, "full");
  const light = photo && lightOf(data, w, h, wiped);
  const colour = photo ? new Uint8ClampedArray(data.length) : data;
  if (photo) for (let y = 0; y < h; y++) light(y, (x, r, g, b) => {
    const k = y * w + x, i = 4 * k; colour[i] = even(data[i], r); colour[i + 1] = even(data[i + 1], g); colour[i + 2] = even(data[i + 2], b); colour[i + 3] = 255;
    plain[k] = even(plain[k], 0.3 * r + 0.59 * g + 0.11 * b);
  });
  let bare = null; if (wiped) { bare = colour.slice(); for (let y = 0, k = 0; y < h; y++) for (let x = 0; x < w; x++, k++) if (wiped.wipe[((y / wiped.T) | 0) * wiped.tx + ((x / wiped.T) | 0)]) bare[4 * k] = bare[4 * k + 1] = bare[4 * k + 2] = plain[k]; }
  const ink = new Uint8Array(w * h), wide = markerOn(wiped, "wipe"); for (let y = 0, k = 0; y < h; y++) for (let x = 0; x < w; x++, k++) if (!wide(x, y)) ink[k] = inkOf(colour[4 * k], colour[4 * k + 1], colour[4 * k + 2]);
  const pen = penOf(ink, w, h, photo ? null : lines); if (pen) { bare ??= colour.slice(); for (const k of pen) bare[4 * k] = bare[4 * k + 1] = bare[4 * k + 2] = 255; }
  const shift = tilt ? shiftOf(tilt, w, h) : () => 0, level = (pixels) => (tilt && pixels ? straighten(pixels, w, h, tilt, 4) : pixels), seen = [level(colour), level(bare)];
  if (photo) { // the frame around the page is no part of any question
    const from = seen[1] || seen[0], grey = new Uint8Array(w * h); for (let i = 0, j = 0; j < grey.length; i += 4, j++) grey[j] = (from[i] * 77 + from[i + 1] * 150 + from[i + 2] * 29) >> 8;
    const before = grey.slice(); takeFrame(grey, w, h); for (let y = 1, k = w; y < h - 1; y++) for (let x = 0; x < w; x++, k++) if (grey[k] !== before[k]) for (const p of seen) if (p) for (const n of [k - 1, k, k + 1]) p[4 * n] = p[4 * n + 1] = p[4 * n + 2] = 255;
  }
  return { colour: seen[0], bare: seen[1], marks: places.map(([x0, y0, x1, y1]) => {
    if (!wiped) return 0; let full = 0, n = 0;
    for (let y = y0 + 2; y < y1; y += 4) for (let x = x0 + 2; x < x1; x += 4) { n++; if (on(x | 0, Math.max(0, Math.min(h - 1, y + shift(x, y))) | 0)) full++; }
    return n ? full / n : 0;
  }) };
}

/** How bright the paper is in each part of a photo, and of which tint. Where a part is all dark or all marked, it is taken from the parts around it. */
function lightOf(data, w, h, wiped) {
  const on = markerOn(wiped, "full");
  const S = Math.max(24, Math.round(Math.max(w, h) / 48)), tx = Math.ceil(w / S), ty = Math.ceil(h / S);
  const around = (list, t, r, pick) => { const near = []; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const x = (t % tx) + i, y = ((t / tx) | 0) + j; if (x >= 0 && y >= 0 && x < tx && y < ty) near.push(list[y * tx + x]); } return pick(near.sort((p, q) => p - q)); };
  const grounds = [0, 1, 2].map((c) => {
    const own = new Float32Array(tx * ty), tones = new Uint32Array(256);
    for (let t = 0; t < own.length; t++) {
      let n = 0; tones.fill(0); const x0 = (t % tx) * S, y0 = ((t / tx) | 0) * S;
      for (let y = y0; y < Math.min(h, y0 + S); y += 2) for (let x = x0; x < Math.min(w, x0 + S); x += 2) if (!on(x, y)) { tones[data[4 * (y * w + x) + c]]++; n++; }
      let v = 255; for (let sum = 0; v > 0 && (sum += tones[v]) < 0.2 * n; ) v--; own[t] = n > (S * S) / 16 ? v : 0;
    }
    const filled = own.map((v, t) => Math.max(v, 0.72 * around(own, t, 2, (l) => l[Math.floor(0.8 * (l.length - 1))]), 45)), middle = filled.map((_, t) => around(filled, t, 1, (l) => l[l.length >> 1]));
    return middle.map((_, t) => around(middle, t, 1, (l) => l.reduce((p, q) => p + q, 0) / l.length));
  });
  /** Gives, for every pixel of a row, the light of red, green and blue there. */
  return (y, visit) => {
    const fy = Math.min(ty - 1, Math.max(0, y / S - 0.5)), a = (fy | 0) * tx, b = Math.min(ty - 1, (fy | 0) + 1) * tx, wy = fy - (fy | 0);
    for (let x = 0; x < w; x++) {
      const fx = Math.min(tx - 1, Math.max(0, x / S - 0.5)), c = fx | 0, d = Math.min(tx - 1, c + 1), wx = fx - c, at = (g) => (g[a + c] * (1 - wx) + g[a + d] * wx) * (1 - wy) + (g[b + c] * (1 - wx) + g[b + d] * wx) * wy;
      visit(x, at(grounds[0]), at(grounds[1]), at(grounds[2]));
    }
  };
}
const CURVE = Uint8ClampedArray.from({ length: 512 }, (_, v) => ((v - 34) * 255) / 200), even = (v, light) => CURVE[Math.min(511, ((v * 250) / light) | 0)]; // (ink to black, paper to white)
const markerOn = (wiped, which) => (wiped ? (x, y) => wiped[which][((y / wiped.T) | 0) * wiped.tx + ((x / wiped.T) | 0)] : () => 0);

/** A photo that went through a chat is small and soft. Its letters are made crisp again before they are read; the grain of paper and table (up to `quiet`) is not. */
function sharpen(grey, w, h, amount = 1.2, quiet = 12) {
  let soft = grey; for (let k = 0; k < 2; k++) soft = smooth(smooth(soft, h, w, w, 1), w, h, 1, w); // two boxes after one another are nearly a bell
  for (let k = 0; k < grey.length; k++) { const d = grey[k] - soft[k]; if (d <= quiet && d >= -quiet) continue; const v = grey[k] + amount * (d > 0 ? d - quiet : d + quiet); grey[k] = v < 0 ? 0 : v > 255 ? 255 : v; }
}
/** Every pixel becomes the mean of the seven around it, along a row or a column. */
function smooth(grey, across, along, next, step) {
  const out = new Uint8Array(grey.length), R = 3;
  for (let a = 0; a < across; a++) {
    const from = a * next, at = (i) => grey[from + step * (i < 0 ? 0 : i >= along ? along - 1 : i)]; let sum = 0; for (let i = -R; i <= R; i++) sum += at(i);
    for (let i = 0, k = from; i < along; i++, k += step) { out[k] = (sum + R) / (2 * R + 1); sum += at(i + R + 1) - at(i - R); }
  }
  return out;
}

const PEN = 1, BLACK = 2;
/** What a pixel of an evenly lit page is: ink of a coloured pen or of a coloured print, black ink, or neither. */
function inkOf(r, g, b) {
  const most = r > g ? (r > b ? r : b) : g > b ? g : b, least = r < g ? (r < b ? r : b) : g < b ? g : b;
  return least > 175 ? 0 : most - least > 60 && r * 77 + g * 150 + b * 29 < 42000 ? PEN : most < 120 && most - least < 45 ? BLACK : 0;
}

/** Pieces of one kind of ink, each with its box and its pixels. Gaps of `reach` pixels do not part them. */
function blots(ink, w, h, kind, reach) {
  const out = [], seen = new Uint8Array(ink.length), todo = [];
  for (let start = 0; start < ink.length; start++) {
    if (ink[start] !== kind || seen[start]) continue;
    const one = { x0: w, x1: 0, y0: h, y1: 0, at: [] }; seen[start] = 1; todo.push(start);
    while (todo.length) {
      const k = todo.pop(), x = k % w, y = (k / w) | 0; one.at.push(k); if (x < one.x0) one.x0 = x; if (x > one.x1) one.x1 = x; if (y < one.y0) one.y0 = y; if (y > one.y1) one.y1 = y;
      for (let j = Math.max(0, y - reach); j <= Math.min(h - 1, y + reach); j++) for (let i = Math.max(0, x - reach), n = j * w + i; i <= Math.min(w - 1, x + reach); i++, n++) if (ink[n] === kind && !seen[n]) { seen[n] = 1; todo.push(n); }
    }
    out.push(one);
  }
  return out;
}

/**
 * Rings, ticks and lines of a coloured pen. They stand in the way of the letters under them, and they give the answer away.
 * What is printed in colour is left alone: a row of coloured letters, or a coloured word among black ones.
 * @param ink for every pixel PEN, BLACK or 0
 * @param lines boxes of the text [x0, y0, x1, y1], where they are known
 * @returns {number[]|null} the pixels of the pen, with its soft edge
 */
function penOf(ink, w, h, lines = null) {
  // Wide patches of colour are no pen: the table under the sheet, a picture, a marker too faint to be known as one.
  const T = Math.max(10, Math.round(Math.max(w, h) / 120)), tx = Math.ceil(w / T), ty = Math.ceil(h / T), filled = new Uint16Array(tx * ty), tinted = new Uint16Array(tx * ty), wide = new Uint8Array(tx * ty);
  for (let y = 0, k = 0; y < h; y++) for (let x = 0; x < w; x++, k++) if (ink[k]) { const t = ((y / T) | 0) * tx + ((x / T) | 0); filled[t]++; if (ink[k] === PEN) tinted[t]++; }
  const full = (x, y) => x < 0 || y < 0 || x >= tx || y >= ty || (filled[y * tx + x] > 0.55 * Math.min(T, w - x * T) * Math.min(T, h - y * T) && tinted[y * tx + x] > 0.1 * filled[y * tx + x]); // (a stroke, however thick, never fills four of them that meet; what goes on beyond the photo does)
  for (let y = -1; y < ty; y++) for (let x = -1; x < tx; x++) if (full(x, y) && full(x + 1, y) && full(x, y + 1) && full(x + 1, y + 1)) for (let j = Math.max(0, y - 1); j <= Math.min(ty - 1, y + 2); j++) for (let i = Math.max(0, x - 1); i <= Math.min(tx - 1, x + 2); i++) wide[j * tx + i] = 1;
  let tint = 0, black = 0; for (let y = 0, k = 0; y < h; y++) for (let x = 0; x < w; x++, k++) { if (ink[k] === PEN) { if (wide[((y / T) | 0) * tx + ((x / T) | 0)]) ink[k] = 0; else tint++; } else if (ink[k] === BLACK) black++; }
  if (tint < 60 || tint > 0.6 * black) return null; // (a page written in blue is no page with marks on it)
  const tall = blots(ink, w, h, BLACK, 1).filter((b) => b.at.length > 11 && b.x1 - b.x0 < 0.2 * w).map((b) => b.y1 - b.y0 + 1).sort((a, b) => a - b), H = Math.max(h / 150, Math.min(h / 24, 1.25 * (tall[Math.floor(0.75 * tall.length)] || 0))); // about the height of a line
  const under = (b) => { let n = 0; for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0, k = y * w + x; x <= b.x1; x++, k++) if (ink[k] === BLACK) n++; return n; };
  /** Is there black ink beside this place, on the same row, up to so many pixels away? */
  const beside = (b, step) => { const from = Math.round(step < 0 ? b.x0 - 2 : b.x1 + 2), y0 = Math.round(b.y0 + 0.2 * (b.y1 - b.y0)), y1 = Math.round(b.y1 - 0.2 * (b.y1 - b.y0)); for (let i = 0, x = from; i < 1.1 * H && x > 0 && x < w - 1; i++, x += step) for (let y = y0; y <= y1; y++) if (ink[y * w + x] === BLACK) return true; return false; };
  const beyond = (b) => { for (let y = Math.max(0, ((b.y0 / T) | 0) - 1); y <= Math.min(ty - 1, ((b.y1 / T) | 0) + 1); y++) for (let x = Math.max(0, ((b.x0 / T) | 0) - 1); x <= Math.min(tx - 1, ((b.x1 / T) | 0) + 1); x++) if (wide[y * tx + x]) return true; return false; }; // (the edge of the table)
  const found = blots(ink, w, h, PEN, 2).filter((b) => b.at.length > 0.03 * H * H && !beyond(b)), rows = [], pen = [];
  for (const b of found) { b.flat = b.x1 - b.x0 > 5 * (b.y1 - b.y0 + 1) && b.y1 - b.y0 < 0.45 * H; b.over = under(b) > 0.25 * b.at.length; }
  for (const b of [...found].sort((p, q) => p.x0 - q.x0)) { // letters that stand in a row
    if (b.flat || b.over) continue; const row = rows.find((r) => b.x0 - r.x1 < 0.8 * H && Math.min(b.y1, r.y1) - Math.max(b.y0, r.y0) > 0.4 * Math.min(b.y1 - b.y0, r.y1 - r.y0));
    if (row) { row.of.push(b); row.x1 = Math.max(row.x1, b.x1); row.y0 = Math.min(row.y0, b.y0); row.y1 = Math.max(row.y1, b.y1); } else rows.push({ ...b, of: [b] });
  }
  for (const r of rows) for (const b of r.of) b.print = r.of.length > 2 && r.x1 - r.x0 > 2.2 * H && r.y1 - r.y0 < 2.4 * H;
  for (const b of found) {
    let own = b.flat || b.over;
    if (!own && lines) { // the text of a file is known: what stands inside a line is part of it, what stands close beside one is not
      const near = lines.filter(([, y0, , y1]) => Math.min(b.y1, y1) - Math.max(b.y0, y0) > 0.4 * Math.min(b.y1 - b.y0, y1 - y0)), inside = near.some(([x0, y0, x1, y1]) => b.x0 > x0 - 0.25 * H && b.x1 < x1 + 0.25 * H && b.y0 > y0 - 0.35 * H && b.y1 < y1 + 0.35 * H);
      own = !inside && near.some(([x0, , x1]) => b.x0 < x1 + 4 * H && b.x1 > x0 - 4 * H) && b.y1 - b.y0 < 3 * H;
    } else if (!own) own = !b.print && !(beside(b, -1) && beside(b, 1));
    else if (lines && b.y1 - b.y0 > 4 * H) own = false; // a drawing
    if (!own) continue; const edge = Math.max(2, Math.round(H / 14));
    for (const k of b.at) { const x = k % w, y = (k / w) | 0; for (let j = Math.max(0, y - edge); j <= Math.min(h - 1, y + edge); j++) for (let i = Math.max(0, x - edge), n = j * w + i; i <= Math.min(w - 1, x + edge); i++, n++) if (ink[n] < BLACK) { ink[n] = 3; pen.push(n); } }
  }
  return pen.length ? pen : null;
}

/** The usual colour of the paper, from the brighter half of the picture. */
export function paperOf(data, step = 4) {
  const tones = new Uint32Array(256), sums = [0, 0, 0]; let all = 0, n = 0;
  for (let i = 0; i < data.length; i += 4 * step) { tones[(data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8]++; all++; }
  let least = 255; for (let sum = 0; least > 0 && (sum += tones[least]) < 0.45 * all; ) least--;
  for (let i = 0; i < data.length; i += 4 * step) if ((data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8 >= least) { for (let c = 0; c < 3; c++) sums[c] += data[i + c]; n++; }
  return sums.map((v) => Math.max(40, v / Math.max(1, n)));
}

/**
 * Highlighter over printed words becomes a dark patch in a grey picture, and the words under it are lost: just
 * the right answer of a solved exam. Wide patches of colour with dark writing on them are wiped; coloured letters stay.
 * @returns {{T:number, tx:number, full:Uint8Array, wipe:Uint8Array}|null} the patches, as tiles of T pixels, and the same with a tile around them
 */
function wipeMarker(data, plain, w, h) {
  const T = Math.max(6, Math.round(Math.max(w, h) / 280)), tx = Math.floor(w / T), ty = Math.floor(h / T), full = new Uint8Array(tx * ty);
  const paper = paperOf(data), top = Math.max(...paper), [kr, kg, kb] = paper.map((v) => top / v); let any = 0;
  const most = (at) => { const r = data[at] * kr, g = data[at + 1] * kg, b = data[at + 2] * kb; return r > g ? (r > b ? r : b) : g > b ? g : b; };
  // How bright the paper is here: one end of a photo is often much darker than the other.
  const B = 8 * T, bx = Math.ceil(w / B), light = new Float32Array(bx * Math.ceil(h / B)), tones = new Uint16Array(256);
  for (let k = 0; k < light.length; k++) {
    let n = 0; tones.fill(0);
    for (let y = ((k / bx) | 0) * B; y < Math.min(h, (((k / bx) | 0) + 1) * B); y += 4) for (let x = (k % bx) * B; x < Math.min(w, ((k % bx) + 1) * B); x += 4) { tones[Math.min(255, most(4 * (y * w + x)) | 0)]++; n++; }
    let v = 255; for (let sum = 0; v > 0 && (sum += tones[v]) < 0.15 * n; ) v--; light[k] = v;
  }
  for (let y = 0; y < ty; y++) for (let x = 0; x < tx; x++) {
    let colour = 0, dark = 0; const least = 0.5 * light[((y / 8) | 0) * bx + ((x / 8) | 0)];
    for (let j = 0; j < T; j += 2) for (let i = 0, at = 4 * ((y * T + j) * w + x * T); i < T; i++, at += 4) {
      const v = most(at); if (v < least || v < 40) dark++; else if (v - Math.min(data[at] * kr, data[at + 1] * kg, data[at + 2] * kb) > 0.2 * v) colour++;
    }
    const n = T * Math.ceil(T / 2); if (colour > 0.55 * (n - dark) && colour > 0.3 * n) { full[y * tx + x] = 1; any++; }
  }
  if (!any) return null;
  const seen = new Uint8Array(full.length), kept = new Uint8Array(full.length), wipe = new Uint8Array(full.length), corner = (t) => ((t / tx) | 0) * T * w + (t % tx) * T;
  for (let start = 0; start < full.length; start++) {
    if (!full[start] || seen[start]) continue;
    const todo = [start], part = []; seen[start] = 1; let x0 = tx, x1 = 0;
    while (todo.length) {
      const t = todo.pop(), x = t % tx, y = (t / tx) | 0; part.push(t); x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const nx = x + i, ny = y + j, k = ny * tx + nx; if (nx >= 0 && ny >= 0 && nx < tx && ny < ty && full[k] && !seen[k]) { seen[k] = 1; todo.push(k); } }
    }
    if (part.length < 8 || x1 - x0 < 3 || part.length > 0.2 * full.length) continue;
    if (part.filter((t) => full[t - 1] && full[t + 1] && full[t - tx] && full[t + tx]).length < 0.08 * part.length) continue; // (a ring or a line of a pen has nothing inside)
    // Writing: pixels well under the brightness of the patch itself, for a dim photo has no black.
    let sum = 0, n = 0, dark = 0; const each = (visit) => { for (const t of part) for (let j = 0, k = corner(t); j < T; j += 2, k += 2 * w) for (let i = 0; i < T; i++) visit(most(4 * (k + i))); };
    each((v) => { sum += v; n++; }); each((v) => { if (v < 0.8 * (sum / n)) dark++; });
    if (dark < 0.006 * n || dark > 0.6 * n) continue;
    for (const t of part) { kept[t] = 1; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const nx = (t % tx) + i, ny = ((t / tx) | 0) + j; if (nx >= 0 && ny >= 0 && nx < tx && ny < ty) wipe[ny * tx + nx] = 1; } }
  }
  // The patch becomes as bright as the paper beside it, or its edges would be read as strokes.
  for (let t = 0; t < wipe.length; t++) {
    if (!wipe[t]) continue;
    const x = t % tx, y = (t / tx) | 0; let n = 0; tones.fill(0);
    for (const own of [true, false]) if (n < T) for (let b = Math.max(0, y - 1); b <= Math.min(ty - 1, y + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(tx - 1, x + 1); a++) {
      if (own && !full[b * tx + a]) continue;
      for (let j = 0, k = corner(b * tx + a); j < T; j += 2, k += 2 * w) for (let i = 0; i < T; i += 2) { tones[Math.min(255, most(4 * (k + i)) | 0)]++; n++; }
    }
    let ground = 255; for (let sum = 0; ground > 1 && (sum += tones[ground]) < 0.3 * n; ) ground--;
    const paperHere = Math.max(ground, light[((y / 8) | 0) * bx + ((x / 8) | 0)]);
    for (let j = 0, k = corner(t); j < T; j++, k += w) for (let i = 0; i < T; i++) { const v = most(4 * (k + i)); plain[k + i] = Math.min(255, v > 0.88 * ground ? Math.max(v, paperHere) : (v * paperHere) / ground); }
  }
  return kept.some(Boolean) ? { T, tx, full: kept, wipe } : null;
}

const COLUMNS = 7, BANDS = 5;
/**
 * How the lines of a photographed page lean, in every part of it: a sheet that is folded, curled or taken at an
 * angle leans differently from place to place. Null when the page is level.
 * @returns {number[]|null} slopes, band by band from the top, each from left to right
 */
function slopes(grey, w, h) {
  const F = Math.max(1, Math.round(Math.max(w, h) / 550)), sw = Math.floor(w / F), sh = Math.floor(h / F), xs = [], ys = [];
  // Strokes of letters tell the slope; the table that a sheet lies on, its edges and its shadows do not.
  const ink = new Uint8Array(sw * sh), longest = Math.max(8, 0.03 * sw), D = 12, dw = Math.ceil(sw / D), dense = new Uint16Array(dw * Math.ceil(sh / D));
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) if (grey[y * F * w + x * F] < 178) { ink[y * sw + x] = 1; dense[((y / D) | 0) * dw + ((x / D) | 0)]++; }
  const drop = (count, along, step, next, most) => { for (let a = 0; a < count; a++) for (let k = 0, run = 0; k <= along; k++) { if (k < along && ink[a * next + k * step]) { run++; continue; } if (run > most) for (let j = k - run; j < k; j++) ink[a * next + j * step] = 0; run = 0; } };
  drop(sh, sw, 1, sw, longest); drop(sw, sh, sw, 1, 14);
  const solid = (x, y) => { const tx = (x / D) | 0, ty = (y / D) | 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (tx + i >= 0 && tx + i < dw && (dense[(ty + j) * dw + tx + i] || 0) > 0.55 * D * D) return true; return false; };
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) if (ink[y * sw + x] && !solid(x, y)) { xs.push(x - sw / 2); ys.push(y + ((xs.length * 0.618034) % 1)); } // (a little off their rows, or a level slope would always look the sharpest)
  if (xs.length < 400 || xs.length > 0.4 * sw * sh) return null;
  const sums = new Float64Array(sh * 2);
  /** How sharply rows of ink and rows of paper alternate when these points are read along a slope. */
  const sharp = (list, slope, around = 0) => {
    sums.fill(0);
    for (const i of list) { const y = ys[i] - slope * (xs[i] - around) + (sh >> 1), k = Math.floor(y); if (k < 0 || k + 1 >= sums.length) continue; sums[k] += 1 - y + k; sums[k + 1] += y - k; }
    let total = 0;
    for (let k = 3, last = 0; k < sums.length; k++) { const v = sums[k - 2] + 2 * sums[k - 1] + sums[k]; total += (v - last) ** 2; last = v; }
    return total;
  };
  const find = (list, middle, reach, step, around) => {
    let best = middle, top = -1;
    for (let s = middle - reach; s <= middle + reach + 1e-9; s += step) { const v = sharp(list, s, around); if (v > top) { top = v; best = s; } }
    return step < 0.002 ? { best, top } : find(list, best, step, step / 4, around);
  };
  const every = xs.map((_, i) => i), whole = find(every, 0, 0.075, 0.005), all = sharp(every, whole.best) > 1.06 * sharp(every, 0) ? whole.best : 0;
  const wide = sw / COLUMNS, high = sh / BANDS, local = [], weight = [];
  for (let b = 0; b < BANDS; b++) for (let c = 0; c < COLUMNS; c++) {
    const cx = (c + 0.5) * wide - sw / 2, cy = (b + 0.5) * high, list = every.filter((i) => Math.abs(xs[i] - cx) < 0.95 * wide && Math.abs(ys[i] - cy) < 0.8 * high);
    if (list.length < 90) { local.push(all); weight.push(0); continue; }
    const { best, top } = find(list, all, 0.15, 0.01, cx), clear = top / Math.max(1, sharp(list, all, cx));
    local.push(best); weight.push(Math.abs(best - all) > 0.145 ? 0 : Math.min(1, list.length / 400) * Math.min(1, clear)); // (at the end of the reach it is no slope but chance)
  }
  // Paper bends smoothly: each part is taken together with the parts around it.
  const even = local.map((_, k) => {
    const b = (k / COLUMNS) | 0, c = k % COLUMNS, near = [];
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const y = b + j, x = c + i, q = y * COLUMNS + x; if (y >= 0 && x >= 0 && y < BANDS && x < COLUMNS && weight[q] > 0.15) near.push(local[q]); }
    if (near.length < 3) return all;
    near.sort((p, q) => p - q); const mid = near[near.length >> 1], own = weight[k] > 0.15 && Math.abs(local[k] - mid) < 0.03 ? local[k] : mid;
    return (own + mid) / 2;
  });
  if (even.every((s) => Math.abs(s) < 0.0035)) return null;
  const shift = shiftOf(even, sw, sh), moved = ys.slice(), before = sharp(every, 0); every.forEach((i) => { ys[i] = Math.max(0, Math.min(sh - 1, ys[i] - shift(xs[i] + sw / 2, ys[i]))); });
  const after = sharp(every, 0); if (after > 1.05 * before) return even;
  every.forEach((i) => { ys[i] = moved[i]; }); return all && sharp(every, all) > 1.06 * before ? even.map(() => all) : null;
}

/** For a place on the level page, how far down the same place stands on the crooked one: (x, y) => pixels. */
export function shiftOf(slopes, w, h) {
  const sums = slopes.map(() => 0), wide = w / COLUMNS, at = (b, x) => { const f = Math.max(0, Math.min(COLUMNS - 1, (x / wide) | 0)), k = b * COLUMNS + f; return sums[k] + slopes[k] * (x - f * wide); };
  for (let b = 0; b < BANDS; b++) { for (let c = 1; c < COLUMNS; c++) sums[b * COLUMNS + c] = sums[b * COLUMNS + c - 1] + slopes[b * COLUMNS + c - 1] * wide; const middle = at(b, w / 2); for (let c = 0; c < COLUMNS; c++) sums[b * COLUMNS + c] -= middle; } // (the middle of the page stays where it is)
  return (x, y) => { const f = Math.max(0, Math.min(BANDS - 1, (y / h) * BANDS - 0.5)), b = Math.min(BANDS - 2, f | 0); return at(b, x) * (1 - f + b) + at(b + 1, x) * (f - b); };
}

/** Brings crooked lines level by sliding the columns of the picture up or down. */
export function straighten(pixels, w, h, slopes, size = 1) {
  const out = new pixels.constructor(pixels.length).fill(255), shift = shiftOf(slopes, w, h), step = 8;
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x++) {
    const a = shift(x, y), z = shift(x, y + step);
    for (let j = 0; j < step && y + j < h; j++) {
      const from = y + j + Math.round(a + ((z - a) * j) / step); if (from < 0 || from >= h) continue;
      const p = ((y + j) * w + x) * size, q = (from * w + x) * size; for (let k = 0; k < size; k++) out[p + k] = pixels[q + k];
    }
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

/** Finds drawn lines: runs of dark pixels, each linked with the runs that touch it on the row before. */
function strokes(grey, w, h) {
  const dark = (i) => grey[i] < 150;
  return (across, along, step, next, least, share = 0.03) => {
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
          line.a0 = Math.min(line.a0, other.a0); for (const cell of other.cells) line.cells.push(cell); other.gone = true;
        }
        line.from = Math.min(line.from, f); line.to = Math.max(line.to, t); line.a1 = a;
        line.lastFrom = f; line.lastTo = t;
        line.cells.push([a, f, t]);
        if (!still.includes(line)) still.push(line);
      }
      open = still;
    }
    return lines.filter((l) => !l.gone && l.a1 - l.a0 <= Math.max(9, share * (l.to - l.from)));
  };
}

/** Wipes the frame drawn around a page. In a photo it leans, and would be read as a "1" beside every line. */
function takeFrame(grey, w, h, long = 0.25) {
  const find = strokes(grey, w, h), unit = Math.max(w, h) / 2200, least = Math.round(16 * unit);
  const across = find(h, w, 1, w, least, 0.08).filter((l) => l.to - l.from > Math.max(560 * unit, 1.6 * long * w)), down = find(w, h, w, 1, least, 0.22).filter((l) => l.to - l.from > long * h);
  for (const [list, flat] of [[across, true], [down, false]]) for (const l of list) for (const [a, f, t] of l.cells) for (let d = -1; d <= 1; d++) {
    const line = a + d; if (line < 0 || line >= (flat ? h : w)) continue;
    for (let b = Math.max(0, f - 1); b < Math.min(flat ? w : h, t + 1); b++) grey[flat ? line * w + b : b * w + line] = 255;
  }
}

/**
 * Finds drawn table lines and wipes them, because they hide the text in the cells.
 * Long strokes inside letters stay: a line must be long or meet a line that crosses it.
 */
function takeLines(grey, w, h) {
  const find = strokes(grey, w, h), unit = Math.max(w, h) / 2200; // sizes below are for a page at 200 dpi
  const H = find(h, w, 1, w, Math.round(38 * unit)).filter((l) => l.to - l.from >= 90 * unit);
  const V = find(w, h, w, 1, Math.round(30 * unit)).filter((l) => l.to - l.from >= 34 * unit);
  const near = 7 * unit;
  const meets = (x, y) => y.a1 >= x.from - near && y.a0 <= x.to + near && x.a1 >= y.from - near && x.a0 <= y.to + near;
  let hs = H, vs = V;
  for (let k = 0; k < 3; k++) {
    hs = hs.filter((l) => l.to - l.from > 260 * unit || vs.filter((v) => meets(l, v)).length >= 2);
    vs = vs.filter((l) => l.to - l.from > 420 * unit || hs.filter((x) => meets(l, x)).length >= 2);
  }
  takeFrame(grey, w, h);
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
