// The wobble pen: every stroke in a drawing goes through here, so all output shares one
// hand-drawn look. Short strokes and arbitrary SVG paths use rough.js (tuned to a single,
// clean stroke); long straight lines also get a low-frequency bend so they never look
// ruler-straight. Every shape gets its own seed derived from the scene seed, so the same
// scene always renders to the same SVG.
import rough from 'roughjs';

// preserveVertices keeps end points exact, so limbs meet at their joints and box corners close.
const ROUGH = { roughness: 0.6, bowing: 1.5, disableMultiStroke: true, disableMultiStrokeFill: true, preserveVertices: true };
const LONG_LINE = 60; // px; lines longer than this get the extra bend

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic 31-bit hash of a seed and a counter; never 0 (rough.js treats 0 as "random"). */
function mix(seed, n) {
  let h = (Math.imul(seed >>> 0, 2654435761) ^ Math.imul(n + 1, 2246822519)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0;
  return (h % 2147483646) + 1;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export class Pen {
  constructor(seed = 1, { width = 2, color = '#000' } = {}) {
    this.seed = seed >>> 0;
    this.n = 0;
    this.gen = rough.generator();
    this.width = width;
    this.color = color;
    this.out = [];
  }

  nextSeed() { return mix(this.seed, this.n++); }

  /** A child pen with an independent seed stream, so adding a shape in one panel doesn't reshuffle another. */
  fork(key) {
    const p = new Pen(mix(this.seed, 100000 + hashString(String(key))), { width: this.width, color: this.color });
    p.out = this.out;
    return p;
  }

  opts(style = {}, extra = {}) {
    const o = { ...ROUGH, seed: this.nextSeed(), strokeWidth: style.width ?? this.width, stroke: style.color ?? this.color, ...extra };
    if (style.fill && style.fill !== 'none') {
      o.fill = style.fill;
      o.fillStyle = style.fillStyle ?? 'solid';
      if (o.fillStyle !== 'solid') { o.hachureGap = style.hachureGap ?? 5; o.fillWeight = style.fillWeight ?? 1; }
    }
    if (style.stroke === false) o.stroke = 'none';
    return o;
  }

  emit(drawable, style = {}) {
    const o = drawable.options;
    for (const set of drawable.sets) {
      const d = this.gen.opsToPath(set, 1);
      const attrs = [`d="${d}"`];
      if (set.type === 'path') {
        if (!o.stroke || o.stroke === 'none') continue;
        attrs.push('fill="none"', `stroke="${esc(o.stroke)}"`, `stroke-width="${o.strokeWidth}"`);
        if (style.dashed) attrs.push('stroke-dasharray="7 6"');
      } else if (set.type === 'fillPath') {
        attrs.push(`fill="${esc(o.fill)}"`);
      } else if (set.type === 'fillSketch') {
        attrs.push('fill="none"', `stroke="${esc(o.fill)}"`, `stroke-width="${o.fillWeight > 0 ? o.fillWeight : o.strokeWidth / 2}"`);
      } else continue;
      if (style.opacity != null) attrs.push(`opacity="${style.opacity}"`);
      this.out.push(`<path ${attrs.join(' ')}/>`);
    }
  }

  raw(svg) { this.out.push(svg); }

  /** A plain stroked path, for geometry that is already hand-wobbled. */
  stroke(d, style = {}) {
    const attrs = [`d="${d}"`, 'fill="none"', `stroke="${esc(style.color ?? this.color)}"`, `stroke-width="${style.width ?? this.width}"`];
    if (style.dashed) attrs.push('stroke-dasharray="7 6"');
    if (style.opacity != null) attrs.push(`opacity="${style.opacity}"`);
    this.out.push(`<path ${attrs.join(' ')}/>`);
  }

  line(x0, y0, x1, y1, style = {}) {
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 0.5) return;
    if (len <= LONG_LINE) { this.emit(this.gen.line(x0, y0, x1, y1, this.opts(style)), style); return; }
    // Long line: sample points along it with a smooth low-frequency offset and draw a smooth
    // curve through them (end points exact).
    const rnd = mulberry32(this.nextSeed());
    const nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
    const amp = Math.min(1.8, 0.4 + len / 220) * (style.wobble ?? 1);
    const ph1 = rnd() * 6.28, ph2 = rnd() * 6.28, f1 = 0.8 + rnd() * 0.7, f2 = 2.2 + rnd() * 1.4;
    const n = Math.max(4, Math.round(len / 25));
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      // The envelope pins both ends, so lines still meet at corners and joints.
      const env = Math.sqrt(Math.sin(Math.PI * t));
      const off = env * amp * (0.7 * Math.sin(Math.PI * f1 * t + ph1) + 0.3 * Math.sin(Math.PI * f2 * t + ph2));
      pts.push([x0 + (x1 - x0) * t + nx * off, y0 + (y1 - y0) * t + ny * off]);
    }
    this.stroke(catmullRom(pts), style);
  }

  /** Straight segments through the points (corners kept). */
  polyline(points, style = {}) {
    for (let i = 0; i < points.length - 1; i++) this.line(...points[i], ...points[i + 1], style);
  }

  /** A smooth curve through the points. */
  curve(points, style = {}) {
    if (points.length < 2) return;
    this.emit(this.gen.curve(points, this.opts(style, { roughness: 0.35 })), style);
  }

  polygon(points, style = {}) {
    if (style.fill && style.fill !== 'none') this.emit(this.gen.polygon(points, this.opts({ ...style, stroke: false })), style);
    if (style.stroke !== false) this.polyline([...points, points[0]], style);
  }

  rect(x, y, w, h, style = {}) {
    this.polygon([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], style);
  }

  circle(cx, cy, r, style = {}) {
    // Small circles get less roughness so a 3px lens or hand stays round.
    const roughness = r < 6 ? 0.25 : r < 15 ? 0.45 : 0.6;
    this.emit(this.gen.circle(cx, cy, r * 2, this.opts(style, { roughness })), style);
  }

  ellipse(cx, cy, rx, ry, style = {}) {
    const roughness = Math.min(rx, ry) < 6 ? 0.25 : 0.55;
    this.emit(this.gen.ellipse(cx, cy, rx * 2, ry * 2, this.opts(style, { roughness })), style);
  }

  /** Any SVG path data (absolute or relative commands, curves, arcs). */
  path(d, style = {}) {
    this.emit(this.gen.path(d, this.opts(style)), style);
  }

  /** Two short strokes forming an open arrowhead at (x, y), pointing along angle `a` (radians). */
  arrowhead(x, y, a, style = {}, size = 10) {
    for (const da of [Math.PI * 0.84, -Math.PI * 0.84]) {
      this.line(x, y, x + size * Math.cos(a + da), y + size * Math.sin(a + da), style);
    }
  }

  svg() { return this.out.join('\n'); }
}

const f1 = (n) => Math.round(n * 10) / 10;

/** Smooth cubic path through the points (Catmull-Rom), passing exactly through each one. */
export function catmullRom(pts) {
  let d = `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(i - 1, 0)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(i + 2, pts.length - 1)];
    d += ` C${f1(p1[0] + (p2[0] - p0[0]) / 6)} ${f1(p1[1] + (p2[1] - p0[1]) / 6)}, ${f1(p2[0] - (p3[0] - p1[0]) / 6)} ${f1(p2[1] - (p3[1] - p1[1]) / 6)}, ${f1(p2[0])} ${f1(p2[1])}`;
  }
  return d;
}

export function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
