/** Settings: profile, goals, tracking, appearance, reminders, backup, privacy, diagnostics. */
import { h } from './dom.js';
import { trackerList, trackerOn, trackerName, trackerNote } from '../core/trackers.js';
import { alertHealth, requestAlertPermission, openAlertSettings, sendTestNotification, batteryAdvice, openBatterySettings } from '../core/notify.js';
import { ALERT_CAP, applyNotifications, notificationSpec, alertBridge, alertPermission, alertPlan, reminderTimes } from '../core/notify.js';
import { Surface, PageHeader, Button, Chip, Alert, TextField, NumberField, TimeField, SelectField, Sheet, EmptyState, confirmSheet } from './components.js';
import { humanDuration, hoursText, formatClock } from '../core/time.js';
import { stepsState } from '../core/steps.js';
import { GOALS, STUDY_FOCUS, normalizeIntent, effortLabel, goalText, studyFocusText } from '../core/intent.js';
import { goalLabel } from '../core/i18n.js';
import { renderOnboarding, ROLE_OPTIONS, roleLabel } from './onboarding.js';
import { EXAMS, CLASS_LEVELS, BOARDS, examCountdowns, examsFromProfile } from '../core/examplan.js';
import { normalizeCapacity } from '../core/ramp.js';
import { openQuickBuild } from './home.js';
import { routineUntil } from '../core/routine.js';

const THEMES = [
  { id: 'gold', name: 'Obsidian Gold', note: 'Warm and quiet' },
  { id: 'violet', name: 'Midnight Violet', note: 'Cool and luminous' },
  { id: 'monolith', name: 'Monolith', note: 'Black, white, ember' },
];

// The launcher icon drawn at preview size. Same paths as the Android
// drawables, so what the list shows is what the home screen gets.
const ICON_ART = {
  default: '<svg viewBox="0 0 100 100" width="44" height="44" aria-hidden="true"><rect width="100" height="100" rx="22" fill="#10243a"/><path d="M22,52 A28,28 0 0 1,78 52" stroke="#9af1d5" stroke-width="9" fill="none" stroke-linecap="round"/><path d="M17,65 Q33,52 50,65 T83,65" stroke="#a4bcff" stroke-width="6" fill="none" stroke-linecap="round"/></svg>',
  dawn: '<svg viewBox="0 0 100 100" width="44" height="44" aria-hidden="true"><rect width="100" height="100" rx="22" fill="#2a1a10"/><path d="M22,52 A28,28 0 0 1,78 52" stroke="#ffd9a0" stroke-width="9" fill="none" stroke-linecap="round"/><path d="M17,65 Q33,52 50,65 T83,65" stroke="#ffb27a" stroke-width="6" fill="none" stroke-linecap="round"/></svg>',
  night: '<svg viewBox="0 0 100 100" width="44" height="44" aria-hidden="true"><rect width="100" height="100" rx="22" fill="#0b1020"/><path d="M22,52 A28,28 0 0 1,78 52" stroke="#c9b8ff" stroke-width="9" fill="none" stroke-linecap="round"/><path d="M17,65 Q33,52 50,65 T83,65" stroke="#8aa2ff" stroke-width="6" fill="none" stroke-linecap="round"/></svg>',
};

export function renderSettings(ctx) {
  const { app, state, T } = ctx;
  const wrap = h('div', { class: 'stack' });
  const wide = h('div', { class: 'col-wide stack' });
  const side = h('div', { class: 'col-side stack' });
  wrap.append(wide, side);

  // profile
  wide.append(PageHeader(T('nav.settings'), { kicker: T('ui.onThisDevice'), aside: '' }));
  const profile = Surface(T('settings.profile'));
  const roles = ['student', 'working', 'business', 'homemaker', 'mixed', 'custom'];
  const roleRow = h('div', { class: 'row-flex' });
  for (const role of roles) {
    roleRow.append(Chip(roleLabel(role, state.locale), { selected: (state.profile.roles || []).includes(role), onClick: () => {
      const current = new Set(state.profile.roles || []);
      if (current.has(role)) current.delete(role); else current.add(role);
      app.saveProfile({ roles: Array.from(current) });
    } }));
  }
  profile.append(h('p', { class: 'field-label', text: T('onboarding.roles') }));
  profile.append(roleRow);
  const grid = h('div', { class: 'form-grid' });
  grid.append(TimeField(T('onboarding.wake'), state.profile.wake, (v) => app.saveProfile({ wake: v })));
  grid.append(TimeField(T('onboarding.bed'), state.profile.bed, (v) => app.saveProfile({ bed: v })));
  // Sleep need is answered once, in Your setup answers below: the same number
  // in two places is two numbers as soon as one of them is edited.
  grid.append(TimeField(T('ui.targetWake'), state.profile.aspiration || '05:00', (v) => app.saveProfile({ aspiration: v }), { hint: T('ui.aspirationHint') }));
  // Effort is edited in Your setup answers, one place for the same answer.
  profile.append(grid);
  const consent = h('label', { class: 'switch-row' });
  const consentBox = h('input', { type: 'checkbox' });
  consentBox.checked = state.profile.wakeConsent === true;
  consentBox.addEventListener('change', () => app.saveProfile({ wakeConsent: consentBox.checked }));
  consent.append(h('span', { text: T('ui.wakeConsent') }), consentBox);
  profile.append(consent);
  wide.append(profile);

  // The timetable, kept where the person can see and change it: a routine they
  // cannot find is a routine that quietly runs their day.
  if (roles.includes('student')) {
    const routine = typeof app.classRoutine === 'function' ? app.classRoutine() : null;
    const routineCard = Surface(T('settings.classRoutine'), { subtitle: T('settings.classRoutineHint') });
    if (routine) {
      const lengthText = routine.minutes === 60 ? T('checkin.classHour1')
        : routine.minutes === 90 ? T('checkin.classHour15') : T('checkin.classHour2');
      routineCard.append(h('p', { class: 'small', text: T('routine.summary', {
        n: routine.count, start: routine.start, length: lengthText,
      }) }));
      const until = routineUntil(routine);
      routineCard.append(h('p', { class: 'small dim', text: until
        ? T('routine.until', { date: until.split('-').reverse().join('/') })
        : T('routine.ongoing') }));
    } else {
      routineCard.append(h('p', { class: 'small dim', text: T('routine.none') }));
    }
    const routineRow = h('div', { class: 'row-flex' });
    routineRow.append(Button(T('routine.change'), () => openQuickBuild(ctx), { small: true, kind: 'ghost' }));
    if (routine) {
      routineRow.append(Button(T('routine.remove'), async () => {
        await app.clearClassRoutine();
        app.toast(T('routine.removed'));
      }, { small: true, kind: 'ghost' }));
    }
    routineCard.append(routineRow);
    wide.append(routineCard);
  }

  // every first-run answer stays editable here
  const intent = normalizeIntent(state.profile.intent);
  const setup = Surface(T('ui.setupAnswers'), { aside: intent.goals.length ? '' : T('ui.notFinished') });
  let setupDialog = null;
  const editRow = (label, value, step, sheetTitle) => {
    const row = h('div', { class: 'field has-action' });
    row.append(h('span', { class: 'field-label', text: label }));
    // A long answer wraps instead of ending in an ellipsis: the exams list is
    // the whole point of the row.
    row.append(h('span', { class: 'field-value' + (String(value).length > 24 ? ' field-value-wrap' : ''), text: value }));
    row.append(Button(T('ui.change'), () => {
      setupDialog = Sheet(sheetTitle, renderOnboarding(ctx, () => {
        if (setupDialog) setupDialog.close();
        app.emit();
      }, { inline: true, only: step }));
    }, { small: true, kind: 'ghost' }));
    return row;
  };
  const goalList = intent.goals.length
    ? intent.goals.map((key) => goalText(key, state.locale).label).join(', ')
    : T('settings.none');
  setup.append(editRow(T('ui.hereFor'), goalList, 'goals', T('onboarding.title.goals')));
  if (intent.goals.includes('study')) {
    const focus = STUDY_FOCUS.find((f) => f.key === intent.studyFocus);
    setup.append(editRow(T('ui.studyFor'), focus ? studyFocusText(focus.key, state.locale).label : T('ui.notSet'), 'study', T('onboarding.title.study')));
  }
  setup.append(editRow(T('ui.dayShape'), state.profile.roles && state.profile.roles[0] ? roleLabel(state.profile.roles[0], state.locale) : T('ui.notSet'), 'shape', T('onboarding.title.shape')));
  const sleepRow = h('div', { class: 'field has-action' });
  sleepRow.append(h('span', { class: 'field-label', text: T('ui.sleepNeeded') }));
  sleepRow.append(h('span', { class: 'field-value', text: hoursText(state.profile.sleepNeed, state.locale) }));
  sleepRow.append(Button(T('ui.change'), () => {
    const body = h('div', { class: 'stack' });
    let hours = Math.round((Number(state.profile.sleepNeed || 540) / 60) * 2) / 2;
    body.append(NumberField(T('ui.sleepHours'), hours, (v) => { hours = Number(v); }, { min: 4, max: 12, step: 0.5 }));
    body.append(Button(T('common.save'), async () => {
      await app.saveProfile({ sleepNeed: Math.round(hours * 60) });
      const dialog = document.querySelector('dialog.sheet');
      if (dialog) { dialog.close(); dialog.remove(); }
      app.toast(T('ui.sleepSet'));
    }, { kind: 'primary' }));
    Sheet(T('ui.sleepNeeded'), body);
  }, { small: true, kind: 'ghost' }));
  setup.append(sleepRow);
  const detail = state.profile.goalDetail || {};
  const labelOf = (list, key) => {
    const found = list.find((item) => item.key === key);
    return found ? (state.locale === 'hi-Latn' ? found.label : (found.enLabel || found.label)) : T('ui.notSet');
  };
  if (detail.classLevel) setup.append(editRow(T('ui.class'), labelOf(CLASS_LEVELS, detail.classLevel), 'exams', T('onboarding.title.exams')));
  if (detail.board) setup.append(editRow(T('ui.board'), labelOf(BOARDS, detail.board), 'exams', T('onboarding.title.exams')));
  const exams = examsFromProfile(state.profile);
  if (exams.length) {
    const line = exams.map((exam) => {
      const meta = EXAMS.find((item) => item.key === exam.key);
      return (meta ? meta.label : exam.key) + ' ' + (exam.date || '').split('-').reverse().join('/');
    }).join(', ');
    setup.append(editRow(T('ui.exams'), line, 'exams', T('onboarding.title.exams')));
  }
  const coaching = detail.coaching;
  if (coaching && Array.isArray(coaching.days) && coaching.days.length) {
    const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const days = coaching.days.map((d) => names[(d - 1) % 7]).join(' ');
    setup.append(editRow(T('ui.coaching'), days + ' ' + (coaching.start || '') + '-' + (coaching.end || ''), 'exams', T('onboarding.title.exams')));
  }
  if (detail.ramp && detail.ramp.capacity) {
    setup.append(editRow(T('ui.capacity'), normalizeCapacity(detail.ramp.capacity) + ' min', 'study', T('onboarding.title.study')));
  }
  setup.append(editRow(T('ui.effort'), effortLabel(state.profile.effort, state.locale), 'effort', T('onboarding.title.effort')));
  setup.append(h('p', { class: 'field-hint', text: T('ui.setupHint') }));
  // What the plan looks like right now, from the same answers.
  const todayBlocks = (app.currentDay().blocks || []).filter((b) => b.kind !== 'break');
  const studyMinutes = todayBlocks.filter((b) => b.kind === 'study' || b.kind === 'practice').reduce((sum, b) => sum + (b.minutes || 0), 0);
  const counts = examCountdowns(exams, state.today);
  const stateLine = T('ui.planNow', { blocks: todayBlocks.length, minutes: studyMinutes })
    + (counts.length ? ' · ' + counts.slice(0, 2).map((c) => c.label + ' ' + c.daysLeft + 'd').join(' · ') : '');
  setup.append(h('p', { class: 'field-hint', text: stateLine }));
  setup.append(h('p', { class: 'field-hint', text: T('ui.changesTomorrow') }));
  wide.append(setup);

  // What the app learned from this person's own days: questions, never edits.
  const queue = typeof app.learnQueue === 'function' ? app.learnQueue() : [];
  const log = ((state.prefs.learn || {}).log) || [];
  const learned = Surface(T('ui.learnedTitle'), { subtitle: T('ui.learnedLead') });
  if (queue.length) {
    for (const proposal of queue) {
      const row = h('div', { class: 'stack learn-row' });
      row.append(h('p', { text: proposal.ask }));
      const actions = h('div', { class: 'row-flex' });
      actions.append(Button(T('ui.learnYes'), () => app.acceptProposal(proposal), { small: true, kind: 'primary' }));
      actions.append(Button(T('ui.learnNo'), () => app.dismissProposal(proposal), { small: true, kind: 'ghost' }));
      row.append(actions);
      learned.append(row);
    }
  } else {
    learned.append(h('p', { class: 'small muted', text: T('ui.learnedNone') }));
  }
  if (log.length) {
    learned.append(h('p', { class: 'field-label', text: T('ui.learnedLog') }));
    for (const entry of log.slice().reverse().slice(0, 8)) {
      const row = h('div', { class: 'field has-action' });
      row.append(h('span', { class: 'field-label', text: entry.label + ' · ' + (entry.accepted ? T('ui.learnedApplied') : T('ui.learnedSkipped')) }));
      row.append(h('span', { class: 'field-value', text: (entry.at || '').slice(0, 10) }));
      if (entry.accepted) row.append(Button(T('home.undo'), () => app.undoLearn(entry.id), { small: true, kind: 'ghost' }));
      learned.append(row);
    }
  }
  wide.append(learned);

  // goals
  const goals = Surface(T('settings.goals'), { subtitle: T('settings.goalsHint') });
  for (const goal of state.goals) {
    const row = h('div', { class: 'goal-row' });
    row.append(h('div', { class: 'goal-main' },
      h('span', { class: 'goal-title', text: goalLabel(goal, state.locale) }),
      h('span', { class: 'goal-meta', text: goal.state === 'parked' ? T('settings.goalParked') : T('settings.goalActive') })));
    const weight = h('input', {
      class: 'goal-weight', type: 'number', min: '0', max: '100', value: String(goal.weight),
      'aria-label': T('settings.weightAria', { title: goalLabel(goal, state.locale) }),
    });
    weight.addEventListener('change', async () => { await app.setGoalWeight(goal.id, Number(weight.value)); });
    row.append(weight);
    row.append(Button(goal.state === 'parked' ? T('settings.goalResume') : T('settings.goalPark'), () => app.parkGoal(goal.id), { small: true, kind: 'ghost' }));
    goals.append(row);
  }
  const draft = { title: '', weight: 70 };
  goals.append(TextField(T('settings.newGoal'), '', (v) => { draft.title = v; }));
  goals.append(NumberField(T('settings.weight'), 70, (v) => { draft.weight = v; }, { min: 0, max: 100 }));
  goals.append(Button(T('habits.add'), async () => {
    try { await app.addGoal(draft.title, draft.weight); } catch (error) { app.toast(error.message, { kind: 'error' }); }
  }, { small: true, kind: 'primary' }));
  const allocation = app.goalAllocation(120);
  if (allocation.allocations.length) {
    goals.append(h('p', { class: 'small muted', text: T('ui.flexMinutes', { n: 120, list: allocation.allocations.map((a) => a.title + ' ' + a.minutes + 'm').join(', ') }) }));
  }
  wide.append(goals);

  // trackers: one list, each with how it fills and its own switch
  const tracking = Surface(T('settings.trackers'), { subtitle: T('settings.trackersHint') });
  const trackerRows = h('div', { class: 'switch-list' });
  for (const tracker of trackerList()) {
    const row = h('label', { class: 'switch-row' });
    const on = trackerOn(state.prefs, tracker.key);
    // An off-by-default row says why it is off, so the list never looks half-set-up.
    const main = h('span', { class: 'tracker-main' },
      h('span', { class: 'tracker-name', text: trackerName(tracker, state.locale) }),
      h('span', { class: 'tracker-note', text: trackerNote(tracker, state.locale, !on) }));
    const badge = h('span', { class: 'badge badge-' + tracker.mode, text: tracker.mode === 'auto' ? T('ui.auto') : T('ui.manual') });
    const box = h('input', { type: 'checkbox' });
    box.checked = on;
    box.addEventListener('change', () => app.setTracking(tracker.key, box.checked));
    const right = h('span', { class: 'tracker-right' }, badge, box);
    row.append(main, right);
    trackerRows.append(row);
  }
  tracking.append(trackerRows);

  wide.append(tracking);

  const AUTOSTART_PATH = {
    vivo: 'Settings > More settings > Applications > Autostart (iManager > App Manager > Autostart is a second list)',
    oppo: 'Settings > Battery > App battery management > Planora',
    xiaomi: 'Settings > Apps > Manage apps > Planora > Autostart',
    transsion: 'Phone Master > App freeze / Autostart',
    other: 'Settings > Apps > Planora > Battery > Unrestricted',
  };
  // Setup check: the three things a phone can silently block. Autostart has no
  // API, so it is stated as "check it yourself" instead of guessed; battery and
  // notifications are real queries.
  const deviceBridge = typeof window !== 'undefined' ? window.PlanoraSteps : null;
  if (deviceBridge && typeof deviceBridge.deviceInfo === 'function') {
    const check = Surface(T('setup.title'), { subtitle: T('setup.subtitle') });
    let info = null;
    try { info = JSON.parse(deviceBridge.deviceInfo() || '{}'); } catch (error) { info = null; }
    const brand = (info && info.autostart) || 'other';

    const checkList = h('div', { class: 'setup-check' });

    const autostartStatus = h('span', { class: 'setup-row-note', text: T('setup.autostartUnknown') });
    const openButton = Button(T('setup.autostartOpen'), () => {
      try {
        if (deviceBridge.openAutostartSettings() === false) autostartStatus.textContent = T('setup.autostartFailed');
      } catch (error) {
        autostartStatus.textContent = T('setup.autostartFailed');
      }
    }, { small: true, kind: 'ghost' });
    checkList.append(h('div', { class: 'setup-row' },
      h('div', { class: 'setup-row-body' },
        h('span', { class: 'setup-row-label', text: T('setup.autostart') }),
        h('span', { class: 'setup-row-note', text: T('setup.autostart.' + brand) }),
        autostartStatus),
      openButton));

    // Autostart is the screen people are told to look for, but on a Vivo the
    // app is often not listed there at all - that is the phone's quirk, not a
    // fault. What actually keeps it alive is battery, floating window, lock
    // screen and the recents lock, so those are the steps. Autostart stays as
    // an optional extra: it is opened if it opens, and it blocks nothing.
    if (brand === 'vivo' || brand === 'oppo' || brand === 'xiaomi' || brand === 'transsion') {
      const confirmed = new Set(((state.profile.setup || {}).autostartSteps) || []);
      const steps = [
        { text: T('setup.step.power') },
        { text: T('setup.step.floating') },
        { text: T('setup.step.lockScreen') },
        { text: T('setup.step.recents') },
        { text: T('setup.step.autostartOptional'), optional: true },
      ];
      const required = steps.filter((step) => !step.optional).length;
      const card = Surface(T('setup.autostartTitle'), { subtitle: T('setup.autostartLead') });
      const list = h('div', { class: 'setup-check' });
      const paint = () => {
        list.replaceChildren();
        steps.forEach((step, index) => {
          const done = confirmed.has(index + 1);
          const row = h('div', { class: 'setup-row setup-step' + (done ? ' is-done' : '') },
            h('div', { class: 'setup-row-body' },
              h('span', { class: 'setup-row-label', text: T('setup.stepNumber', { n: index + 1 }) + (step.optional ? ' - ' + T('setup.optional') : '') }),
              h('span', { class: 'setup-row-note', text: step.text })),
            done
              ? h('span', { class: 'setup-row-note', text: T('setup.stepDone') })
              : Button(T('setup.stepOk'), async () => {
                confirmed.add(index + 1);
                const setup = { ...(state.profile.setup || {}), autostartSteps: Array.from(confirmed).sort() };
                await app.saveProfile({ setup });
                paint();
              }, { small: true, kind: 'ghost' }));
          list.append(row);
        });
        const doneCount = steps.filter((step, index) => !step.optional && confirmed.has(index + 1)).length;
        if (doneCount >= required) {
          list.append(h('p', { class: 'setup-row-note', text: T('setup.stepAllDone') }));
        } else {
          list.append(h('p', { class: 'setup-row-note', text: T('setup.stepProgress', { done: doneCount, total: required }) }));
        }
        card.append(list);
      };
      paint();
      card.append(h('p', { class: 'setup-row-note', text: T('setup.autostartQuirk') }));
      card.append(h('p', { class: 'setup-row-note', text: T('setup.autostartFine') }));
      card.append(openButton.cloneNode(true));
      wide.append(card);
    }

    let unrestricted = null;
    try { unrestricted = deviceBridge.batteryUnrestricted(); } catch (error) { unrestricted = null; }
    const exempt = unrestricted === 1 || unrestricted === true;
    const batteryNote = h('span', { class: 'setup-row-note', text: unrestricted === null || unrestricted === -1
      ? T('setup.autostartUnknown')
      : (exempt ? T('setup.batteryOk') : T('setup.batteryOff')) });
    const batteryRow = h('div', { class: 'setup-row' },
      h('div', { class: 'setup-row-body' },
        h('span', { class: 'setup-row-label', text: T('setup.battery') }),
        batteryNote),
      exempt
        ? h('span', { class: 'setup-row-note', text: T('setup.stepDone') })
        : Button(T('setup.batteryExempt'), () => {
          try {
            if (typeof deviceBridge.requestBatteryExemption === 'function') deviceBridge.requestBatteryExemption();
            else deviceBridge.openBatterySettings();
          } catch (error) { /* the settings screen is one tap away anyway */ }
        }, { small: true, kind: 'ghost' }));
    checkList.append(batteryRow);

    const permission = alertBridge() ? (alertPermission().permission || 'unknown') : 'none';
    const notifRow = h('div', { class: 'setup-row' },
      h('div', { class: 'setup-row-body' },
        h('span', { class: 'setup-row-label', text: T('setup.notifications') }),
        h('span', { class: 'setup-row-note', text: permission === 'granted' ? T('setup.notifOk') : T('setup.notifOff') })));
    if (permission !== 'granted' && alertBridge()) {
      notifRow.append(Button(T('setup.notifAllow'), () => {
        try { alertBridge().requestPermission(); } catch (error) { /* the list below still works */ }
      }, { small: true, kind: 'ghost' }));
    }
    checkList.append(notifRow);
    check.append(checkList);
    wide.append(check);
  }


  // appearance
  const appearance = Surface(T('settings.appearance'));
  const themeRow = h('div', { class: 'row-flex' });
  for (const value of ['dark', 'light', 'system']) {
    themeRow.append(Chip(T('settings.theme' + value[0].toUpperCase() + value.slice(1)), { selected: state.theme === value, onClick: () => app.setTheme(value) }));
  }
  // Two different choices, two different names: light or dark, then the look.
  appearance.append(h('p', { class: 'field-label', text: T('settings.mode') }), themeRow);

  // Theme picker: three shipped looks, each previewing itself in miniature.
  const active = state.prefs.skin || 'violet';
  const skinGrid = h('div', { class: 'theme-grid' });
  for (const skin of THEMES) {
    const isOn = active === skin.id;
    const card = h('button', {
      class: 'theme-card' + (isOn ? ' is-active' : ''),
      type: 'button',
      'aria-pressed': isOn ? 'true' : 'false',
      'aria-label': skin.name,
    });
    const thumb = h('span', { class: 'theme-thumb', 'data-skin': skin.id, 'aria-hidden': 'true' });
    const hero = h('span', { class: 'tt-hero' }, h('span', { class: 'tt-line w70' }), h('span', { class: 'tt-line w45' }), h('span', { class: 'tt-btn' }));
    thumb.append(h('span', { class: 'tt-head' }), hero, h('span', { class: 'tt-row' }), h('span', { class: 'tt-row' }));
    card.append(thumb, h('span', { class: 'theme-name', text: skin.name }), h('span', { class: 'theme-note', text: skin.note }));
    card.addEventListener('click', () => app.setSkin(skin.id));
    skinGrid.append(card);
  }
  appearance.append(h('p', { class: 'field-label', text: T('ui.theme') }), skinGrid);

  // Smart entry: one switch, no new screen.
  const entryRow = h('label', { class: 'switch-row' });
  const entryBox = h('input', { type: 'checkbox' });
  entryBox.checked = state.prefs.smartEntry !== false;
  entryBox.addEventListener('change', () => app.savePrefs({ smartEntry: entryBox.checked }));
  entryRow.append(h('span', { class: 'small', text: T('settings.smartEntry') }), entryBox);
  appearance.append(h('p', { class: 'field-label', text: T('settings.onOpen') }), h('div', { class: 'switch-list' }, entryRow));

  const langRow = h('div', { class: 'row-flex' });
  for (const [code, label] of [['en', 'English'], ['hi-Latn', 'Hinglish']]) {
    langRow.append(Chip(label, { selected: state.locale === code, onClick: () => app.setLocale(code) }));
  }
  appearance.append(h('p', { class: 'field-label', text: T('settings.language') }), langRow);
  wide.append(appearance);

  // app icon: the phone owns it, so the section only exists where it can act
  const iconState = app.iconState ? app.iconState() : { available: false, variants: [] };
  if (iconState.available && iconState.variants.length) {
    const icons = Surface(T('settings.icon'), { subtitle: T('settings.iconHint') });
    const grid = h('div', { class: 'icon-grid' });
    for (const key of iconState.variants) {
      const isOn = iconState.current === key;
      const card = h('button', {
        class: 'icon-card' + (isOn ? ' is-active' : ''),
        type: 'button',
        'aria-pressed': isOn ? 'true' : 'false',
        'aria-label': T('icon.' + key),
      });
      const art = h('span', { class: 'icon-art icon-' + key, 'aria-hidden': 'true' });
      art.innerHTML = ICON_ART[key] || ICON_ART.default;
      card.append(art, h('span', { class: 'icon-name', text: T('icon.' + key) }));
      if (isOn) card.append(h('span', { class: 'icon-now', text: T('settings.iconCurrent') }));
      card.addEventListener('click', async () => {
        if (isOn) return;
        const result = app.setIcon ? app.setIcon(key) : { ok: false };
        if (result.ok) {
          app.toast(T('settings.iconChanged'));
          app.emit();
        } else {
          app.toast(T('settings.iconFailed'), { kind: 'error' });
        }
      });
      grid.append(card);
    }
    icons.append(grid);
    wide.append(icons);
  }

  // reminders
  const reminders = Surface(T('settings.notifications'), { subtitle: T('settings.notificationsHint') });
  const due = app.currentDay().blocks.filter((b) => b.status === 'skipped' || (!b.status || b.status === 'unknown'));
  reminders.append(h('p', { class: 'small muted', text: T('ui.dueList', { list: due.length ? due.slice(0, 3).map((b) => formatClock(b.start) + ' ' + b.label).join(', ') : T('ui.nothingWaiting') }) }));
  // The device permission is the only thing the user has to grant. Once it is
  // granted the button disappears; the switches below are the real control.
  const bridge = alertBridge();
  const permission = bridge ? (alertPermission().permission || 'unknown') : 'none';
  if (permission !== 'granted') {
    reminders.append(Button(T('settings.enableNotifications'), async () => {
      if (bridge && typeof bridge.requestPermission === 'function') {
        try { await bridge.requestPermission(); } catch (error) { /* the switch list below still works */ }
      }
      await app.savePrefs({ reminders: { ...state.prefs.reminders, enabled: true } });
      applyNotifications(state.prefs, state.locale);
      app.toast(T('settings.notificationsOn'));
    }, { small: true, kind: 'ghost' }));
  } else if (state.prefs.reminders.enabled === true) {
    reminders.append(h('p', { class: 'small muted', text: T('settings.notificationsOn') }));
  }
  // Exactness is a second, separate permission on Android 12+. Without it the
  // alarms still fire, only a few minutes late, and the person deserves to know
  // which of the two they are getting.
  if (bridge) {
    const exact = alertPermission().exactAlarms;
    if (exact === false) {
      reminders.append(Alert('warn', T('settings.exactOff'), Button(T('settings.exactAction'), () => {
        try { if (typeof bridge.exactAlarmSettings === 'function') bridge.exactAlarmSettings(); } catch (error) { /* the system screen may be missing */ }
      }, { small: true, kind: 'primary' })));
    } else if (exact === true) {
      reminders.append(h('p', { class: 'small dim', text: T('settings.exactOn') }));
    }
  }
  // Every kind has its own switch. The list is the promise: the user can see
  // everything the app would ever say, and turn any of it off here.
  const spec = notificationSpec(state.prefs);
  const kinds = [
    ['morning', T('notify.labelMorning')],
    ['blockSoon', T('notify.labelBlockSoon')],
    ['blockMissed', T('notify.labelBlockMissed')],
    ['habit', T('notify.labelHabit')],
    ['evening', T('notify.labelEvening')],
    ['night', T('notify.labelNight')],
    ['steps', T('notify.labelSteps')],
    ['weekly', T('notify.labelWeekly')],
  ];
  const saveNotifications = async (next) => {
    const merged = { ...notificationSpec(state.prefs), ...next };
    await app.savePrefs({ notifications: { types: merged.types, cap: merged.cap } });
    applyNotifications(
      { ...state.prefs, notifications: { types: merged.types, cap: merged.cap } },
      state.locale,
      alertPlan(state, state.locale),
    );
  };
  const kindList = h('div', { class: 'switch-list' });
  for (const [key, label] of kinds) {
    const row = h('label', { class: 'switch-row' });
    const box = h('input', { type: 'checkbox' });
    box.checked = spec.types[key] !== false;
    box.addEventListener('change', () => {
      const types = { ...spec.types, [key]: box.checked };
      spec.types = types;
      saveNotifications({ types });
    });
    row.append(h('span', { text: label }), box);
    kindList.append(row);
  }
  reminders.append(kindList);

  const quiet = h('div', { class: 'form-grid' });
  quiet.append(TimeField(T('ui.quietFrom'), state.prefs.reminders.quietFrom || '22:00', (v) => app.setQuietHours(v, state.prefs.reminders.quietTo || '07:00')));
  quiet.append(TimeField(T('ui.quietTo'), state.prefs.reminders.quietTo || '07:00', (v) => app.setQuietHours(state.prefs.reminders.quietFrom || '22:00', v)));
  reminders.append(h('p', { class: 'field-label', text: T('settings.quietHours') }), quiet);

  // The times are the person's, not the app's: the evening check and the weekly
  // summary are set here, the morning follows their wake time, and the night and
  // the night check-in follows their bedtime.
  const times = reminderTimes(state);
  const replan = async (patch) => {
    await app.savePrefs({ reminders: { ...state.prefs.reminders, ...patch } });
    applyNotifications(state.prefs, state.locale, alertPlan(state, state.locale, { days: 3 }));
  };
  const when = h('div', { class: 'form-grid' });
  when.append(TimeField(T('settings.eveningCheck'), times.evening, (v) => { replan({ evening: v }); }));
  when.append(TimeField(T('settings.weeklySummary'), times.weekly, (v) => { replan({ weekly: v }); }));
  reminders.append(h('p', { class: 'field-label', text: T('settings.whenToSend') }), when);
  reminders.append(h('p', { class: 'small dim', text: T('settings.sendTimes', { wake: times.wake, night: times.night, streak: times.streak, weekly: times.weekly }) }));

  const volumeRow = h('div', { class: 'row-flex' });
  for (const [value, label] of [['kam', T('settings.volumeLow')], ['normal', T('settings.volumeNormal')], ['zyada', T('settings.volumeHigh')]]) {
    volumeRow.append(Chip(T('settings.perDay', { label, n: ALERT_CAP[value] }), {
      selected: (spec.cap || 'normal') === value,
      onClick: () => saveNotifications({ cap: value }),
    }));
  }
  reminders.append(h('p', { class: 'field-label', text: T('settings.howMany') }), volumeRow);
  reminders.append(h('p', { class: 'small dim', text: T('settings.staysHere') }));

  // What the phone will actually do, in its own words: permission, exact timing,
  // muted channels, and a button that proves delivery on the spot.
  const health = alertHealth();
  if (health.available) {
    const status = h('div', { class: 'stack' });
    const line = h('p', { class: 'small', text: '' });
    const paintStatus = (state) => {
      const bits = [T('settings.notifyPermission') + ': ' + T('notify.permission.' + (state.permission || 'unknown'))];
      bits.push(T('settings.notifyExact') + ': ' + T('notify.exact.' + (state.exactAlarms || 'unknown')));
      if (state.muted && state.muted.length) bits.push(T('settings.notifyMuted', { n: state.muted.length }));
      bits.push(T('settings.notifyScheduled', { n: state.scheduled || 0 }));
      line.textContent = bits.join(' · ');
    };
    paintStatus(health);
    status.append(line);
    const row = h('div', { class: 'row-flex' });
    if (health.permission !== 'granted') {
      row.append(Button(T('settings.notifyAllow'), () => {
        if (!requestAlertPermission()) app.toast(T('settings.notifyNoBridge'), { kind: 'error' });
      }, { small: true, kind: 'primary' }));
      row.append(Button(T('settings.notifyOpen'), () => {
        if (!openAlertSettings()) app.toast(T('settings.notifyNoBridge'), { kind: 'error' });
      }, { small: true, kind: 'ghost' }));
    } else {
      row.append(Button(T('settings.notifyTest'), () => {
        if (sendTestNotification(10)) app.toast(T('settings.notifyTestSent'));
        else app.toast(T('settings.notifyNoBridge'), { kind: 'error' });
      }, { small: true, kind: 'ghost' }));
      row.append(Button(T('settings.notifyOpen'), () => openAlertSettings(), { small: true, kind: 'ghost' }));
    }
    status.append(row);

    // Battery saver, only on the phones that actually stop alarms. The switch is
    // named for the brand, because "check battery settings" sends nobody anywhere.
    const advice = batteryAdvice(health.brand);
    if (advice) {
      const card = h('div', { class: 'stack' });
      card.append(h('p', { class: 'field-label', text: T('settings.alertBatteryTitle') + ' · ' + advice.name }));
      card.append(h('p', { class: 'small', text: T('settings.alertBatteryBody', { brand: advice.name }) }));
      card.append(h('p', { class: 'small dim', text: T('settings.alertBatteryWhere') + ': ' + advice.path }));
      card.append(h('p', { class: 'small dim', text: T('settings.alertBatteryHint') }));
      card.append(Button(T('settings.alertBatteryOpen'), () => {
        if (!openBatterySettings()) app.toast(T('settings.notifyNoBridge'), { kind: 'error' });
      }, { small: true, kind: 'ghost' }));
      status.append(card);
    }
    reminders.append(status);
  }
  wide.append(reminders);

  // backup
  const backup = Surface(T('settings.backup'), { subtitle: T('settings.backupHint') });
  backup.append(Button(T('settings.export'), async () => {
    const doc = await app.exportBackup();
    downloadJson(doc);
    app.toast(T('settings.exported'));
  }, { kind: 'primary' }));
  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    const text = await file.text();
    fileInput.value = '';
    // Nothing is overwritten until the person says how it should land.
    const sheet = Sheet(T('ui.restoreQ'), h('div', { class: 'import-choice' },
      h('p', { class: 'small muted', text: T('ui.mergeNote') }),
      h('div', { class: 'row-flex' },
        Button(T('ui.mergeDevice'), async () => {
          sheet.close();
          await runImport(text, 'merge');
        }, { kind: 'primary' }),
        Button(T('ui.replaceAll'), () => {
          sheet.close();
          sheet.remove();
          confirmSheet(T('ui.replaceQ'), T('ui.replaceConfirm'), T('ui.replaceGo'), () => runImport(text, 'replace'));
        }, { kind: 'danger' }))));
  });
  const runImport = async (text, mode) => {
    try {
      const result = await app.importBackup(text, mode);
      app.toast(T('settings.imported', { days: result.days, events: result.events }));
      if (result.warnings.length) app.toast(result.warnings.join(' '), { kind: 'warn' });
    } catch (error) {
      app.toast(T('settings.importFailed', { error: error.message }), { kind: 'error' });
    }
  };
  // The browser's own file control never shows: a normal button opens it.
  backup.append(fileInput);
  backup.append(Button(T('ui.restoreBackup'), () => fileInput.click(), { kind: 'ghost' }));
  const dangerRow = h('div', { class: 'backup-danger' });
  dangerRow.append(Button(T('settings.restore'), () => app.restoreSnapshot().then(() => app.toast(T('common.saved'))).catch((error) => app.toast(error.message, { kind: 'error' })), { small: true, kind: 'ghost' }));
  dangerRow.append(Button(T('settings.erase'), () => {
    confirmSheet(T('settings.erase'), T('settings.eraseConfirm'), T('settings.eraseGo'), () => app.eraseAll());
  }, { kind: 'danger' }));
  backup.append(dangerRow);
  wide.append(backup);

  // privacy
  const privacy = Surface(T('settings.privacy'));
  privacy.append(h('p', { class: 'small muted', text: T('settings.privacyText') }));
  side.append(privacy);

  // diagnostics: there when something is wrong, out of the way otherwise
  const diag = Surface(T('settings.diagnostics'));
  const rows = [
    ['Storage', state.storageKind],
    ['Save state', state.saveState],
    ['Rule version', state.lastPlan ? state.lastPlan.ruleVersion : '1.0.0'],
    ['Schema', 'v1'],
    ['Locale', state.locale],
    ['Days stored', String(Object.keys(state.days).length)],
    ['Events', String(state.events.length)],
    ['Habits', String(state.habits.length)],
  ];
  const details = h('details', { class: 'advanced' });
  details.append(h('summary', { class: 'advanced-summary', text: T('ui.devInfo') }));
  for (const [label, value] of rows) {
    details.append(h('div', { class: 'diag-row' }, h('span', { text: label }), h('span', { text: value })));
  }
  diag.append(details);
  if (state.storageWarning) diag.append(Alert('warn', state.storageWarning));
  if (state.error) diag.append(Alert('error', String(state.error.message || state.error)));
  side.append(diag);

  return wrap;
}

export function downloadJson(doc) {
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'planora-backup-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 2000);
}
