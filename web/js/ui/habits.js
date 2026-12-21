/** Habits: chosen cards, library, custom editor, unit-aware log, curve decisions. */
import { h } from './dom.js';
import { Surface, PageHeader, Button, Chip, Meter, TextField, NumberField, SelectField, Sheet, EmptyState, Alert } from './components.js';
import { humanDuration } from '../core/time.js';
import { createLibraryHabits, validateHabitDraft } from '../core/habits.js';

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

    // Three states of one thing, side by side: no row of competing buttons.
    const logRow = h('div', { class: 'segmented', role: 'group', 'aria-label': habit.label });
    const states = [
      ['done', T('habits.done'), habit.current],
      ['partial', T('habits.partial'), Math.round(habit.current / 2)],
      ['skipped', T('habits.skipped'), undefined],
      ['unknown', T('habits.unknown'), undefined],
    ];
    for (const [status, label, value] of states) {
      const on = Boolean(logged && logged.status === status);
      const seg = h('button', {
        class: 'seg' + (on ? ' is-on seg-accent' : ''),
        type: 'button',
        'aria-pressed': on ? 'true' : 'false',
        text: label,
      });
      seg.addEventListener('click', () => app.logHabit(habit.id, status, value));
      logRow.append(seg);
    }
    card.append(logRow);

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
