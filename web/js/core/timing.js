/**
 * When a tick happens, the clock knows something the plan does not.
 *
 * A tick says "done"; it does not say when. So the tick is recorded silently,
 * and one short flow - the same one question per screen as setup - asks only
 * what the clock cannot know: did it just happen, and if not, when did it
 * start and end. That answer is the only thing that teaches real durations.
 */

/** The planned start of a block, or null when it has none. */
export function plannedStart(block) {
  if (Number.isInteger(block && block.start)) return block.start;
  return null;
}

/** The planned end of a block, or null when it has none. */
export function plannedEnd(block) {
  if (Number.isInteger(block && block.end)) return block.end;
  if (Number.isInteger(block && block.start) && Number.isInteger(block && block.minutes)) {
    return block.start + block.minutes;
  }
  return null;
}

/** Minutes between two clock times, never a zero or a 14-hour block. */
export function durationFor(start, end) {
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  const raw = Math.round(end - start);
  if (raw < 5 || raw > 480) return null;
  return raw;
}

/**
 * The chips a step offers around a planned time: the time itself, and the two
 * slots after it - or, for a start, half an hour either side. Reading a clock
 * face is not the job here; tapping the nearest truth is.
 */
export function chipTimes(planned, role = 'end') {
  if (!Number.isInteger(planned)) return [];
  const offsets = role === 'start' ? [-30, 0, 30] : [0, 15, 45];
  const seen = new Set();
  const out = [];
  for (const offset of offsets) {
    const value = ((planned + offset) % 1440 + 1440) % 1440;
    if (seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}
