/**
 * What kind of task is this?
 *
 * A task added by hand is not all the same thing: practice runs long, revision
 * runs short, rest is fixed. The type is guessed from the name so the person
 * does not have to think about it, and shown as chips so they can correct the
 * guess with one tap. The guess is never the last word: the chips are.
 */

export const TASK_TYPES = Object.freeze([
  { key: 'practice', label: 'Abhyas', enLabel: 'Practice', kind: 'practice', study: true },
  { key: 'revision', label: 'Dohrana', enLabel: 'Revision', kind: 'revision', study: true },
  { key: 'study', label: 'Padhna', enLabel: 'Study', kind: 'study', study: true },
  { key: 'exercise', label: 'Exercise', enLabel: 'Exercise', kind: 'movement', study: false },
  { key: 'work', label: 'Kaam', enLabel: 'Work', kind: 'focus', study: false },
  { key: 'chore', label: 'Ghar ka kaam', enLabel: 'Chores', kind: 'essential', study: false },
  { key: 'creative', label: 'Creative', enLabel: 'Creative', kind: 'focus', study: false },
  { key: 'rest', label: 'Aaram', enLabel: 'Rest', kind: 'rest', study: false },
]);

export const DEFAULT_TYPE = 'work';

const RULES = [
  { key: 'practice', re: /\b(practice|practise|mock|test|paper|dpp|questions?|problems?|solve|numericals?|pyq)\b/i },
  { key: 'revision', re: /\b(revision|revise|recall|flash ?cards?|notes? review|dohra)\b/i },
  { key: 'study', re: /\b(study|padh|padhai|read|reading|chapter|lecture|learn|notes?|concept)\b/i },
  { key: 'exercise', re: /\b(walk|run|gym|exercise|workout|yoga|stretch|cycle|swim|sport|cricket|football)\b/i },
  { key: 'chore', re: /\b(clean|wash|dishes|laundry|groceries|grocery|cook|kitchen|tidy|ghar)\b/i },
  { key: 'creative', re: /\b(draw|design|write|writing|sketch|music|edit|video|paint|build|code)\b/i },
  { key: 'rest', re: /\b(rest|nap|sleep|break|relax|breathe|meditate|lie down)\b/i },
];

/** The type a name most likely means. Falls back to work, never to nothing. */
export function inferType(name) {
  const text = String(name || '');
  for (const rule of RULES) if (rule.re.test(text)) return rule.key;
  return DEFAULT_TYPE;
}

export function typeMeta(key) {
  return TASK_TYPES.find((t) => t.key === key) || TASK_TYPES.find((t) => t.key === DEFAULT_TYPE);
}

/** The plan kind a type becomes, so the day treats it like the rest. */
export function kindForType(key) {
  return typeMeta(key).kind;
}

/** Only these count toward the study total and the capacity ramp. */
export function isStudyType(key) {
  return typeMeta(key).study === true;
}

export function typeLabel(key, locale) {
  const meta = typeMeta(key);
  return (locale === 'hi-Latn' || locale === 'hi') ? meta.label : meta.enLabel;
}

/**
 * The length a type expects, used when a new task has no length of its own.
 * Practice is the long one, revision the short one, rest is fixed.
 */
export function typicalMinutes(key) {
  switch (typeMeta(key).key) {
    case 'practice': return 45;
    case 'revision': return 20;
    case 'study': return 40;
    case 'exercise': return 30;
    case 'chore': return 20;
    case 'creative': return 40;
    case 'rest': return 15;
    default: return 30;
  }
}
