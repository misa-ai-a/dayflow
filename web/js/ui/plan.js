/** Plan: timeline, add / move / split / remove, unscheduled list, conflicts, revisions. */
import { h } from './dom.js';
import { TASK_TYPES, DEFAULT_TYPE, inferType, kindForType, typeLabel } from '../core/tasktype.js';
import { Surface, PageHeader, Button, Chip, Alert, EmptyState, TimelineRow, TextField, NumberField, TimeField, Sheet, SelectField } from './components.js';
import { openChecklistSheet } from './home.js';
import { formatClock, addDays, dayKey, weekdayOf, humanDuration, fromDayKey, parseClock, dateLong, dateRange } from '../core/time.js';
import { REASON_TEXT } from '../core/rules.js';
import { openDoneFlow } from './doneflow.js';
import { labelFor, currentLocale } from '../core/i18n.js';
import { icon } from './icons.js';
import { changeWords } from '../core/changes.js';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Weekday names follow the language; Sunday is 7 in the dow.* keys. */
function dowName(T, day) {
  const key = 'dow.' + (day === 0 ? 7 : day);
  const text = T(key);
  return text === key ? DOW[day] : text;
}

/** A reason code in the reader's language, with the English table as the floor. */
function reasonText(T, code) {
  if (!code) return '';
  const key = 'reason.' + code;
  const text = T(key);
  return text === key ? (REASON_TEXT[code] || code) : text;
}

function shortRange(start, end) {
  return dateRange(start, end);
}

function labels(T) {
  return {
    done: T('home.markDone'), partial: T('home.markPartial'), skip: T('home.markSkipped'),
    locked: T('plan.locked'), past: T('plan.past'), manual: T('plan.add'), minutes: (m) => humanDuration(m),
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
  const longDate = dateLong(date, T);
  wide.append(PageHeader(T('plan.title'), { kicker: longDate }));
  // The week is the picker: seven days, each one a column of its own blocks,
  // so the shape of the week is readable before a single day is opened.
  const weekStart = addDays(date, -((weekdayOf(date) + 6) % 7));
  const weekEnd = addDays(weekStart, 6);
  const weekCount = Array.from({ length: 7 }, (_, i) => (state.days[addDays(weekStart, i)] || {}).blocks || []);
  // Breaks are markers, not blocks: the week count has to match the count the
  // timeline and Home show, so they are counted the same way everywhere.
  // One definition everywhere: every block the day holds, locked ones included,
  // break markers excluded.
  const realBlocks = (list) => list.filter((b) => b.kind !== 'break').length;
  const weekBlocks = weekCount.reduce((sum, list) => sum + realBlocks(list), 0);
  const week = Surface(T('ui.thisWeek'), { aside: shortRange(weekStart, weekEnd) });
  const grid = h('div', { class: 'week-grid' });
  for (let i = 0; i < 7; i += 1) {
    const key = addDays(weekStart, i);
    const blocks = weekCount[i];
    const col = h('button', {
      class: 'week-day', type: 'button', 'aria-current': key === date ? 'date' : undefined,
      'aria-label': dowName(T, weekdayOf(key)) + ' ' + key + (blocks.length ? ', ' + T('plan.blocksCount', { n: blocks.length }) : ', ' + T('plan.freeDay')),
    });
    col.append(h('span', { class: 'week-day-dow', text: dowName(T, weekdayOf(key)) }));
    col.append(h('span', { class: 'week-day-num', text: key.slice(8) }));
    const bars = h('div', { class: 'week-day-bars' });
    if (!blocks.length) bars.append(h('span', { class: 'week-day-rest' }));
    for (const block of blocks.slice(0, 8)) {
      const minutes = Math.max(1, (block.end || 0) - (block.start || 0));
      bars.append(h('span', {
        class: 'week-bar' + (block.status === 'done' ? ' is-done' : '') + (block.locked || block.source === 'lock' ? ' is-locked' : ''),
        style: { flexGrow: String(Math.min(minutes, 180)) },
      }));
    }
    col.append(bars);
    col.addEventListener('click', () => app.setDate(key));
    grid.append(col);
  }
  week.append(grid);
  week.append(h('p', { class: 'week-note', text: (weekBlocks ? T('plan.weekBlocks', { n: weekBlocks }) + ' · ' : '') + T('plan.tapDay') }));
  const navRow = h('div', { class: 'row-flex week-nav' });
  const prev = Button('', () => app.setDate(addDays(date, -1)), { small: true, kind: 'ghost', ariaLabel: T('plan.prevDay') });
  prev.innerHTML = icon('chevron-left');
  const next = Button('', () => app.setDate(addDays(date, 1)), { small: true, kind: 'ghost', ariaLabel: T('plan.nextDay') });
  next.innerHTML = icon('chevron-right');
  navRow.append(prev);
  navRow.append(Button(T('common.today'), () => app.setDate(state.today), { small: true, kind: 'ghost' }));
  navRow.append(next);
  week.append(navRow);
  wide.append(week);

  if (day.conflicts.length) {
    const conflictCard = Surface(T('plan.conflicts'));
    for (const c of day.conflicts) {
      conflictCard.append(Alert('warn', T('plan.conflictLine', { a: c.aLabel, b: c.bLabel, minutes: c.overlapMinutes })));
    }
    conflictCard.append(h('p', { class: 'small dim', text: T('ui.nothingMoved') }));
    wide.append(conflictCard);
  }

  // No engine jargon on the screen: the user sees how many blocks there are.
  // The header counts the rows the list actually draws: locked blocks are rows
  // too, and a number that disagrees with the list reads as a bug.
  const placed = (day.blocks || []).filter((b) => b.kind !== 'break').length;
  const timeline = Surface(T('plan.timeline'), { aside: placed ? T('plan.blocksCount', { n: placed }) : '' });
  if (!day.blocks.length) {
    timeline.append(EmptyState(T('plan.empty'), Button(T('checkin.build'), () => app.setView('home'), { small: true, kind: 'primary' })));
  } else {
    const list = h('div', { class: 'timeline' });
    // A day with holes in it reads as an unfinished day. Every unplanned stretch
    // of an hour or more is shown as free time, which is a real answer: it is
    // theirs, not missing.
    const wakeMin = parseClock(state.profile.wake || '07:00');
    const bedMin = parseClock(state.profile.bed || '22:00');
    const ordered = day.blocks.slice().sort((a, b) => (a.start || 0) - (b.start || 0));
    let cursor = wakeMin;
    const freeRow = (from, to) => h('div', { class: 'timeline-free' },
      h('span', { class: 'timeline-free-time', text: formatClock(from) + ' – ' + formatClock(to) }),
      h('span', { class: 'timeline-free-label', text: T('plan.free') }));
    for (const block of ordered) {
      if (Number.isInteger(block.start) && block.start - cursor >= 45) list.append(freeRow(cursor, block.start));
      if (Number.isInteger(block.end)) cursor = Math.max(cursor, block.end);
      list.append(TimelineRow(
        { ...block, startLabel: formatClock(block.start), endLabel: formatClock(block.end) },
        {
          onMark: block.locked || block.kind === 'break' ? null : (status) => {
            if (status !== 'done') { app.markBlock(block.id, status, date); return; }
            app.markBlock(block.id, 'done', date, { silent: true })
              .then(() => openDoneFlow(ctx, block, { date }));
          },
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
    if (bedMin - cursor >= 45) list.append(freeRow(cursor, bedMin));
    timeline.append(list);
  }
  wide.append(timeline);

  if (day.unplaced.length) {
    const un = Surface(T('plan.unscheduled'), { aside: String(day.unplaced.length) });
    for (const item of day.unplaced) {
      const line = h('div', { class: 'stack' });
      line.append(h('p', { text: labelFor(item.label, currentLocale()) }));
      line.append(h('p', { class: 'small muted', text: reasonText(T, item.reason) }));
      un.append(line);
    }
    un.append(h('p', { class: 'small dim', text: T('ui.nothingCompressed') }));
    wide.append(un);
  }

  // add task
  const add = Surface(T('plan.addTask'));
  const draft = { label: '', minutes: 30, type: DEFAULT_TYPE, typed: false };
  const typeRow = h('div', { class: 'chip-row', role: 'radiogroup', 'aria-label': T('plan.taskType') });
  const paintTypes = () => {
    typeRow.replaceChildren();
    for (const type of TASK_TYPES) {
      typeRow.append(Chip(typeLabel(type.key, state.locale), {
        selected: draft.type === type.key,
        onClick: () => { draft.type = type.key; draft.typed = true; paintTypes(); },
      }));
    }
  };
  paintTypes();
  add.append(TextField(T('plan.addLabel'), '', (v) => {
    draft.label = v;
    // The name guesses the type until the person picks one; after that their
    // choice stays put, even if they keep typing.
    if (!draft.typed) {
      const guessed = inferType(v);
      if (guessed !== draft.type) { draft.type = guessed; paintTypes(); }
    }
  }, { live: true }));
  add.append(h('p', { class: 'flow-q', text: T('plan.taskType') }));
  add.append(typeRow);
  add.append(NumberField(T('plan.minutes'), 30, (v) => { draft.minutes = v; }, { min: 5, max: 480, step: 5 }));
  add.append(Button(T('plan.add'), async () => {
    try {
      await app.addBlock(draft.label, draft.minutes, date, draft.type);
    } catch (error) {
      app.toast(error.message, { kind: 'error' });
    }
  }, { kind: 'primary' }));
  wide.append(add);

  // mode
  const mode = Surface(T('plan.mode'));
  const chips = h('div', { class: 'row-flex' });
  const MODE_LABELS = {
    normal: T('checkin.normal'), recovery: T('checkin.recovery'), travel: T('checkin.travel'),
    off: T('checkin.off'), 'low-energy': T('checkin.lowEnergy'), 'no-motivation': T('checkin.noMood'),
  };
  for (const [value, label] of Object.entries(MODE_LABELS)) {
    chips.append(Chip(label, { selected: state.mode.type === value, onClick: () => { app.setMode(value); app.toast(T('plan.modeSet', { mode: label })); } }));
  }
  mode.append(chips);
  const untilRow = h('div', { class: 'row-flex' });
  untilRow.append(h('span', { class: 'small muted', text: T('ui.modeEnds') }));
  for (const [label, hours] of [[T('plan.tonight'), 8], [T('plan.tomorrow'), 24], [T('plan.never'), null]]) {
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
  mode.append(h('p', { class: 'small dim', text: T('ui.activeMode', { mode: MODE_LABELS[app.activeMode()] || 'Normal' }) + (state.mode.until ? ' · ' + state.mode.until.slice(0, 16).replace('T', ' ') + ' tak' : '') }));
  side.append(mode);

  if (day.changes && day.changes.length) {
    const changes = Surface(T('progress.changes'));
    for (const change of day.changes) {
      changes.append(h('p', { class: 'small muted', text: changeWords(change, state.locale) }));
    }
    side.append(changes);
  }

  const diag = Surface(T('settings.diagnostics'));
  diag.append(h('p', { class: 'small muted', text: T('settings.rules') + ': ' + (day.ruleVersion || '—') }));
  diag.append(h('p', { class: 'small muted', text: T('ui.revision', { n: day.revision || 0 }) }));
  if (state.undo) diag.append(Button(T('home.undo'), () => app.undo(), { small: true, kind: 'ghost' }));
  side.append(diag);

  return wrap;
}

function openMoveSheet(ctx, block) {
  const { app, T } = ctx;
  const body = h('div', { class: 'stack' });
  let value = formatClock(block.start);
  body.append(TimeField(T('plan.move') + ' · ' + block.label, value, (v) => { value = v; }));
  body.append(h('p', { class: 'small dim', text: T('ui.moveHint') }));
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
  body.append(h('p', { class: 'small dim', text: T('ui.splitHint') }));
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
