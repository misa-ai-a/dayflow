/** Settings: profile, goals, tracking, appearance, reminders, backup, privacy, diagnostics. */
import { h } from './dom.js';
import { Surface, Button, Chip, Alert, TextField, NumberField, TimeField, SelectField, Sheet, EmptyState } from './components.js';
import { humanDuration, formatClock } from '../core/time.js';

export function renderSettings(ctx) {
  const { app, state, T } = ctx;
  const wrap = h('div', { class: 'stack' });
  const wide = h('div', { class: 'col-wide stack' });
  const side = h('div', { class: 'col-side stack' });
  wrap.append(wide, side);

  // profile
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
  grid.append(NumberField(T('onboarding.sleep'), state.profile.sleepNeed, (v) => app.saveProfile({ sleepNeed: v }), { min: 240, max: 720, step: 15, hint: humanDuration(state.profile.sleepNeed) }));
  grid.append(TimeField('Target wake', state.profile.aspiration || '05:00', (v) => app.saveProfile({ aspiration: v }), { hint: 'An aspiration, not a rule' }));
  grid.append(SelectField('Effort', state.profile.effort || 'balanced', [
    { value: 'light', label: 'Light' }, { value: 'balanced', label: 'Balanced' }, { value: 'intense', label: 'Intense (more detail, not more pressure)' },
  ], (v) => app.saveProfile({ effort: v })));
  profile.append(grid);
  const consent = h('label', { class: 'row-flex small' });
  const consentBox = h('input', { type: 'checkbox' });
  consentBox.checked = state.profile.wakeConsent === true;
  consentBox.addEventListener('change', () => app.saveProfile({ wakeConsent: consentBox.checked }));
  consent.append(consentBox, h('span', { text: 'I agree to try an earlier wake when sleep supports it.' }));
  profile.append(consent);
  wide.append(profile);

  // goals
  const goals = Surface(T('settings.goals'), { subtitle: T('settings.goalsHint') });
  for (const goal of state.goals) {
    const row = h('div', { class: 'spread' });
    row.append(h('span', { text: goal.title + (goal.state === 'parked' ? ' (parked)' : '') }));
    const actions = h('div', { class: 'row-flex' });
    actions.append(NumberField('Weight', goal.weight, async (v) => { await app.setGoalWeight(goal.id, v); }, { min: 0, max: 100 }));
    actions.append(Button(goal.state === 'parked' ? 'Unpark' : 'Park', () => app.parkGoal(goal.id), { small: true, kind: 'ghost' }));
    row.append(actions);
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
    const row = h('label', { class: 'spread' });
    const box = h('input', { type: 'checkbox' });
    box.checked = state.prefs.tracking[key] === true;
    box.addEventListener('change', () => app.setTracking(key, box.checked));
    row.append(h('span', { class: 'small', text: key }), box);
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
  const surfaceRow = h('div', { class: 'row-flex' });
  for (const value of ['glass', 'flat', 'soft']) {
    surfaceRow.append(Chip(T('settings.surface' + value[0].toUpperCase() + value.slice(1)), { selected: state.surface === value, onClick: () => app.setSurface(value) }));
  }
  appearance.append(h('p', { class: 'field-label', text: T('settings.surface') }), surfaceRow);
  const langRow = h('div', { class: 'row-flex' });
  for (const [code, label] of [['en', 'English'], ['hi-Latn', 'Hinglish']]) {
    langRow.append(Chip(label, { selected: state.locale === code, onClick: () => app.setLocale(code) }));
  }
  appearance.append(h('p', { class: 'field-label', text: T('settings.language') }), langRow);
  wide.append(appearance);

  // reminders
  const reminders = Surface(T('settings.notifications'), { subtitle: T('settings.notificationsHint') });
  const due = app.currentDay().blocks.filter((b) => b.status === 'skipped' || (!b.status || b.status === 'unknown'));
  reminders.append(h('p', { class: 'small muted', text: 'In-app due list: ' + (due.length ? due.slice(0, 3).map((b) => formatClock(b.start) + ' ' + b.label).join(', ') : 'nothing waiting') }));
  reminders.append(Button(T('settings.enableNotifications'), async () => {
    if (!('Notification' in window)) { app.toast('This browser has no notification support.'); return; }
    const result = await Notification.requestPermission();
    if (result === 'granted') { app.toast(T('settings.notificationsOn')); await app.savePrefs({ reminders: { ...state.prefs.reminders, enabled: true } }); }
    else app.toast(T('settings.notificationsDenied'), { kind: 'warn' });
  }, { small: true, kind: 'ghost' }));
  wide.append(reminders);

  // backup
  const backup = Surface(T('settings.backup'), { subtitle: T('settings.backupHint') });
  backup.append(Button(T('settings.export'), async () => {
    const doc = await app.exportBackup();
    downloadJson(doc);
    app.toast(T('settings.exported'));
  }, { kind: 'primary' }));
  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', class: 'input' });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    const text = await file.text();
    try {
      const result = await app.importBackup(text, 'replace');
      app.toast(T('settings.imported', { days: result.days, events: result.events }));
      if (result.warnings.length) app.toast(result.warnings.join(' '), { kind: 'warn' });
    } catch (error) {
      app.toast(T('settings.importFailed', { error: error.message }), { kind: 'error' });
    }
  });
  backup.append(h('p', { class: 'field-label', text: T('settings.import') }), fileInput);
  backup.append(Button(T('settings.restore'), () => app.restoreSnapshot().then(() => app.toast(T('common.saved'))).catch((error) => app.toast(error.message, { kind: 'error' })), { small: true, kind: 'ghost' }));
  backup.append(Button(T('settings.erase'), async () => {
    if (window.confirm(T('settings.eraseConfirm'))) await app.eraseAll();
  }, { kind: 'danger' }));
  wide.append(backup);

  // privacy
  const privacy = Surface(T('settings.privacy'));
  privacy.append(h('p', { class: 'small muted', text: T('settings.privacyText') }));
  side.append(privacy);

  // diagnostics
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
  for (const [label, value] of rows) diag.append(h('p', { class: 'small muted', text: label + ': ' + value }));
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
