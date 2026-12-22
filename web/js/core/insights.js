/**
 * Local discovery (prompt 17). Energy samples are optional, two to three taps a
 * day for 7-10 days. A peak window is only proposed when at least two samples
 * exist on at least two distinct dates in the same two-hour bin. Counts are
 * always shown; causation is never claimed.
 */
export const BIN_MINUTES = 120;
export const MIN_SAMPLES = 2;
export const MIN_DATES = 2;
export const COOLDOWN_DAYS = 7;

export function binOf(minutes) {
  return Math.floor(((minutes % 1440) + 1440) % 1440 / BIN_MINUTES);
}

export function binLabel(bin) {
  const start = bin * BIN_MINUTES;
  const pad = (n) => String(n).padStart(2, '0');
  return pad(Math.floor(start / 60)) + ':' + pad(start % 60);
}

/** @param {Array<{date:string,minutes:number,energy:number}>} samples */
export function energyPeak(samples) {
  const rows = (samples || []).filter((s) => s && Number.isFinite(s.energy) && Number.isFinite(s.minutes) && s.date);
  if (!rows.length) return { peak: null, reason: 'no-samples', bins: [] };
  const bins = new Map();
  for (const row of rows) {
    const bin = binOf(row.minutes);
    if (!bins.has(bin)) bins.set(bin, { bin, label: binLabel(bin), samples: 0, total: 0, dates: new Set() });
    const entry = bins.get(bin);
    entry.samples += 1;
    entry.total += row.energy;
    entry.dates.add(row.date);
  }
  const list = Array.from(bins.values()).map((b) => ({
    bin: b.bin,
    label: b.label,
    samples: b.samples,
    dates: b.dates.size,
    average: Math.round((b.total / b.samples) * 10) / 10,
  })).sort((a, b) => b.average - a.average || b.samples - a.samples);

  const eligible = list.filter((b) => b.samples >= MIN_SAMPLES && b.dates >= MIN_DATES);
  if (!eligible.length) {
    return {
      peak: null,
      reason: 'sparse',
      bins: list,
      note: 'Not enough repeated samples on different days yet. Keep the taps going for a few more days.',
    };
  }
  const top = eligible[0];
  const runnerUp = eligible[1] || null;
  const margin = runnerUp ? Math.round((top.average - runnerUp.average) * 10) / 10 : null;
  const confidence = top.samples >= 4 && top.dates >= 3 ? 'moderate' : 'low';
  return {
    peak: {
      bin: top.bin,
      label: top.label,
      average: top.average,
      samples: top.samples,
      dates: top.dates,
      confidence,
      margin,
    },
    reason: margin != null && margin < 1 ? 'conflicting' : null,
    bins: list,
    note: 'This is an association in your own notes (' + top.samples + ' samples on ' + top.dates + ' days), not a cause. Confidence: ' + confidence + '.',
  };
}

/**
 * Repeated skips -> suggest move / shrink / pause / remove.
 * @param {Array<{date:string,taskKey:string,status:string}>} events
 */
export function repeatedSkips(events, options = {}) {
  const threshold = options.threshold || 3;
  const windowDays = options.windowDays || 14;
  const byTask = new Map();
  for (const e of events || []) {
    if (!e || !e.taskKey) continue;
    if (!byTask.has(e.taskKey)) byTask.set(e.taskKey, { taskKey: e.taskKey, skipped: 0, done: 0, dates: [] });
    const row = byTask.get(e.taskKey);
    if (e.status === 'skipped') {
      row.skipped += 1;
      row.dates.push(e.date);
    } else if (e.status === 'done') row.done += 1;
  }
  const out = [];
  for (const row of byTask.values()) {
    if (row.skipped < threshold) continue;
    if (row.done >= row.skipped) continue;
    out.push({
      id: 'skip-' + row.taskKey,
      taskKey: row.taskKey,
      skipped: row.skipped,
      done: row.done,
      windowDays,
      options: ['move', 'shrink', 'pause', 'remove'],
      text: 'Skipped ' + row.skipped + ' times in the last ' + windowDays + ' days. Move it, make it smaller, pause it, or remove it?',
      textKey: 'insights.skippedTimes',
      textVars: { n: row.skipped, days: windowDays },
      ruleVersion: '1.0.0',
    });
  }
  return out.sort((a, b) => b.skipped - a.skipped || (a.taskKey < b.taskKey ? -1 : 1));
}

/** Ignored suggestions stay quiet for a cooldown. */
export function isQuiet(suggestionId, decisions, today, cooldownDays = COOLDOWN_DAYS) {
  const last = (decisions || []).filter((d) => d.id === suggestionId && d.decision === 'ignored').pop();
  if (!last) return false;
  const diff = (new Date(today) - new Date(last.at)) / 86400000;
  return diff < cooldownDays;
}

/** Record an accept / edit / ignore decision with evidence. */
export function decide(suggestion, decision, options = {}) {
  if (!['accepted', 'edited', 'ignored', 'undone'].includes(decision)) throw new Error('Unknown decision: ' + decision);
  return {
    id: suggestion.id,
    decision,
    reason: suggestion.text || suggestion.reason || '',
    previousValue: options.previousValue ?? null,
    proposedValue: options.proposedValue ?? suggestion.action ?? null,
    acceptedAt: decision === 'accepted' ? options.at || new Date().toISOString() : null,
    at: options.at || new Date().toISOString(),
    ruleVersion: '1.0.0',
  };
}
