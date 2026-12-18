import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderScene } from '../scripts/lib/scene.mjs';
import { renderStory } from '../scripts/lib/story.mjs';
import { loadCast } from '../scripts/lib/cast.mjs';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'examples');
const { cast } = loadCast(join(DIR, '.sketch-comics', 'cast.json'));

for (const file of readdirSync(DIR).filter((f) => f.endsWith('.json') && true)) {
  test(`example ${file} renders without layout warnings`, async () => {
    const { svg, warnings } = await renderScene(JSON.parse(readFileSync(join(DIR, file), 'utf8')), { cast });
    assert.deepEqual(warnings, []);
    assert.match(svg, /^<svg /);
  });
}

test('example story.md renders without layout warnings', async () => {
  const r = await renderStory(join(DIR, 'story.md'), mkdtempSync(join(tmpdir(), 'sketch-ex-')), { cast });
  assert.deepEqual(r.warnings, []);
  assert.equal(r.images.length, 2);
});
