/**
 * What the app is for. Asked once, on first open, one question per screen.
 *
 * The answers are not decoration: they decide which block leads Home under the
 * hero, which habits a fresh install starts with, which goals exist to weight,
 * and what the first plan adds on top of the role template.
 */

export const INTENT_VERSION = 1;

export const GOALS = [
  { key: 'study', label: 'Padhai', line: 'Classes, recall, revision ka time.' },
  { key: 'focus', label: 'Dhyan', line: 'Lambe block, jo beech me toote nahi.' },
  { key: 'habits', label: 'Aadat', line: 'Roz ke chhote kadam, jo tik jaayein.' },
  { key: 'fitness', label: 'Fitness', line: 'Din me movement aur aaram.' },
  { key: 'sleep', label: 'Neend', line: 'Sone ka time pakka, shaant wind-down.' },
  { key: 'everything', label: 'Sab kuch', line: 'Thoda sab kuch, aur din decide karega.' },
];

export const STUDY_FOCUS = [
  { key: 'school', label: 'School ya board', goal: 'School' },
  { key: 'entrance', label: 'Entrance exam', goal: 'Entrance exam' },
  { key: 'college', label: 'College', goal: 'College' },
  { key: 'self', label: 'Khud padhna', goal: 'Khud padhai' },
];

const GOAL_KEYS = GOALS.map((g) => g.key);
const FOCUS_KEYS = STUDY_FOCUS.map((f) => f.key);

/** Keep only known answers, in canonical order, with no duplicates. */
export function normalizeIntent(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const picked = Array.isArray(source.goals) ? source.goals : [];
  const goals = GOAL_KEYS.filter((key) => picked.includes(key));
  const studyFocus = FOCUS_KEYS.includes(source.studyFocus) ? source.studyFocus : null;
  return {
    version: INTENT_VERSION,
    goals,
    studyFocus: goals.includes('study') ? studyFocus : null,
    setAt: typeof source.setAt === 'string' ? source.setAt : null,
  };
}

export function isEmptyIntent(intent) {
  return normalizeIntent(intent).goals.length === 0;
}

/** The first real goal: what leads the screen under the hero. */
export function primaryGoal(intent) {
  const goals = normalizeIntent(intent).goals.filter((g) => g !== 'everything');
  return goals.length ? goals[0] : null;
}

/** Order of the blocks under the hero. The hero itself always comes first. */
export function homeOrder(intent) {
  const primary = primaryGoal(intent);
  if (primary === 'habits') return ['goal', 'checkin', 'priorities'];
  if (primary) return ['goal', 'priorities', 'checkin'];
  return ['priorities', 'checkin'];
}

const HABIT_SETS = {
  study: ['Recall', 'Reading', 'Focus', 'Plan'],
  focus: ['Focus', 'Mindfulness', 'Screen limit'],
  habits: ['Reading', 'Walking', 'Mindfulness', 'Journal'],
  fitness: ['Walking', 'Plan', 'Journal'],
  sleep: ['Journal', 'Screen limit', 'Mindfulness'],
  everything: ['Reading', 'Walking', 'Recall'],
};

/** The habits a fresh install starts with, for the goals that were picked. */
export function suggestedHabits(intent) {
  const goals = normalizeIntent(intent).goals;
  if (!goals.length) return ['Reading', 'Walking', 'Recall'];
  const out = [];
  for (const goal of goals) {
    for (const label of HABIT_SETS[goal] || []) if (!out.includes(label)) out.push(label);
  }
  return out.slice(0, 4);
}

const SEEDS = {
  study: { id: 'intent-recall', label: 'Recall', kind: 'optional', minutes: 20, microMinutes: 10, order: 120, splittable: true, minChunk: 10 },
  focus: { id: 'intent-focus', label: 'Gehra kaam', kind: 'essential', minutes: 45, microMinutes: 25, order: 110, splittable: true, minChunk: 25 },
  habits: { id: 'intent-reps', label: 'Daily reps', kind: 'optional', minutes: 15, microMinutes: 5, order: 300 },
  fitness: { id: 'intent-train', label: 'Training', kind: 'movement', minutes: 30, microMinutes: 10, order: 910, splittable: true, minChunk: 10 },
  sleep: { id: 'intent-winddown', label: 'Wind down', kind: 'optional', minutes: 30, order: 980, notBefore: '21:00' },
};

/** Extra tasks the first plan gets, on top of the role template. */
export function planSeeds(intent) {
  return normalizeIntent(intent).goals.map((g) => SEEDS[g]).filter(Boolean).map((seed) => ({ ...seed }));
}

/** Named goals the intent creates, so Settings has something to weight. */
export function goalTitles(intent) {
  const normal = normalizeIntent(intent);
  const out = [];
  for (const key of normal.goals) {
    if (key === 'everything') continue;
    if (key === 'study') {
      const focus = STUDY_FOCUS.find((f) => f.key === normal.studyFocus);
      out.push(focus ? focus.goal : 'Padhai');
      continue;
    }
    const def = GOALS.find((g) => g.key === key);
    if (def) out.push(def.label);
  }
  return out;
}

/** Plain-language lines for the confirm screen and for Settings. */
export function describeIntent(intent) {
  const normal = normalizeIntent(intent);
  const primary = primaryGoal(normal);
  const lead = primary ? GOALS.find((g) => g.key === primary) : null;
  const head = lead ? lead.label + ' screen pe lead karega, next action ke neeche.' : 'Next action lead karega, baaki din ke hisaab se.';
  const habits = suggestedHabits(normal);
  const seeds = planSeeds(normal).map((seed) => seed.label);
  return {
    head,
    habits: habits.length ? 'Shuruaat ' + habits.join(', ') + ' se.' : 'Jab tak chuno nahi, koi aadat add nahi hoti.',
    plan: seeds.length ? 'Pehla plan ' + seeds.join(', ') + ' jodta hai.' : 'Pehla plan sirf tumhare role se banta hai.',
  };
}

/** How much the person wants in a day. It changes how many blocks are placed. */
export const EFFORT = [
  { key: 'light', label: 'Halka', line: 'Do-teen block. Khuli jagah zyada.' },
  { key: 'balanced', label: 'Santulit', line: 'Normal din, breaks ke saath.' },
  { key: 'intense', label: 'Tez', line: 'Template ka sab kuch, theek se bhara.' },
];

const EFFORT_KEYS = EFFORT.map((e) => e.key);
const EFFORT_CAP = { light: 2, balanced: 3, intense: 9 };

export function normalizeEffort(value) {
  return EFFORT_KEYS.includes(value) ? value : 'balanced';
}

export function effortLabel(value) {
  const found = EFFORT.find((e) => e.key === normalizeEffort(value));
  return found ? found.label : 'Balanced';
}

/**
 * Effort is not decoration: it keeps or drops the lower-priority blocks the
 * role template offers, so Light and Intense are visibly different days.
 */
export function filterByEffort(tasks, effort) {
  const list = Array.isArray(tasks) ? tasks : [];
  const mode = normalizeEffort(effort);
  if (mode === 'light') {
    // A light day keeps what the day needs and drops the optional extras.
    return list.filter((task) => {
      const tags = Array.isArray(task.tags) ? task.tags : [];
      return task.kind !== 'optional' && !tags.includes('optional');
    });
  }
  return list;
}
