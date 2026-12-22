/** Progress per tracked thing: one row each, tap for the day list and history. */
import { h } from './dom.js';
import { Surface, Sheet } from './components.js';
import { addDays, humanDuration } from '../core/time.js';
import { metricDefs, metricSeries, metricSummary } from '../core/metrics.js';
import { T } from '../core/i18n.js';

function ratio(value, target) {
  if (value == null) return null;
  if (!target) return value > 0 ? 1 : 0;
  return Math.max(0, Math.min(1, value / target));
}

function weekday(date) {
  return ['S', 'M', 'T', 'W', 'T', 'F', 'S'][new Date(date + 'T00:00:00').getDay()];
}

/** Seven small bars with a dashed target line; a missing day stays empty. */
function sparkline(summary) {
  const max = Math.max(summary.target || 0, ...summary.week.map((row) => row.value || 0), 1);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'spark');
  svg.setAttribute('viewBox', '0 0 84 34');
  svg.setAttribute('aria-hidden', 'true');
  summary.week.forEach((row, index) => {
    const height = row.value == null ? 2 : Math.max(2, Math.round((row.value / max) * 28));
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', String(index * 12 + 1));
    rect.setAttribute('y', String(32 - height));
    rect.setAttribute('width', '8');
    rect.setAttribute('height', String(height));
    rect.setAttribute('rx', '2');
    rect.setAttribute('class', 'spark-bar' + (row.value == null ? ' is-empty' : row.logged && row.target && row.value >= row.target ? ' is-hit' : ''));
    svg.append(rect);
  });
  if (summary.target) {
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    const y = 32 - Math.max(2, Math.round((summary.target / max) * 28));
    line.setAttribute('x1', '0');
    line.setAttribute('x2', '84');
    line.setAttribute('y1', String(y));
    line.setAttribute('y2', String(y));
    line.setAttribute('class', 'spark-target');
    svg.append(line);
  }
  return svg;
}

function todayText(def, summary) {
  if (summary.today == null) return 'not logged';
  const value = def.format(summary.today, new Date().toISOString().slice(0, 10));
  if (!summary.target) return value;
  return value + ' of ' + def.format(summary.target, new Date().toISOString().slice(0, 10));
}

function weekText(summary) {
  if (!summary.hit) return T('progress.noWeekTarget');
  return T('progress.daysOnTarget', { hit: summary.hit });
}

function detailSheet(ctx, def, today) {
  const { app, state, T } = ctx;
  const summary = metricSummary(state, def, today);
  const body = h('div', { class: 'stack' });
  body.append(h('p', { class: 'metric-detail-value', text: todayText(def, summary) }));
  body.append(h('p', { class: 'small dim', text: weekText(summary) }));

  const week = h('div', { class: 'metric-week' });
  for (const row of summary.week) {
    const column = h('div', { class: 'metric-week-col' });
    const barWrap = h('div', { class: 'metric-week-bar' });
    const fill = h('div', {
      class: 'metric-week-fill' + (row.value == null ? ' is-empty' : row.logged && row.target && row.value >= row.target ? ' is-hit' : ''),
      style: { height: (ratio(row.value, row.target == null ? summary.target : row.target) == null ? 0 : Math.max(4, ratio(row.value, row.target == null ? summary.target : row.target) * 100)) + '%' },
    });
    barWrap.append(fill);
    column.append(barWrap, h('span', { class: 'metric-week-day', text: weekday(row.date) }));
    week.append(column);
  }
  body.append(week);

  const stats = h('div', { class: 'kpi-grid' });
  const addStat = (label, value) => stats.append(h('div', { class: 'kpi' }, h('strong', { text: value }), h('span', { text: label })));
  addStat('average', summary.average == null ? 'not logged' : def.format(summary.average, today));
  addStat('best day', summary.best ? def.format(summary.best.value, summary.best.date) : 'not logged');
  addStat('days logged', summary.loggedDays + ' of 30');
  addStat(T('progress.onTargetDays'), summary.hit ? T('progress.daysOnTarget', { hit: summary.hit }) : T('progress.noWeekTarget'));
  body.append(stats);

  const heat = h('div', { class: 'heat' });
  for (const row of summary.month) {
    const level = row.value == null ? 0 : row.logged && row.target && row.value >= row.target ? 3 : row.value > 0 ? 2 : 1;
    heat.append(h('span', { class: 'heat-cell heat-' + level, title: row.date }));
  }
  body.append(h('p', { class: 'surface-title', text: T('ui.last30') }), heat, h('p', { class: 'heat-caption', text: T('ui.heatCaption') }));

  const list = h('div', { class: 'metric-list' });
  for (const row of summary.week.slice().reverse()) {
    const line = h('div', { class: 'metric-list-row' });
    line.append(
      h('span', { class: 'metric-list-date', text: weekday(row.date) + ' ' + row.date.slice(8) }),
      h('span', { class: 'metric-list-value', text: row.value == null ? 'not logged' : def.format(row.value, row.date) }),
    );
    list.append(line);
  }
  body.append(h('p', { class: 'surface-title', text: T('ui.thisWeek') }), list);
  Sheet(def.label, body);
}

export function MetricsSection(ctx) {
  const { app, state, T } = ctx;
  const today = app.todayKey ? app.todayKey() : new Date().toISOString().slice(0, 10);
  const defs = metricDefs(state);
  const section = Surface('Each thing', { subtitle: defs.length ? 'Today against your target, and how the last week went.' : null });
  if (!defs.length) {
    section.append(h('p', { class: 'small dim', text: T('ui.noMetrics') }));
    return section;
  }
  for (const def of defs) {
    const summary = metricSummary(state, def, today);
    const row = h('button', { class: 'metric-row', type: 'button' });
    row.append(
      h('div', { class: 'metric-row-main' },
        h('strong', { class: 'metric-row-name', text: def.label }),
        h('span', { class: 'metric-row-value', text: todayText(def, summary) }),
        h('span', { class: 'metric-row-streak', text: weekText(summary) }),
      ),
      sparkline(summary),
    );
    row.addEventListener('click', () => detailSheet(ctx, def, today));
    section.append(row);
  }
  return section;
}

export { humanDuration, addDays };
