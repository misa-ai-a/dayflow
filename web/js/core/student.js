/**
 * Student preset (data/student.json): Maharashtra Board + MHT-CET, recorded
 * classes after 12:00, DPP and recall after each class, revision spaced at
 * 1/3/7 days from the day a topic was actually learned.
 *
 * The builder returns an ordered task list for planDay(). Order encodes the
 * documented sequence: class -> recall -> DPP -> (lunch after the first group)
 * -> next class. planDay() then places it around fixed commitments.
 */
import { STUDENT_PRESET } from '../data/student.js';
import { addDays, daysBetween } from './time.js';

export const REVISION_OFFSETS = [1, 3, 7];

export const CLASS_VARIANTS = Object.freeze({
  0: { key: '0', label: 'Off / optional revision', load: 'light' },
  1: { key: '1', label: 'Light', load: 'light' },
  2: { key: '2', label: 'Extra learning', load: 'normal' },
  3: { key: '3', label: 'Balanced', load: 'normal' },
  4: { key: '4', label: 'Essential only', load: 'heavy' },
  '5+': { key: '5+', label: 'Capacity check and negotiate overflow', load: 'overflow' },
});

export function variantFor(classCount) {
  if (classCount >= 5) return CLASS_VARIANTS['5+'];
  return CLASS_VARIANTS[String(classCount)] || CLASS_VARIANTS[0];
}

/**
 * Build the student day.
 * @param {object} opts
 * @param {string} opts.date           local date key
 * @param {number} opts.classCount     0..5+ recorded classes
 * @param {string} [opts.classStart]   earliest recorded start (default preset 12:15)
 * @param {number} [opts.classMinutes] default 120
 * @param {boolean}[opts.heavy]        four or more classes
 * @param {string[]}[opts.subjects]
 * @param {boolean}[opts.includeGames] optional challenge (dropped on heavy days)
 */
export function buildStudentDay(opts = {}) {
  const preset = opts.preset || STUDENT_PRESET;
  const count = Math.max(0, Math.min(6, Number(opts.classCount) || 0));
  const classMinutes = opts.classMinutes || preset.classMinutes || 120;
  const recall = opts.recall || preset.recall || 5;
  const dpp = opts.dpp || preset.dpp || 25;
  const classStart = opts.classStart || preset.recordedEarliest || '12:15';
  const subjects = Array.isArray(opts.subjects) && opts.subjects.length ? opts.subjects : ['Physics', 'Chemistry', 'Maths', 'Biology'];
  const tasks = [];

  if (count === 0) {
    // No recorded classes: a self-study day, not an empty one. Nothing here
    // names a subject the person never gave.
    // A day in the order a day actually happens: movement when you get up,
    // the hardest work while the morning is still quiet, meals at meal times,
    // lighter reading in the afternoon, wind-down before bed. Anchors are
    // notBefore, so a late start simply drops what no longer fits.
    const study = [
      { id: 'self-move', label: 'Walk or stretch', kind: 'movement', minutes: 15, microMinutes: 5, order: 10, tags: [] },
      { id: 'self-revision', label: 'Revision', kind: 'recall', minutes: 20, microMinutes: 10, order: 100, splittable: true, minChunk: 10, tags: [] },
      // Study is spread across the day, not stacked at wake: one sitting in the
      // morning, one before lunch, one in the afternoon. A short break falls
      // between them because each block has its own anchor.
      { id: 'self-study-1', label: 'Study', kind: 'study', minutes: 40, microMinutes: 40, order: 200, splittable: false, notBefore: '07:40', tags: [] },
      { id: 'self-study-2', label: 'Study', kind: 'study', minutes: 40, microMinutes: 40, order: 300, splittable: false, notBefore: '09:05', tags: [] },
      { id: 'self-study-3', label: 'Study', kind: 'study', minutes: 40, microMinutes: 40, order: 320, splittable: false, notBefore: '11:05', tags: [] },
      { id: 'self-lunch', label: 'Lunch', kind: 'meal', minutes: 40, order: 250, notBefore: '12:45' },
      { id: 'self-study-4', label: 'Study', kind: 'study', minutes: 40, microMinutes: 40, order: 350, splittable: false, notBefore: '14:10', tags: [] },
      { id: 'self-reading', label: 'Reading', kind: 'optional', minutes: 20, microMinutes: 10, order: 400, splittable: true, minChunk: 10, notBefore: '16:00', tags: ['optional'] },
      { id: 'self-light', label: 'Light revision', kind: 'optional', minutes: 25, microMinutes: 10, order: 420, splittable: true, minChunk: 10, notBefore: '17:30', tags: ['optional'] },
      { id: 'self-dinner', label: 'Dinner', kind: 'meal', minutes: 40, order: 450, notBefore: '19:45' },
    ];
    for (const task of study) tasks.push(task);
    return { tasks, variant: variantFor(0), heavy: false, overflow: false, breaks: [] };
  }

  const breaks = [];
  for (let i = 1; i <= count; i += 1) {
    const subject = subjects[(i - 1) % subjects.length];
    const base = i * 100;
    tasks.push({
      id: 'class-' + i,
      label: 'Class ' + i + ' - ' + subject,
      kind: 'class',
      minutes: classMinutes,
      order: base,
      notBefore: classStart,
      subject,
      topic: subject + ' recording ' + i,
      tags: ['fixed-recording'],
    });
    // A 5-minute break inside the recording keeps occupancy honest: the block
    // still occupies its full length, the break is a reminder, not a gap.
    if (classMinutes >= 45) {
      breaks.push({ taskId: 'class-' + i, atMinutes: 50, minutes: 5, label: 'Stand up and look away for 5 minutes' });
    }
    tasks.push({
      id: 'recall-' + i,
      label: 'Recall - ' + subject,
      kind: 'recall',
      minutes: recall,
      microMinutes: 3,
      order: base + 1,
      deps: ['class-' + i],
      subject,
      topic: subject + ' recording ' + i,
    });
    tasks.push({
      id: 'dpp-' + i,
      label: 'DPP - ' + subject,
      kind: 'dpp',
      minutes: dpp,
      microMinutes: 10,
      order: base + 2,
      deps: ['class-' + i],
      subject,
    });
    if (i === 1) {
      tasks.push({
        id: 'lunch',
        label: 'Lunch',
        kind: 'meal',
        minutes: 45,
        order: base + 3,
        notBefore: '13:00',
      });
    }
  }

  tasks.push({
    id: 'movement',
    label: 'Walk or stretch',
    kind: 'movement',
    minutes: 15,
    microMinutes: 5,
    order: 900,
    splittable: true,
    minChunk: 5,
    tags: ['movement'],
  });
  if (opts.includeGames !== false) {
    tasks.push({
      id: 'optional-challenge',
      label: 'Puzzles or chess (optional)',
      kind: 'optional',
      minutes: 25,
      microMinutes: 10,
      order: 950,
      droppableOnHeavy: true,
      tags: ['optional', 'game'],
    });
  }
  const heavy = count >= 4;
  return { tasks, variant: variantFor(count), heavy, overflow: count >= 5, breaks };
}

/**
 * Revision plan for learned topics: 1, 3 and 7 local days after the learning
 * date, de-duplicated by topic + date. Never rewrites history.
 */
export function scheduleRevisions(topics) {
  const out = [];
  const seen = new Set();
  for (const topic of topics) {
    if (!topic || !topic.topic || !topic.learnedOn) continue;
    for (const offset of REVISION_OFFSETS) {
      const date = addDays(topic.learnedOn, offset);
      const key = topic.topic + '|' + date;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        id: 'rev-' + topic.topic.replace(/\s+/g, '-') + '-' + date,
        topic: topic.topic,
        subject: topic.subject || null,
        date,
        offsetDays: offset,
        minutes: offset === 7 ? 15 : 10,
      });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.topic < b.topic ? -1 : 1));
}

/** Revisions due on a date, given topics actually learned (not planned). */
export function revisionsDueOn(topics, date) {
  return scheduleRevisions(topics).filter((r) => r.date === date);
}

/** Feasibility check used by the UI before it shows a plan: returns a report. */
export function capacityReport(classCount, windowMinutes, opts = {}) {
  const classMinutes = opts.classMinutes || 120;
  const recall = opts.recall || 5;
  const dpp = opts.dpp || 25;
  const needed = classCount * (classMinutes + recall + dpp) + (classCount > 1 ? 45 : 0);
  return {
    neededMinutes: needed,
    windowMinutes,
    feasible: needed <= windowMinutes,
    overflowMinutes: Math.max(0, needed - windowMinutes),
    message: needed <= windowMinutes
      ? null
      : classCount + ' recorded classes plus recall and DPP need ' + needed + ' minutes; the window has ' + windowMinutes + '. Nothing is compressed - move a class or open a second window.',
  };
}

export function daysUntil(dateA, dateB) {
  return daysBetween(dateA, dateB);
}
