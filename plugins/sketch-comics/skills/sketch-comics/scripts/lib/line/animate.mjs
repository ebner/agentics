// Output for single-line animations: an animated SVG (one path whose shape changes every
// frame, SMIL, pure vector), a storyboard of key frames (static SVG), and MP4/GIF video made
// by stepping the animated SVG in Chromium and piping the frames to ffmpeg.
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { frameAt, storyboardTimes } from './timeline.mjs';
import { toPathD } from './geom.mjs';
import { textPolylines, measureLine, LINE_FONT_CREDIT } from './glyphs.mjs';
import { launch } from '../export.mjs';

const esc = (s) => String(s).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const COLOR = /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/;

export function checkColor(c, what) {
  if (typeof c !== 'string' || !COLOR.test(c)) throw new Error(`${what} must be a CSS colour such as "#2f6fb0" or "teal", got ${JSON.stringify(c)}`);
  return c;
}

// An empty path value would make browsers drop the whole SMIL animation, so an empty frame
// gets an invisible point outside the canvas instead.
const frameD = (f) => f.polylines.map((p) => toPathD(p.pts, p.smooth)).join('') || 'M-99 -99';

function usesLettering(tl) {
  return tl.scenes.some((s) => s.actions.some((a) => a.do === 'write' || a.do === 'emote'));
}

/** The animated SVG. Returns { svg, frames, bytes }. */
export function animatedSvg(tl, { loop = true } = {}) {
  checkColor(tl.lineColor, '"lineColor"');
  const n = Math.max(1, Math.round(tl.total * tl.fps));
  const ds = [], bgs = [];
  for (let i = 0; i < n; i++) {
    const f = frameAt(tl, (i + 0.5) / tl.fps);
    ds.push(frameD(f));
    bgs.push(checkColor(f.background, 'background colour'));
  }
  // Viewers that do not run SMIL show the d attribute: use the middle storyboard frame.
  const picks = storyboardTimes(tl);
  const still = frameAt(tl, picks[Math.floor(picks.length / 2)].t);
  const timing = `dur="${(n / tl.fps).toFixed(3)}s" calcMode="discrete" ${loop ? 'repeatCount="indefinite"' : 'fill="freeze"'}`;
  const bgAnim = new Set(bgs).size > 1 ? `<animate attributeName="fill" ${timing} values="${bgs.join(';')}"/>` : '';
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${tl.W}" height="${tl.H}" viewBox="0 0 ${tl.W} ${tl.H}" role="img">`,
    `<title>${esc(tl.altText ?? tl.title ?? 'Single-line animation')}</title>`,
    usesLettering(tl) ? `<metadata>${esc(LINE_FONT_CREDIT)}</metadata>` : '',
    `<rect width="${tl.W}" height="${tl.H}" fill="${still.background}">${bgAnim}</rect>`,
    `<path d="${frameD(still)}" fill="none" stroke="${tl.lineColor}" stroke-width="${tl.lineWidth}" stroke-linecap="round" stroke-linejoin="round">`,
    `<animate attributeName="d" ${timing} values="${ds.join(';')}"/>`,
    '</path>',
    '</svg>',
  ].filter(Boolean).join('\n');
  return { svg, frames: n, bytes: Buffer.byteLength(svg) };
}

/** Wraps text to a width using the single-line font's metrics. */
function wrapLine(text, size, width) {
  const out = [];
  let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const cand = line ? `${line} ${word}` : word;
    if (measureLine(cand, size) <= width || !line) line = cand; else { out.push(line); line = word; }
  }
  if (line) out.push(line);
  return out;
}

/** A static storyboard: key frames in a grid with optional captions. */
export function storyboardSvg(tl, { columns, panelWidth = 300 } = {}) {
  const picks = storyboardTimes(tl);
  const cols = columns ?? Math.min(4, picks.length);
  const k = panelWidth / tl.W, ph = tl.H * k, gap = 16, margin = 14, capSize = 13;
  const caps = picks.map((p) => (p.caption ? wrapLine(p.caption, capSize, panelWidth - 8) : []));
  const capH = Math.max(0, ...caps.map((c) => c.length)) * capSize * 1.35 + (caps.some((c) => c.length) ? 10 : 0);
  const rows = Math.ceil(picks.length / cols);
  const titleH = tl.title ? 40 : 0;
  const W = margin * 2 + cols * panelWidth + (cols - 1) * gap;
  const H = margin * 2 + titleH + rows * (ph + capH) + (rows - 1) * gap;
  const ink = (pls, w = 1.6) => `<path d="${pls.map((pl) => toPathD(pl, false)).join('')}" fill="none" stroke="#222" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const parts = [`<rect width="${W}" height="${H}" fill="#fff"/>`];
  if (tl.title) parts.push(ink(textPolylines(tl.title, W / 2, margin + 26, 26, 'middle'), 2));
  picks.forEach((p, i) => {
    const f = frameAt(tl, p.t);
    const x = margin + (i % cols) * (panelWidth + gap), y = margin + titleH + Math.floor(i / cols) * (ph + capH + gap);
    // A nested <svg> clips the frame to its panel (a hand reaching in from outside stays inside).
    parts.push(`<svg x="${x}" y="${y}" width="${panelWidth}" height="${ph.toFixed(2)}" viewBox="0 0 ${tl.W} ${tl.H}"><rect width="${tl.W}" height="${tl.H}" fill="${checkColor(f.background, 'background colour')}"/><path d="${frameD(f)}" fill="none" stroke="${tl.lineColor}" stroke-width="${tl.lineWidth}" stroke-linecap="round" stroke-linejoin="round"/></svg>`);
    caps[i].forEach((ln, j) => parts.push(ink(textPolylines(ln, x + 4, y + ph + 8 + capSize * (j + 1) * 1.2, capSize, 'start'), 1.3)));
  });
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img">`,
    `<title>${esc(`Storyboard: ${tl.altText ?? tl.title ?? 'single-line animation'}`)}</title>`,
    `<metadata>${esc(LINE_FONT_CREDIT)}</metadata>`,
    ...parts, '</svg>',
  ].join('\n');
  return { svg, panels: picks.length };
}

export function ffmpegAvailable() {
  return spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
}

/**
 * Steps the animated SVG through every frame in Chromium and encodes MP4 and/or GIF with
 * ffmpeg. The video therefore shows exactly what the SVG shows.
 */
export async function exportVideo(svgPath, { mp4, gif, fps, gifFps = 12, gifWidth = 640 }) {
  if (!ffmpegAvailable()) {
    const e = new Error('ffmpeg is not installed, so MP4/GIF export is unavailable (the animated SVG and the storyboard still work)');
    e.code = 'NO_FFMPEG';
    throw e;
  }
  const svg = readFileSync(svgPath, 'utf8');
  const [, W, H] = svg.match(/<svg[^>]*\swidth="(\d+)"[^>]*\sheight="(\d+)"/).map(Number);
  const dur = Number(svg.match(/<animate attributeName="d" dur="([\d.]+)s"/)[1]);
  const n = Math.round(dur * fps);
  // Start the browser first: if it is missing, no encoder has been started that could hang.
  const browser = await launch();
  const encoders = [];
  let failed = null;
  const run = (args) => {
    const p = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-i', '-', ...args], { stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.stdin.on('error', () => {}); // a dying ffmpeg closes its stdin; the exit code reports why
    const done = new Promise((res) => p.on('close', (code) => {
      if (code !== 0 && !failed) failed = new Error(`ffmpeg failed: ${err.trim() || `exit status ${code}`}`);
      res();
    }));
    encoders.push({ p, done });
  };
  try {
    // Even dimensions for H.264.
    if (mp4) run(['-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart', mp4]);
    if (gif) run(['-vf', `fps=${gifFps},scale='min(${gifWidth},iw)':-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=16[p];[b][p]paletteuse=dither=none`, gif]);
    const page = await browser.newPage({ viewport: { width: W, height: H } });
    await page.setContent(`<!doctype html><html><body style="margin:0">${svg}</body></html>`);
    await page.evaluate(() => document.querySelector('svg').pauseAnimations());
    for (let i = 0; i < n && !failed; i++) {
      await page.evaluate((t) => document.querySelector('svg').setCurrentTime(t), (i + 0.5) / fps);
      const png = await page.screenshot({ type: 'png' });
      await Promise.all(encoders.map(({ p }) => new Promise((res) => {
        if (p.exitCode != null || p.stdin.destroyed) return res();
        if (p.stdin.write(png)) res(); else { p.stdin.once('drain', res); p.once('close', res); }
      })));
    }
  } finally {
    for (const { p } of encoders) p.stdin.end();
    await browser.close();
  }
  await Promise.all(encoders.map((e) => e.done));
  if (failed) throw failed;
  return { frames: n, mp4, gif };
}

