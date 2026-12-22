/**
 * Charts, drawn by hand as SVG. No library: this app runs offline, and a chart
 * that needs a bundle is a chart that breaks on a cold start.
 *
 * House rules for every chart here:
 * - real pixel coordinates (the caller measures the host), so strokes never
 *   stretch with the viewBox
 * - one path per series instead of one node per data point
 * - animation is transform / dash offset / opacity only, 300ms, once
 * - the accent family is the only colour: base, 60%, 25%
 */
import { T } from '../core/i18n.js';
const NS = 'http://www.w3.org/2000/svg';

let uid = 0;
const nextId = () => 'ch' + (++uid);

function svgEl(name, attrs = {}) {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null) continue;
    node.setAttribute(key, String(value));
  }
  return node;
}

function htmlEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function fmt(value, unit) {
  if (value == null) return '—';
  if (unit === 'min') return value >= 60 ? (Math.floor(value / 60) + 'h ' + (value % 60 ? (value % 60) + 'm' : '')).trim() : value + 'm';
  if (unit === 'pct') return value + '%';
  if (!unit || unit === 'count') return String(value);
  return String(value) + ' ' + unit;
}

/**
 * Accent gradient. Colour comes from the theme token and only the opacity
 * moves, so the fill keeps the accent hue instead of turning grey.
 */
function accentGradient(defs, fromOpacity, toOpacity, vertical = true) {
  const id = nextId();
  const grad = svgEl('linearGradient', {
    id, x1: 0, y1: 0, x2: vertical ? 0 : 1, y2: vertical ? 1 : 0,
  });
  grad.append(svgEl('stop', { offset: '0%', 'stop-color': 'var(--accent)', 'stop-opacity': fromOpacity }));
  grad.append(svgEl('stop', { offset: '100%', 'stop-color': 'var(--accent)', 'stop-opacity': toOpacity }));
  defs.append(grad);
  return 'url(#' + id + ')';
}

/** Catmull-Rom through the points, written out as cubic beziers. */
function smoothPath(points, tension = 0.12) {
  if (!points.length) return '';
  if (points.length === 1) return 'M ' + points[0].x + ' ' + points[0].y;
  let d = 'M ' + points[0].x + ' ' + points[0].y;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] || points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] || p2;
    const c1x = p1.x + (p2.x - p0.x) * tension;
    const c1y = p1.y + (p2.y - p0.y) * tension;
    const c2x = p2.x - (p3.x - p1.x) * tension;
    const c2y = p2.y - (p3.y - p1.y) * tension;
    d += ' C ' + c1x.toFixed(2) + ' ' + c1y.toFixed(2) + ', ' + c2x.toFixed(2) + ' ' + c2y.toFixed(2) + ', ' + p2.x.toFixed(2) + ' ' + p2.y.toFixed(2);
  }
  return d;
}

/** Runs of consecutive days that have a value: a gap is a gap, not a zero. */
function runs(series) {
  const out = [];
  let run = [];
  series.forEach((row, index) => {
    if (row.value == null) {
      if (run.length) out.push(run);
      run = [];
      return;
    }
    run.push({ row, index });
  });
  if (run.length) out.push(run);
  return out;
}

/** Scale top: the target is the ceiling when there is one, so a full day
 *  actually reaches the top of the plot instead of floating in the middle. */
function scaleMax(values, target) {
  const top = Math.max(0, ...values);
  if (target) return Math.max(target * 1.02, top);
  return niceMax(top * 1.1);
}

function niceMax(value) {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(value)));
  const scaled = value / pow;
  const step = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10;
  return step * pow;
}

/**
 * The hero trend: a smooth curve with a soft fill under it, today's point
 * marked, and a finger that scrubs the line.
 */
export function AreaChart(options) {
  const {
    series, target = null, width = 320, height = 132, label = 'Trend',
    onScrub = null, unit = null,
  } = options;
  const w = Math.max(120, Math.round(width));
  const h = Math.max(72, Math.round(height));
  const padTop = 26;
  const padBottom = 6;
  const plotH = h - padTop - padBottom;

  const values = series.map((row) => (row.value == null ? 0 : row.value));
  const max = scaleMax(values, target) || 1;
  const n = Math.max(1, series.length - 1);
  const xOf = (index) => (index / n) * (w - 8) + 4;
  const yOf = (value) => padTop + plotH - (Math.max(0, value) / max) * plotH;

  const svg = svgEl('svg', {
    class: 'chart-area', viewBox: '0 0 ' + w + ' ' + h, width: '100%', height: h,
    role: 'img', 'aria-label': label,
  });
  const defs = svgEl('defs');
  svg.append(defs);
  const fillPaint = accentGradient(defs, 0.3, 0);
  const linePaint = accentGradient(defs, 0.85, 1, false);

  // One gridline at most: the target guide when there is one, otherwise a
  // single hairline at the top of the plot.
  if (!target) {
    svg.append(svgEl('line', {
      x1: 0, x2: w, y1: padTop - 8, y2: padTop - 8, class: 'chart-hairline',
    }));
  }

  if (target) {
    const y = yOf(target);
    svg.append(svgEl('line', { x1: 0, x2: w, y1: y, y2: y, class: 'chart-target-line' }));
  }

  const areaGroup = svgEl('g', { class: 'chart-area-fill' });
  const lineGroup = svgEl('g', { class: 'chart-area-line' });
  for (const run of runs(series)) {
    const points = run.map((entry) => ({ x: xOf(entry.index), y: yOf(entry.row.value) }));
    const line = smoothPath(points);
    if (points.length > 1) {
      const base = yOf(0);
      const area = line + ' L ' + points[points.length - 1].x.toFixed(2) + ' ' + base + ' L ' + points[0].x.toFixed(2) + ' ' + base + ' Z';
      areaGroup.append(svgEl('path', { d: area, fill: fillPaint, class: 'chart-area-path' }));
    }
    lineGroup.append(svgEl('path', { d: line, fill: 'none', stroke: linePaint, class: 'chart-line-path' }));
    if (points.length === 1) {
      areaGroup.append(svgEl('circle', { cx: points[0].x, cy: points[0].y, r: 3, class: 'chart-line-dot' }));
    }
  }
  svg.append(areaGroup, lineGroup);

  // A day with no entry is not a zero: the line breaks, and a dashed connector
  // keeps the trend readable without pretending there was data.
  const gapGroup = svgEl('g', { class: 'chart-gap' });
  const allRuns = runs(series);
  for (let i = 1; i < allRuns.length; i += 1) {
    const before = allRuns[i - 1][allRuns[i - 1].length - 1];
    const after = allRuns[i][0];
    if (!before || !after) continue;
    gapGroup.append(svgEl('line', {
      x1: xOf(before.index), y1: yOf(before.row.value),
      x2: xOf(after.index), y2: yOf(after.row.value),
      class: 'chart-gap-line',
    }));
  }
  svg.append(gapGroup);

  // today: halo, dot, and its value above the point
  const lastIndex = (() => {
    for (let i = series.length - 1; i >= 0; i -= 1) if (series[i].value != null) return i;
    return -1;
  })();
  const dot = svgEl('g', { class: 'chart-dot' });
  const halo = svgEl('circle', { r: 9, class: 'chart-dot-halo' });
  const core = svgEl('circle', { r: 4, class: 'chart-dot-core' });
  const valueText = svgEl('text', { class: 'chart-dot-label', 'text-anchor': 'middle' });
  dot.append(halo, core, valueText);
  svg.append(dot);

  const placeDot = (index) => {
    const row = series[index];
    if (!row || row.value == null) { dot.setAttribute('opacity', '0'); return; }
    const x = xOf(index);
    const y = yOf(row.value);
    dot.setAttribute('opacity', '1');
    halo.setAttribute('cx', x); halo.setAttribute('cy', y);
    core.setAttribute('cx', x); core.setAttribute('cy', y);
    valueText.setAttribute('x', Math.min(w - 22, Math.max(22, x)));
    valueText.setAttribute('y', Math.max(14, y - 14));
    valueText.textContent = fmt(row.value, unit);
  };
  if (lastIndex >= 0) placeDot(lastIndex);

  // scrub: the finger picks the nearest day, releasing returns to today
  const hit = svgEl('rect', { x: 0, y: 0, width: w, height: h, fill: 'transparent', class: 'chart-hit' });
  svg.append(hit);
  let scrubbing = false;
  const indexAt = (clientX) => {
    const box = svg.getBoundingClientRect();
    if (!box.width) return lastIndex;
    const ratio = Math.min(1, Math.max(0, (clientX - box.left) / box.width));
    return Math.round(ratio * n);
  };
  const pick = (clientX) => {
    const index = indexAt(clientX);
    const row = series[index];
    placeDot(index);
    if (onScrub) onScrub(row || null);
  };
  const release = () => {
    if (!scrubbing) return;
    scrubbing = false;
    if (lastIndex >= 0) placeDot(lastIndex);
    if (onScrub) onScrub(null);
  };
  hit.addEventListener('pointerdown', (event) => {
    scrubbing = true;
    if (hit.setPointerCapture) hit.setPointerCapture(event.pointerId);
    pick(event.clientX);
  });
  hit.addEventListener('pointermove', (event) => { if (scrubbing) pick(event.clientX); });
  hit.addEventListener('pointerup', release);
  hit.addEventListener('pointercancel', release);
  hit.addEventListener('pointerleave', release);

  const wrap = htmlEl('div', 'chart-wrap chart-wrap-area');
  wrap.append(svg);
  return wrap;
}

/** Bars with rounded caps, a target guide, and today standing out. */
export function Bars(options) {
  const {
    series, target = null, width = 320, height = 128, label = 'Chart',
    unit = null, onPick = null, today = null,
  } = options;
  const w = Math.max(120, Math.round(width));
  const h = Math.max(72, Math.round(height));
  const padTop = 18;
  const padBottom = 4;
  const plotH = h - padTop - padBottom;
  const max = scaleMax(series.map((row) => row.value || 0), target) || 1;
  const slot = w / Math.max(1, series.length);
  const barW = Math.max(3, Math.min(18, slot * 0.62));
  const radius = Math.min(6, barW / 2);
  const yOf = (value) => padTop + plotH - (Math.max(0, value) / max) * plotH;

  const svg = svgEl('svg', {
    class: 'chart-bars', viewBox: '0 0 ' + w + ' ' + h, width: '100%', height: h,
    role: 'img', 'aria-label': label,
  });
  const defs = svgEl('defs');
  svg.append(defs);
  const solid = accentGradient(defs, 0.92, 1);
  const muted = accentGradient(defs, 0.34, 0.14);

  if (target) {
    const y = yOf(target);
    svg.append(svgEl('line', { x1: 0, x2: w, y1: y, y2: y, class: 'chart-target-line' }));
    const tag = svgEl('text', { x: 0, y: Math.max(10, y - 6), class: 'chart-target-label', 'text-anchor': 'start' });
    tag.textContent = 'target';
    svg.append(tag);
  }

  series.forEach((row, index) => {
    if (row.value == null) return; // a day with no entry draws nothing
    const isToday = today && row.date === today;
    const x = index * slot + (slot - barW) / 2;
    const top = yOf(row.value);
    const height = Math.max(4, padTop + plotH - top);
    const y = padTop + plotH - height;
    const d = 'M ' + x + ' ' + (y + height)
      + ' L ' + x + ' ' + (y + radius)
      + ' Q ' + x + ' ' + y + ' ' + (x + radius) + ' ' + y
      + ' L ' + (x + barW - radius) + ' ' + y
      + ' Q ' + (x + barW) + ' ' + y + ' ' + (x + barW) + ' ' + (y + radius)
      + ' L ' + (x + barW) + ' ' + (y + height) + ' Z';
    const bar = svgEl('path', {
      d,
      fill: isToday ? solid : muted,
      class: 'chart-bar' + (isToday ? ' is-today' : ''),
      style: 'animation-delay:' + Math.min(180, index * 22) + 'ms',
    });
    if (onPick) {
      bar.setAttribute('role', 'button');
      bar.setAttribute('tabindex', '0');
      bar.setAttribute('aria-label', row.date + (row.value == null ? T('charts.noEntrySuffix') : ', ' + fmt(row.value, unit)));
      const fire = () => onPick(row);
      bar.addEventListener('click', fire);
      bar.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') fire(); });
    }
    svg.append(bar);
  });

  const ticks = htmlEl('div', 'chart-ticks');
  const first = series[0];
  const last = series[series.length - 1];
  if (first) ticks.append(htmlEl('span', null, first.date.slice(8)));
  if (last && last !== first) ticks.append(htmlEl('span', null, last.date.slice(8)));

  const wrap = htmlEl('div', 'chart-wrap');
  wrap.append(svg, ticks);
  return wrap;
}

/** A day-by-day line for one row, small enough to sit beside a label. */
export function Sparkline(options) {
  const { series, target = null, width = 92, height = 32 } = options;
  const w = Math.round(width);
  const h = Math.round(height);
  const max = scaleMax(series.map((row) => row.value || 0), target) || 1;
  const n = Math.max(1, series.length - 1);
  const xOf = (index) => (index / n) * (w - 6) + 3;
  const yOf = (value) => h - 3 - (Math.max(0, value) / max) * (h - 6);
  const svg = svgEl('svg', { class: 'spark', viewBox: '0 0 ' + w + ' ' + h, width: w, height: h, 'aria-hidden': 'true' });
  const defs = svgEl('defs');
  svg.append(defs);
  const fillPaint = accentGradient(defs, 0.32, 0);
  for (const run of runs(series)) {
    const points = run.map((entry) => ({ x: xOf(entry.index), y: yOf(entry.row.value) }));
    const line = smoothPath(points, 0.12);
    if (points.length > 1) {
      svg.append(svgEl('path', {
        d: line + ' L ' + points[points.length - 1].x.toFixed(2) + ' ' + h + ' L ' + points[0].x.toFixed(2) + ' ' + h + ' Z',
        fill: fillPaint, class: 'spark-fill',
      }));
    }
    svg.append(svgEl('path', { d: line, fill: 'none', class: 'spark-line' }));
  }
  const lastRow = [...series].reverse().find((row) => row.value != null);
  if (lastRow) {
    const index = series.indexOf(lastRow);
    svg.append(svgEl('circle', { cx: xOf(index), cy: yOf(lastRow.value), r: 2.6, class: 'spark-dot' }));
  }
  return svg;
}

/** The completion ring: gradient stroke, rounded cap, number in the middle. */
export function Ring(percent, label, sublabel, options = {}) {
  const size = options.size || 92;
  const stroke = options.stroke || 9;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, percent || 0));
  const svg = svgEl('svg', {
    class: 'ring', viewBox: '0 0 ' + size + ' ' + size, width: size, height: size,
    role: 'img', 'aria-label': label + ' ' + Math.round(p * 100) + '%',
  });
  const defs = svgEl('defs');
  svg.append(defs);
  const paint = accentGradient(defs, 0.8, 1, false);
  svg.append(svgEl('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', class: 'ring-track', 'stroke-width': stroke }));
  const arc = svgEl('circle', {
    cx: size / 2, cy: size / 2, r, fill: 'none', class: 'ring-fill', 'stroke-width': stroke,
    stroke: paint,
    'stroke-dasharray': c, 'stroke-dashoffset': c,
    'stroke-linecap': 'round',
    transform: 'rotate(-90 ' + size / 2 + ' ' + size / 2 + ')',
    style: '--ring-from:' + c.toFixed(2) + 'px;--ring-target:' + (c * (1 - p)).toFixed(2) + 'px',
  });
  svg.append(arc);
  const value = svgEl('text', { x: size / 2, y: size / 2 + (sublabel ? 4 : 7), class: 'ring-value', 'text-anchor': 'middle' });
  value.textContent = Math.round(p * 100) + '%';
  svg.append(value);
  if (sublabel) {
    const sub = svgEl('text', { x: size / 2, y: size / 2 + 20, class: 'ring-sub', 'text-anchor': 'middle' });
    sub.textContent = sublabel;
    svg.append(sub);
  }
  return svg;
}

// Four shades: nothing logged, under target, on target, past it. The legend is
// built from this list, so what it says is what the grid shows.
export const HEAT_LEVELS = [
  { level: 3, label: T('charts.aboveTarget'), test: (row) => row.value != null && row.target && row.value > row.target * 1.1 },
  { level: 2, label: 'Target pe', test: (row) => row.value != null && row.target && row.value >= row.target * 0.85 },
  { level: 1, label: T('charts.belowTarget'), test: (row) => row.value != null },
  { level: 0, label: T('charts.noEntry'), test: () => true },
];

function heatLevel(row) {
  const hit = HEAT_LEVELS.find((l) => l.test(row));
  return hit ? hit.level : 0;
}

/**
 * The month at a glance. Every cell of a level is one subpath, so ninety days
 * cost four nodes instead of ninety.
 */
export function Heatmap(options) {
  const { series, width = 300, today = null, columns = 10 } = options;
  const rows = Math.ceil(series.length / columns);
  const gap = 5;
  const cell = (width - gap * (columns - 1)) / columns;
  const radius = Math.min(6, cell / 3);
  const h = rows * cell + (rows - 1) * gap;
  const svg = svgEl('svg', {
    class: 'heat', viewBox: '0 0 ' + width + ' ' + h, width: '100%', height: h,
    role: 'img', 'aria-label': 'Last ' + series.length + ' days',
  });
  const byLevel = new Map();
  let todayBox = null;
  series.forEach((row, index) => {
    const col = index % columns;
    const line = Math.floor(index / columns);
    const x = col * (cell + gap);
    const y = line * (cell + gap);
    const level = heatLevel(row);
    const d = 'M ' + (x + radius) + ' ' + y
      + ' L ' + (x + cell - radius) + ' ' + y
      + ' Q ' + (x + cell) + ' ' + y + ' ' + (x + cell) + ' ' + (y + radius)
      + ' L ' + (x + cell) + ' ' + (y + cell - radius)
      + ' Q ' + (x + cell) + ' ' + (y + cell) + ' ' + (x + cell - radius) + ' ' + (y + cell)
      + ' L ' + (x + radius) + ' ' + (y + cell)
      + ' Q ' + x + ' ' + (y + cell) + ' ' + x + ' ' + (y + cell - radius)
      + ' L ' + x + ' ' + (y + radius)
      + ' Q ' + x + ' ' + y + ' ' + (x + radius) + ' ' + y + ' Z';
    if (!byLevel.has(level)) byLevel.set(level, []);
    byLevel.get(level).push(d);
    if (today && row.date === today) todayBox = { x, y };
  });
  for (const [level, paths] of byLevel) {
    svg.append(svgEl('path', { d: paths.join(' '), class: 'heat-path heat-' + level }));
  }
  if (todayBox) {
    svg.append(svgEl('rect', {
      x: todayBox.x - 1.5, y: todayBox.y - 1.5, width: cell + 3, height: cell + 3,
      rx: radius + 1.5, class: 'heat-today',
    }));
  }
  return svg;
}

export function HeatmapLegend() {
  const list = htmlEl('div', 'heat-legend');
  for (const level of HEAT_LEVELS) {
    const item = htmlEl('span', 'heat-legend-item');
    item.append(htmlEl('i', 'heat-swatch heat-' + level.level), htmlEl('span', null, level.label));
    list.append(item);
  }
  return list;
}

/** Stacked bars: one column per day, one segment per series. */
export function StackedBars(options) {
  const { dates, stacks, height = 120, label = 'Chart', width = 320 } = options;
  const w = Math.max(120, Math.round(width));
  const h = Math.max(72, Math.round(height));
  const totals = dates.map((date) => stacks.reduce((sum, s) => sum + (s.values[date] || 0), 0));
  const max = niceMax(Math.max(1, ...totals) * 1.04);
  const slot = w / Math.max(1, dates.length);
  const barW = Math.max(4, Math.min(22, slot * 0.56));
  const radius = Math.min(6, barW / 2);
  const svg = svgEl('svg', { class: 'chart-bars', viewBox: '0 0 ' + w + ' ' + h, width: '100%', height: h, role: 'img', 'aria-label': label });
  dates.forEach((date, index) => {
    const x = index * slot + (slot - barW) / 2;
    let cursor = h;
    const filled = stacks.filter((stack) => (stack.values[date] || 0) > 0);
    filled.forEach((stack, stackIndex) => {
      const value = stack.values[date] || 0;
      const segH = (value / max) * (h - 4);
      cursor -= segH;
      const isTop = stackIndex === filled.length - 1;
      const d = isTop
        ? 'M ' + x + ' ' + (cursor + segH) + ' L ' + x + ' ' + (cursor + radius) + ' Q ' + x + ' ' + cursor + ' ' + (x + radius) + ' ' + cursor
          + ' L ' + (x + barW - radius) + ' ' + cursor + ' Q ' + (x + barW) + ' ' + cursor + ' ' + (x + barW) + ' ' + (cursor + radius)
          + ' L ' + (x + barW) + ' ' + (cursor + segH) + ' Z'
        : 'M ' + x + ' ' + cursor + ' h ' + barW + ' v ' + segH + ' h ' + (-barW) + ' Z';
      svg.append(svgEl('path', {
        d, class: 'chart-bar chart-seg', style: 'fill: var(' + stack.color + ')',
        'aria-label': date + ' · ' + stack.label + ' ' + fmt(value, 'min'),
      }));
    });
  });
  const ticks = htmlEl('div', 'chart-ticks');
  if (dates[0]) ticks.append(htmlEl('span', null, dates[0].slice(8)));
  if (dates.length > 1) ticks.append(htmlEl('span', null, dates[dates.length - 1].slice(8)));
  const wrap = htmlEl('div', 'chart-wrap');
  wrap.append(svg, ticks);
  return wrap;
}
