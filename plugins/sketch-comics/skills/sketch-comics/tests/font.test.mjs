import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import opentype from 'opentype.js';
import { FONT_FILE, FAMILY, measure, wrap, missingGlyphs } from '../scripts/lib/font.mjs';
import { buildFont } from '../scripts/build-font.mjs';

const buf = readFileSync(FONT_FILE);
const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));

test('the shipped font does not use the Reserved Font Name', () => {
  for (const table of ['windows', 'macintosh']) {
    const names = font.names[table];
    assert.equal(names.fontFamily.en, FAMILY);
    for (const key of ['fontFamily', 'fullName', 'postScriptName', 'uniqueID']) {
      assert.doesNotMatch(names[key].en, /humor/i, `${table} ${key} must not contain the RFN`);
    }
    assert.match(names.copyright.en, /Michael Ciuffo/);
    assert.match(names.license.en, /Open Font License/);
  }
});

test('European Latin letters all have drawn glyphs', () => {
  const sample = 'ÅÄÖåäöÆæØøÉéÈèÊêËëÜüÏïÑñÇçßẞŁłŚśŹźŻżĄąĘęĆćŃńČčŘřŠšŽžŮůĚěŐőŰűȘșȚțĞğİıŞş€„“”«»—…';
  for (const ch of sample) {
    const g = font.charToGlyph(ch);
    assert.ok(g.index > 0, `no glyph for ${ch}`);
    assert.ok(g.path.commands.length > 0, `empty glyph for ${ch}`);
  }
  assert.deepEqual(missingGlyphs(sample), []);
});

test('accented capitals carry their accent above the base letter', () => {
  const base = font.charToGlyph('A').getBoundingBox();
  const ring = font.charToGlyph('Å').getBoundingBox();
  assert.ok(ring.y2 > base.y2 + 100, `Å top ${ring.y2} should rise above A top ${base.y2}`);
});

test('the committed font matches what build-font.mjs produces', () => {
  const { font: rebuilt } = buildFont();
  assert.equal(rebuilt.glyphs.length, font.glyphs.length, 'run `npm run build-font` after changing build-font.mjs');
  for (const ch of 'ÅØŁß') {
    assert.equal(rebuilt.charToGlyph(ch).advanceWidth, font.charToGlyph(ch).advanceWidth, `advance of ${ch} differs`);
  }
});

test('missingGlyphs reports characters outside the font', () => {
  assert.deepEqual(missingGlyphs('Þorn ÷ ok'), ['Þ', '÷']);
});

test('wrap keeps every line within the width and honours newlines', () => {
  const text = 'Did you fix the flaky integration test or did you just delete it again?\nBe honest.';
  const lines = wrap(text, 15, 120);
  assert.ok(lines.length >= 4);
  for (const l of lines) assert.ok(measure(l, 15) <= 120, `"${l}" is ${measure(l, 15)} wide`);
  assert.equal(lines.at(-1), 'Be honest.');
});

test('wrap splits a word that is wider than the line', () => {
  const lines = wrap('Supercalifragilisticexpialidocious', 15, 60);
  assert.ok(lines.length > 1);
  assert.equal(lines.join(''), 'Supercalifragilisticexpialidocious');
  for (const l of lines) assert.ok(measure(l, 15) <= 60);
});
