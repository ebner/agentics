// Scenery and objects. Every prop stands on (x, y): x is its horizontal centre, y the floor
// (or the surface it rests on). Each returns { bbox, surface?, textBox? }: `surface` is the y
// of a top a laptop or mug can stand on, `textBox` is where the prop's `text` goes.

const PROPS = {
  desk(p, x, y, s, f, st) {
    const w = 90 * s, h = 38 * s;
    p.line(x - w / 2, y - h, x + w / 2, y - h, { ...st, width: (st.width ?? 2) * 1.2 });
    p.line(x - w / 2 + 5 * s, y - h, x - w / 2 + 5 * s, y, st);
    p.line(x + w / 2 - 5 * s, y - h, x + w / 2 - 5 * s, y, st);
    return { bbox: [x - w / 2, y - h, x + w / 2, y], surface: y - h };
  },
  table(p, x, y, s, f, st) { return PROPS.desk(p, x, y, s, f, st); },
  chair(p, x, y, s, f, st) {
    const seat = y - 19 * s, back = x - f * 9 * s;
    p.line(x - 10 * s, seat, x + 10 * s, seat, st);
    p.line(back, seat, back - f * 2 * s, seat - 30 * s, st);
    p.line(x - 8 * s, seat, x - 9 * s, y, st);
    p.line(x + 8 * s, seat, x + 9 * s, y, st);
    return { bbox: [x - 12 * s, seat - 30 * s, x + 12 * s, y], surface: seat };
  },
  laptop(p, x, y, s, f, st) {
    p.line(x - 13 * s, y, x + 13 * s, y, st);
    p.line(x - f * 13 * s, y, x - f * 17 * s, y - 18 * s, st);
    return { bbox: [x - 17 * s, y - 18 * s, x + 17 * s, y] };
  },
  monitor(p, x, y, s, f, st) {
    p.rect(x - 17 * s, y - 30 * s, 34 * s, 24 * s, st);
    p.line(x, y - 6 * s, x, y, st);
    p.line(x - 8 * s, y, x + 8 * s, y, st);
    return { bbox: [x - 17 * s, y - 30 * s, x + 17 * s, y], textBox: { cx: x, cy: y - 18 * s, w: 30 * s, h: 20 * s } };
  },
  mug(p, x, y, s, f, st) {
    p.rect(x - 4 * s, y - 10 * s, 8 * s, 10 * s, st);
    p.path(`M${x + f * 4 * s},${y - 8 * s} q${f * 4 * s},0 ${f * 4 * s},${3 * s} q0,${3 * s} ${-f * 4 * s},${3 * s}`, st);
    return { bbox: [x - 8 * s, y - 10 * s, x + 8 * s, y] };
  },
  door(p, x, y, s, f, st) {
    p.rect(x - 22 * s, y - 85 * s, 44 * s, 85 * s, st);
    p.circle(x + f * 14 * s, y - 42 * s, 2 * s, { ...st, fill: st.color ?? '#000' });
    return { bbox: [x - 22 * s, y - 85 * s, x + 22 * s, y] };
  },
  window(p, x, y, s, f, st) {
    p.rect(x - 22 * s, y - 44 * s, 44 * s, 44 * s, st);
    p.line(x, y - 44 * s, x, y, st);
    p.line(x - 22 * s, y - 22 * s, x + 22 * s, y - 22 * s, st);
    return { bbox: [x - 22 * s, y - 44 * s, x + 22 * s, y] };
  },
  tree(p, x, y, s, f, st) {
    p.line(x - 3 * s, y, x - 2 * s, y - 45 * s, st);
    p.line(x + 3 * s, y, x + 2 * s, y - 45 * s, st);
    p.path(`M${x - 18 * s},${y - 45 * s} c${-14 * s},${-2 * s} ${-14 * s},${-22 * s} ${2 * s},${-24 * s} c${2 * s},${-16 * s} ${26 * s},${-16 * s} ${28 * s},${-2 * s} c${16 * s},${-2 * s} ${18 * s},${22 * s} ${2 * s},${26 * s} c${-6 * s},${6 * s} ${-26 * s},${6 * s} ${-32 * s},0 z`, { ...st, fill: st.fill });
    return { bbox: [x - 32 * s, y - 88 * s, x + 32 * s, y] };
  },
  bush(p, x, y, s, f, st) {
    p.path(`M${x - 22 * s},${y} c${-6 * s},${-14 * s} ${6 * s},${-22 * s} ${14 * s},${-16 * s} c${4 * s},${-12 * s} ${20 * s},${-10 * s} ${20 * s},${2 * s} c${10 * s},${-4 * s} ${18 * s},${8 * s} ${10 * s},${14 * s}`, { ...st, fill: st.fill });
    return { bbox: [x - 24 * s, y - 24 * s, x + 24 * s, y] };
  },
  house(p, x, y, s, f, st) {
    const w = 80 * s, h = 55 * s;
    p.rect(x - w / 2, y - h, w, h, st);
    p.polygon([[x - w / 2 - 6 * s, y - h], [x, y - h - 38 * s], [x + w / 2 + 6 * s, y - h]], st);
    p.rect(x - f * 18 * s - 8 * s, y - 30 * s, 16 * s, 30 * s, st);
    p.rect(x + f * 14 * s - 9 * s, y - 42 * s, 18 * s, 16 * s, st);
    return { bbox: [x - w / 2 - 6 * s, y - h - 38 * s, x + w / 2 + 6 * s, y] };
  },
  sign(p, x, y, s, f, st) {
    p.line(x, y, x, y - 40 * s, st);
    p.rect(x - 30 * s, y - 70 * s, 60 * s, 30 * s, { ...st, fill: st.fill ?? '#fff' });
    return { bbox: [x - 30 * s, y - 70 * s, x + 30 * s, y], textBox: { cx: x, cy: y - 55 * s, w: 54 * s, h: 26 * s } };
  },
  whiteboard(p, x, y, s, f, st) {
    const w = 120 * s, h = 70 * s, top = y - 105 * s;
    p.rect(x - w / 2, top, w, h, { ...st, fill: st.fill ?? '#fff' });
    p.line(x - w / 2 + 8 * s, top + h, x - w / 2 + 4 * s, y, st);
    p.line(x + w / 2 - 8 * s, top + h, x + w / 2 - 4 * s, y, st);
    return { bbox: [x - w / 2, top, x + w / 2, y], textBox: { cx: x, cy: top + h / 2, w: w - 12 * s, h: h - 10 * s } };
  },
  bed(p, x, y, s, f, st) {
    const w = 110 * s;
    p.rect(x - w / 2, y - 26 * s, w, 12 * s, st);
    p.line(x - w / 2, y - 14 * s, x - w / 2, y, st);
    p.line(x + w / 2, y - 14 * s, x + w / 2, y, st);
    p.line(x - f * w / 2, y - 26 * s, x - f * w / 2, y - 44 * s, st);
    p.ellipse(x - f * (w / 2 - 14 * s), y - 30 * s, 10 * s, 4 * s, st);
    return { bbox: [x - w / 2, y - 44 * s, x + w / 2, y], surface: y - 26 * s };
  },
  plant(p, x, y, s, f, st) {
    p.polygon([[x - 8 * s, y - 14 * s], [x + 8 * s, y - 14 * s], [x + 6 * s, y], [x - 6 * s, y]], st);
    p.curve([[x, y - 14 * s], [x - 4 * s, y - 26 * s], [x - 12 * s, y - 32 * s]], st);
    p.curve([[x, y - 14 * s], [x + 3 * s, y - 28 * s], [x + 10 * s, y - 36 * s]], st);
    p.curve([[x, y - 14 * s], [x, y - 30 * s], [x - 1 * s, y - 40 * s]], st);
    return { bbox: [x - 12 * s, y - 40 * s, x + 12 * s, y] };
  },
  cloud(p, x, y, s, f, st) {
    p.path(`M${x - 30 * s},${y} c${-12 * s},0 ${-12 * s},${-16 * s} ${2 * s},${-16 * s} c${2 * s},${-14 * s} ${22 * s},${-14 * s} ${24 * s},${-4 * s} c${6 * s},${-10 * s} ${26 * s},${-8 * s} ${24 * s},${6 * s} c${12 * s},0 ${12 * s},${14 * s} 0,${14 * s} z`, { ...st, fill: st.fill });
    return { bbox: [x - 42 * s, y - 22 * s, x + 32 * s, y] };
  },
  sun(p, x, y, s, f, st) {
    const cy = y - 20 * s;
    p.circle(x, cy, 12 * s, st);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      p.line(x + Math.cos(a) * 17 * s, cy + Math.sin(a) * 17 * s, x + Math.cos(a) * 25 * s, cy + Math.sin(a) * 25 * s, st);
    }
    return { bbox: [x - 25 * s, cy - 25 * s, x + 25 * s, cy + 25 * s] };
  },
  server(p, x, y, s, f, st) {
    const w = 36 * s, h = 90 * s;
    p.rect(x - w / 2, y - h, w, h, st);
    for (let i = 1; i < 6; i++) p.line(x - w / 2 + 3 * s, y - h + i * 15 * s, x + w / 2 - 3 * s, y - h + i * 15 * s, { ...st, width: 1.2 * s });
    for (let i = 0; i < 6; i++) p.circle(x + w / 2 - 7 * s, y - h + 7.5 * s + i * 15 * s, 1.3 * s, { ...st, fill: st.color ?? '#000', width: 1 });
    return { bbox: [x - w / 2, y - h, x + w / 2, y] };
  },
  car(p, x, y, s, f, st) {
    p.path(`M${x - 45 * s},${y - 8 * s} L${x - 45 * s},${y - 24 * s} L${x - f * 22 * s},${y - 26 * s} L${x - f * 12 * s},${y - 42 * s} L${x + f * 20 * s},${y - 42 * s} L${x + f * 32 * s},${y - 26 * s} L${x + 45 * s},${y - 22 * s} L${x + 45 * s},${y - 8 * s}`, st);
    p.line(x - 22 * s, y - 8 * s, x + 22 * s, y - 8 * s, st);
    p.circle(x - 30 * s, y - 8 * s, 8 * s, st);
    p.circle(x + 30 * s, y - 8 * s, 8 * s, st);
    return { bbox: [x - 45 * s, y - 42 * s, x + 45 * s, y] };
  },
  lamp(p, x, y, s, f, st) {
    p.line(x, y, x, y - 70 * s, st);
    p.line(x - 10 * s, y, x + 10 * s, y, st);
    p.polygon([[x - 8 * s, y - 70 * s], [x + 8 * s, y - 70 * s], [x + 13 * s, y - 84 * s], [x - 13 * s, y - 84 * s]].map(([a, b]) => [a, b]), st);
    return { bbox: [x - 13 * s, y - 84 * s, x + 13 * s, y] };
  },
  crate(p, x, y, s, f, st) {
    p.rect(x - 18 * s, y - 30 * s, 36 * s, 30 * s, st);
    p.line(x - 18 * s, y - 30 * s, x + 18 * s, y, { ...st, width: 1.2 * s });
    return { bbox: [x - 18 * s, y - 30 * s, x + 18 * s, y], surface: y - 30 * s };
  },
  ladder(p, x, y, s, f, st) {
    p.line(x - 10 * s, y, x - 7 * s, y - 100 * s, st);
    p.line(x + 10 * s, y, x + 7 * s, y - 100 * s, st);
    for (let i = 1; i < 7; i++) p.line(x - 10 * s + i * 0.45 * s, y - i * 14 * s, x + 10 * s - i * 0.45 * s, y - i * 14 * s, { ...st, width: 1.6 * s });
    return { bbox: [x - 10 * s, y - 100 * s, x + 10 * s, y] };
  },
  podium(p, x, y, s, f, st) {
    p.polygon([[x - 16 * s, y], [x + 16 * s, y], [x + 13 * s, y - 40 * s], [x - 13 * s, y - 40 * s]], st);
    p.line(x - 18 * s, y - 40 * s, x + 18 * s, y - 44 * s, st);
    return { bbox: [x - 18 * s, y - 44 * s, x + 18 * s, y], surface: y - 42 * s };
  },
};

export const PROP_KINDS = Object.keys(PROPS);

export function drawProp(pen, spec) {
  const fn = PROPS[spec.kind];
  if (!fn) throw new Error(`unknown prop "${spec.kind}" (known: ${PROP_KINDS.join(', ')})`);
  const f = spec.facing === 'left' ? -1 : 1;
  const st = { color: spec.color, fill: spec.fill };
  const r = fn(pen, spec.x, spec.y, spec.scale ?? 1, f, st);
  const [x1, y1, x2, y2] = r.bbox;
  return { ...r, bbox: { x1, y1, x2, y2 } };
}
