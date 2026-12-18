// Objects the line can turn into or that can be drawn into the scene. Coordinates are local:
// x = 0 is the object's centre, y = 0 the ground, negative y is up. "Ground" objects start
// at the left end of the ground (-w/2, 0) and end at the right (w/2, 0), so the ground line
// can bend into them. `surface(x)` gives the walking height (px above ground) or null.
import { ellipse } from './geom.mjs';

const arc = (cx, cy, rx, ry, a0, a1, n = 16) => ellipse(cx, cy, rx, ry, a0, a1, n);

export const SHAPES = {
  hill: {
    ground: true, w: 160, h: 50,
    pts: (w, h) => Array.from({ length: 25 }, (_, i) => { const t = i / 24; return [-w / 2 + w * t, -h * Math.sin(Math.PI * t) ** 2]; }),
    surface: (x, w, h) => (Math.abs(x) <= w / 2 ? h * Math.cos((Math.PI * x) / w) ** 2 : null),
  },
  stairs: {
    ground: true, w: 120, h: 60, steps: 4,
    pts: (w, h) => {
      const n = 4, sw = w / (n + 1), sh = h / n, out = [[-w / 2, 0]];
      for (let i = 0; i < n; i++) out.push([-w / 2 + sw * i, -sh * (i + 1)], [-w / 2 + sw * (i + 1), -sh * (i + 1)]);
      out.push([w / 2, -h], [w / 2, 0]);
      return out;
    },
    surface: (x, w, h) => {
      if (Math.abs(x) > w / 2) return null;
      const n = 4, sw = w / (n + 1), i = Math.floor((x + w / 2) / sw);
      return Math.min(h, (h / n) * (i + 1));
    },
  },
  steps: {
    // Up one flight, across a landing, down the other side: walkable all the way over.
    ground: true, w: 200, h: 60,
    pts: (w, h) => {
      const n = 3, sw = w / (2 * n + 2), sh = h / n, out = [[-w / 2, 0]];
      for (let i = 0; i < n; i++) out.push([-w / 2 + sw * i, -sh * (i + 1)], [-w / 2 + sw * (i + 1), -sh * (i + 1)]);
      // The way down mirrors the way up.
      for (let i = n - 1; i >= 0; i--) out.push([w / 2 - sw * (i + 1), -sh * (i + 1)], [w / 2 - sw * i, -sh * (i + 1)]);
      out.push([w / 2, 0]);
      return out;
    },
    surface: (x, w, h) => {
      if (Math.abs(x) > w / 2) return null;
      const n = 3, sw = w / (2 * n + 2), d = w / 2 - Math.abs(x);
      return Math.min(h, (h / n) * Math.min(n, Math.floor(d / sw) + 1));
    },
  },
  ramp: {
    ground: true, w: 140, h: 50,
    pts: (w, h) => [[-w / 2, 0], [w / 2, -h], [w / 2, 0]],
    surface: (x, w, h) => (Math.abs(x) <= w / 2 ? (h * (x + w / 2)) / w : null),
  },
  wall: {
    ground: true, w: 24, h: 90,
    pts: (w, h) => [[-w / 2, 0], [-w / 2, -h], [w / 2, -h], [w / 2, 0]],
  },
  pit: {
    ground: true, w: 90, h: 40,
    pts: (w, h) => [[-w / 2, 0], [-w / 2 + 8, h], [w / 2 - 8, h], [w / 2, 0]],
    surface: (x, w, h) => (Math.abs(x) <= w / 2 - 8 ? -h : null),
  },
  bridge: {
    ground: true, w: 140, h: 24,
    pts: (w, h) => arc(0, 0, w / 2, h, Math.PI, Math.PI * 2, 20),
    surface: (x, w, h) => (Math.abs(x) <= w / 2 ? h * Math.sqrt(Math.max(0, 1 - (2 * x / w) ** 2)) : null),
  },
  door: {
    ground: true, w: 50, h: 100,
    pts: (w, h) => [[-w / 2, 0], [-w / 2, -h], [w / 2, -h], [w / 2, -h * 0.48], ...arc(w / 2 - 9, -h * 0.45, 3.5, 3.5, -Math.PI / 2, Math.PI * 1.5, 10), [w / 2, -h * 0.42], [w / 2, 0]],
  },
  ladder: {
    ground: true, w: 36, h: 140,
    pts: (w, h) => {
      // Up the left rail, across the top, then down the right rail drawing each rung as an
      // out-and-back stroke, so the whole ladder stays one line.
      const out = [[-w / 2, 0], [-w / 2, -h], [w / 2, -h]];
      const rungs = Math.max(3, Math.round(h / 24));
      for (let i = rungs; i >= 1; i--) {
        const y = (-h * i) / (rungs + 1);
        out.push([w / 2, y], [-w / 2, y], [w / 2, y]);
      }
      out.push([w / 2, 0]);
      return out;
    },
  },
  tree: {
    ground: true, w: 70, h: 130,
    pts: (w, h) => [[-6, 0], [-5, -h * 0.45], ...arc(0, -h * 0.68, w / 2, h * 0.3, Math.PI * 0.62, Math.PI * 2.38, 24), [5, -h * 0.45], [6, 0]],
  },
  house: {
    ground: true, w: 120, h: 110,
    pts: (w, h) => [[-w / 2, 0], [-w / 2, -h * 0.6], [-w / 2 - 8, -h * 0.6], [0, -h], [w / 2 + 8, -h * 0.6], [w / 2, -h * 0.6], [w / 2, 0], [w / 2 - 20, 0], [w / 2 - 20, -h * 0.35], [w / 2 - 44, -h * 0.35], [w / 2 - 44, 0]],
  },
  flower: {
    ground: true, w: 30, h: 70,
    pts: (w, h) => {
      const c = [0, -h + 10], petals = [];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
        petals.push(...arc(c[0] + Math.cos(a) * 9, c[1] + Math.sin(a) * 9, 6, 6, a + Math.PI, a + Math.PI * 3, 8));
      }
      return [[-1, 0], [-1, c[1] + 10], ...petals, [1, c[1] + 10], [1, 0]];
    },
  },
  // Free shapes: drawn in the air or on the ground, never part of the ground line.
  cloud: { w: 120, h: 50, pts: (w, h) => [...arc(-w * 0.25, -h * 0.4, w * 0.25, h * 0.4, Math.PI * 0.5, Math.PI * 1.5, 10), ...arc(0, -h * 0.6, w * 0.3, h * 0.45, Math.PI, Math.PI * 2, 12), ...arc(w * 0.25, -h * 0.4, w * 0.25, h * 0.4, Math.PI * 1.5, Math.PI * 2.5, 10), [-w * 0.25, -h * 0.4 + h * 0.4]] },
  sun: { w: 70, h: 70, pts: (w) => { const r = w * 0.28, out = []; for (let i = 0; i <= 16; i++) { const a = (i / 16) * Math.PI * 2; const rr = i % 2 ? r * 1.6 : r; out.push([Math.cos(a) * rr, -w / 2 + Math.sin(a) * rr]); } return out; } },
  heart: { w: 50, h: 46, pts: (w, h) => [[0, 0], [-w / 2, -h * 0.6], ...arc(-w / 4, -h * 0.72, w / 4, h * 0.26, Math.PI, Math.PI * 2, 10), ...arc(w / 4, -h * 0.72, w / 4, h * 0.26, Math.PI, Math.PI * 2, 10), [w / 2, -h * 0.6], [0, 0]] },
  balloon: { w: 40, h: 110, pts: (w, h) => [[0, 0], [3, -h * 0.25], [-2, -h * 0.5], [0, -h * 0.58], ...arc(0, -h * 0.8, w / 2, h * 0.22, Math.PI / 2, Math.PI * 2.5, 20)] },
  star: { w: 50, h: 50, pts: (w) => Array.from({ length: 11 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5; const r = i % 2 ? w * 0.2 : w / 2; return [Math.cos(a) * r, -w / 2 + Math.sin(a) * r]; }) },
  umbrella: { w: 80, h: 90, pts: (w, h) => [[8, 0], ...arc(4, 0, 4, 4, 0, Math.PI, 6), [0, -h * 0.7], ...arc(0, -h * 0.7, w / 2, h * 0.3, Math.PI, Math.PI * 2, 14), [0, -h * 0.7]] },
  line: { w: 100, h: 0, pts: (w) => [[-w / 2, 0], [w / 2, 0]], surface: (x, w) => (Math.abs(x) <= w / 2 ? 0 : null) },
};

export const SHAPE_NAMES = Object.keys(SHAPES);
export const GROUND_SHAPES = SHAPE_NAMES.filter((k) => SHAPES[k].ground);

/** Shape polyline in frame coordinates: centred at x, standing on baseY. */
export function shapePolyline(name, { x, y, w, h, flip }) {
  const S = SHAPES[name];
  if (!S) throw new Error(`unknown object "${name}" (known: ${SHAPE_NAMES.join(', ')})`);
  const W = w ?? S.w, H = h ?? S.h;
  let pts = S.pts(W, H);
  if (flip) pts = pts.map(([px, py]) => [-px, py]).reverse();
  return { pts: pts.map(([px, py]) => [x + px, y + py]), w: W, h: H };
}

/** Walking height above the ground line for a shape at local x, or null when x is off it. */
export function shapeSurface(name, localX, w, h) {
  const S = SHAPES[name];
  return S.surface ? S.surface(localX, w ?? S.w, h ?? S.h) : null;
}
