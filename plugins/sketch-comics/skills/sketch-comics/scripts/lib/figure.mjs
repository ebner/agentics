// Stick figures: geometry from named poses (or custom joint angles), plus the features that
// tell characters apart (hair, hats, glasses, beard, tie, skirt) and small held items.
//
// Angles are degrees measured from straight down; positive values swing toward the side the
// figure faces. [upper, lower] = [shoulder->elbow, elbow->hand] or [hip->knee, knee->foot].

export const SIZES = { headR: 11, body: 38, thigh: 19, shin: 19, upper: 15, fore: 15, shoulderDrop: 7 };

const STAND_LEGS = { front: [13, 13], back: [-13, -13] };
const REST_ARMS = { front: [22, 14], back: [-22, -14] };
const SIT_LEGS = { front: [88, 0], back: [84, 3] };

export const POSES = {
  stand: { arms: REST_ARMS, legs: STAND_LEGS },
  walk: { arms: { front: [-22, -12], back: [24, 34] }, legs: { front: [26, 14], back: [-24, -26] } },
  run: { lean: 14, arms: { front: [70, 145], back: [-55, -15] }, legs: { front: [70, 8], back: [-35, -95] } },
  wave: { arms: { front: [125, 165], back: [-22, -14] }, legs: STAND_LEGS },
  point: { arms: { front: [90, 90], back: [-22, -14] }, legs: STAND_LEGS },
  cheer: { arms: { front: [125, 150], back: [-125, -150] }, legs: { front: [14, 14], back: [-14, -14] } },
  shrug: { arms: { front: [40, 140], back: [-40, -140] }, legs: STAND_LEGS },
  think: { arms: { front: [45, 185], back: [-22, -14] }, legs: STAND_LEGS },
  facepalm: { lean: 6, arms: { front: [100, 200], back: [-22, -14] }, legs: STAND_LEGS },
  hold: { arms: { front: [45, 95], back: [-22, -14] }, legs: STAND_LEGS },
  present: { arms: { front: [75, 125], back: [-22, -14] }, legs: STAND_LEGS },
  sit: { arms: { front: [30, 60], back: [22, 50] }, legs: SIT_LEGS },
  type: { lean: 4, arms: { front: [62, 100], back: [52, 95] }, legs: SIT_LEGS },
  sit_think: { arms: { front: [45, 185], back: [22, 50] }, legs: SIT_LEGS },
  sit_floor: { arms: { front: [30, 30], back: [-30, -30] }, legs: { front: [85, 85], back: [80, 80] } },
  jump: { lift: 18, arms: { front: [125, 150], back: [-125, -150] }, legs: { front: [45, -15], back: [25, -40] } },
  slump: { lean: 18, arms: { front: [8, 4], back: [-4, -2] }, legs: STAND_LEGS },
};

export const HAIR = ['none', 'short', 'long', 'ponytail', 'bun', 'spiky', 'curly'];
// Deliberately no berets or black brimmed hats: those identify existing comic characters.
export const HATS = ['none', 'cap', 'beanie', 'hardhat', 'party', 'tophat', 'crown'];
export const GLASSES = ['none', 'round', 'square'];
export const HELD = ['none', 'mug', 'phone', 'laptop', 'book', 'sign', 'balloon', 'pointer', 'paper', 'sword', 'flower'];

const rad = (d) => (d * Math.PI) / 180;

/** Joint positions for a figure with feet at (x, y). Pure geometry: nothing is drawn. */
export function figureGeometry({ x, y, pose = 'stand', facing = 'right', scale = 1 }) {
  const P = typeof pose === 'string' ? POSES[pose] : pose;
  if (!P) throw new Error(`unknown pose "${pose}" (known: ${Object.keys(POSES).join(', ')})`);
  const f = facing === 'left' ? -1 : 1;
  const s = scale;
  const S = Object.fromEntries(Object.entries(SIZES).map(([k, v]) => [k, v * s]));
  const dir = (a) => [f * Math.sin(rad(a)), Math.cos(rad(a))];
  const legs = P.legs ?? STAND_LEGS;
  const arms = P.arms ?? REST_ARMS;
  const legDrop = (l) => S.thigh * Math.cos(rad(l[0])) + S.shin * Math.cos(rad(l[1]));
  const hipY = y - Math.max(legDrop(legs.front), legDrop(legs.back), 2 * s) - (P.lift ?? 0) * s;
  const hip = [x, hipY];
  const lean = P.lean ?? 0;
  const neck = [hip[0] + f * Math.sin(rad(lean)) * S.body, hip[1] - Math.cos(rad(lean)) * S.body];
  const head = [neck[0] + f * Math.sin(rad(lean)) * S.headR, neck[1] - Math.cos(rad(lean)) * S.headR];
  const t = (S.body - S.shoulderDrop) / S.body;
  const shoulder = [hip[0] + (neck[0] - hip[0]) * t, hip[1] + (neck[1] - hip[1]) * t];
  const limb = (from, [a, b], l1, l2) => {
    const [d1x, d1y] = dir(a), [d2x, d2y] = dir(b);
    const mid = [from[0] + d1x * l1, from[1] + d1y * l1];
    return [from, mid, [mid[0] + d2x * l2, mid[1] + d2y * l2]];
  };
  const g = {
    f, s, S, hip, neck, head, shoulder,
    arms: { front: limb(shoulder, arms.front, S.upper, S.fore), back: limb(shoulder, arms.back, S.upper, S.fore) },
    legs: { front: limb(hip, legs.front, S.thigh, S.shin), back: limb(hip, legs.back, S.thigh, S.shin) },
  };
  g.hand = g.arms.front[2];
  g.headTop = [head[0], head[1] - S.headR];
  const xs = [head[0] - S.headR, head[0] + S.headR], ys = [head[1] - S.headR];
  for (const limbPts of [...Object.values(g.arms), ...Object.values(g.legs)]) for (const [px, py] of limbPts) { xs.push(px); ys.push(py); }
  ys.push(y);
  g.bbox = { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
  return g;
}

/** Draws the figure; returns the geometry plus `speakAt`, the point a speech tail should aim for. */
export function drawFigure(pen, spec) {
  const g = figureGeometry(spec);
  const { f, s, S, hip, neck, head } = g;
  const color = spec.color;
  const st = { color };
  const hairColor = spec.hairColor ?? color ?? '#000';
  const hatColor = spec.hatColor;

  // Behind the body: long hair, ponytail.
  const [hx, hy] = head, r = S.headR;
  if (spec.hair === 'long') {
    const back = -f;
    pen.path(`M${hx + f * r * 0.2},${hy - r - 1.5} C${hx + back * r * 1.5},${hy - r * 1.3} ${hx + back * r * 1.5},${hy + r * 0.5} ${hx + back * r * 1.35},${hy + r * 1.9} L${hx + back * r * 0.45},${hy + r * 1.75} C${hx + back * r * 0.6},${hy + r * 0.8} ${hx + back * r * 0.3},${hy} ${hx + f * r * 0.2},${hy - r - 1.5} Z`,
      { color: hairColor, fill: hairColor, width: 1.5 * s });
  }
  if (spec.hair === 'ponytail') {
    const bx = hx - f * r * 0.95, by = hy - r * 0.55;
    pen.circle(bx, by, r * 0.3, { color: hairColor, fill: hairColor, width: 1.5 * s });
    pen.curve([[bx, by], [bx - f * r * 0.6, by + r * 0.6], [bx - f * r * 0.45, by + r * 1.4]], { color: hairColor, width: 3 * s });
  }

  // Skirt before legs so the legs start at its hem.
  if (spec.skirt) {
    const top = [hip[0] + (neck[0] - hip[0]) * 0.3, hip[1] + (neck[1] - hip[1]) * 0.3];
    pen.polygon([top, [hip[0] - 12 * s, hip[1] + 9 * s], [hip[0] + 12 * s, hip[1] + 9 * s]], { color, fill: spec.skirtColor ?? 'none' });
  }

  for (const leg of [g.legs.back, g.legs.front]) pen.polyline(leg, st);
  pen.line(...hip, ...neck, st);
  for (const arm of [g.arms.back, g.arms.front]) pen.polyline(arm, st);
  pen.circle(hx, hy, r, { color, fill: spec.headFill });

  if (spec.tie) {
    const a = [neck[0] + (hip[0] - neck[0]) * 0.08, neck[1] + (hip[1] - neck[1]) * 0.08];
    pen.polygon([a, [a[0] + f * 4 * s, a[1] + 11 * s], [a[0] + f * 1 * s, a[1] + 15 * s], [a[0] - f * 1 * s, a[1] + 11 * s]], { color, fill: spec.tieColor ?? color ?? '#000', width: 1.2 * s });
  }

  // Hair on top of the head.
  let top = hy - r;
  switch (spec.hair) {
    case 'short':
      pen.path(`M${hx - r * 1.02},${hy - 1} A${r * 1.05},${r * 1.08} 0 0,1 ${hx + r * 1.02},${hy - 1} Q${hx},${hy - r * 0.55} ${hx - r * 1.02},${hy - 1} Z`, { color: hairColor, fill: hairColor, width: 1.2 * s });
      top -= 1.5 * s;
      break;
    case 'long':
      pen.path(`M${hx - r * 1.04},${hy} A${r * 1.07},${r * 1.1} 0 0,1 ${hx + r * 1.04},${hy} Q${hx},${hy - r * 0.6} ${hx - r * 1.04},${hy} Z`, { color: hairColor, fill: hairColor, width: 1.2 * s });
      top -= 1.5 * s;
      break;
    case 'bun': {
      const bx = hx - f * r * 0.55, by = hy - r * 1.05;
      pen.circle(bx, by, r * 0.42, { color: hairColor, fill: hairColor, width: 1.5 * s });
      top = by - r * 0.42;
      break;
    }
    case 'spiky': {
      const pts = [];
      for (let i = 0; i <= 8; i++) {
        const a = Math.PI * (1.08 + (0.84 * i) / 8);
        const rr = i % 2 ? r * 1.55 : r * 0.98;
        pts.push([hx + rr * Math.cos(a), hy + rr * Math.sin(a)]);
      }
      pen.polyline(pts, { color: hairColor, width: 1.6 * s });
      top = hy - r * 1.55;
      break;
    }
    case 'curly':
      for (let i = 0; i < 6; i++) {
        const a = Math.PI * (1.05 + (0.9 * i) / 5);
        pen.circle(hx + r * 1.02 * Math.cos(a), hy + r * 1.02 * Math.sin(a), r * 0.3, { color: hairColor, width: 1.5 * s });
      }
      top = hy - r * 1.35;
      break;
    default:
      break;
  }

  if (spec.beard) {
    pen.path(`M${hx - f * r * 0.55},${hy + r * 0.5} Q${hx + f * r * 0.1},${hy + r * 1.55} ${hx + f * r * 0.98},${hy + r * 0.25} Q${hx + f * r * 0.35},${hy + r * 0.75} ${hx - f * r * 0.55},${hy + r * 0.5} Z`,
      { color: hairColor, fill: hairColor, width: 1.2 * s });
  }

  if (spec.glasses === 'round' || spec.glasses === 'square') {
    const ly = hy - r * 0.1;
    const l1 = hx + f * r * 0.35, l2 = hx + f * r * 0.95, lr = r * 0.26;
    const gs = { color, width: 1.3 * s };
    if (spec.glasses === 'round') { pen.circle(l1, ly, lr, gs); pen.circle(l2, ly, lr * 0.85, gs); }
    else { pen.rect(l1 - lr, ly - lr * 0.8, lr * 2, lr * 1.6, gs); pen.rect(l2 - lr * 0.8, ly - lr * 0.7, lr * 1.6, lr * 1.4, gs); }
    pen.line(l1 + f * lr, ly, l2 - f * lr * 0.85, ly, gs);
  }

  // Hats sit on the head top (after hair).
  const hs = { color, fill: hatColor ?? 'none' };
  switch (spec.hat) {
    case 'cap':
      pen.path(`M${hx - r},${hy - r * 0.25} A${r},${r * 0.95} 0 0,1 ${hx + r},${hy - r * 0.25} Z`, { color, fill: hatColor ?? color ?? '#000' });
      pen.line(hx + f * r * 0.9, hy - r * 0.25, hx + f * r * 1.8, hy - r * 0.15, { color, width: 2.5 * s });
      top = hy - r - 1;
      break;
    case 'beanie':
      pen.path(`M${hx - r * 1.05},${hy - r * 0.3} A${r * 1.05},${r * 1.05} 0 0,1 ${hx + r * 1.05},${hy - r * 0.3} Z`, hs);
      pen.circle(hx, hy - r * 1.4, r * 0.25, hs);
      top = hy - r * 1.65;
      break;
    case 'hardhat':
      pen.path(`M${hx - r * 0.95},${hy - r * 0.35} A${r * 0.95},${r * 0.95} 0 0,1 ${hx + r * 0.95},${hy - r * 0.35} Z`, hs);
      pen.line(hx - r * 1.4, hy - r * 0.35, hx + r * 1.4, hy - r * 0.35, { color, width: 2.2 * s });
      top = hy - r * 1.3;
      break;
    case 'party': {
      const base = hy - r * 0.8;
      pen.polygon([[hx - r * 0.55, base], [hx + f * r * 0.25, base - r * 1.5], [hx + r * 0.55, base]], hs);
      pen.circle(hx + f * r * 0.25, base - r * 1.6, r * 0.18, { color, fill: color ?? '#000' });
      top = base - r * 1.8;
      break;
    }
    case 'tophat': {
      const base = hy - r * 0.85;
      pen.line(hx - r * 1.3, base, hx + r * 1.3, base, { color, width: 2.2 * s });
      pen.rect(hx - r * 0.75, base - r * 1.4, r * 1.5, r * 1.4, hs);
      top = base - r * 1.4;
      break;
    }
    case 'crown': {
      const base = hy - r * 0.8, h = r * 0.9;
      pen.polygon([[hx - r * 0.7, base], [hx - r * 0.7, base - h], [hx - r * 0.35, base - h * 0.5], [hx, base - h], [hx + r * 0.35, base - h * 0.5], [hx + r * 0.7, base - h], [hx + r * 0.7, base]], hs);
      top = base - h;
      break;
    }
    default:
      break;
  }

  drawHeld(pen, g, spec.holding, spec);

  if (spec.label) g.label = spec.label;
  g.speakAt = [hx, top];
  g.top = top;
  g.bbox.y1 = Math.min(g.bbox.y1, top);
  return g;
}

function drawHeld(pen, g, item, spec) {
  if (!item || item === 'none') return;
  const [x, y] = g.hand;
  const { f, s } = g;
  const st = { color: spec.color };
  switch (item) {
    case 'mug':
      pen.rect(x - 4 * s, y - 9 * s, 8 * s, 10 * s, st);
      pen.path(`M${x + f * 4 * s},${y - 7 * s} q${f * 4 * s},0 ${f * 4 * s},${3 * s} q0,${3 * s} ${-f * 4 * s},${3 * s}`, st);
      break;
    case 'phone':
      pen.rect(x - 2.5 * s, y - 10 * s, 5 * s, 9 * s, { ...st, width: 1.5 * s });
      break;
    case 'laptop':
      pen.line(x - f * 4 * s, y, x + f * 18 * s, y, st);
      pen.line(x - f * 4 * s, y, x - f * 8 * s, y - 14 * s, st);
      break;
    case 'book':
      pen.rect(x - 1 * s, y - 12 * s, 9 * s * f, 13 * s, st);
      break;
    case 'sign': {
      pen.line(x, y + 4 * s, x, y - 26 * s, st);
      pen.rect(x - 18 * s, y - 46 * s, 36 * s, 20 * s, { ...st, fill: '#fff' });
      break;
    }
    case 'balloon':
      pen.curve([[x, y], [x + f * 4 * s, y - 20 * s], [x, y - 40 * s]], { ...st, width: 1 * s });
      pen.ellipse(x, y - 50 * s, 8 * s, 10 * s, { ...st, fill: spec.itemColor ?? 'none' });
      break;
    case 'pointer':
      pen.line(x, y, x + f * 30 * s, y - 14 * s, { ...st, width: 1.6 * s });
      break;
    case 'paper':
      pen.rect(x + (f > 0 ? 0 : -11 * s), y - 14 * s, 11 * s, 14 * s, { ...st, width: 1.5 * s, fill: '#fff' });
      break;
    case 'sword':
      pen.line(x, y, x + f * 6 * s, y - 34 * s, st);
      pen.line(x - 4 * s, y - 2 * s, x + 4 * s, y + 1 * s, st);
      break;
    case 'flower':
      pen.line(x, y + 2 * s, x + f * 2 * s, y - 16 * s, { ...st, width: 1.4 * s });
      pen.circle(x + f * 2 * s, y - 19 * s, 3 * s, { ...st, fill: spec.itemColor ?? 'none', width: 1.4 * s });
      break;
    default:
      throw new Error(`unknown held item "${item}" (known: ${HELD.join(', ')})`);
  }
}

/** Text drawn on a held sign, returned so the scene can render it with the rest of the text. */
export function signTextBox(g) {
  const [x, y] = g.hand, s = g.s;
  return { cx: x, cy: y - 36 * s, w: 32 * s, h: 18 * s };
}
