/**
 * Progress: one card for the week, one row per thing that has data, and a
 * detail sheet with a range switch. Charts are drawn locally (charts.js).
 *
 * Performance shape: the page is built as shells first, then each section is
 * filled from a small queue that runs a slice per frame, and sections below the
 * fold are only filled when they come close to the viewport. Opening the tab
 * paints a frame immediately instead of blocking on every aggregate.
 */
import { h } from './dom.js';
import { Surface, PageHeader, Button, Chip, Sheet, EmptyState } from './components.js';
import { addDays, humanDuration } from '../core/time.js';
import { metricDefs, metricSeries, metricSummary, overallSeries, subjectSeries, goalSeries, streaks, seriesFor } from '../core/metrics.js';
import { AreaChart, Bars, Sparkline, Ring, Heatmap, HeatmapLegend, StackedBars, fmt } from './charts.js';
import { trackerOn } from '../core/trackers.js';
import { todaySteps, stepsFor } from '../core/steps.js';

const RANGES = [['7', '7 days'], ['30', '30 days'], ['90', '90 days']];
const FRAME_BUDGET = 6;

function todayKey(ctx) {
  const { app, state } = ctx;
  return (app && typeof app.todayKey === 'function' && app.todayKey()) || state.today;
}

function labelFor(day) {
  return ['S', 'M', 'T', 'W', 'T', 'F', 'S'][new Date(day + 'T00:00:00').getDay()];
}

function widthOf(node, fallback = 320) {
  const width = node && node.getBoundingClientRect ? node.getBoundingClientRect().width : 0;
  return Math.max(140, Math.round(width || fallback));
}

/** A skeleton line, so a section that is still filling reads as loading. */
function skeleton(lines = 2) {
  const box = h('div', { class: 'skel', 'aria-hidden': 'true' });
  for (let i = 0; i < lines; i += 1) box.append(h('span', { class: 'skel-line' }));
  return box;
}

/**
 * Runs jobs one small slice per frame. Aborts the moment the page is replaced,
 * so a re-render never writes into a detached tree.
 */
function queueFor(page) {
  const jobs = [];
  let frame = null;
  const pump = () => {
    frame = null;
    const started = performance.now();
    while (jobs.length && performance.now() - started < FRAME_BUDGET) {
      if (page.isConnected === false) { jobs.length = 0; return; }
      const job = jobs.shift();
      try { job(); } catch (error) { /* one broken section must not blank the page */ }
    }
    if (jobs.length) frame = requestAnimationFrame(pump);
  };
  return (job) => {
    jobs.push(job);
    if (!frame) frame = requestAnimationFrame(pump);
  };
}

/** Fill when the section is within a screen of the viewport. */
function whenVisible(node, run) {
  if (typeof IntersectionObserver !== 'function') { run(); return; }
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.disconnect();
      run();
      return;
    }
  }, { rootMargin: '520px 0px' });
  observer.observe(node);
}

/** Readout under a chart: the scrubbed day, or the range summary. */
function readout(series, target, unit, row) {
  if (row) return labelFor(row.date) + ' ' + row.date.slice(8) + ' · ' + (row.value == null ? 'us din koi entry nahi' : fmt(row.value, unit));
  const logged = series.filter((r) => r.value != null);
  if (!logged.length) return 'Abhi data nahi';
  const hit = logged.filter((r) => target && r.value >= target).length;
  return logged.length + ' din bhare · ' + hit + ' din target pe';
}

function rangeToggle(current, onChange) {
  const row = h('div', { class: 'chip-row' });
  for (const [key, label] of RANGES) {
    row.append(Chip(label, { selected: current === key, onClick: () => onChange(key) }));
  }
  return row;
}

function statGrid(items) {
  const grid = h('div', { class: 'stat-grid' });
  for (const item of items) {
    grid.append(h('div', { class: 'stat-cell' },
      h('strong', { class: 'stat-value num', text: item.value }),
      h('span', { class: 'stat-label', text: item.label })));
  }
  return grid;
}

function detailSheet(ctx, defs, index, options = {}) {
  const def = defs[index];
  const { state } = ctx;
  const today = todayKey(ctx);
  let range = options.range || '7';
  let selected = null;
  const body = h('div', { class: 'stack' });
  const sheet = Sheet(def.label, body);
  sheet.classList.add('sheet-tall');
  // Move between things without leaving the sheet: swipe would fight the tab
  // bar, so the header carries the arrows.
  const head = sheet.querySelector('.sheet-head');
  const nav = h('div', { class: 'sheet-nav' },
    h('button', { class: 'btn btn-ghost btn-small', type: 'button', 'aria-label': 'Pichhli cheez', text: '\u2039', disabled: index === 0 ? 'true' : null }),
    h('span', { class: 'sheet-nav-pos', text: (index + 1) + ' / ' + defs.length }),
    h('button', { class: 'btn btn-ghost btn-small', type: 'button', 'aria-label': 'Agli cheez', text: '\u203a', disabled: index === defs.length - 1 ? 'true' : null }));
  const [prevBtn, , nextBtn] = nav.children;
  const go = (delta) => {
    const next = index + delta;
    if (next < 0 || next >= defs.length) return;
    sheet.close();
    sheet.remove();
    detailSheet(ctx, defs, next);
  };
  prevBtn.addEventListener('click', () => go(-1));
  nextBtn.addEventListener('click', () => go(1));
  if (head) head.insertBefore(nav, head.firstChild);
  const paint = () => {
    const days = Number(range);
    const series = seriesFor(state, def, today)(days);
    const target = def.target != null ? def.target : (series.find((r) => r.target) || {}).target || null;
    const stat = streaks(series);
    const logged = series.filter((r) => r.value != null);
    const consistency = logged.length && target ? Math.round((logged.filter((r) => r.value >= target).length / logged.length) * 100) : null;
    body.replaceChildren();
    body.append(rangeToggle(range, (key) => { range = key; selected = null; paint(); }));
    const chartHost = h('div', { class: 'chart-host' });
    body.append(chartHost);
    const readoutEl = h('p', { class: 'chart-readout' });
    body.append(readoutEl);
    const width = widthOf(chartHost, 300);
    chartHost.append(Bars({
      series, target, width, height: 150, today, unit: def.unit,
      onPick: (row) => {
        selected = row.date === selected ? null : row.date;
        readoutEl.textContent = readout(series, target, def.unit, selected ? series.find((r) => r.date === selected) : null);
      },
      label: def.label + ' chart',
    }));
    readoutEl.textContent = readout(series, target, def.unit, null);
    // The bars alone don't say which day is which: name the window under them.
    const firstDate = series.length ? series[0].date : null;
    const lastDate = series.length ? series[series.length - 1].date : null;
    if (firstDate && lastDate) {
      body.append(h('p', { class: 'chart-range', text: shortSpan(firstDate, lastDate) }));
    }
    body.append(statGrid([
      { label: 'target pe kitne din', value: consistency == null ? '—' : consistency + '%' },
      { label: 'abhi ka streak', value: stat.current + ' din' },
      { label: 'best streak', value: stat.best + ' din' },
      { label: 'din bhare', value: logged.length + ' / ' + days },
    ]));
    body.append(h('p', { class: 'section-label', text: 'Last 30 days' }));
    const heatHost = h('div', { class: 'chart-host' });
    body.append(heatHost);
    heatHost.append(Heatmap({
      series: metricSeries(state, def, 30, today),
      width: widthOf(heatHost, 300),
      today,
    }));
    body.append(HeatmapLegend());
    const list = h('div', { class: 'metric-list' });
    for (const row of series.slice().reverse().slice(0, 7)) {
      list.append(h('div', { class: 'metric-list-row' },
        h('span', { class: 'metric-list-date', text: labelFor(row.date) + ' ' + row.date.slice(8) }),
        h('span', { class: 'metric-list-value num', text: row.value == null ? 'koi entry nahi' : fmt(row.value, def.unit) })));
    }
    body.append(h('p', { class: 'section-label', text: 'This week' }), list);
  };
  paint();
  return sheet;
}

function goalDetail(ctx, goal) {
  const { state } = ctx;
  const today = todayKey(ctx);
  let range = '7';
  const body = h('div', { class: 'stack' });
  Sheet(goal.title, body);
  const paint = () => {
    const series = goalSeries(state, goal, Number(range), today);
    const planned = series.reduce((sum, r) => sum + (r.planned || 0), 0);
    const done = series.reduce((sum, r) => sum + (r.done || 0), 0);
    body.replaceChildren();
    body.append(rangeToggle(range, (key) => { range = key; paint(); }));
    const chartHost = h('div', { class: 'chart-host' });
    body.append(chartHost);
    const readoutEl = h('p', { class: 'chart-readout' });
    body.append(readoutEl);
    chartHost.append(Bars({
      series: series.map((r) => ({ ...r, value: r.value == null ? null : r.value })),
      width: widthOf(chartHost, 300), height: 140, today, unit: 'min',
      onPick: (row) => { readoutEl.textContent = readout(series, null, 'min', row); },
      label: goal.title + ' chart',
    }));
    readoutEl.textContent = readout(series, null, 'min', null);
    body.append(statGrid([
      { label: 'is range me', value: humanDuration(done) },
      { label: 'planned', value: humanDuration(planned) },
      { label: 'share', value: planned ? Math.round((done / planned) * 100) + '%' : '—' },
      { label: 'weight', value: String(goal.weight || '—') + '%' },
    ]));
  };
  paint();
}

export function renderProgress(ctx) {
  const { state, T } = ctx;
  const today = todayKey(ctx);
  const page = h('div', { class: 'stack progress-page' });
  const enqueue = queueFor(page);
  page.append(PageHeader(T('progress.title')));

  // 1. The week at a glance. The ring and the numbers are cheap and land in the
  //    first frame; the curve follows on the next one.
  const hero = Surface('This week', { className: 'progress-hero' });
  const heroTop = h('div', { class: 'hero-row' });
  const ringHost = h('div', { class: 'hero-ring' });
  const facts = h('div', { class: 'hero-facts' });
  heroTop.append(ringHost, facts);
  const chartHost = h('div', { class: 'chart-host' });
  const heroReadout = h('p', { class: 'chart-readout' });
  hero.append(heroTop, chartHost, heroReadout);
  chartHost.append(skeleton(1));
  page.append(hero);
  enqueue(() => {
    const overall = overallSeries(state, 14, today);
    // The ring is the mean of exactly the days the curve draws, so the number
    // in the ring and the shape of the line always agree.
    const shown = overall.filter((r) => r.value != null);
    const completion = shown.length ? Math.round(shown.reduce((sum, r) => sum + r.value, 0) / shown.length) : null;
    const week = overall.slice(-7).filter((r) => r.value != null);
    const hitDays = week.filter((r) => r.value != null && r.value >= 100).length;
    const overallStreak = streaks(overall, () => 100);
    ringHost.replaceChildren(
      Ring((completion || 0) / 100, 'Completion', null),
      h('span', { class: 'ring-caption', text: 'is hafte ka average' }));
    facts.replaceChildren(
      h('strong', { class: 'hero-figure num', text: overallStreak.current ? overallStreak.current + ' din ka streak' : 'koi streak nahi' }),
      h('span', { class: 'hero-sub', text: completion == null ? 'Plan banao, phir yahan dikhega' : hitDays + ' / 7 din target pe' }));
    const defaultText = '14 din · number dekhne ke liye chart pe finger chalao';
    heroReadout.textContent = defaultText;
    chartHost.replaceChildren(AreaChart({
      series: overall,
      target: 100,
      width: widthOf(chartHost),
      height: widthOf(chartHost) < 330 ? 92 : 136,
      unit: 'pct',
      label: 'Daily completion, last 14 days',
      onScrub: (row) => { heroReadout.textContent = row ? readout(overall, 100, 'pct', row) : defaultText; },
    }));
  });

  // 2. Goals: only the ones with planned time behind them.
  const goalsHost = h('div', { class: 'goals-host' });
  page.append(goalsHost);
  whenVisible(goalsHost, () => enqueue(() => {
    const goals = (state.goals || []).filter((g) => !g.state || g.state === 'active');
    const cards = goals.map((goal) => {
      const series = goalSeries(state, goal, 7, today);
      return {
        goal,
        planned: series.reduce((sum, r) => sum + (r.planned || 0), 0),
        done: series.reduce((sum, r) => sum + (r.done || 0), 0),
      };
    }).filter((row) => row.planned > 0);
    if (!cards.length) {
      if (goals.length) {
        goalsHost.replaceChildren(h('p', { class: 'goals-empty', text: 'Goals: abhi data nahi. Plan me blocks banao to yahan dikhega.' }));
      } else {
        goalsHost.remove();
      }
      return;
    }
    const card = Surface('Goals');
    const grid = h('div', { class: 'goal-grid' });
    for (const row of cards) {
      const button = h('button', { class: 'goal-tile', type: 'button' });
      button.append(Ring(row.planned ? row.done / row.planned : 0, row.goal.title, '', { size: 72, stroke: 7 }));
      button.append(h('span', { class: 'goal-name', text: row.goal.title }));
      button.append(h('span', { class: 'goal-sub num', text: humanDuration(row.done) + ' / ' + humanDuration(row.planned) }));
      button.addEventListener('click', () => goalDetail(ctx, row.goal));
      grid.append(button);
    }
    card.append(grid);
    goalsHost.replaceChildren(card);
  }));

  // 3. One row per thing, tap for the range detail.
  const each = Surface('Each thing', { subtitle: 'Aaj target ke saamne, aur pichhle hafte ka shape.' });
  const eachBody = h('div', { class: 'metric-list-body' });
  each.append(eachBody);
  eachBody.append(skeleton(3));
  page.append(each);
  whenVisible(each, () => enqueue(() => {
    const defs = metricDefs(state);
    if (!defs.length) {
      eachBody.replaceChildren(EmptyState('Abhi kuch track nahi ho raha. Habit add karo ya block plan karo.'));
      return;
    }
    const rows = h('div', { class: 'metric-rows' });
    eachBody.replaceChildren(rows);
    // One row per frame: a phone paints the first rows while the rest are
    // still being measured, instead of waiting for the slowest aggregate.
    defs.forEach((def, index) => enqueue(() => {
      if (!rows.isConnected) return;
      const summary = metricSummary(state, def, today);
      const row = h('button', { class: 'metric-row', type: 'button' });
      row.append(
        h('div', { class: 'metric-row-main' },
          h('strong', { class: 'metric-row-name', text: def.label }),
          h('span', { class: 'metric-row-value num', text: summary.today == null ? 'abhi log nahi hua' : fmt(summary.today, def.unit) + (summary.target ? ' / ' + fmt(summary.target, def.unit) : '') }),
          h('span', { class: 'metric-row-streak', text: summary.streak ? summary.streak + ' din ka streak' : (summary.hit ? summary.hit + ' / 7 din target pe' : 'is hafte target pe nahi') })),
        Sparkline({ series: summary.week, target: summary.target }));
      row.addEventListener('click', () => detailSheet(ctx, defs, index));
      rows.append(row);
    }));
  }));

  // 4. Study time by subject, stacked per day.
  const study = Surface('Study by subject');
  const studyBody = h('div', { class: 'chart-host' });
  study.append(studyBody);
  studyBody.append(skeleton(2));
  page.append(study);
  whenVisible(study, () => enqueue(() => {
    const subjects = subjectSeries(state, 7, today);
    if (!subjects.stacks.length) {
      studyBody.replaceChildren(h('p', { class: 'small dim', text: 'Abhi subject-wise data nahi. Blocks me subject bharo, phir yahan dikhega.' }));
      return;
    }
    const chartHost = h('div', { class: 'chart-host' });
    studyBody.replaceChildren(chartHost);
    chartHost.append(StackedBars({ dates: subjects.dates, stacks: subjects.stacks, width: widthOf(chartHost), height: 118, label: 'Study minutes by subject' }));
    const legend = h('div', { class: 'legend' });
    for (const stack of subjects.stacks) {
      legend.append(h('span', { class: 'legend-item' },
        h('i', { class: 'legend-dot', style: { background: 'var(' + stack.color + ')' } }),
        h('span', { text: stack.label + ' · ' + humanDuration(subjects.totals.get(stack.label) || 0) })));
    }
    studyBody.append(legend);
  }));

  // 5. Steps: the phone's own count, with the last week beside it.
  if (trackerOn(state.prefs, 'steps')) {
    const steps = Surface('Steps');
    const stepsBody = h('div', { class: 'stack' });
    steps.append(stepsBody);
    page.append(steps);
    whenVisible(steps, () => enqueue(() => {
      const today = todaySteps();
      if (!today) {
        stepsBody.replaceChildren(h('p', { class: 'small dim', text: 'Steps phone ke counter se aate hain. Is build me counter nahi hai.' }));
        return;
      }
      const series = [];
      for (let i = 6; i >= 0; i -= 1) {
        const date = addDays(todayKey(ctx), -i);
        const value = date === today.date ? today.steps : stepsFor(date);
        series.push({ date, value: value == null ? null : value, target: null, logged: value != null });
      }
      const head = h('div', { class: 'steps-head' });
      head.append(h('strong', { class: 'steps-value num', text: today.steps.toLocaleString('en-IN') }), h('span', { class: 'steps-unit', text: 'steps aaj' }));
      const chartHost = h('div', { class: 'chart-host' });
      stepsBody.replaceChildren(head, chartHost);
      chartHost.append(Sparkline({ series, width: widthOf(chartHost), height: 40 }));
    }));
  }

  // 6. Screen time: only when the device actually reports it.
  const screenTracked = state.prefs && state.prefs.tracking && state.prefs.tracking.screen;
  const screen = Surface('Screen time');
  screen.append(h('p', { class: 'small dim', text: screenTracked ? 'App-wise screen time device se aata hai. Abhi koi entry nahi.' : 'Screen time abhi track nahi ho raha. Settings me on karo, phir per-app chart yahan aayega.' }));
  page.append(screen);

  return page;
}

/** "16 - 22 Dec", the window the bars cover, said once. */
function shortSpan(from, to) {
  try {
    const day = (key) => String(Number(String(key).slice(8, 10)));
    const month = (key) => new Date(key + 'T12:00:00').toLocaleDateString(undefined, { month: 'short' });
    const sameMonth = String(from).slice(0, 7) === String(to).slice(0, 7);
    return (sameMonth ? day(from) : day(from) + ' ' + month(from)) + ' – ' + day(to) + ' ' + month(to);
  } catch (error) {
    return from + ' – ' + to;
  }
}
