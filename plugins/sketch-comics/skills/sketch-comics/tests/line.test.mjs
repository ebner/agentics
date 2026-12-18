import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { XMLValidator } from 'fast-xml-parser';
import { compileTimeline, frameAt, storyboardTimes } from '../scripts/lib/line/timeline.mjs';
import { animatedSvg, storyboardSvg, ffmpegAvailable } from '../scripts/lib/line/animate.mjs';
import { textPolylines, lineGlyphMissing } from '../scripts/lib/line/glyphs.mjs';
import { characterOutline } from '../scripts/lib/line/characters.mjs';
import { loadCast } from '../scripts/lib/cast.mjs';
import { browserAvailable } from '../scripts/lib/export.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..', 'scripts', 'cli.mjs');
const EXAMPLES = join(HERE, '..', '..', 'line-stories', 'examples');

const scene = (actions, actors = { a: { x: 100 } }, extra = {}) => ({ scenes: [{ actors, actions, ...extra }] });
const ys = (pl) => pl.pts.map((p) => p[1]);
const actorPoly = (f) => f.polylines.find((p) => p.smooth && p.pts.length > 40);

test('the same timeline renders the same animated SVG; the seed varies the scribble', () => {
  const tl = (seed) => compileTimeline({ seed, ...scene([{ do: 'say', actor: 'a', words: 3 }]) });
  assert.equal(animatedSvg(tl(1)).svg, animatedSvg(tl(1)).svg);
  assert.notEqual(animatedSvg(tl(1)).svg, animatedSvg(tl(2)).svg);
});

test('the animated SVG is well-formed and has one value per frame', () => {
  const tl = compileTimeline(scene([{ do: 'walk', actor: 'a', to: 260 }]));
  const { svg, frames } = animatedSvg(tl);
  assert.equal(XMLValidator.validate(svg), true);
  assert.equal(frames, Math.round(tl.total * tl.fps));
  const values = svg.match(/<animate attributeName="d"[^>]*values="([^"]*)"/)[1].split(';');
  assert.equal(values.length, frames);
  assert.match(svg, /calcMode="discrete" repeatCount="indefinite"/);
});

test('actions run in order; "with": "previous" starts together; walk time follows distance', () => {
  const tl = compileTimeline(scene([
    { do: 'walk', actor: 'a', to: 260 },
    { do: 'gap', from: 400, to: 480, with: 'previous' },
    { do: 'wait', dur: 2 },
  ]));
  const [walk, gap, wait] = tl.scenes[0].actions;
  assert.equal(walk.dur, 2); // 160 px at 80 px/s
  assert.equal(gap.start, walk.start);
  assert.equal(wait.start, walk.end);
});

test('a rising actor grows out of the flat line', () => {
  const tl = compileTimeline(scene([{ do: 'rise', actor: 'a', dur: 1 }]));
  const ground = tl.scenes[0].ground;
  const start = actorPoly(frameAt(tl, 0.001));
  assert.ok(Math.min(...ys(start)) > ground - 2, 'at the start the outline lies on the ground');
  const end = actorPoly(frameAt(tl, 1.2));
  assert.ok(ground - Math.min(...ys(end)) > 110, `risen actor is ${ground - Math.min(...ys(end))} px tall`);
});

test('an open gap leaves no ground inside it', () => {
  const tl = compileTimeline(scene([{ do: 'gap', from: 300, to: 420, dur: 0.5 }]));
  const f = frameAt(tl, 1);
  const G = tl.scenes[0].ground;
  const groundPts = f.polylines.filter((p) => p.pts.every((q) => Math.abs(q[1] - G) < 0.01)).flatMap((p) => p.pts);
  assert.ok(groundPts.length > 0);
  assert.ok(groundPts.every(([x]) => x <= 300.5 || x >= 419.5), 'ground drawn inside the gap');
});

test('an actor walking over a hill stands on its surface', () => {
  const tl = compileTimeline(scene([
    { do: 'morph', object: 'hill', x: 300, h: 50, dur: 0.5 },
    { do: 'walk', actor: 'a', to: 300 },
  ]));
  const f = frameAt(tl, tl.total - 0.05);
  const feet = Math.max(...ys(actorPoly(f)));
  assert.ok(Math.abs(feet - (tl.scenes[0].ground - 50)) < 3, `feet at ${feet}`);
});

test('staging warnings: an actor left over an open gap, but not one on a drawn bridge', () => {
  const over = compileTimeline(scene([{ do: 'gap', from: 60, to: 160 }]));
  assert.ok(over.warnings.some((w) => /stands where the line is open/.test(w)), over.warnings.join('\n'));
  const bridged = compileTimeline(scene([{ do: 'draw', object: 'bridge', x: 110, w: 130 }, { do: 'gap', from: 60, to: 160 }]));
  assert.deepEqual(bridged.warnings, []);
  const floating = compileTimeline(scene([{ do: 'draw', object: 'cloud', x: 110, y: 0 }, { do: 'gap', from: 60, to: 160 }]));
  assert.ok(floating.warnings.some((w) => /stands where the line is open/.test(w)), 'a cloud is not a bridge');
  const out = compileTimeline(scene([{ do: 'walk', actor: 'a', to: 900 }]));
  assert.ok(out.warnings.some((w) => /outside the frame/.test(w)));
});

test('errors name the scene, the action and the problem', () => {
  assert.throws(() => compileTimeline(scene([{ do: 'moonwalk', actor: 'a' }])), /scene 1, action 1: unknown action "moonwalk"/);
  assert.throws(() => compileTimeline(scene([{ do: 'walk', actor: 'a' }])), /needs a numeric "to"/);
  assert.throws(() => compileTimeline(scene([{ do: 'rise', actor: 'zed' }])), /no actor "zed"/);
  assert.throws(() => compileTimeline(scene([{ do: 'morph', object: 'cloud', x: 10 }])), /not a ground object/);
  assert.throws(() => compileTimeline(scene([], { a: { x: 1, hat: 'beret' } })), /hat must be one of/);
  assert.throws(() => compileTimeline(scene([{ do: 'walk', actor: 'a', to: '9" onload="x' }])), /"to" must be a number/);
  assert.throws(() => animatedSvg(compileTimeline({ background: 'red"/><script>', ...scene([]) })), /CSS colour/);
  assert.throws(() => compileTimeline({ size: [10, 10], ...scene([]) }), /"size"/);
});

test('the single-stroke font draws European letters as open strokes', () => {
  assert.deepEqual(lineGlyphMissing('Smörgåsbord, Łódź, Dvořák'), []);
  const pls = textPolylines('å', 0, 100, 40);
  assert.ok(pls.length >= 2, 'å needs the letter and its ring');
  const closed = pls.filter((p) => Math.hypot(p[0][0] - p.at(-1)[0], p[0][1] - p.at(-1)[1]) < 0.5);
  assert.ok(closed.length < pls.length, 'single-stroke glyphs are mostly open paths');
  assert.deepEqual(lineGlyphMissing('☃'), ['☃']);
});

test('characters come out facing either way and taller with a top hat', () => {
  const r = characterOutline({}, { x: 100, y: 200, facing: 1 });
  const l = characterOutline({}, { x: 100, y: 200, facing: -1 });
  assert.ok(Math.abs((r.x1 + r.x2) / 2 - 100 - (100 - (l.x1 + l.x2) / 2)) < 0.01, 'mirror image');
  const hat = characterOutline({ hat: 'top' }, { x: 100, y: 200, facing: 1 });
  assert.ok(Math.min(...hat.pts.map((p) => p[1])) < Math.min(...r.pts.map((p) => p[1])) - 20);
});

test('the storyboard prefers captioned moments, clips panels and is well-formed', () => {
  const actions = Array.from({ length: 12 }, (_, i) => ({ do: 'walk', actor: 'a', to: 100 + (i % 2) * 60, ...(i === 11 ? { caption: 'last' } : {}) }));
  const tl = compileTimeline(scene(actions));
  const picks = storyboardTimes(tl);
  assert.equal(picks.length, 8);
  assert.ok(picks.some((p) => p.caption === 'last'));
  const { svg, panels } = storyboardSvg(tl);
  assert.equal(panels, 8);
  assert.equal((svg.match(/<svg x=/g) || []).length, 8);
  assert.equal(XMLValidator.validate(svg), true);
});

test('cast entries supply the line look', () => {
  const { cast } = loadCast(join(EXAMPLES, '.sketch-comics', 'cast.json'));
  const tl = compileTimeline(scene([], { p: { who: 'pip', x: 100 } }), { cast });
  assert.equal(tl.scenes[0].actors.p.hair, 'tuft');
  assert.throws(() => compileTimeline(scene([], { p: { who: 'nobody', x: 1 } }), { cast }), /"nobody" is not in the cast/);
});

for (const file of readdirSync(EXAMPLES).filter((f) => f.endsWith('.json'))) {
  test(`example ${file} compiles without warnings`, () => {
    const { cast } = loadCast(join(EXAMPLES, '.sketch-comics', 'cast.json'));
    const tl = compileTimeline(JSON.parse(readFileSync(join(EXAMPLES, file), 'utf8')), { cast });
    assert.deepEqual(tl.warnings, []);
    assert.ok(animatedSvg(tl).bytes < 3e6);
  });
}

const canVideo = ffmpegAvailable() && (await browserAvailable());
test('animate writes SVG, storyboard, MP4 and GIF of the right length', { skip: !canVideo && 'needs ffmpeg and Chromium' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'line-anim-'));
  writeFileSync(join(dir, 't.json'), JSON.stringify({ fps: 12, ...scene([{ do: 'walk', actor: 'a', to: 180 }]) }));
  const r = spawnSync(process.execPath, [CLI, 'animate', join(dir, 't.json'), '--storyboard', '--mp4', '--gif'], { encoding: 'utf8', timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  for (const k of ['svg', 'storyboard', 'storyboardPng', 'mp4', 'gif']) assert.ok(out[k] && existsSync(out[k]), `${k} missing`);
  const probe = spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', out.mp4], { encoding: 'utf8' });
  if (probe.status === 0) assert.equal(Number(probe.stdout.trim()), out.frames);
  assert.equal(readFileSync(out.gif).toString('ascii', 0, 3), 'GIF');
});

test('an empty frame keeps the SMIL animation valid', () => {
  const tl = compileTimeline({ scenes: [{ actions: [{ do: 'wait', dur: 1 }, { do: 'draw-line' }] }] });
  const values = animatedSvg(tl).svg.match(/<animate attributeName="d"[^>]*values="([^"]*)"/)[1].split(';');
  assert.ok(values.every((v) => v.length > 0), 'no empty path value');
  assert.equal(values[0], 'M-99 -99');
});

test('a sequential action waits for every earlier action; "with" on the first action is fine', () => {
  const tl = compileTimeline(scene([
    { do: 'walk', actor: 'a', to: 260 }, // 2 s
    { do: 'gap', from: 400, to: 480, at: 0.5 },
    { do: 'emote', actor: 'a' },
  ]));
  const [walk, , emote] = tl.scenes[0].actions;
  assert.equal(emote.start, walk.end);
  assert.doesNotThrow(() => compileTimeline(scene([{ do: 'wait', with: 'previous' }])));
});

test('the drawing hand enters at a scene start, and an active hand is not taken over', () => {
  const tl = compileTimeline(scene([
    { do: 'draw', object: 'sun', x: 300, y: 150, hand: true },
    { do: 'write', text: 'Hej', x: 320, y: 80, hand: true },
  ], { a: { x: 60 } }));
  const [draw, write] = tl.scenes[0].actions;
  assert.ok(draw.handStart >= 0, 'the scene makes room for the hand to enter');
  const pencilTip = (t) => frameAt(tl, t).polylines.at(-2).pts[0];
  const entering = pencilTip(0.02);
  assert.ok(entering[0] > 500 || entering[1] < 0, `hand should start off-frame, is at ${entering}`);
  const late = pencilTip(draw.end - 0.1);
  assert.ok(late[0] > 200 && late[0] < 400 && late[1] > 40 && late[1] < 200, `pencil should be at the sun, is at ${late}`);
  assert.ok(write.handStart < draw.end, 'the hands overlap in time, which is the case under test');
});

test('flipped objects carry actors on their flipped surface', () => {
  const tl = compileTimeline(scene([
    { do: 'morph', object: 'ramp', x: 300, w: 140, h: 50, flip: true, dur: 0.3 },
    { do: 'walk', actor: 'a', to: 250 },
  ]));
  const feet = Math.max(...ys(actorPoly(frameAt(tl, tl.total - 0.05))));
  const expected = tl.scenes[0].ground - 50 * (1 - (250 - 230) / 140);
  assert.ok(Math.abs(feet - expected) < 3, `feet at ${feet}, expected about ${expected}`);
});

test('a morphed tree keeps the ground on both sides of its trunk', () => {
  const tl = compileTimeline(scene([{ do: 'morph', object: 'tree', x: 300, dur: 0.3 }], { a: { x: 60 } }));
  const G = tl.scenes[0].ground;
  const groundXs = frameAt(tl, 1).polylines.filter((p) => p.pts.every((q) => Math.abs(q[1] - G) < 0.01)).flatMap((p) => p.pts.map((q) => q[0]));
  const covers = (x) => groundXs.some((a, i, arr) => i % 2 === 0 && Math.min(a, arr[i + 1]) <= x && Math.max(a, arr[i + 1]) >= x);
  assert.ok(covers(280) && covers(320), 'ground missing beside the trunk');
});

test('malformed timelines fail with the scene named; size and length are capped', () => {
  assert.throws(() => compileTimeline({ scenes: [{ hold: '2' }] }), /scene 1: "hold" must be a number/);
  assert.throws(() => compileTimeline({ scenes: [{ actors: { a: null } }] }), /actor "a" must be an object/);
  assert.throws(() => compileTimeline({ scenes: [{ actions: {} }] }), /"actions" must be a list/);
  assert.throws(() => compileTimeline({ size: [640.5, 360], scenes: [{}] }), /whole numbers/);
  assert.throws(() => compileTimeline(scene([{ do: 'wait', dur: 100000 }])), /longer than 600 seconds/);
  assert.throws(() => compileTimeline(scene([{ do: 'say', actor: 'a', words: 20000 }])), /"words" must be from 1 to 12/);
});

test('series names are kept out of titles, captions and written text; plain Italian only warns', () => {
  assert.throws(() => compileTimeline({ title: 'A Cavandoli tribute', ...scene([]) }), /names the series/);
  assert.throws(() => compileTimeline(scene([{ do: 'write', text: 'Cavandoli', x: 1, y: 50 }])), /names the series/);
  assert.throws(() => compileTimeline(scene([{ do: 'wait', caption: 'like mr linea' }])), /names the series/);
  const italian = compileTimeline(scene([{ do: 'write', text: 'La linea finisce', x: 320, y: 80 }]));
  assert.ok(italian.warnings.some((w) => /also the series' title/.test(w)));
});

test('a storyboard moment at a scene start shows that scene', () => {
  const tl = compileTimeline({ scenes: [
    { background: '#ff0000', actions: [{ do: 'wait', dur: 1 }] },
    { background: '#00ff00', actions: [{ do: 'background', color: '#0000ff', storyboard: true }] },
  ] });
  const [pick] = storyboardTimes(tl);
  assert.ok(pick.t >= tl.scenes[1].start, `picked t=${pick.t}, scene 2 starts at ${tl.scenes[1].start}`);
  assert.equal(frameAt(tl, pick.t).background, '#0000ff');
});

test('an actor with no hair, hat or nose gets a tuft', () => {
  const tl = compileTimeline(scene([]));
  assert.equal(tl.scenes[0].actors.a.hair, 'tuft');
  assert.equal(compileTimeline(scene([], { a: { x: 1, hair: 'none', nose: 'button' } })).scenes[0].actors.a.hair, 'none');
});

test('without ffmpeg, animate still writes the SVG and reports the missing export', () => {
  const dir = mkdtempSync(join(tmpdir(), 'line-noff-'));
  writeFileSync(join(dir, 't.json'), JSON.stringify(scene([{ do: 'wait', dur: 0.5 }])));
  const r = spawnSync(process.execPath, [CLI, 'animate', join(dir, 't.json'), '--mp4'], { encoding: 'utf8', env: { ...process.env, PATH: '/nonexistent' }, timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.ok(existsSync(out.svg));
  assert.match(out.exportError, /ffmpeg is not installed/);
});

test('video output goes into a folder that does not exist yet', { skip: !canVideo && 'needs ffmpeg and Chromium' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'line-dir-'));
  writeFileSync(join(dir, 't.json'), JSON.stringify({ fps: 6, ...scene([{ do: 'wait', dur: 0.5 }]) }));
  const target = join(dir, 'new', 'deeper', 'x.mp4');
  const r = spawnSync(process.execPath, [CLI, 'animate', join(dir, 't.json'), '--mp4', target], { encoding: 'utf8', timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(target));
});

test('ids are checked by kind: erase a morph is refused with a pointer to unmorph', () => {
  assert.throws(() => compileTimeline(scene([{ do: 'morph', object: 'hill', x: 300, id: 'h' }, { do: 'erase', id: 'h' }])), /"h" is a morph; use "unmorph"/);
  assert.throws(() => compileTimeline(scene([{ do: 'close', id: 'nope' }])), /no gap, object or text with id "nope"/);
  assert.doesNotThrow(() => compileTimeline(scene([{ do: 'draw', object: 'sun', x: 300, y: 150, id: 's' }, { do: 'erase', id: 's' }])));
});

test('the steps line matches its walking surface on both sides', async () => {
  const { shapePolyline, shapeSurface } = await import('../scripts/lib/line/shapes.mjs');
  const { pts } = shapePolyline('steps', { x: 0, y: 0, w: 200, h: 60 });
  // The line's height at x: the highest horizontal tread covering x.
  const lineHeight = (x) => Math.max(0, ...pts.slice(1).map((p, i) => [pts[i], p])
    .filter(([a, b]) => a[1] === b[1] && Math.min(a[0], b[0]) < x && Math.max(a[0], b[0]) > x).map(([a]) => -a[1]));
  for (const x of [-90, -60, -35, 0, 35, 60, 90]) assert.equal(lineHeight(x), shapeSurface('steps', x, 200, 60), `x = ${x}`);
});

test('the line opening under an actor that then falls is not a staging problem', () => {
  const gapFall = compileTimeline(scene([{ do: 'gap', from: 50, to: 150 }, { do: 'fall', actor: 'a' }]));
  assert.deepEqual(gapFall.warnings, []);
  const stays = compileTimeline(scene([{ do: 'gap', from: 50, to: 150 }, { do: 'wait' }]));
  assert.ok(stays.warnings.length > 0);
});

test('negative times and a zero speed are refused', () => {
  assert.throws(() => compileTimeline({ scenes: [{ hold: -5 }] }), /"hold" must not be negative/);
  assert.throws(() => compileTimeline(scene([{ do: 'wait', at: -5 }])), /"at" must not be negative/);
  assert.throws(() => compileTimeline(scene([{ do: 'walk', actor: 'a', to: 200, speed: 0 }])), /"speed" must be greater than 0/);
});

test('a failing ffmpeg is reported as exportError and leaves no half-written video', { skip: !(await browserAvailable()) && 'needs Chromium' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'line-badff-'));
  const bin = join(dir, 'bin');
  spawnSync('mkdir', [bin]);
  // A stand-in ffmpeg that answers -version but fails to encode.
  writeFileSync(join(bin, 'ffmpeg'), '#!/bin/sh\n[ "$1" = "-version" ] && exit 0\ncat >/dev/null; echo "encoder exploded" >&2; exit 1\n', { mode: 0o755 });
  writeFileSync(join(dir, 't.json'), JSON.stringify({ fps: 6, ...scene([{ do: 'wait', dur: 0.5 }]) }));
  const r = spawnSync(process.execPath, [CLI, 'animate', join(dir, 't.json'), '--mp4'], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` }, timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.match(out.exportError, /ffmpeg failed: encoder exploded/);
  assert.ok(existsSync(out.svg));
  assert.ok(!existsSync(join(dir, 't.mp4')));
});
