/**
 * Multi-exam study planning.
 *
 * A student rarely has one exam. Class 11 has board exams and JEE; class 12
 * adds NEET or CUET; a dropper year has two attempts of the same entrance.
 * The job here is to turn a list of exams (each with its own date and its own
 * subjects) into a subject rotation the day builder can place, without
 * double-counting a subject two exams share and without letting a far exam
 * die completely.
 *
 * Everything is a pure function of (exams, date) so the engine stays testable
 * and the plan is the same on every device.
 */
import { daysBetween } from './time.js';

export const EXAMS = Object.freeze([
  { key: 'jee-main', label: 'JEE Main', family: 'jee', subjects: ['Physics', 'Chemistry', 'Maths'] },
  { key: 'jee-adv', label: 'JEE Advanced', family: 'jee', subjects: ['Physics', 'Chemistry', 'Maths'] },
  { key: 'neet', label: 'NEET', family: 'neet', subjects: ['Physics', 'Chemistry', 'Biology'] },
  { key: 'cuet', label: 'CUET', family: 'cuet', subjects: ['General Test', 'Domain subject'] },
  { key: 'nda', label: 'NDA', family: 'nda', subjects: ['Maths', 'General Ability'] },
  { key: 'clat', label: 'CLAT', family: 'clat', subjects: ['English', 'Current Affairs', 'Logical Reasoning', 'Legal Reasoning'] },
  { key: 'cet', label: 'State CET', family: 'cet', subjects: ['Physics', 'Chemistry', 'Maths', 'Biology'] },
  { key: 'board', label: 'Board exam', family: 'board', subjects: ['Physics', 'Chemistry', 'Maths', 'Biology'] },
]);

export const CLASS_LEVELS = Object.freeze([
  { key: '9', label: 'Class 9' },
  { key: '10', label: 'Class 10' },
  { key: '11', label: 'Class 11' },
  { key: '12', label: 'Class 12' },
  { key: 'drop', label: 'Drop year' },
  { key: 'college', label: 'College' },
]);

export const BOARDS = Object.freeze([
  { key: 'cbse', label: 'CBSE' },
  { key: 'icse', label: 'ICSE' },
  { key: 'state', label: 'State board' },
  { key: 'other', label: 'Other' },
]);

// A board exam inside this window owns the calendar: the student cannot afford
// to lose those marks, and the entrance exam only has to be kept warm.
export const BOARD_WINDOW_DAYS = 28;
// The floor a far exam keeps: it never disappears from the week.
export const FAR_EXAM_FLOOR = 0.18;
// Two heavy subjects a day. More than that is a plan nobody follows.
export const MAX_HEAVY_SUBJECTS = 2;

export function examMeta(key) {
  return EXAMS.find((e) => e.key === key) || null;
}

export function daysLeft(exam, today) {
  if (!exam || !exam.date || !today) return null;
  return daysBetween(today, exam.date);
}

/**
 * How much of today's study an exam deserves.
 *
 * Nearest exam gets the most, a far exam keeps a floor so it still gets its
 * weekly revision slot, and a board exam inside the last four weeks jumps the
 * queue. A past exam contributes nothing.
 */
export function examWeight(exam, today) {
  const left = daysLeft(exam, today);
  if (left == null || left < 0) return 0;
  const meta = examMeta(exam.key);
  const base = Math.max(FAR_EXAM_FLOOR, Math.min(1, 1 - left / 180));
  if (meta && meta.family === 'board' && left <= BOARD_WINDOW_DAYS) return 1.5;
  return base;
}

/**
 * Merge every exam's subjects into one list, one entry per subject.
 *
 * Physics is one preparation whether it is asked by JEE Main, JEE Advanced or
 * the board paper. The subject appears once and carries every exam it serves;
 * its weight is the strongest exam it serves, not the sum, so a student with
 * three exams sharing Physics does not get three Physics blocks.
 */
export function subjectPlan(exams, today) {
  const list = Array.isArray(exams) ? exams.filter(Boolean) : [];
  const bySubject = new Map();
  for (const exam of list) {
    const meta = examMeta(exam.key);
    if (!meta) continue;
    const weight = examWeight(exam, today);
    if (!weight) continue;
    for (const subject of meta.subjects) {
      const entry = bySubject.get(subject) || { subject, exams: [], weight: 0, boardPriority: false };
      entry.exams.push({ key: exam.key, label: meta.label, date: exam.date, weight });
      if (weight > entry.weight) entry.weight = weight;
      if (meta.family === 'board' && (daysLeft(exam, today) || 999) <= BOARD_WINDOW_DAYS) entry.boardPriority = true;
      bySubject.set(subject, entry);
    }
  }
  return Array.from(bySubject.values())
    .map((entry) => ({ ...entry, exams: entry.exams.sort((a, b) => b.weight - a.weight) }))
    .sort((a, b) => b.weight - a.weight || a.subject.localeCompare(b.subject));
}

/**
 * Which subjects today actually studies.
 *
 * Rotation, not repetition: the same heavy subject never leads two days in a
 * row, and no more than MAX_HEAVY_SUBJECTS heavy subjects are picked. A board
 * priority subject takes the morning slot while the window is open.
 */
export function rotationForDay(plan, date, opts = {}) {
  const heavyMax = opts.maxHeavy || MAX_HEAVY_SUBJECTS;
  if (!plan || !plan.length) return { heavy: [], light: [] };
  const index = dayIndex(date);
  const priority = plan.filter((p) => p.boardPriority);
  const rest = plan.filter((p) => !p.boardPriority);
  const pool = priority.length ? [...priority, ...rest] : plan;
  const heavy = [];
  for (let i = 0; i < pool.length && heavy.length < heavyMax; i += 1) {
    heavy.push(pool[(index + i) % pool.length]);
  }
  const heavyNames = new Set(heavy.map((h) => h.subject));
  const light = plan.filter((p) => !heavyNames.has(p.subject)).slice(0, 1);
  return { heavy, light };
}

function dayIndex(date) {
  const d = new Date(date + 'T00:00:00');
  return Number.isNaN(d.getTime()) ? 0 : d.getDay();
}

/** The exam label a block belongs to, for the "which exam is this for" line. */
export function examTag(entry) {
  if (!entry || !entry.exams || !entry.exams.length) return '';
  return entry.exams[0].label;
}

export function examLabelFor(subject, entry) {
  const tag = examTag(entry);
  return tag ? subject + ' - ' + tag : subject;
}

/**
 * One mock a week, for the exam that matters most right now. It is placed in
 * the evening of the day the student is least likely to have class.
 */
export function mockForWeek(exams, today, opts = {}) {
  const list = (Array.isArray(exams) ? exams : []).filter((e) => {
    const left = daysLeft(e, today);
    return left != null && left >= 0;
  });
  if (!list.length) return null;
  const ranked = list.slice().sort((a, b) => examWeight(b, today) - examWeight(a, today));
  const target = ranked[0];
  const meta = examMeta(target.key);
  const minutes = opts.minutes || 60;
  return {
    id: 'mock-week',
    label: meta ? 'Mock - ' + meta.label : 'Mock test',
    kind: 'practice',
    minutes,
    order: 700,
    notBefore: opts.notBefore || '17:00',
    tags: ['mock'],
    exam: target.key,
    dayOfWeek: opts.dayOfWeek == null ? 0 : opts.dayOfWeek,
  };
}

/** A weekly slot that exists only to clear what piled up. */
export function backlogSlot(opts = {}) {
  return {
    id: 'backlog',
    label: 'Backlog',
    kind: 'revision',
    minutes: opts.minutes || 30,
    order: 720,
    notBefore: opts.notBefore || '18:30',
    tags: ['backlog'],
    dayOfWeek: opts.dayOfWeek == null ? 6 : opts.dayOfWeek,
  };
}

/** Countdown lines for the home screen: nearest first, past exams dropped. */
export function examCountdowns(exams, today) {
  return (Array.isArray(exams) ? exams : [])
    .map((exam) => {
      const meta = examMeta(exam.key);
      const left = daysLeft(exam, today);
      if (!meta || left == null || left < 0) return null;
      return { key: exam.key, label: meta.label, date: exam.date, daysLeft: left };
    })
    .filter(Boolean)
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

/** Read the profile's exam list in one shape, tolerating the old single exam. */
export function examsFromProfile(profile) {
  const detail = (profile && profile.goalDetail) || {};
  if (Array.isArray(detail.exams) && detail.exams.length) {
    return detail.exams.filter((e) => e && e.key && e.date);
  }
  if (detail.examDate && detail.studyFocus) {
    return [{ key: detail.studyFocus, date: detail.examDate }];
  }
  return [];
}
