/** Home: one next action, priorities, check-in, evening card, energy, insights. */
import { h } from './dom.js';
import { Surface, Button, Chip, Meter, Alert, ProgressRing, TimeField, NumberField, SelectField, TextField, EmptyState, TimelineRow, Sheet } from './components.js';
import { formatClock, minutesOfDay, humanDuration } from '../core/time.js';
import { REASON_TEXT } from '../core/rules.js';

const drafts = new Map();

export function checkinDraft(state, date, clock) {
  if (!drafts.has(date)) {
    const day = state.days[date];
    const now = clock();
    drafts.set(date, {
      wake: (day && day.input && day.input.wake) || state.profile.wake || formatClock(minutesOfDay(now)),
      bed: (day && day.input && day.input.bed) || state.profile.bed || '22:00',
      from: (day && day.input && day.input.from) || formatClock(minutesOfDay(now)),
      until: (day && day.input && day.input.until) || state.profile.bed || '22:00',
      classes: day && day.input && day.input.classes != null ? day.input.classes : 2,
      mode: (day && day.input && day.input.mode) || 'normal',
      energy: day && day.input ? day.input.energy : null,
      quality: day && day.input ? day.input.quality : null,
      condition: (day && day.input && day.input.condition) || 'fine',
      context: (day && day.input && day.input.context) || 'home',
      focusMinutes: day && day.input && day.input.focusMinutes ? day.input.focusMinutes : 90,
    });
  }
  return drafts.get(date);
}

export function clearDraft(date) {
  drafts.delete(date);
}

export function renderHome(ctx) {
  const { app, state, T } = ctx;
  const date = state.selectedDate;
  const day = app.currentDay(date);
  const wrap = h('div', { class: 'stack' });
  const colWide = h('div', { class: 'col-wide stack' });
  const colSide = h('div', { class: 'col-side stack' });
  wrap.append(colWide, colSide);

  const gaps = app.gaps();
  if (gaps.length >= 1) {
    const banner = Surface(T('return.welcome'));
    banner.append(h('p', { class: 'muted', text: T('return.gap', { days: gaps.length }) }));
    const row = h('div', { class: 'row-flex' });
    row.append(Button(T('common.more'), () => openGapSheet(ctx, gaps), { small: true, kind: 'primary' }));
    row.append(Button(T('return.leaveUnknown'), () => app.toast(T('tone.unknown')), { small: true, kind: 'ghost' }));
    banner.append(row);
    colWide.append(banner);
  }

  if (state.mode.type === 'recovery' || state.mode.type === 'illness') {
    colWide.append(Alert('info', T('home.recoveryNotice'), Button(T('tone.fit'), () => app.toast(T('tone.rest')), { small: true, kind: 'ghost' })));
  }

  // ---- next action ---------------------------------------------------------
  const next = app.nextAction(date);
  const hero = Surface(T('home.next'), { className: 'hero', aside: day.blocks.length ? T('common.today') : '' });
  if (next) {
    hero.append(h('h3', { class: 'next-title', text: next.label }));
    const when = Number.isInteger(next.start) ? formatClock(next.start) + ' – ' + formatClock(next.end) : 'flexible';
    hero.append(h('p', { class: 'muted', text: when + ' · ' + humanDuration(next.end - next.start) }));
    const actions = h('div', { class: 'row-flex' });
    actions.append(Button(T('home.markDone'), () => app.markBlock(next.id, 'done'), { kind: 'primary' }));
    actions.append(Button(T('home.markPartial'), () => app.markBlock(next.id, 'partial'), { kind: 'ghost' }));
    actions.append(Button(T('home.markSkipped'), () => app.markBlock(next.id, 'skipped'), { kind: 'ghost' }));
    actions.append(Button(T('home.why'), () => openWhySheet(ctx, next), { kind: 'ghost' }));
    hero.append(actions);
  } else if (day.blocks.length) {
    hero.append(h('p', { class: 'muted', text: T('home.nothingPending') }));
    hero.append(Button(T('plan.title'), () => app.setView('plan'), { small: true, kind: 'ghost' }));
  } else {
    hero.append(h('p', { class: 'muted', text: T('home.startHere') }));
    hero.append(Button(T('checkin.build'), () => { openCheckinSheet(ctx); }, { kind: 'primary' }));
  }
  colWide.append(hero);

  // ---- check-in summary (the form itself opens in a sheet) -----------------
  const checkin = Surface(T('checkin.title'), { aside: day.input ? T('checkin.rebuild') : '' });
  if (day.input && day.input.punctuality) {
    const status = day.input.punctuality.status;
    const label = status === 'early' ? 'Early' : status === 'late' ? 'Late' : 'On time';
    checkin.append(h('p', { class: 'small muted', text: label + ' vs your ' + state.profile.wake + ' target (' + day.input.punctuality.deltaMinutes + ' min)' }));
  }
  if (day.input) {
    const mode = day.input.mode && day.input.mode !== 'normal'
      ? T('checkin.modeActive', { mode: day.input.mode })
      : T('checkin.modeNormal');
    const summary = day.input.classes != null
      ? T('checkin.summary', { wake: day.input.wake, bed: day.input.bed, classes: day.input.classes, mode })
      : T('checkin.summaryNoClasses', { wake: day.input.wake, bed: day.input.bed, mode });
    checkin.append(h('p', { class: 'muted', text: summary }));
    checkin.append(Button(T('checkin.rebuild'), () => openCheckinSheet(ctx), { small: true, kind: 'ghost' }));
  } else {
    checkin.append(h('p', { class: 'muted', text: T('home.startHere') }));
    checkin.append(Button(T('checkin.build'), () => openCheckinSheet(ctx), { small: true, kind: 'primary' }));
  }
  colWide.append(checkin);

  // ---- priorities ----------------------------------------------------------
  const priorities = Surface(T('home.priorities'));
  const pending = day.blocks.filter((b) => b.status !== 'done' && b.status !== 'skipped' && (!next || b.id !== next.id)).slice(0, 3);
  if (!pending.length) {
    priorities.append(EmptyState(T('home.prioritiesEmpty'), Button(T('checkin.build'), () => openCheckinSheet(ctx), { small: true, kind: 'ghost' })));
  } else {
    const list = h('div', { class: 'timeline' });
    for (const block of pending) {
      list.append(TimelineRow(
        { ...block, startLabel: formatClock(block.start), endLabel: formatClock(block.end) },
        { onMark: (status) => app.markBlock(block.id, status) },
        {
          done: T('home.markDone'), partial: T('home.markPartial'), skip: T('home.markSkipped'),
          locked: T('plan.locked'), manual: T('plan.add'), minutes: (m) => humanDuration(m),
          reason: (code) => REASON_TEXT[code] || code,
        },
      ));
    }
    priorities.append(list);
  }
  colWide.append(priorities);

  // ---- side column ---------------------------------------------------------
  const summary = app.summaryFor(date);
  const ring = Surface(T('home.progressRing', { done: summary.done, known: summary.known }));
  ring.append(ProgressRing(summary.completion, T('progress.completion', { percent: '' }).replace(' %', ''), T('progress.coverage', { percent: Math.round((summary.coverage || 0) * 100) })));
  ring.append(Meter({ value: summary.coverage, label: T('progress.coverage', { percent: Math.round((summary.coverage || 0) * 100) }), tone: 'quiet' }));
  colSide.append(ring);

  if (state.prefs.tracking.energy) {
    const energy = Surface(T('home.energySample'));
    const chips = h('div', { class: 'row-flex' });
    for (let i = 1; i <= 10; i += 1) {
      chips.append(Chip(String(i), { onClick: () => app.addSample(i), tone: i <= 3 ? 'warn' : undefined }));
    }
    energy.append(chips);
    const insight = app.insights();
    if (insight.peak.peak) {
      energy.append(h('p', { class: 'small muted', text: T('insights.peak', { time: insight.peak.peak.label, samples: insight.peak.peak.samples, dates: insight.peak.peak.dates }) }));
    } else {
      energy.append(h('p', { class: 'small dim', text: T('insights.sparse') }));
    }
    colSide.append(energy);
  }

  const wake = app.wakeReview();
  if (wake.change || wake.held) {
    const card = Surface(T('settings.recovery'));
    if (wake.change) {
      card.append(h('p', { text: 'Wake step available: ' + wake.change.from + ' → ' + wake.change.to + ' on the next review.' }));
      card.append(Button(T('habits.accept'), () => app.acceptWakeStep(), { small: true, kind: 'primary' }));
    } else {
      const map = {
        'sleep-unknown': 'Held: sleep for the last three nights is unknown.',
        'sleep-debt': 'Held: the last three nights were not adequate.',
        'bedtime-infeasible': wake.detail || 'Held: bedtime does not leave enough sleep.',
        'needs-consent': 'Held until you agree to try an earlier wake.',
        'previous-step-not-held': 'Held: the previous step did not hold.',
        'at-goal': 'At your target wake time.',
        illness: 'Held while you are unwell.',
        fatigue: 'Held while you are tired.',
      };
      card.append(h('p', { class: 'muted', text: map[wake.held] || ('Held: ' + wake.held) }));
    }
    colSide.append(card);
  }

  if (state.prefs.tracking.journal) {
    colSide.append(renderEveningCard(ctx, date));
  }

  const insights = app.insights();
  if (state.prefs.widgetVisibility.insights && insights.skips.length) {
    const card = Surface(T('insights.title'));
    for (const suggestion of insights.skips.slice(0, 2)) {
      card.append(h('p', { text: T('insights.skips', { count: suggestion.skipped, label: suggestion.taskKey }) }));
      const row = h('div', { class: 'row-flex' });
      row.append(Button(T('insights.accept'), () => app.decideSuggestion(suggestion, 'accepted'), { small: true, kind: 'primary' }));
      row.append(Button(T('insights.ignore'), () => app.decideSuggestion(suggestion, 'ignored'), { small: true, kind: 'ghost' }));
      card.append(row);
    }
    colSide.append(card);
  }

  return wrap;
}

function renderCheckinForm(ctx, date) {
  const { app, state, T } = ctx;
  const draft = checkinDraft(state, date, () => new Date());
  const form = h('div', { class: 'stack' });
  const grid = h('div', { class: 'form-grid' });

  const set = (key) => (value) => { draft[key] = value; };

  grid.append(TimeField(T('checkin.wake'), draft.wake, set('wake'), { hint: 'Estimate from this device' }));
  grid.append(TimeField(T('checkin.bed'), draft.bed, set('bed')));
  grid.append(TimeField(T('checkin.from'), draft.from, set('from')));
  grid.append(TimeField(T('checkin.until'), draft.until, set('until')));
  grid.append(SelectField(T('checkin.mode'), draft.mode, [
    { value: 'normal', label: 'Normal' },
    { value: 'recovery', label: 'Recovery' },
    { value: 'low-energy', label: 'Low energy' },
    { value: 'no-motivation', label: 'No motivation' },
    { value: 'travel', label: 'Travelling' },
    { value: 'off', label: 'Day off' },
  ], set('mode')));
  grid.append(SelectField(T('checkin.condition'), draft.condition, [
    { value: 'fine', label: 'Fine' },
    { value: 'tired', label: 'Tired' },
    { value: 'unwell', label: 'Unwell' },
    { value: 'unknown', label: T('common.unknown') },
  ], set('condition')));
  grid.append(SelectField(T('checkin.context'), draft.context, [
    { value: 'home', label: 'Home' },
    { value: 'college', label: 'College' },
    { value: 'commute', label: 'Commuting' },
    { value: 'other', label: 'Somewhere else' },
  ], set('context')));

  if ((state.profile.roles || []).includes('student')) {
    grid.append(SelectField(T('checkin.classes'), String(draft.classes), [
      { value: '0', label: '0' }, { value: '1', label: '1' }, { value: '2', label: '2' },
      { value: '3', label: '3' }, { value: '4', label: '4' }, { value: '5', label: '5+' },
    ], (value) => { draft.classes = Number(value); }));
  } else {
    grid.append(NumberField('Focus minutes available', draft.focusMinutes, set('focusMinutes'), { min: 0, max: 600, step: 15 }));
  }
  grid.append(NumberField(T('checkin.energy'), draft.energy, set('energy'), { min: 1, max: 10, hint: T('common.unknown') + ' = leave blank' }));
  grid.append(SelectField(T('checkin.quality'), draft.quality == null ? 'unknown' : String(draft.quality), [
    { value: 'unknown', label: T('common.unknown') },
    { value: '1', label: '1 · very poor' }, { value: '2', label: '2' }, { value: '3', label: '3' },
    { value: '4', label: '4' }, { value: '5', label: '5 · very good' },
  ], (value) => { draft.quality = value === 'unknown' ? null : Number(value); }));
  grid.append(TextField(T('checkin.mood'), draft.mood || '', (v) => { draft.mood = v; }, { placeholder: 'steady / anxious / good' }));

  form.append(grid);
  const row = h('div', { class: 'row-flex' });
  row.append(Button(draft.mode === 'normal' && !app.currentDay(date).blocks.length ? T('checkin.build') : T('checkin.rebuild'), async () => {
    try {
      await app.runCheckin({
        date,
        wake: draft.wake,
        bed: draft.bed,
        from: draft.from,
        until: draft.until,
        classes: (state.profile.roles || []).includes('student') ? draft.classes : null,
        focusMinutes: draft.focusMinutes,
          mode: draft.mode,
        energy: draft.energy,
        quality: draft.quality,
        mood: draft.mood,
        condition: draft.condition,
        context: draft.context,
      }, { now: date === state.today ? minutesOfDay(new Date()) : 0 });
      clearDraft(date);
      app.setView('plan');
    } catch (error) {
      app.toast(error.message, { kind: 'error' });
    }
  }, { kind: 'primary' }));
  row.append(Button(T('common.cancel'), () => { clearDraft(date); app.emit(); }, { kind: 'ghost' }));
  form.append(row);
  return form;
}

function openCheckinSheet(ctx) {
  const { app, state, T } = ctx;
  const date = state.selectedDate;
  const body = h('div', { class: 'stack' });
  body.append(renderCheckinForm(ctx, date));
  Sheet(T('checkin.title'), body);
}

function openWhySheet(ctx, block) {
  const { app, T } = ctx;
  const day = app.currentDay();
  const body = h('div', { class: 'stack' });
  body.append(h('p', { text: block.label + ' · ' + formatClock(block.start) + ' – ' + formatClock(block.end) }));
  body.append(h('p', { class: 'muted', text: 'Placed by rule version ' + day.ruleVersion + '. ' + (block.reason ? (REASON_TEXT[block.reason] || block.reason) : 'It was the next thing in the sequence and a window fit.') }));
  if (day.unplaced.length) {
    body.append(h('p', { class: 'muted', text: 'Not scheduled today: ' + day.unplaced.map((u) => u.label + ' (' + (REASON_TEXT[u.reason] || u.reason) + ')').join(', ') }));
  }
  body.append(h('p', { class: 'dim small', text: 'Precedence: safety and recovery, then sleep and meals, then fixed commitments, then essential work and recall, then movement, then optional things.' }));
  Sheet(T('home.why'), body);
}

function openGapSheet(ctx, gaps) {
  const { app, T } = ctx;
  const body = h('div', { class: 'stack' });
  body.append(h('p', { class: 'muted', text: T('return.gap', { days: gaps.length }) }));
  const chosen = new Set(gaps);
  const list = h('div', { class: 'stack' });
  for (const date of gaps) {
    const chip = Chip(date, { selected: true, onClick: () => { if (chosen.has(date)) chosen.delete(date); else chosen.add(date); chip.classList.toggle('is-selected'); } });
    list.append(chip);
  }
  body.append(list);
  const row = h('div', { class: 'row-flex' });
  for (const status of ['done', 'partial', 'skipped']) {
    row.append(Button(T('habits.' + (status === 'skipped' ? 'skipped' : status)), async () => {
      await app.fillGaps(Array.from(chosen), status);
      document.querySelector('dialog.sheet')?.close();
    }, { small: true, kind: status === 'done' ? 'primary' : 'ghost' }));
  }
  body.append(h('p', { class: 'small dim', text: 'A day-level answer never claims that every task happened. Individual rows stay as they were.' }));
  body.append(row);
  Sheet(T('return.welcome'), body);
}

function renderEveningCard(ctx, date) {
  const { app, state, T } = ctx;
  const existing = app.journalFor(date);
  const card = Surface(T('home.evening'), { subtitle: T('home.eveningHint') });
  if (existing) {
    const fields = existing.fields || {};
    card.append(h('p', { text: (fields.best || '—') }));
    card.append(h('p', { class: 'small muted', text: (fields.improve || '') }));
    card.append(Button('Edit', () => openJournalSheet(ctx, date), { small: true, kind: 'ghost' }));
    return card;
  }
  card.append(Button('Open', () => openJournalSheet(ctx, date), { small: true, kind: 'primary' }));
  card.append(h('p', { class: 'small dim', text: T('journal.private') }));
  return card;
}

export function openJournalSheet(ctx, date) {
  const { app, T } = ctx;
  const existing = app.journalFor(date);
  const fields = (existing && existing.fields) || {};
  const draft = { best: fields.best || '', improve: fields.improve || '', tomorrow: fields.tomorrow || '', mood: fields.mood || '', obstacle: fields.obstacle || '', lesson: fields.lesson || '', plannedBed: fields.plannedBed || '' };
  const body = h('div', { class: 'stack' });
  body.append(TextField(T('journal.best'), draft.best, (v) => { draft.best = v; }, { multiline: true }));
  body.append(TextField(T('journal.improve'), draft.improve, (v) => { draft.improve = v; }, { multiline: true }));
  body.append(TextField(T('journal.tomorrow'), draft.tomorrow, (v) => { draft.tomorrow = v; }));
  body.append(TextField(T('journal.mood'), draft.mood, (v) => { draft.mood = v; }));
  body.append(TextField(T('journal.obstacle'), draft.obstacle, (v) => { draft.obstacle = v; }));
  body.append(TextField(T('journal.lesson'), draft.lesson, (v) => { draft.lesson = v; }));
  body.append(h('p', { class: 'small dim', text: T('journal.private') }));
  const row = h('div', { class: 'row-flex' });
  row.append(Button(T('journal.save'), async () => {
    await app.saveJournal(draft, date);
    document.querySelector('dialog.sheet')?.close();
  }, { kind: 'primary' }));
  row.append(Button(T('journal.skip'), () => { document.querySelector('dialog.sheet')?.close(); }, { kind: 'ghost' }));
  body.append(row);
  Sheet(T('journal.title'), body);
}
