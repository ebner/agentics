// Timeline spec (JSON) -> frames. A timeline is a list of scenes; each scene has a ground
// line, original line characters ("actors") and a list of actions. Actions run one after the
// other unless an action says "with": "previous" (start together with the action before it)
// or gives "at" (seconds from the scene start). frameAt(t) returns every polyline visible at
// time t; everything is drawn with the same single line.
import { clamp, ease, lerp, partial } from './geom.mjs';
import { characterOutline, BODIES, HAIRS, HATS, NOSES, ARM_POSES } from './characters.mjs';
import { SHAPES, SHAPE_NAMES, shapePolyline, shapeSurface } from './shapes.mjs';
import { handPolylines, scribbleBubble, emotePolylines } from './extras.mjs';
import { textPolylines, lineGlyphMissing } from './glyphs.mjs';

const DEFAULT_DUR = {
  'draw-line': 1.2, rise: 1, sink: 1, turn: 0.3, jump: 0.9, fall: 1.2, climb: 1.5, pose: 0.4,
  say: 2.4, emote: 1.5, gap: 0.6, close: 0.6, end: 0.8, morph: 1, unmorph: 0.8, draw: 1.8, erase: 1,
  write: null, wait: 1, background: 0, walk: null, run: null,
};
export const ACTION_NAMES = Object.keys(DEFAULT_DUR);
const WALK_SPEED = 80, RUN_SPEED = 190; // px per second
const HAND_IN = 0.45; // seconds the hand takes to enter or leave

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const MAX_TOTAL = 600; // seconds; longer timelines are rejected (memory and file size)
const MAX_WORDS = 12;
// The series this style comes from: its character's and its creator's names are rejected
// in output text. Its title is also plain Italian ("the line"), so that only warns.
const SERIES_NAMES = /\b(mr\.?\s*linea|cavandoli)\b/i;
const SERIES_TITLE = /\bla\s*linea\b/i;
const titleWarn = (text, where) => (SERIES_TITLE.test(text ?? '') ? [`${where}: "la linea" is also the series' title; keep it only if the text is ordinary Italian, not a reference to the series`] : []);
const DONE = 1 - 1e-9; // progress counted as finished (float tolerance)

function fail(where, msg) { throw new Error(`${where}: ${msg}`); }

function checkActor(id, a, where) {
  const enums = { body: Object.keys(BODIES), hair: HAIRS, hat: HATS, nose: NOSES, arms: Object.keys(ARM_POSES), facing: ['left', 'right'] };
  for (const [k, v] of Object.entries(a)) {
    if (enums[k] && !enums[k].includes(v)) fail(where, `actor "${id}": ${k} must be one of ${enums[k].join(', ')}`);
    if (['x', 'scale'].includes(k) && !isNum(v)) fail(where, `actor "${id}": ${k} must be a number`);
  }
}

/** Validates a timeline and fills in defaults; returns { W, H, fps, scenes, total }. */
export function compileTimeline(input, { cast } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('timeline must be a JSON object');
  if (!Array.isArray(input.scenes) || !input.scenes.length) throw new Error('timeline needs "scenes": [ {...} ] with at least one scene');
  const [W, H] = input.size ?? [640, 360];
  if (!Number.isInteger(W) || !Number.isInteger(H) || W < 64 || H < 64 || W > 3840 || H > 2160) throw new Error('"size" must be [width, height], whole numbers between 64 and 3840 x 2160');
  const fps = input.fps ?? 24;
  if (!isNum(fps) || fps < 1 || fps > 60) throw new Error('"fps" must be a number from 1 to 60');
  for (const k of ['seed', 'lineWidth']) if (input[k] != null && !isNum(input[k])) throw new Error(`"${k}" must be a number`);
  for (const k of ['background', 'lineColor', 'title', 'altText']) if (input[k] != null && typeof input[k] !== 'string') throw new Error(`"${k}" must be text`);
  for (const k of ['title', 'altText']) if (SERIES_NAMES.test(input[k] ?? '')) throw new Error(`"${k}" names the series this style comes from; keep that name out of the output`);
  const fontWarn = (text, where) => { const m = lineGlyphMissing(text); return m.length ? [`${where}: the line font cannot draw ${m.join(' ')}`] : []; };

  let clock = 0;
  const warnings = [...(input.title ? fontWarn(input.title, 'title') : []), ...titleWarn(input.title, 'title'), ...titleWarn(input.altText, 'altText')];
  const scenes = input.scenes.map((sc, si) => {
    const where = `scene ${si + 1}`;
    if (!sc || typeof sc !== 'object' || Array.isArray(sc)) fail(where, 'must be an object');
    for (const k of ['duration', 'hold', 'ground']) if (sc[k] != null && !isNum(sc[k])) fail(where, `"${k}" must be a number`);
    for (const k of ['duration', 'hold']) if (sc[k] < 0) fail(where, `"${k}" must not be negative`);
    if (sc.actors != null && (typeof sc.actors !== 'object' || Array.isArray(sc.actors))) fail(where, '"actors" must be an object: {"<id>": {"x": ...}}');
    if (sc.actions != null && !Array.isArray(sc.actions)) fail(where, '"actions" must be a list');
    const ground = sc.ground ?? input.ground ?? Math.round(H * 0.75);
    if (!isNum(ground)) fail(where, '"ground" must be a number');
    const actors = {};
    for (const [id, a0] of Object.entries(sc.actors ?? {})) {
      if (!a0 || typeof a0 !== 'object' || Array.isArray(a0)) fail(where, `actor "${id}" must be an object with an "x"`);
      let base = {};
      if (a0.who) {
        const c = cast?.characters?.[a0.who];
        if (!c) fail(where, `actor "${id}": "who": "${a0.who}" is not in the cast${cast ? '' : ' (no cast file found)'}`);
        base = { ...(c.line ?? {}) };
        if (c.height && !base.scale) base.scale = c.height;
      }
      const a = { ...base, ...a0 };
      delete a.who;
      // A character always has a distinguishing feature; a bare head is the default only on request.
      if (a.hair == null && a.hat == null && a.nose == null) a.hair = 'tuft';
      checkActor(id, a, where);
      if (!isNum(a.x)) fail(where, `actor "${id}" needs a numeric "x"`);
      actors[id] = a;
    }
    const actions = [];
    let prev = null;
    let chainEnd = 0; // a sequential action starts when every earlier action has finished
    const ids = new Map(); // id -> what it names, so close/unmorph/erase hit the right kind
    (sc.actions ?? []).forEach((ac, ai) => {
      const aw = `${where}, action ${ai + 1} (${ac?.do})`;
      if (!ac || !ACTION_NAMES.includes(ac.do)) fail(`${where}, action ${ai + 1}`, `unknown action "${ac?.do}" (known: ${ACTION_NAMES.join(', ')})`);
      for (const [k, v] of Object.entries(ac)) {
        if (['dur', 'at', 'to', 'from', 'x', 'y', 'w', 'h', 'size', 'height', 'speed', 'words', 'lean', 'look'].includes(k) && !isNum(v)) fail(aw, `"${k}" must be a number`);
        if (['text', 'caption', 'symbol', 'color', 'id', 'actor', 'object'].includes(k) && typeof v !== 'string') fail(aw, `"${k}" must be text`);
      }
      if (ac.actor != null && !actors[ac.actor]) fail(aw, `no actor "${ac.actor}" in this scene (actors: ${Object.keys(actors).join(', ') || 'none'})`);
      const needsActor = ['rise', 'sink', 'walk', 'run', 'turn', 'jump', 'fall', 'climb', 'pose', 'say', 'emote'];
      if (needsActor.includes(ac.do) && !ac.actor) fail(aw, 'needs "actor"');
      if (['walk', 'run'].includes(ac.do) && !isNum(ac.to)) fail(aw, 'needs a numeric "to" (target x)');
      if (['morph', 'draw'].includes(ac.do)) {
        if (!SHAPES[ac.object]) fail(aw, `unknown object "${ac.object}" (known: ${SHAPE_NAMES.join(', ')})`);
        if (!isNum(ac.x)) fail(aw, 'needs a numeric "x"');
        if (ac.do === 'morph' && !SHAPES[ac.object].ground) fail(aw, `"${ac.object}" is not a ground object, so the line cannot morph into it; use "draw"`);
      }
      if (ac.do === 'gap' && !(isNum(ac.from) && isNum(ac.to) && ac.to > ac.from)) fail(aw, 'needs "from" < "to"');
      if (ac.do === 'end' && !isNum(ac.x)) fail(aw, 'needs a numeric "x" where the line ends');
      if (['close', 'unmorph', 'erase'].includes(ac.do) && !ac.id) fail(aw, 'needs the "id" of a gap, end or object');
      if (ac.at != null && ac.at < 0) fail(aw, '"at" must not be negative');
      if (ac.speed != null && !(ac.speed > 0)) fail(aw, '"speed" must be greater than 0');
      const target = { close: ['gap', 'end'], unmorph: ['morph'], erase: ['draw', 'write'] }[ac.do];
      if (target && ac.id) {
        const kind = ids.get(ac.id);
        if (!kind) fail(aw, `no gap, object or text with id "${ac.id}" before this action`);
        if (!target.includes(kind)) {
          const use = { gap: 'close', end: 'close', morph: 'unmorph', draw: 'erase', write: 'erase' }[kind];
          fail(aw, `"${ac.id}" is a ${kind}; use "${use}" for it`);
        }
      }
      if (['gap', 'end', 'morph', 'draw', 'write'].includes(ac.do) && ac.id) ids.set(ac.id, ac.do);
      if (ac.do === 'write') {
        if (typeof ac.text !== 'string' || !isNum(ac.x) || !isNum(ac.y)) fail(aw, 'needs "text", "x" and "y"');
        if (ac.text.length > 200) fail(aw, '"text" is longer than 200 characters');
        warnings.push(...fontWarn(ac.text, aw));
      }
      for (const k of ['text', 'caption']) {
        if (SERIES_NAMES.test(ac[k] ?? '')) fail(aw, `"${k}" names the series this style comes from; keep that name out of the output`);
        warnings.push(...titleWarn(ac[k], `${aw} ${k}`));
      }
      if (ac.do === 'emote') warnings.push(...fontWarn(ac.symbol ?? '?', aw));
      if (ac.caption) warnings.push(...fontWarn(ac.caption, `${aw} caption`));
      if (ac.words != null && !(ac.words >= 1 && ac.words <= MAX_WORDS)) fail(aw, `"words" must be from 1 to ${MAX_WORDS}`);
      if (ac.dur != null && !(ac.dur >= 0)) fail(aw, '"dur" must not be negative');
      if (ac.do === 'pose' && ac.arms != null && !ARM_POSES[ac.arms]) fail(aw, `arms must be one of ${Object.keys(ARM_POSES).join(', ')}`);
      if (ac.do === 'background' && typeof ac.color !== 'string') fail(aw, 'needs "color"');
      if (ac.with != null && ac.with !== 'previous') fail(aw, '"with" can only be "previous"');

      let dur = ac.dur ?? DEFAULT_DUR[ac.do];
      if (dur == null) {
        if (ac.do === 'write') dur = 0.6 + 0.09 * ac.text.length;
        else dur = 1; // walk/run: computed at schedule time from the distance
      }
      const start = ac.at ?? (ac.with === 'previous' ? (prev ? prev.start : 0) : chainEnd);
      const act = { ...ac, start, dur, idx: ai };
      // Walk/run durations depend on where the actor is when the action starts.
      if ((ac.do === 'walk' || ac.do === 'run') && ac.dur == null) {
        const from = positionBefore(actions, actors[ac.actor].x, ac.actor);
        act.dur = Math.max(0.3, Math.abs(ac.to - from) / (ac.speed ?? (ac.do === 'run' ? RUN_SPEED : WALK_SPEED)));
      }
      act.end = act.start + act.dur;
      actions.push(act);
      prev = act;
      chainEnd = Math.max(chainEnd, act.end);
    });
    // The drawing hand enters before its action and leaves after it; give it room at the start.
    const firstHand = Math.min(Infinity, ...actions.filter((a) => a.hand).map((a) => a.start));
    const lead = Math.max(0, HAND_IN - firstHand);
    for (const a of actions) {
      a.start += lead; a.end += lead;
      if (a.hand) { a.handStart = a.start - HAND_IN; a.handEnd = a.end + HAND_IN; }
    }
    const dur = Math.max(sc.duration ?? 0, ...actions.map((a) => a.handEnd ?? a.end), 0.5) + (sc.hold ?? 0.6);
    const scene = { where, index: si, seed: input.seed ?? 1, start: clock, dur, ground, actors, actions, background: sc.background ?? input.background ?? '#2f6fb0', W, H };
    clock += dur;
    if (clock > MAX_TOTAL) fail(where, `the timeline is longer than ${MAX_TOTAL} seconds`);
    warnings.push(...stagingWarnings(scene));
    return scene;
  });
  return {
    W, H, fps, scenes, total: clock, warnings,
    lineColor: input.lineColor ?? '#ffffff', lineWidth: input.lineWidth ?? 5, seed: input.seed ?? 1,
    title: input.title, altText: input.altText,
  };
}

function positionBefore(actions, x0, actor) {
  let x = x0;
  for (const a of actions) if (a.actor === actor && (a.do === 'walk' || a.do === 'run' || a.do === 'jump') && isNum(a.to)) x = a.to;
  return x;
}

/** Scene state at local time t: actors, gaps, objects, texts, bubbles, hand. */
function stateAt(scene, t) {
  const st = {
    background: scene.background, lineDraw: 1, gaps: new Map(), objects: new Map(), texts: [], bubbles: [], emotes: [], hand: null,
    actors: Object.fromEntries(Object.entries(scene.actors).map(([id, a]) => [id, {
      design: a, x: a.x, facing: a.facing === 'left' ? -1 : 1, rise: 1, lift: 0, swing: 0,
      arms: a.arms ?? 'down', lean: 0, look: 0, squash: 0, visible: true, walking: false,
    }])),
  };
  // An actor starts risen unless the scene makes it rise (or "risen": false says otherwise).
  for (const [id, a] of Object.entries(st.actors)) {
    const rises = scene.actions.some((ac) => ac.do === 'rise' && ac.actor === id);
    const r = scene.actors[id].risen;
    a.rise = r === true ? 1 : r === false ? 0 : rises ? 0 : 1;
  }
  if (scene.actions.some((a) => a.do === 'draw-line')) st.lineDraw = 0;

  for (const ac of [...scene.actions].sort((a, b) => a.start - b.start || a.idx - b.idx)) {
    if (t < (ac.handStart ?? ac.start)) continue;
    const raw = ac.dur > 0 ? clamp((t - ac.start) / ac.dur) : 1;
    const p = ease(raw);
    const A = ac.actor ? st.actors[ac.actor] : null;
    const active = t >= ac.start && t < ac.end;
    switch (ac.do) {
      case 'draw-line': st.lineDraw = raw; break;
      case 'rise': A.rise = p; break;
      case 'sink': A.rise = 1 - p; break;
      case 'walk': case 'run': {
        // State is rebuilt from the scene start every frame, so A.x is where the actor stands
        // when this action begins.
        const from = A.x;
        A.x = lerp(from, ac.to, raw);
        if (ac.to !== from) A.facing = ac.to > from ? 1 : -1;
        if (active) {
          const cycles = Math.abs(ac.to - from) / (ac.do === 'run' ? 34 : 26);
          A.swing = Math.sin(raw * cycles * Math.PI);
          if (ac.do === 'run') A.lean = 12;
        } else { A.swing = 0; if (ac.do === 'run') A.lean = 0; }
        break;
      }
      case 'turn': if (raw >= 0.5) A.facing = ac.facing ? (ac.facing === 'left' ? -1 : 1) : -A.facing; break;
      case 'jump': {
        const from = A.x;
        const to = isNum(ac.to) ? ac.to : A.x;
        const h = ac.height ?? 70;
        if (raw < 0.15) A.squash = raw / 0.15 * 0.5;
        else if (raw < 0.9) { A.squash = 0; const u = (raw - 0.15) / 0.75; A.lift = h * 4 * u * (1 - u); A.x = lerp(from, to, u); }
        else { A.lift = 0; A.x = to; A.squash = raw < 1 ? (1 - raw) / 0.1 * 0.4 : 0; }
        if (raw >= 1) { A.x = to; A.lift = 0; A.squash = 0; }
        break;
      }
      case 'fall': A.lift = -(scene.H) * raw * raw * 1.2; A.arms = raw > 0.05 ? 'cheer' : A.arms; if (raw >= 1) A.visible = false; break;
      case 'climb': A.lift = lerp(A.lift, ac.height ?? 100, p); A.swing = active ? Math.sin(raw * 8 * Math.PI) : 0; break;
      case 'pose':
        if (ac.arms && raw >= 0.5) A.arms = ac.arms;
        if (isNum(ac.lean)) A.lean = lerp(A.lean, ac.lean, p);
        if (isNum(ac.look)) A.look = lerp(A.look, ac.look, p);
        break;
      case 'say': if (active || ac.keep) st.bubbles.push({ actor: A, words: ac.words ?? 3, progress: clamp(raw / 0.6), seed: (scene.seed * 7919 + scene.index * 1009 + ac.idx * 97 + 13) >>> 0 }); break;
      case 'emote': if (active || ac.keep) st.emotes.push({ actor: A, symbol: ac.symbol ?? '?', progress: clamp(raw / 0.5) }); break;
      case 'gap': st.gaps.set(ac.id ?? `gap${ac.idx}`, { from: ac.from, to: ac.to, open: p, mode: 'centre' }); break;
      case 'end': st.gaps.set(ac.id ?? `end${ac.idx}`, { from: ac.x, to: scene.W + 20, open: p, mode: 'right' }); break;
      case 'close': { const g = st.gaps.get(ac.id); if (!g) throw new Error(`${scene.where}, action ${ac.idx + 1} (close): no gap or end with id "${ac.id}" before it`); g.open = Math.min(g.open, 1 - p); if (ac.hand) g.handClose = true; break; }
      case 'morph': st.objects.set(ac.id ?? `obj${ac.idx}`, { kind: 'morph', ac, progress: p }); break;
      case 'unmorph': { const o = st.objects.get(ac.id); if (!o) throw new Error(`${scene.where}, action ${ac.idx + 1} (unmorph): no object with id "${ac.id}" before it`); o.progress = Math.min(o.progress, 1 - p); break; }
      case 'draw': st.objects.set(ac.id ?? `obj${ac.idx}`, { kind: 'draw', ac, progress: raw }); break;
      case 'erase': {
        const o = st.objects.get(ac.id) ?? st.texts.find((x) => x.ac.id === ac.id);
        if (!o) throw new Error(`${scene.where}, action ${ac.idx + 1} (erase): no object or text with id "${ac.id}" before it`);
        o.erased = raw;
        break;
      }
      case 'write': st.texts.push({ ac, progress: raw }); break;
      case 'background': st.background = ac.color; break;
      default: break;
    }
    // One hand at a time: the hand of an action in progress wins over one entering or leaving.
    if (ac.hand && t >= ac.handStart && t < ac.handEnd) {
      const busy = st.hand && t >= st.hand.ac.start && t < st.hand.ac.end;
      if (!busy || active) st.hand = { ac, t };
    }
  }
  return st;
}

/** Walking surface height (px above the ground line) at x, from walkable objects. */
function surfaceAt(st, x) {
  let best = 0;
  for (const o of st.objects.values()) {
    const { ac } = o;
    // Floating objects (drawn with a "y") and unfinished or erased drawings carry no one.
    if (ac.y || o.erased || (o.kind === 'draw' && o.progress < DONE)) continue;
    const S = SHAPES[ac.object];
    const h = shapeSurface(ac.object, ac.flip ? ac.x - x : x - ac.x, ac.w ?? S.w, ac.h ?? S.h);
    if (h != null && Math.abs(h) > Math.abs(best)) best = o.kind === 'morph' ? h * o.progress : h;
  }
  return best;
}

/** The x ranges where the ground line is currently open (gaps and line ends). */
function gapCuts(st, scene) {
  const cuts = [];
  for (const g of st.gaps.values()) {
    if (g.open <= 0) continue;
    if (g.mode === 'right') cuts.push([lerp(scene.W + 20, g.from, g.open), scene.W + 20]);
    else { const c = (g.from + g.to) / 2, hw = ((g.to - g.from) / 2) * g.open; cuts.push([c - hw, c + hw]); }
  }
  return cuts;
}

/**
 * Staging checks at the end of every action: an actor standing where the line is open
 * (without falling or being carried by a drawn bridge) or outside the frame.
 */
function stagingWarnings(scene) {
  const out = new Set();
  for (const ac of scene.actions) {
    const t = Math.min(ac.end, scene.dur - 0.01);
    const st = stateAt(scene, t);
    const cuts = gapCuts(st, scene);
    for (const [id, A] of Object.entries(st.actors)) {
      if (!A.visible || A.rise <= 0 || A.lift !== 0) continue;
      // An actor whose fall starts now (or already started) is not left standing.
      if (scene.actions.some((f) => f.do === 'fall' && f.actor === id && f.start <= t + 1e-6)) continue;
      // Carried only by a finished, standing (not floating), walkable object.
      const supported = surfaceAt(st, A.x) !== 0 || [...st.objects.values()].some((o) => !o.ac.y && !o.erased && o.progress >= DONE
        && shapeSurface(o.ac.object, o.ac.flip ? o.ac.x - A.x : A.x - o.ac.x, o.ac.w, o.ac.h) != null);
      if (!supported && cuts.some(([a, b]) => A.x > a + 4 && A.x < b - 4)) out.add(`${scene.where}, after action ${ac.idx + 1} (${ac.do}): actor "${id}" stands where the line is open; make it fall, or close the gap / draw a bridge first`);
      if (A.x < 0 || A.x > scene.W) out.add(`${scene.where}, after action ${ac.idx + 1} (${ac.do}): actor "${id}" is outside the frame (x = ${Math.round(A.x)})`);
    }
  }
  return [...out];
}

/** All polylines for the frame at global time t: [{ pts, smooth }]. */
export function frameAt(tl, t) {
  const scene = tl.scenes.find((s) => t >= s.start && t < s.start + s.dur) ?? tl.scenes.at(-1);
  const lt = t - scene.start;
  const st = stateAt(scene, lt);
  const G = scene.ground;
  const out = [];

  // Ground: 0..W minus open gaps, minus the footprint of objects the line has morphed into.
  const cuts = gapCuts(st, scene);
  const morphs = [];
  for (const [id, o] of st.objects) {
    const S = SHAPES[o.ac.object];
    const sp = shapePolyline(o.ac.object, { x: o.ac.x, y: G - (o.ac.y ?? 0), w: o.ac.w, h: o.ac.h, flip: o.ac.flip });
    if (o.kind === 'morph' && o.progress > 0) {
      // Rise out of the ground by scaling heights, which keeps corners (stairs, ladder) sharp.
      let pts = sp.pts.map(([px, py]) => [px, G + (py - G) * o.progress]);
      if (o.erased) pts = partial([pts], 1 - o.erased)[0] ?? [];
      // Cut the ground only where the object's own line replaces it (a tree's trunk is narrow).
      const ends = [sp.pts[0][0], sp.pts.at(-1)[0]].sort((a, b) => a - b);
      cuts.push(ends);
      morphs.push({ pts, smooth: !!S.smooth || ['hill', 'bridge', 'tree', 'flower'].includes(o.ac.object), id });
    } else if (o.kind === 'draw' && o.progress <= 0) {
      if (st.hand?.ac === o.ac) st.handTip = sp.pts[0];
    } else if (o.kind === 'draw' && o.progress > 0) {
      let pls = partial([sp.pts], o.progress);
      if (o.erased) pls = partial([sp.pts], 1 - o.erased);
      for (const pl of pls) out.push({ pts: pl, smooth: ['hill', 'bridge', 'tree', 'flower', 'cloud', 'heart', 'balloon', 'umbrella'].includes(o.ac.object) });
      if (st.hand && (st.hand.ac === o.ac || (st.hand.ac.do === 'erase' && st.hand.ac.id === id))) st.handTip = pls.at(-1)?.at(-1) ?? sp.pts[0];
    }
  }
  cuts.sort((a, b) => a[0] - b[0]);
  let ground = [];
  let x = -10;
  for (const [a, b] of cuts) { if (a > x) ground.push([[x, G], [a, G]]); x = Math.max(x, b); }
  if (x < scene.W + 10) ground.push([[x, G], [scene.W + 10, G]]);
  // Morphed objects join the ground pieces they sit between, so the line stays continuous.
  const groundAll = [...ground.map((pts) => ({ pts, smooth: false })), ...morphs].sort((a, b) => a.pts[0][0] - b.pts[0][0]);
  const drawn = partial(groundAll.map((g) => g.pts), st.lineDraw);
  drawn.forEach((pts, i) => out.push({ pts, smooth: groundAll[i]?.smooth }));

  // Actors.
  for (const A of Object.values(st.actors)) {
    if (!A.visible) continue;
    const feetY = G - surfaceAt(st, A.x) - A.lift;
    const o = characterOutline(A.design, { x: A.x, y: feetY, facing: A.facing, swing: A.swing, arms: A.arms, lean: A.lean, look: A.look, squash: A.squash });
    A.top = o.top; A.hand = o.hand;
    if (A.rise <= 0) continue;
    let pts = o.pts;
    if (A.rise < 1) pts = pts.map(([px, py]) => [px, feetY + (py - feetY) * A.rise]);
    if (A.lift !== 0 || surfaceAt(st, A.x) !== 0) pts = [...pts, pts[0]];
    out.push({ pts, smooth: true });
  }

  for (const b of st.bubbles) {
    if (!b.actor.visible || !b.actor.top) continue;
    for (const pl of scribbleBubble(b.actor.top, { words: b.words, seed: b.seed, progress: b.progress, side: b.actor.facing })) out.push({ pts: pl, smooth: false });
  }
  for (const e of st.emotes) {
    if (!e.actor.visible || !e.actor.top) continue;
    for (const pl of partial(emotePolylines(e.symbol, e.actor.top, 40), e.progress)) out.push({ pts: pl, smooth: false });
  }
  for (const tx of st.texts) {
    const { ac } = tx;
    const size = ac.size ?? 40;
    const lines = String(ac.text).split('\n');
    const all = lines.flatMap((ln, i) => textPolylines(ln, ac.x, ac.y + i * size * 1.2, size, ac.anchor ?? 'middle'));
    let pls = partial(all, tx.progress);
    if (tx.erased) pls = partial(all, 1 - tx.erased);
    for (const pl of pls) out.push({ pts: pl, smooth: false });
    if (st.hand && (st.hand.ac === ac || (st.hand.ac.do === 'erase' && st.hand.ac.id === ac.id))) st.handTip = pls.at(-1)?.at(-1) ?? all[0]?.[0];
  }

  // The drawing hand: enters toward its first point, follows the drawing end, then leaves.
  if (st.hand) {
    const { ac } = st.hand;
    const off = [scene.W + 80, -120];
    let tip = st.handTip;
    if (ac.do === 'close') {
      const g = st.gaps.get(ac.id);
      tip = g ? [g.mode === 'right' ? lerp(scene.W, g.from, g.open) : (g.from + g.to) / 2 + ((g.to - g.from) / 2) * g.open, G] : null;
    }
    if (ac.do === 'draw-line') tip = [lerp(0, scene.W, st.lineDraw), G];
    const first = tip ?? [ac.x ?? scene.W / 2, ac.y ?? G];
    let pos = first;
    if (lt < ac.start) pos = [lerp(off[0], first[0], ease((lt - ac.handStart) / HAND_IN)), lerp(off[1], first[1], ease((lt - ac.handStart) / HAND_IN))];
    else if (lt >= ac.end) pos = [lerp(first[0], off[0], ease((lt - ac.end) / HAND_IN)), lerp(first[1], off[1], ease((lt - ac.end) / HAND_IN))];
    for (const pl of handPolylines(pos)) out.push({ pts: pl, smooth: true });
  }

  return { background: st.background, polylines: out.filter((p) => p.pts && p.pts.length > 1) };
}

/** Times for the storyboard: actions marked "storyboard": true, else the end of each step. */
export function storyboardTimes(tl, max = 8) {
  const marked = [], auto = [];
  for (const sc of tl.scenes) {
    for (const ac of sc.actions) {
      const t = sc.start + clamp(ac.end - 0.001, 0.001, sc.dur - 0.01);
      if (ac.storyboard) marked.push({ t, caption: ac.caption });
      else if (ac.with !== 'previous' && ac.do !== 'wait' && ac.do !== 'background') auto.push({ t, caption: ac.caption });
    }
  }
  let picks = marked.length ? marked : auto;
  if (picks.length > max) {
    // Keep captioned moments first, then fill evenly; show them in time order.
    const captioned = picks.filter((p) => p.caption).slice(0, max);
    const rest = picks.filter((p) => !p.caption);
    const room = max - captioned.length;
    const fill = room > 0 ? Array.from({ length: room }, (_, i) => rest[Math.round((i * (rest.length - 1)) / Math.max(1, room - 1))]).filter(Boolean) : [];
    picks = [...new Set([...captioned, ...fill])].sort((a, b) => a.t - b.t);
  }
  return picks.length ? picks : [{ t: tl.total / 2 }];
}

