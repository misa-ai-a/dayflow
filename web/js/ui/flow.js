/**
 * The setup flow's step shell, shared by every place that asks a person
 * questions one at a time: first-run setup, the day's plan build, and the
 * "change my answers" jump back into setup. One component, so the two never
 * drift apart: same kicker and progress rule, same question type, same
 * Back / Next row, same slide between steps.
 */
import { h } from './dom.js';
import { Chip } from './components.js';
import { T } from '../core/i18n.js';

/** The three containers every step paints into. */
export function flowFrame(options = {}) {
  const host = h('div', { class: 'onboarding flow' + (options.inline ? ' ob-inline' : '') });
  const head = h('div', { class: 'ob-head' });
  const body = h('div', { class: 'ob-body' });
  const foot = h('div', { class: 'ob-actions' });
  host.append(head, body, foot);
  return { host, head, body, foot };
}

/** Kicker plus the thin rule that fills as the flow advances. */
export function flowHead(head, options = {}) {
  const step = Math.max(0, Number(options.step) || 0);
  const total = Number(options.total) || null;
  head.replaceChildren();
  // A sheet that already names the flow keeps its own title, and the head only
  // carries the count.
  const kicker = h('div', { class: 'ob-kicker' },
    options.hideLabel ? null : h('span', { text: options.only ? T('ui.setupKicker') : (options.label || T('ui.setupKickerPlain')) }),
    h('span', { class: 'ob-kicker-step', text: total ? (step + 1) + ' of ' + total : '' }));
  const rule = h('div', { class: 'flow-bar' });
  const fill = h('div', { class: 'flow-bar-fill' });
  fill.style.width = total ? Math.round(((step + 1) / total) * 100) + '%' : '0%';
  rule.append(fill);
  head.append(kicker, rule);
}

/** One line of question text inside a step. */
export function flowQuestion(text) {
  return h('p', { class: 'flow-q', text });
}

/**
 * Slide to the next step. The leaving step fades and shifts, the arriving one
 * slides in from the side the person moved towards.
 */
export function flowStep(host, dir, paint) {
  if (host.dataset.leave === dir) return;
  host.dataset.leave = dir;
  window.setTimeout(() => {
    paint();
    host.dataset.enter = dir;
    window.setTimeout(() => { delete host.dataset.enter; }, 260);
  }, 150);
}

/** A row of chips, the setup flow's one-tap answer. */
export function flowChips(items, isOn, pick, label) {
  const row = h('div', { class: 'chip-row', role: 'radiogroup', 'aria-label': label || undefined });
  for (const item of items) {
    row.append(Chip(item.label, { selected: isOn(item), onClick: () => pick(item) }));
  }
  return row;
}
