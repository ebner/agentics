import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { renderStory } from '../scripts/lib/story.mjs';
import { browserAvailable } from '../scripts/lib/export.mjs';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'cli.mjs');
const scene = (who) => JSON.stringify({ panels: [{ elements: [{ type: 'figure', id: who, x: 100 }, { type: 'say', by: who, text: `Hej från ${who}` }] }] });

test('a story becomes Markdown with SVG files and one self-contained HTML file', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sketch-story-'));
  writeFileSync(join(dir, 'b.json'), scene('bo'));
  writeFileSync(join(dir, 'story.md'), [
    '# Two scenes', '', 'First:', '', '```sketch', JSON.stringify({ name: 'first', altText: 'Al says hello', ...JSON.parse(scene('al')) }), '```',
    '', 'Second:', '', '```sketch', '{"src": "b.json"}', '```', '',
  ].join('\n'));
  const out = join(dir, 'out');
  const r = await renderStory(join(dir, 'story.md'), out);
  const md = readFileSync(r.markdown, 'utf8');
  assert.match(md, /!\[Al says hello\]\(images\/first\.svg\)/);
  assert.match(md, /!\[sketch-02\]\(images\/sketch-02\.svg\)/);
  assert.doesNotMatch(md, /```sketch/);
  for (const f of r.images) assert.ok(existsSync(f), f);
  const html = readFileSync(r.html, 'utf8');
  assert.equal((html.match(/@font-face/g) || []).length, 1, 'the HTML embeds the font once');
  assert.equal((html.match(/<svg /g) || []).length, 2);
  assert.match(html, /<h1>Two scenes<\/h1>/);
  assert.match(html, /Hej från bo/);
});

test('a story without sketch blocks is rejected', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sketch-story-'));
  writeFileSync(join(dir, 's.md'), '# Nothing to draw\n');
  await assert.rejects(renderStory(join(dir, 's.md'), join(dir, 'o')), /no ```sketch blocks/);
});

test('the CLI renders a scene, finds the project cast and reports JSON', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sketch-cli-'));
  mkdirSync(join(dir, '.sketch-comics'));
  writeFileSync(join(dir, '.sketch-comics', 'cast.json'), JSON.stringify({ characters: { al: { name: 'Al', hat: 'tophat' } } }));
  mkdirSync(join(dir, 'comics'));
  writeFileSync(join(dir, 'comics', 's.json'), JSON.stringify({ panels: [{ elements: [{ type: 'figure', who: 'al', x: 100 }] }] }));
  const r = spawnSync(process.execPath, [CLI, 'render', join(dir, 'comics', 's.json')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.svg, join(dir, 'comics', 's.svg'));
  assert.equal(out.cast, join(dir, '.sketch-comics', 'cast.json'));
  assert.ok(readFileSync(out.svg, 'utf8').startsWith('<svg'));
});

test('the CLI exits 1 with a readable message on a bad scene', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sketch-cli-'));
  writeFileSync(join(dir, 'bad.json'), JSON.stringify({ panels: [{ elements: [{ type: 'prop', kind: 'spaceship', x: 1 }] }] }));
  const r = spawnSync(process.execPath, [CLI, 'check', join(dir, 'bad.json')], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /unknown prop "spaceship"/);
});

test('PNG export has the requested pixel size', { skip: !(await browserAvailable()) && 'no Chromium installed' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'sketch-png-'));
  writeFileSync(join(dir, 's.json'), scene('al'));
  const r = spawnSync(process.execPath, [CLI, 'render', join(dir, 's.json'), '--png', '--scale', '2'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  const png = readFileSync(out.png);
  assert.equal(png.toString('ascii', 1, 4), 'PNG');
  assert.equal(png.readUInt32BE(16), out.size.width * 2);
  assert.equal(png.readUInt32BE(20), out.size.height * 2);
});
