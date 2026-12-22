// Page content as positioned glyphs, ruling lines and image boxes.
//
// pdf.js gives the page as a list of drawing operations. This replays the text
// and path operations and records where each glyph lands. Coordinates are in
// points on the upright page, x to the right and y down.

const multiply = (m, n) => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const matrixOf = (a) => (a && a.length === 1 && typeof a[0] === "object" ? Array.from(a[0]) : Array.from(a));

const MAX_RULES = 20000; // maps and drawings can hold millions of strokes

/**
 * @returns {Promise<{width:number,height:number,glyphs:object[],rules:object[],boxes:object[],images:object[]}>}
 */
export async function readGlyphs(page, OPS, layers = null) {
  const view = page.getViewport({ scale: 1 });
  const list = await page.getOperatorList();
  const out = { width: view.width, height: view.height, glyphs: [], rules: [], boxes: [], images: [] };

  const fresh = () => ({
    ctm: view.transform,
    tm: null, x: 0, y: 0, lineX: 0, lineY: 0,
    charSpacing: 0, wordSpacing: 0, hScale: 1, leading: 0, rise: 0,
    font: null, size: 0, direction: 1, mode: 0, color: "#000000", alpha: 1, lineWidth: 1,
  });
  let state = fresh();
  const stack = [];
  const save = () => stack.push({ ...state });
  const restore = () => { if (stack.length) state = stack.pop(); };
  const transform = (m) => { state.ctm = multiply(state.ctm, m); };
  const marked = []; // open marked-content spans
  const painted = [], pale = (color) => /^#(?:f[a-f]){3}$/i.test(color); // what gives white letters something to stand on
  let covered = false; // painted in ways that leave no box to measure
  const isHidden = () => marked.some((m) => m.hidden);
  const fonts = new Map();

  const fontInfo = (name) => {
    if (!fonts.has(name)) {
      const f = page.commonObjs.has(name) ? page.commonObjs.get(name) : null;
      const label = f?.name || "";
      fonts.set(name, f && {
        id: name,
        name: label.replace(/^[A-Z]{6}\+/, ""),
        scale: f.fontMatrix?.[0] || 0.001,
        vertical: !!f.vertical,
        type3: !!f.isType3Font,
        composite: !!f.composite,
        symbolic: /symbol|wingding|webding|dingbat/i.test(label),
        bold: !!(f.bold || f.black) || /bold|black|heavy|semibold|demi/i.test(label),
        italic: !!f.italic || /italic|oblique/i.test(label),
      });
    }
    return fonts.get(name);
  };

  const show = (glyphs, op) => {
    const { font, size } = state;
    if (!font || !size) return;
    const step = size * font.scale;
    const h = state.hScale * state.direction;
    const m = state.tm ? multiply(state.ctm, state.tm) : state.ctm;
    let along = 0;
    for (const g of glyphs) {
      if (typeof g === "number") {
        along += ((font.vertical ? 1 : -1) * g * size) / 1000;
        continue;
      }
      const spacing = ((g.isSpace ? state.wordSpacing : 0) + state.charSpacing) * state.direction;
      let ox, oy, dx, dy;
      if (font.vertical && g.vmetric) {
        const [w, vx, vy] = g.vmetric;
        ox = state.x - vx * step; oy = state.y - along + state.rise - vy * step;
        dx = g.width * step; dy = 0;
        along += -w * step - spacing;
      } else {
        ox = state.x + along * h; oy = state.y + state.rise;
        dx = g.width * step * h; dy = 0;
        along += g.width * step + spacing;
      }
      const [x0, y0] = apply(m, ox, oy);
      const [x1, y1] = apply(m, ox + dx, oy + dy);
      const [ux, uy] = apply(m, ox, oy + size * state.direction);
      const height = Math.hypot(ux - x0, uy - y0);
      if (!height || !isFinite(height + x0 + y0)) continue;
      // The line gives the angle, for slanted letters (imitated italics) lean without turning.
      // The "up" side of the letter tells which end of the line is meant when text is mirrored.
      const up = Math.atan2(ux - x0, -(uy - y0)), [bx, by] = apply(m, ox + size, oy), line = Math.atan2(by - y0, bx - x0);
      const turned = (a) => Math.atan2(Math.sin(a), Math.cos(a)), flip = turned(line + Math.PI);
      const angle = Math.abs(turned(line - up)) <= Math.abs(turned(flip - up)) ? line : flip;
      out.glyphs.push({
        s: g.unicode, code: g.originalCharCode, x: x0, y: y0, dx: x1 - x0, dy: y1 - y0, size: height, angle,
        font, color: state.color, mode: state.mode & 3, faint: state.alpha < 0.35, op,
      });
    }
    if (font.vertical) state.y -= along;
    else state.x += along * h;
  };

  // The file states what these glyphs say: keep one glyph with that text and their full width.
  const spell = ({ actual, from }) => {
    const drawn = out.glyphs.splice(from);
    if (!drawn.length) return;
    const text = actual.replace(/\u00ad/g, "");
    if (!text) return;
    const first = drawn[0], cos = Math.cos(first.angle), sin = Math.sin(first.angle);
    let low = Infinity, high = -Infinity;
    for (const g of drawn) {
      const a = (g.x - first.x) * cos + (g.y - first.y) * sin, b = a + g.dx * cos + g.dy * sin;
      low = Math.min(low, a, b); high = Math.max(high, a, b);
    }
    out.glyphs.push({ ...first, s: text, stated: true, x: first.x + low * cos, y: first.y + low * sin, dx: (high - low) * cos, dy: (high - low) * sin });
  };

  const PAINTS = [OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke];
  const path = (kind, args) => {
    const data = args?.[1]?.[0];
    if (!data || typeof data.length !== "number") return;
    if (out.rules.length > MAX_RULES) { covered = true; return; }
    const m = state.ctm;
    if (kind !== OPS.stroke && kind !== OPS.closeStroke) {
      if (PAINTS.includes(kind)) shapes(data, m, kind); // clipping paths draw nothing
      return;
    }
    let sx = 0, sy = 0, px = 0, py = 0;
    const width = state.lineWidth * Math.hypot(m[0], m[1]);
    for (let i = 0; i < data.length; ) {
      const op = data[i++];
      if (op === 0) { [px, py] = apply(m, data[i], data[i + 1]); sx = px; sy = py; i += 2; }
      else if (op === 1) { const [x, y] = apply(m, data[i], data[i + 1]); rule(px, py, x, y, width); px = x; py = y; i += 2; }
      else if (op === 2) { [px, py] = apply(m, data[i + 4], data[i + 5]); i += 6; }
      else if (op === 3) { [px, py] = apply(m, data[i + 2], data[i + 3]); i += 4; }
      else if (op === 4) { rule(px, py, sx, sy, width); px = sx; py = sy; }
      else break;
    }
  };

  const rule = (x0, y0, x1, y1, w = 0) => {
    const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
    if (w > 4) painted.push([Math.min(x0, x1) - w / 2, Math.min(y0, y1) - w / 2, Math.max(x0, x1) + w / 2, Math.max(y0, y1) + w / 2]);
    if (dy < 0.8 && dx > 4) out.rules.push({ h: true, at: (y0 + y1) / 2, from: Math.min(x0, x1), to: Math.max(x0, x1), w, color: state.color });
    else if (dx < 0.8 && dy > 4) out.rules.push({ h: false, at: (x0 + x1) / 2, from: Math.min(y0, y1), to: Math.max(y0, y1), w, color: state.color });
  };

  // Each closed shape: a thin one is a drawn line, a larger one is a panel or a cell background.
  const shapes = (data, m, kind) => {
    let box = null, curved = false;
    const flush = () => {
      if (box) {
        const [x0, y0, x1, y1] = box, w = x1 - x0, h = y1 - y0;
        if (!pale(state.color)) painted.push(box);
        if (h < 2.6 && w > 4) out.rules.push({ h: true, at: (y0 + y1) / 2, from: x0, to: x1, w: h, color: state.color });
        else if (w < 2.6 && h > 4) out.rules.push({ h: false, at: (x0 + x1) / 2, from: y0, to: y1, w, color: state.color });
        else if (w > 8 && h > 6) out.boxes.push({ x0, y0, x1, y1, color: state.color, curved, stroked: kind !== OPS.fill && kind !== OPS.eoFill });
      }
      box = null; curved = false;
    };
    const grow = (x, y) => {
      const [a, b] = apply(m, x, y);
      box = box ? [Math.min(box[0], a), Math.min(box[1], b), Math.max(box[2], a), Math.max(box[3], b)] : [a, b, a, b];
    };
    for (let i = 0; i < data.length; ) {
      const op = data[i++];
      if (op === 0) { flush(); grow(data[i], data[i + 1]); i += 2; }
      else if (op === 1) { grow(data[i], data[i + 1]); i += 2; }
      else if (op === 2) { curved = true; grow(data[i + 4], data[i + 5]); i += 6; }
      else if (op === 3) { curved = true; grow(data[i + 2], data[i + 3]); i += 4; }
      else if (op !== 4) break;
    }
    flush();
  };

  const image = () => {
    const corners = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => apply(state.ctm, x, y));
    const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
    const box = { x0: Math.max(0, Math.min(...xs)), y0: Math.max(0, Math.min(...ys)), x1: Math.min(out.width, Math.max(...xs)), y1: Math.min(out.height, Math.max(...ys)) };
    if (box.x1 - box.x0 > 2 && box.y1 - box.y0 > 2) { out.images.push(box); painted.push([box.x0, box.y0, box.x1, box.y1]); }
  };

  const { fnArray, argsArray } = list;
  for (let i = 0; i < fnArray.length; i++) {
    const a = argsArray[i];
    switch (fnArray[i]) {
      case OPS.save: save(); break;
      case OPS.restore: restore(); break;
      case OPS.transform: transform(matrixOf(a)); break;
      case OPS.paintFormXObjectBegin: save(); if (a[0]) transform(Array.from(a[0])); break;
      case OPS.paintFormXObjectEnd: restore(); break;
      case OPS.beginGroup: save(); if (a?.[0]?.matrix) transform(Array.from(a[0].matrix)); break;
      case OPS.endGroup: restore(); break;
      case OPS.beginAnnotation:
        save(); state = fresh();
        if (a[1]) { if (a[2]) transform(Array.from(a[2])); if (a[3]) transform(Array.from(a[3])); }
        break;
      case OPS.endAnnotation: restore(); break;
      case OPS.beginText: state.tm = null; state.x = state.lineX = 0; state.y = state.lineY = 0; break;
      case OPS.setTextMatrix: state.tm = matrixOf(a); state.x = state.lineX = 0; state.y = state.lineY = 0; break;
      case OPS.setLeadingMoveText: state.leading = a[1]; // falls through
      case OPS.moveText: state.x = state.lineX += a[0]; state.y = state.lineY += a[1]; break;
      case OPS.setLeading: state.leading = -a[0]; break;
      case OPS.nextLine: state.x = state.lineX; state.y = state.lineY += state.leading; break;
      case OPS.setCharSpacing: state.charSpacing = a[0]; break;
      case OPS.setWordSpacing: state.wordSpacing = a[0]; break;
      case OPS.setHScale: state.hScale = a[0] / 100; break;
      case OPS.setTextRise: state.rise = a[0]; break;
      case OPS.setTextRenderingMode: state.mode = a[0]; break;
      case OPS.setLineWidth: state.lineWidth = a[0]; break;
      case OPS.setFont: state.font = fontInfo(a[0]); state.size = Math.abs(a[1]); state.direction = a[1] < 0 ? -1 : 1; break;
      case OPS.setGState:
        for (const [key, value] of a[0]) {
          if (key === "Font") { state.font = fontInfo(value[0]); state.size = Math.abs(value[1]); state.direction = value[1] < 0 ? -1 : 1; }
          else if (key === "ca") state.alpha = value;
          else if (key === "LW") state.lineWidth = value;
        }
        break;
      case OPS.setFillRGBColor: state.color = a[0]; break;
      case OPS.setFillColorN: state.color = "pattern"; break;
      case OPS.shadingFill: covered = true; break;
      case OPS.showText: if (!isHidden()) show(a[0], i); break;
      case OPS.constructPath: if (!isHidden()) path(a[0], a); break;
      case OPS.paintImageXObject: case OPS.paintInlineImageXObject: case OPS.paintImageMaskXObject:
      case OPS.paintImageXObjectRepeat: case OPS.paintSolidColorImageMask:
        if (!isHidden()) image(); break;
      case OPS.markPoint: if (a[0] === "picture left out" && !isHidden()) image(); break; // see tools/vendor.mjs
      case OPS.beginMarkedContentProps:
        marked.push({ hidden: a[0] === "OC" && a[1] && layers ? !layers.isVisible(a[1]) : false, actual: a[2], from: out.glyphs.length });
        break;
      case OPS.beginMarkedContent: marked.push({}); break;
      case OPS.endMarkedContent: {
        const span = marked.pop();
        if (typeof span?.actual === "string" && !marked.some((m) => typeof m.actual === "string")) spell(span);
        break;
      }
    }
  }
  // White letters on bare paper are not on the page a reader sees: leftover line numbers, hidden keywords.
  const unseen = covered ? new Set() : new Set(out.glyphs.filter((g) => {
    if (!pale(g.color) || g.mode || g.font.type3 || !g.s?.trim()) return false;
    const x = g.x + g.dx / 2 + Math.sin(g.angle) * g.size * 0.3, y = g.y + g.dy / 2 - Math.cos(g.angle) * g.size * 0.3;
    return !painted.some(([x0, y0, x1, y1]) => x > x0 - 2 && x < x1 + 2 && y > y0 - 2 && y < y1 + 2);
  }));
  if (unseen.size && unseen.size < out.glyphs.length / 2) out.glyphs = out.glyphs.filter((g) => !unseen.has(g));
  // Fonts made of drawings state their size in units of their own; the width of the letters tells the truth.
  const drawn = new Map();
  for (const g of out.glyphs) if (g.font.type3 && /[\p{L}\d]/u.test(g.s || "")) { if (!drawn.has(g.font)) drawn.set(g.font, []); drawn.get(g.font).push(Math.hypot(g.dx, g.dy) / g.size); }
  for (const [font, list] of drawn) {
    const wide = list.sort((a, b) => a - b)[list.length >> 1];
    if (list.length > 2 && wide > 0 && (wide < 0.25 || wide > 1.3)) for (const g of out.glyphs) if (g.font === font) g.size *= wide / 0.52;
  }
  return out;
}
