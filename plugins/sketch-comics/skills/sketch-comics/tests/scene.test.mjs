import { test } from 'node:test';
import assert from 'node:assert/strict';
import { XMLValidator } from 'fast-xml-parser';
import { renderScene, makeCtx } from '../scripts/lib/scene.mjs';
import { Pen } from '../scripts/lib/pen.mjs';
import { drawChart } from '../scripts/lib/chart.mjs';
import { checkCharacter, validateCast } from '../scripts/lib/cast.mjs';
import { figureGeometry, POSES } from '../scripts/lib/figure.mjs';

const dialogue = {
  seed: 4,
  title: 'Standup',
  panels: [{ elements: [
    { type: 'figure', id: 'a', x: 90, hair: 'long' },
    { type: 'figure', id: 'b', x: 300, facing: 'left', hat: 'cap' },
    { type: 'say', by: 'a', text: 'The build is green!' },
    { type: 'say', by: 'b', text: 'Did you delete the tests?' },
  ] }],
};

const textY = (svg, s) => {
  const m = svg.match(new RegExp(`<text x="[\\d.]+" y="([\\d.]+)"[^>]*>${s}`));
  assert.ok(m, `no <text> starting with "${s}"`);
  return Number(m[1]);
};

test('renders well-formed SVG with an embedded font subset', async () => {
  const { svg, warnings } = await renderScene(dialogue);
  assert.equal(XMLValidator.validate(svg), true);
  assert.match(svg, /@font-face\{font-family:'Stickfolk Sans';src:url\(data:font\/woff2;base64,/);
  assert.match(svg, /<metadata>Lettering: Stickfolk Sans/);
  assert.match(svg, /<title>Standup<\/title>/);
  assert.deepEqual(warnings, []);
});

test('rendering is deterministic for a given seed', async () => {
  const a = await renderScene(dialogue);
  const b = await renderScene(dialogue);
  const c = await renderScene({ ...dialogue, seed: 5 });
  assert.equal(a.svg, b.svg);
  assert.notEqual(a.svg, c.svg);
});

test('dialogue reads top to bottom and sits above the speakers', async () => {
  const { svg } = await renderScene(dialogue);
  const first = textY(svg, 'The build'), second = textY(svg, 'Did you');
  assert.ok(first < second, `first line at ${first} should be above second at ${second}`);
  const head = figureGeometry({ x: 300, y: 278, facing: 'left' }).headTop[1];
  assert.ok(second < head, `dialogue baseline ${second} should be above the head top ${head}`);
});

test('outline mode leaves no <text> and embeds no font', async () => {
  const { svg } = await renderScene(dialogue, { outline: true });
  assert.doesNotMatch(svg, /<text/);
  assert.doesNotMatch(svg, /@font-face/);
  assert.match(svg, /<path d="M[^"]+" fill="#000"\/>/);
});

test('crowded dialogue produces a layout warning', async () => {
  const long = 'This is a very long line of dialogue that keeps going and going well past the point where anyone would still be reading it, and then it continues for a bit more.';
  const { warnings } = await renderScene({ panels: [{ height: 150, elements: [
    { type: 'figure', id: 'a', x: 100 }, { type: 'say', by: 'a', text: long },
  ] }] });
  assert.ok(warnings.some((w) => /overlaps figure|outside the panel/.test(w)), warnings.join('\n'));
});

test('characters the font lacks are reported', async () => {
  const { warnings } = await renderScene({ panels: [{ elements: [{ type: 'text', text: 'Þórr', x: 10, y: 10 }] }] });
  assert.ok(warnings.some((w) => w.includes('Þ')));
});

test('errors name the panel, the element and the problem', async () => {
  await assert.rejects(renderScene({ panels: [{ elements: [{ type: 'figure', x: 1 }] }, { elements: [{ type: 'blob' }] }] }),
    /panel 2, element 1 \(blob\): unknown element type "blob"/);
  await assert.rejects(renderScene({ panels: [{ elements: [{ type: 'say', by: 'nobody', text: 'hi' }] }] }),
    /"by": "nobody" is not a figure/);
  await assert.rejects(renderScene({ panels: [{ elements: [{ type: 'figure', x: 50, pose: 'moonwalk' }] }] }),
    /unknown pose "moonwalk"/);
  await assert.rejects(renderScene({ panels: [] }), /at least one panel/);
});

test('figures take their look from the cast', async () => {
  const cast = { characters: { ada: { name: 'Ada', hair: 'long', glasses: 'round' } } };
  const scene = { panels: [{ elements: [{ type: 'figure', who: 'ada', x: 100 }] }] };
  const withCast = await renderScene(scene, { cast });
  const plain = await renderScene({ panels: [{ elements: [{ type: 'figure', x: 100 }] }] });
  const count = (svg) => (svg.match(/<path/g) || []).length;
  assert.ok(count(withCast.svg) > count(plain.svg) + 3, 'hair and glasses add strokes');
  await assert.rejects(renderScene({ panels: [{ elements: [{ type: 'figure', who: 'zed', x: 1 }] }] }, { cast }), /"zed" is not in the cast/);
});

test('existing comic characters cannot be cast', () => {
  assert.ok(checkCharacter('cb', { name: 'Cueball' }).errors.length > 0);
  assert.ok(checkCharacter('black hat', {}).errors.length > 0);
  assert.equal(checkCharacter('m', { name: 'Megan' }).errors.length, 0);
  assert.equal(checkCharacter('m', { name: 'Megan' }).warnings.length, 1);
  assert.deepEqual(checkCharacter('ada', { name: 'Ada', hair: 'bun' }), { errors: [], warnings: [] });
  assert.ok(validateCast({ characters: { x: { hat: 'beret' } } }).errors[0].includes('hat must be one of'));
});

test('every named pose keeps the feet on the ground line or above it', () => {
  for (const pose of Object.keys(POSES)) {
    const g = figureGeometry({ x: 0, y: 200, pose });
    const feet = [g.legs.front[2][1], g.legs.back[2][1]];
    assert.ok(Math.max(...feet) <= 200.01, `${pose}: foot below ground (${feet})`);
    assert.ok(g.headTop[1] < g.hip[1], `${pose}: head below hip`);
  }
});

test('chart data extremes land on the plot edges', () => {
  const ctx = makeCtx(new Pen(1), 15, false, []);
  const r = drawChart(ctx, { kind: 'line', x: 0, y: 0, width: 300, height: 200, xRange: [0, 10], yRange: [0, 5], series: [{ points: [[0, 0], [10, 5]] }] });
  assert.equal(r.mapX(0), r.plot.left);
  assert.equal(r.mapX(10), r.plot.right);
  assert.equal(r.mapY(0), r.plot.bottom);
  assert.equal(r.mapY(5), r.plot.top);
});

test('overlapping diagram boxes produce a warning; arrows need known ids', async () => {
  const { warnings } = await renderScene({ panels: [{ elements: [
    { type: 'box', id: 'a', x: 100, y: 100, text: 'one' }, { type: 'box', id: 'b', x: 110, y: 105, text: 'two' },
  ] }] });
  assert.ok(warnings.some((w) => w.includes('overlaps box')));
  await assert.rejects(renderScene({ panels: [{ elements: [{ type: 'arrow', from: 'a', to: [0, 0] }] }] }), /no box, prop or figure with id "a"/);
});
