/**
 * The habit library, per profile.
 *
 * One library, six parameter sets: the same habit means a different amount to a
 * student in exam week and to someone on a shop floor. These are starting
 * numbers, not limits, the person's own value always wins and the intensity
 * ladder moves from here.
 *
 * Every entry carries what the intensity rule needs:
 *   baseTarget     the number at step 5 (the library default for this profile)
 *   minViable      the amount that still counts as a done day, never moved
 *   minutesPerUnit how long one unit takes, so a target becomes a block
 */
import { HABIT_LIBRARY } from '../data/habits.js';
import { profileKey } from './intensity.js';

/** label -> per-profile numbers. Anything unlisted keeps the library default. */
const OVERRIDES = {
  student: {
    'habit-reading': { baseTarget: 20, minViable: 5, minutesPerUnit: 1.5 },
    'habit-recall': { baseTarget: 15, minViable: 5, minutesPerUnit: 1 },
    'habit-focus': { baseTarget: 60, minViable: 15, minutesPerUnit: 1 },
    'habit-coding': { baseTarget: 45, minViable: 10, minutesPerUnit: 1 },
    'habit-language': { baseTarget: 15, minViable: 3, minutesPerUnit: 1 },
    'habit-journal': { baseTarget: 3, minViable: 1, minutesPerUnit: 2 },
  },
  job: {
    'habit-reading': { baseTarget: 10, minViable: 3, minutesPerUnit: 1.5 },
    'habit-walking': { baseTarget: 30, minViable: 10, minutesPerUnit: 1 },
    'habit-mindfulness': { baseTarget: 10, minViable: 3, minutesPerUnit: 1 },
    'habit-focus': { baseTarget: 30, minViable: 10, minutesPerUnit: 1 },
    'habit-coding': { baseTarget: 30, minViable: 10, minutesPerUnit: 1 },
    'habit-screen-limit': { baseTarget: 90, minViable: 90, minutesPerUnit: null },
  },
  business: {
    'habit-reading': { baseTarget: 10, minViable: 3, minutesPerUnit: 1.5 },
    'habit-walking': { baseTarget: 20, minViable: 8, minutesPerUnit: 1 },
    'habit-plan': { baseTarget: 3, minViable: 1, minutesPerUnit: 5 },
    'habit-focus': { baseTarget: 30, minViable: 10, minutesPerUnit: 1 },
    'habit-observation': { baseTarget: 10, minViable: 3, minutesPerUnit: 1 },
  },
  home: {
    'habit-walking': { baseTarget: 20, minViable: 8, minutesPerUnit: 1 },
    'habit-mindfulness': { baseTarget: 5, minViable: 2, minutesPerUnit: 1 },
    'habit-journal': { baseTarget: 3, minViable: 1, minutesPerUnit: 2 },
    'habit-plan': { baseTarget: 3, minViable: 1, minutesPerUnit: 5 },
    'habit-reading': { baseTarget: 10, minViable: 3, minutesPerUnit: 1.5 },
  },
  mixed: {
    'habit-reading': { baseTarget: 15, minViable: 5, minutesPerUnit: 1.5 },
    'habit-focus': { baseTarget: 45, minViable: 15, minutesPerUnit: 1 },
    'habit-walking': { baseTarget: 30, minViable: 10, minutesPerUnit: 1 },
    'habit-journal': { baseTarget: 3, minViable: 1, minutesPerUnit: 2 },
  },
  custom: {},
};

/** A sensible floor when a profile says nothing: a fifth of the target. */
function defaultMinViable(baseTarget) {
  return Math.max(1, Math.round(Number(baseTarget || 1) / 5));
}

/**
 * The library for one profile, ready to be added as habits. `step` starts at 5
 * so the first target equals the base and nothing is inflated at creation.
 */
export function libraryFor(profile) {
  const key = typeof profile === 'string' ? profile : profileKey(profile && profile.roles);
  const overrides = OVERRIDES[key] || {};
  return HABIT_LIBRARY.map((entry) => {
    const override = overrides[entry.id] || {};
    const baseTarget = override.baseTarget ?? entry.target ?? entry.start ?? 1;
    const minutesPerUnit = override.minutesPerUnit !== undefined
      ? override.minutesPerUnit
      : (entry.minutesPerUnit ?? (/min/i.test(entry.unit) ? 1 : null));
    return {
      ...entry,
      baseTarget,
      target: baseTarget,
      minViable: override.minViable ?? defaultMinViable(baseTarget),
      minutesPerUnit,
      step: 5,
      profile: key,
    };
  });
}

/** Which profile a stored habit belongs to, for a re-read of its defaults. */
export function libraryEntryFor(habitId, profile) {
  return libraryFor(profile).find((entry) => entry.id === habitId) || null;
}
