// Single-stroke lettering from Relief SingleLine (SIL OFL 1.1). Each glyph is an open path,
// so text can be "written" by the animated line instead of appearing as filled outlines.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import svgpath from 'svgpath';
import { pointsOnPath } from 'points-on-path';
import { SKILL_DIR } from '../font.mjs';

export const LINE_FONT_FILE = join(SKILL_DIR, 'fonts', 'relief-singleline', 'ReliefSingleLineSVG-Regular.svg');
export const LINE_FONT_CREDIT = 'Lettering: Relief SingleLine, Copyright 2022 The Relief SingleLine Project Authors, SIL Open Font License 1.1';

const decode = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;/g, "'");

let font = null;
function load() {
  if (font) return font;
  const svg = readFileSync(LINE_FONT_FILE, 'utf8');
  const upm = Number(svg.match(/units-per-em="(\d+)"/)[1]);
  const defaultAdv = Number(svg.match(/<font[^>]*horiz-adv-x="(\d+)"/)?.[1] ?? 500);
  const glyphs = new Map();
  for (const m of svg.matchAll(/<glyph\b([^>]*?)\/?>/g)) {
    const attrs = m[1];
    const uni = attrs.match(/unicode="([^"]*)"/);
    if (!uni) continue;
    const ch = decode(uni[1]);
    if ([...ch].length !== 1 || glyphs.has(ch)) continue; // ligatures are not used
    const adv = Number(attrs.match(/horiz-adv-x="([\d.]+)"/)?.[1] ?? defaultAdv);
    const d = attrs.match(/\sd="([^"]*)"/)?.[1] ?? '';
    glyphs.set(ch, { adv, d });
  }
  font = { upm, glyphs };
  return font;
}

export function lineGlyphMissing(text) {
  const { glyphs } = load();
  return [...new Set([...String(text)].filter((c) => !/\s/.test(c) && !glyphs.has(c)))];
}

export function measureLine(text, size) {
  const { upm, glyphs } = load();
  let w = 0;
  for (const ch of String(text)) w += (glyphs.get(ch)?.adv ?? glyphs.get(' ')?.adv ?? upm / 3);
  return (w * size) / upm;
}

/**
 * Polylines for one line of text with its baseline at y. anchor: start, middle, end.
 * Glyph paths are in font units with y pointing up; they are flipped and scaled here.
 */
export function textPolylines(text, x, y, size, anchor = 'start') {
  const { upm, glyphs } = load();
  const k = size / upm;
  let pen = anchor === 'middle' ? x - measureLine(text, size) / 2 : anchor === 'end' ? x - measureLine(text, size) : x;
  const out = [];
  for (const ch of String(text)) {
    const g = glyphs.get(ch) ?? glyphs.get(' ');
    if (g?.d) {
      const d = svgpath(g.d).scale(k, -k).translate(pen, y).abs().toString();
      for (const pl of pointsOnPath(d, 0.3, 0.6)) if (pl.length > 1) out.push(pl);
    }
    pen += (g?.adv ?? upm / 3) * k;
  }
  return out;
}
