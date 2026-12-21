/**
 * Journal: a screen of its own, not a card. One question per step, large type,
 * a field that is comfortable to type in, and a calm finish. Entries are kept
 * by date and readable later.
 */
import { h } from './dom.js';
import { PageHeader, Button, Meter, EmptyState, Sheet, Surface } from './components.js';

export const JOURNAL_PROMPTS = [
  {
    key: 'best',
    label: 'Best moment',
    chip: 'Sabse acha pal',
    question: 'Aaj ka best moment?',
    hint: 'Din ka ek minute jo rakhna chaho.',
    placeholder: 'Aaj ka best part tha…',
  },
  {
    key: 'improve',
    label: 'One improvement',
    chip: 'Ek sudhaar',
    question: 'Kaunsi ek cheez badalte?',
    hint: 'Ek cheez. List nahi.',
    placeholder: 'Aaj dobara hota to main…',
  },
  {
    key: 'tomorrow',
    label: 'Tomorrow',
    chip: 'Kal ki pehli cheez',
    question: 'Kal ki pehli cheez?',
    hint: 'Pehla kaam, din shuru hone se pehle.',
    placeholder: 'Kal shuru hota hai…',
  },
];

/** Words, not emoji: they render the same on every device and read calmer. */
export const JOURNAL_MOODS = ['Bura', 'Udaas', 'Theek', 'Acha', 'Badhiya'];

/** Entries written before the fifth word changed keep their old label. */
export function moodLabel(mood) {
  return mood === 'Low' ? 'Udaas' : mood;
}

const STEPS = JOURNAL_PROMPTS.length + 1; // mood, then the three prompts

function longDate(date) {
  try {
    return new Date(date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  } catch (error) {
    return date;
  }
}

function shortDate(date) {
  try {
    return new Date(date + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  } catch (error) {
    return date;
  }
}

function weekdayOf(date) {
  try {
    return new Date(date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short' });
  } catch (error) {
    return '';
  }
}

/** Entries newest first. */
export function journalHistory(state) {
  return Object.values(state.journal || {})
    .filter((entry) => entry && entry.date)
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

export function renderJournal(ctx) {
  const { app, state, T } = ctx;
  const today = state.selectedDate;
  const host = h('div', { class: 'stack' });
  const view = { mode: 'read', step: 0, draft: null };

  const paint = () => {
    host.replaceChildren();
    // During the guided flow the chrome steps aside; the question owns the screen.
    document.body.classList.toggle('journal-focus', view.mode === 'write');
    if (view.mode === 'write') {
      host.append(renderWrite(ctx, view, paint, () => { view.mode = 'read'; paint(); }, () => { view.mode = 'read'; paint(); }));
    } else {
      host.append(renderRead(ctx, {
        today,
        onWrite: (date) => {
          const existing = app.journalFor(date);
          const fields = (existing && existing.fields) || {};
          view.draft = {
            date,
            mood: fields.mood || fields.emoji || '',
            best: fields.best || '',
            improve: fields.improve || '',
            tomorrow: fields.tomorrow || '',
          };
          view.step = 0;
          view.mode = 'write';
          paint();
        },
      }));
    }
  };

  paint();
  return host;
}

function renderWrite(ctx, view, repaint, onExit, onSaved) {
  const { app, T } = ctx;
  const draft = view.draft;
  const wrap = h('div', { class: 'journal-write' });
  const last = view.step === STEPS - 1;

  const top = h('div', { class: 'journal-top' });
  top.append(h('span', { class: 'journal-count', text: last ? 'Aakhri' : (view.step + 1) + ' / ' + STEPS }));
  top.append(h('span', { class: 'journal-day', text: shortDate(draft.date) }));
  const exit = h('button', { class: 'journal-exit', type: 'button', 'aria-label': 'Leave the entry' });
  exit.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  exit.addEventListener('click', onExit);
  top.append(exit);
  wrap.append(top);
  const bar = Meter({ value: (view.step + 1) / STEPS });
  bar.classList.add('meter-thin');
  wrap.append(bar);

  const body = h('div', { class: 'journal-body' });
  wrap.append(body);

  const save = async () => {
    await app.saveJournal({
      best: (draft.best || '').trim(),
      improve: (draft.improve || '').trim(),
      tomorrow: (draft.tomorrow || '').trim(),
      mood: draft.mood || '',
      emoji: draft.mood || '',
    }, draft.date);
    onSaved();
  };

  if (view.step === 0) {
    body.append(h('p', { class: 'journal-eyebrow', text: 'How it felt' }));
    body.append(h('h1', { class: 'journal-q', text: T('ui.firstMood') }));
    const moods = h('div', { class: 'journal-moods' });
    for (const symbol of JOURNAL_MOODS) {
      const button = h('button', {
        class: 'journal-mood' + (draft.mood === symbol ? ' is-on' : ''), type: 'button',
        'aria-label': 'Mood: ' + symbol, 'aria-pressed': draft.mood === symbol ? 'true' : 'false',
      }, symbol);
      button.addEventListener('click', () => {
        draft.mood = draft.mood === symbol ? '' : symbol;
        repaint();
      });
      moods.append(button);
    }
    body.append(moods);
    body.append(h('p', { class: 'journal-hint', text: T('ui.oneTap') }));
  } else {
    const prompt = JOURNAL_PROMPTS[view.step - 1];
    body.append(h('p', { class: 'journal-eyebrow', text: prompt.label }));
    body.append(h('h1', { class: 'journal-q', text: prompt.question }));
    body.append(h('p', { class: 'journal-hint', text: prompt.hint }));
    const field = h('textarea', {
      class: 'journal-field',
      rows: '3',
      placeholder: prompt.placeholder,
      'aria-label': prompt.question,
      spellcheck: 'true',
    });
    field.value = draft[prompt.key] || '';
    const grow = () => {
      field.style.height = 'auto';
      field.style.height = Math.min(field.scrollHeight, 220) + 'px';
    };
    field.addEventListener('input', () => {
      draft[prompt.key] = field.value;
      grow();
    });
    body.append(field);
    window.requestAnimationFrame(() => {
      grow();
      if (!('ontouchstart' in window)) field.focus();
    });
  }

  const foot = h('div', { class: 'journal-foot' });
  if (view.step > 0) foot.append(Button(T('ui.back'), () => { view.step -= 1; repaint(); }, { kind: 'ghost' }));
  else foot.append(Button(T('ui.close'), onExit, { kind: 'ghost' }));
  foot.append(h('span', { class: 'spacer' }));
  // Every step is skippable, mood included: it is a tap, not a requirement.
  if (!last) foot.append(Button(T('ui.skip'), () => { view.step += 1; repaint(); }, { kind: 'ghost', small: true }));
  // Nothing written yet: there is nothing to save.
  const blank = !String(draft.best || '').trim() && !String(draft.improve || '').trim()
    && !String(draft.tomorrow || '').trim() && !draft.mood;
  foot.append(Button(last ? 'Entry save karo' : 'Aage', () => {
    if (last) save();
    else { view.step += 1; repaint(); }
  }, { kind: 'primary', disabled: last && blank }));
  wrap.append(foot);

  return wrap;
}

function renderRead(ctx, options) {
  const { app, state, T } = ctx;
  const { today } = options;
  const wrap = h('div', { class: 'stack' });
  const wide = h('div', { class: 'col-wide stack' });
  wrap.append(wide);

  const history = journalHistory(state);
  const todays = app.journalFor(today);
  wide.append(PageHeader('Journal', { kicker: longDate(today) }));

  // One surface for the whole screen, like every other tab: today on top, the
  // earlier entries under a hairline. No card inside a card.
  const surface = Surface('', { className: 'journal-surface' });
  const todayBlock = h('div', { class: 'journal-today' });
  todayBlock.append(h('p', { class: 'journal-eyebrow', text: T('ui.today') }));
  const hasToday = Boolean(todays && todays.fields && (todays.fields.best || todays.fields.improve || todays.fields.tomorrow || todays.fields.mood));
  if (hasToday) {
    const fields = todays.fields;
    if (fields.mood || fields.emoji) todayBlock.append(h('p', { class: 'journal-mood-line', text: moodLabel(fields.mood || fields.emoji) }));
    if (fields.best) todayBlock.append(h('p', { class: 'journal-read', text: fields.best }));
    if (fields.improve) todayBlock.append(h('p', { class: 'journal-read muted', text: fields.improve }));
    if (fields.tomorrow) todayBlock.append(h('p', { class: 'journal-read muted', text: 'Kal: ' + fields.tomorrow }));
    const row = h('div', { class: 'row-flex' });
    row.append(Button(T('ui.editToday'), () => options.onWrite(today), { small: true, kind: 'ghost' }));
    row.append(Button(T('ui.openEntry'), () => openEntry(ctx, todays, options.onWrite), { small: true, kind: 'ghost' }));
    todayBlock.append(row);
  } else {
    todayBlock.append(h('h1', { class: 'journal-prompt', text: T('ui.oneMinute') }));
    todayBlock.append(h('p', { class: 'journal-hint', text: T('ui.journalHint') }));
    const labels = h('div', { class: 'journal-labels' });
    for (const prompt of JOURNAL_PROMPTS) labels.append(h('span', { class: 'journal-label', text: prompt.chip || prompt.label }));
    todayBlock.append(labels);
    todayBlock.append(Button('Aaj ki entry likho', () => options.onWrite(today), { kind: 'primary' }));
  }
  surface.append(todayBlock);

  surface.append(h('div', { class: 'surface-head journal-history-head' }, h('h2', { class: 'surface-title', text: 'Earlier entries' }), h('span', { class: 'surface-aside', text: history.length ? String(history.length) : '' })));
  if (!history.length) {
    surface.append(EmptyState('Abhi ek bhi entry nahi. Pehli entry ek minute legi, aur phone par hi rahegi.'));
  } else {
    const list = h('div', { class: 'journal-list' });
    for (const entry of history) {
      const fields = entry.fields || {};
      const row = h('button', { class: 'journal-entry', type: 'button' });
      const left = h('span', { class: 'journal-entry-date' },
        h('span', { class: 'journal-entry-day', text: shortDate(entry.date) }),
        h('span', { class: 'journal-entry-wd', text: weekdayOf(entry.date) }));
      const mid = h('span', { class: 'journal-entry-main' });
      mid.append(h('span', { class: 'journal-entry-title', text: fields.best || (fields.improve || 'Sirf mood likha') }));
      const meta = [];
      if (fields.improve) meta.push(fields.improve);
      if (fields.tomorrow) meta.push('Kal: ' + fields.tomorrow);
      if (meta.length) mid.append(h('span', { class: 'journal-entry-meta', text: meta.join(' · ') }));
      row.append(left, mid);
      if (fields.mood || fields.emoji) row.append(h('span', { class: 'journal-entry-mood', text: moodLabel(fields.mood || fields.emoji) }));
      row.addEventListener('click', () => openEntry(ctx, entry, options.onWrite));
      list.append(row);
    }
    surface.append(list);
  }
  wide.append(surface);

  return wrap;
}

function openEntry(ctx, entry, onWrite) {
  const { app, T } = ctx;
  const fields = entry.fields || {};
  const body = h('div', { class: 'stack journal-read-sheet' });
  body.append(h('p', { class: 'journal-hint', text: longDate(entry.date) + (fields.mood || fields.emoji ? '  ·  ' + moodLabel(fields.mood || fields.emoji) : '') }));
  for (const prompt of JOURNAL_PROMPTS) {
    const value = fields[prompt.key];
    if (!value) continue;
    body.append(h('p', { class: 'journal-sheet-label', text: prompt.label }));
    body.append(h('p', { class: 'journal-sheet-text', text: value }));
  }
  if (!fields.best && !fields.improve && !fields.tomorrow) body.append(h('p', { class: 'muted', text: T('ui.moodOnly') }));
  const row = h('div', { class: 'row-flex' });
  row.append(Button('Band karo', () => { const dialog = document.querySelector('dialog.sheet'); if (dialog) dialog.close(); }, { kind: 'ghost' }));
  if (onWrite) {
    row.append(Button('Badlo', () => {
      const dialog = document.querySelector('dialog.sheet');
      if (dialog) { dialog.close(); dialog.remove(); }
      onWrite(entry.date);
    }, { kind: 'ghost' }));
  }
  row.append(Button('Delete karo', async () => {
    await app.deleteJournal(entry.date);
    const dialog = document.querySelector('dialog.sheet');
    if (dialog) dialog.close();
  }, { kind: 'ghost' }));
  body.append(row);
  Sheet(shortDate(entry.date), body);
}
