// Font loading, text measurement, wrapping, subset embedding and text-to-path.
import opentype from 'opentype.js';
import subsetFont from 'subset-font';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SKILL_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FONT_FILE = join(SKILL_DIR, 'fonts', 'StickfolkSans-Regular.otf');
export const FAMILY = 'Stickfolk Sans';
export const FONT_CREDIT =
  'Lettering: Stickfolk Sans, a Modified Version of Humor Sans (c) 2009 Michael Ciuffo, SIL Open Font License 1.1';

let cache = null;
function load() {
  if (!cache) {
    const buf = readFileSync(FONT_FILE);
    cache = { buf, font: opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)) };
  }
  return cache;
}

export function measure(text, size) {
  return load().font.getAdvanceWidth(text, size, { kerning: false });
}

export function hasGlyph(ch) {
  return load().font.charToGlyphIndex(ch) > 0;
}

/** Characters in `text` that the font cannot draw (whitespace excluded). */
export function missingGlyphs(text) {
  const missing = new Set();
  for (const ch of text) if (!/\s/.test(ch) && !hasGlyph(ch)) missing.add(ch);
  return [...missing];
}

/**
 * Greedy word wrap. Explicit "\n" always breaks. A word wider than maxWidth is split
 * between characters so no line exceeds maxWidth.
 */
export function wrap(text, size, maxWidth) {
  const out = [];
  for (const para of String(text).split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(''); continue; }
    let line = '';
    for (let word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate, size) <= maxWidth) { line = candidate; continue; }
      if (line) { out.push(line); line = ''; }
      while (measure(word, size) > maxWidth && [...word].length > 1) {
        const chars = [...word];
        let n = chars.length - 1;
        while (n > 1 && measure(chars.slice(0, n).join(''), size) > maxWidth) n--;
        out.push(chars.slice(0, n).join(''));
        word = chars.slice(n).join('');
      }
      line = word;
    }
    out.push(line);
  }
  return out;
}

/** CSS @font-face rule embedding a woff2 subset that covers exactly the characters of `text`. */
export async function fontFaceCss(text) {
  const chars = [...new Set([...String(text), ' '])].join('');
  const woff2 = await subsetFont(load().buf, chars, { targetFormat: 'woff2', preserveNameIds: [0, 13, 14] });
  return `@font-face{font-family:'${FAMILY}';src:url(data:font/woff2;base64,${woff2.toString('base64')}) format('woff2');}`;
}

/** CSS @font-face rule embedding the whole font (used by the long-form HTML, which shares one copy). */
export function fullFontFaceCss() {
  return `@font-face{font-family:'${FAMILY}';src:url(data:font/otf;base64,${load().buf.toString('base64')}) format('opentype');}`;
}

/** SVG path data for `text` with its baseline at y; anchor is start, middle or end. */
export function outlineText(text, x, y, size, anchor = 'start') {
  const w = measure(text, size);
  const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
  return load().font.getPath(text, x0, y, size, { kerning: false }).toPathData(2);
}
