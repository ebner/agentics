// Scene spec (JSON) -> SVG. See reference/scene-spec.md for the format.
import { Pen, hashString } from './pen.mjs';
import { drawFigure, figureGeometry, signTextBox } from './figure.mjs';
import { drawProp } from './props.mjs';
import { drawChart } from './chart.mjs';
import { checkCharacter } from './cast.mjs';
import { measure, wrap, missingGlyphs, fontFaceCss, outlineText, FAMILY, FONT_CREDIT } from './font.mjs';

const ELEMENT_TYPES = ['figure', 'say', 'text', 'label', 'prop', 'line', 'path', 'circle', 'ellipse', 'rect', 'polygon', 'box', 'arrow', 'chart'];
// Control characters other than tab and newlines are not allowed in XML.
const esc = (s) => String(s).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r1 = (n) => Math.round(n * 10) / 10;

function need(el, ...keys) {
  for (const k of keys) if (el[k] == null) throw new Error(`missing "${k}"`);
}

// Type checks for the whole scene before anything is drawn: every value that ends up in an
// SVG attribute is a finite number or one of a fixed set of words, so user input can never
// break out of an attribute, and mistakes are reported with their location.
const NUMBER_KEYS = new Set(['x', 'y', 'w', 'h', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'size', 'scale', 'rotate',
  'bend', 'dx', 'dy', 'labelDx', 'labelDy', 'radius', 'barWidth', 'fontSize', 'lineWidth', 'seed', 'groundY', 'panelWidth',
  'panelHeight', 'gap', 'margin', 'columns', 'value', 'lift', 'lean', 'wrap', 'hachureGap', 'fillWeight', 'opacity']);
const NUMBER_ARRAY_KEYS = new Set(['points', 'xRange', 'yRange', 'at', 'to', 'from', 'front', 'back']);
const TEXT_KEYS = new Set(['text', 'title', 'caption', 'narration', 'label', 'altText', 'signText', 'xLabel', 'yLabel']);
const STRING_KEYS = new Set(['color', 'fill', 'hairColor', 'hatColor', 'tieColor', 'skirtColor', 'itemColor', 'headFill',
  'textColor', 'barFill', 'background', 'type', 'kind', 'shape', 'id', 'who', 'by', 'd', 'fillStyle', 'name', 'cast', 'src', 'head']);
const ENUMS = { anchor: ['start', 'middle', 'end'], valign: ['top', 'middle'], facing: ['left', 'right'], head: ['end', 'start', 'both', 'none'], arrow: ['start', 'end', 'both'] };

function checkValues(node, path) {
  if (Array.isArray(node)) { node.forEach((v, i) => checkValues(v, `${path}[${i}]`)); return; }
  if (!node || typeof node !== 'object') return;
  for (const [k, v] of Object.entries(node)) {
    const at = path ? `${path}.${k}` : k;
    if (v == null) continue;
    if (NUMBER_KEYS.has(k) && !Number.isFinite(v)) throw new Error(`${at} must be a number, got ${JSON.stringify(v)}`);
    if (NUMBER_ARRAY_KEYS.has(k) && Array.isArray(v)) {
      const flat = v.flat(2);
      if (flat.some((n) => typeof n !== 'number' || !Number.isFinite(n))) throw new Error(`${at} must contain only numbers`);
    }
    if (TEXT_KEYS.has(k) && typeof v === 'number') node[k] = String(v);
    else if (TEXT_KEYS.has(k) && typeof v !== 'string') throw new Error(`${at} must be text`);
    if (STRING_KEYS.has(k) && typeof v !== 'string') throw new Error(`${at} must be a string`);
    if (ENUMS[k] && !ENUMS[k].includes(v)) throw new Error(`${at} must be one of ${ENUMS[k].join(', ')}`);
    if (typeof v === 'object') checkValues(v, at);
  }
}

/** Text drawing context shared by the scene, charts and labels. */
export function makeCtx(pen, fontSize, outline, texts) {
  const ctx = {
    pen, fontSize, outline, texts,
    measure: (t, size) => measure(t, size),
    /**
     * Draws text whose block top is at y (or whose middle is at y with valign "middle").
     * Returns the block's box.
     */
    text(content, x, y, { size = fontSize, anchor = 'start', width, color = '#000', rotate, valign = 'top', lineHeight = 1.25 } = {}) {
      const lines = width ? wrap(content, size, width) : String(content).split('\n');
      const lh = size * lineHeight;
      const h = lines.length * lh;
      const w = Math.max(0, ...lines.map((l) => measure(l, size)));
      const top = valign === 'middle' ? y - h / 2 : y;
      texts.push(lines.join('\n'));
      const tr = rotate ? ` transform="rotate(${rotate} ${r1(x)} ${r1(y)})"` : '';
      const parts = lines.map((line, i) => {
        const by = top + size * 0.82 + i * lh;
        if (outline) return `<path d="${outlineText(line, x, by, size, anchor)}" fill="${esc(color)}"${tr}/>`;
        const a = anchor === 'start' ? '' : ` text-anchor="${anchor}"`;
        const c = color === '#000' ? '' : ` fill="${esc(color)}"`;
        return `<text x="${r1(x)}" y="${r1(by)}" font-size="${size}"${a}${c}${tr}>${esc(line)}</text>`;
      });
      pen.raw(parts.join(''));
      const x1 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
      return { lines, w, h, x1, y1: top, x2: x1 + w, y2: top + h };
    },
    /** Text with a pointer line to `to`, the way annotated diagrams label things. */
    label({ text, x, y, to, size = fontSize, color, width, anchor = 'middle' }) {
      const box = ctx.text(text, x, y, { size, anchor, width, color, valign: 'middle' });
      if (to) {
        const [tx, ty] = to;
        const sx = Math.min(Math.max(tx, box.x1), box.x2);
        const sy = ty < box.y1 ? box.y1 - 3 : ty > box.y2 ? box.y2 + 3 : (box.y1 + box.y2) / 2;
        const startX = ty >= box.y1 && ty <= box.y2 ? (tx < box.x1 ? box.x1 - 4 : box.x2 + 4) : sx;
        const len = Math.hypot(tx - startX, ty - sy);
        if (len > 8) {
          const ex = tx - ((tx - startX) / len) * 4, ey = ty - ((ty - sy) / len) * 4;
          const mx = (startX + ex) / 2 + (ey - sy) * 0.12, my = (sy + ey) / 2 - (ex - startX) * 0.12;
          pen.path(`M${r1(startX)},${r1(sy)} Q${r1(mx)},${r1(my)} ${r1(ex)},${r1(ey)}`, { color, width: 1.5 });
        }
      }
      return box;
    },
  };
  return ctx;
}

function boundaryPoint(node, toward, pad = 4) {
  const cx = (node.x1 + node.x2) / 2, cy = (node.y1 + node.y2) / 2;
  const dx = toward[0] - cx, dy = toward[1] - cy;
  const hw = (node.x2 - node.x1) / 2, hh = (node.y2 - node.y1) / 2;
  if (!dx && !dy) return [cx, cy];
  let t;
  if (node.shape === 'ellipse') t = 1 / Math.hypot(dx / hw, dy / hh);
  else if (node.shape === 'diamond') t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
  else t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  const len = Math.hypot(dx, dy);
  return [cx + dx * t + (dx / len) * pad, cy + dy * t + (dy / len) * pad];
}

const overlaps = (a, b) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

function resolveFigure(el, cast) {
  let base = {};
  if (el.who) {
    const c = cast?.characters?.[el.who];
    if (!c) throw new Error(`"who": "${el.who}" is not in the cast${cast ? '' : ' (no cast file found)'}`);
    base = { ...c };
  }
  const merged = { ...base, ...el };
  const { errors } = checkCharacter(el.id ?? el.who ?? 'figure', Object.fromEntries(Object.entries(merged).filter(([k]) =>
    ['name', 'hair', 'hat', 'glasses', 'holding'].includes(k))));
  if (errors.length) throw new Error(errors.join('; '));
  merged.scale = (el.scale ?? 1) * (base.height ?? 1) * (el.height ?? 1);
  return merged;
}

function renderPanel(panel, index, scene, opts, texts, warnings) {
  const W = panel.width ?? scene.layout.panelWidth, H = panel.height ?? scene.layout.panelHeight;
  const seed = (scene.seed ?? 1) * 7919 + index;
  const pen = new Pen(hashString(`${seed}`), { width: scene.lineWidth ?? 2 });
  const ctx = makeCtx(pen, scene.fontSize, opts.outline, texts);
  const where = `panel ${index + 1}`;
  const groundY = panel.groundY ?? H - 22;

  if (panel.border ?? scene.border ?? true) pen.rect(1.5, 1.5, W - 3, H - 3);
  if (panel.ground) pen.line(0, groundY, W, groundY, { width: 1.6 });

  let cursorY = 10;
  const reserved = [];
  if (panel.narration) {
    const size = scene.fontSize;
    const lines = wrap(panel.narration, size, W - 30);
    const h = lines.length * size * 1.25 + 10;
    pen.rect(6, 6, W - 12, h, { width: 1.8, fill: '#fff' });
    ctx.text(lines.join('\n'), W / 2, 11, { size, anchor: 'middle' });
    reserved.push({ x1: 6, y1: 6, x2: W - 6, y2: 6 + h });
    cursorY = 6 + h + 8;
  }

  const elements = panel.elements ?? [];
  // Pass 1: figure anchors (needed to place dialogue before anything is drawn).
  const figures = new Map();
  const nodes = new Map();
  elements.forEach((el, j) => {
    if (el.type !== 'figure') return;
    try {
      need(el, 'x');
      const spec = resolveFigure({ ...el, y: el.y ?? groundY }, opts.cast);
      const g = drawFigure(new Pen(1), spec);
      const id = el.id ?? el.who ?? `figure${j}`;
      if (figures.has(id)) throw new Error(`two figures have the id "${id}"; give each an "id"`);
      figures.set(id, { spec, g });
      nodes.set(id, { ...g.bbox, shape: 'rect' });
    } catch (e) { throw new Error(`${where}, element ${j + 1} (figure): ${e.message}`); }
  });

  // Pass 2: dialogue layout. Lines are read top to bottom in the order given; each sits as
  // close above its speaker's head as the lines after it allow, so tails stay short.
  const speech = new Map();
  const auto = [];
  elements.forEach((el, j) => {
    if (el.type !== 'say') return;
    try {
      need(el, 'text');
      const size = el.size ?? scene.fontSize;
      const maxW = el.width ?? Math.max(90, Math.min(W * 0.62, 230));
      const lines = wrap(el.text, size, maxW);
      const w = Math.max(...lines.map((l) => measure(l, size)));
      const h = lines.length * size * 1.25;
      const fig = el.by != null ? figures.get(el.by) : null;
      if (el.by != null && !fig) throw new Error(`"by": "${el.by}" is not a figure in this panel (ids: ${[...figures.keys()].join(', ') || 'none'})`);
      let cx = el.x ?? (fig ? fig.g.speakAt[0] : W / 2);
      if (el.x == null) cx = Math.min(Math.max(cx, w / 2 + 8), W - w / 2 - 8);
      const s = { el, j, lines, size, cx, w, h, fig, top: el.y };
      speech.set(j, s);
      if (el.y == null) auto.push(s);
    } catch (e) { throw new Error(`${where}, element ${j + 1} (say): ${e.message}`); }
  });
  const gapOf = (s) => s.size * 0.55;
  let limit = Infinity;
  for (let i = auto.length - 1; i >= 0; i--) {
    const s = auto[i];
    const own = s.fig ? s.fig.g.speakAt[1] - 22 : H * 0.45;
    s.top = Math.min(own, limit) - s.h;
    limit = s.top - gapOf(s);
  }
  let floor = cursorY;
  for (const s of auto) {
    s.top = Math.max(s.top, floor);
    floor = s.top + s.h + gapOf(s);
  }
  for (const s of speech.values()) {
    const { el } = s;
    const box = { x1: s.cx - s.w / 2, y1: s.top, x2: s.cx + s.w / 2, y2: s.top + s.h };
    s.box = box;
    const quote = el.text.slice(0, 30);
    if (box.x1 < 2 || box.x2 > W - 2 || box.y2 > H - 2) warnings.push(`${where}: dialogue "${quote}" runs outside the panel; shorten it, widen the panel or split the panel`);
    for (const [id, f] of figures) {
      if (overlaps(box, { ...f.g.bbox, y1: f.g.top })) warnings.push(`${where}: dialogue "${quote}" overlaps figure "${id}"; make the panel taller, move the figure, or shorten the text`);
    }
    for (const r of reserved) if (overlaps(box, r)) warnings.push(`${where}: dialogue "${quote}" overlaps other text`);
    reserved.push(box);
  }

  // Pass 3: draw everything in the order given.
  elements.forEach((el, j) => {
    try {
      if (!ELEMENT_TYPES.includes(el.type)) throw new Error(`unknown element type "${el.type}" (known: ${ELEMENT_TYPES.join(', ')})`);
      const st = { color: el.color, fill: el.fill, width: el.width, dashed: el.dashed, fillStyle: el.fillStyle };
      switch (el.type) {
        case 'figure': {
          const id = el.id ?? el.who ?? `figure${j}`;
          const { spec } = figures.get(id);
          const g = drawFigure(pen, spec);
          if (spec.holding === 'sign' && spec.signText) {
            const b = signTextBox(g);
            ctx.text(spec.signText, b.cx, b.cy, { size: Math.round(scene.fontSize * 0.7 * g.s), anchor: 'middle', valign: 'middle', width: b.w });
          }
          if (el.label) ctx.text(el.label, g.hip[0], (el.y ?? groundY) + 4, { size: Math.round(scene.fontSize * 0.8), anchor: 'middle' });
          break;
        }
        case 'say': {
          const s = speech.get(j);
          ctx.text(s.lines.join('\n'), s.cx, s.top, { size: s.size, anchor: 'middle', color: el.color });
          if (el.tail === false) break;
          let target = null;
          if (s.fig) target = [s.fig.g.speakAt[0], s.fig.g.speakAt[1] - 5];
          else if (Array.isArray(el.from)) target = el.from;
          else if (el.from === 'left') target = [0, s.box.y2 + 14];
          else if (el.from === 'right') target = [W, s.box.y2 + 14];
          else if (el.from === 'top') target = [s.cx, 0];
          if (!target) break;
          const sx = Math.min(Math.max(target[0], s.box.x1 + 6), s.box.x2 - 6);
          // Off-panel speakers above the text get a tail from the top edge of the text.
          const sy = !s.fig && target[1] < s.box.y1 ? s.box.y1 - 3 : s.box.y2 + 3;
          if (s.fig && target[1] <= sy + 4) {
            warnings.push(`${where}: dialogue "${el.text.slice(0, 30)}" sits below its speaker's head, so it has no tail`);
            break;
          }
          const ex = target[0] + (sx - target[0]) * 0.1;
          for (const other of speech.values()) {
            if (other === s) continue;
            const b = other.box;
            const hit = Array.from({ length: 21 }, (_, k) => k / 20).some((t) => {
              const px = sx + (ex - sx) * t, py = sy + (target[1] - sy) * t;
              return px > b.x1 + 1 && px < b.x2 - 1 && py > b.y1 + 1 && py < b.y2 - 1;
            });
            if (hit) warnings.push(`${where}: the tail of "${el.text.slice(0, 30)}" crosses the dialogue "${other.el.text.slice(0, 30)}"; reorder the lines, move a speaker, or split the panel`);
          }
          pen.path(`M${r1(sx)},${r1(sy)} Q${r1((sx + ex) / 2 + (ex - sx) * 0.1)},${r1((sy + target[1]) / 2)} ${r1(ex)},${r1(target[1])}`, { width: 1.5, color: el.color });
          break;
        }
        case 'text':
          need(el, 'text', 'x', 'y');
          ctx.text(el.text, el.x, el.y, { size: el.size ?? scene.fontSize, anchor: el.anchor ?? 'start', width: el.wrap, color: el.color, rotate: el.rotate, valign: el.valign });
          break;
        case 'label':
          need(el, 'text', 'x', 'y');
          ctx.label({ text: el.text, x: el.x, y: el.y, to: typeof el.to === 'string' ? centreOf(nodes, el.to) : el.to, size: el.size ?? scene.fontSize, color: el.color, width: el.wrap });
          break;
        case 'prop': {
          need(el, 'kind', 'x');
          const r = drawProp(pen, { ...el, y: el.y ?? groundY });
          if (el.id) nodes.set(el.id, { ...r.bbox, shape: 'rect' });
          if (el.text) {
            if (!r.textBox) throw new Error(`prop "${el.kind}" has no place for text (props with text: sign, whiteboard, monitor)`);
            const b = r.textBox;
            ctx.text(el.text, b.cx, b.cy, { size: el.size ?? Math.round(scene.fontSize * 0.8 * (el.scale ?? 1)), anchor: 'middle', valign: 'middle', width: b.w });
          }
          break;
        }
        case 'line':
          need(el, 'points');
          if (el.points.length < 2) throw new Error('"points" needs at least two [x, y] pairs');
          if (el.smooth) pen.curve(el.points, st); else pen.polyline(el.points, st);
          if (el.arrow === 'end' || el.arrow === 'both') arrowAt(pen, el.points.at(-1), el.points.at(-2), st);
          if (el.arrow === 'start' || el.arrow === 'both') arrowAt(pen, el.points[0], el.points[1], st);
          break;
        case 'path': need(el, 'd'); pen.path(el.d, st); break;
        case 'circle': need(el, 'cx', 'cy', 'r'); pen.circle(el.cx, el.cy, el.r, st); break;
        case 'ellipse': need(el, 'cx', 'cy', 'rx', 'ry'); pen.ellipse(el.cx, el.cy, el.rx, el.ry, st); break;
        case 'rect': need(el, 'x', 'y', 'w', 'h'); pen.rect(el.x, el.y, el.w, el.h, st); break;
        case 'polygon': need(el, 'points'); pen.polygon(el.points, st); break;
        case 'box': {
          need(el, 'x', 'y');
          const size = el.size ?? scene.fontSize;
          const shape = el.shape ?? 'rect';
          // Text area -> outline: a diamond needs about 1.7x the width and 2.3x the height to hold it.
          const [gw, gh] = shape === 'diamond' ? [1.7, 2.3] : shape === 'ellipse' ? [1.4, 1.5] : [1, 1];
          const lines = el.text ? wrap(el.text, size, el.w ? el.w / gw - 16 : shape === 'diamond' ? 130 : 150) : [];
          const tw = Math.max(0, ...lines.map((l) => measure(l, size)));
          const w = el.w ?? (tw + 22) * gw, h = el.h ?? (lines.length * size * 1.25 + 14) * gh;
          const x1 = el.x - w / 2, y1 = el.y - h / 2;
          if (shape === 'rect') pen.rect(x1, y1, w, h, st);
          else if (shape === 'round') pen.path(roundRect(x1, y1, w, h, Math.min(12, h / 3)), st);
          else if (shape === 'ellipse') pen.ellipse(el.x, el.y, w / 2, h / 2, st);
          else if (shape === 'diamond') pen.polygon([[el.x, y1], [x1 + w, el.y], [el.x, y1 + h], [x1, el.y]], st);
          else if (shape !== 'none') throw new Error(`unknown box shape "${shape}" (known: rect, round, ellipse, diamond, none)`);
          if (lines.length) ctx.text(lines.join('\n'), el.x, el.y, { size, anchor: 'middle', valign: 'middle', color: el.textColor });
          const node = { x1, y1, x2: x1 + w, y2: y1 + h, shape: shape === 'round' ? 'rect' : shape, box: true };
          for (const [other, n] of nodes) if (n.box && overlaps(node, n)) warnings.push(`${where}: box "${el.id ?? el.text}" overlaps box "${other}"; move them apart`);
          if (el.id) nodes.set(el.id, node);
          break;
        }
        case 'arrow': {
          need(el, 'from', 'to');
          const pt = (ref) => (Array.isArray(ref) ? null : nodes.get(ref) ?? (() => { throw new Error(`no box, prop or figure with id "${ref}" before this arrow`); })());
          const nf = pt(el.from), nt = pt(el.to);
          const cf = nf ? [(nf.x1 + nf.x2) / 2, (nf.y1 + nf.y2) / 2] : el.from;
          const ct = nt ? [(nt.x1 + nt.x2) / 2, (nt.y1 + nt.y2) / 2] : el.to;
          const bend = el.bend ?? 0;
          const len = Math.hypot(ct[0] - cf[0], ct[1] - cf[1]) || 1;
          const ctrl = [(cf[0] + ct[0]) / 2 - ((ct[1] - cf[1]) / len) * bend, (cf[1] + ct[1]) / 2 + ((ct[0] - cf[0]) / len) * bend];
          const p0 = nf ? boundaryPoint(nf, ctrl) : cf, p1 = nt ? boundaryPoint(nt, ctrl) : ct;
          if (bend) pen.path(`M${r1(p0[0])},${r1(p0[1])} Q${r1(ctrl[0])},${r1(ctrl[1])} ${r1(p1[0])},${r1(p1[1])}`, st);
          else pen.line(...p0, ...p1, st);
          const head = el.head ?? 'end';
          const from = bend ? ctrl : p0, to = bend ? ctrl : p1;
          if (head === 'end' || head === 'both') arrowAt(pen, p1, from, st);
          if (head === 'start' || head === 'both') arrowAt(pen, p0, to, st);
          if (el.label) {
            const m = [0.25 * p0[0] + 0.5 * ctrl[0] + 0.25 * p1[0], 0.25 * p0[1] + 0.5 * ctrl[1] + 0.25 * p1[1]];
            ctx.text(el.label, m[0] + (el.labelDx ?? 0), m[1] + (el.labelDy ?? -12), { size: Math.round((el.size ?? scene.fontSize) * 0.85), anchor: 'middle', valign: 'middle' });
          }
          break;
        }
        case 'chart': {
          need(el, 'width', 'height');
          const r = drawChart(ctx, el);
          if (el.id) nodes.set(el.id, { ...r.bbox, shape: 'rect' });
          break;
        }
        default: break;
      }
    } catch (e) {
      if (e.message.startsWith('panel ')) throw e;
      throw new Error(`${where}, element ${j + 1} (${el.type}): ${e.message}`);
    }
  });

  return { svg: pen.svg(), W, H };
}

function centreOf(nodes, id) {
  const n = nodes.get(id);
  if (!n) throw new Error(`no box, prop or figure with id "${id}"`);
  return [(n.x1 + n.x2) / 2, (n.y1 + n.y2) / 2];
}

function arrowAt(pen, tip, from, st) {
  pen.arrowhead(tip[0], tip[1], Math.atan2(tip[1] - from[1], tip[0] - from[0]), st);
}

function roundRect(x, y, w, h, r) {
  return `M${x + r},${y} L${x + w - r},${y} Q${x + w},${y} ${x + w},${y + r} L${x + w},${y + h - r} Q${x + w},${y + h} ${x + w - r},${y + h} L${x + r},${y + h} Q${x},${y + h} ${x},${y + h - r} L${x},${y + r} Q${x},${y} ${x + r},${y} Z`;
}

export function normalizeScene(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('scene must be a JSON object');
  if (!Array.isArray(input.panels) || !input.panels.length) throw new Error('scene needs "panels": [ {...}, ... ] with at least one panel');
  input = structuredClone(input);
  checkValues(input, '');
  const n = input.panels.length;
  const single = n === 1;
  const layout = {
    panelWidth: single ? 420 : 300, panelHeight: 300, gap: 14, margin: 10,
    columns: n <= 4 ? n : 3,
    ...(input.layout ?? {}),
  };
  return { fontSize: 15, background: '#fff', ...input, layout };
}

/**
 * Renders a scene to SVG.
 * opts: { cast, outline: text as paths, embedFont: embed a font subset (default true) }
 * Returns { svg, width, height, warnings, text }.
 */
export async function renderScene(input, opts = {}) {
  const scene = normalizeScene(input);
  const { layout } = scene;
  const warnings = [];
  const texts = [];
  const outer = new Pen(1);
  const octx = makeCtx(outer, scene.fontSize, opts.outline, texts);

  const rendered = scene.panels.map((p, i) => renderPanel(p, i, scene, opts, texts, warnings));
  const cols = Math.max(1, Math.min(layout.columns, rendered.length));
  const rows = [];
  for (let i = 0; i < rendered.length; i += cols) rows.push(rendered.slice(i, i + cols));
  const contentW = Math.max(...rows.map((r) => r.reduce((a, p) => a + p.W, 0) + layout.gap * (r.length - 1)));
  const width = contentW + layout.margin * 2;

  let y = layout.margin;
  if (scene.title) {
    const box = octx.text(scene.title, width / 2, y, { size: Math.round(scene.fontSize * 1.35), anchor: 'middle', width: contentW });
    y = box.y2 + 10;
  }
  const groups = [];
  for (const row of rows) {
    let x = layout.margin;
    const rowH = Math.max(...row.map((p) => p.H));
    for (const p of row) {
      groups.push(`<g transform="translate(${r1(x)},${r1(y)})">\n${p.svg}\n</g>`);
      x += p.W + layout.gap;
    }
    y += rowH + layout.gap;
  }
  y -= layout.gap;
  if (scene.caption) {
    const box = octx.text(scene.caption, width / 2, y + 10, { size: Math.round(scene.fontSize * 0.9), anchor: 'middle', width: contentW });
    y = box.y2;
  }
  const height = Math.ceil(y + layout.margin);

  const allText = texts.join('\n');
  const missing = missingGlyphs(allText);
  if (missing.length) warnings.push(`characters the comic font cannot draw (shown in a fallback font): ${missing.join(' ')}`);

  const head = [];
  const label = scene.altText ?? scene.title ?? 'Hand-drawn comic';
  head.push(`<title>${esc(label)}</title>`);
  if (scene.altText && scene.title) head.push(`<desc>${esc(scene.title)}</desc>`);
  if (allText.trim()) head.push(`<metadata>${esc(FONT_CREDIT)}</metadata>`);
  if (!opts.outline && allText.trim()) {
    const face = opts.embedFont === false ? '' : await fontFaceCss(allText);
    head.push(`<style>${face}text{font-family:'${FAMILY}',sans-serif;}</style>`);
  }
  const bg = scene.background && scene.background !== 'none' ? `<rect width="${width}" height="${height}" fill="${esc(scene.background)}"/>` : '';
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">`,
    ...head, bg, outer.svg(), ...groups, '</svg>',
  ].filter(Boolean).join('\n');
  return { svg, width, height, warnings: [...new Set(warnings)], text: allText };
}
