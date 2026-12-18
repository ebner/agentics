import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Pen } from '../scripts/lib/pen.mjs';

const numbers = (d) => d.match(/-?\d+(\.\d+)?/g).map(Number);
const pathsOf = (svg) => [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);

test('the same seed draws the same strokes; another seed draws different ones', () => {
  const draw = (seed) => { const p = new Pen(seed); p.line(0, 0, 300, 10); p.circle(50, 50, 20); return p.svg(); };
  assert.equal(draw(7), draw(7));
  assert.notEqual(draw(7), draw(8));
});

test('a long line bends a little but stays close to its course', () => {
  const p = new Pen(3);
  p.line(0, 100, 400, 100);
  const nums = numbers(pathsOf(p.svg())[0]);
  const ys = nums.filter((_, i) => i % 2 === 1);
  const dev = Math.max(...ys.map((y) => Math.abs(y - 100)));
  assert.ok(dev > 0.3, `deviation ${dev} too small: the line looks ruler-straight`);
  assert.ok(dev < 5, `deviation ${dev} too large`);
  assert.equal(nums[0], 0);
  assert.equal(nums.at(-1), 100);
});

test('segments of a polyline meet exactly at their joints', () => {
  const p = new Pen(11);
  p.polyline([[10, 10], [30, 40], [60, 45]]);
  const [a, b] = pathsOf(p.svg());
  const endA = numbers(a).slice(-2);
  const startB = numbers(b).slice(0, 2);
  assert.deepEqual(startB, endA);
  assert.deepEqual(startB, [30, 40]);
});

test('filled shapes emit a fill path and a stroke path', () => {
  const p = new Pen(1);
  p.rect(0, 0, 50, 30, { fill: '#c00' });
  const svg = p.svg();
  assert.match(svg, /fill="#c00"/);
  assert.match(svg, /fill="none" stroke="#000"/);
});

test('arbitrary SVG path data, including arcs, is drawn', () => {
  const p = new Pen(1);
  p.path('M10,10 A20,20 0 0,1 50,10 q10,10 20,0');
  assert.equal(pathsOf(p.svg()).length, 1);
  assert.ok(numbers(pathsOf(p.svg())[0]).length > 8);
});
