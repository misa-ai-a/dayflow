/**
 * The few questions a day is worth.
 *
 * A plan app can ask anything; a person will answer three things and then stop
 * reading. So the day has a budget - three asks, six taps - and every ask has a
 * window, a cooldown and an expiry. Outside its window a question is noise, and
 * a question already answered today is asked again tomorrow, not now.
 */

export const ASKS_PER_DAY = 3;
export const TAPS_PER_DAY = 6;
export const COOLDOWN_MINUTES = 90;

/** Each ask: when it belongs, what it costs, and what it is for. */
export const ASK_KINDS = Object.freeze([
  {
    key: 'plan',
    // The day has no plan: this is the only question that matters in the morning.
    window: ['05:00', '12:00'],
    taps: 2,
    priority: 10,
    needs: 'no-plan',
  },
  {
    key: 'wake',
    window: ['05:00', '11:00'],
    taps: 1,
    priority: 20,
    needs: 'unconfirmed-wake',
  },
  {
    key: 'energy',
    window: ['11:00', '16:00'],
    taps: 1,
    priority: 30,
    needs: 'always',
  },
  {
    key: 'close',
    window: ['19:00', '23:30'],
    taps: 2,
    priority: 40,
    needs: 'day-open',
  },
]);

export function askMeta(key) {
  return ASK_KINDS.find((ask) => ask.key === key) || null;
}

export function toMinutes(text) {
  const [h, m] = String(text || '0:0').split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

/** Where the budget stands today. A new day starts with a full budget. */
export function askBudget(prefs = {}, date) {
  const stored = prefs.asks || {};
  if (stored.date !== date) return { date, asks: 0, taps: 0, lastAt: null, answers: [] };
  return {
    date,
    asks: Number(stored.asks) || 0,
    taps: Number(stored.taps) || 0,
    lastAt: stored.lastAt || null,
    answers: Array.isArray(stored.answers) ? stored.answers : [],
  };
}

export function budgetLeft(budget) {
  return {
    asks: Math.max(0, ASKS_PER_DAY - budget.asks),
    taps: Math.max(0, TAPS_PER_DAY - budget.taps),
  };
}

function withinWindow(ask, minutes) {
  const [from, to] = ask.window.map(toMinutes);
  return minutes >= from && minutes < to;
}

function minutesUntilClose(ask, minutes) {
  const [, to] = ask.window.map(toMinutes);
  return Math.max(0, to - minutes);
}

/**
 * The one question to show now, or null.
 *
 * Order: budget, then cooldown, then the ask's own window, then what the day
 * actually needs. The result carries its expiry so the card can leave on its
 * own instead of sitting there all day.
 */
export function nextAsk(input = {}) {
  const { now = 0, date, day = {}, profile = {}, prefs = {}, mode = 'normal' } = input;
  const budget = askBudget(prefs, date);
  const left = budgetLeft(budget);
  if (left.asks <= 0 || left.taps <= 0) return null;

  // A busy day is not a day for questions. Recovery and travel keep only the
  // ones that change something.
  const allowed = mode === 'off' ? [] : mode === 'recovery' || mode === 'travel' ? ['plan', 'close'] : null;

  if (budget.lastAt) {
    const last = new Date(budget.lastAt);
    if (!Number.isNaN(last.getTime())) {
      const since = (now - (last.getHours() * 60 + last.getMinutes() + (now < last.getHours() * 60 + last.getMinutes() ? 1440 : 0)));
      if (since >= 0 && since < COOLDOWN_MINUTES) return null;
    }
  }

  const answered = new Set(budget.answers.map((a) => a.kind));
  const blocks = Array.isArray(day.blocks) ? day.blocks : [];
  const hasPlan = blocks.some((b) => b.kind !== 'break');

  for (const ask of ASK_KINDS.slice().sort((a, b) => a.priority - b.priority)) {
    if (allowed && !allowed.includes(ask.key)) continue;
    if (answered.has(ask.key)) continue;
    if (ask.taps > left.taps) continue;
    if (!withinWindow(ask, now)) continue;
    if (ask.needs === 'no-plan' && hasPlan) continue;
    if (ask.needs === 'day-open' && !hasPlan) continue;
    if (ask.needs === 'unconfirmed-wake' && profile.wakeConfirmedFor === date) continue;
    return {
      ...ask,
      expiresInMinutes: minutesUntilClose(ask, now),
      budgetLeft: left,
    };
  }
  return null;
}

/** What the ask says, in the app's language. */
export function askQuestion(ask, locale) {
  const hi = locale === 'hi-Latn';
  switch (ask && ask.key) {
    case 'plan':
      return hi ? 'Aaj ka plan bana lein? Do tap.' : 'Build today\'s plan? Two taps.';
    case 'wake':
      return hi ? 'Aaj kis waqt utha? Ek tap.' : 'When did you wake today? One tap.';
    case 'energy':
      return hi ? 'Abhi energy kaisi hai? Ek tap.' : 'How is your energy right now? One tap.';
    case 'close':
      return hi ? 'Din kaisa gaya? Do tap, phir band.' : 'How did the day go? Two taps, then it closes.';
    default:
      return '';
  }
}

/** Record an answer: taps spent, the ask marked answered, cooldown started. */
export function recordAnswer(budget, ask, value, nowIso) {
  const taps = Math.min(ask.taps, budgetLeft(budget).taps);
  return {
    date: budget.date,
    asks: budget.asks + 1,
    taps: budget.taps + taps,
    lastAt: nowIso,
    answers: budget.answers.concat([{ kind: ask.key, value: value == null ? null : value, at: nowIso }]),
  };
}

/** The asks a fresh day will bring, in the order they arrive. */
export function daySchedule(locale) {
  return ASK_KINDS.slice()
    .sort((a, b) => a.priority - b.priority)
    .map((ask) => ({ key: ask.key, from: ask.window[0], to: ask.window[1], question: askQuestion(ask, locale) }));
}
