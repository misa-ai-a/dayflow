/** First open, before anything else: one question per screen, then a confirm
 *  that says plainly what the answer changes. Revisitable from Settings. */
import { h } from './dom.js';
import { Button } from './components.js';
import { GOALS, STUDY_FOCUS, normalizeIntent, describeIntent } from '../core/intent.js';

export function renderIntent(ctx, onDone, options = {}) {
  const { app, state } = ctx;
  const start = normalizeIntent(state.profile.intent);
  const draft = {
    step: 0,
    goals: new Set(start.goals),
    studyFocus: start.studyFocus,
  };
  const host = h('div', { class: 'intent' + (options.inline ? ' intent-inline' : '') });
  const inner = h('div', { class: 'intent-inner' });
  host.append(inner);

  const askStudy = () => draft.goals.has('study');
  const stepCount = () => 2 + (askStudy() ? 1 : 0);

  const go = (delta) => {
    const next = draft.step + delta;
    if (next < 0) return;
    draft.step = Math.min(next, stepCount() - 1);
    render();
  };

  const finish = async () => {
    await app.applyIntent({ goals: Array.from(draft.goals), studyFocus: draft.studyFocus });
    if (onDone) onDone();
  };

  const render = () => {
    inner.replaceChildren();
    const total = stepCount();
    const confirmStep = draft.step === total - 1;

    if (!options.inline) {
      const top = h('div', { class: 'intent-top' });
      const questions = total - 1;
      top.append(h('span', {
        class: 'intent-count',
        text: confirmStep ? 'Ready' : (questions > 1 ? (draft.step + 1) + ' of ' + questions : 'First question'),
      }));
      const dots = h('div', { class: 'steps' });
      for (let i = 0; i < total - 1; i += 1) dots.append(h('div', { class: 'step-dot' + (i <= draft.step ? ' is-done' : '') }));
      top.append(dots);
      inner.append(top);
    }

    if (draft.step === 0) {
      inner.append(h('p', { class: 'intent-eyebrow', text: 'First, one question' }));
      inner.append(h('h1', { class: 'intent-q', text: 'What are you here for?' }));
      inner.append(h('p', { class: 'intent-sub', text: 'Pick everything that fits. This decides what leads your day. You can change it later in Settings.' }));
      const grid = h('div', { class: 'choice-grid' });
      for (const goal of GOALS) {
        const on = draft.goals.has(goal.key);
        const choice = h('button', {
          class: 'choice' + (on ? ' is-on' : ''), type: 'button',
          role: 'checkbox', 'aria-checked': on ? 'true' : 'false',
        }, h('span', { class: 'choice-name', text: goal.label }), h('span', { class: 'choice-line', text: goal.line }));
        choice.addEventListener('click', () => {
          if (draft.goals.has(goal.key)) {
            draft.goals.delete(goal.key);
            if (goal.key === 'study') draft.studyFocus = null;
          } else {
            draft.goals.add(goal.key);
            // "Everything" is a whole answer; it does not stack with the parts.
            if (goal.key === 'everything') {
              draft.goals = new Set(['everything']);
              draft.studyFocus = null;
            } else {
              draft.goals.delete('everything');
            }
          }
          render();
        });
        grid.append(choice);
      }
      inner.append(grid);
      const foot = h('div', { class: 'intent-foot' });
      foot.append(h('span', { class: 'intent-hint', text: draft.goals.size ? draft.goals.size + ' selected' : 'Choose at least one' }));
      foot.append(Button('Continue', () => go(1), { kind: 'primary', disabled: draft.goals.size === 0 }));
      inner.append(foot);
      return;
    }

    if (draft.step === 1 && askStudy()) {
      inner.append(h('p', { class: 'intent-eyebrow', text: 'Study' }));
      inner.append(h('h1', { class: 'intent-q', text: 'What are you studying for?' }));
      inner.append(h('p', { class: 'intent-sub', text: 'So the plan knows what to call the work.' }));
      const list = h('div', { class: 'choice-list' });
      for (const focus of STUDY_FOCUS) {
        const on = draft.studyFocus === focus.key;
        const choice = h('button', {
          class: 'choice choice-row' + (on ? ' is-on' : ''), type: 'button',
          role: 'radio', 'aria-checked': on ? 'true' : 'false',
        }, h('span', { class: 'choice-name', text: focus.label }));
        choice.addEventListener('click', () => {
          draft.studyFocus = on ? null : focus.key;
          render();
        });
        list.append(choice);
      }
      inner.append(list);
      const foot = h('div', { class: 'intent-foot' });
      foot.append(Button('Back', () => go(-1), { kind: 'ghost' }));
      foot.append(Button('Continue', () => go(1), { kind: 'primary' }));
      inner.append(foot);
      return;
    }

    const described = describeIntent({ goals: Array.from(draft.goals), studyFocus: draft.studyFocus });
    inner.append(h('p', { class: 'intent-eyebrow', text: 'Here is what changes' }));
    inner.append(h('h1', { class: 'intent-q', text: 'Your day starts here.' }));
    const lines = h('div', { class: 'intent-summary' });
    for (const line of [described.head, described.habits, described.plan]) {
      lines.append(h('div', { class: 'intent-line' }, h('span', { class: 'intent-dot', 'aria-hidden': 'true' }), h('p', { text: line })));
    }
    inner.append(lines);
    inner.append(h('p', { class: 'intent-sub', text: 'Nothing here is locked. Settings keeps the same question, with the same answers.' }));
    const foot = h('div', { class: 'intent-foot' });
    foot.append(Button('Back', () => go(-1), { kind: 'ghost' }));
    foot.append(Button(options.inline ? 'Save' : 'Start', finish, { kind: 'primary' }));
    inner.append(foot);
  };

  render();
  return host;
}
