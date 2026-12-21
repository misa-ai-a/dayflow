/**
 * Journal: a screen of its own, not a card. One question per step, large type,
 * a field that is comfortable to type in, and a calm finish. Entries are kept
 * by date and readable later.
 */
import { h } from './dom.js';
import { PageHeader, Button, Meter, EmptyState, Sheet } from './components.js';

export const JOURNAL_PROMPTS = [
  {
    key: 'best',
    label: 'Best moment',
    question: 'What was the best moment today?',
    hint: 'One minute of the day you would keep.',
    placeholder: 'Today, the good part was…',
  },
  {
    key: 'improve',
    label: 'One improvement',
    question: 'One thing you would change?',
    hint: 'One. Not a list.',
    placeholder: 'If I ran today again, I would…',
  },
  {
    key: 'tomorrow',
    label: 'Tomorrow',
    question: 'Tomorrow’s first thing?',
    hint: 'The first move, before the day gets loud.',
    placeholder: 'Tomorrow starts with…',
  },
];

/** Words, not emoji: they render the same on every device and read calmer. */
export const JOURNAL_MOODS = ['Rough', 'Low', 'Okay', 'Good', 'Great'];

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
  const { app, state } = ctx;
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
  const { app } = ctx;
  const draft = view.draft;
  const wrap = h('div', { class: 'journal-write' });
  const last = view.step === STEPS - 1;

  const top = h('div', { class: 'journal-top' });
  top.append(h('span', { class: 'journal-count', text: last ? 'Last one' : (view.step + 1) + ' of ' + STEPS }));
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
    body.append(h('p', { class: 'journal-eyebrow', text: 'How did today feel?' }));
    body.append(h('h1', { class: 'journal-q', text: 'First, the mood.' }));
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
    body.append(h('p', { class: 'journal-hint', text: 'One tap. No explanation needed.' }));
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
  if (view.step > 0) foot.append(Button('Back', () => { view.step -= 1; repaint(); }, { kind: 'ghost' }));
  else foot.append(Button('Close', onExit, { kind: 'ghost' }));
  foot.append(h('span', { class: 'spacer' }));
  if (view.step > 0 && !last) foot.append(Button('Skip', () => { view.step += 1; repaint(); }, { kind: 'ghost', small: true }));
  foot.append(Button(last ? 'Save entry' : 'Next', () => {
    if (last) save();
    else { view.step += 1; repaint(); }
  }, { kind: 'primary' }));
  wrap.append(foot);

  return wrap;
}

function renderRead(ctx, options) {
  const { app, state } = ctx;
  const { today } = options;
  const wrap = h('div', { class: 'stack' });
  const wide = h('div', { class: 'col-wide stack' });
  wrap.append(wide);

  const history = journalHistory(state);
  const todays = app.journalFor(today);
  wide.append(PageHeader('Journal', { kicker: longDate(today) }));

  const todayBlock = h('div', { class: 'journal-today' });
  todayBlock.append(h('p', { class: 'journal-eyebrow', text: 'Today' }));
  const hasToday = Boolean(todays && todays.fields && (todays.fields.best || todays.fields.improve || todays.fields.tomorrow || todays.fields.mood));
  if (hasToday) {
    const fields = todays.fields;
    if (fields.mood || fields.emoji) todayBlock.append(h('p', { class: 'journal-mood-line', text: fields.mood || fields.emoji }));
    if (fields.best) todayBlock.append(h('p', { class: 'journal-read', text: fields.best }));
    if (fields.improve) todayBlock.append(h('p', { class: 'journal-read muted', text: fields.improve }));
    if (fields.tomorrow) todayBlock.append(h('p', { class: 'journal-read muted', text: 'Tomorrow: ' + fields.tomorrow }));
    const row = h('div', { class: 'row-flex' });
    row.append(Button('Edit today', () => options.onWrite(today), { small: true, kind: 'ghost' }));
    row.append(Button('Open entry', () => openEntry(ctx, todays), { small: true, kind: 'ghost' }));
    todayBlock.append(row);
  } else {
    todayBlock.append(h('h1', { class: 'journal-prompt', text: 'One minute. Three questions.' }));
    todayBlock.append(h('p', { class: 'journal-hint', text: 'Best moment, one improvement, tomorrow’s first thing. That is the whole entry.' }));
    const labels = h('div', { class: 'journal-labels' });
    for (const prompt of JOURNAL_PROMPTS) labels.append(h('span', { class: 'journal-label', text: prompt.label }));
    todayBlock.append(labels);
    todayBlock.append(Button('Write today’s entry', () => options.onWrite(today), { kind: 'primary' }));
  }
  wide.append(todayBlock);

  wide.append(h('div', { class: 'surface-head journal-history-head' }, h('h2', { class: 'surface-title', text: 'Earlier' }), h('span', { class: 'surface-aside', text: history.length ? String(history.length) : '' })));
  if (!history.length) {
    wide.append(EmptyState('Nothing here yet. The first entry takes a minute, and it stays on this device.'));
  } else {
    const list = h('div', { class: 'journal-list' });
    for (const entry of history) {
      const fields = entry.fields || {};
      const row = h('button', { class: 'journal-entry', type: 'button' });
      const left = h('span', { class: 'journal-entry-date' },
        h('span', { class: 'journal-entry-day', text: shortDate(entry.date) }),
        h('span', { class: 'journal-entry-wd', text: weekdayOf(entry.date) }));
      const mid = h('span', { class: 'journal-entry-main' });
      mid.append(h('span', { class: 'journal-entry-title', text: fields.best || 'Entry' }));
      const meta = [];
      if (fields.improve) meta.push(fields.improve);
      if (fields.tomorrow) meta.push('Next: ' + fields.tomorrow);
      if (meta.length) mid.append(h('span', { class: 'journal-entry-meta', text: meta.join(' · ') }));
      row.append(left, mid);
      if (fields.mood || fields.emoji) row.append(h('span', { class: 'journal-entry-mood', text: fields.mood || fields.emoji }));
      row.addEventListener('click', () => openEntry(ctx, entry));
      list.append(row);
    }
    wide.append(list);
  }

  return wrap;
}

function openEntry(ctx, entry) {
  const { app } = ctx;
  const fields = entry.fields || {};
  const body = h('div', { class: 'stack journal-read-sheet' });
  body.append(h('p', { class: 'journal-hint', text: longDate(entry.date) + (fields.mood || fields.emoji ? '  ·  ' + (fields.mood || fields.emoji) : '') }));
  for (const prompt of JOURNAL_PROMPTS) {
    const value = fields[prompt.key];
    if (!value) continue;
    body.append(h('p', { class: 'journal-sheet-label', text: prompt.label }));
    body.append(h('p', { class: 'journal-sheet-text', text: value }));
  }
  if (!fields.best && !fields.improve && !fields.tomorrow) body.append(h('p', { class: 'muted', text: 'Only a mood was saved for this day.' }));
  const row = h('div', { class: 'row-flex' });
  row.append(Button('Close', () => { const dialog = document.querySelector('dialog.sheet'); if (dialog) dialog.close(); }, { kind: 'ghost' }));
  row.append(Button('Delete', async () => {
    await app.deleteJournal(entry.date);
    const dialog = document.querySelector('dialog.sheet');
    if (dialog) dialog.close();
  }, { kind: 'ghost' }));
  body.append(row);
  Sheet(shortDate(entry.date), body);
}
