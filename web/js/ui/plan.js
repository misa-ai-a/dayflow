/** Plan: timeline, add / move / split / remove, unscheduled list, conflicts, revisions. */
import { h } from './dom.js';
import { Surface, PageHeader, Button, Chip, Alert, EmptyState, TimelineRow, TextField, NumberField, TimeField, Sheet, SelectField } from './components.js';
import { openChecklistSheet } from './home.js';
import { formatClock, addDays, dayKey, weekdayOf, humanDuration, fromDayKey } from '../core/time.js';
import { REASON_TEXT } from '../core/rules.js';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function labels(T) {
  return {
    done: T('home.markDone'), partial: T('home.markPartial'), skip: T('home.markSkipped'),
    locked: T('plan.locked'), manual: T('plan.add'), minutes: (m) => humanDuration(m),
    reason: (code) => REASON_TEXT[code] || code,
    move: T('plan.move'), split: T('plan.split'), remove: T('plan.remove'),
    start: 'Start', stop: 'Stop', more: T('common.more'),
  };
}

export function renderPlan(ctx) {
  const { app, state, T } = ctx;
  const date = state.selectedDate;
  const day = app.currentDay(date);
  const wrap = h('div', { class: 'stack' });
  const wide = h('div', { class: 'col-wide stack' });
  const side = h('div', { class: 'col-side stack' });
  wrap.append(wide, side);

  // date navigation
  let longDate = date;
  try {
    longDate = new Date(date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  } catch (error) { /* keep the ISO date */ }
  wide.append(PageHeader(T('plan.title'), {
    kicker: longDate,
    aside: day.planRevision ? T('plan.revision', { n: day.planRevision }) : '',
  }));
  const nav = Surface('');
  const strip = h('div', { class: 'week-strip' });
  for (let i = -3; i <= 3; i += 1) {
    const key = addDays(date, i);
    const pill = h('button', { class: 'day-pill', type: 'button', 'aria-current': key === date ? 'date' : undefined, 'aria-label': key },
      h('span', { class: 'dow', text: DOW[weekdayOf(key)] }),
      h('strong', { text: key.slice(8) }));
    pill.addEventListener('click', () => app.setDate(key));
    strip.append(pill);
  }
  nav.append(strip);
  const navRow = h('div', { class: 'row-flex' });
  navRow.append(Button('◀', () => app.setDate(addDays(date, -1)), { small: true, kind: 'ghost', ariaLabel: 'Previous day' }));
  navRow.append(Button(T('common.today'), () => app.setDate(state.today), { small: true, kind: 'ghost' }));
  navRow.append(Button('▶', () => app.setDate(addDays(date, 1)), { small: true, kind: 'ghost', ariaLabel: 'Next day' }));
  nav.append(navRow);
  wide.append(nav);

  if (day.conflicts.length) {
    const conflictCard = Surface(T('plan.conflicts'));
    for (const c of day.conflicts) {
      conflictCard.append(Alert('warn', T('plan.conflictLine', { a: c.aLabel, b: c.bLabel, minutes: c.overlapMinutes })));
    }
    conflictCard.append(h('p', { class: 'small dim', text: 'Nothing was moved automatically. Pick one to change.' }));
    wide.append(conflictCard);
  }

  const timeline = Surface(T('plan.timeline'), { aside: day.reason || '' });
  if (!day.blocks.length) {
    timeline.append(EmptyState(T('plan.empty'), Button(T('checkin.build'), () => app.setView('home'), { small: true, kind: 'primary' })));
  } else {
    const list = h('div', { class: 'timeline' });
    for (const block of day.blocks) {
      list.append(TimelineRow(
        { ...block, startLabel: formatClock(block.start), endLabel: formatClock(block.end) },
        {
          onMark: block.locked ? null : (status) => app.markBlock(block.id, status, date),
          onStart: block.locked ? null : (b) => app.startTimer(b.id, date),
          onStop: block.locked ? null : (b) => app.stopTimer(b.id, date),
          onAddRep: block.locked ? null : (b) => app.addRep(b.id, date),
          onChecklist: block.locked ? null : (b) => openChecklistSheet(ctx, b),
          onMove: block.locked ? null : (b) => openMoveSheet(ctx, b),
          onSplit: block.locked ? null : (b) => openSplitSheet(ctx, b),
          onRemove: block.locked ? null : (b) => app.removeBlock(b.id, date),
          elapsedLabel: () => 'running',
        },
        labels(T),
      ));
    }
    timeline.append(list);
  }
  wide.append(timeline);

  if (day.unplaced.length) {
    const un = Surface(T('plan.unscheduled'), { aside: String(day.unplaced.length) });
    for (const item of day.unplaced) {
      const line = h('div', { class: 'stack' });
      line.append(h('p', { text: item.label }));
      line.append(h('p', { class: 'small muted', text: (REASON_TEXT[item.reason] || item.reason) + (item.detail ? ' (' + item.detail + ')' : '') }));
      un.append(line);
    }
    un.append(h('p', { class: 'small dim', text: 'Nothing here was compressed into a smaller window than it needs. Move something, or open a second window.' }));
    wide.append(un);
  }

  // add task
  const add = Surface(T('plan.addTask'));
  const draft = { label: '', minutes: 30 };
  add.append(TextField(T('plan.addLabel'), '', (v) => { draft.label = v; }));
  add.append(NumberField(T('plan.minutes'), 30, (v) => { draft.minutes = v; }, { min: 5, max: 480, step: 5 }));
  add.append(Button(T('plan.add'), async () => {
    try {
      await app.addBlock(draft.label, draft.minutes, date);
    } catch (error) {
      app.toast(error.message, { kind: 'error' });
    }
  }, { kind: 'primary' }));
  wide.append(add);

  // mode
  const mode = Surface(T('plan.mode'));
  const chips = h('div', { class: 'row-flex' });
  for (const [value, label] of [['normal', 'Normal'], ['recovery', 'Recovery'], ['travel', 'Travel'], ['off', 'Off'], ['low-energy', 'Low energy'], ['no-motivation', 'No motivation']]) {
    chips.append(Chip(label, { selected: state.mode.type === value, onClick: () => { app.setMode(value); app.toast(label + ' mode'); } }));
  }
  mode.append(chips);
  const untilRow = h('div', { class: 'row-flex' });
  untilRow.append(h('span', { class: 'small muted', text: 'Temporary mode ends:' }));
  for (const [label, hours] of [['tonight', 8], ['tomorrow', 24], ['never', null]]) {
    untilRow.append(Chip(label, {
      onClick: () => {
        const until = hours == null ? null : new Date(Date.now() + hours * 3600000).toISOString();
        // "never" clears the expiry on whatever mode is active; it must not
        // quietly switch the day into recovery.
        app.setMode(state.mode.type, until);
      },
    }));
  }
  mode.append(untilRow);
  mode.append(h('p', { class: 'small dim', text: 'Active mode: ' + app.activeMode() + (state.mode.until ? ' until ' + state.mode.until.slice(0, 16).replace('T', ' ') : '') }));
  side.append(mode);

  if (day.changes && day.changes.length) {
    const changes = Surface(T('progress.changes'));
    for (const change of day.changes) {
      changes.append(h('p', { class: 'small muted', text: change.id + ' · ' + change.type + ' · ' + change.reason + (change.before != null ? ' (' + change.before + ' → ' + change.after + ')' : '') }));
    }
    side.append(changes);
  }

  const diag = Surface(T('settings.diagnostics'));
  diag.append(h('p', { class: 'small muted', text: T('settings.rules') + ': ' + (day.ruleVersion || '—') }));
  diag.append(h('p', { class: 'small muted', text: 'Revision: ' + (day.revision || 0) }));
  if (state.undo) diag.append(Button(T('home.undo'), () => app.undo(), { small: true, kind: 'ghost' }));
  side.append(diag);

  return wrap;
}

function openMoveSheet(ctx, block) {
  const { app, T } = ctx;
  const body = h('div', { class: 'stack' });
  let value = formatClock(block.start);
  body.append(TimeField(T('plan.move') + ' · ' + block.label, value, (v) => { value = v; }));
  body.append(h('p', { class: 'small dim', text: 'Moving keeps the same length. Fixed commitments stay put unless you unlock them first.' }));
  body.append(Button(T('common.save'), async () => {
    try {
      const [hh, mm] = value.split(':').map(Number);
      await app.moveBlock(block.id, hh * 60 + mm);
      document.querySelector('dialog.sheet')?.close();
    } catch (error) {
      app.toast(error.message, { kind: 'error' });
    }
  }, { kind: 'primary' }));
  Sheet(T('plan.move'), body);
}

function openSplitSheet(ctx, block) {
  const { app, T } = ctx;
  const body = h('div', { class: 'stack' });
  const mid = block.start + Math.round((block.end - block.start) / 2);
  let value = formatClock(mid);
  body.append(TimeField(T('plan.split'), value, (v) => { value = v; }));
  body.append(h('p', { class: 'small dim', text: 'Splitting keeps the total time and both halves keep their own status.' }));
  body.append(Button(T('common.save'), async () => {
    try {
      const [hh, mm] = value.split(':').map(Number);
      await app.splitBlock(block.id, hh * 60 + mm);
      document.querySelector('dialog.sheet')?.close();
    } catch (error) {
      app.toast(error.message, { kind: 'error' });
    }
  }, { kind: 'primary' }));
  Sheet(T('plan.split'), body);
}
