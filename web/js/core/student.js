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
import { addDays, daysBetween, parseClock, formatClock } from './time.js';
import { subjectPlan, rotationForDay, examLabelFor, mockForWeek, backlogSlot } from './examplan.js';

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
  // Classes belong to the school day. The preset's old 12:15 start put a
  // student's three classes in the afternoon and pushed them into the evening
  // whenever the app was opened late.
  const classStart = opts.classStart || '08:00';
  const subjects = Array.isArray(opts.subjects) && opts.subjects.length ? opts.subjects : ['Physics', 'Chemistry', 'Maths', 'Biology'];
  const tasks = [];
  // Breakfast is a meal like the other two: it holds its half hour.
  tasks.push({ id: 'breakfast', label: 'Breakfast', kind: 'meal', minutes: 25, order: 6, notBefore: '07:30' });
  // Coaching runs on its own days at its own time. It is a fixed block, and the
  // subject sits right after it: same-day recall is the only thing that keeps a
  // two-hour class from evaporating by evening.
  const coaching = opts.coaching && Array.isArray(opts.coaching.days) && opts.coaching.days.length ? opts.coaching : null;
  let coachingToday = false;
  if (coaching) {
    const weekday = new Date(opts.date + 'T00:00:00').getDay();
    // Stored days are Mon=1 .. Sun=7; Date uses Sun=0 .. Sat=6.
    const todayIndex = weekday === 0 ? 7 : weekday;
    if (coaching.days.includes(todayIndex)) {
      coachingToday = true;
      const subject = subjects[0];
      const startMin = clockToMinutes(coaching.start || '18:00');
      const endMin = clockToMinutes(coaching.end || '20:00');
      const minutes = Math.max(30, endMin - startMin);
      tasks.push({
        id: 'coaching',
        label: 'Coaching - ' + subject,
        kind: 'class',
        minutes,
        order: 5,
        notBefore: coaching.start || '18:00',
        subject,
        topic: subject + ' coaching',
        tags: ['fixed-coaching'],
      });
      tasks.push({
        id: 'coaching-recall',
        label: 'Recall - ' + subject,
        kind: 'recall',
        minutes: 5,
        microMinutes: 3,
        priority: 5,
        order: 5.1,
        notBefore: coaching.end || '20:00',
        subject,
      });
      tasks.push({
        id: 'coaching-dpp',
        label: 'DPP - ' + subject,
        kind: 'dpp',
        minutes: 25,
        microMinutes: 10,
        priority: 5,
        order: 5.2,
        notBefore: coaching.end || '20:00',
        subject,
      });
    }
  }

  const effectiveCount = coachingToday ? 0 : count;
  if (effectiveCount === 0) {
    // No recorded classes: a self-study day, not an empty one. Nothing here
    // names a subject the person never gave.
    // A day in the order a day actually happens: movement when you get up,
    // the hardest work while the morning is still quiet, meals at meal times,
    // lighter reading in the afternoon, wind-down before bed. Anchors are
    // notBefore, so a late start simply drops what no longer fits.
    const study = [
      { id: 'self-move', label: 'Walk or stretch', kind: 'movement', minutes: 15, microMinutes: 5, order: 10, tags: [] },
      { id: 'self-revision', label: 'Revision', kind: 'recall', minutes: 25, microMinutes: 15, order: 100, splittable: false, minChunk: 15, tags: [] },
      // Study is spread across the day, not stacked at wake: one sitting in the
      // morning, one before lunch, one in the afternoon. A short break falls
      // between them because each block has its own anchor.
      { id: 'self-study-1', label: 'Study', kind: 'study', minutes: 40, microMinutes: 40, order: 200, splittable: false, notBefore: '07:40', tags: [] },
      { id: 'self-study-2', label: 'Study', kind: 'study', minutes: 40, microMinutes: 40, order: 300, splittable: false, notBefore: '09:05', tags: [] },
      { id: 'self-study-3', label: 'Study', kind: 'study', minutes: 40, microMinutes: 40, order: 320, splittable: false, notBefore: '11:05', tags: [] },
      { id: 'self-lunch', label: 'Lunch', kind: 'meal', minutes: 40, order: 250, notBefore: '12:45' },
      { id: 'self-study-4', label: 'Study', kind: 'study', minutes: 40, microMinutes: 40, order: 350, splittable: false, notBefore: '14:10', tags: [] },
      { id: 'self-reading', label: 'Reading', kind: 'optional', minutes: 20, microMinutes: 15, order: 400, splittable: true, minChunk: 15, notBefore: '16:00', tags: ['optional'] },
      { id: 'self-light', label: 'Light revision', kind: 'optional', minutes: 25, microMinutes: 15, order: 420, splittable: false, minChunk: 15, notBefore: '17:30', tags: ['optional'] },
      { id: 'self-dinner', label: 'Dinner', kind: 'meal', minutes: 40, order: 450, notBefore: '19:45' },
    ];
    for (const task of study) tasks.push(task);
    applyHabits(tasks, opts.habits);
    applyExams(tasks, opts);
    applyCoachingEvening(tasks, coaching);
    return { tasks, variant: variantFor(0), heavy: false, overflow: false, breaks: [] };
  }

  const breaks = [];
  for (let i = 1; i <= effectiveCount; i += 1) {
    const subject = subjects[(i - 1) % subjects.length];
    const base = i * 100;
    tasks.push({
      id: 'class-' + i,
      label: 'Class ' + i + ' - ' + subject,
      kind: 'class',
      minutes: classMinutes,
      order: base,
      // Each class has its own hour: three classes sharing 08:00 is three
      // classes in the same slot, which is what a late open used to show.
      notBefore: formatClock(parseClock(classStart) + (i - 1) * classMinutes),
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
      // Same tier as the class it follows, so the pair never splits: recall
      // lands right after its own class, before the next one starts.
      priority: 30,
      order: base + 0.1,
      deps: ['class-' + i],
      subject,
      topic: subject + ' recording ' + i,
    });
    // One class, one follow-up. A recall and a DPP behind every class turned the
    // evening into four five-minute scraps stacked at 21:00, which reads as
    // clutter and is not what anyone does at that hour.
    if (i === effectiveCount) {
      tasks.push({
        id: 'dpp-' + i,
        label: 'DPP - ' + subject,
        kind: 'dpp',
        minutes: dpp,
        microMinutes: 10,
        priority: 30,
        order: base + 0.2,
        deps: ['class-' + i],
        subject,
      });
    }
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
      microMinutes: 15,
      order: 950,
      droppableOnHeavy: true,
      tags: ['optional', 'game'],
    });
  }
  // Habits belong on the day, not in a separate list: a habit with a slot is a
  // small block in the part of the day it belongs to.
  const habits = Array.isArray(opts.habits) ? opts.habits.filter((hb) => hb && hb.label) : [];
  for (const habit of habits) {
    const minutes = Math.max(2, Math.min(30, Number(habit.minutes) || 5));
    const evening = habit.slot === 'evening';
    tasks.push({
      id: 'habit-' + (habit.id || habit.label),
      label: habit.label,
      kind: 'habit',
      minutes,
      microMinutes: minutes,
      order: evening ? 1500 : 12,
      notBefore: evening ? (habit.notBefore || '21:00') : (habit.notBefore || '07:30'),
      habitId: habit.id || null,
      tags: ['habit'],
    });
  }

  const heavy = effectiveCount >= 4;
  // A class day is not only classes: the afternoon and the evening still have
  // study in them, so the day is not left with a four-hour hole.
  if (count > 0) {
    tasks.push(
      // The morning before school is study time too, not an empty page.
      { id: 'self-study-am1', label: 'Study', kind: 'study', minutes: 40, microMinutes: 40, order: 20, splittable: false, notBefore: '07:40', tags: [] },
      { id: 'self-study-am2', label: 'Study', kind: 'study', minutes: 40, microMinutes: 40, order: 30, splittable: false, notBefore: '08:40', tags: [] },
      { id: 'self-study-am3', label: 'Study', kind: 'study', minutes: 40, microMinutes: 40, order: 50, splittable: false, notBefore: '10:10', tags: [] },
      { id: 'self-reading-am', label: 'Reading', kind: 'optional', minutes: 20, microMinutes: 15, order: 60, splittable: true, minChunk: 15, notBefore: '11:20', tags: ['optional'] },
      { id: 'self-study-pm', label: 'Study', kind: 'study', minutes: 40, microMinutes: 40, order: 400, splittable: false, notBefore: '16:30', tags: [] },
      { id: 'self-revision-pm', label: 'Revision', kind: 'recall', minutes: 25, microMinutes: 15, order: 420, splittable: false, minChunk: 15, notBefore: '17:20', tags: [] },
      { id: 'self-study-eve', label: 'Study', kind: 'study', minutes: 40, microMinutes: 40, order: 440, splittable: false, notBefore: '18:10', tags: [] },
      // Dinner belongs to the evening the same way lunch belongs to noon.
      { id: 'class-dinner', label: 'Dinner', kind: 'meal', minutes: 40, order: 450, notBefore: '19:45', tags: [] },
    );
  }
  // Several exams at once: the day's study sittings are subject sittings, each
  // one tagged with the exam it serves, heaviest subject first thing.
  const exams = Array.isArray(opts.exams) ? opts.exams.filter(Boolean) : [];
  const plan = exams.length ? subjectPlan(exams, opts.date) : [];
  const rotation = plan.length ? rotationForDay(plan, opts.date) : null;
  if (rotation && rotation.heavy.length) {
    const order = [rotation.heavy[0], rotation.heavy[1] || rotation.heavy[0], rotation.heavy[0],
      rotation.light[0] || rotation.heavy[1] || rotation.heavy[0], rotation.heavy[1] || rotation.heavy[0]];
    const sittings = ['self-study-am1', 'self-study-am2', 'self-study-am3', 'self-study-pm', 'self-study-eve'];
    for (let i = 0; i < sittings.length; i += 1) {
      const task = tasks.find((t) => t.id === sittings[i]);
      const entry = order[i];
      if (!task || !entry) continue;
      task.subject = entry.subject;
      task.exam = entry.exams[0] ? entry.exams[0].key : null;
      task.label = examLabelFor(entry.subject, entry);
    }
    const weekday = new Date(opts.date + 'T00:00:00').getDay();
    const mock = mockForWeek(exams, opts.date);
    if (mock && weekday === mock.dayOfWeek) tasks.push(mock);
    const backlog = backlogSlot();
    if (weekday === backlog.dayOfWeek) tasks.push(backlog);
  }

  applyHabits(tasks, opts.habits);
  applyExams(tasks, opts);
  applyCoachingEvening(tasks, coaching);
  return { tasks, variant: variantFor(effectiveCount), heavy, overflow: effectiveCount >= 5, breaks };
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

function clockToMinutes(text) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(text || ''));
  if (!match) return 0;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * A coaching day keeps its evening. Dinner and the other evening blocks move
 * after the class instead of fighting it for the same half hour.
 */
function applyCoachingEvening(tasks, coaching) {
  const coachingTask = tasks.find((t) => t.id === 'coaching');
  if (!coachingTask || !coaching) return;
  const endClock = clockToMinutes(coachingTask.notBefore || '18:00') + coachingTask.minutes;
  const hh = String(Math.floor((endClock + 10) / 60) % 24).padStart(2, '0');
  const mm = String((endClock + 10) % 60).padStart(2, '0');
  for (const task of tasks) {
    if (task.id === 'coaching' || task.id === 'coaching-recall' || task.id === 'coaching-dpp') continue;
    const startMin = clockToMinutes(task.notBefore || '00:00');
    if (startMin >= 16 * 60 && startMin < endClock + 10) task.notBefore = hh + ':' + mm;
  }
  const dinner = tasks.find((t) => t.kind === 'meal' && /dinner/i.test(t.label || ''));
  if (dinner && clockToMinutes(dinner.notBefore || '19:45') < endClock + 10) dinner.notBefore = hh + ':' + mm;
}

/** Habits with a slot become small blocks on the day they belong to. */
function applyHabits(tasks, habits) {
  for (const habit of Array.isArray(habits) ? habits : []) {
    if (!habit || !habit.label) continue;
    const minutes = Math.max(2, Math.min(30, Number(habit.minutes) || 5));
    const evening = habit.slot === 'evening';
    tasks.push({
      id: 'habit-' + (habit.id || habit.label),
      label: habit.label,
      kind: 'habit',
      minutes,
      microMinutes: minutes,
      order: evening ? 1500 : 12,
      notBefore: evening ? (habit.notBefore || '21:00') : (habit.notBefore || '07:30'),
      habitId: habit.id || null,
      tags: ['habit'],
    });
  }
}

/** Every exam the student named decides the sittings, the mock and the backlog. */
function applyExams(tasks, opts) {
  const exams = Array.isArray(opts.exams) ? opts.exams.filter(Boolean) : [];
  const plan = exams.length ? subjectPlan(exams, opts.date) : [];
  const rotation = plan.length ? rotationForDay(plan, opts.date) : null;
  if (!rotation || !rotation.heavy.length) return;
  const order = [rotation.heavy[0], rotation.heavy[1] || rotation.heavy[0], rotation.heavy[0],
    rotation.light[0] || rotation.heavy[1] || rotation.heavy[0], rotation.heavy[1] || rotation.heavy[0]];
  const ids = ['self-study-am1', 'self-study-am2', 'self-study-am3', 'self-study-pm', 'self-study-eve',
    'self-study-1', 'self-study-2', 'self-study-3', 'self-study-4'];
  let picked = 0;
  for (const id of ids) {
    const task = tasks.find((t) => t.id === id);
    if (!task) continue;
    const entry = order[picked % order.length];
    picked += 1;
    if (!entry) continue;
    task.subject = entry.subject;
    task.exam = entry.exams[0] ? entry.exams[0].key : null;
    task.label = examLabelFor(entry.subject, entry);
  }
  const weekday = new Date(opts.date + 'T00:00:00').getDay();
  const mock = mockForWeek(exams, opts.date);
  if (mock && weekday === mock.dayOfWeek) tasks.push(mock);
  const backlog = backlogSlot();
  if (weekday === backlog.dayOfWeek) tasks.push(backlog);
}
