// PNG and PDF export through headless Chromium (playwright-core). Chromium is not part of
// the npm install: `run.sh install-browser` downloads it once. An installed Google Chrome is
// used as a fallback.
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync } from 'node:fs';

export const NO_BROWSER = 'No Chromium available for PNG/PDF export. Run the skill\'s "install-browser" command once (downloads Chromium, about 170 MB), or install Google Chrome.';

export async function launch() {
  const errors = [];
  for (const opts of [{}, { channel: 'chrome' }]) {
    try { return await chromium.launch(opts); } catch (e) { errors.push(e.message.split('\n')[0]); }
  }
  const err = new Error(`${NO_BROWSER}\n  ${errors.join('\n  ')}`);
  err.code = 'NO_BROWSER';
  throw err;
}

export async function browserAvailable() {
  try { const b = await launch(); await b.close(); return true; } catch { return false; }
}

function svgSize(svg) {
  const m = svg.match(/<svg[^>]*\swidth="([\d.]+)"[^>]*\sheight="([\d.]+)"/);
  if (!m) throw new Error('SVG has no width/height attributes');
  return { width: Math.ceil(+m[1]), height: Math.ceil(+m[2]) };
}

/** Rasterises an SVG file. `scale` multiplies the pixel size (2 = retina-sharp). */
export async function svgToPng(svgPath, pngPath, { scale = 2 } = {}) {
  const svg = readFileSync(svgPath, 'utf8');
  const { width, height } = svgSize(svg);
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
    await page.setContent(`<!doctype html><html><body style="margin:0">${svg}</body></html>`);
    await page.evaluate(() => document.fonts.ready);
    const png = await page.locator('svg').first().screenshot({ omitBackground: true });
    writeFileSync(pngPath, png);
  } finally { await browser.close(); }
  return { path: pngPath, width: width * scale, height: height * scale };
}

/** One-page PDF the size of the SVG, vectors and text kept as vectors. */
export async function svgToPdf(svgPath, pdfPath) {
  const svg = readFileSync(svgPath, 'utf8');
  const { width, height } = svgSize(svg);
  const browser = await launch();
  try {
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><html><head><style>@page{size:${width}px ${height}px;margin:0}body{margin:0}</style></head><body>${svg}</body></html>`);
    await page.evaluate(() => document.fonts.ready);
    await page.pdf({ path: pdfPath, width: `${width}px`, height: `${height}px`, printBackground: true, pageRanges: '1' });
  } finally { await browser.close(); }
  return { path: pdfPath };
}

/** A4 PDF of a self-contained HTML document (the long-form story). */
export async function htmlToPdf(htmlPath, pdfPath) {
  const html = readFileSync(htmlPath, 'utf8');
  const browser = await launch();
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.pdf({ path: pdfPath, format: 'A4', margin: { top: '18mm', bottom: '18mm', left: '16mm', right: '16mm' }, printBackground: true });
  } finally { await browser.close(); }
  return { path: pdfPath };
}
