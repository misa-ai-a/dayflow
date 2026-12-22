/**
 * The question a tick cannot answer: when did it actually happen?
 *
 * Same shell as setup and the check-in - one question per screen, chips, one
 * Continue - because a tick is a small correction, not a form. "Abhi" is the
 * whole flow in one tap; anything else asks a start and an end around the
 * planned block, and those two numbers are what teach the next plan.
 */
import { h } from './dom.js';
import { Button, Chip, Sheet, TimeField } from './components.js';
import { flowFrame, flowHead, flowQuestion, flowStep, flowChips } from './flow.js';
import { formatClock, minutesOfDay } from '../core/time.js';
import { chipTimes, plannedStart, plannedEnd, durationFor } from '../core/timing.js';

export function openDoneFlow(ctx, block, options = {}) {
  const { app, state, T } = ctx;
  const date = options.date || state.selectedDate;
  const pStart = plannedStart(block);
  const pEnd = plannedEnd(block);
  const nowMinutes = minutesOfDay(new Date());
  const draft = {
    now: true,
    start: pStart != null ? pStart : Math.max(0, nowMinutes - (Number(block.minutes) || 30)),
    end: pEnd != null ? pEnd : nowMinutes,
  };
  const frame = flowFrame({ inline: true });
  const dialog = Sheet(T('home.markDone'), frame.host);
  dialog.classList.add('flow-screen');

  const steps = [];
  steps.push({
    key: 'now',
    title: T('done.nowQ'),
    hint: T('done.nowHint'),
    control: () => {
      const row = h('div', { class: 'chip-row', role: 'group', 'aria-label': T('done.nowQ') });
      row.append(Chip(T('done.nowYes'), { onClick: () => { draft.now = true; finish(); } }));
      row.append(Chip(T('done.nowNo'), { onClick: () => { draft.now = false; go(1); } }));
      return row;
    },
  });
  steps.push({
    key: 'start',
    title: T('done.startQ'),
    hint: pStart != null ? T('done.plannedAt', { time: formatClock(pStart) }) : null,
    control: () => timeChips('start', 'start'),
  });
  steps.push({
    key: 'end',
    title: T('done.endQ'),
    hint: pEnd != null ? T('done.plannedAt', { time: formatClock(pEnd) }) : null,
    control: () => timeChips('end', 'end'),
  });

  function timeChips(role, field) {
    const planned = role === 'start' ? pStart : pEnd;
    const times = chipTimes(planned != null ? planned : draft[field], role);
    const options = times.map((value) => ({ key: value, label: formatClock(value) }));
    options.push({ key: 'custom', label: T('done.custom') });
    // An explicit flag, not a comparison: a custom time that happens to match a
    // chip is still custom, and tapping "my own time" has to actually open the
    // field. Comparing the clock made the chip dead whenever the draft already
    // held one of the offered times.
    const flag = field === 'start' ? 'startCustom' : 'endCustom';
    if (draft[flag] == null) draft[flag] = !times.map(formatClock).includes(formatClock(draft[field]));
    const isOn = (item) => (item.key === 'custom'
      ? draft[flag] === true
      : draft[flag] !== true && formatClock(item.key) === formatClock(draft[field]));
    const row = flowChips(options, isOn, (item) => {
      if (item.key === 'custom') { draft[flag] = true; paint(); return; }
      draft[flag] = false;
      draft[field] = item.key;
      if (last()) { finish(); return; }
      paint();
      go(1);
    }, T(role === 'start' ? 'done.startQ' : 'done.endQ'));
    const wrap = h('div', { class: 'stack' });
    wrap.append(row);
    // The chosen chip already says the time; only a custom answer needs a field.
    if (draft[flag] === true) {
      wrap.append(TimeField('', formatClock(draft[field]), (v) => {
        draft[field] = toMinutes(v);
        draft[flag] = true;
        paint();
      }));
    }
    return wrap;
  }

  function toMinutes(text) {
    const [hh, mm] = String(text || '0:0').split(':').map(Number);
    return (Number.isFinite(hh) ? hh : 0) * 60 + (Number.isFinite(mm) ? mm : 0);
  }

  async function finish() {
    // "Abhi" on a block that has not started yet means it happened early: the
    // window ends now and runs back over the planned length.
    const start = draft.now
      ? (pStart != null && pStart < nowMinutes ? pStart : Math.max(0, nowMinutes - (Number(block.minutes) || 30)))
      : draft.start;
    const end = draft.now ? nowMinutes : draft.end;
    const minutes = durationFor(start, end);
    dialog.dataset.submitted = '1';
    dialog.close();
    dialog.remove();
    if (minutes != null) {
      await app.setBlockTiming(block.id, { start, end, source: draft.now ? 'now' : 'asked' }, date);
    }
    // The tick is the flow's result, not its precondition: a cancel or a back
    // out of here leaves the block exactly as it was.
    await app.markBlock(block.id, 'done', date, { silent: true });
    if (typeof app.toast === 'function') {
      app.toast(T('plan.markedDone', { label: block.label }), {
        actionLabel: T('home.undo'),
        action: () => { if (typeof app.undo === 'function') app.undo(); },
      });
    }
  }

  const view = { step: 0 };
  const last = () => view.step === steps.length - 1;

  function paint() {
    delete frame.host.dataset.leave;
    const step = steps[view.step];
    flowHead(frame.head, { label: T('home.markDone'), step: view.step, total: steps.length });
    frame.body.replaceChildren();
    frame.foot.replaceChildren();
    frame.body.append(h('h1', { class: 'ob-title', text: step.title }));
    if (step.hint) frame.body.append(flowQuestion(step.hint));
    frame.body.append(step.control());
    if (view.step > 0) {
      frame.foot.append(Button(T('ui.back'), () => go(-1), { kind: 'ghost' }));
    } else {
      frame.foot.append(Button(T('common.cancel'), () => { dialog.close(); dialog.remove(); }, { kind: 'ghost' }));
    }
    frame.foot.append(h('span', { class: 'spacer' }));
    frame.foot.append(Button(last() ? T('common.save') : T('ui.continue'), () => {
      if (last()) finish();
      else go(1);
    }, { kind: 'primary' }));
  }

  function go(delta) {
    const next = Math.max(0, Math.min(view.step + delta, steps.length - 1));
    if (next === view.step) return;
    flowStep(frame.host, delta > 0 ? 'fwd' : 'back', () => { view.step = next; paint(); });
  }

  paint();
  return dialog;
}
