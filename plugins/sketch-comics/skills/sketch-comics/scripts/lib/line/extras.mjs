// Things drawn in the same single line that are not the ground or a character: the drawing
// hand (a simple line-drawn hand holding a pencil), scribble speech, and emote symbols.
import { ellipse, mulberry32, rotate, translate } from './geom.mjs';
import { textPolylines } from './glyphs.mjs';

/**
 * A line-drawn hand holding a pencil whose tip is at (0, 0), reaching in from above-right.
 * It is drawn with the scene's line, so it reads as part of the drawing, not a real hand.
 * Designed with the pencil pointing straight down, then tilted by `angle`.
 */
export function handPolylines(tip, angle = 0.5) {
  const pencil = [[0, 0], [-5, -15], [-5, -96], [5, -96], [5, -15], [0, 0]];
  const hand = [
    [-12, -190], [-14, -112], // forearm, left edge
    [-22, -96], [-24, -82], // back of the hand
    [-27, -76], [-24, -70], [-27, -64], [-22, -58], // curled fingers
    [-16, -52], [-9, -40], [-5, -34], [-3, -38], [-5, -50], // index finger along the pencil
    [5, -40], [8, -36], [14, -42], [20, -56], // thumb on the other side
    [24, -74], [22, -100], [16, -114], [16, -190], // palm, wrist, forearm right edge
  ];
  return [pencil, hand].map((pl) => translate(rotate(pl, angle), tip[0], tip[1]));
}

/** Bubble outline with a tail to `to`, plus unreadable scribble "speech" written inside. */
export function scribbleBubble(anchor, { words = 3, seed = 1, progress = 1, side = 1 }) {
  const rnd = mulberry32(seed);
  const w = 34 + words * 26, h = 40;
  const cx = anchor[0] + side * 18, cy = anchor[1] - 18 - h / 2;
  const bubble = ellipse(cx, cy, w / 2, h / 2, Math.PI * 0.62, Math.PI * 2.5, 28);
  const tail = [[cx - (w / 2) * 0.25 * side, cy + h / 2 - 3], [anchor[0] + side * 4, anchor[1] - 4], [cx - (w / 2) * 0.02 * side, cy + h / 2 - 1]];
  const scribble = [];
  let x = cx - w / 2 + 12;
  const end = cx + w / 2 - 12;
  while (x < end) {
    const letters = 2 + Math.floor(rnd() * 3);
    for (let i = 0; i < letters && x < end; i++) {
      const loop = rnd() < 0.45;
      const hgt = 4 + rnd() * 6;
      if (loop) {
        for (let k = 0; k <= 8; k++) {
          const a = Math.PI / 2 + (k / 8) * Math.PI * 2;
          scribble.push([x + 3 + 3 * Math.cos(a), cy - hgt / 2 + (hgt / 2) * Math.sin(a) + hgt / 2]);
        }
        x += 6;
      } else {
        scribble.push([x, cy + 2], [x + 2.5, cy - hgt + 2], [x + 5, cy + 2]);
        x += 5.5;
      }
    }
    x += 7;
  }
  // Progress writes the scribble from left to right; the bubble appears with it.
  const n = Math.max(2, Math.round(scribble.length * progress));
  return [[...bubble, ...tail], ...(progress > 0 ? groupWords(scribble.slice(0, n)) : [])];

  function groupWords(pts) {
    // Split where the pen jumps (between words), so word gaps stay empty.
    const parts = [[]];
    for (let i = 0; i < pts.length; i++) {
      if (i && pts[i][0] - pts[i - 1][0] > 6.5) parts.push([]);
      parts.at(-1).push(pts[i]);
    }
    return parts.filter((p) => p.length > 1);
  }
}

/** An emote symbol (such as ?, !, ?!) drawn with the single-stroke font above a point. */
export function emotePolylines(symbol, at, size = 40) {
  return textPolylines(symbol, at[0], at[1] - 8, size, 'middle');
}
