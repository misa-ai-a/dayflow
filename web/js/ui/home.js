/** Home: one hero (next action + progress), then check-in, priorities, side cards. */
import { h } from './dom.js';
import { examCountdowns, examsFromProfile } from '../core/examplan.js';
import { Surface, PageHeader, Button, Chip, Meter, Alert, ProgressRing, TimeField, NumberField, SelectField, TextField, EmptyState, TimelineRow, Sheet, RowMenu } from './components.js';
import { formatClock, minutesOfDay, humanDuration, addDays, parseClock, planTarget, dateLong } from '../core/time.js';
import { flowFrame, flowHead, flowQuestion, flowStep, flowChips } from './flow.js';
import { REASON_TEXT } from '../core/rules.js';
import { icon } from './icons.js';
import { homeOrder, primaryGoal } from '../core/intent.js';
import { movementFor } from '../core/metrics.js';
import { openDoneFlow } from './doneflow.js';
import { labelFor } from '../core/i18n.js';

const drafts = new Map();

/**
 * The first class of a day the app has never been told about starts at the next
 * round hour. 08:00 is right for a morning; at two in the afternoon it is a
 * plan for a day that is over.
 */
export function classStartDefault(nowMinutes) {
  const hour = Math.max(7, Math.min(21, Math.ceil(nowMinutes / 60)));
  return formatClock(hour * 60);
}

export function checkinDraft(state, date, clock) {
  if (!drafts.has(date)) {
    const day = state.days[date];
    const stored = state.prefs && state.prefs.drafts ? state.prefs.drafts[date] : null;
    const now = clock();
    // A wake time the person has not given yet is an estimate, and an estimate
    // can never sit in the future: at 06:52 the device must not answer 07:00.
    const nowMinutes = minutesOfDay(now);
    const storedWake = day && day.input && day.input.wake ? parseClock(day.input.wake) : null;
    const profileWake = state.profile.wake ? parseClock(state.profile.wake) : null;
    // A stored answer wins. Otherwise the estimate is "now", not the profile's
    // nominal wake: the chips are relative to this minute, and a custom time
    // must start from the same number the chips show.
    const fromProfile = profileWake != null && nowMinutes - profileWake <= 15;
    // A plan for tomorrow starts at the person's usual wake, not at this minute:
    // asking "when did you wake" at 20:30 answers itself with nonsense.
    const otherDay = date !== state.today;
    const usualWake = profileWake != null ? profileWake : parseClock('07:00');
    const estimate = otherDay
      ? usualWake
      : Math.min(storedWake != null ? storedWake : (fromProfile ? profileWake : nowMinutes), nowMinutes);
    const base = {
      wake: formatClock(Math.floor(estimate / 5) * 5),
      bed: (day && day.input && day.input.bed) || state.profile.bed || '22:00',
      from: (day && day.input && day.input.from) || formatClock(otherDay ? usualWake : minutesOfDay(now)),
      until: (day && day.input && day.input.until) || state.profile.bed || '22:00',
      classes: day && day.input && day.input.classes != null ? day.input.classes : 2,
      // A class time is the person's, not the app's: the draft carries whatever
      // they told it last, and only falls back to the next hour of today.
      classStart: (day && day.input && day.input.classStart) || state.profile.classStart || classStartDefault(nowMinutes),
      classMinutes: (day && day.input && day.input.classMinutes) || state.profile.classMinutes || 120,
      mode: (day && day.input && day.input.mode) || 'normal',
      energy: day && day.input ? day.input.energy : null,
      quality: day && day.input ? day.input.quality : null,
      mood: (day && day.input && day.input.mood) || '',
      condition: (day && day.input && day.input.condition) || 'fine',
      context: (day && day.input && day.input.context) || 'home',
      focusMinutes: day && day.input && day.input.focusMinutes ? day.input.focusMinutes : 90,
      commuteMinutes: day && day.input && day.input.commuteMinutes ? day.input.commuteMinutes : 40,
    };
    drafts.set(date, stored ? { ...base, ...stored } : base);
  }
  return drafts.get(date);
}

export function clearDraft(date) {
  drafts.delete(date);
}

/**
 * Home is the plan and the day's question. Nothing else earns a card here: the
 * hero, the check-in bar, the goal summary, the journal prompt and the energy
 * scale all live where they belong (Plan, Journal, Settings), so the screen
 * answers one thing - what today is and what is being asked right now.
 */
const FOCUS_HOME = true;

export function renderHome(ctx) {
  const { app, state, T } = ctx;
  const date = state.selectedDate;
  const day = app.currentDay(date);
  const wrap = h('div', { class: 'stack' });
  const colWide = h('div', { class: 'col-wide stack' });
  const colSide = h('div', { class: 'col-side stack' });
  wrap.append(colWide, colSide);
  const summary = app.summaryFor(date);
  const next = app.nextAction(date);

  // Screen header: date on top, the word for the day as the title.
  const longDate = dateLong(date, T);
  // The mode is already a chip in the status bar; saying it twice on one
  // screen made the header look like two different facts.
  colWide.append(PageHeader(T('common.today'), { kicker: longDate }));

  // A paused or travel day explains itself where it is seen: under the date,
  // before the plan. A zero elsewhere then reads as a decision, not a fault.
  const modeType = state.mode.type || 'normal';
  if (modeType !== 'normal') {
    const paused = (day.unplaced || []).filter((item) => item.reason === 'RECOVERY');
    const waiting = (day.unplaced || []).filter((item) => item.reason === 'PORTABLE_ONLY');
    const sum = (list) => list.reduce((total, item) => total + (Number(item.needsMinutes) || 0), 0);
    let line = null;
    if (modeType === 'off' || modeType === 'recovery' || modeType === 'illness') {
      line = T(modeType === 'off' ? 'home.offDay' : 'home.recoveryDay', {
        n: paused.length, duration: humanDuration(sum(paused)),
      });
    } else if (modeType === 'travel') {
      line = T('home.travelDay', {
        n: waiting.length, waiting: humanDuration(sum(waiting)),
        duration: humanDuration(day.blocks.reduce((total, b) => total + minutesOf(b), 0)),
      });
    }
    if (line) colWide.append(h('p', { class: 'mode-line small', text: line }));
  }

  let gapBanner = null;
  const gaps = app.gaps();
  if (gaps.length) {
    // Coming back after a few days is normal: one calm line, today's plan is
    // fresh, and the old days are an offer, never a demand.
    const banner = h('div', { class: 'notice' });
    // One missed day is not an absence: only a real gap gets the welcome-back line.
    banner.append(h('p', { text: gaps.length >= 2 ? T('return.back', { days: gaps.length }) : T('return.gap', { days: gaps.length }) }));
    banner.append(Button(T('return.backFill'), () => openGapSheet(ctx, gaps), { small: true, kind: 'ghost' }));
    gapBanner = banner;
  }

  // One question at a time, only inside its window, only while the day's budget
  // lasts. The card leaves by itself when its window closes.
  const ask = typeof app.currentAsk === 'function' ? app.currentAsk() : null;
  // When the card is already asking for the plan, the rest of the screen does not
  // ask again: one question, one button.
  const askPlan = Boolean(ask && ask.key === 'plan');
  if (ask) {
    const card = Surface(T('ask.title'), { aside: T('ask.left', { n: ask.budgetLeft.asks }) });
    card.append(h('p', { class: 'lead-meta', text: ask.question }));
    const row = h('div', { class: 'row-flex' });
    if (ask.key === 'plan') {
      row.append(Button(T('ask.yes'), () => openQuickBuild(ctx), { small: true, kind: 'primary' }));
      row.append(Button(T('ask.no'), () => app.answerAsk('plan', 'no'), { small: true, kind: 'ghost' }));
    } else if (ask.key === 'wake') {
      const now = new Date();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      row.append(Button(T('ask.now', { time: hh + ':' + mm }), () => app.answerAsk('wake', hh + ':' + mm), { small: true, kind: 'primary' }));
      row.append(Button(T('ask.later'), () => app.answerAsk('wake', null), { small: true, kind: 'ghost' }));
    } else if (ask.key === 'energy') {
      for (const level of ['low', 'ok', 'high']) {
        row.append(Button(T('ask.energy.' + level), () => app.answerAsk('energy', level), { small: true, kind: level === 'ok' ? 'primary' : 'ghost' }));
      }
    } else if (ask.key === 'exam') {
      row.append(Button(T('ask.yes'), async () => { await app.answerAsk('exam', 'yes'); openCheckinSheet(ctx); }, { small: true, kind: 'primary' }));
      row.append(Button(T('ask.no'), () => app.answerAsk('exam', 'no'), { small: true, kind: 'ghost' }));
    } else if (ask.key === 'back') {
      row.append(Button(T('ask.yes'), async () => { await app.answerAsk('back', 'yes'); openGapSheet(ctx, app.gaps()); }, { small: true, kind: 'primary' }));
      row.append(Button(T('ask.later'), () => app.answerAsk('back', null), { small: true, kind: 'ghost' }));
    } else {
      row.append(Button(T('ask.yes'), () => app.answerAsk('close', 'done'), { small: true, kind: 'primary' }));
      row.append(Button(T('ask.later'), () => app.answerAsk('close', null), { small: true, kind: 'ghost' }));
    }
    card.append(row);
    colWide.append(card);
  }

  const draft = app.loadDraft(date);
  if (draft && !day.input) {
    const restore = Alert('info', T('ui.draftFound'));
    const row = h('div', { class: 'row-flex' });
    row.append(Button(T('ui.restoreDraft'), async () => {
      await app.runCheckin({ date, ...draft }, { now: minutesOfDay(new Date()) });
      await app.clearDraft(date);
    }, { small: true, kind: 'primary' }));
    row.append(Button(T('ui.discard'), async () => { await app.clearDraft(date); }, { small: true, kind: 'ghost' }));
    restore.append(row);
    colWide.append(restore);
  }

  if (state.mode.type === 'recovery' || state.mode.type === 'illness') {
    colWide.append(Alert('info', T('home.recoveryNotice'), Button(T('tone.fit'), () => app.toast(T('tone.rest')), { small: true, kind: 'ghost' })));
  }

  // ---- hero: the one thing to do now -------------------------------------
  const hero = Surface('', { className: 'hero' });
  hero.append(h('p', { class: 'eyebrow', text: T('home.next') }));
  if (next) {
    hero.append(h('h1', { class: 'hero-title', text: labelFor(next.label, state.locale) }));
    const when = Number.isInteger(next.start) ? formatClock(next.start) + ' – ' + formatClock(next.end) : T('common.unknown');
    hero.append(h('p', { class: 'hero-time', text: when + ' · ' + humanDuration(next.end - next.start) }));
    if (next.timer && next.timer.startedAt) {
      hero.append(h('p', { class: 'small dim', text: T('ui.runningSince', { time: next.timer.startedAt.slice(11, 16) }) }));
    }
  } else {
    const over = dayIsOver(state);
    hero.append(h('h1', { class: 'hero-title', text: day.blocks.length ? T('home.nothingPending') : (over ? T('home.dayOverTitle') : T('checkin.build')) }));
    hero.append(h('p', { class: 'hero-time', text: over && !day.blocks.length ? T('home.dayOverShort') : T('home.startHere') }));
  }
  // One measured line for the day, not a ring and a bar saying different things.
  // A locked block is a class or a shift: it counts as time, not as a task the
  // person can tick, so it stays out of the score on both sides.
  const planned = (day.blocks || []).filter((b) => !b.locked && b.source !== 'lock' && b.kind !== 'break').length;
  const progress = h('div', { class: 'hero-progress' });
  progress.append(Meter({ value: planned ? summary.done / planned : 0 }));
  progress.append(h('span', { text: T('home.heroProgress', { done: summary.done, total: planned }) }));
  hero.append(progress);

  const actions = h('div', { class: 'hero-actions' });
  if (next) {
    const running = Boolean(next.timer && next.timer.startedAt);
    actions.append(Button(running ? 'Stop' : T('home.markDone'), async () => {
      if (running) await app.stopTimer(next.id);
      // Same rule as the row: the tick is written by the flow, after it answers.
      else openDoneFlow(ctx, next, { date: state.selectedDate });
    }, { kind: 'primary' }));
    if (!running && !next.locked) {
      actions.append(Button(T('ui.startTimer'), () => app.startTimer(next.id), { kind: 'ghost' }));
    }
    actions.append(RowMenu(next, [
      [T('home.markPartial'), () => app.markBlock(next.id, 'partial')],
      [T('home.markSkipped'), () => app.markBlock(next.id, 'skipped')],
      ['Add a rep', () => app.addRep(next.id)],
      [T('home.why'), () => openWhySheet(ctx, next)],
    ], { more: T('common.more') }));
  } else {
    // A day with nothing placed is honest about why: either it still needs a
    // plan, or the day is already gone and tomorrow is the next real slot.
    // A gap is worth naming once, without guilt: the app noticed, and today
    // starts fresh rather than carrying the old plan forward.
    const away = app.daysAway ? app.daysAway() : 0;
    if (away >= 2) {
      actions.append(h('p', { class: 'muted', text: T('home.backAfter', { n: away }) }));
    }
    if (dayIsOver(state)) {
      actions.append(h('p', { class: 'muted', text: T('home.dayOver') }));
      actions.append(Button(T('checkin.buildTomorrow'), () => openCheckinSheet(ctx, { date: addDays(state.today, 1) }), { kind: 'primary' }));
    } else {
      actions.append(Button(T('checkin.build'), () => openCheckinSheet(ctx), { kind: 'primary' }));
    }
  }
  hero.append(actions);
  if (!FOCUS_HOME) colWide.append(hero);

  // ---- check-in as a compact bar ----------------------------------------
  // The button below already says it: no repeated aside label.
  const checkin = Surface(T('checkin.title'));
  if (day.input) {
    const mode = day.input.mode && day.input.mode !== 'normal'
      ? T('checkin.modeActive', { mode: T('mode.' + day.input.mode) })
      : T('checkin.modeNormal');
    const line = day.input.classes != null
      ? T('checkin.summary', { wake: day.input.wake, bed: day.input.bed, classes: day.input.classes, mode })
      : T('checkin.summaryNoClasses', { wake: day.input.wake, bed: day.input.bed, mode });
    checkin.append(h('p', { class: 'muted', text: line }));
    if (day.input.punctuality) {
      const status = day.input.punctuality.status;
      const vars = { time: state.profile.wake, min: Math.abs(day.input.punctuality.deltaMinutes) };
      const key = status === 'early' ? 'home.early' : status === 'late' ? 'home.late' : 'home.onTime';
      checkin.append(h('p', { class: 'small dim', text: T(key, vars) }));
    }
    // The plan moved because the day did: say so once, plainly.
    const note = day.reanchor || state.reanchorNote;
    if (note) {
      checkin.append(h('p', { class: 'small dim', text: T('home.reanchored', { from: formatClock(note.from), study: humanDuration(note.studyAfter) }) }));
    }
    checkin.append(Button(T('checkin.rebuild'), () => openCheckinSheet(ctx), { small: true, kind: 'ghost' }));
  } else {
    checkin.append(h('p', { class: 'muted', text: T('home.startHere') }));
    checkin.append(Button(T('checkin.build'), () => openCheckinSheet(ctx), { small: true, kind: 'primary' }));
  }
  // ---- the day's plan ---------------------------------------------------
  // The card shows the day's own blocks, so the heading, the number and the
  // rows all say the same thing. Priorities are picked in the check-in; this
  // is the plan that came out of it.
  const stillOpen = day.blocks.filter((b) => b.status !== 'done' && b.status !== 'skipped');
  // The next block is only left out when the hero is on screen to show it.
  // With the hero off, dropping it here made the day's next thing disappear.
  const pending = FOCUS_HOME ? stillOpen : stillOpen.filter((b) => !next || b.id !== next.id);
  const priorities = Surface(T('home.planTitle'), { aside: pending.length ? String(pending.length) : '' });
  if (!pending.length && askPlan) {
    priorities.append(h('p', { class: 'muted', text: T('home.planEmpty') }));
  } else if (!pending.length) {
    priorities.append(EmptyState(T('home.planEmpty'), dayIsOver(state)
      ? Button(T('checkin.buildTomorrow'), () => openCheckinSheet(ctx, { date: addDays(state.today, 1) }), { small: true, kind: 'ghost' })
      : Button(T('checkin.build'), () => openQuickBuild(ctx), { small: true, kind: 'ghost' })));
  } else {
    const list = h('div', { class: 'timeline' });
    for (const block of pending) list.append(blockRow(ctx, block));
    priorities.append(list);
    // A stretch of three quarters of an hour or more is time the plan has not
    // used. It gets named here, with the one action that fills it, instead of
    // sitting on the screen as a blank the person has to interpret.
    const freeSpan = biggestFreeSpan(day.blocks, {
      from: parseClock(state.profile.wake || '07:00'),
      to: parseClock(state.profile.bed || '22:00'),
      now: date === state.today ? minutesOfDay(new Date()) : 0,
    });
    if (freeSpan) {
      const line = h('div', { class: 'gap-line' });
      line.append(h('p', { class: 'small dim', text: T('home.freeGap', {
        duration: humanDuration(freeSpan.minutes),
        from: formatClock(freeSpan.from),
        to: formatClock(freeSpan.to),
      }) }));
      line.append(Button(T('home.fillGap'), () => app.setView('plan'), { small: true, kind: 'ghost' }));
      priorities.append(line);
    }
    // The way to change the plan sits with the plan, not behind a tab.
    priorities.append(Button(T('checkin.rebuild'), () => openCheckinSheet(ctx), { small: true, kind: 'ghost' }));
  }

  // Order under the hero comes from the first question's answers.
  const lead = renderGoalLead(ctx, day, next);
  const sections = { goal: lead, priorities, checkin };
  const order = FOCUS_HOME ? ['priorities'] : homeOrder(state.profile.intent);
  for (const key of order) {
    if (key === 'checkin' && askPlan) continue;
    const section = sections[key];
    if (section) colWide.append(section);
  }
  // The missing-days nag never outranks the work: it follows the priorities.
  if (gapBanner) colWide.append(gapBanner);

  if (!FOCUS_HOME && state.prefs.tracking.journal) colWide.append(renderJournalEntry(ctx, date));

  // ---- side -------------------------------------------------------------

  // One question on screen at a time: while the card is asking, the scale waits.
  if (!FOCUS_HOME && state.prefs.tracking.energy && !ask) {
    const energy = Surface(T('home.energySample'));
    // A scale you can hit with a thumb: five across, two rows, never a line of
    // ten tiny numbers.
    const chips = h('div', { class: 'energy-scale' });
    for (let i = 1; i <= 10; i += 1) chips.append(Chip(String(i), { onClick: () => app.addSample(i), tone: i <= 3 ? 'warn' : undefined }));
    energy.append(chips);
    const insight = app.insights();
    energy.append(h('p', { class: 'small dim', text: insight.peak.peak
      ? T('insights.peak', { time: insight.peak.peak.label, samples: insight.peak.peak.samples, dates: insight.peak.peak.dates })
      : T('insights.sparse') }));
    colSide.append(energy);
  }

  const wake = app.wakeReview();
  if (wake.change || wake.held) {
    const card = Surface(T('home.wakeCard'));
    if (wake.change) {
      card.append(h('p', { text: T('ui.wakeStep', { from: wake.change.from, to: wake.change.to }) }));
      card.append(Button(T('habits.accept'), () => app.acceptWakeStep(), { small: true, kind: 'primary' }));
    } else {
      const map = {
        'sleep-unknown': 'home.wake.sleepUnknown',
        'sleep-debt': 'home.wake.sleepDebt',
        'bedtime-infeasible': 'home.wake.bedtime',
        'needs-consent': 'home.wake.needsConsent',
        'previous-step-not-held': 'home.wake.prevNotHeld',
        'at-goal': 'home.wake.atGoal',
        illness: 'home.wake.illness',
        fatigue: 'home.wake.fatigue',
      };
      card.append(h('p', { class: 'small muted', text: map[wake.held] ? T(map[wake.held]) : T('home.wake.prevNotHeld') }));
    }
    colSide.append(card);
  }


  const insights = app.insights();
  if (!FOCUS_HOME && state.prefs.widgetVisibility.insights && insights.skips.length) {
    const card = Surface(T('insights.title'));
    for (const suggestion of insights.skips.slice(0, 2)) {
      card.append(h('p', { class: 'small', text: T('insights.skips', { count: suggestion.skipped, label: suggestion.taskKey }) }));
      const row = h('div', { class: 'row-flex' });
      row.append(Button(T('insights.accept'), () => app.decideSuggestion(suggestion, 'accepted'), { small: true, kind: 'primary' }));
      row.append(Button(T('insights.ignore'), () => app.decideSuggestion(suggestion, 'ignored'), { small: true, kind: 'ghost' }));
      card.append(row);
    }
    colSide.append(card);
  }

  return wrap;
}

function blockRow(ctx, block) {
  const { app, state, T } = ctx;
  const row = TimelineRow(
    { ...block, startLabel: formatClock(block.start), endLabel: formatClock(block.end) },
    {
      onMark: (status) => {
        if (status !== 'done') { app.markBlock(block.id, status); return; }
        // Nothing is written before the flow answers: the tick lands when the
        // flow finishes, so cancel and back leave the block untouched.
        openDoneFlow(ctx, block, { date: state.selectedDate });
      },
      onStart: (b) => app.startTimer(b.id),
      onStop: (b) => app.stopTimer(b.id),
      onAddRep: (b) => app.addRep(b.id),
      onChecklist: (b) => openChecklistSheet(ctx, b),
      elapsedLabel: (b) => 'running',
    },
    {
      done: T('home.markDone'), partial: T('home.markPartial'), skip: T('home.markSkipped'),
      locked: T('plan.locked'), past: T('plan.past'), late: T('plan.late'), minutes: (m) => humanDuration(m), reason: (code) => reasonText(T, code),
      start: 'Start', stop: 'Stop', more: T('common.more'),
    },
  );
  return row;
}

/** A reason code in the reader's language, with the English table as the floor. */
function reasonText(T, code) {
  if (!code) return '';
  const key = 'reason.' + code;
  const text = T(key);
  return text === key ? (REASON_TEXT[code] || code) : text;
}


const LEAD_LABEL = { study: 'Study', focus: 'Focus', habits: 'Habits', fitness: 'Movement', sleep: 'Sleep' };

/** The longest unplanned stretch left in the day, if it is worth naming. */
function biggestFreeSpan(blocks, { from, to, now, min = 45 }) {
  const busy = (blocks || [])
    .filter((b) => Number.isInteger(b.start) && Number.isInteger(b.end) && b.kind !== 'break')
    .map((b) => [b.start, b.end])
    .sort((a, b) => a[0] - b[0]);
  let cursor = Math.max(from, now || 0);
  let best = null;
  const consider = (start, end) => {
    if (end - start >= min && (!best || end - start > best.minutes)) best = { from: start, to: end, minutes: end - start };
  };
  for (const [start, end] of busy) {
    if (start > cursor) consider(cursor, Math.min(start, to));
    cursor = Math.max(cursor, end);
  }
  consider(cursor, to);
  return best;
}
const isDone = (block) => block.status === 'done';
const minutesOf = (block) => Math.max(0, (block.end || 0) - (block.start || 0));

/**
 * The block that leads the screen, under the hero. Which one it is comes from
 * the answer to "what are you here for?"; the numbers come from the real day.
 */
function renderGoalLead(ctx, day, next) {
  const { app, state, T } = ctx;
  const primary = primaryGoal(state.profile.intent);
  if (!primary) return null;
  const section = Surface(LEAD_LABEL[primary] || 'Today');
  const blocks = day.blocks || [];
  const today = state.selectedDate;
  const logged = (habitId) => state.events.find((event) => event.habitId === habitId && event.date === today) || null;

  if (primary === 'study') {
    // Study means study. Revision and recall are real work but they are not the
    // hours the person answered for, so they get their own line instead of
    // inflating the number they gave.
    const study = blocks.filter((b) => b.kind === 'study'
      || (/study|practice|homework|class|lecture|school/i.test(b.label || '') && !/recall|revision/i.test(b.label || '')));
    const support = blocks.filter((b) => /recall|revision/i.test(b.label || ''));
    const doneCount = study.filter(isDone).length;
    const totalMinutes = study.reduce((sum, b) => sum + minutesOf(b), 0);
    const supportMinutes = support.reduce((sum, b) => sum + minutesOf(b), 0);
    section.append(h('p', { class: 'lead-figure', text: study.length ? String(study.length) : '0' }));
    section.append(h('p', { class: 'lead-meta', text: study.length
      ? T('home.studyBlocks', { n: study.length, done: doneCount, duration: humanDuration(totalMinutes) })
      : T('home.studyNone') }));
    if (supportMinutes) {
      section.append(h('p', { class: 'lead-meta', text: T('home.studySupport', { duration: humanDuration(supportMinutes) }) }));
    }
    // Every exam the student is preparing for, nearest first. A single date
    // answers nothing once there are two or three papers in the year.
    const counts = examCountdowns(examsFromProfile(state.profile), today);
    for (const exam of counts.slice(0, 3)) {
      section.append(h('p', { class: 'lead-meta', text: exam.label + ': ' + exam.daysLeft + (exam.daysLeft === 1 ? ' day' : ' days') + ' left' }));
    }
    section.append(Button(T('ui.openPlan'), () => app.setView('plan'), { small: true, kind: 'ghost' }));
    return section;
  }

  if (primary === 'focus') {
    const focus = blocks.filter((b) => /focus|deep work|work block|client/i.test(b.label || ''));
    const doneMinutes = focus.filter(isDone).reduce((sum, b) => sum + minutesOf(b), 0);
    const totalMinutes = focus.reduce((sum, b) => sum + minutesOf(b), 0);
    section.append(h('p', { class: 'lead-figure', text: humanDuration(doneMinutes) }));
    section.append(h('p', { class: 'lead-meta', text: totalMinutes ? 'of ' + humanDuration(totalMinutes) + ' planned focus' : 'No focus block in the plan yet' }));
    const nextFocus = focus.find((b) => !isDone(b) && b.status !== 'skipped');
    if (nextFocus) {
      const running = Boolean(nextFocus.timer && nextFocus.timer.startedAt);
      section.append(Button(running ? 'Stop timer' : 'Start ' + nextFocus.label,
        () => (running ? app.stopTimer(nextFocus.id) : app.startTimer(nextFocus.id)),
        { small: true, kind: 'primary' }));
    }
    return section;
  }

  if (primary === 'habits') {
    const list = h('div', { class: 'lead-habits' });
    for (const habit of state.habits.slice(0, 3)) {
      const entry = logged(habit.id);
      const row = h('button', { class: 'lead-habit' + (entry && entry.status === 'done' ? ' is-done' : ''), type: 'button' });
      row.append(h('span', { class: 'lead-habit-dot', 'aria-hidden': 'true' }));
      row.append(h('span', { class: 'lead-habit-name', text: habit.name || habit.label }));
      row.append(h('span', { class: 'lead-habit-value', text: entry ? String(entry.value == null ? 'done' : entry.value + ' ' + (habit.unit || '')) : habit.target + ' ' + (habit.unit || '') }));
      row.addEventListener('click', () => app.logHabit(habit.id, 'done', habit.target));
      list.append(row);
    }
    section.append(list);
    section.append(Button(T('ui.allHabits'), () => app.setView('habits'), { small: true, kind: 'ghost' }));
    return section;
  }

  if (primary === 'fitness') {
    const move = blocks.filter((b) => /walk|run|train|gym|move|yoga|stretch/i.test(b.label || '') || b.kind === 'movement');
    const doneMinutes = move.filter(isDone).reduce((sum, b) => sum + minutesOf(b), 0);
    const totalMinutes = move.reduce((sum, b) => sum + minutesOf(b), 0);
    section.append(h('p', { class: 'lead-figure', text: humanDuration(doneMinutes) }));
    section.append(h('p', { class: 'lead-meta', text: totalMinutes ? 'moved of ' + humanDuration(totalMinutes) + ' planned' : 'Nothing planned to move today' }));
    const goalDays = Number((state.profile.goalDetail || {}).fitnessDays) || 0;
    if (goalDays) {
      const weekStart = addDays(today, -((new Date(today + 'T00:00:00').getDay() + 6) % 7));
      const moved = Object.keys(state.days).filter((date) => date >= weekStart && date <= today
        && (state.days[date].blocks || []).some((b) => b.status === 'done' && (b.kind === 'movement' || /walk|run|train|gym|move|yoga|stretch/i.test(b.label || '')))).length;
      section.append(h('p', { class: 'lead-meta', text: moved + ' of ' + goalDays + ' days moved this week' }));
    }
    const walk = state.habits.find((habit) => /walk|move/i.test(habit.label));
    if (walk) {
      const entry = logged(walk.id);
      const fromBlock = movementFor(state, today).source === 'blocks';
      const done = Boolean(entry) || fromBlock;
      section.append(Button(done ? (fromBlock && !entry ? 'Walk plan me ho gaya' : 'Walk logged') : 'Log a walk',
        () => app.logHabit(walk.id, 'done', walk.target),
        { small: true, kind: done ? 'ghost' : 'primary', disabled: done }));
    }
    return section;
  }

  if (primary === 'sleep') {
    const nights = state.events.filter((event) => event.kind === 'sleep' && Number.isFinite(event.value)).sort((a, b) => (a.date < b.date ? 1 : -1));
    const last = nights[0];
    section.append(h('p', { class: 'lead-figure', text: last ? humanDuration(last.value) : 'No night logged' }));
    section.append(h('p', { class: 'lead-meta', text: last ? 'last night, ' + last.date + ' \u00b7 bed ' + (state.profile.bed || '22:00') : 'Bed target ' + (state.profile.bed || '22:00') }));
    section.append(Button(T('ui.openProgress'), () => app.setView('progress'), { small: true, kind: 'ghost' }));
    return section;
  }

  return null;
}

/** Journal on Home: a door to the screen, not a form in a box. */
function renderJournalEntry(ctx, date) {
  const { app, T } = ctx;
  const entries = app.journalEntries();
  const entry = app.journalFor(date);
  const section = Surface('Journal', { aside: entries.length ? String(entries.length) : '' });
  const fields = (entry && entry.fields) || null;
  if (fields && (fields.best || fields.improve || fields.tomorrow || fields.mood)) {
    if (fields.best) section.append(h('p', { class: 'lead-line', text: fields.best }));
    const row = h('div', { class: 'row-flex' });
    row.append(Button(T('ui.openJournal'), () => app.setView('journal'), { small: true, kind: 'ghost' }));
    row.append(Button(T('ui.editToday'), () => app.setView('journal'), { small: true, kind: 'ghost' }));
    section.append(row);
    return section;
  }
  section.append(h('p', { class: 'lead-line', text: T('ui.checkinLead') }));
  section.append(Button(T('ui.writeEntry'), () => app.setView('journal'), { small: true, kind: 'primary' }));
  return section;
}

/**
 * Build plan, one question at a time, in the same step shell as first-run setup.
 * Every answer is prefilled, so Next alone walks the whole flow and finishes
 * with a plan; Back returns to the one before.
 */
function checkinSteps(ctx, date, draft, repaint, advance) {
  const { app, state, T } = ctx;
  const save = () => { app.saveDraft(date, draft); };
  // A tapped answer is a finished answer: show it, then move on by itself.
  const chips = (items, isOn, pick, label) => flowChips(items, isOn, (item) => {
    pick(item);
    save();
    repaint();
    if (advance) advance();
  }, label);
  const at = (list) => list.map((value) => ({ key: value, label: String(value) }));
  const steps = [];

  // One tap, in the same chip language as setup: nobody has to read a clock
  // face at 6am. The chosen chip carries the exact time.
  const tomorrowPlan = date > state.today;
  const wakeControl = () => {
    if (tomorrowPlan) {
      // Tomorrow is a start time, not a memory: offer the usual wake and its
      // neighbours, never "just woke" at 8pm.
      const usual = state.profile.wake ? parseClock(state.profile.wake) : parseClock('07:00');
      const near = [-30, 0, 30].map((d) => Math.max(0, Math.min(1439, usual + d)));
      const options = near.map((value) => ({ key: value, label: formatClock(value) }));
      options.push({ key: 'custom', label: T('checkin.wakeCustom') });
      // A flag, not a comparison: the custom chip must open its field even when
      // the draft already holds one of the offered times.
      if (draft.wakeCustom == null) draft.wakeCustom = !near.map(formatClock).includes(draft.wake);
      const isOn = (item) => (item.key === 'custom'
        ? draft.wakeCustom === true
        : draft.wakeCustom !== true && formatClock(item.key) === draft.wake);
      const row = chips(options, isOn, (item) => {
        if (item.key === 'custom') { draft.wakeCustom = true; save(); return; }
        draft.wakeCustom = false;
        draft.wake = formatClock(item.key);
        save();
      }, T('checkin.wakeTomorrow'));
      const wrap = h('div', { class: 'stack' });
      wrap.append(row);
      wrap.append(draft.wakeCustom === true
        ? TimeField('', draft.wake, (v) => { draft.wake = v; draft.wakeCustom = true; save(); })
        : h('p', { class: 'small dim', text: T('checkin.wakeChosen', { time: draft.wake }) }));
      return wrap;
    }
    const nowMin = minutesOfDay(new Date());
    const backs = [0, 60, 120, 180];
    const at = (back) => formatClock(Math.max(0, nowMin - back));
    const options = backs.map((back) => ({
      key: back,
      label: back === 0 ? T('checkin.wakeNow', { time: at(0) }) : T('checkin.wakeAgo', { n: back / 60, time: at(back) }),
    }));
    options.push({ key: 'custom', label: T('checkin.wakeCustom') });
    if (draft.wakeCustom == null) draft.wakeCustom = !backs.some((back) => draft.wake === at(back));
    const isOn = (item) => (item.key === 'custom'
      ? draft.wakeCustom === true
      : draft.wakeCustom !== true && draft.wake === at(item.key));
    const row = chips(options, isOn, (item) => {
      if (item.key === 'custom') { draft.wakeCustom = true; save(); return; }
      draft.wakeCustom = false;
      draft.wake = at(item.key);
      save();
    }, T('checkin.wake'));
    const wrap = h('div', { class: 'stack' });
    wrap.append(row);
    wrap.append(draft.wakeCustom === true
      ? TimeField('', draft.wake, (v) => { draft.wake = v; draft.wakeCustom = true; save(); })
      : h('p', { class: 'small dim', text: T('checkin.wakeChosen', { time: draft.wake }) }));
    return wrap;
  };
  steps.push({
    key: 'wake',
    title: tomorrowPlan ? T('checkin.wakeTomorrow') : T('checkin.wake'),
    hint: tomorrowPlan ? T('checkin.wakeTomorrowHint') : T('checkin.wakeHint'),
    control: wakeControl,
  });
  steps.push({ key: 'bed', title: T('checkin.bed'),
    control: () => TimeField('', draft.bed, (v) => { draft.bed = v; save(); }) });
  steps.push({ key: 'from', title: T('checkin.freeFrom'),
    control: () => TimeField('', draft.from, (v) => { draft.from = v; save(); }) });
  steps.push({ key: 'until', title: T('checkin.freeUntil'),
    control: () => TimeField('', draft.until, (v) => { draft.until = v; save(); }) });
  steps.push({ key: 'mode', title: T('checkin.mode'),
    control: () => chips([
      { key: 'normal', label: T('checkin.normal') }, { key: 'recovery', label: T('checkin.recovery') },
      { key: 'low-energy', label: T('checkin.lowEnergy') }, { key: 'no-motivation', label: T('checkin.noMood') },
      { key: 'travel', label: T('checkin.travel') }, { key: 'off', label: T('checkin.off') },
    ], (item) => draft.mode === item.key, (item) => { draft.mode = item.key; }, T('checkin.mode')) });
  steps.push({ key: 'condition', title: T('checkin.condition'),
    control: () => chips([
      { key: 'fine', label: T('checkin.sleepOk') }, { key: 'tired', label: T('checkin.sleepTired') },
      { key: 'unwell', label: T('checkin.sleepSick') }, { key: 'unknown', label: T('checkin.dontKnow') },
    ], (item) => draft.condition === item.key, (item) => { draft.condition = item.key; }, T('checkin.condition')) });
  steps.push({ key: 'context', title: T('checkin.context'),
    control: () => chips([
      { key: 'home', label: T('checkin.home') }, { key: 'college', label: T('checkin.college') }, { key: 'office', label: T('checkin.office') },
      { key: 'commute', label: T('checkin.commuting') }, { key: 'other', label: T('checkin.elsewhere') },
    ], (item) => draft.context === item.key, (item) => { draft.context = item.key; }, T('checkin.context')) });

  if ((state.profile.roles || []).includes('student')) {
    steps.push({ key: 'classes', title: T('checkin.classesQ'),
      control: () => chips([0, 1, 2, 3, 4, 5].map((n) => ({ key: n, label: n === 5 ? '5+' : String(n) })),
        (item) => Number(draft.classes) === item.key, (item) => { draft.classes = item.key; }, T('checkin.classes')) });
    // The app cannot know a timetable it was never told: the hour and the length
    // are asked here too, so the long path and the two-tap path agree.
    steps.push({ key: 'classStart', title: T('checkin.classStartQ'),
      control: () => TimeField('', draft.classStart, (v) => { draft.classStart = v; save(); }) });
    steps.push({ key: 'classLength', title: T('checkin.classLengthQ'),
      control: () => chips([
        { key: 60, label: T('checkin.classHour1') },
        { key: 90, label: T('checkin.classHour15') },
        { key: 120, label: T('checkin.classHour2') },
      ], (item) => Number(draft.classMinutes) === item.key, (item) => { draft.classMinutes = item.key; save(); }, T('checkin.classLengthQ')) });
  } else {
    steps.push({ key: 'focusMinutes', title: T('checkin.focusQ'),
      control: () => chips(at([0, 30, 60, 90, 120, 180]), (item) => Number(draft.focusMinutes) === item.key,
        (item) => { draft.focusMinutes = item.key; }, T('checkin.focusLabel')) });
    steps.push({ key: 'commuteMinutes', title: T('checkin.commuteQ'),
      control: () => chips(at([0, 15, 30, 45, 60, 90]), (item) => Number(draft.commuteMinutes) === item.key,
        (item) => { draft.commuteMinutes = item.key; }, T('checkin.commuteLabel')) });
  }

  steps.push({ key: 'energy', title: T('checkin.energyQ'),
    control: () => chips([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => ({ key: n, label: String(n) }))
      .concat([{ key: 'unknown', label: T('checkin.dontKnow') }]),
      (item) => (draft.energy == null ? 'unknown' : Number(draft.energy)) === item.key,
      (item) => { draft.energy = item.key === 'unknown' ? null : item.key; }, T('checkin.energyLabel')) });
  steps.push({ key: 'quality', title: T('checkin.sleepQ'),
    control: () => chips([
      { key: 'unknown', label: T('checkin.dontKnow') }, { key: 1, label: '1' }, { key: 2, label: '2' },
      { key: 3, label: '3' }, { key: 4, label: '4' }, { key: 5, label: '5' },
    ], (item) => (draft.quality == null ? 'unknown' : draft.quality) === item.key,
    (item) => { draft.quality = item.key === 'unknown' ? null : item.key; }, T('checkin.quality')) });
  steps.push({ key: 'mood', title: T('checkin.moodQ'), hint: T('checkin.moodHint'),
    control: () => TextField('', draft.mood || '', (v) => { draft.mood = v; save(); }, { placeholder: T('checkin.moodPlaceholder') }) });
  return steps;
}

/**
 * The day's plan, built from the one thing that actually changes daily.
 *
 * The full check-in asks ten things, which is why "two taps" never felt like
 * two taps and the plan often went unanswered. This asks the one question the
 * engine cannot guess - how many classes today - and builds the rest from what
 * the person already told the app. Everything else stays one tap away.
 */
export function openQuickBuild(ctx) {
  const { app, state, T } = ctx;
  const profile = state.profile || {};
  const isStudent = (profile.roles || []).includes('student');
  let classes = Number(profile.classes);
  if (!Number.isFinite(classes)) classes = 2;

  // The plan starts now, so the class time does too: an hour that has gone is
  // not a chip, it is a trap that fills the day with rows already finished.
  const nowMin = minutesOfDay(new Date());
  const baseHour = Math.max(7, Math.min(21, Math.ceil(nowMin / 60)));
  const savedStart = profile.classStart ? parseClock(profile.classStart) : null;
  let start = Number.isFinite(savedStart) && savedStart >= baseHour * 60 ? savedStart : baseHour * 60;
  let length = Number(profile.classMinutes);
  if (![60, 90, 120].includes(length)) length = 120;
  // How long the answer holds. A routine that already covers today keeps its
  // scope, so editing one number does not quietly turn "every day" into "today".
  const currentRoutine = typeof app.classRoutine === 'function' ? app.classRoutine() : null;
  let scope = currentRoutine && currentRoutine.scope ? currentRoutine.scope : 'today';

  const body = h('div', { class: 'stack' });
  let sheet = null;

  // The times offered are the next five hours, plus whatever the person told
  // the app before when it is still ahead of them.
  const hours = [];
  for (let i = 0; i < 5; i += 1) {
    const hour = baseHour + i;
    if (hour <= 22) hours.push(hour * 60);
  }
  if (start > baseHour * 60 && !hours.includes(start) && start <= 22 * 60) hours.push(start);
  hours.sort((a, b) => a - b);

  const summary = h('p', { class: 'small dim' });
  const timing = h('div', { class: 'stack' });

  const paintSummary = () => {
    if (!classes) {
      summary.textContent = T('checkin.noClasses');
      return;
    }
    const from = start;
    const to = start + classes * length;
    summary.textContent = T('checkin.classSpan', {
      n: classes, from: formatClock(from), to: formatClock(Math.min(to, 24 * 60 - 1)),
    });
    // Six hours of classes in one stretch is a real day, and it has a real
    // consequence: the evening meal moves after them. Better said now.
    if (classes * length >= 360) {
      summary.textContent += ' · ' + T('checkin.longTimetable');
    }
  };

  const paintTiming = () => {
    timing.replaceChildren();
    timing.append(h('p', { class: 'flow-q', text: T('checkin.classStartQ') }));
    const startRow = h('div', { class: 'chip-row' });
    const customField = h('div', { class: 'stack' });
    let customOpen = !hours.includes(start);
    const paintStart = () => {
      startRow.replaceChildren();
      for (const minutes of hours) {
        startRow.append(Chip(formatClock(minutes), {
          selected: !customOpen && start === minutes,
          onClick: () => { customOpen = false; start = minutes; paintStart(); paintSummary(); },
        }));
      }
      // A timetable the chips do not cover is still a timetable: the clock is
      // the person's, not a fixed list of hours.
      startRow.append(Chip(T('checkin.classStartOther'), {
        selected: customOpen,
        onClick: () => { customOpen = true; paintStart(); paintSummary(); },
      }));
      customField.replaceChildren();
      if (customOpen) {
        customField.append(TimeField('', formatClock(start), (value) => {
          if (/^\d{2}:\d{2}$/.test(value)) { start = parseClock(value); paintSummary(); }
        }));
      }
    };
    paintStart();
    timing.append(startRow, customField);

    timing.append(h('p', { class: 'flow-q', text: T('checkin.classLengthQ') }));
    const lengthRow = h('div', { class: 'chip-row' });
    const paintLength = () => {
      lengthRow.replaceChildren();
      for (const minutes of [60, 90, 120]) {
        const key = minutes === 60 ? 'checkin.classHour1' : minutes === 90 ? 'checkin.classHour15' : 'checkin.classHour2';
        lengthRow.append(Chip(T(key), {
          selected: length === minutes,
          onClick: () => { length = minutes; paintLength(); paintSummary(); },
        }));
      }
    };
    paintLength();
    timing.append(lengthRow);
    timing.append(summary);
  };

  const scopeBlock = h('div', { class: 'stack' });
  const paintScope = () => {
    scopeBlock.replaceChildren();
    scopeBlock.append(h('p', { class: 'flow-q', text: T('routine.scopeQ') }));
    const row = h('div', { class: 'chip-row' });
    for (const key of ['today', '3d', '5d', 'weekdays', 'daily']) {
      row.append(Chip(T('routine.scope.' + key), {
        selected: scope === key,
        onClick: () => { scope = key; paintScope(); },
      }));
    }
    scopeBlock.append(row);
    scopeBlock.append(h('p', { class: 'small dim', text: T('routine.remember') }));
  };

  if (isStudent) {
    body.append(h('p', { class: 'flow-q', text: T('checkin.classesQ') }));
    const row = h('div', { class: 'chip-row' });
    const paint = () => {
      row.replaceChildren();
      for (const n of [0, 1, 2, 3, 4, 5]) {
        row.append(Chip(n === 5 ? '5+' : String(n), {
          selected: classes === n,
          onClick: () => { classes = n; paint(); paintTiming(); paintSummary(); },
        }));
      }
    };
    paint();
    body.append(row);
    body.append(timing);
    paintTiming();
    body.append(scopeBlock);
    paintScope();
    paintSummary();
  } else {
    body.append(h('p', { class: 'small dim', text: T('checkin.quickNote') }));
  }

  const close = () => { if (sheet) { sheet.close(); sheet.remove(); } };
  body.append(Button(T('checkin.quickBuild'), async () => {
    close();
    const now = minutesOfDay(new Date());
    const wake = parseClock(profile.wake || '07:00');
    const bed = parseClock(profile.bed || '22:00');
    const from = Math.max(wake, Math.min(now, Math.max(wake, bed - 30)));
    try {
      await app.runCheckin({
        date: state.today,
        wake: profile.wake || '07:00',
        bed: profile.bed || '22:00',
        from: formatClock(from),
        until: profile.bed || '22:00',
        classes: isStudent ? classes : null,
        // The timetable the person just gave, not the one the app assumed.
        classStart: isStudent && classes ? formatClock(start) : undefined,
        classMinutes: isStudent && classes ? length : undefined,
        mode: (state.mode && state.mode.type) || 'normal',
        effort: profile.effort,
      });
      if (isStudent) {
        await app.saveProfile({
          classes,
          classStart: formatClock(start),
          classMinutes: length,
        });
        // The answer, kept where tomorrow can find it: the same timetable, for
        // as many days as the person said it holds.
        await app.saveClassRoutine({
          count: classes,
          start: formatClock(start),
          minutes: length,
          scope,
          from: state.today,
        });
      }
      app.toast(T('checkin.builtToast'));
    } catch (error) {
      app.toast(error.message, { kind: 'error' });
    }
  }, { kind: 'primary' }));
  body.append(Button(T('checkin.moreOptions'), () => { close(); openCheckinSheet(ctx); }, { small: true, kind: 'ghost' }));
  sheet = Sheet(T('checkin.quickTitle'), body);
  return sheet;
}

function submitCheckin(ctx, date, onSubmitted) {
  const { app, state, T } = ctx;
  if (onSubmitted) onSubmitted();
  const draft = checkinDraft(state, date, () => new Date());
  // A window that ends before it starts builds a broken day: say so and stay.
  const minutes = (clock) => {
    const [h, m] = String(clock || '00:00').split(':').map(Number);
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  };
  if (minutes(draft.until) <= minutes(draft.from)) {
    app.toast(T('checkin.windowReversed'), { kind: 'error' });
    return Promise.resolve(false);
  }
  return app.runCheckin({
    date,
    wake: draft.wake,
    bed: draft.bed,
    from: draft.from,
    until: draft.until,
    classes: (state.profile.roles || []).includes('student') ? draft.classes : null,
    classStart: (state.profile.roles || []).includes('student') && draft.classes ? draft.classStart : undefined,
    classMinutes: (state.profile.roles || []).includes('student') && draft.classes ? Number(draft.classMinutes) || 120 : undefined,
    focusMinutes: draft.focusMinutes,
    commuteMinutes: draft.commuteMinutes,
    mode: draft.mode,
    energy: draft.energy,
    quality: draft.quality,
    mood: draft.mood,
    condition: draft.condition,
    context: draft.context,
  }, { now: date === state.today ? minutesOfDay(new Date()) : 0 }).then(async () => {
    clearDraft(date);
    await app.clearDraft(date);
    const dialog = document.querySelector('dialog.sheet');
    if (dialog) { dialog.close(); dialog.remove(); }
    const built = app.currentDay(date);
    app.toast(T('ui.planReady', { n: built && built.blocks ? built.blocks.length : 0 }));
    app.setView('home');
  }).catch((error) => {
    app.toast(error.message, { kind: 'error' });
  });
}

function dayHasPlan(app, date) {
  return Boolean(app.currentDay(date).blocks.length);
}

/** Nothing left to schedule: the bedtime has arrived (or is within half an hour). */
export function dayIsOver(state) {
  const now = new Date();
  return planTarget(state.today, state.profile && state.profile.wake, state.profile && state.profile.bed,
    now.getHours() * 60 + now.getMinutes()).late;
}

export function openCheckinSheet(ctx, options = {}) {
  const { app, state, T } = ctx;
  const date = options.date || state.selectedDate;
  const tomorrow = date !== state.today;
  const draft = checkinDraft(state, date, () => new Date());
  const frame = flowFrame({ inline: true });
  // The setup flow is full screen, so building a plan is full screen too: same
  // kicker, same rule, same Back / Next, and no sheet chrome over it.
  const dialog = Sheet(tomorrow
    ? T('checkin.tomorrowTitle', { wake: state.profile.wake || '07:00' })
    : T('checkin.title'), frame.host);
  // Walking away must not leave an empty day: the builder writes a simple
  // default plan from the same answers it already had.
  dialog.addEventListener('close', () => {
    if (dialog.dataset.submitted === '1') return;
    if (dayHasPlan(app, date)) return;
    // Walking away is not an answer, so the app does not invent one: a routine
    // the person actually gave builds the day, and without one the day stays
    // empty and the card asks again. A silent build from stale defaults is the
    // reason the app stopped asking at all.
    const routine = typeof app.routineForDate === 'function' ? app.routineForDate(date) : null;
    if (!routine) return;
    app.runCheckin({
      date,
      wake: draft.wake,
      bed: draft.bed,
      from: draft.from,
      until: draft.until,
      classes: routine.count,
      classStart: routine.count ? routine.start : undefined,
      classMinutes: routine.count ? routine.minutes : undefined,
      effort: state.profile.effort,
      mode: 'normal',
    }, { silent: true }).then(() => app.emit()).catch(() => {});
  });
  if (tomorrow) {
    // The full-screen flow hides the sheet title, so it says out loud what it
    // is building: today is gone, this is tomorrow.
    frame.host.insertBefore(h('p', { class: 'flow-lead', text: T('checkin.tomorrowLead', { wake: state.profile.wake || '07:00' }) }), frame.head);
  }
  dialog.classList.add('flow-screen');
  const steps = checkinSteps(ctx, date, draft, () => paint(), () => go(1));
  const view = { step: 0 };
  const last = () => view.step === steps.length - 1;

  const paint = () => {
    delete frame.host.dataset.leave;
    const step = steps[view.step];
    flowHead(frame.head, { label: T('nav.plan'), step: view.step, total: steps.length });
    frame.body.replaceChildren();
    frame.foot.replaceChildren();
    frame.body.append(h('h1', { class: 'ob-title', text: step.title }));
    if (step.hint) frame.body.append(flowQuestion(step.hint));
    frame.body.append(step.control());
    if (view.step > 0) {
      frame.foot.append(Button(T('ui.back'), () => go(-1), { kind: 'ghost' }));
    } else {
      // The first step has no Back, so it carries the way out.
      frame.foot.append(Button(T('common.cancel'), () => { dialog.close(); dialog.remove(); }, { kind: 'ghost' }));
    }
    frame.foot.append(h('span', { class: 'spacer' }));
    frame.foot.append(Button(last() ? T('home.buildPlan') : T('ui.continue'), () => {
      if (last()) submitCheckin(ctx, date, () => { dialog.dataset.submitted = '1'; });
      else go(1);
    }, { kind: 'primary' }));
  };

  const go = (delta) => {
    const next = Math.max(0, Math.min(view.step + delta, steps.length - 1));
    if (next === view.step) return;
    flowStep(frame.host, delta > 0 ? 'fwd' : 'back', () => { view.step = next; paint(); });
  };

  paint();
  return dialog;
}

function openWhySheet(ctx, block) {
  const { app, T } = ctx;
  const day = app.currentDay();
  const body = h('div', { class: 'stack' });
  body.append(h('p', { text: labelFor(block.label, state.locale) + ' · ' + formatClock(block.start) + ' – ' + formatClock(block.end) }));
  body.append(h('p', { class: 'muted', text: T('ui.placedBy', { v: day.ruleVersion }) + ' ' + (block.reason ? (REASON_TEXT[block.reason] || block.reason) : T('ui.reasonNext')) }));
  if (day.unplaced.length) body.append(h('p', { class: 'small muted', text: T('ui.notScheduled', { list: day.unplaced.map((u) => labelFor(u.label, state.locale) + ' (' + reasonText(T, u.reason) + ')').join(', ') }) }));
  body.append(h('p', { class: 'small dim', text: T('ui.precedence') }));
  Sheet(T('home.why'), body);
}

function openGapSheet(ctx, gaps) {
  const { app, T } = ctx;
  const body = h('div', { class: 'stack' });
  body.append(h('p', { class: 'muted', text: T('return.gap', { days: gaps.length }) }));
  const chosen = new Set(gaps);
  const list = h('div', { class: 'row-flex' });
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
  body.append(h('p', { class: 'small dim', text: T('home.dayAnswerNote') }));
  body.append(row);
  Sheet(T('return.welcome'), body);
}

export function openChecklistSheet(ctx, block) {
  const { app, T } = ctx;
  const date = ctx.state.selectedDate;
  const body = h('div', { class: 'stack' });
  const current = app.currentDay(date).blocks.find((b) => b.id === block.id);
  const items = (current && current.checklist) || [];
  if (!items.length) body.append(h('p', { class: 'muted', text: T('ui.noItems') }));
  for (const item of items) {
    const label = h('label', { class: 'row-flex small' });
    const box = h('input', { type: 'checkbox' });
    box.checked = item.done;
    box.addEventListener('change', async () => { await app.toggleChecklistItem(block.id, item.id); document.querySelector('dialog.sheet')?.close(); openChecklistSheet(ctx, block); });
    label.append(box, h('span', { text: item.label }));
    body.append(label);
  }
  let value = '';
  body.append(TextField('Add an item', '', (v) => { value = v; }));
  body.append(Button(T('ui.add'), async () => {
    try {
      await app.addChecklistItem(block.id, value);
      document.querySelector('dialog.sheet')?.close();
      openChecklistSheet(ctx, block);
    } catch (error) { app.toast(error.message, { kind: 'error' }); }
  }, { kind: 'primary' }));
  Sheet(T('ui.checklist') + ' · ' + block.label, body);
}

function renderEveningCard(ctx, date) {
  const { app, T } = ctx;
  const existing = app.journalFor(date);
  const card = Surface(T('home.evening'), { subtitle: T('home.eveningHint') });
  if (existing && existing.fields) {
    card.append(h('p', { text: existing.fields.best || existing.fields.emoji || '—' }));
    if (existing.fields.improve) card.append(h('p', { class: 'small muted', text: existing.fields.improve }));
    const row = h('div', { class: 'row-flex' });
    row.append(Button(T('ui.edit'), () => openJournalSheet(ctx, date), { small: true, kind: 'ghost' }));
    row.append(Button(T('common.delete'), async () => { await app.deleteJournal(date); }, { small: true, kind: 'ghost' }));
    card.append(row);
    return card;
  }
  card.append(Button(T('ui.open'), () => openJournalSheet(ctx, date), { small: true, kind: 'primary' }));
  card.append(h('p', { class: 'small dim', text: T('journal.private') }));
  return card;
}

const EMOJI = ['🙂', '😌', '😐', '😕', '😴', '🔥'];

export function openJournalSheet(ctx, date) {
  const { app, T } = ctx;
  const existing = app.journalFor(date);
  const fields = (existing && existing.fields) || {};
  const draft = {
    best: fields.best || '', improve: fields.improve || '', tomorrow: fields.tomorrow || '',
    mood: fields.mood || '', obstacle: fields.obstacle || '', lesson: fields.lesson || '',
    plannedBed: fields.plannedBed || '', emoji: fields.emoji || '',
  };
  const body = h('div', { class: 'stack' });
  const emojiRow = h('div', { class: 'row-flex' });
  for (const symbol of EMOJI) {
    emojiRow.append(Chip(symbol, { selected: draft.emoji === symbol, onClick: () => { draft.emoji = draft.emoji === symbol ? '' : symbol; } }));
  }
  body.append(h('p', { class: 'field-label', text: T('ui.howFeel') }), emojiRow);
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
  if (existing && existing.fields) {
    row.append(Button(T('common.delete'), async () => { await app.deleteJournal(date); document.querySelector('dialog.sheet')?.close(); }, { kind: 'ghost' }));
  }
  row.append(Button(T('journal.skip'), () => { document.querySelector('dialog.sheet')?.close(); }, { kind: 'ghost' }));
  body.append(row);
  Sheet(T('journal.title'), body);
}
