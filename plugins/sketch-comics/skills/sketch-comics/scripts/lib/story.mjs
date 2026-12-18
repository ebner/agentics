// Long-form stories: a Markdown file whose ```sketch fenced blocks hold scene specs.
// Produces (1) Markdown + one SVG file per sketch and (2) one self-contained HTML file.
import { marked } from 'marked';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { renderScene } from './scene.mjs';
import { fullFontFaceCss, FAMILY, FONT_CREDIT } from './font.mjs';

const BLOCK = /^```sketch[^\n]*\n([\s\S]*?)^```[ \t]*$/gm;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function parseStory(markdown, baseDir) {
  const sketches = [];
  const body = markdown.replace(BLOCK, (_, json) => {
    const n = sketches.length + 1;
    let spec;
    try { spec = JSON.parse(json); } catch (e) { throw new Error(`sketch block ${n}: invalid JSON: ${e.message}`); }
    if (spec.src) {
      const { src, ...overrides } = spec;
      const file = resolve(baseDir, src);
      try { spec = { ...JSON.parse(readFileSync(file, 'utf8')), ...overrides }; } catch (e) { throw new Error(`sketch block ${n}: ${file}: ${e.message}`); }
    }
    const name = String(spec.name ?? `sketch-${String(n).padStart(2, '0')}`).replace(/[^\w.-]+/g, '-');
    sketches.push({ name, spec });
    return `\n<!--sketch:${sketches.length - 1}-->\n`;
  });
  if (!sketches.length) throw new Error('the story has no ```sketch blocks');
  return { body, sketches };
}

export async function renderStory(storyPath, outDir, { cast } = {}) {
  const md = readFileSync(storyPath, 'utf8');
  const stem = basename(storyPath, extname(storyPath));
  const { body, sketches } = parseStory(md, dirname(resolve(storyPath)));
  if (resolve(outDir, `${stem}.md`) === resolve(storyPath)) {
    throw new Error('the output folder is the story\'s own folder, so the rendered Markdown would overwrite the story; choose another output folder');
  }
  mkdirSync(join(outDir, 'images'), { recursive: true });

  const warnings = [];
  const files = [];
  const inline = [];
  const used = new Set();
  for (const s of sketches) {
    if (used.has(s.name)) throw new Error(`two sketches are named "${s.name}"`);
    used.add(s.name);
    const standalone = await renderScene(s.spec, { cast });
    const svgPath = join(outDir, 'images', `${s.name}.svg`);
    writeFileSync(svgPath, standalone.svg);
    files.push(svgPath);
    warnings.push(...standalone.warnings.map((w) => `${s.name}: ${w}`));
    const shared = await renderScene(s.spec, { cast, embedFont: false });
    inline.push({ ...s, svg: shared.svg, alt: s.spec.altText ?? s.spec.title ?? s.name });
  }

  const mdOut = body.replace(/\n<!--sketch:(\d+)-->\n/g, (_, i) => {
    const s = inline[+i];
    return `\n![${s.alt.replace(/[[\]]/g, '')}](images/${s.name}.svg)\n`;
  });
  const mdPath = join(outDir, `${stem}.md`);
  writeFileSync(mdPath, mdOut);

  const title = (md.match(/^#\s+(.+)$/m) ?? [null, stem])[1].trim();
  const htmlBody = marked.parse(body).replace(/<!--sketch:(\d+)-->/g, (_, i) => `<figure class="sketch">${inline[+i].svg}</figure>`);
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
${fullFontFaceCss()}
body{max-width:46rem;margin:2.5rem auto;padding:0 1.25rem;font:1.05rem/1.6 Georgia,'Iowan Old Style',serif;color:#111;background:#fff}
h1,h2,h3{font-family:'${FAMILY}',sans-serif;font-weight:normal;line-height:1.25}
figure.sketch{margin:1.75rem 0;text-align:center}
figure.sketch svg{max-width:100%;height:auto}
footer{margin-top:3rem;font-size:.8rem;color:#666}
@media print{figure.sketch{break-inside:avoid}}
</style></head>
<body>
${htmlBody}
<footer>${esc(FONT_CREDIT)}</footer>
</body></html>
`;
  const htmlPath = join(outDir, `${stem}.html`);
  writeFileSync(htmlPath, html);
  return { markdown: mdPath, html: htmlPath, images: files, warnings };
}
