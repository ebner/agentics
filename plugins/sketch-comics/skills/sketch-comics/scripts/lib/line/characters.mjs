// Original single-line characters. A character is one continuous outline that starts and
// ends on the ground line, so it can rise out of the line and sink back into it. The design
// vocabulary is deliberately generic (body types, hair, hats) and has no profile with a big
// nose, the signature of an existing animated character.
import { ellipse, mirrorX, rotate, scale as scalePl, translate, dedupe } from './geom.mjs';

export const BODIES = {
  normal: { hip: 40, shoulder: 78, neck: 84, r: 17, hw: 11, bulge: 0 },
  tall: { hip: 50, shoulder: 96, neck: 102, r: 15, hw: 9, bulge: 0 },
  short: { hip: 26, shoulder: 54, neck: 59, r: 18, hw: 12, bulge: 0 },
  round: { hip: 36, shoulder: 70, neck: 76, r: 17, hw: 14, bulge: 8 },
};
export const HAIRS = ['none', 'tuft', 'curl', 'bun', 'spikes', 'long'];
export const HATS = ['none', 'cap', 'top', 'beanie', 'bow'];
export const NOSES = ['none', 'button'];
// Arm angles in degrees from straight down; positive swings toward the facing side.
export const ARM_POSES = {
  down: { front: [14, 8] },
  wave: { front: [130, 165] },
  point: { front: [88, 88] },
  reach: { front: [125, 125] },
  hold: { front: [55, 95] },
  think: { front: [45, 185] },
  hips: { front: [55, -40] },
  cheer: { front: [150, 168], back: [-150, -168] },
  shrug: { front: [45, 140], back: [-45, -140] },
};

const rad = (d) => (d * Math.PI) / 180;

/** A thin loop around an arm: out along one edge, round the hand, back along the other. */
function armLoop(shoulder, [a1, a2], len = 17, t = 3.2) {
  const dir = (a) => [Math.sin(rad(a)), Math.cos(rad(a))];
  const [d1x, d1y] = dir(a1), [d2x, d2y] = dir(a2);
  const elbow = [shoulder[0] + d1x * len, shoulder[1] + d1y * len];
  const hand = [elbow[0] + d2x * len, elbow[1] + d2y * len];
  const n1 = [-d1y * t, d1x * t], n2 = [-d2y * t, d2x * t];
  const capA = Math.atan2(d2y, d2x);
  const cap = ellipse(hand[0], hand[1], t * 1.3, t * 1.3, capA - Math.PI / 2, capA + Math.PI / 2, 6);
  return {
    pts: [
      [shoulder[0] + n1[0], shoulder[1] + n1[1]], [elbow[0] + (n1[0] + n2[0]) / 2, elbow[1] + (n1[1] + n2[1]) / 2],
      [hand[0] + n2[0], hand[1] + n2[1]], ...cap.slice(1, -1), [hand[0] - n2[0], hand[1] - n2[1]],
      [elbow[0] - (n1[0] + n2[0]) / 2, elbow[1] - (n1[1] + n2[1]) / 2], [shoulder[0] - n1[0], shoulder[1] - n1[1] + 6],
    ],
    hand,
  };
}

/** Head outline from the back of the neck, over the top, to the front of the neck. */
function headArc(cx, cy, r, { hair, hat, nose }) {
  const pts = [];
  const at = (deg, rr = r) => [cx + rr * Math.cos(rad(deg)), cy + rr * Math.sin(rad(deg))];
  if (hair === 'long') pts.push([cx - r - 4, cy + r + 10], [cx - r - 3, cy + 2]);
  for (let deg = 112; deg <= 428; deg += 8) {
    const a = ((deg % 360) + 360) % 360;
    if (hat === 'top' && a > 240 && a < 300) {
      if (a === 248) pts.push(at(240), [at(240)[0] - 6, at(240)[1]], [at(240)[0] - 1, at(240)[1]], [at(244)[0], cy - r - 26], [at(296)[0], cy - r - 26], [at(296)[0] + 1, at(300)[1]], [at(300)[0] + 6, at(300)[1]]);
      continue;
    }
    if (hat === 'cap' && a > 200 && a < 330) {
      if (a === 208) pts.push(at(205, r + 3), at(250, r + 6), at(290, r + 5), at(325, r + 2), [cx + r + 12, cy - r * 0.35], [cx + r * 0.8, cy - r * 0.45]);
      continue;
    }
    if (hat === 'beanie' && a > 200 && a < 340) {
      if (a === 208) {
        pts.push(at(200, r + 2), at(230, r + 7), at(262, r + 10));
        const top = at(270, r + 10);
        pts.push(...ellipse(top[0], top[1] - 4, 4, 4, Math.PI / 2, Math.PI / 2 + Math.PI * 2, 10));
        pts.push(at(278, r + 10), at(310, r + 7), at(340, r + 2));
      }
      continue;
    }
    pts.push(at(a));
    if (hat === 'bow' && a === 232) {
      const b = at(232, r + 2);
      pts.push(...ellipse(b[0] - 5, b[1] - 3, 5, 3.5, 0, Math.PI * 2, 10), b);
    }
    if (hair === 'tuft' && a === 264 && hat === 'none') pts.push(at(268, r + 11), at(272, r + 2), at(276, r + 9), at(280));
    if (hair === 'spikes' && a === 232 && hat === 'none') {
      for (const s of [236, 252, 268, 284, 300]) pts.push(at(s, r + 9), at(s + 8));
    }
    if (hair === 'curl' && a === 264 && hat === 'none') {
      const c = at(270, r + 5);
      pts.push(...ellipse(c[0], c[1], 4, 4, Math.PI / 2, Math.PI / 2 + Math.PI * 2, 10));
    }
    if (hair === 'bun' && a === 216) {
      const c = at(220, r + 6);
      pts.push(...ellipse(c[0], c[1], 6, 6, Math.PI * 0.25, Math.PI * 2.25, 12));
    }
    if (nose === 'button' && a === 352) pts.push(at(356, r + 3.5), at(4, r + 3.5));
  }
  return pts;
}

/**
 * The outline for a character state, in frame coordinates, facing as given.
 * state: { x, y (feet), facing: 1 | -1, swing (-1..1), arms, lean (deg), look (deg), squash (0..1) }
 * Returns { pts, top: [x, y] of the head top (for speech), hand: [x, y], width }.
 */
export function characterOutline(design, state) {
  const B = BODIES[design.body ?? 'normal'];
  const s = (design.scale ?? 1) * 1.3; // 1.3: a character is about a third of a 360 px frame
  const swing = state.swing ?? 0;
  const arms = ARM_POSES[state.arms ?? 'down'];
  const bf = -8 - 7 * swing, ff = 8 + 7 * swing;
  const hipY = -B.hip, shY = -B.shoulder, neckY = -B.neck, cy = neckY - B.r + 2;
  const hw = B.hw;

  const head = headArc(0, cy, B.r, { hair: design.hair ?? 'none', hat: design.hat ?? 'none', nose: design.nose ?? 'none' });
  const pts = [[bf - 5, 0], [-hw + 1, hipY + 4], [-hw - B.bulge, (hipY + shY) / 2], [-hw + 2, shY]];
  if (arms.back) {
    const loop = armLoop([-hw + 3, shY + 3], arms.back);
    pts.push(...loop.pts.reverse());
  }
  // Head (with neck points), tilted by `look` around the neck.
  const headPts = rotate([[-5, neckY], ...head, [5, neckY]], rad(-(state.look ?? 0)), 0, neckY);
  pts.push(...headPts);
  const front = armLoop([hw - 2, shY + 3], arms.front);
  pts.push([hw - 2, shY + 1], ...front.pts, [hw + B.bulge, (hipY + shY) / 2], [hw - 1, hipY + 4], [ff + 6, 0], [ff - 2, 0], [0, hipY + 8], [bf + 2, 0]);

  let out = dedupe(pts);
  // Lean: shear the upper body forward around the hips.
  const lean = Math.tan(rad(state.lean ?? 0));
  out = out.map(([x, y]) => (y < hipY ? [x + (hipY - y) * lean, y] : [x, y]));
  const squash = state.squash ?? 0;
  if (squash) out = out.map(([x, y]) => [x * (1 + squash * 0.25), y * (1 - squash * 0.3)]);
  out = scalePl(out, s);
  let hand = scalePl([front.hand], s)[0];
  let top = [0, (cy - B.r - (design.hat === 'top' ? 26 : design.hat ? 10 : design.hair === 'tuft' || design.hair === 'spikes' ? 9 : 0)) * s];
  if (state.facing === -1) { out = mirrorX(out).reverse(); hand = [-hand[0], hand[1]]; }
  out = translate(out, state.x, state.y);
  hand = [hand[0] + state.x, hand[1] + state.y];
  top = [top[0] + state.x, top[1] + state.y];
  const xs = out.map((p) => p[0]);
  return { pts: out, top, hand, x1: Math.min(...xs), x2: Math.max(...xs), height: (B.neck + 2 * B.r) * s };
}
