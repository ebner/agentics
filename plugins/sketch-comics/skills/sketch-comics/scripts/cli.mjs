#!/usr/bin/env node
// sketch-comics command line. Prints one JSON object on stdout describing what was written
// (paths, warnings); errors go to stderr with exit status 1.
//
//   render <scene.json> [-o out.svg] [--png [file]] [--pdf [file]] [--scale N] [--outline-text] [--cast file]
//   check  <scene.json> [--cast file]
//   story  <story.md> [-o outdir] [--pdf] [--cast file]
//   export <file.svg|file.html> [--png [file]] [--pdf [file]] [--scale N]
//   install-browser
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, extname, resolve, join, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { renderScene } from './lib/scene.mjs';
import { renderStory } from './lib/story.mjs';
import { findCastFile, loadCast } from './lib/cast.mjs';

const ALLOWED = {
  render: ['out', 'png', 'pdf', 'scale', 'cast', 'outline'],
  check: ['cast'],
  story: ['out', 'pdf', 'cast'],
  export: ['png', 'pdf', 'scale'],
  'install-browser': [],
};

function readJson(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch (e) { throw new Error(`${path}: ${e.message}`); }
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-o' || a === '--out') args.out = argv[++i];
    else if (a === '--png' || a === '--pdf') {
      const next = argv[i + 1];
      args[a.slice(2)] = next && !next.startsWith('-') && extname(next).toLowerCase() === `.${a.slice(2)}` ? argv[++i] : true;
    } else if (a === '--scale') args.scale = Number(argv[++i]);
    else if (a === '--cast') args.cast = argv[++i];
    else if (a === '--outline-text') args.outline = true;
    else if (a.startsWith('-')) throw new Error(`unknown option ${a}`);
    else args._.push(a);
  }
  return args;
}

function castFor(args, sceneDir, sceneCast) {
  const path = args.cast ? resolve(args.cast) : sceneCast ? resolve(sceneDir, sceneCast) : findCastFile(sceneDir);
  if (!path) return { cast: null, warnings: [] };
  const { cast, warnings } = loadCast(path);
  return { cast, warnings, path };
}

const swapExt = (p, ext) => join(dirname(p), `${basename(p, extname(p))}.${ext}`);

async function exportFile(src, args, result) {
  const { svgToPng, svgToPdf, htmlToPdf } = await import('./lib/export.mjs');
  const isHtml = extname(src).toLowerCase() === '.html';
  if (args.png) {
    if (isHtml) throw new Error('PNG export takes an SVG file');
    result.png = (await svgToPng(src, args.png === true ? swapExt(src, 'png') : resolve(args.png), { scale: args.scale || 2 })).path;
  }
  if (args.pdf) {
    const out = args.pdf === true ? swapExt(src, 'pdf') : resolve(args.pdf);
    result.pdf = (isHtml ? await htmlToPdf(src, out) : await svgToPdf(src, out)).path;
  }
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  if (ALLOWED[cmd]) {
    for (const k of Object.keys(args)) if (k !== '_' && !ALLOWED[cmd].includes(k)) throw new Error(`${cmd} does not take --${k === 'out' ? 'out/-o' : k === 'outline' ? 'outline-text' : k}`);
    const max = cmd === 'install-browser' ? 0 : 1;
    if (args._.length > max) throw new Error(`${cmd}: unexpected argument "${args._[max]}" (a file name after --png or --pdf must end in .png or .pdf)`);
  }
  const result = {};

  if (cmd === 'render' || cmd === 'check') {
    const scenePath = resolve(args._[0] ?? '');
    if (!args._[0]) throw new Error(`usage: ${cmd} <scene.json>`);
    const scene = readJson(scenePath);
    const c = castFor(args, dirname(scenePath), scene && typeof scene === 'object' ? scene.cast : undefined);
    const r = await renderScene(scene, { cast: c.cast, outline: args.outline });
    result.warnings = [...c.warnings, ...r.warnings];
    if (c.path) result.cast = c.path;
    result.size = { width: r.width, height: r.height };
    if (cmd === 'render') {
      const out = resolve(args.out ?? swapExt(scenePath, 'svg'));
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, r.svg);
      result.svg = out;
      try {
        await exportFile(out, args, result);
      } catch (e) {
        // The SVG is written; report the failed export instead of hiding the render result.
        if (e.code !== 'NO_BROWSER') throw e;
        result.exportError = e.message.split('\n')[0];
      }
    }
  } else if (cmd === 'story') {
    const storyPath = resolve(args._[0] ?? '');
    if (!args._[0]) throw new Error('usage: story <story.md> [-o outdir]');
    const c = castFor(args, dirname(storyPath));
    const outDir = resolve(args.out ?? join(dirname(storyPath), `${basename(storyPath, extname(storyPath))}-out`));
    const r = await renderStory(storyPath, outDir, { cast: c.cast });
    Object.assign(result, r, { warnings: [...c.warnings, ...r.warnings] });
    if (args.pdf) await exportFile(r.html, { pdf: true }, result);
  } else if (cmd === 'export') {
    const src = resolve(args._[0] ?? '');
    if (!args._[0] || (!args.png && !args.pdf)) throw new Error('usage: export <file.svg|file.html> --png|--pdf');
    await exportFile(src, args, result);
  } else if (cmd === 'install-browser') {
    const require = createRequire(import.meta.url);
    const cli = join(dirname(require.resolve('playwright-core/package.json')), 'cli.js');
    const r = spawnSync(process.execPath, [cli, 'install', 'chromium'], { stdio: ['ignore', 2, 2] });
    if (r.status !== 0) throw new Error('Chromium download failed');
    result.installed = 'chromium';
  } else {
    throw new Error('usage: cli.mjs render|check|story|export|install-browser ... (see SKILL.md)');
  }
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

main().catch((e) => {
  process.stderr.write(`error: ${e.message}\n`);
  process.exit(1);
});
