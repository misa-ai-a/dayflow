/** Settings: profile, goals, tracking, appearance, reminders, backup, privacy, diagnostics. */
import { h } from './dom.js';
import { Surface, PageHeader, Button, Chip, Alert, TextField, NumberField, TimeField, SelectField, Sheet, EmptyState } from './components.js';
import { humanDuration, hoursText, formatClock } from '../core/time.js';
import { GOALS, STUDY_FOCUS, normalizeIntent, effortLabel } from '../core/intent.js';
import { renderOnboarding, ROLE_OPTIONS, roleLabel } from './onboarding.js';
import { renderUpdatesCard } from './updates.js';
import { available as notifyAvailable, state as notifyState, requestPermission as notifyRequestPermission, sync as notifySync, onNotifyEvent } from '../core/notifications.js';

const THEMES = [
  { id: 'gold', name: 'Obsidian Gold', note: 'Warm and quiet' },
  { id: 'violet', name: 'Midnight Violet', note: 'Cool and luminous' },
  { id: 'monolith', name: 'Monolith', note: 'Black, white, ember' },
];

let notifyInfo = null;
let notifySubscribed = false;

function subscribeNotify(app) {
  if (notifySubscribed) return;
  notifySubscribed = true;
  onNotifyEvent((method, payload) => {
    if (method === 'scheduled') {
      const count = (payload.scheduled || []).length;
      const skipped = (payload.skipped || []).length;
      notifyInfo = { ...(notifyInfo || {}), message: count + ' reminder(s) scheduled' + (skipped ? ', ' + skipped + ' skipped by quiet hours' : '') + '.' };
    } else if (method === 'permission') {
      notifyInfo = { ...(notifyInfo || {}), ...payload, message: payload.permission === 'granted' ? 'Notifications allowed.' : 'Notifications are not allowed yet.' };
    } else if (method === 'error') {
      notifyInfo = { ...(notifyInfo || {}), message: payload.message || 'Reminder scheduling failed.' };
    }
    if (notifyInfo) { notifyInfo = { ...notifyInfo }; }
    app.emit();
  });
}

export function renderSettings(ctx) {
  const { app, state, T } = ctx;
  const wrap = h('div', { class: 'stack' });
  const wide = h('div', { class: 'col-wide stack' });
  const side = h('div', { class: 'col-side stack' });
  wrap.append(wide, side);

  // profile
  wide.append(PageHeader(T('nav.settings'), { kicker: 'On this device', aside: '' }));
  const profile = Surface(T('settings.profile'));
  const roles = ['student', 'working', 'business', 'homemaker', 'mixed', 'custom'];
  const roleRow = h('div', { class: 'row-flex' });
  for (const role of roles) {
    roleRow.append(Chip(role, { selected: (state.profile.roles || []).includes(role), onClick: () => {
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
  // Hours, never raw minutes: 9, or 8.5 for a half hour.
  grid.append(NumberField('Sleep needed', Math.round((Number(state.profile.sleepNeed || 540) / 60) * 2) / 2,
    (v) => app.saveProfile({ sleepNeed: v == null ? 540 : Math.round(Number(v) * 60) }),
    { min: 4, max: 12, step: 0.5, inputmode: 'decimal', suffix: 'hrs' }));
  grid.append(TimeField('Target wake', state.profile.aspiration || '05:00', (v) => app.saveProfile({ aspiration: v }), { hint: 'An aspiration, not a rule' }));
  // Effort is edited in Your setup answers, one place for the same answer.
  profile.append(grid);
  const consent = h('label', { class: 'switch-row' });
  const consentBox = h('input', { type: 'checkbox' });
  consentBox.checked = state.profile.wakeConsent === true;
  consentBox.addEventListener('change', () => app.saveProfile({ wakeConsent: consentBox.checked }));
  consent.append(h('span', { text: 'I agree to try an earlier wake when sleep supports it.' }), consentBox);
  profile.append(consent);
  wide.append(profile);

  // every first-run answer stays editable here
  const intent = normalizeIntent(state.profile.intent);
  const setup = Surface('Your setup answers', { aside: intent.goals.length ? '' : 'Not finished' });
  let setupDialog = null;
  const editRow = (label, value, step, sheetTitle) => {
    const row = h('div', { class: 'field has-action' });
    row.append(h('span', { class: 'field-label', text: label }));
    row.append(h('span', { class: 'field-value', text: value }));
    row.append(Button('Change', () => {
      setupDialog = Sheet(sheetTitle, renderOnboarding(ctx, () => {
        if (setupDialog) setupDialog.close();
        app.emit();
      }, { inline: true, only: step }));
    }, { small: true, kind: 'ghost' }));
    return row;
  };
  const goalText = intent.goals.length
    ? intent.goals.map((key) => (GOALS.find((goal) => goal.key === key) || { label: key }).label).join(', ')
    : 'Nothing picked yet';
  setup.append(editRow('What you are here for', goalText, 'goals', 'What are you here for?'));
  if (intent.goals.includes('study')) {
    const focus = STUDY_FOCUS.find((f) => f.key === intent.studyFocus);
    setup.append(editRow('Studying for', focus ? focus.label : 'Not set', 'study', 'What are you studying for?'));
  }
  setup.append(editRow('Your day looks like', state.profile.roles && state.profile.roles[0] ? roleLabel(state.profile.roles[0]) : 'Not set', 'shape', 'What does your day look like?'));
  setup.append(editRow('Sleep needed', hoursText(state.profile.sleepNeed), 'need', 'How much sleep do you need?'));
  setup.append(editRow('Effort', effortLabel(state.profile.effort), 'effort', 'How much effort do you want to put in?'));
  setup.append(h('p', { class: 'field-hint', text: 'These decide which block leads Home, the habits you start with and how full your next plan is.' }));
  wide.append(setup);

  // goals
  const goals = Surface(T('settings.goals'), { subtitle: T('settings.goalsHint') });
  for (const goal of state.goals) {
    const row = h('div', { class: 'goal-row' });
    row.append(h('div', { class: 'goal-main' },
      h('span', { class: 'goal-title', text: goal.title }),
      h('span', { class: 'goal-meta', text: goal.state === 'parked' ? 'Parked' : 'Active' })));
    const weight = h('input', {
      class: 'goal-weight', type: 'number', min: '0', max: '100', value: String(goal.weight),
      'aria-label': 'Weight for ' + goal.title,
    });
    weight.addEventListener('change', async () => { await app.setGoalWeight(goal.id, Number(weight.value)); });
    row.append(weight);
    row.append(Button(goal.state === 'parked' ? 'Unpark' : 'Park', () => app.parkGoal(goal.id), { small: true, kind: 'ghost' }));
    goals.append(row);
  }
  const draft = { title: '', weight: 70 };
  goals.append(TextField('New goal', '', (v) => { draft.title = v; }));
  goals.append(NumberField('Weight', 70, (v) => { draft.weight = v; }, { min: 0, max: 100 }));
  goals.append(Button(T('habits.add'), async () => {
    try { await app.addGoal(draft.title, draft.weight); } catch (error) { app.toast(error.message, { kind: 'error' }); }
  }, { small: true, kind: 'primary' }));
  const allocation = app.goalAllocation(120);
  if (allocation.allocations.length) {
    goals.append(h('p', { class: 'small muted', text: 'With 120 flexible minutes: ' + allocation.allocations.map((a) => a.title + ' ' + a.minutes + 'm').join(', ') }));
  }
  wide.append(goals);

  // tracking
  const tracking = Surface(T('settings.tracking'), { subtitle: T('settings.trackingHint') });
  for (const key of Object.keys(state.prefs.tracking)) {
    const row = h('label', { class: 'switch-row' });
    const box = h('input', { type: 'checkbox' });
    box.checked = state.prefs.tracking[key] === true;
    box.addEventListener('change', () => app.setTracking(key, box.checked));
    row.append(h('span', { text: key }), box);
    tracking.append(row);
  }
  wide.append(tracking);

  // appearance
  const appearance = Surface(T('settings.appearance'));
  const themeRow = h('div', { class: 'row-flex' });
  for (const value of ['dark', 'light', 'system']) {
    themeRow.append(Chip(T('settings.theme' + value[0].toUpperCase() + value.slice(1)), { selected: state.theme === value, onClick: () => app.setTheme(value) }));
  }
  appearance.append(h('p', { class: 'field-label', text: T('settings.theme') }), themeRow);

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
  appearance.append(h('p', { class: 'field-label', text: 'Theme' }), skinGrid);

  const langRow = h('div', { class: 'row-flex' });
  for (const [code, label] of [['en', 'English'], ['hi-Latn', 'Hinglish']]) {
    langRow.append(Chip(label, { selected: state.locale === code, onClick: () => app.setLocale(code) }));
  }
  appearance.append(h('p', { class: 'field-label', text: T('settings.language') }), langRow);
  wide.append(appearance);

  // reminders: native alarms in the Android app, honest text in a browser
  subscribeNotify(app);
  const reminders = Surface(T('settings.notifications'), { subtitle: T('settings.notificationsHint') });
  if (!notifyAvailable()) {
    reminders.append(h('p', { class: 'small muted', text: 'Reminders need the Android app: a browser cannot schedule notifications. The due list below still works while the app is open.' }));
  } else {
    const info = notifyInfo || notifyState();
    const granted = info.permission === 'granted';
    reminders.append(h('div', { class: 'diag-row' }, h('span', { text: 'Notifications' }), h('span', { text: granted ? 'allowed' : 'not allowed yet' })));
    if (!granted) {
      reminders.append(Button('Allow notifications', () => { notifyRequestPermission(); }, { small: true }));
    }
    const onRow = h('label', { class: 'switch-row' });
    const onBox = h('input', { type: 'checkbox' });
    onBox.checked = state.prefs.reminders.enabled === true;
    onBox.addEventListener('change', async () => {
      await app.savePrefs({ reminders: { ...state.prefs.reminders, enabled: onBox.checked } });
      notifySync(app.state.prefs, app.state.profile);
      app.toast(onBox.checked ? 'Reminders are on' : 'Reminders are off');
    });
    onRow.append(h('span', { text: 'Reminders on' }), onBox);
    reminders.append(onRow);

    for (const [key, label] of [['checkin', 'Daily check-in'], ['evening', 'Evening check-in'], ['habit', 'Habit reminder']]) {
      const row = h('label', { class: 'switch-row' });
      const box = h('input', { type: 'checkbox' });
      box.checked = (state.prefs.reminders.categories || {})[key] === true || (key !== 'habit' && (state.prefs.reminders.categories || {})[key] !== false);
      box.addEventListener('change', async () => {
        const categories = { ...(state.prefs.reminders.categories || {}), [key]: box.checked };
        await app.savePrefs({ reminders: { ...state.prefs.reminders, categories } });
        notifySync(app.state.prefs, app.state.profile);
      });
      row.append(h('span', { text: label }), box);
      reminders.append(row);
    }

    const times = h('div', { class: 'form-grid' });
    times.append(TimeField('Check-in at', state.prefs.reminders.checkinAt || (state.profile && state.profile.wake) || '07:30', async (v) => {
      await app.savePrefs({ reminders: { ...state.prefs.reminders, checkinAt: v } });
      notifySync(app.state.prefs, app.state.profile);
    }));
    times.append(TimeField('Evening check-in at', state.prefs.reminders.eveningAt || '21:00', async (v) => {
      await app.savePrefs({ reminders: { ...state.prefs.reminders, eveningAt: v } });
      notifySync(app.state.prefs, app.state.profile);
    }));
    times.append(TimeField('Habit reminder at', state.prefs.reminders.habitAt || '20:00', async (v) => {
      await app.savePrefs({ reminders: { ...state.prefs.reminders, habitAt: v } });
      notifySync(app.state.prefs, app.state.profile);
    }));
    reminders.append(times);

    const quiet = h('div', { class: 'form-grid' });
    quiet.append(TimeField('Quiet hours from', state.prefs.reminders.quietFrom || '22:00', async (v) => {
      await app.setQuietHours(v, state.prefs.reminders.quietTo || '07:00');
      notifySync(app.state.prefs, app.state.profile);
    }));
    quiet.append(TimeField('Quiet hours to', state.prefs.reminders.quietTo || '07:00', async (v) => {
      await app.setQuietHours(state.prefs.reminders.quietFrom || '22:00', v);
      notifySync(app.state.prefs, app.state.profile);
    }));
    reminders.append(quiet);

    const status = notifyInfo && notifyInfo.message
      ? notifyInfo.message
      : (state.prefs.reminders.enabled ? 'Scheduled with Android alarms. Quiet hours are respected.' : 'Reminders are off.');
    reminders.append(h('p', { class: 'small dim', text: status }));
  }
  const due = app.currentDay().blocks.filter((b) => b.status === 'skipped' || (!b.status || b.status === 'unknown'));
  reminders.append(h('p', { class: 'small muted', text: 'In-app due list: ' + (due.length ? due.slice(0, 3).map((b) => formatClock(b.start) + ' ' + b.label).join(', ') : 'nothing waiting') }));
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
    const sheet = Sheet('Restore this backup?', h('div', { class: 'import-choice' },
      h('p', { class: 'small muted', text: 'Merge keeps what is on this device and adds what the file has. Replace wipes this device first.' }),
      h('div', { class: 'row-flex' },
        Button('Merge into this device', async () => {
          sheet.close();
          await runImport(text, 'merge');
        }, { kind: 'primary' }),
        Button('Replace everything', async () => {
          sheet.close();
          if (window.confirm('Replace everything on this device with the backup?')) await runImport(text, 'replace');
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
  backup.append(Button('Restore from backup', () => fileInput.click(), { kind: 'ghost' }));
  const dangerRow = h('div', { class: 'backup-danger' });
  dangerRow.append(Button(T('settings.restore'), () => app.restoreSnapshot().then(() => app.toast(T('common.saved'))).catch((error) => app.toast(error.message, { kind: 'error' })), { small: true, kind: 'ghost' }));
  dangerRow.append(Button(T('settings.erase'), async () => {
    if (window.confirm(T('settings.eraseConfirm'))) await app.eraseAll();
  }, { kind: 'danger' }));
  backup.append(dangerRow);
  wide.append(backup);

  // privacy
  const privacy = Surface(T('settings.privacy'));
  privacy.append(h('p', { class: 'small muted', text: T('settings.privacyText') }));
  side.append(privacy);

  side.append(renderUpdatesCard(ctx));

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
  details.append(h('summary', { class: 'advanced-summary', text: 'Developer info' }));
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
  a.download = 'dayflow-backup-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 2000);
}
