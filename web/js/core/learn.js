/**
 * What the app has actually learned about this person.
 *
 * No model, no network: the only evidence is what happened on their own days.
 * Each signal needs a minimum amount of it before it says anything, each
 * change is small and one step at a time, and nothing changes until the person
 * says yes. Every accepted change is kept so it can be read back or undone.
 */
import { addDays, daysBetween } from './time.js';

export const MIN_SAMPLES = 3;
export const LATE_MINUTES = 30;
export const LATE_OCCURRENCES = 5;
export const SKIP_LOOKBACK = 5;
export const SKIP_OCCURRENCES = 4;
export const COMPLETION_TO_GROW = 0.8;
export const MAX_STEP_MINUTES = 5;
export const MAX_STEP_SHARE = 0.25;
export const HABIT_MISS_WINDOW_DAYS = 14;
export const HABIT_MISS_LIMIT = 2;

/** Every block that happened, newest first, with the day it belonged to. */
export function blockHistory(days, today, lookbackDays = 28) {
  const from = addDays(today, -lookbackDays);
  const rows = [];
  for (const [date, day] of Object.entries(days || {})) {
    if (!day || !Array.isArray(day.blocks)) continue;
    if (date < from || date > today) continue;
    for (const block of day.blocks) {
      if (!block || !block.id) continue;
      rows.push({ date, block });
    }
  }
  return rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** Minutes a block was planned to take. */
function planned(block) {
  if (Number.isInteger(block.minutes)) return block.minutes;
  if (Number.isInteger(block.start) && Number.isInteger(block.end)) return block.end - block.start;
  return null;
}

/** How late the block actually started, in minutes (0 when it started on time). */
function lateBy(block) {
  if (!block.timer || !block.timer.startedAt || !Number.isInteger(block.start)) return null;
  const started = new Date(block.timer.startedAt);
  if (Number.isNaN(started.getTime())) return null;
  const startedMinutes = started.getHours() * 60 + started.getMinutes();
  return startedMinutes - block.start;
}

function median(values) {
  const list = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!list.length) return null;
  const mid = Math.floor(list.length / 2);
  return list.length % 2 ? list[mid] : Math.round((list[mid - 1] + list[mid]) / 2);
}

/**
 * The proposals this week's evidence supports.
 *
 * Each proposal is a question, not a change: the app has no authority over the
 * person's day until they answer it.
 */
export function learnProposals(input = {}) {
  const { days = {}, today, profile = {}, prefs = {}, habits = [] } = input;
  const history = blockHistory(days, today);
  const out = [];

  // Group the history by block id: the same block is the unit of learning.
  const byId = new Map();
  for (const row of history) {
    const key = row.block.id;
    if (!byId.has(key)) byId.set(key, []);
    byId.get(key).push(row);
  }

  for (const [id, rows] of byId) {
    const sample = rows[0].block;
    const label = sample.label || id;
    if (sample.kind === 'break' || sample.locked) continue;

    const done = rows.filter((r) => r.block.status === 'done').length;
    const skipped = rows.filter((r) => r.block.status === 'skipped').length;
    const late = rows.map((r) => lateBy(r.block)).filter((v) => v != null && v >= LATE_MINUTES);

    // 1. Late starts: the same block, five times, half an hour late.
    if (late.length >= LATE_OCCURRENCES && Number.isInteger(sample.start)) {
      const shift = Math.round(median(late) / 5) * 5;
      out.push({
        id: 'late-' + id,
        kind: 'shift-time',
        blockId: id,
        label,
        from: sample.start,
        to: Math.min(24 * 60 - (planned(sample) || 30), sample.start + shift),
        reason: 'late-starts',
        evidence: late.length + ' times ' + LATE_MINUTES + '+ min late',
      });
    }

    // 2. Skips: four of the last five.
    const recent = rows.slice(0, SKIP_LOOKBACK);
    if (recent.length >= SKIP_LOOKBACK && recent.filter((r) => r.block.status === 'skipped').length >= SKIP_OCCURRENCES) {
      const minutes = planned(sample) || 0;
      out.push({
        id: 'skip-' + id,
        kind: minutes > 30 ? 'shorter' : 'drop',
        blockId: id,
        label,
        from: minutes,
        to: minutes > 30 ? Math.max(15, minutes - stepFor(minutes)) : 0,
        reason: 'skipped-most-times',
        evidence: SKIP_OCCURRENCES + ' of the last ' + SKIP_LOOKBACK + ' skipped',
      });
      continue;
    }

    // 3. Completion: mostly done, so it can hold a little more.
    const judged = done + skipped;
    if (judged >= MIN_SAMPLES && done / judged >= COMPLETION_TO_GROW) {
      const minutes = planned(sample) || 0;
      if (minutes && minutes < 60) {
        out.push({
          id: 'grow-' + id,
          kind: 'longer',
          blockId: id,
          label,
          from: minutes,
          to: Math.min(60, minutes + stepFor(minutes)),
          reason: 'completed-consistently',
          evidence: Math.round((done / judged) * 100) + '% done',
        });
      }
    }

    // 4. Actual time against planned, median of three or more samples.
    const actuals = rows.map((r) => r.block.actualMinutes).filter((v) => Number.isFinite(v) && v > 0);
    if (actuals.length >= MIN_SAMPLES) {
      const typical = median(actuals);
      const minutes = planned(sample) || 0;
      if (minutes && typical && Math.abs(typical - minutes) >= 10) {
        const target = typical > minutes
          ? Math.min(60, minutes + stepFor(minutes))
          : Math.max(15, minutes - stepFor(minutes));
        if (target !== minutes) {
          out.push({
            id: 'actual-' + id,
            kind: target > minutes ? 'longer' : 'shorter',
            blockId: id,
            label,
            from: minutes,
            to: target,
            reason: 'real-time-differs',
            evidence: 'median ' + typical + ' min vs ' + minutes + ' planned',
          });
        }
      }
    }
  }

  // 5. Shape of the day: which half of it actually happens.
  const doneMorning = history.filter((r) => r.block.status === 'done' && Number.isInteger(r.block.start) && r.block.start < 14 * 60).length;
  const doneEvening = history.filter((r) => r.block.status === 'done' && Number.isInteger(r.block.start) && r.block.start >= 14 * 60).length;
  if (doneMorning + doneEvening >= 8 && Math.abs(doneMorning - doneEvening) >= 5) {
    out.push({
      id: 'shape-day',
      kind: 'day-shape',
      blockId: null,
      label: 'Heavy work',
      from: doneMorning > doneEvening ? 'evening' : 'morning',
      to: doneMorning > doneEvening ? 'morning' : 'evening',
      reason: 'day-shape',
      evidence: doneMorning + ' morning vs ' + doneEvening + ' evening',
    });
  }

  // 6. Day of week: one weekday where things keep slipping.
  const byWeekday = new Map();
  for (const row of history) {
    if (row.block.status !== 'skipped') continue;
    const day = new Date(row.date + 'T00:00:00').getDay();
    byWeekday.set(day, (byWeekday.get(day) || 0) + 1);
  }
  const worst = [...byWeekday.entries()].sort((a, b) => b[1] - a[1])[0];
  if (worst && worst[1] >= 3) {
    out.push({
      id: 'weekday-' + worst[0],
      kind: 'lighter-day',
      blockId: null,
      label: 'Weekday ' + worst[0],
      from: worst[1],
      to: worst[0],
      reason: 'skips-on-one-weekday',
      evidence: worst[1] + ' skips on that day',
    });
  }

  // 7. Habit load: a habit missed twice in a fortnight is too heavy.
  const from = addDays(today, -HABIT_MISS_WINDOW_DAYS);
  for (const habit of Array.isArray(habits) ? habits : []) {
    if (!habit || habit.archived) continue;
    const misses = (habit.history || []).filter((h) => h && h.date >= from && h.done === false).length;
    if (misses >= HABIT_MISS_LIMIT) {
      out.push({
        id: 'habit-' + (habit.id || habit.name),
        kind: 'habit-lower',
        blockId: habit.id || null,
        label: habit.name || habit.label || 'Habit',
        from: habit.minutes || habit.current || null,
        to: null,
        reason: 'habit-missed-twice',
        evidence: misses + ' misses in ' + HABIT_MISS_WINDOW_DAYS + ' days',
      });
    }
  }

  // 8. The plan starts later than it says, most days.
  const wake = profile.wake ? toMinutes(profile.wake) : null;
  const firstStarts = history
    .filter((r) => r.block.timer && r.block.timer.startedAt)
    .map((r) => new Date(r.block.timer.startedAt))
    .filter((d) => !Number.isNaN(d.getTime()))
    .map((d) => d.getHours() * 60 + d.getMinutes());
  if (wake != null && firstStarts.length >= LATE_OCCURRENCES) {
    const typical = median(firstStarts);
    if (typical != null && typical - wake >= LATE_MINUTES) {
      out.push({
        id: 'plan-start',
        kind: 'shift-start',
        blockId: null,
        label: 'Plan start',
        from: wake,
        to: Math.round(typical / 5) * 5,
        reason: 'always-starts-late',
        evidence: 'median first start ' + clock(typical) + ' vs ' + clock(wake),
      });
    }
  }

  return dedupePerBlock(out);
}

/** A step is small: five minutes, or a quarter of the block, whichever is less. */
export function stepFor(minutes) {
  const quarter = Math.round((minutes * MAX_STEP_SHARE) / 5) * 5;
  return Math.max(5, Math.min(MAX_STEP_MINUTES, quarter || MAX_STEP_MINUTES));
}

/** Real measured time beats a completion count, so it wins the block. */
const PRIORITY = { drop: 1, shorter: 1, longer: 4 };

function priorityOf(proposal) {
  if (proposal.reason === 'real-time-differs') return 2;
  if (proposal.kind === 'shift-time') return 3;
  return PRIORITY[proposal.kind] || 5;
}

/** One change per block at a time, the strongest signal first. */
function dedupePerBlock(proposals) {
  const seen = new Set();
  const out = [];
  // Moving the block already moves the start of the day: do not ask twice.
  const hasShift = proposals.some((p) => p.kind === 'shift-time');
  const ordered = proposals.slice().sort((a, b) => priorityOf(a) - priorityOf(b));
  for (const proposal of ordered) {
    if (hasShift && proposal.kind === 'shift-start') continue;
    const key = proposal.blockId || proposal.id;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(proposal);
  }
  return out;
}

/** The one line the person reads before anything changes. */
/**
 * The proposal's own name in the person's language. The engine's labels
 * ("Heavy work", "Weekday 3", "Plan start") are internal names; what the plan
 * and the lists show comes from the string table.
 */
export function proposalLabel(proposal, locale = 'en') {
  const kind = proposal && proposal.kind;
  const hi = locale === 'hi-Latn';
  if (kind === 'day-shape') return hi ? 'Bhaari kaam' : 'Heavy work';
  if (kind === 'lighter-day') {
    const day = Number(proposal.to);
    const names = hi
      ? ['Ravivar', 'Somvar', 'Mangalvar', 'Budhvar', 'Guruvar', 'Shukravar', 'Shanivar']
      : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return hi ? 'Halka din · ' + (names[day] || '') : 'Lighter ' + (names[day] || 'day');
  }
  if (kind === 'shift-start') return hi ? 'Plan ka start' : 'Plan start';
  return (proposal && (proposal.label || proposal.name)) || '';
}

export function proposalQuestion(proposal, locale) {
  const kind = proposal.kind;
  if (kind === 'longer' || kind === 'shorter') {
    return locale === 'hi-Latn'
      ? proposal.label + ' ' + proposal.from + ' se ' + proposal.to + ' min kar dun? Pichhle hafte tum ' + proposal.evidence + ' the.'
      : 'Set ' + proposal.label + ' to ' + proposal.to + ' minutes instead of ' + proposal.from + '? Last week: ' + proposal.evidence + '.';
  }
  if (kind === 'drop') {
    return locale === 'hi-Latn'
      ? proposal.label + ' hata dun? Pichhle hafte ' + proposal.evidence + '.'
      : 'Drop ' + proposal.label + '? Last week: ' + proposal.evidence + '.';
  }
  if (kind === 'shift-time') {
    return locale === 'hi-Latn'
      ? proposal.label + ' ko ' + clock(proposal.to) + ' pe shift kar dun? Tum ' + proposal.evidence + ' shuru karte ho.'
      : 'Move ' + proposal.label + ' to ' + clock(proposal.to) + '? You started it ' + proposal.evidence + '.';
  }
  if (kind === 'shift-start') {
    return locale === 'hi-Latn'
      ? 'Plan ka start ' + clock(proposal.to) + ' se rakhun? Tum ' + clock(proposal.from) + ' ke bajaye ' + clock(proposal.to) + ' pe shuru karte ho.'
      : 'Start the plan at ' + clock(proposal.to) + ' instead of ' + clock(proposal.from) + '? That is when you actually start.';
  }
  if (kind === 'day-shape') {
    return locale === 'hi-Latn'
      ? 'Bhaari kaam ' + (proposal.to === 'morning' ? 'subah' : 'shaam') + ' rakhun? Tumhara asli din wahi dikha raha hai.'
      : 'Put the heavy work in the ' + proposal.to + '? That is when your day actually happens.';
  }
  if (kind === 'lighter-day') {
    return locale === 'hi-Latn'
      ? 'Us din halka plan rakhun? Wahan sabse zyada block chhoot rahe hain.'
      : 'Keep that day lighter? It is where most blocks get skipped.';
  }
  return locale === 'hi-Latn'
    ? proposal.label + ' ka load ek step kam kar dun?'
    : 'Lower the load on ' + proposal.label + ' by one step?';
}

function toMinutes(clockText) {
  const [h, m] = String(clockText).split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

function clock(minutes) {
  const h = String(Math.floor(minutes / 60) % 24).padStart(2, '0');
  const m = String(minutes % 60).padStart(2, '0');
  return h + ':' + m;
}

/** What the person has already answered, so the same question is not asked twice. */
export function alreadyAnswered(proposal, log = []) {
  return (log || []).some((entry) => entry && entry.proposalId === proposal.id);
}

/** One change per block per week: the log carries the week key. */
export function weekKey(today) {
  const date = new Date(today + 'T00:00:00');
  const monday = addDays(today, -((date.getDay() + 6) % 7));
  return monday;
}

export function changedThisWeek(proposal, log = [], today) {
  const week = weekKey(today);
  return (log || []).some((entry) => entry && entry.blockId === proposal.blockId && entry.week === week);
}

export { daysBetween };
