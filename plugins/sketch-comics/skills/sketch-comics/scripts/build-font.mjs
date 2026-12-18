// Builds fonts/StickfolkSans-Regular.otf from fonts/source/Humor-Sans.ttf (SIL OFL 1.1).
// Adds accented Latin letters and extra punctuation composed from the original glyphs'
// own strokes, so the hand-lettered look carries over. The result is a Modified Version
// under the OFL and therefore does not use the Reserved Font Name "Humor-Sans".
//
// Usage: node scripts/build-font.mjs [output-path]
import opentype from 'opentype.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILL_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(SKILL_DIR, 'fonts', 'source', 'Humor-Sans.ttf');
const OUTPUT = process.argv[2] || join(SKILL_DIR, 'fonts', 'StickfolkSans-Regular.otf');
export const FAMILY = 'Stickfolk Sans';

const buf = readFileSync(SOURCE);
const src = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));

// ---------- path helpers ----------
function transform(path, { sx = 1, sy = 1, tx = 0, ty = 0 } = {}) {
  const out = new opentype.Path();
  for (const c of path.commands) {
    const n = { type: c.type };
    for (const [kx, ky] of [['x', 'y'], ['x1', 'y1'], ['x2', 'y2']]) {
      if (kx in c) { n[kx] = c[kx] * sx + tx; n[ky] = c[ky] * sy + ty; }
    }
    out.commands.push(n);
  }
  return out;
}
function merge(...paths) {
  const out = new opentype.Path();
  for (const p of paths) out.commands.push(...p.commands);
  return out;
}
const bbox = (path) => path.getBoundingBox();
const glyphPath = (ch) => {
  const g = src.charToGlyph(ch);
  if (!g || g.index === 0) throw new Error(`source font has no glyph for ${JSON.stringify(ch)}`);
  return transform(g.path);
};
const adv = (ch) => src.charToGlyph(ch).advanceWidth;

// Scale a path uniformly (or per axis) and move it so its bbox centre lands at (cx, cy).
function fit(path, { scale = 1, sx = scale, sy = scale, mirror = false, flip = false } = {}) {
  const p = transform(path, { sx: mirror ? -sx : sx, sy: flip ? -sy : sy });
  return p;
}
function centreAt(path, cx, cy) {
  const b = bbox(path);
  return transform(path, { tx: cx - (b.x1 + b.x2) / 2, ty: cy - (b.y1 + b.y2) / 2 });
}
function bottomAt(path, cx, y) {
  const b = bbox(path);
  return transform(path, { tx: cx - (b.x1 + b.x2) / 2, ty: y - b.y1 });
}
function topAt(path, cx, y) {
  const b = bbox(path);
  return transform(path, { tx: cx - (b.x1 + b.x2) / 2, ty: y - b.y2 });
}

// ---------- combining marks, drawn from the source glyphs ----------
const GAP = 70; // space between a letter's top and its accent
const MARKS = {
  '\u0300': () => fit(glyphPath('`'), { scale: 0.62 }), // grave
  '\u0301': () => fit(glyphPath('`'), { scale: 0.62, mirror: true }), // acute
  '\u0302': () => fit(glyphPath('^'), { scale: 0.62 }), // circumflex
  '\u0303': () => fit(glyphPath('~'), { scale: 0.62 }), // tilde
  '\u0304': () => fit(glyphPath('-'), { sx: 0.8, sy: 0.7 }), // macron
  '\u0306': () => fit(glyphPath('U'), { sx: 0.4, sy: 0.24 }), // breve
  '\u0307': () => fit(glyphPath('.'), { scale: 0.9 }), // dot above
  '\u0308': () => { // diaeresis
    const dot = fit(glyphPath('.'), { scale: 0.85 });
    return merge(centreAt(dot, -110, 0), centreAt(dot, 110, 0));
  },
  '\u030A': () => fit(glyphPath('o'), { scale: 0.27 }), // ring above
  '\u030B': () => { // double acute
    const a = fit(glyphPath('`'), { scale: 0.55, mirror: true });
    return merge(centreAt(a, -75, 0), centreAt(a, 75, 0));
  },
  '\u030C': () => fit(glyphPath('^'), { scale: 0.62, flip: true }), // caron
};
const BELOW = {
  '\u0327': { make: () => fit(glyphPath(','), { scale: 0.9 }), x: 0.5 }, // cedilla
  '\u0328': { make: () => fit(glyphPath(','), { scale: 0.9, mirror: true }), x: 0.8 }, // ogonek
  '\u0326': { make: () => fit(glyphPath(','), { scale: 0.85 }), x: 0.5 }, // comma below
};

function composeAccented(ch) {
  const parts = ch.normalize('NFD');
  const base = parts[0];
  let path = glyphPath(base);
  const b0 = bbox(path);
  const cx = (b0.x1 + b0.x2) / 2;
  let top = b0.y2;
  for (const m of parts.slice(1)) {
    if (MARKS[m]) {
      const mark = bottomAt(MARKS[m](), cx, top + GAP);
      path = merge(path, mark);
      top = bbox(mark).y2;
    } else if (BELOW[m]) {
      const spec = BELOW[m];
      const x = b0.x1 + (b0.x2 - b0.x1) * spec.x;
      path = merge(path, topAt(spec.make(), x, Math.min(0, b0.y1) - 20));
    } else {
      return null; // a mark we cannot draw
    }
  }
  return { path, advanceWidth: adv(base) };
}

// ---------- letters with no canonical decomposition ----------
function overlay(baseCh, markCh, { sx, sy, fx = 0.5, fy = 0.5 }) {
  const base = glyphPath(baseCh);
  const b = bbox(base);
  const mark = fit(glyphPath(markCh), { sx, sy });
  return { path: merge(base, centreAt(mark, b.x1 + (b.x2 - b.x1) * fx, b.y1 + (b.y2 - b.y1) * fy)), advanceWidth: adv(baseCh) };
}
function pair(a, b, overlapFrac = 0.15) {
  const shift = adv(a) * (1 - overlapFrac);
  return { path: merge(glyphPath(a), transform(glyphPath(b), { tx: shift })), advanceWidth: shift + adv(b) };
}
function scaled(ch, { scale = 1, sx = scale, sy = scale, dy = 0, rotate180 = false, dupe = 1, spacing = 0 }) {
  const p0 = fit(glyphPath(ch), { sx, sy, mirror: rotate180, flip: rotate180 });
  const b = bbox(p0);
  const w = b.x2 - b.x1;
  const parts = [];
  for (let i = 0; i < dupe; i++) parts.push(transform(p0, { tx: 40 - b.x1 + i * (w + spacing), ty: rotate180 ? -b.y1 + dy : dy }));
  return { path: merge(...parts), advanceWidth: 80 + dupe * w + (dupe - 1) * spacing };
}

const SPECIAL = {
  'Ø': () => overlay('O', '/', { sx: 1.0, sy: 1.25 }),
  'ø': () => overlay('o', '/', { sx: 1.0, sy: 1.2 }),
  'Ł': () => overlay('L', '/', { sx: 0.8, sy: 0.75, fx: 0.25 }),
  'ł': () => overlay('l', '/', { sx: 0.8, sy: 0.75, fx: 0.3 }),
  'Đ': () => overlay('D', '-', { sx: 0.6, sy: 0.7, fx: 0.15 }),
  'đ': () => overlay('d', '-', { sx: 0.6, sy: 0.7, fx: 0.15 }),
  'Ð': () => overlay('D', '-', { sx: 0.6, sy: 0.7, fx: 0.15 }),
  'ð': () => overlay('d', '-', { sx: 0.6, sy: 0.7, fx: 0.15 }),
  'Ħ': () => overlay('H', '-', { sx: 1.3, sy: 0.7, fy: 0.75 }),
  'ħ': () => overlay('h', '-', { sx: 1.3, sy: 0.7, fy: 0.75 }),
  'Ŧ': () => overlay('T', '-', { sx: 0.8, sy: 0.7, fy: 0.45 }),
  'ŧ': () => overlay('t', '-', { sx: 0.8, sy: 0.7, fy: 0.45 }),
  'Æ': () => pair('A', 'E', 0.25),
  'æ': () => pair('a', 'e', 0.25),
  'Œ': () => pair('O', 'E', 0.2),
  'œ': () => pair('o', 'e', 0.2),
  'ß': () => pair('s', 's', 0.1),
  'ẞ': () => pair('S', 'S', 0.1),
  'Ĳ': () => pair('I', 'J', 0.05),
  'ĳ': () => pair('i', 'j', 0.05),
  'ı': () => ({ path: glyphPath('i'), advanceWidth: adv('i') }),
  'ĸ': () => ({ path: glyphPath('k'), advanceWidth: adv('k') }),
  'Ŀ': () => overlay('L', '.', { sx: 0.9, sy: 0.9, fx: 0.75, fy: 0.5 }),
  'ŀ': () => overlay('l', '.', { sx: 0.9, sy: 0.9, fx: 0.75, fy: 0.5 }),
  '¡': () => scaled('!', { rotate180: true, dy: -150 }),
  '¿': () => scaled('?', { rotate180: true, dy: -150 }),
  '«': () => scaled('<', { scale: 0.6, dy: 90, dupe: 2, spacing: -40 }),
  '»': () => scaled('>', { scale: 0.6, dy: 90, dupe: 2, spacing: -40 }),
  '‹': () => scaled('<', { scale: 0.6, dy: 90 }),
  '›': () => scaled('>', { scale: 0.6, dy: 90 }),
  '„': () => scaled(',', { dupe: 2, spacing: 30 }),
  '‚': () => scaled(',', {}),
  '—': () => scaled('-', { sx: 2.2, sy: 1, dy: 154 }),
  '…': () => scaled('.', { dupe: 3, spacing: 60 }),
  '·': () => scaled('.', { dy: 230 }),
  '•': () => scaled('.', { scale: 1.4, dy: 190 }),
  '°': () => scaled('o', { scale: 0.3, dy: 420 }),
  '×': () => scaled('x', { scale: 0.6, dy: 60 }),
  '¹': () => scaled('1', { scale: 0.5, dy: 300 }),
  '²': () => scaled('2', { scale: 0.5, dy: 300 }),
  '³': () => scaled('3', { scale: 0.5, dy: 300 }),
  '´': () => ({ path: bottomAt(MARKS['\u0301'](), 130, 400), advanceWidth: 260 }),
  '¨': () => ({ path: bottomAt(MARKS['\u0308'](), 190, 400), advanceWidth: 380 }),
};

// ---------- the repertoire to add ----------
const ADD = [];
const range = (a, b) => { for (let c = a; c <= b; c++) ADD.push(String.fromCodePoint(c)); };
range(0xC0, 0xFF);   // Latin-1 Supplement letters
range(0x100, 0x17F); // Latin Extended-A
for (const c of 'ȘșȚțẞ¡¿«»‹›„‚—…·•°×¹²³´¨') ADD.push(c);
const SKIP = new Set(['÷', 'Þ', 'þ', 'Ŋ', 'ŋ', 'ŉ', 'ſ']); // not composable from the source strokes

export function buildFont() {
  const glyphs = [];
  const have = new Set();
  for (let i = 0; i < src.glyphs.length; i++) {
    const g = src.glyphs.get(i);
    glyphs.push(new opentype.Glyph({
      name: g.name || `glyph${i}`, unicode: g.unicode, unicodes: g.unicodes,
      advanceWidth: g.advanceWidth, path: transform(g.path),
    }));
    for (const u of g.unicodes || []) have.add(u);
  }
  const space = src.charToGlyph(' ');
  if (!have.has(0xA0)) glyphs.push(new opentype.Glyph({ name: 'uni00A0', unicode: 0xA0, advanceWidth: space.advanceWidth, path: new opentype.Path() }));
  have.add(0xA0);

  const added = [];
  const skipped = [];
  for (const ch of ADD) {
    const cp = ch.codePointAt(0);
    if (have.has(cp)) continue;
    let made = null;
    if (SPECIAL[ch]) made = SPECIAL[ch]();
    else if (!SKIP.has(ch) && ch.normalize('NFD').length > 1) made = composeAccented(ch);
    if (!made) { skipped.push(ch); continue; }
    glyphs.push(new opentype.Glyph({
      name: `uni${cp.toString(16).toUpperCase().padStart(4, '0')}`, unicode: cp,
      advanceWidth: Math.round(made.advanceWidth), path: made.path,
    }));
    have.add(cp);
    added.push(ch);
  }

  const font = new opentype.Font({
    familyName: FAMILY,
    styleName: 'Regular',
    unitsPerEm: src.unitsPerEm,
    ascender: src.ascender,
    descender: src.descender,
    manufacturer: 'sketch-comics',
    designer: 'Michael Ciuffo (Humor Sans); accented glyphs composed by Hannes Ebner',
    copyright: 'Copyright (c) 2009, Michael Ciuffo, with Reserved Font Name Humor-Sans. Copyright (c) 2026, Hannes Ebner.',
    license: 'This Font Software is licensed under the SIL Open Font License, Version 1.1.',
    licenseURL: 'https://openfontlicense.org',
    version: '1.000',
    description: 'Modified Version of Humor Sans with accented Latin letters. Does not use the Reserved Font Name.',
    glyphs,
  });
  return { font, added, skipped };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { font, added, skipped } = buildFont();
  writeFileSync(OUTPUT, Buffer.from(font.toArrayBuffer()));
  console.log(`wrote ${OUTPUT}: ${font.glyphs.length} glyphs, ${added.length} added`);
  if (skipped.length) console.log(`not drawable from source strokes: ${skipped.join(' ')}`);
}
