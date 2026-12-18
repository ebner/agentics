// Regression tests for input validation and edge cases found in review.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { XMLValidator } from 'fast-xml-parser';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { renderScene, makeCtx } from '../scripts/lib/scene.mjs';
import { renderStory } from '../scripts/lib/story.mjs';
import { drawChart } from '../scripts/lib/chart.mjs';
import { Pen } from '../scripts/lib/pen.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'cli.mjs');
const one = (...elements) => ({ panels: [{ elements }] });

test('attribute values must be numbers or known words, so input cannot inject markup', async () => {
  await assert.rejects(renderScene(one({ type: 'line', points: [[0, 0], [9, 9]], width: '2" onload="x' })),
    /panels\[0\]\.elements\[0\]\.width must be a number/);
  await assert.rejects(renderScene(one({ type: 'text', text: 'hi', x: 1, y: 1, anchor: 'x"/><script>' })), /anchor must be one of start, middle, end/);
  await assert.rejects(renderScene(one({ type: 'line', points: [[0, 0], ['a', 9]] })), /points must contain only numbers/);
  await assert.rejects(renderScene({ seed: 'x', ...one() }), /seed must be a number/);
});

test('text with markup or control characters still yields well-formed SVG', async () => {
  const { svg } = await renderScene(one({ type: 'text', text: '<b>&"bold"</b>\u0008\u0000end', x: 5, y: 5 }));
  assert.equal(XMLValidator.validate(svg), true);
  assert.match(svg, /&lt;b&gt;&amp;&quot;bold&quot;&lt;\/b&gt;end/);
});

test('numbers given as text are accepted as text', async () => {
  const { svg } = await renderScene(one({ type: 'figure', id: 'a', x: 100 }, { type: 'say', by: 'a', text: 404 }));
  assert.match(svg, />404</);
});

test('two figures with the same id are rejected', async () => {
  await assert.rejects(renderScene(one({ type: 'figure', x: 50, id: 'a' }, { type: 'figure', x: 150, id: 'a' })), /two figures have the id "a"/);
});

test('bar charts with negative or zero values stay inside the plot', () => {
  const ctx = makeCtx(new Pen(1), 15, false, []);
  const neg = drawChart(ctx, { kind: 'bar', x: 0, y: 0, width: 300, height: 200, bars: [{ value: -5 }, { value: -3 }] });
  for (const v of [-5, -3, 0]) {
    const y = neg.mapY(v);
    assert.ok(y >= neg.plot.top - 0.01 && y <= neg.plot.bottom + 0.01, `value ${v} maps to ${y}, outside ${neg.plot.top}..${neg.plot.bottom}`);
  }
  const zero = drawChart(makeCtx(new Pen(1), 15, false, []), { kind: 'bar', x: 0, y: 0, width: 300, height: 200, bars: [{ value: 0 }] });
  assert.ok(Number.isFinite(zero.mapY(0)));
});

test('a line series with a single point is drawn as a dot', async () => {
  const chart = (points) => one({ type: 'chart', kind: 'line', x: 0, y: 0, width: 300, height: 250, series: [{ points }] });
  const { svg } = await renderScene(chart([[3, 5]]));
  assert.doesNotMatch(svg, /NaN/);
  assert.match(svg, /fill="#000"/);
});

test('a speaker above the panel gets a tail that leaves the top of the text', async () => {
  const { svg } = await renderScene(one({ type: 'say', text: 'Hello from above', from: 'top' }));
  const textY = Number(svg.match(/<text x="[\d.]+" y="([\d.]+)"/)[1]);
  const tail = svg.match(/<path d="M[\d.]+ ([\d.]+)[^"]*" fill="none" stroke="#000" stroke-width="1.5"/);
  assert.ok(tail, 'tail path missing');
  assert.ok(Number(tail[1]) < textY - 10, `tail starts at y=${tail[1]}, text baseline at ${textY}`);
});

test('a story cannot be rendered over itself', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sketch-self-'));
  const story = join(dir, 'tale.md');
  const text = '# T\n\n```sketch\n{"panels":[{"elements":[]}]}\n```\n';
  writeFileSync(story, text);
  await assert.rejects(renderStory(story, dir), /would overwrite the story/);
  assert.equal(readFileSync(story, 'utf8'), text);
});

test('the CLI rejects stray arguments and options a command does not take', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sketch-args-'));
  writeFileSync(join(dir, 's.json'), JSON.stringify(one()));
  const run = (...a) => spawnSync(process.execPath, [CLI, ...a], { encoding: 'utf8' });
  const stray = run('render', join(dir, 's.json'), '--png', 'out');
  assert.equal(stray.status, 1);
  assert.match(stray.stderr, /unexpected argument "out"/);
  const wrong = run('check', join(dir, 's.json'), '--png');
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /check does not take --png/);
  writeFileSync(join(dir, 'bad.json'), '{"panels": [');
  const bad = run('check', join(dir, 'bad.json'));
  assert.match(bad.stderr, /bad\.json: /);
});
