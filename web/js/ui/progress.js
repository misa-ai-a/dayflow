/** Progress: period switch, coverage vs completion, pillars, sleep, table, journal, changes. */
import { h } from './dom.js';
import { Surface, PageHeader, Button, Chip, Meter, EmptyState, ProgressRing } from './components.js';
import { humanDuration } from '../core/time.js';
import { renderScreenTimeCard } from './screentime.js';
import { MetricsSection } from './metrics-view.js';

const PERIODS = [
  ['day', 'progress.day'],
  ['week', 'progress.week'],
  ['month30', 'progress.month'],
  ['calendarMonth', 'progress.calendarMonth'],
];

export function renderProgress(ctx) {
  const { app, state, T } = ctx;
  const wrap = h('div', { class: 'stack' });
  const wide = h('div', { class: 'col-wide stack' });
  const side = h('div', { class: 'col-side stack' });
  wrap.append(wide, side);

  wide.append(PageHeader(T('progress.title')));
  const head = Surface('');
  const chips = h('div', { class: 'row-flex' });
  for (const [key, label] of PERIODS) {
    chips.append(Chip(T(label), { selected: state.progressPeriod === key, onClick: () => app.setPeriod(key) }));
  }
  head.append(chips);
  wide.append(head);

  const period = app.period(state.progressPeriod);
  const kpis = Surface(period.label);
  if (period.status === 'no-data') {
    kpis.append(EmptyState(T('progress.noData')));
  } else {
    kpis.append(ProgressRing(period.completion, 'Completion', period.done + ' of ' + period.known + ' known'));
    const grid = h('div', { class: 'kpi-grid' });
    grid.append(h('div', { class: 'kpi' }, h('strong', { text: String(period.done) }), h('span', { text: 'done' })));
    grid.append(h('div', { class: 'kpi' }, h('strong', { text: String(period.partial) }), h('span', { text: 'partly' })));
    grid.append(h('div', { class: 'kpi' }, h('strong', { text: String(period.skipped) }), h('span', { text: 'skipped' })));
    grid.append(h('div', { class: 'kpi' }, h('strong', { text: String(period.unknown) }), h('span', { text: 'unknown' })));
    kpis.append(grid);
    kpis.append(Meter({ value: period.coverage, label: T('progress.coverageShort'), tone: 'quiet' }));
    kpis.append(Meter({ value: period.partialRate, label: T('progress.partialShort'), tone: 'warn' }));
    kpis.append(h('p', { class: 'small dim', text: T('progress.grace', { used: period.grace.used }) }));
  }
  wide.append(kpis);
  wide.append(MetricsSection(ctx));

  const pillars = Surface(T('progress.pillars'));
  const grid = h('div', { class: 'pillars' });
  for (const pillar of period.pillars || []) {
    grid.append(h('div', { class: 'pillar' }, h('strong', { text: pillar.label }), h('span', { text: T('progress.level', { name: pillar.level, count: pillar.successes }) })));
  }
  pillars.append(grid);
  pillars.append(h('p', { class: 'small dim', text: 'Levels come from confirmed successes (0, 7, 21, 30). Unknown days never subtract and never count.' }));
  wide.append(pillars);

  const sleep = Surface(T('progress.sleep', { actual: period.sleep.averageMinutes ? humanDuration(period.sleep.averageMinutes) : '—', target: humanDuration(period.sleep.targetMinutes) }));
  if (period.sleep.status === 'no-data') sleep.append(EmptyState('No confirmed sleep entries in this period.'));
  else {
    sleep.append(Meter({ value: Math.min(1, period.sleep.averageMinutes / period.sleep.targetMinutes), label: T('progress.sleep', { actual: humanDuration(period.sleep.averageMinutes), target: humanDuration(period.sleep.targetMinutes) }) }));
    sleep.append(h('p', { class: 'small muted', text: period.sleep.adequateNights + ' of ' + period.sleep.nights + ' nights reached the target within 30 minutes.' }));
  }
  wide.append(sleep);

  // accessible table alternative
  const tableCard = Surface(T('progress.table'));
  const details = h('details');
  details.append(h('summary', { text: T('progress.table') }));
  const table = h('table', { class: 'data' });
  const thead = h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: 'Day' }), h('th', { scope: 'col', text: 'Done' }), h('th', { scope: 'col', text: 'Known' }), h('th', { scope: 'col', text: 'Coverage' })));
  table.append(thead);
  const tbody = h('tbody');
  const days = Object.values(state.days).filter((d) => d.date >= period.from && d.date <= period.to).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 31);
  for (const day of days) {
    const s = app.summaryFor(day.date);
    tbody.append(h('tr', {}, h('td', { text: day.date }), h('td', { text: String(s.done) }), h('td', { text: String(s.known) }), h('td', { text: s.coverage == null ? '—' : Math.round(s.coverage * 100) + '%' })));
  }
  table.append(tbody);
  details.append(table);
  tableCard.append(details);
  wide.append(tableCard);

  const journal = Surface(T('progress.journal'));
  const entries = Object.values(state.journal).sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!entries.length) journal.append(EmptyState('No reflections yet.'));
  else {
    const archive = h('div', { class: 'journal-archive' });
    for (const entry of entries.slice(0, 14)) {
      const det = h('details');
      det.append(h('summary', { text: entry.date + ' · ' + ((entry.fields && entry.fields.best) || '—') }));
      const fields = entry.fields || {};
      for (const [key, label] of [['best', 'Best moment'], ['improve', 'Improve'], ['tomorrow', 'Tomorrow'], ['mood', 'Mood'], ['obstacle', 'Obstacle'], ['lesson', 'Lesson']]) {
        if (fields[key]) det.append(h('p', { class: 'small', text: label + ': ' + fields[key] }));
      }
      archive.append(det);
    }
    journal.append(archive);
  }
  wide.append(journal);

  side.append(renderScreenTimeCard(ctx));

  const changes = Surface(T('progress.changes'));
  const rows = state.events.filter((e) => e.status).slice(-20).reverse();
  if (!rows.length) changes.append(EmptyState('No recorded changes yet.'));
  for (const row of rows) {
    changes.append(h('p', { class: 'small muted', text: row.date + ' · ' + (row.label || row.taskKey) + ' → ' + row.status + (row.recordedAt ? ' · recorded ' + row.recordedAt.slice(11, 16) : '') }));
  }
  side.append(changes);

  const pillars2 = Surface('Today');
  const todaySummary = app.summaryFor(state.today);
  pillars2.append(h('p', { text: T('progress.completion', { percent: todaySummary.completion == null ? '—' : Math.round(todaySummary.completion * 100) }) }));
  pillars2.append(Button(T('plan.title'), () => app.setView('plan'), { small: true, kind: 'ghost' }));
  side.append(pillars2);

  return wrap;
}
