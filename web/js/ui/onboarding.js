/**
 * First run. Short by design: three universal screens, at most one screen of
 * the chosen goal's own questions, effort, then the plan it built. Every answer
 * is a tap, a chip or a slider; nothing is typed. Each screen answers back with
 * one line of real consequence, computed from the draft, and a progress count
 * that reflects the actual path for this person.
 *
 * Nothing is saved until the plan is accepted, so leaving mid-flow leaves no
 * half-built profile. A fresh install always starts at the first screen.
 */
import { h } from './dom.js';
import { Button, Chip, Sheet } from './components.js';
import { flowFrame, flowHead, flowStep } from './flow.js';
import { formatClock, parseClock } from '../core/time.js';
import {
  GOALS, STUDY_FOCUS, EFFORT, normalizeIntent, normalizeEffort, filterByEffort,
  describeIntent, suggestedHabits,
} from '../core/intent.js';
import { HABIT_LIBRARY as HABIT_DATA } from '../data/habits.js';
import { buildDayForRoles } from '../core/days.js';
import { planDay } from '../core/rules.js';
import { EXAMS, CLASS_LEVELS, BOARDS } from '../core/examplan.js';
import { CAPACITY_CHOICES, DEFAULT_CAPACITY, START_SITTINGS } from '../core/ramp.js';

// label is Hinglish, enLabel is English: the chips follow the app's language.
export const ROLE_OPTIONS = [
  { key: 'student', label: 'Student', enLabel: 'Student' },
  { key: 'working', label: 'Naukri', enLabel: 'Job' },
  { key: 'business', label: 'Dhandha', enLabel: 'Business' },
  { key: 'homemaker', label: 'Ghar', enLabel: 'Home' },
  { key: 'mixed', label: 'Milajula', enLabel: 'Mixed' },
  { key: 'custom', label: 'Apna', enLabel: 'My own' },
];

const HOUR_CHOICES = [
  { key: 1, label: '1 ghanta', enLabel: '1 hour' },
  { key: 2, label: '2 ghante', enLabel: '2 hours' },
  { key: 3, label: '3 ghante', enLabel: '3 hours' },
  { key: 4, label: '4+ ghante', enLabel: '4+ hours' },
];
const FOCUS_LENGTH = [
  { key: 25, label: '25 min', enLabel: '25 min' },
  { key: 45, label: '45 min', enLabel: '45 min' },
  { key: 60, label: '1 ghanta', enLabel: '1 hour' },
];
const FOCUS_WINDOW = [
  { key: 'morning', label: 'Subah', enLabel: 'Morning' },
  { key: 'afternoon', label: 'Dopahar', enLabel: 'Afternoon' },
  { key: 'night', label: 'Raat', enLabel: 'Night' },
];
const FITNESS_KIND = [
  { key: 'walk', label: 'Chalna', enLabel: 'Walk' },
  { key: 'gym', label: 'Gym', enLabel: 'Gym' },
  { key: 'home', label: 'Ghar', enLabel: 'At home' },
  { key: 'yoga', label: 'Yoga', enLabel: 'Yoga' },
];
const DAYS_A_WEEK = [2, 3, 4, 5, 6].map((n) => ({ key: n, label: n + ' din', enLabel: n + ' days' }));
const WIND_DOWN = [15, 30, 45, 60].map((n) => ({ key: n, label: n + ' min', enLabel: n + ' min' }));
const HABIT_EXTRA = [
  { key: 'Water', name: 'Paani', enLabel: 'Water' },
  { key: 'No phone in bed', name: 'Bistar me phone nahi', enLabel: 'No phone in bed' },
  { key: 'Plan tomorrow', name: 'Kal ka plan', enLabel: 'Plan tomorrow' },
  { key: 'Stretch', name: 'Stretch', enLabel: 'Stretch' },
];
// One list, two jobs: the chips offered here, and the display name for any
// habit the plan suggests (suggestions use the library's own labels).
const HABIT_LIBRARY = ['Reading', 'Walking', 'Recall', 'Stretch', 'Journal', 'Water', 'No phone in bed', 'Plan tomorrow'];
const HABIT_NAME = HABIT_DATA.concat(HABIT_EXTRA).reduce((map, item) => {
  map[item.label || item.key] = item.name || item.label || item.key;
  return map;
}, {});

// Step titles are keys, not sentences: the words come from the string table.
const STEP_TITLE = {
  goals: 'onboarding.title.goals',
  shape: 'onboarding.title.shape',
  times: 'onboarding.title.times',
  study: 'onboarding.title.study',
  exams: 'onboarding.title.exams',
  focus: 'onboarding.title.focus',
  habits: 'onboarding.title.habits',
  fitness: 'onboarding.title.fitness',
  sleepGoal: 'onboarding.title.sleepGoal',
  effort: 'onboarding.title.effort',
  sample: 'onboarding.title.sample',
};

export function roleLabel(key, locale = 'en') {
  const found = ROLE_OPTIONS.find((r) => r.key === key);
  if (!found) return locale === 'hi-Latn' ? 'Milajula' : 'Mixed';
  return locale === 'hi-Latn' ? found.label : (found.enLabel || found.label);
}

function minutesInBed(wake, bed) {
  const w = parseClock(wake);
  const b = parseClock(bed);
  return ((w - b + 1440) % 1440) || 1440;
}

function clockText(minutes) {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(m / 60)).padStart(2, '0');
  const mm = String(m % 60).padStart(2, '0');
  return hh + ':' + mm;
}

function sleepText(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h + 'h' + (m ? ' ' + m + 'm' : '');
}

export function renderOnboarding(ctx, onDone, options = {}) {
  const { app, state, T } = ctx;
  const stored = normalizeIntent(state.profile.intent);
  const profile = state.profile || {};
  const detail = profile.goalDetail || {};
  const only = options.only || null;
  const draft = {
    goals: new Set(stored.goals),
    studyFocus: stored.studyFocus,
    role: Array.isArray(profile.roles) && profile.roles[0] ? profile.roles[0] : null,
    wake: profile.wake || '07:00',
    bed: profile.bed || '22:30',
    effort: normalizeEffort(profile.effort),
    studyHours: detail.studyHours || 2,
    examDate: detail.examDate || '',
    capacity: (detail.ramp && detail.ramp.capacity) || DEFAULT_CAPACITY,
    classLevel: detail.classLevel || '',
    board: detail.board || '',
    examPicks: Array.isArray(detail.exams) ? detail.exams.slice() : [],
    coachingDays: Array.isArray((detail.coaching || {}).days) ? detail.coaching.days.slice() : [],
    coachingStart: (detail.coaching || {}).start || '18:00',
    coachingEnd: (detail.coaching || {}).end || '20:00',
    focusLength: detail.focusLength || 45,
    focusWindow: detail.focusWindow || 'morning',
    habitPicks: Array.isArray(detail.habits) ? detail.habits.slice(0, 8) : [],
    fitnessKind: detail.fitnessKind || 'walk',
    fitnessDays: detail.fitnessDays || 4,
    sleepTarget: detail.sleepTarget || profile.bed || '22:30',
    windDown: detail.windDown || 30,
    step: 0,
    blocks: null,
    planEdited: false,
  };

  const { host, head, body, foot } = flowFrame({ inline: options.inline });
  if (!options.inline) document.body.classList.add('ob-focus');

  const goalScreen = () => {
    const goals = Array.from(draft.goals);
    if (goals.includes('everything')) return null;
    if (goals.includes('study')) return 'study';
    if (goals.includes('focus')) return 'focus';
    if (goals.includes('habits')) return 'habits';
    if (goals.includes('fitness')) return 'fitness';
    if (goals.includes('sleep')) return 'sleepGoal';
    return null;
  };
  const sequence = () => {
    if (only) return [only];
    const goal = goalScreen();
    const examStep = goal === 'study' ? ['exams'] : [];
    return ['goals', 'shape', 'times'].concat(goal ? [goal] : [], examStep, ['effort', 'sample']);
  };
  const stepKey = () => sequence()[Math.min(draft.step, sequence().length - 1)];

  const go = (delta) => {
    const next = Math.max(0, Math.min(draft.step + delta, sequence().length - 1));
    if (next === draft.step) return;
    const dir = delta > 0 ? 'fwd' : 'back';
    if (options.inline) {
      draft.step = next;
      render();
      return;
    }
    flowStep(host, dir, () => { draft.step = next; render(); });
  };
  const jump = (key, jumpOptions = {}) => {
    const at = sequence().indexOf(key);
    if (at < 0) return;
    if (jumpOptions.fromPreview) draft.returnTo = 'sample';
    draft.step = at;
    render();
  };
  const backToPreview = () => {
    draft.returnTo = null;
    jump('sample');
  };

  const save = async () => {
    const goals = Array.from(draft.goals);
    const studyFocus = goals.includes('study') ? draft.studyFocus : null;
    await app.saveProfile({
      roles: draft.role ? [draft.role] : [],
      wake: draft.wake,
      bed: draft.bed,
      sleepNeed: minutesInBed(draft.wake, draft.bed),
      effort: normalizeEffort(draft.effort),
      goalDetail: {
        studyHours: draft.studyHours,
        examDate: draft.examDate,
        ramp: { capacity: draft.capacity, sittings: START_SITTINGS },
        classLevel: draft.classLevel,
        board: draft.board,
        exams: draft.examPicks.filter((e) => e.key && e.date),
        coaching: draft.coachingDays.length
          ? { days: draft.coachingDays, start: draft.coachingStart, end: draft.coachingEnd }
          : null,
        focusLength: draft.focusLength,
        focusWindow: draft.focusWindow,
        habits: draft.habitPicks,
        fitnessKind: draft.fitnessKind,
        fitnessDays: draft.fitnessDays,
        sleepTarget: draft.sleepTarget,
        windDown: draft.windDown,
      },
    });
    await app.applyIntent({ goals, studyFocus });
  };

  const finish = async () => {
    await save();
    if (draft.planEdited && Array.isArray(draft.blocks)) {
      // Edited means accepted: write these blocks and never let the engine
      // place its own version over them.
      await app.updateDay(state.today, (day) => {
        // A sketch from the setup preview, not the day's plan: the builder
        // still runs, and these rows stay on the day as the person's own.
        day.needsBuild = true;
        day.blocks = draft.blocks.map((block, index) => ({
          id: block.id || 'ob-' + index,
          label: block.label,
          kind: block.kind || 'task',
          minutes: block.end - block.start,
          start: block.start,
          end: block.end,
          startLabel: formatClock(block.start),
          endLabel: formatClock(block.end),
          status: 'unknown',
          source: 'manual',
          date: state.today,
        }));
      }, { undoLabel: 'Plan from setup' });
      await app.saveProfile({ onboardingDone: true, startDate: state.today });
      if (onDone) onDone();
      else app.emit();
      return;
    }
    if (!only) {
      // The answers are saved; the plan itself is built in the builder that
      // opens next, in the same flow, never silently behind the person's back.
      await app.saveProfile({ onboardingDone: true, startDate: state.today });
    }
    if (onDone) onDone({ afterSetup: !only });
    else app.emit();
  };

  // ---- pieces ---------------------------------------------------------------
  // label is Hinglish and enLabel is English, so one table serves both languages.
  const optLabel = (item) => {
    if (!item) return '';
    return state.locale === 'hi-Latn' ? (item.label != null ? item.label : item.key) : (item.enLabel || item.label || item.key);
  };
  const optLine = (item) => (state.locale === 'hi-Latn' ? item.line : (item.enLine || item.line));
  const habitPickLabel = (key) => (state.locale === 'hi-Latn' ? (HABIT_NAME[key] || key) : key);

  const choiceGrid = (items, isOn, pick, compact) => {
    const grid = h('div', { class: 'choice-grid' + (compact ? ' choice-grid-compact' : '') });
    for (const item of items) {
      const on = isOn(item);
      const choice = h('button', {
        class: 'choice' + (on ? ' is-on' : ''), type: 'button',
        role: 'checkbox', 'aria-checked': on ? 'true' : 'false',
      }, h('span', { class: 'choice-name', text: optLabel(item) }),
        optLine(item) ? h('span', { class: 'choice-line', text: optLine(item) }) : null);
      choice.addEventListener('click', () => { pick(item, on); render(); });
      grid.append(choice);
    }
    return grid;
  };
  const CAPACITY_OPTIONS = CAPACITY_CHOICES.map((minutes) => ({ key: minutes, label: minutes + ' min', enLabel: minutes + ' min' }));
  const chipRow = (items, isOn, pick, label) => {
    const row = h('div', { class: 'chip-row', role: 'radiogroup', 'aria-label': label || undefined });
    for (const item of items) {
      row.append(Chip(optLabel(item), { selected: isOn(item), onClick: () => { pick(item); render(); } }));
    }
    return row;
  };
  const question = (text) => h('p', { class: 'flow-q', text });
  const consequence = (text) => h('p', { class: 'flow-consequence' }, h('span', { class: 'flow-consequence-dot', 'aria-hidden': 'true' }), h('span', { text }));

  const slider = (label, value, min, max, step, onInput, format) => {
    const id = 'sl-' + Math.random().toString(36).slice(2, 7);
    const out = h('span', { class: 'slider-value', text: format(value) });
    const input = h('input', { id, class: 'slider', type: 'range', min: String(min), max: String(max), step: String(step), value: String(value) });
    input.addEventListener('input', () => { out.textContent = format(Number(input.value)); });
    input.addEventListener('change', () => { onInput(Number(input.value)); render(); });
    return h('div', { class: 'slider-field' },
      h('div', { class: 'slider-head' }, h('label', { for: id, class: 'slider-label', text: label }), out),
      input);
  };

  const previewPlan = () => {
    const intent = { goals: Array.from(draft.goals), studyFocus: draft.studyFocus };
    const built = buildDayForRoles(draft.role ? [draft.role] : [], {
      classes: draft.role === 'student' ? 0 : null,
      classCount: 0,
      intent,
    });
    const tasks = filterByEffort(built.tasks || [], draft.effort);
    const result = planDay({
      now: 0,
      wake: draft.wake,
      bed: draft.bed,
      windows: [{ start: parseClock(draft.wake), end: parseClock(draft.bed) }],
      locks: built.locks || [],
      tasks,
      mode: 'normal',
    });
    return { placed: result.placed || [], tasks, role: built.role };
  };

  const consequenceFor = (key) => {
    const inBed = minutesInBed(draft.wake, draft.bed);
    if (key === 'goals') {
      if (!draft.goals.size) return T('onboarding.pickOneGoal');
      const described = describeIntent({ goals: Array.from(draft.goals), studyFocus: draft.studyFocus }, state.locale);
      return described.head + ' ' + described.plan;
    }
    if (key === 'shape') {
      if (!draft.role) return T('onboarding.pickOneTemplate');
      const { placed } = previewPlan();
      return T('onboarding.shapeLine', { role: roleLabel(draft.role, state.locale), wake: draft.wake, bed: draft.bed, n: placed.length });
    }
    if (key === 'times') {
      const windDown = clockText(parseClock(draft.bed) - draft.windDown);
      return T('onboarding.timesLine', { sleep: sleepText(inBed), wind: windDown });
    }
    if (key === 'study') {
      const focus = STUDY_FOCUS.find((f) => f.key === draft.studyFocus);
      const days = draft.examDate ? Math.max(0, Math.round((new Date(draft.examDate + 'T00:00:00') - new Date(state.today + 'T00:00:00')) / 86400000)) : null;
      const parts = [];
      const capacity = draft.capacity || DEFAULT_CAPACITY;
      parts.push(focus ? T('onboarding.studyLine2', { minutes: capacity, focus: optLabel(focus) }) : T('onboarding.pickOneStudy'));
      if (days != null) parts.push(T('onboarding.examIn', { n: days }));
      return parts.join(' ');
    }
    if (key === 'focus') {
      const block = draft.focusLength === 60 ? T('onboarding.hourBlock') : T('onboarding.minuteBlock', { n: draft.focusLength });
      return T('onboarding.focusLine', { block, when: optLabel(FOCUS_WINDOW.find((w) => w.key === draft.focusWindow) || FOCUS_WINDOW[0]) });
    }
    if (key === 'habits') {
      const picked = draft.habitPicks.length;
      if (!picked) return T('onboarding.nonePicked');
      if (picked <= 8) return T('onboarding.habitsSome', { picked });
      return T('onboarding.habitsMany', { picked });
    }
    if (key === 'fitness') {
      return T('onboarding.fitnessLine', { n: draft.fitnessDays, kind: optLabel(FITNESS_KIND.find((f) => f.key === draft.fitnessKind) || FITNESS_KIND[0]) });
    }
    if (key === 'sleepGoal') {
      return T('onboarding.sleepTargetLine', { bed: draft.sleepTarget, rest: clockText(parseClock(draft.sleepTarget) - draft.windDown) });
    }
    if (key === 'effort') {
      const { placed } = previewPlan();
      const effortWord = optLabel(EFFORT.find((e) => e.key === normalizeEffort(draft.effort)) || EFFORT[1]);
      return T('onboarding.effortLine', { effort: effortWord, n: placed.length });
    }
    return '';
  };

  // A date the way it is written here: dd/mm/yyyy, and never a day that has
  // already gone by. The stored value stays ISO, so nothing downstream changes.
  const toDayMonthYear = (iso) => {
    if (!iso) return '';
    const [y, m, d] = iso.split('-');
    return d + '/' + m + '/' + y;
  };
  const fromDayMonthYear = (text) => {
    const match = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/.exec(String(text || '').trim());
    if (!match) return null;
    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    return String(year) + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
  };
  const examDateField = () => {
    const wrap = h('div', { class: 'flow-date' });
    const input = h('input', {
      class: 'input', type: 'text', inputmode: 'numeric', maxlength: '10',
      placeholder: 'dd/mm/yyyy', 'aria-label': T('onboarding.examDate'), value: toDayMonthYear(draft.examDate),
    });
    const error = h('p', { class: 'field-hint is-warn', hidden: true });
    const check = () => {
      const raw = input.value.trim();
      if (!raw) { draft.examDate = ''; error.hidden = true; return; }
      const iso = fromDayMonthYear(raw);
      if (!iso) { draft.examDate = ''; error.textContent = T('onboarding.dateHint'); error.hidden = false; return; }
      if (iso < state.today) { draft.examDate = ''; error.textContent = T('onboarding.datePast'); error.hidden = false; return; }
      draft.examDate = iso;
      error.hidden = true;
    };
    input.addEventListener('input', check);
    input.addEventListener('change', () => { check(); render(); });
    wrap.append(input, error);
    return wrap;
  };

  const render = () => {
    delete host.dataset.leave;
    const key = stepKey();
    const steps = sequence();
    head.replaceChildren();
    body.replaceChildren();
    foot.replaceChildren();

    if (!options.inline) {
      const answered = Math.min(draft.step, steps.length - 1);
      // The total must not move under the person mid-flow: it is fixed as soon
      // as the goals are known, and hidden before that.
      // Before the goals are known the path is one step longer than the base
      // five (a goal always adds its own question), so the count is honest from
      // the first screen instead of appearing at step two.
      flowHead(head, { step: answered, total: draft.goals.size ? steps.length : null, only });

    } else {
      head.replaceChildren();
    }

    if (key === 'goals') {
      body.append(h('h1', { class: 'ob-title', text: T(STEP_TITLE.goals) }));
      body.append(choiceGrid(GOALS, (g) => draft.goals.has(g.key), (goal, on) => {
        if (on) {
          draft.goals.delete(goal.key);
          if (goal.key === 'study') draft.studyFocus = null;
        } else {
          draft.goals.add(goal.key);
          if (goal.key === 'everything') { draft.goals = new Set(['everything']); draft.studyFocus = null; }
          else draft.goals.delete('everything');
        }
      }));
    }

    if (key === 'shape') {
      body.append(h('h1', { class: 'ob-title', text: T(STEP_TITLE.shape) }));
      body.append(choiceGrid(ROLE_OPTIONS, (r) => draft.role === r.key, (role) => { draft.role = role.key; }, false));
    }

    if (key === 'times') {
      body.append(h('h1', { class: 'ob-title', text: T(STEP_TITLE.times) }));
      body.append(slider(T('onboarding.wakeLabel'), parseClock(draft.wake), 240, 660, 15, (v) => { draft.wake = clockText(v); }, (v) => clockText(v)));
      body.append(slider(T('onboarding.bedLabel'), parseClock(draft.bed), 1200, 1560, 15, (v) => { draft.bed = clockText(v); }, (v) => clockText(v)));
      body.append(h('p', { class: 'flow-inbed' }, h('strong', { text: sleepText(minutesInBed(draft.wake, draft.bed)) }), h('span', { text: ' ' + T('onboarding.sleepWord') })));
    }

    if (key === 'study') {
      body.append(h('h1', { class: 'ob-title', text: T(STEP_TITLE.study) }));
      body.append(chipRow(STUDY_FOCUS, (f) => draft.studyFocus === f.key, (focus) => { draft.studyFocus = draft.studyFocus === focus.key ? null : focus.key; }, T('onboarding.studyFocusLabel')));
      body.append(question(T('onboarding.capacityQ')));
      body.append(chipRow(CAPACITY_OPTIONS, (c) => draft.capacity === c.key, (c) => { draft.capacity = c.key; }, T('onboarding.capacityQ')));
      body.append(question(T('onboarding.examWhen')));
      body.append(examDateField());
    }

    if (key === 'exams') {
      body.append(h('h1', { class: 'ob-title', text: T(STEP_TITLE.exams) }));
      body.append(question(T('onboarding.classQ')));
      body.append(chipRow(CLASS_LEVELS, (c) => draft.classLevel === c.key, (c) => { draft.classLevel = draft.classLevel === c.key ? '' : c.key; }, T('onboarding.classQ')));
      body.append(question(T('onboarding.boardQ')));
      body.append(chipRow(BOARDS, (c) => draft.board === c.key, (c) => { draft.board = draft.board === c.key ? '' : c.key; }, T('onboarding.boardQ')));
      body.append(question(T('onboarding.examsQ')));
      const picked = (k) => draft.examPicks.some((e) => e.key === k);
      const row = h('div', { class: 'chip-row', role: 'group', 'aria-label': T('onboarding.examsQ') });
      for (const exam of EXAMS) {
        row.append(Chip(optLabel(exam), {
          selected: picked(exam.key),
          onClick: () => {
            draft.examPicks = picked(exam.key)
              ? draft.examPicks.filter((e) => e.key !== exam.key)
              : draft.examPicks.concat([{ key: exam.key, date: '' }]);
            render();
          },
        }));
      }
      body.append(row);
      // Every chosen exam gets its own date: one date cannot answer for three
      // papers in three different months.
      for (const entry of draft.examPicks) {
        const exam = EXAMS.find((e) => e.key === entry.key);
        if (!exam) continue;
        const field = h('div', { class: 'flow-date' });
        field.append(h('p', { class: 'flow-q', text: T('onboarding.examDateFor', { exam: optLabel(exam) }) }));
        const input = h('input', {
          class: 'input', type: 'text', inputmode: 'numeric', maxlength: '10',
          placeholder: 'dd/mm/yyyy', 'aria-label': T('onboarding.examDateFor', { exam: optLabel(exam) }),
          value: toDayMonthYear(entry.date || ''),
        });
        input.addEventListener('change', () => {
          const iso = fromDayMonthYear(input.value.trim());
          entry.date = iso && iso >= state.today ? iso : '';
          if (!entry.date) input.value = '';
          render();
        });
        field.append(input);
        body.append(field);
      }
      body.append(question(T('onboarding.coachingQ')));
      const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      const dayRow = h('div', { class: 'chip-row', role: 'group', 'aria-label': T('onboarding.coachingDays') });
      for (let i = 0; i < days.length; i += 1) {
        const on = draft.coachingDays.includes(i + 1);
        dayRow.append(Chip(days[i], {
          selected: on,
          onClick: () => {
            draft.coachingDays = on ? draft.coachingDays.filter((d) => d !== i + 1) : draft.coachingDays.concat([i + 1]);
            render();
          },
        }));
      }
      body.append(dayRow);
      if (draft.coachingDays.length) {
        const time = h('div', { class: 'flow-date' });
        time.append(h('p', { class: 'flow-q', text: T('onboarding.coachingTime') }));
        const from = h('input', { class: 'input', type: 'time', value: draft.coachingStart, 'aria-label': T('onboarding.coachingTime') });
        const to = h('input', { class: 'input', type: 'time', value: draft.coachingEnd, 'aria-label': T('onboarding.coachingTime') });
        from.addEventListener('change', () => { draft.coachingStart = from.value || '18:00'; render(); });
        to.addEventListener('change', () => { draft.coachingEnd = to.value || '20:00'; render(); });
        time.append(from, h('span', { class: 'flow-help', text: 'to' }), to);
        body.append(time);
      }
      body.append(h('p', { class: 'flow-help', text: T('onboarding.examsHint') }));
    }

    if (key === 'focus') {
      body.append(h('h1', { class: 'ob-title', text: T(STEP_TITLE.focus) }));
      body.append(question(T('onboarding.focusLengthQ')));
      body.append(chipRow(FOCUS_LENGTH, (c) => draft.focusLength === c.key, (c) => { draft.focusLength = c.key; }, T('onboarding.focusLengthLabel')));
      body.append(question(T('onboarding.focusWhenQ')));
      body.append(chipRow(FOCUS_WINDOW, (c) => draft.focusWindow === c.key, (c) => { draft.focusWindow = c.key; }, T('onboarding.focusWhenLabel')));
    }

    if (key === 'habits') {
      body.append(h('h1', { class: 'ob-title', text: T(STEP_TITLE.habits) }));
      const suggested = suggestedHabits({ goals: Array.from(draft.goals), studyFocus: draft.studyFocus });
      const list = suggested.concat(HABIT_LIBRARY.filter((t) => !suggested.includes(t)));
      // Three is the cap: once it is full the rest go quiet, so a fourth tap is
      // never swallowed silently.
      // Eight at once is the ceiling: past that none of them survive. The app
      // says so and still lets the tap through.
      const full = false;
      const row = h('div', { class: 'chip-row', role: 'group', 'aria-label': T('onboarding.startHabits') });
      for (const key of list) {
        const on = draft.habitPicks.includes(key);
        row.append(Chip(habitPickLabel(key), {
          selected: on,
          disabled: full && !on,
          onClick: () => {
            if (draft.habitPicks.includes(key)) draft.habitPicks = draft.habitPicks.filter((t) => t !== key);
            else draft.habitPicks = draft.habitPicks.concat(key);
            render();
          },
        }));
      }
      body.append(row);
    }

    if (key === 'fitness') {
      body.append(h('h1', { class: 'ob-title', text: T(STEP_TITLE.fitness) }));
      body.append(question(T('onboarding.howQ')));
      body.append(chipRow(FITNESS_KIND, (c) => draft.fitnessKind === c.key, (c) => { draft.fitnessKind = c.key; }, T('onboarding.movementType')));
      body.append(question(T('onboarding.daysPerWeekQ')));
      body.append(chipRow(DAYS_A_WEEK, (c) => draft.fitnessDays === c.key, (c) => { draft.fitnessDays = c.key; }, T('onboarding.daysPerWeek')));
    }

    if (key === 'sleepGoal') {
      body.append(h('h1', { class: 'ob-title', text: T(STEP_TITLE.sleepGoal) }));
      body.append(slider(T('onboarding.sleepTarget'), parseClock(draft.sleepTarget), 1200, 1560, 15, (v) => { draft.sleepTarget = clockText(v); }, (v) => clockText(v)));
      body.append(question(T('onboarding.windDownQ')));
      body.append(chipRow(WIND_DOWN, (c) => draft.windDown === c.key, (c) => { draft.windDown = c.key; }, T('onboarding.windDownLength')));
    }

    if (key === 'effort') {
      body.append(h('h1', { class: 'ob-title', text: T(STEP_TITLE.effort) }));
      body.append(choiceGrid(EFFORT, (e) => draft.effort === e.key, (item) => { draft.effort = item.key; }, true));
    }

    if (key === 'sample') {
      body.append(h('p', { class: 'ob-eyebrow', text: draft.planEdited ? T('onboarding.yourPlan') : T('onboarding.glance') }));
      if (!draft.planEdited) body.append(h('p', { class: 'ob-lead', text: T(STEP_TITLE.sample) }));
      body.append(samplePanel());
      const summary = h('div', { class: 'setup-summary' }, ...answerRows({ fromPreview: true }));
      body.append(summary);
      body.append(Button(T('ui.changeMyAnswers'), () => openEditor(), { kind: 'ghost' }));
    }

    // One line of feedback, never two: an unanswered screen gets a quiet helper,
    // an answered one gets the computed consequence.
    const unanswered = (key === 'goals' && draft.goals.size === 0) || (key === 'shape' && !draft.role);
    if (key !== 'sample') {
      if (unanswered) body.append(h('p', { class: 'flow-help', text: key === 'goals'
        ? T('onboarding.pickOneGoal')
        : T('onboarding.pickOneTemplate') }));
      else if (consequenceFor(key)) body.append(consequence(consequenceFor(key)));
    }

    // actions
    foot.classList.toggle('ob-actions-stack', key === 'sample' && !only);
    // A first run you cannot leave is a trap: one quiet way out on every step.
    if (!only && key !== 'sample') {
      foot.append(Button(T('onboarding.skip'), () => finish(), { kind: 'ghost', small: true }));
    }
    if (!options.inline && draft.step > 0) foot.append(Button(T('ui.back'), () => go(-1), { kind: 'ghost' }));
    if (key === 'sample') {
      foot.append(Button(T('ui.changeSomething'), () => { draft.planEdited = true; sortBlocks(); render(); }, { kind: 'ghost' }));
      // Never disabled: a day with few blocks is still the person's day, and a
      // disabled primary button on the last screen is a dead end.
      const count = draft.planEdited ? currentBlocks().length : previewPlan().placed.length;
      foot.append(Button(only ? T('ui.save') : T('ui.useThisPlan'), finish, { kind: 'primary' }));
    } else if (only) {
      foot.append(Button(T('ui.save'), finish, { kind: 'primary' }));
    } else if ((key === 'goals' && draft.goals.size === 0) || (key === 'shape' && !draft.role)) {
      foot.append(Button(T('ui.continue'), () => go(1), { kind: 'primary', disabled: true }));
    } else {
      const advance = () => (draft.returnTo === 'sample' ? backToPreview() : go(1));
      if (key === 'study' || key === 'exams' || key === 'focus' || key === 'habits' || key === 'fitness' || key === 'sleepGoal') {
        foot.append(Button(T('ui.skip'), advance, { kind: 'ghost' }));
      }
      foot.append(Button(draft.returnTo === 'sample' ? T('ui.backToPreview') : T('ui.continue'), advance, { kind: 'primary' }));
    }
  };

  // Every answer the flow collected, in the order it asked. A row for a step
  // this run does not include is left out, so no edit points nowhere.
  const answerRows = (rowOptions = {}) => {
    const seq = sequence();
    const rows = [];
    const add = (label, value, step) => {
      if (!seq.includes(step)) return;
      rows.push(summaryRow(label, value || T('ui.notSet'), step, rowOptions));
    };
    add(T('onboarding.sumGoals'), Array.from(draft.goals).map((g) => optLabel(GOALS.find((x) => x.key === g) || { label: g })).join(', '), 'goals');
    add(T('onboarding.sumShape'), draft.role ? roleLabel(draft.role, state.locale) : '', 'shape');
    add(T('onboarding.sumSleep'), draft.wake + ' - ' + draft.bed, 'times');
    add(T('onboarding.sumStudy'), T('onboarding.studyRowValue', { hours: draft.studyHours }) + (draft.examDate ? ' \u00b7 ' + T('onboarding.examOn', { date: draft.examDate }) : ''), 'study');
    add(T('onboarding.sumFocus'), T('onboarding.focusRowValue', { n: draft.focusLength, when: optLabel(FOCUS_WINDOW.find((w) => w.key === draft.focusWindow) || FOCUS_WINDOW[0]) }), 'focus');
    add(T('onboarding.sumHabits'), draft.habitPicks.map((t) => habitPickLabel(t)).join(', '), 'habits');
    add(T('onboarding.sumMovement'), T('onboarding.fitnessRowValue', { n: draft.fitnessDays, kind: optLabel(FITNESS_KIND.find((f) => f.key === draft.fitnessKind) || FITNESS_KIND[0]) }), 'fitness');
    add(T('onboarding.sumSleepTarget'), T('onboarding.sleepRowValue', { bed: draft.sleepTarget, rest: draft.windDown }), 'sleepGoal');
    add(T('onboarding.sumEffort'), optLabel(EFFORT.find((e) => e.key === draft.effort) || EFFORT[1]), 'effort');
    return rows;
  };

  const openEditor = () => {
    const list = h('div', { class: 'setup-summary' });
    let dialog = null;
    const close = () => { if (dialog) { dialog.close(); dialog.remove(); } };
    for (const row of answerRows({ fromPreview: true, onPick: (step) => { close(); jump(step, { fromPreview: true }); } })) {
      row.append(h('span', { class: 'setup-row-action', text: T('ui.change') }));
      list.append(row);
    }
    dialog = Sheet(T('ui.changeSomething'), list);
    return dialog;
  };

  const summaryRow = (label, value, step, rowOptions = {}) => {
    const row = h('button', { class: 'setup-row', type: 'button' },
      h('span', { class: 'setup-row-label', text: label }),
      h('span', { class: 'setup-row-value', text: value }));
    row.addEventListener('click', () => {
      if (rowOptions.onPick) rowOptions.onPick(step);
      else jump(step, rowOptions);
    });
    return row;
  };

  const currentBlocks = () => {
    if (!Array.isArray(draft.blocks)) {
      draft.blocks = previewPlan().placed.map((block, index) => ({
        id: 'ob-' + index,
        label: block.label,
        kind: block.kind || 'task',
        start: block.start,
        end: block.end,
        locked: Boolean(block.locked || block.kind === 'class' || block.source === 'lock'),
      }));
    }
    return draft.blocks;
  };

  const sortBlocks = () => {
    if (Array.isArray(draft.blocks)) draft.blocks = draft.blocks.slice().sort((a, b) => a.start - b.start);
  };

  const overlapOf = (blocks) => {
    const sorted = blocks.slice().sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i += 1) {
      if (sorted[i].start < sorted[i - 1].end) return sorted[i].label;
    }
    return null;
  };

  // Order, start time and length all end the same way: everything after the
  // change slides forward to fit. A locked block (a class, a fixed commitment)
  // keeps its own time and is stepped around, never moved.
  const shiftFrom = (index) => {
    const blocks = currentBlocks();
    let cursor = blocks[index] ? blocks[index].end : 0;
    for (let i = index + 1; i < blocks.length; i += 1) {
      const block = blocks[i];
      if (block.locked) { cursor = Math.max(cursor, block.end); continue; }
      const length = Math.max(5, block.end - block.start);
      block.start = Math.max(cursor, block.start < cursor ? cursor : block.start);
      block.end = Math.min(1440, block.start + length);
      cursor = block.end;
    }
  };

  const reorder = (index, delta) => {
    const blocks = currentBlocks();
    const to = index + delta;
    if (to < 0 || to >= blocks.length || blocks[index].locked) return;
    const copy = blocks.slice();
    const moved = copy.splice(index, 1)[0];
    copy.splice(to, 0, moved);
    draft.blocks = copy;
    draft.planEdited = true;
    const from = Math.min(index, to);
    const block = copy[from];
    const length = Math.max(5, block.end - block.start);
    const previousEnd = copy.slice(0, from).reduce((end, b) => Math.max(end, b.end), parseClock(draft.wake));
    block.start = Math.max(previousEnd, Math.min(block.start, previousEnd));
    block.end = Math.min(1440, block.start + length);
    shiftFrom(from);
    render();
  };

  const timeSheet = (index) => {
    const block = currentBlocks()[index];
    const input = h('input', { class: 'input', type: 'time', value: formatClock(block.start), 'aria-label': 'Start time for ' + block.label });
    const body = h('div', { class: 'stack' }, h('label', { class: 'field-label', text: T('ui.startTime') }), input,
      h('p', { class: 'field-hint', text: T('ui.shiftHint') }));
    let dialog = null;
    body.append(Button(T('ui.setTime'), () => {
      const minutes = parseClock(input.value || formatClock(block.start));
      if (Number.isFinite(minutes)) {
        const length = block.end - block.start;
        block.start = Math.max(0, Math.min(1440 - length, minutes));
        block.end = block.start + length;
        draft.planEdited = true;
        shiftFrom(index);
        render();
      }
      if (dialog) { dialog.close(); dialog.remove(); }
    }, { kind: 'primary' }));
    dialog = Sheet(block.label, body);
    return dialog;
  };

  const lengthSheet = (index) => {
    const block = currentBlocks()[index];
    const body = h('div', { class: 'stack' }, h('p', { class: 'small dim', text: T('ui.howLong', { name: block.label }) }));
    const row = h('div', { class: 'chip-row' });
    let dialog = null;
    for (const minutes of [15, 20, 30, 45, 60, 90]) {
      row.append(Chip(minutes + 'm', {
        selected: block.end - block.start === minutes,
        onClick: () => {
          block.end = Math.min(1440, block.start + minutes);
          draft.planEdited = true;
          shiftFrom(index);
          if (dialog) { dialog.close(); dialog.remove(); }
          render();
        },
      }));
    }
    body.append(row);
    dialog = Sheet(T('ui.length'), body);
    return dialog;
  };

  const addBlock = () => {
    const name = h('input', { class: 'input', type: 'text', placeholder: T('onboarding.blockWhat'), 'aria-label': T('onboarding.blockName'), maxlength: '60' });
    const mins = h('input', { class: 'input', type: 'number', value: '30', min: '5', max: '240', step: '5', 'aria-label': 'Minutes', inputmode: 'numeric' });
    const body = h('div', { class: 'stack' },
      h('label', { class: 'field-label', text: T('ui.blockName') }), name,
      h('label', { class: 'field-label', text: T('ui.minutesLabel') }), mins);
    let dialog = null;
    body.append(Button(T('ui.addBlockShort'), () => {
      const label = (name.value || '').trim();
      if (!label) { name.focus(); return; }
      const length = Math.max(5, Math.min(240, Number(mins.value) || 30));
      const blocks = currentBlocks();
      const last = blocks.reduce((end, block) => Math.max(end, block.end), parseClock(draft.wake));
      const start = Math.min(1440 - length, Math.max(parseClock(draft.wake), last));
      draft.blocks = blocks.concat({ id: 'ob-' + Date.now(), label, kind: 'task', start, end: start + length, locked: false });
      draft.planEdited = true;
      if (dialog) { dialog.close(); dialog.remove(); }
      render();
    }, { kind: 'primary' }));
    dialog = Sheet(T('ui.addBlock'), body);
    name.focus();
    return dialog;
  };

  const removeBlock = (index) => {
    draft.blocks = currentBlocks().filter((_, i) => i !== index);
    draft.planEdited = true;
    render();
  };

  const previewRow = (block, index, editable) => {
    const row = h('div', { class: 'row preview-row' },
      h('div', { class: 'row-time' }, h('strong', { text: formatClock(block.start) })),
      h('div', { class: 'row-main' },
        h('div', { class: 'row-title', text: block.label })));
    if (!editable) return row;
    if (block.locked) {
      row.append(h('span', { class: 'preview-lock', text: T('ui.locked') }));
      return row;
    }
    const up = h('button', { class: 'btn btn-ghost btn-small', type: 'button', 'aria-label': T('ui.moveUp', { label: block.label }), text: '\u2191' });
    const down = h('button', { class: 'btn btn-ghost btn-small', type: 'button', 'aria-label': T('ui.moveDown', { label: block.label }), text: '\u2193' });
    const time = h('button', { class: 'btn btn-ghost btn-small', type: 'button', 'aria-label': T('ui.changeStart', { label: block.label }), text: T('ui.timeButton') });
    const length = h('button', { class: 'btn btn-ghost btn-small', type: 'button', 'aria-label': T('ui.changeLength', { label: block.label }), text: (block.end - block.start) + 'm' });
    const remove = h('button', { class: 'btn btn-ghost btn-small', type: 'button', 'aria-label': T('ui.removeBlock', { label: block.label }), text: '\u2715' });
    up.addEventListener('click', () => reorder(index, -1));
    down.addEventListener('click', () => reorder(index, 1));
    time.addEventListener('click', () => timeSheet(index));
    length.addEventListener('click', () => lengthSheet(index));
    remove.addEventListener('click', () => removeBlock(index));
    row.append(h('div', { class: 'preview-tools' }, up, down, time, length, remove));
    return row;
  };

  const samplePanel = () => {
    const edited = draft.planEdited;
    const blocks = edited ? currentBlocks() : previewPlan().placed;
    const panel = h('div', { class: 'preview-panel' + (edited ? ' is-edited' : '') });
    if (edited) {
      panel.append(h('div', { class: 'preview-head' },
        h('span', { class: 'preview-badge is-own', text: T('ui.yourPlan') }),
        h('span', { class: 'preview-note', text: T('ui.yourPlanNote') })));
      panel.append(Button(T('ui.addBlock'), () => addBlock(), { kind: 'ghost' }));
    } else {
      panel.append(h('div', { class: 'preview-head' },
        h('span', { class: 'preview-badge', text: T('onboarding.todayPlan') }),
        h('span', { class: 'preview-note', text: T('onboarding.todayPlanNote') })));
    }
    const shown = edited ? blocks : blocks.slice(0, 4);
    const list = h('div', { class: 'timeline preview-timeline' });
    if (!shown.length) list.append(h('p', { class: 'ob-hint', text: T('ui.noBlocks') }));
    shown.forEach((block, index) => list.append(previewRow(block, index, edited)));
    panel.append(list);
    if (edited) {
      const clash = overlapOf(blocks);
      if (clash) panel.append(h('p', { class: 'field-hint is-warn', text: T('ui.overlap', { name: clash }) }));
      if (blocks.length > 20) panel.append(h('p', { class: 'field-hint is-warn', text: T('ui.tooMany') }));
    } else if (blocks.length > shown.length) {
      const more = blocks.length - shown.length;
      panel.append(h('p', { class: 'preview-more', text: '+' + more + T('onboarding.moreBlocks') }));
    }
    return panel;
  };

  render();
  return host;
}

export default renderOnboarding;
