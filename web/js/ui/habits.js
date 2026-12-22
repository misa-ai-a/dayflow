/** Habits: chosen cards, library, custom editor, unit-aware log, curve decisions. */
import { h } from './dom.js';
import { Surface, PageHeader, Button, Chip, Meter, TextField, NumberField, SelectField, Sheet, EmptyState, Alert, RowMenu, confirmSheet } from './components.js';
import { humanDuration, formatClock } from '../core/time.js';
import { createLibraryHabits, validateHabitDraft } from '../core/habits.js';
import { ladder, levelOf, BAND_ENTRY, undoableChange, currentTarget, isBinary, streaks } from '../core/intensity.js';
import { icon } from './icons.js';
import { habitName } from '../core/i18n.js';
import { trackerOn } from '../core/trackers.js';
import { stepsState, todaySteps, setWatching, requestStepsPermission, setManualSteps, openAppSettings, stepsDebug, sensorCheck } from '../core/steps.js';
import { movementFor, linkedMovementHabit } from '../core/metrics.js';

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

  // Steps first: it is the one number the phone fills by itself. The card only
  // says what this phone can actually do, and never invents a number.
  if (trackerOn(state.prefs, 'steps')) {
    const card = Surface('Steps');
    const reading = stepsState();
    const todayValue = todaySteps();
    if (todayValue) {
      const line = h('div', { class: 'steps-head' });
      line.append(
        h('strong', { class: 'steps-value num', text: todayValue.steps.toLocaleString('en-IN') }),
        h('span', { class: 'steps-unit', text: T('habits.stepsToday') }));
      card.append(line);
      // A number with no source is a claim: say where it came from.
      if (reading.available) card.append(h('p', { class: 'small dim', text: T('habits.stepsFromCounter') }));
    }
    if (!reading.available) {
      card.append(h('p', { class: 'small dim', text: T('habits.stepsNoCounter') }));
    } else if (reading.permission === 'prompt') {
      // A tap always answers something. Either the phone's dialog appears, or
      // the line says why it cannot, with the one button that can fix it.
      const note = h('p', { class: 'small dim' });
      if (reading.denied === true || reading.canAsk === false) {
        note.textContent = T('habits.stepsDenied');
        card.append(note);
        card.append(Button(T('habits.stepsOpenSettings'), () => {
          if (!openAppSettings()) app.toast(T('habits.stepsFailed'), { kind: 'error' });
        }, { kind: 'primary', small: true }));
      } else {
        note.textContent = T('habits.stepsPermission');
        card.append(note);
        card.append(Button(T('habits.stepsOn'), () => {
          const asked = requestStepsPermission();
          if (!asked) {
            app.toast(T('habits.stepsFailed'), { kind: 'error' });
            return;
          }
          note.textContent = T('habits.stepsAsking');
        }, { kind: 'primary', small: true }));
      }
    } else if (reading.permission === 'unavailable') {
      card.append(h('p', { class: 'small dim', text: T('habits.stepsManual') }));
      const manual = h('div', { class: 'habit-amount' });
      const input = h('input', { class: 'habit-amount-input', type: 'number', inputmode: 'numeric', min: '0', value: String(todayValue ? todayValue.steps : ''), 'aria-label': T('habits.todaySteps') });
      manual.append(input, Button(T('habits.saveSteps'), () => { setManualSteps(input.value); app.emit(); }, { kind: 'primary', small: true }));
      card.append(manual);
    } else {
      const switchRow = h('label', { class: 'switch-row' });
      const box = h('input', { type: 'checkbox' });
      box.checked = reading.watching === true;
      box.addEventListener('change', () => { setWatching(box.checked); app.emit(); });
      switchRow.append(h('span', { class: 'small', text: T('habits.countAllDay') }), box);
      card.append(switchRow);
      if (!reading.watching) card.append(h('p', { class: 'small dim', text: T('habits.countHint') }));
    }
    // The person can check the phone's own sensor instead of trusting a card.
    card.append(Button(T('steps.checkOpen'), () => openSensorCheck(ctx), { small: true, kind: 'ghost' }));

    // Plain facts under the card while the phone will not count: no warning
    // styling, no guess, exactly what the native side reports.
    const dbg = typeof stepsDebug === 'function' ? stepsDebug() : null;
    if (dbg && reading.permission !== 'granted') {
      let parsed = null;
      try { parsed = typeof dbg === 'string' ? JSON.parse(dbg) : dbg; } catch (error) { parsed = null; }
      if (parsed) {
        const yes = (v) => (v ? T('common.yes') : T('common.no'));
        card.append(h('p', { class: 'small dim steps-debug' },
          T('habits.stepsDebug', {
            declared: yes(parsed.declared),
            state: parsed.state,
            sensor: parsed.sensor ? parsed.sensorType : T('common.no'),
            error: parsed.lastError || 'none',
            callback: yes(parsed.callbackFired),
          })));
      }
    }
    wide.append(card);
  }
  // The two manual trackers that used to have a switch and no input: water in
  // glasses, food as one line with a time. Both appear only when switched on.
  if (trackerOn(state.prefs, 'water') || trackerOn(state.prefs, 'food')) {
    const record = Surface("Today's record");
    if (trackerOn(state.prefs, 'water')) {
      const glasses = (state.events || []).filter((e) => e.kind === 'water' && e.date === today)
        .reduce((sum, e) => sum + (Number(e.value) || 0), 0);
      const water = h('div', { class: 'record-row' });
      water.append(h('div', { class: 'record-main' },
        h('span', { class: 'record-name', text: 'Paani' }),
        h('span', { class: 'record-value num', text: glasses + ' glass' })));
      const row = h('div', { class: 'row-flex' });
      row.append(Button('\u2212', () => app.logWater(-1, today), { small: true, kind: 'ghost', ariaLabel: 'Ek glass kam' }));
      row.append(Button('+', () => app.logWater(1, today), { small: true, kind: 'primary', ariaLabel: T('habits.oneMoreGlass') }));
      water.append(row);
      record.append(water);
    }
    if (trackerOn(state.prefs, 'food')) {
      const entries = (state.events || []).filter((e) => e.kind === 'food' && e.date === today);
      const last = entries.length ? entries[entries.length - 1] : null;
      const field = h('input', { class: 'input', type: 'text', placeholder: 'kya khaya', 'aria-label': 'Kya khaya' });
      const food = h('div', { class: 'record-row' });
      food.append(h('div', { class: 'record-main' },
        h('span', { class: 'record-name', text: 'Khana' }),
        h('span', { class: 'record-value', text: last ? last.label + (last.occurredAt != null ? ' \u00b7 ' + formatClock(last.occurredAt) : '') : 'abhi kuch nahi' })));
      const row = h('div', { class: 'row-flex' });
      row.append(field);
      row.append(Button(T('habits.addIt'), async () => {
        const value = field.value;
        if (!value || !value.trim()) return;
        await app.logFood(value, today);
        field.value = '';
      }, { small: true, kind: 'primary' }));
      food.append(row);
      record.append(food);
    }
    record.append(h('p', { class: 'small dim', text: T('habits.bothInProgress') }));
    wide.append(record);
  }

  if (!habits.length) {
    yours.append(EmptyState(h('div', {},
      h('img', { class: 'empty-art', src: 'icons/planora-logo.png', alt: '', width: 56, height: 56 }),
      h('p', { text: T('habits.emptyTitle') })), h('div', { class: 'stack' },
      h('p', { class: 'small dim', text: T('habits.emptyNote') }),
      Button(T('ui.loadLibrary'), async () => { await app.ensureHabits(); app.emit(); }, { small: true, kind: 'primary' }))));
  }
  const walkHabit = linkedMovementHabit(state);
  for (const habit of habits) {
    if (habit.pausedAt) {
      const paused = h('article', { class: 'habit is-paused' });
      paused.append(h('div', { class: 'spread habit-head' },
        h('h3', { text: habitName(habit, state.locale) }),
        h('span', { class: 'tag', text: T('habits.paused') })));
      paused.append(h('p', { class: 'habit-state', text: T('habits.pausedNote') }));
      paused.append(Button(T('habits.resume'), () => app.pauseHabit(habit.id, false), { small: true, kind: 'primary' }));
      yours.append(paused);
      continue;
    }
    const decision = decisions.find((d) => d.habitId === habit.id);
    const logged = app.habitHistory(habit.id).find((e) => e.date === today);
    // Movement owns the walk number. When a walk block already covers today,
    // this habit is done by that block and must not be logged a second time.
    const fromBlock = walkHabit && walkHabit.id === habit.id ? movementFor(state, today) : null;
    const doneByBlock = Boolean(fromBlock && fromBlock.source === 'blocks' && fromBlock.minutes > 0);
    const card = h('article', { class: 'habit' });
    const head = h('div', { class: 'spread habit-head' });
    head.append(h('h3', { text: habitName(habit, state.locale) }));
    head.append(h('div', { class: 'habit-head-side' },
      h('span', { class: 'tag', text: habit.unit }),
      RowMenu(habit, [
        [T('habits.openDetail'), () => openHabitDetail(ctx, habit)],
        [T('habits.partial'), () => app.logHabit(habit.id, 'partial', Math.round(Math.max(1, Number(habit.target || 1)) / 2))],
        [T('habits.skipped'), () => app.logHabit(habit.id, 'skipped')],
        [T('habits.unknown'), () => app.logHabit(habit.id, 'unknown')],
      ], { more: T('common.more') })));
    card.append(head);

    const targetValue = Math.max(1, Number(habit.target || 1));
    const step = Number(habit.step || 1);
    // A walk block can already carry today's minutes. The habit still gets its
    // own stepper: the number shown is the one that already counts.
    const doneValue = logged && logged.value != null ? Number(logged.value) : (doneByBlock ? fromBlock.minutes : null);
    const progress = habit.direction === 'decrease'
      ? Math.max(0, Math.min(1, habit.target / Math.max(1, habit.current)))
      : Math.max(0, Math.min(1, (doneValue == null ? 0 : doneValue) / targetValue));

    // The card answers one question first: what to do today, in the habit's own
    // unit. Then the number, then one button that saves it.
    card.append(h('p', { class: 'habit-today', text: T('ui.todayTarget', { value: targetValue, unit: habit.unit || '' }) }));
    const statusText = logged
      ? T('ui.loggedAs', {
        status: ({ done: T('habits.done'), partial: T('habits.partial'), skipped: T('habits.skipped'), unknown: T('habits.unknown') }[logged.status] || T('habits.unknown')),
        value: logged.value != null ? logged.value : '',
        unit: logged.value != null ? (habit.unit || '') : '',
      })
      : T('ui.notLogged');
    card.append(h('p', { class: 'habit-state' + (logged || doneByBlock ? ' is-set' : ''), text: doneByBlock && !logged
      ? T('habits.fromPlan', { duration: humanDuration(fromBlock.minutes) })
      : statusText }));
    // The bar only earns its space once this habit has something this week.
    if (logged || progress > 0) card.append(Meter({ value: progress, label: '', showValue: false, tone: 'quiet' }));

    if (doneByBlock) {
      // One number, one source: no second logging row on a day the block covers.
      card.append(Button(T('ui.openProgress'), () => app.setView('progress'), { small: true, kind: 'ghost' }));
      if (decision) {
        if (decision.decision === 'grow') card.append(Alert('info', T('habits.curveGrow', { value: decision.next, unit: habit.unit }), Button(T('habits.accept'), () => app.acceptHabitDecision(habit.id), { small: true, kind: 'primary' })));
        else if (decision.decision === 'ease') card.append(Alert('warn', T('habits.curveEase', { value: decision.next, unit: habit.unit }), Button(T('habits.accept'), () => app.acceptHabitDecision(habit.id), { small: true, kind: 'primary' })));
      }
    }
    const amountRow = h('div', { class: 'habit-amount' });
    const amount = h('input', {
      class: 'habit-amount-input', type: 'number', inputmode: 'decimal',
      min: '0', step: String(step), value: String(doneValue == null ? targetValue : doneValue),
      'aria-label': habitName(habit, state.locale) + ' ' + (habit.unit || ''),
    });
    const commit = (value) => {
      const v = Math.max(0, Number(value) || 0);
      app.logHabit(habit.id, v >= targetValue ? 'done' : 'partial', v);
    };
    const dec = h('button', { class: 'habit-step', type: 'button', 'aria-label': 'Less', text: '\u2212' });
    dec.addEventListener('click', () => { amount.value = String(Math.max(0, Number(amount.value || 0) - step)); });
    const inc = h('button', { class: 'habit-step', type: 'button', 'aria-label': 'More', text: '+' });
    inc.addEventListener('click', () => { amount.value = String(Number(amount.value || 0) + step); });
    amountRow.append(dec, amount, h('span', { class: 'habit-unit', text: habit.unit || '' }), inc);
    amountRow.append(Button(T('ui.logIt'), () => commit(amount.value), { kind: 'primary', small: true }));
    card.append(amountRow);

    // The intensity line: one sentence, and only when something actually moves.
    const intensity = app.habitIntensity ? app.habitIntensity(habit.id) : null;
    if (intensity && intensity.action !== 'hold') {
      const line = intensityLine(ctx, habit, intensity);
      if (line) card.append(line);
    }

    if (decision) {
      if (decision.decision === 'grow') {
        card.append(Alert('info', T('habits.curveGrow', { value: decision.next, unit: habit.unit }), Button(T('habits.accept'), () => app.acceptHabitDecision(habit.id), { small: true, kind: 'primary' })));
      } else if (decision.decision === 'ease') {
        card.append(Alert('warn', T('habits.curveEase', { value: decision.next, unit: habit.unit }), Button(T('habits.accept'), () => app.acceptHabitDecision(habit.id), { small: true, kind: 'primary' })));
      } else if (decision.decision === 'pause') {
        const why = decision.reason === 'illness' ? 'being unwell' : decision.reason === 'inadequate-sleep' ? 'short sleep' : decision.reason;
        card.append(Alert('info', T('habits.curvePause', { reason: why })));
      }
      // No change this week: say nothing. The same line under four habits was
      // pure noise; the habits that do change still carry their own note.
    }

    yours.append(card);
  }
  wide.append(yours);

  const library = Surface(T('habits.library'));
  const existing = new Set(state.habits.map((x) => x.label));
  const chips = h('div', { class: 'row-flex' });
  for (const entry of createLibraryHabits()) {
    if (existing.has(entry.label)) continue;
    const shown = habitName(entry, state.locale);
    chips.append(Chip(shown, {
      onClick: async () => { await app.addHabit({ ...entry, label: entry.label }); app.toast(shown + ' add hua'); },
    }));
  }
  library.append(chips.childElementCount ? chips : h('p', { class: 'muted', text: T('ui.libAllOn') }));
  library.append(Button(T('habits.custom'), () => openHabitEditor(ctx), { small: true, kind: 'ghost' }));
  wide.append(library);

  const paused = state.habits.filter((habit) => habit.archivedAt);
  if (paused.length) {
    const archived = Surface(T('ui.archived'));
    for (const habit of paused) {
      // An archived habit is not a dead end: it can come back, or it can go for
      // good, and both live here instead of being impossible.
      const row = h('div', { class: 'row-flex' });
      row.append(h('span', { class: 'small muted', text: habitName(habit, state.locale) }));
      row.append(Button(T('habits.restore'), () => app.restoreHabit(habit.id), { small: true, kind: 'ghost' }));
      row.append(Button(T('habits.delete'), () => confirmSheet(T('habits.delete'), T('habits.deleteSure'), T('habits.delete'), () => app.deleteHabit(habit.id)), { small: true, kind: 'ghost' }));
      archived.append(row);
    }
    side.append(archived);
  }

  const manage = Surface(T('ui.manage'));
  for (const habit of habits) {
    const row = h('div', { class: 'row-flex' });
    row.append(h('span', { class: 'small', text: habitName(habit, state.locale) }));
    row.append(Button(T('habits.pause'), () => app.pauseHabit(habit.id, !habit.pausedAt), { small: true, kind: 'ghost' }));
    row.append(Button(T('habits.edit'), () => openHabitEdit(ctx, habit), { small: true, kind: 'ghost' }));
    row.append(Button(T('habits.archive'), () => app.archiveHabit(habit.id), { small: true, kind: 'ghost' }));
    manage.append(row);
  }
  side.append(manage);
  return wrap;
}

/**
 * One sentence for a pending intensity change, with the one button that applies
 * it. Nothing is applied behind the person's back while they look at the card,
 * so the sentence and the number can never disagree.
 */
function intensityLine(ctx, habit, decision) {
  const { app, T } = ctx;
  const unit = habit.unit || '';
  if (decision.reason === 'plan_full' || decision.reason === 'at_top') {
    return h('p', { class: 'small dim', text: T(decision.reason === 'plan_full' ? 'intensity.planFull' : 'intensity.atTop') });
  }
  const nextTarget = decision.nextTarget ?? currentTarget(habit);
  const key = decision.action === 'rise' ? 'intensity.rise'
    : decision.action === 'restart' ? 'intensity.gapReturn'
      : 'intensity.drop';
  const row = h('div', { class: 'stack' });
  row.append(h('p', { class: 'small', text: T(key, { target: nextTarget, previous: decision.target, unit }) }));
  row.append(Button(T('habits.accept'), async () => {
    await app.applyHabitIntensity(habit.id);
    app.emit();
  }, { small: true, kind: 'primary' }));
  return row;
}

/** The habit's own screen: what today asks, the run, the ladder, what changed. */
/**
 * Editing a habit that already exists. Only the person's own words and numbers
 * are here: the level ladder, the streak and the history belong to the app and
 * are not something an edit can quietly reset.
 */
export function openHabitEdit(ctx, habit) {
  const { app, T } = ctx;
  const body = h('div', { class: 'stack' });
  const draft = {
    label: habitName(habit, ctx.state.locale),
    unit: habit.unit || '',
    target: currentTarget(habit),
    minViable: habit.minViable == null ? '' : habit.minViable,
  };
  let sheet = null;
  body.append(TextField(T('habits.name'), draft.label, (v) => { draft.label = v; }, { live: true }));
  body.append(TextField(T('habits.unit'), draft.unit, (v) => { draft.unit = v; }, { live: true }));
  body.append(NumberField(T('habits.targetLabel'), draft.target, (v) => { draft.target = Number(v); }, { min: 1, max: 10000, step: 1 }));
  body.append(NumberField(T('habits.minimum'), draft.minViable === '' ? 1 : draft.minViable, (v) => { draft.minViable = Number(v); }, { min: 1, max: 10000, step: 1 }));
  body.append(h('p', { class: 'field-hint', text: T('habits.editHint') }));
  body.append(Button(T('common.save'), async () => {
    try {
      await app.updateHabit(habit.id, {
        label: draft.label,
        unit: draft.unit,
        target: draft.target,
        minViable: draft.minViable,
      });
      if (sheet) { sheet.close(); sheet.remove(); }
      app.toast(T('common.saved'));
    } catch (error) {
      app.toast(error.message, { kind: 'error' });
    }
  }, { kind: 'primary' }));
  sheet = Sheet(T('habits.edit'), body);
  return sheet;
}

export function openHabitDetail(ctx, habit) {
  const { app, state, T } = ctx;
  const body = h('div', { class: 'stack' });
  const unit = habit.unit || '';
  const target = currentTarget(habit);
  const binary = isBinary(habit);

  body.append(h('p', { class: 'small dim', text: T('intensity.today', { value: target, unit }) }));
  if (habit.minViable) body.append(h('p', { class: 'small dim', text: T('intensity.minimum', { value: habit.minViable, unit }) }));

  // The run, counted against the minimum: a bad day at 5 of 20 keeps it. It is
  // shown because he asked for it, and it never moves the level.
  const log = app.habitHistory(habit.id).map((e) => ({ date: e.date, amount: e.value, status: e.status }));
  const run = streaks(habit, log, state.today);
  const runRow = h('div', { class: 'row-flex' });
  runRow.append(h('span', { class: 'small', text: T('intensity.streak', { n: run.current }) }));
  runRow.append(h('span', { class: 'small dim', text: T('intensity.bestStreak', { n: run.best }) }));
  body.append(runRow);
  const week = h('div', { class: 'stack' });
  week.append(h('p', { class: 'field-label', text: T('intensity.last7') }));
  const dots = h('div', { class: 'row-flex' });
  for (const day of run.days) {
    dots.append(h('span', { class: 'tag' + (day.done ? ' is-done' : ''), text: day.date.slice(8) }));
  }
  week.append(dots);
  body.append(week);

  // The ladder, in the person's own numbers: every level with what it means
  // today, not a hidden setting.
  const rows = ladder(habit.baseTarget ?? habit.target ?? 1, habit.unit, habit.minutesPerUnit);
  const ladderBox = h('div', { class: 'stack' });
  ladderBox.append(h('p', { class: 'field-label', text: T('intensity.pick') }));
  let sheet = null;
  for (const level of ['low', 'medium', 'high', 'advanced']) {
    const step = BAND_ENTRY[level];
    const row = rows[step];
    if (!row) continue;
    const isNow = levelOf(Number(habit.step ?? 5)) === level;
    const label = T('intensity.level.' + level) + ' · ' + (binary
      ? row.target + '/7'
      : row.minutes
        ? T('intensity.amountMinutes', { target: row.target, unit, minutes: row.minutes })
        : T('intensity.amount', { target: row.target, unit }));
    ladderBox.append(Chip(label, {
      selected: isNow,
      onClick: async () => {
        const jump = Math.abs(step - Number(habit.step ?? 5));
        const pick = async () => {
          await app.setHabitStep(habit.id, step);
          if (sheet) { sheet.close(); sheet.remove(); }
        };
        if (jump > 3) confirmSheet(T('intensity.pick'), T('intensity.confirmBig', { target: row.target, unit }), T('habits.accept'), pick);
        else await pick();
      },
    }));
  }
  if (levelOf(Number(habit.step ?? 5)) === 'advanced') {
    ladderBox.append(h('p', { class: 'small dim', text: T('intensity.atTop') }));
  }
  body.append(ladderBox);

  // What changed, and the seven-day way back.
  const history = (habit.history || []).slice(-3).reverse();
  const changes = h('div', { class: 'stack' });
  changes.append(h('p', { class: 'field-label', text: T('intensity.history') }));
  if (!history.length) {
    changes.append(h('p', { class: 'small dim', text: T('intensity.noHistory') }));
  } else {
    const undoable = undoableChange(habit, state.today);
    for (const change of history) {
      const line = h('div', { class: 'row-flex' });
      const said = change.toTarget >= change.fromTarget
        ? T('intensity.rise', { target: change.toTarget, previous: change.fromTarget, unit })
        : T('intensity.drop', { target: change.toTarget, previous: change.fromTarget, unit });
      line.append(h('span', { class: 'small dim', text: String(change.date).slice(8) + '/' + String(change.date).slice(5, 7) }));
      line.append(h('span', { class: 'small', text: said }));
      if (undoable && undoable.date === change.date) {
        line.append(Button(T('intensity.undo'), async () => {
          await app.undoHabitIntensity(habit.id);
          if (sheet) { sheet.close(); sheet.remove(); }
        }, { small: true, kind: 'ghost' }));
      }
      changes.append(line);
    }
  }
  body.append(changes);
  if (habit.manualHoldUntil && habit.manualHoldUntil >= state.today) {
    body.append(h('p', { class: 'small dim', text: T('intensity.manualNote') }));
  }

  sheet = Sheet(habitName(habit, state.locale), body);
  return sheet;
}

/**
 * Sensor check: what this phone actually reports, in its own words. A missing
 * sensor is said plainly, because "no sensor" is a fact about the phone, not a
 * failure of the app.
 */
export function openSensorCheck(ctx) {
  const { app, T } = ctx;
  const info = sensorCheck();
  const body = h('div', { class: 'stack' });
  if (!info) {
    body.append(h('p', { class: 'small dim', text: T('steps.checkNoBridge') }));
    return Sheet(T('steps.checkTitle'), body);
  }
  const row = (label, value) => {
    const line = h('div', { class: 'spread' });
    line.append(h('span', { class: 'small dim', text: label }), h('span', { class: 'small', text: value }));
    return line;
  };
  const yes = T('steps.checkYes');
  const no = T('steps.checkNo');
  body.append(row(T('steps.checkPresent'), info.present ? yes : no));
  if (info.present) {
    body.append(row(T('steps.checkName'), String(info.name || '—')));
    body.append(row(T('steps.checkVendor'), String(info.vendor || '—')));
    // Whole digits, never an exponent: a counter is a count.
    body.append(row(T('steps.checkRaw'), info.raw >= 0 ? Math.trunc(info.raw).toLocaleString('en-IN') : '—'));
    body.append(row(T('steps.checkBaseline'), info.baseline >= 0 ? Math.trunc(info.baseline).toLocaleString('en-IN') : '—'));
  } else {
    body.append(h('p', { class: 'small', text: T('steps.checkNone') }));
    body.append(h('p', { class: 'small dim', text: T('steps.checkNoneNote') }));
  }
  // No sensor means nothing to permit: the permission row would be noise.
  if (info.present) {
    body.append(row(T('steps.checkPermission'), info.permission === 'granted' ? T('steps.checkGranted') : T('steps.checkMissing')));
  }
  if (info.present) body.append(row(T('steps.checkToday'), Math.trunc(Number(info.today) || 0).toLocaleString('en-IN')));
  if (info.present && info.permission !== 'granted') {
    body.append(Button(T('steps.checkAsk'), () => {
      if (!requestStepsPermission()) app.toast(T('habits.stepsFailed'), { kind: 'error' });
    }, { kind: 'primary', small: true }));
  }
  return Sheet(T('steps.checkTitle'), body);
}

function openHabitEditor(ctx) {
  const { app, T } = ctx;
  const draft = { label: '', unit: 'min', direction: 'increase', start: 5, target: 20, step: 5, anchor: '', micro: '' };
  const body = h('div', { class: 'stack' });
  body.append(TextField(T('habits.custom'), '', (v) => { draft.label = v; }));
  body.append(TextField(T('habits.unit'), 'min', (v) => { draft.unit = v; }));
  body.append(SelectField(T('habits.direction'), 'increase', [
    { value: 'increase', label: T('habits.increase') }, { value: 'decrease', label: T('habits.decrease') }, { value: 'maintain', label: T('habits.maintain') },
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
