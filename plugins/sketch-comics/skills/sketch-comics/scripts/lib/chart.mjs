// Hand-drawn charts: line, scatter and bar, with axis labels, ticks, a legend and pointer
// annotations. Data coordinates are mapped into the chart's box (x, y, width, height).

export const CHART_KINDS = ['line', 'scatter', 'bar'];

function niceRange(values, pad = 0) {
  let lo = Math.min(...values), hi = Math.max(...values);
  if (lo === hi) { lo -= 1; hi += 1; }
  const span = hi - lo;
  return [lo - span * pad, hi + span * pad];
}

function normTicks(ticks) {
  if (!ticks) return [];
  return ticks.map((t) => {
    const r = Array.isArray(t) ? { v: t[0], label: String(t[1]) } : { v: t, label: String(t) };
    if (!Number.isFinite(r.v)) throw new Error(`tick ${JSON.stringify(t)}: the value must be a number`);
    return r;
  });
}

export function drawChart(ctx, spec) {
  const { pen } = ctx;
  const kind = spec.kind ?? 'line';
  if (!CHART_KINDS.includes(kind)) throw new Error(`unknown chart kind "${kind}" (known: ${CHART_KINDS.join(', ')})`);
  const size = spec.fontSize ?? ctx.fontSize;
  const small = Math.round(size * 0.85);
  const st = { color: spec.color };
  const X = spec.x ?? 0, Y = spec.y ?? 0, W = spec.width, H = spec.height;
  if (!(W > 0 && H > 0)) throw new Error('chart needs a positive width and height');

  const xTicks = normTicks(spec.xTicks), yTicks = normTicks(spec.yTicks);
  // Plot box: room for the title, axis labels and tick labels.
  const top = Y + (spec.title ? size * 1.8 : 6);
  const yTickW = yTicks.length ? Math.max(...yTicks.map((t) => ctx.measure(t.label, small))) + 10 : 0;
  const left = X + (spec.yLabel ? size * 1.6 : 4) + yTickW;
  const bottom = Y + H - (spec.xLabel ? size * 1.7 : 4) - (xTicks.length || kind === 'bar' ? small * 1.5 : 0);
  const right = X + W - 6;
  if (right - left < 40 || bottom - top < 40) throw new Error('chart box too small for its labels');

  if (spec.title) ctx.text(spec.title, (left + right) / 2, Y, { size, anchor: 'middle' });
  if (spec.xLabel) ctx.text(spec.xLabel, (left + right) / 2, Y + H - size * 1.25, { size, anchor: 'middle' });
  if (spec.yLabel) ctx.text(spec.yLabel, X + size * 0.9, (top + bottom) / 2, { size, anchor: 'middle', rotate: -90, valign: 'middle' });

  pen.line(left, bottom, right, bottom, st);
  pen.line(left, bottom, left, top, st);
  if (spec.arrows) { pen.arrowhead(right, bottom, 0, st, 9); pen.arrowhead(left, top, -Math.PI / 2, st, 9); }

  let mapX, mapY;
  if (kind === 'bar') {
    const bars = spec.bars ?? [];
    if (!bars.length) throw new Error('bar chart needs "bars": [{"label": ..., "value": ...}]');
    // The value range always includes 0, with headroom on the side(s) that have bars.
    const values = bars.map((b) => b.value);
    let lo = Math.min(0, ...values), hi = Math.max(0, ...values);
    if (lo === hi) hi = lo + 1;
    const yr = spec.yRange ?? [lo < 0 ? lo * 1.1 : lo, hi > 0 ? hi * 1.1 : hi];
    if (!(yr[1] > yr[0])) throw new Error('"yRange" must be [min, max] with max > min');
    mapY = (v) => bottom - ((v - yr[0]) / (yr[1] - yr[0])) * (bottom - top);
    if (yr[0] < 0 && yr[1] >= 0) pen.line(left, mapY(0), right, mapY(0), { ...st, width: 1.5 });
    const band = (right - left) / bars.length;
    bars.forEach((b, i) => {
      const cx = left + band * (i + 0.5), bw = band * (spec.barWidth ?? 0.6);
      const y0 = mapY(Math.max(yr[0], 0)), y1 = mapY(b.value);
      pen.rect(cx - bw / 2, Math.min(y0, y1), bw, Math.abs(y0 - y1), { color: spec.color, fill: b.color ?? spec.barFill ?? 'none', fillStyle: spec.fillStyle ?? 'solid' });
      if (b.label != null) ctx.text(String(b.label), cx, bottom + 4, { size: small, anchor: 'middle', width: band * 0.95 });
    });
    mapX = (v) => left + band * (v + 0.5); // annotations on bar charts address bars by index
  } else {
    const series = spec.series ?? [];
    if (!series.length || series.some((s) => !Array.isArray(s.points) || !s.points.length)) throw new Error(`${kind} chart needs "series": [{"points": [[x, y], ...]}] with at least one point each`);
    const xs = series.flatMap((s) => s.points.map((p) => p[0])), ys = series.flatMap((s) => s.points.map((p) => p[1]));
    const xr = spec.xRange ?? niceRange(xs), yr = spec.yRange ?? niceRange(ys, 0.08);
    if (!(xr[1] > xr[0]) || !(yr[1] > yr[0])) throw new Error('"xRange" and "yRange" must be [min, max] with max > min');
    mapX = (v) => left + ((v - xr[0]) / (xr[1] - xr[0])) * (right - left);
    mapY = (v) => bottom - ((v - yr[0]) / (yr[1] - yr[0])) * (bottom - top);
    for (const s of series) {
      const pts = s.points.map(([a, b]) => [mapX(a), mapY(b)]);
      const sst = { color: s.color ?? spec.color, dashed: s.dashed, width: s.width };
      if (kind === 'scatter' || pts.length === 1) for (const [px, py] of pts) pen.circle(px, py, s.radius ?? 3, { ...sst, fill: s.color ?? spec.color ?? '#000' });
      else if (s.smooth ?? pts.length > 8) pen.curve(pts, sst);
      else pen.polyline(pts, sst);
    }
  }

  for (const t of xTicks) {
    const px = mapX(t.v);
    pen.line(px, bottom, px, bottom + 5, { ...st, width: 1.5 });
    ctx.text(t.label, px, bottom + 6, { size: small, anchor: 'middle' });
  }
  for (const t of yTicks) {
    const py = mapY(t.v);
    pen.line(left - 5, py, left, py, { ...st, width: 1.5 });
    ctx.text(t.label, left - 8, py, { size: small, anchor: 'end', valign: 'middle' });
  }

  if (spec.legend && kind !== 'bar') {
    const items = (spec.series ?? []).filter((s) => s.label);
    let ly = top + 4;
    const lx = right - Math.max(...items.map((s) => ctx.measure(s.label, small))) - 34;
    for (const s of items) {
      if (kind === 'scatter') pen.circle(lx + 11, ly + small * 0.5, s.radius ?? 3, { color: s.color ?? spec.color, fill: s.color ?? spec.color ?? '#000' });
      else pen.line(lx, ly + small * 0.5, lx + 22, ly + small * 0.5, { color: s.color ?? spec.color, dashed: s.dashed });
      ctx.text(s.label, lx + 28, ly, { size: small });
      ly += small * 1.4;
    }
  }

  for (const a of spec.annotations ?? []) {
    const px = mapX(a.at[0]), py = mapY(a.at[1]);
    ctx.label({ text: a.text, x: px + (a.dx ?? 40), y: py + (a.dy ?? -40), to: [px, py], size: a.size ?? small, color: a.color });
  }

  return { bbox: { x1: X, y1: Y, x2: X + W, y2: Y + H }, plot: { left, right, top, bottom }, mapX, mapY };
}
