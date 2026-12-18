// Polyline helpers for the single-line animation renderer. Every drawable thing is a list of
// polylines ([[x, y], ...]); a frame is the set of polylines visible at that moment.

export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const ease = (t) => { const u = clamp(t); return u * u * (3 - 2 * u); };

export function length(pl) {
  let L = 0;
  for (let i = 1; i < pl.length; i++) L += Math.hypot(pl[i][0] - pl[i - 1][0], pl[i][1] - pl[i - 1][1]);
  return L;
}

/** The first `fraction` (0-1) of the polylines' total length, in drawing order. */
export function partial(polylines, fraction) {
  if (fraction >= 1) return polylines;
  if (fraction <= 0) return [];
  const total = polylines.reduce((a, p) => a + length(p), 0);
  let budget = total * fraction;
  const out = [];
  for (const pl of polylines) {
    const L = length(pl);
    if (budget >= L) { out.push(pl); budget -= L; continue; }
    const cut = [pl[0]];
    for (let i = 1; i < pl.length && budget > 0; i++) {
      const seg = Math.hypot(pl[i][0] - pl[i - 1][0], pl[i][1] - pl[i - 1][1]);
      if (seg <= budget) { cut.push(pl[i]); budget -= seg; continue; }
      const u = budget / seg;
      cut.push([lerp(pl[i - 1][0], pl[i][0], u), lerp(pl[i - 1][1], pl[i][1], u)]);
      budget = 0;
    }
    if (cut.length > 1) out.push(cut);
    break;
  }
  return out;
}

export function resample(pl, n) {
  if (pl.length < 2) return Array.from({ length: n }, () => pl[0] ?? [0, 0]);
  const d = [0];
  for (let i = 1; i < pl.length; i++) d.push(d[i - 1] + Math.hypot(pl[i][0] - pl[i - 1][0], pl[i][1] - pl[i - 1][1]));
  const total = d.at(-1);
  const out = [];
  let i = 1;
  for (let k = 0; k < n; k++) {
    const target = (total * k) / (n - 1);
    while (i < d.length - 1 && d[i] < target) i++;
    const span = d[i] - d[i - 1];
    const u = span > 0 ? clamp((target - d[i - 1]) / span) : 0;
    out.push([lerp(pl[i - 1][0], pl[i][0], u), lerp(pl[i - 1][1], pl[i][1], u)]);
  }
  return out;
}

export const translate = (pl, dx, dy) => pl.map(([x, y]) => [x + dx, y + dy]);
export const scale = (pl, s, cx = 0, cy = 0) => pl.map(([x, y]) => [cx + (x - cx) * s, cy + (y - cy) * s]);
export const mirrorX = (pl, cx = 0) => pl.map(([x, y]) => [2 * cx - x, y]);
export function rotate(pl, a, cx = 0, cy = 0) {
  const c = Math.cos(a), s = Math.sin(a);
  return pl.map(([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]);
}

export function ellipse(cx, cy, rx, ry, a0 = 0, a1 = Math.PI * 2, n = 24) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  });
}

const f1 = (v) => Math.round(v * 10) / 10;

/** Path data: smooth (Catmull-Rom through every point) or straight segments. */
export function toPathD(pl, smooth) {
  if (pl.length < 2) return '';
  let d = `M${f1(pl[0][0])} ${f1(pl[0][1])}`;
  if (!smooth || pl.length < 3) {
    for (let i = 1; i < pl.length; i++) d += `L${f1(pl[i][0])} ${f1(pl[i][1])}`;
    return d;
  }
  for (let i = 0; i < pl.length - 1; i++) {
    const a = pl[Math.max(i - 1, 0)], b = pl[i], c = pl[i + 1], e = pl[Math.min(i + 2, pl.length - 1)];
    d += `C${f1(b[0] + (c[0] - a[0]) / 6)} ${f1(b[1] + (c[1] - a[1]) / 6)} ${f1(c[0] - (e[0] - b[0]) / 6)} ${f1(c[1] - (e[1] - b[1]) / 6)} ${f1(c[0])} ${f1(c[1])}`;
  }
  return d;
}

/** Drops consecutive duplicate points (they make zero-length segments and kinks). */
export function dedupe(pl) {
  const out = [];
  for (const p of pl) {
    const q = out.at(-1);
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05) out.push(p);
  }
  return out;
}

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
