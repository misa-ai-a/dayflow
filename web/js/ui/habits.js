/** Habits: chosen cards, library, custom editor, unit-aware log, curve decisions. */
import { h } from './dom.js';
import { Surface, PageHeader, Button, Chip, Meter, TextField, NumberField, SelectField, Sheet, EmptyState, Alert, RowMenu } from './components.js';
import { humanDuration } from '../core/time.js';
import { createLibraryHabits, validateHabitDraft } from '../core/habits.js';
import { icon } from './icons.js';

export function renderHabits(ctx) {
  const { app, state, T } = ctx;
  const wrap = h('div', { class: 'stack' });
  const wide = h('div', { class: 'col-wide stack' });
  const side = h('div', { class: 'col-side stack' });
  wrap.append(wide, side);

  const habits = state.habits.filter((habit) => !habit.archivedAt);
  const decisions = app.habitDecisions();
  const today = state.selectedDate;

  const yours = Surface('');
  wide.append(PageHeader(T('nav.habits'), { aside: String(habits.length) }));
  if (!habits.length) {
    yours.append(EmptyState(T('habits.library'), Button('Load the starter library', async () => { await app.ensureHabits(); app.emit(); }, { small: true, kind: 'primary' })));
  }
  for (const habit of habits) {
    const decision = decisions.find((d) => d.habitId === habit.id);
    const logged = app.habitHistory(habit.id).find((e) => e.date === today);
    const card = h('article', { class: 'habit' });
    const head = h('div', { class: 'spread' });
    head.append(h('h3', { text: habit.label }));
    head.append(h('span', { class: 'tag', text: habit.unit }));
    card.append(head);
    const progress = habit.direction === 'decrease'
      ? Math.max(0, Math.min(1, habit.target / Math.max(1, habit.current)))
      : Math.max(0, Math.min(1, habit.current / Math.max(1, habit.target)));
    card.append(h('p', { class: 'small muted', text: T('habits.current', { value: habit.current, unit: habit.unit }) + ' · ' + T('habits.target', { value: habit.target, unit: habit.unit }) + ' · ' + Math.round(progress * 100) + '%' }));

    // One row per habit: the state it is in, one check, and the rest behind a menu.
    // Four identical segmented controls down the screen was noise, not choice.
    const stateLabel = logged
      ? ({ done: T('habits.done'), partial: T('habits.partial'), skipped: T('habits.skipped'), unknown: T('habits.unknown') }[logged.status] || T('habits.unknown'))
      : 'Not logged yet';
    const logRow = h('div', { class: 'habit-log' });
    logRow.append(h('span', { class: 'habit-state' + (logged ? ' is-set' : ''), text: stateLabel }));
    const controls = h('div', { class: 'row-flex' });
    const check = h('button', {
      class: 'habit-check' + (logged && logged.status === 'done' ? ' is-on' : ''),
      type: 'button',
      'aria-label': T('habits.done') + ': ' + habit.label,
      'aria-pressed': logged && logged.status === 'done' ? 'true' : 'false',
    });
    check.innerHTML = icon('check');
    // Done is progress, not a tick: a counted habit moves up by one step and
    // stops at its target.
    check.addEventListener('click', () => {
      const from = logged && logged.value != null ? Number(logged.value) : Number(habit.current || 0);
      const step = Number(habit.step || 1);
      const target = Math.max(1, Number(habit.target || 1));
      const value = Math.max(1, Math.min(target, from + step));
      app.logHabit(habit.id, 'done', value);
    });
    controls.append(check);
    controls.append(RowMenu(habit, [
      [T('habits.partial'), () => app.logHabit(habit.id, 'partial', Math.round(habit.current / 2))],
      [T('habits.skipped'), () => app.logHabit(habit.id, 'skipped')],
      [T('habits.unknown'), () => app.logHabit(habit.id, 'unknown')],
    ], { more: T('common.more') }));
    logRow.append(controls);

    // The number itself is editable: minus, a typed amount, plus. A habit you
    // cannot count is a checkbox, not a habit.
    const amountRow = h('div', { class: 'habit-amount' });
    const step = Number(habit.step || 1);
    const target = Math.max(1, Number(habit.target || 1));
    const currentValue = logged && logged.value != null ? Number(logged.value) : Number(habit.current || 0);
    const amount = h('input', {
      class: 'habit-amount-input', type: 'number', inputmode: 'decimal',
      min: '0', step: String(step), value: String(currentValue),
      'aria-label': habit.label + ' ' + (habit.unit || ''),
    });
    const commit = (value) => {
      const v = Math.max(0, Number(value) || 0);
      app.logHabit(habit.id, v >= target ? 'done' : 'partial', v);
    };
    const dec = h('button', { class: 'habit-step', type: 'button', 'aria-label': 'Less', text: '−' });
    dec.addEventListener('click', () => commit(Math.max(0, currentValue - step)));
    const inc = h('button', { class: 'habit-step', type: 'button', 'aria-label': 'More', text: '+' });
    inc.addEventListener('click', () => commit(currentValue + step));
    amount.addEventListener('change', () => commit(amount.value));
    amountRow.append(dec, amount, h('span', { class: 'habit-unit', text: habit.unit || '' }), inc);
    card.append(amountRow);

    if (decision) {
      if (decision.decision === 'grow') {
        card.append(Alert('info', T('habits.curveGrow', { value: decision.next, unit: habit.unit }), Button(T('habits.accept'), () => app.acceptHabitDecision(habit.id), { small: true, kind: 'primary' })));
      } else if (decision.decision === 'ease') {
        card.append(Alert('warn', T('habits.curveEase', { value: decision.next, unit: habit.unit }), Button(T('habits.accept'), () => app.acceptHabitDecision(habit.id), { small: true, kind: 'primary' })));
      } else if (decision.decision === 'pause') {
        const why = decision.reason === 'illness' ? 'being unwell' : decision.reason === 'inadequate-sleep' ? 'short sleep' : decision.reason;
        card.append(Alert('info', T('habits.curvePause', { reason: why })));
      } else if (decision.reason === 'insufficient-evidence') {
        card.append(h('p', { class: 'small dim', text: T('habits.sparse') }));
      } else {
        card.append(h('p', { class: 'small dim', text: T('habits.curveHold', { value: decision.next, unit: habit.unit }) }));
      }
    }
    // The log row closes the card: state, one check, the rest behind a menu.
    card.append(logRow);
    yours.append(card);
  }
  wide.append(yours);

  const library = Surface(T('habits.library'));
  const existing = new Set(state.habits.map((x) => x.label));
  const chips = h('div', { class: 'row-flex' });
  for (const entry of createLibraryHabits()) {
    if (existing.has(entry.label)) continue;
    chips.append(Chip(entry.label, {
      onClick: async () => { await app.addHabit({ ...entry, label: entry.label }); app.toast(entry.label + ' added'); },
    }));
  }
  library.append(chips.childElementCount ? chips : h('p', { class: 'muted', text: 'Everything in the library is already on your list.' }));
  library.append(Button(T('habits.custom'), () => openHabitEditor(ctx), { small: true, kind: 'ghost' }));
  wide.append(library);

  const paused = state.habits.filter((habit) => habit.archivedAt);
  if (paused.length) {
    const archived = Surface('Archived');
    for (const habit of paused) archived.append(h('p', { class: 'small muted', text: habit.label }));
    side.append(archived);
  }

  const manage = Surface('Manage');
  for (const habit of habits) {
    const row = h('div', { class: 'row-flex' });
    row.append(h('span', { class: 'small', text: habit.label }));
    row.append(Button(T('habits.pause'), () => app.pauseHabit(habit.id, !habit.pausedAt), { small: true, kind: 'ghost' }));
    row.append(Button(T('habits.archive'), () => app.archiveHabit(habit.id), { small: true, kind: 'ghost' }));
    manage.append(row);
  }
  side.append(manage);
  return wrap;
}

function openHabitEditor(ctx) {
  const { app, T } = ctx;
  const draft = { label: '', unit: 'min', direction: 'increase', start: 5, target: 20, step: 5, anchor: '', micro: '' };
  const body = h('div', { class: 'stack' });
  body.append(TextField(T('habits.custom'), '', (v) => { draft.label = v; }));
  body.append(TextField(T('habits.unit'), 'min', (v) => { draft.unit = v; }));
  body.append(SelectField(T('habits.direction'), 'increase', [
    { value: 'increase', label: 'Increase' }, { value: 'decrease', label: 'Decrease' }, { value: 'maintain', label: 'Maintain' },
  ], (v) => { draft.direction = v; }));
  body.append(NumberField(T('habits.baseline'), 5, (v) => { draft.start = v; }, { min: 0, max: 1000 }));
  body.append(NumberField(T('habits.targetField'), 20, (v) => { draft.target = v; }, { min: 0, max: 1000 }));
  body.append(NumberField(T('habits.speed'), 5, (v) => { draft.step = v; }, { min: 1, max: 500 }));
  body.append(TextField(T('habits.anchor'), '', (v) => { draft.anchor = v; }, { placeholder: 'after dinner' }));
  body.append(TextField(T('habits.micro'), '', (v) => { draft.micro = v; }, { placeholder: 'one page' }));
  const errors = h('div', { class: 'stack' });
  body.append(errors);
  body.append(Button(T('common.save'), async () => {
    const check = validateHabitDraft(draft);
    errors.replaceChildren(...check.errors.map((message) => Alert('error', message)));
    if (!check.ok) return;
    await app.addHabit(draft);
    document.querySelector('dialog.sheet')?.close();
  }, { kind: 'primary' }));
  Sheet(T('habits.custom'), body);
}
