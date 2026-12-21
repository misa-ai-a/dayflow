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
import { Button, Chip } from './components.js';
import { formatClock, parseClock } from '../core/time.js';
import {
  GOALS, STUDY_FOCUS, EFFORT, normalizeIntent, normalizeEffort, filterByEffort,
  describeIntent, suggestedHabits,
} from '../core/intent.js';
import { buildDayForRoles } from '../core/days.js';
import { planDay } from '../core/rules.js';

export const ROLE_OPTIONS = [
  { key: 'student', label: 'Student' },
  { key: 'working', label: 'Working' },
  { key: 'business', label: 'Business' },
  { key: 'homemaker', label: 'Homemaker' },
  { key: 'mixed', label: 'Mixed' },
];

const HOUR_CHOICES = [
  { key: 1, label: '1 hour' },
  { key: 2, label: '2 hours' },
  { key: 3, label: '3 hours' },
  { key: 4, label: '4+ hours' },
];
const FOCUS_LENGTH = [
  { key: 25, label: '25 min' },
  { key: 45, label: '45 min' },
  { key: 60, label: '1 hour' },
];
const FOCUS_WINDOW = [
  { key: 'morning', label: 'Morning' },
  { key: 'afternoon', label: 'Afternoon' },
  { key: 'night', label: 'Night' },
];
const FITNESS_KIND = [
  { key: 'walk', label: 'Walk' },
  { key: 'gym', label: 'Gym' },
  { key: 'home', label: 'Home' },
  { key: 'yoga', label: 'Yoga' },
];
const DAYS_A_WEEK = [2, 3, 4, 5, 6].map((n) => ({ key: n, label: n + ' days' }));
const WIND_DOWN = [15, 30, 45, 60].map((n) => ({ key: n, label: n + ' min' }));
const HABIT_LIBRARY = ['Reading', 'Walking', 'Recall', 'Stretch', 'Journal', 'Water', 'No phone in bed', 'Plan tomorrow'];

const STEP_TITLE = {
  goals: 'What are you here for?',
  shape: 'What does your day look like?',
  times: 'When do you sleep and wake?',
  study: 'What are you studying for?',
  focus: 'How do you focus best?',
  habits: 'Pick three habits to start.',
  fitness: 'What kind of movement?',
  sleepGoal: 'How should sleep work?',
  effort: 'How much effort do you want to put in?',
  sample: "Here's your first day.",
};

export function roleLabel(key) {
  const found = ROLE_OPTIONS.find((r) => r.key === key);
  return found ? found.label : 'Mixed';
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
  const { app, state } = ctx;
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
    focusLength: detail.focusLength || 45,
    focusWindow: detail.focusWindow || 'morning',
    habitPicks: Array.isArray(detail.habits) ? detail.habits.slice(0, 3) : [],
    fitnessKind: detail.fitnessKind || 'walk',
    fitnessDays: detail.fitnessDays || 4,
    sleepTarget: detail.sleepTarget || profile.bed || '22:30',
    windDown: detail.windDown || 30,
    step: 0,
  };

  const host = h('div', { class: 'onboarding flow' + (options.inline ? ' ob-inline' : '') });
  const head = h('div', { class: 'ob-head' });
  const body = h('div', { class: 'ob-body' });
  const foot = h('div', { class: 'ob-actions' });
  host.append(head, body, foot);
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
    return ['goals', 'shape', 'times'].concat(goal ? [goal] : [], ['effort', 'sample']);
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
    host.dataset.leave = dir;
    window.setTimeout(() => {
      draft.step = next;
      render();
      host.dataset.enter = dir;
      window.setTimeout(() => { delete host.dataset.enter; }, 260);
    }, 150);
  };
  const jump = (key) => {
    const at = sequence().indexOf(key);
    if (at >= 0) {
      draft.step = at;
      render();
    }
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
    if (!only) {
      await app.runCheckin({
        date: state.today,
        wake: draft.wake,
        bed: draft.bed,
        from: draft.wake,
        until: draft.bed,
        classes: draft.role === 'student' ? 0 : null,
        effort: normalizeEffort(draft.effort),
        mode: 'normal',
      }, { now: parseClock(draft.wake), silent: true });
      await app.saveProfile({ onboardingDone: true, startDate: state.today });
    }
    if (onDone) onDone();
    else app.emit();
  };

  // ---- pieces ---------------------------------------------------------------
  const choiceGrid = (items, isOn, pick, compact) => {
    const grid = h('div', { class: 'choice-grid' + (compact ? ' choice-grid-compact' : '') });
    for (const item of items) {
      const on = isOn(item);
      const choice = h('button', {
        class: 'choice' + (on ? ' is-on' : ''), type: 'button',
        role: 'checkbox', 'aria-checked': on ? 'true' : 'false',
      }, h('span', { class: 'choice-name', text: item.label }),
        item.line ? h('span', { class: 'choice-line', text: item.line }) : null);
      choice.addEventListener('click', () => { pick(item, on); render(); });
      grid.append(choice);
    }
    return grid;
  };
  const chipRow = (items, isOn, pick, label) => {
    const row = h('div', { class: 'chip-row', role: 'radiogroup', 'aria-label': label || undefined });
    for (const item of items) {
      row.append(Chip(item.label, { selected: isOn(item), onClick: () => { pick(item); render(); } }));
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
      if (!draft.goals.size) return 'Pick at least one. It decides what leads your day.';
      const described = describeIntent({ goals: Array.from(draft.goals), studyFocus: draft.studyFocus });
      return described.head + ' ' + described.plan;
    }
    if (key === 'shape') {
      if (!draft.role) return 'One answer picks the template your plan is built from.';
      const { placed } = previewPlan();
      return roleLabel(draft.role) + ' day: ' + placed.length + ' blocks between ' + draft.wake + ' and ' + draft.bed + '.';
    }
    if (key === 'times') {
      const windDown = clockText(parseClock(draft.bed) - draft.windDown);
      return sleepText(inBed) + ' in bed, so a ' + windDown + ' wind-down.';
    }
    if (key === 'study') {
      const focus = STUDY_FOCUS.find((f) => f.key === draft.studyFocus);
      const days = draft.examDate ? Math.max(0, Math.round((new Date(draft.examDate + 'T00:00:00') - new Date(state.today + 'T00:00:00')) / 86400000)) : null;
      const parts = [];
      parts.push(focus ? focus.label + ' gets ' + draft.studyHours + ' hours a day.' : 'Pick a focus so the plan can name the work.');
      if (days != null) parts.push(days + ' days to the exam.');
      return parts.join(' ');
    }
    if (key === 'focus') {
      return (draft.focusLength === 60 ? 'One-hour blocks' : draft.focusLength + '-minute blocks') + ', protected in the ' + draft.focusWindow + '.';
    }
    if (key === 'habits') {
      const left = 3 - draft.habitPicks.length;
      return draft.habitPicks.length
        ? draft.habitPicks.join(', ') + (left > 0 ? ' — ' + left + ' more to pick.' : '. These start tomorrow.')
        : 'Three small reps, checked off on Home.';
    }
    if (key === 'fitness') {
      return draft.fitnessDays + ' days a week of ' + draft.fitnessKind + ', placed before the day fills.';
    }
    if (key === 'sleepGoal') {
      return 'In bed by ' + draft.sleepTarget + ', wind-down starts ' + clockText(parseClock(draft.sleepTarget) - draft.windDown) + '.';
    }
    if (key === 'effort') {
      const { placed } = previewPlan();
      return placed.length + ' blocks placed on a ' + normalizeEffort(draft.effort) + ' day.';
    }
    return '';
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
      const total = draft.goals.size ? steps.length : null;
      const kicker = h('div', { class: 'ob-kicker' },
        h('span', { text: only ? 'Your setup' : 'Setup' }),
        h('span', { class: 'ob-kicker-step', text: total ? (answered + 1) + ' of ' + total : '' }));
      const rule = h('div', { class: 'flow-bar' });
      const fill = h('div', { class: 'flow-bar-fill' });
      fill.style.width = total ? Math.round(((answered + 1) / total) * 100) + '%' : '0%';
      rule.append(fill);
      head.append(kicker, rule);
    }

    if (key === 'goals') {
      body.append(h('h1', { class: 'ob-title', text: STEP_TITLE.goals }));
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
      body.append(h('h1', { class: 'ob-title', text: STEP_TITLE.shape }));
      body.append(choiceGrid(ROLE_OPTIONS, (r) => draft.role === r.key, (role) => { draft.role = role.key; }, true));
    }

    if (key === 'times') {
      body.append(h('h1', { class: 'ob-title', text: STEP_TITLE.times }));
      body.append(slider('Wake', parseClock(draft.wake), 240, 660, 15, (v) => { draft.wake = clockText(v); }, (v) => clockText(v)));
      body.append(slider('Sleep', parseClock(draft.bed), 1200, 1560, 15, (v) => { draft.bed = clockText(v); }, (v) => clockText(v)));
      body.append(h('p', { class: 'flow-inbed' }, h('strong', { text: sleepText(minutesInBed(draft.wake, draft.bed)) }), h('span', { text: ' in bed' })));
    }

    if (key === 'study') {
      body.append(h('h1', { class: 'ob-title', text: STEP_TITLE.study }));
      body.append(chipRow(STUDY_FOCUS, (f) => draft.studyFocus === f.key, (focus) => { draft.studyFocus = draft.studyFocus === focus.key ? null : focus.key; }, 'Study focus'));
      body.append(question('How many hours can you really give each day?'));
      body.append(chipRow(HOUR_CHOICES, (c) => draft.studyHours === c.key, (c) => { draft.studyHours = c.key; }, 'Study hours'));
      const date = h('input', { class: 'input', type: 'date', value: draft.examDate || '', 'aria-label': 'Exam date' });
      date.addEventListener('change', () => { draft.examDate = date.value; render(); });
      body.append(question('When is the exam?'));
      body.append(h('div', { class: 'flow-date' }, date));
    }

    if (key === 'focus') {
      body.append(h('h1', { class: 'ob-title', text: STEP_TITLE.focus }));
      body.append(question('How long can you hold focus before drifting?'));
      body.append(chipRow(FOCUS_LENGTH, (c) => draft.focusLength === c.key, (c) => { draft.focusLength = c.key; }, 'Focus length'));
      body.append(question('When is focus easiest?'));
      body.append(chipRow(FOCUS_WINDOW, (c) => draft.focusWindow === c.key, (c) => { draft.focusWindow = c.key; }, 'Focus window'));
    }

    if (key === 'habits') {
      body.append(h('h1', { class: 'ob-title', text: STEP_TITLE.habits }));
      const suggested = suggestedHabits({ goals: Array.from(draft.goals), studyFocus: draft.studyFocus });
      const list = suggested.concat(HABIT_LIBRARY.filter((t) => !suggested.includes(t)));
      body.append(chipRow(list.map((t) => ({ key: t, label: t })), (c) => draft.habitPicks.includes(c.key), (c) => {
        if (draft.habitPicks.includes(c.key)) draft.habitPicks = draft.habitPicks.filter((t) => t !== c.key);
        else if (draft.habitPicks.length < 3) draft.habitPicks = draft.habitPicks.concat(c.key);
      }, 'Starting habits'));
    }

    if (key === 'fitness') {
      body.append(h('h1', { class: 'ob-title', text: STEP_TITLE.fitness }));
      body.append(question('What kind?'));
      body.append(chipRow(FITNESS_KIND, (c) => draft.fitnessKind === c.key, (c) => { draft.fitnessKind = c.key; }, 'Fitness kind'));
      body.append(question('How many days a week?'));
      body.append(chipRow(DAYS_A_WEEK, (c) => draft.fitnessDays === c.key, (c) => { draft.fitnessDays = c.key; }, 'Days a week'));
    }

    if (key === 'sleepGoal') {
      body.append(h('h1', { class: 'ob-title', text: STEP_TITLE.sleepGoal }));
      body.append(slider('Target bedtime', parseClock(draft.sleepTarget), 1200, 1560, 15, (v) => { draft.sleepTarget = clockText(v); }, (v) => clockText(v)));
      body.append(question('How long before bed do you want to wind down?'));
      body.append(chipRow(WIND_DOWN, (c) => draft.windDown === c.key, (c) => { draft.windDown = c.key; }, 'Wind-down length'));
    }

    if (key === 'effort') {
      body.append(h('h1', { class: 'ob-title', text: STEP_TITLE.effort }));
      body.append(choiceGrid(EFFORT, (e) => draft.effort === e.key, (item) => { draft.effort = item.key; }, true));
    }

    if (key === 'sample') {
      body.append(h('p', { class: 'ob-eyebrow', text: 'Preview' }));
      body.append(h('p', { class: 'ob-lead', text: STEP_TITLE.sample }));
      body.append(samplePanel());
      const summary = h('div', { class: 'setup-summary' },
        summaryRow('Here for', Array.from(draft.goals).map((g) => (GOALS.find((x) => x.key === g) || {}).label).join(', ') || 'Not set', 'goals'),
        summaryRow('Day looks like', draft.role ? roleLabel(draft.role) : 'Not set', 'shape'),
        summaryRow('Awake', draft.wake + ' - ' + draft.bed, 'times'),
        summaryRow('Effort', (EFFORT.find((e) => e.key === draft.effort) || {}).label || 'Balanced', 'effort'));
      body.append(summary);
    }

    // One line of feedback, never two: an unanswered screen gets a quiet helper,
    // an answered one gets the computed consequence.
    const unanswered = (key === 'goals' && draft.goals.size === 0) || (key === 'shape' && !draft.role);
    if (key !== 'sample') {
      if (unanswered) body.append(h('p', { class: 'flow-help', text: key === 'goals'
        ? 'Pick at least one. It decides what leads your day.'
        : 'One answer picks the template your plan is built from.' }));
      else if (consequenceFor(key)) body.append(consequence(consequenceFor(key)));
    }

    // actions
    if (!options.inline && draft.step > 0) foot.append(Button('Back', () => go(-1), { kind: 'ghost' }));
    if (key === 'sample') {
      foot.append(Button('Change something', () => jump('goals'), { kind: 'ghost' }));
      foot.append(Button(only ? 'Save' : 'Use this plan', finish, { kind: 'primary' }));
    } else if (only) {
      foot.append(Button('Save', finish, { kind: 'primary' }));
    } else if ((key === 'goals' && draft.goals.size === 0) || (key === 'shape' && !draft.role)) {
      foot.append(Button('Continue', () => go(1), { kind: 'primary', disabled: true }));
    } else {
      if (key === 'study' || key === 'focus' || key === 'habits' || key === 'fitness' || key === 'sleepGoal') {
        foot.append(Button('Skip', () => go(1), { kind: 'ghost' }));
      }
      foot.append(Button('Continue', () => go(1), { kind: 'primary' }));
    }
  };

  const summaryRow = (label, value, step) => {
    const row = h('button', { class: 'setup-row', type: 'button' },
      h('span', { class: 'setup-row-label', text: label }),
      h('span', { class: 'setup-row-value', text: value }));
    row.addEventListener('click', () => jump(step));
    return row;
  };

  const samplePanel = () => {
    const { placed } = previewPlan();
    const panel = h('div', { class: 'preview-panel' });
    panel.append(h('div', { class: 'preview-head' },
      h('span', { class: 'preview-badge', text: 'Sample' }),
      h('span', { class: 'preview-note', text: 'Not saved as yours yet' })));
    const shown = placed.slice(0, 4);
    const list = h('div', { class: 'timeline preview-timeline' });
    if (!shown.length) list.append(h('p', { class: 'ob-hint', text: 'No blocks fit between these times. Go back and widen the day.' }));
    for (const block of shown) {
      list.append(h('div', { class: 'row preview-row' },
        h('div', { class: 'row-time' }, h('strong', { text: formatClock(block.start) })),
        h('div', { class: 'row-main' }, h('div', { class: 'row-title', text: block.label }))));
    }
    panel.append(list);
    if (placed.length > shown.length) {
      const more = placed.length - shown.length;
      panel.append(h('p', { class: 'preview-more', text: '+' + more + ' more ' + (more === 1 ? 'block' : 'blocks') + ', at your real times' }));
    }
    return panel;
  };

  render();
  return host;
}

export default renderOnboarding;
