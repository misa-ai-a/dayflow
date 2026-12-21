/** First-run setup. Every step is optional and revisitable; nothing is saved as
 *  the user's data until they confirm the preview. */
import { h } from './dom.js';
import { Surface, PageHeader, Button, Chip, NumberField, TimeField, TextField, Alert } from './components.js';
import { formatClock, minutesOfDay } from '../core/time.js';
import { buildStudentDay } from '../core/student.js';
import { planDay } from '../core/rules.js';

export function renderOnboarding(ctx, onDone) {
  const { app, state, T } = ctx;
  const draft = {
    step: 0,
    roles: new Set((state.profile.roles || []).length ? state.profile.roles : []),
    wake: state.profile.wake || formatClock(minutesOfDay(new Date())),
    bed: state.profile.bed || '22:00',
    sleepNeed: state.profile.sleepNeed || 540,
    goals: [],
    custom: '',
  };
  const host = h('div', { class: 'onboarding stack' });
  const steps = 4;

  const render = () => {
    host.replaceChildren();
    host.append(PageHeader(T('onboarding.title'), { aside: T('onboarding.step', { current: draft.step + 1, total: steps }) }));
    const dots = h('div', { class: 'steps' });
    for (let i = 0; i < steps; i += 1) dots.append(h('div', { class: 'step-dot' + (i <= draft.step ? ' is-done' : '') }));
    host.append(dots);
    const card = Surface('');

    if (draft.step === 0) {
      card.append(h('p', { class: 'muted', text: T('app.tagline') }));
      card.append(h('p', { class: 'field-label', text: T('onboarding.roles') }));
      const row = h('div', { class: 'row-flex' });
      for (const role of ['student', 'working', 'business', 'homemaker', 'mixed', 'custom']) {
        row.append(Chip(role, { selected: draft.roles.has(role), onClick: () => { if (draft.roles.has(role)) draft.roles.delete(role); else draft.roles.add(role); render(); } }));
      }
      row.append(Chip(T('onboarding.notSure'), { onClick: () => { draft.roles.clear(); render(); } }));
      card.append(row);
      card.append(h('p', { class: 'small dim', text: 'No birth date, no location, no contacts. Nothing leaves this device.' }));
    }

    if (draft.step === 1) {
      const grid = h('div', { class: 'form-grid' });
      grid.append(TimeField(T('onboarding.wake'), draft.wake, (v) => { draft.wake = v; }));
      grid.append(TimeField(T('onboarding.bed'), draft.bed, (v) => { draft.bed = v; }));
      grid.append(NumberField(T('onboarding.sleep'), draft.sleepNeed, (v) => { draft.sleepNeed = v; }, { min: 240, max: 720, step: 15, hint: '9 hours is a common teen default' }));
      card.append(grid);
      if (draft.sleepNeed >= 480) card.append(Alert('info', 'Sleep is protected first. An earlier wake is only offered after three adequate nights.'));
    }

    if (draft.step === 2) {
      card.append(h('p', { class: 'field-label', text: T('onboarding.goals') }));
      const presets = ['Maharashtra Board', 'MHT-CET', 'Physical fitness', 'A personal project'];
      const row = h('div', { class: 'row-flex' });
      for (const preset of presets) {
        row.append(Chip(preset, {
          selected: draft.goals.includes(preset),
          onClick: () => {
            if (draft.goals.includes(preset)) draft.goals = draft.goals.filter((g) => g !== preset);
            else if (draft.goals.length < 3) draft.goals = draft.goals.concat([preset]);
            render();
          },
        }));
      }
      card.append(row);
      card.append(TextField('Your own goal', '', (v) => { draft.custom = v; }));
      card.append(h('p', { class: 'small dim', text: 'Up to three active goals. Anything else stays parked.' }));
    }

    if (draft.step === 3) {
      const built = buildStudentDay({ classCount: draft.roles.has('student') ? 2 : 0 });
      const result = planDay({ now: 0, wake: draft.wake, bed: draft.bed, tasks: built.tasks });
      card.append(h('p', { class: 'field-label', text: T('onboarding.sample') }));
      card.append(h('p', { class: 'small muted', text: T('onboarding.sampleHint') }));
      const list = h('div', { class: 'timeline' });
      for (const block of result.placed) {
        list.append(h('div', { class: 'row' }, h('div', { class: 'row-time' }, h('strong', { text: formatClock(block.start) }), h('span', { class: 'muted', text: formatClock(block.end) })), h('div', { class: 'row-main' }, h('div', { class: 'row-title', text: block.label }))));
      }
      card.append(list);
    }

    const nav = h('div', { class: 'row-flex onboarding-nav' });
    if (draft.step > 0) nav.append(Button(T('onboarding.back'), () => { draft.step -= 1; render(); }, { kind: 'ghost' }));
    nav.append(Button(T('onboarding.skip'), async () => {
      await app.saveProfile({ onboardingDone: true, startDate: state.today });
      onDone();
    }, { kind: 'ghost' }));
    if (draft.step < steps - 1) nav.append(Button(T('onboarding.next'), () => { draft.step += 1; render(); }, { kind: 'primary' }));
    else nav.append(Button(T('onboarding.confirm'), async () => {
      await app.saveProfile({
        roles: Array.from(draft.roles),
        wake: draft.wake,
        bed: draft.bed,
        sleepNeed: draft.sleepNeed,
        startDate: state.today,
        onboardingDone: true,
      });
      for (const title of draft.goals) {
        try { await app.addGoal(title, 70); } catch (error) { /* the three-goal limit is reported in Settings */ }
      }
      if (draft.custom && draft.custom.trim()) {
        try { await app.addGoal(draft.custom.trim(), 70); } catch (error) { /* limit */ }
      }
      await app.runCheckin({ date: state.today, wake: draft.wake, bed: draft.bed, classes: draft.roles.has('student') ? 2 : null, mode: 'normal' });
      onDone();
    }, { kind: 'primary' }));
    card.append(nav);
    host.append(card);
  };

  render();
  return host;
}
