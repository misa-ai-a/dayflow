/**
 * Goal weighting (prompt 11). Integer minutes via largest remainders over
 * *flexible* minutes only. Stable ties: larger weight first, then id.
 */
export const DEFAULT_WEIGHTS = Object.freeze([70, 20, 10]);

export function defaultWeights(count) {
  if (count <= 0) return [];
  if (count === 1) return [100];
  if (count === 2) return [70, 30];
  if (count === 3) return DEFAULT_WEIGHTS.slice();
  return Array.from({ length: count }, () => Math.round(100 / count));
}

/**
 * @param {Array<{id:string,title:string,weight?:number,state?:string}>} goals active goals (1..3)
 * @param {number} availableMinutes flexible minutes only (never protected time)
 */
export function allocate(goals, availableMinutes) {
  const active = (goals || []).filter((g) => g && (!g.state || g.state === 'active'));
  if (!active.length) return { allocations: [], availableMinutes: 0, remainderMinutes: 0, reason: 'no-active-goals' };
  if (!Number.isFinite(availableMinutes) || availableMinutes <= 0) {
    return {
      allocations: active.map((g) => ({ id: g.id, title: g.title, weight: g.weight ?? null, minutes: 0, share: 0 })),
      availableMinutes: 0,
      remainderMinutes: 0,
      reason: 'no-capacity',
    };
  }
  const total = Math.floor(availableMinutes);
  const weights = active.map((g, i) => (Number.isFinite(g.weight) && g.weight >= 0 ? g.weight : defaultWeights(active.length)[i]));
  const sum = weights.reduce((a, b) => a + b, 0);
  const normalised = sum > 0 ? weights : active.map(() => 1);
  const normalisedSum = normalised.reduce((a, b) => a + b, 0);

  const rows = active.map((g, i) => {
    const exact = (normalised[i] / normalisedSum) * total;
    const floor = Math.floor(exact);
    return { id: g.id, title: g.title, weight: normalised[i], minutes: floor, fraction: exact - floor, exact };
  });
  let left = total - rows.reduce((sum2, r) => sum2 + r.minutes, 0);
  const order = rows.slice().sort((a, b) => {
    if (b.fraction !== a.fraction) return b.fraction - a.fraction;
    if (b.weight !== a.weight) return b.weight - a.weight;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  let index = 0;
  while (left > 0 && order.length) {
    order[index % order.length].minutes += 1;
    left -= 1;
    index += 1;
  }
  const allocations = rows.map((r) => ({
    id: r.id,
    title: r.title,
    weight: r.weight,
    minutes: r.minutes,
    share: total > 0 ? Math.round((r.minutes / total) * 1000) / 1000 : 0,
  }));
  const allocated = allocations.reduce((s, a) => s + a.minutes, 0);
  return {
    allocations,
    availableMinutes: total,
    remainderMinutes: total - allocated,
    reason: null,
    explanation: 'Only flexible minutes were shared; sleep, meals, classes and other fixed time were not touched.',
  };
}

/** Manual override: user-specified minutes win, remainder redistributed or dropped. */
export function override(allocations, goalId, minutes) {
  const target = Math.round(minutes);
  if (!Number.isFinite(target) || target < 0) throw new Error('Minutes must be 0 or more');
  const total = allocations.reduce((s, a) => s + a.minutes, 0);
  const others = allocations.filter((a) => a.id !== goalId);
  const remaining = Math.max(0, total - target);
  const otherTotal = others.reduce((s, a) => s + a.minutes, 0);
  const next = allocations.map((a) => {
    if (a.id === goalId) return { ...a, minutes: target, share: total ? target / total : 0 };
    const share = otherTotal > 0 ? a.minutes / otherTotal : 1 / Math.max(1, others.length);
    return { ...a, minutes: Math.floor(remaining * share) };
  });
  const drift = total - next.reduce((s, a) => s + a.minutes, 0);
  if (drift > 0 && next.length) next[0].minutes += drift;
  return next;
}
