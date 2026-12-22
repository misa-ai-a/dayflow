/** Multi-exam study planning: one preparation per subject, weighted by date. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXAMS, examWeight, subjectPlan, rotationForDay, examCountdowns, examsFromProfile,
  mockForWeek, backlogSlot, MAX_HEAVY_SUBJECTS, BOARD_WINDOW_DAYS,
} from '../web/js/core/examplan.js';
import { buildStudentDay } from '../web/js/core/student.js';

const TODAY = '2026-12-22';

test('exams: a subject two exams share is prepared once', () => {
  const plan = subjectPlan([
    { key: 'jee-main', date: '2027-01-20' },
    { key: 'board', date: '2027-03-01' },
  ], TODAY);
  const physics = plan.filter((p) => p.subject === 'Physics');
  assert.equal(physics.length, 1);
  assert.equal(physics[0].exams.length, 2);
  // The strongest exam it serves sets the weight, not the sum of both.
  assert.equal(physics[0].weight, Math.max(...physics[0].exams.map((e) => e.weight)));
});

test('exams: the nearest exam weighs more, a far one keeps a floor', () => {
  const near = examWeight({ key: 'jee-main', date: '2027-01-05' }, TODAY);
  const far = examWeight({ key: 'neet', date: '2027-11-01' }, TODAY);
  assert.ok(near > far);
  assert.ok(far > 0, 'a far exam never disappears');
});

test('exams: a board exam inside the last four weeks jumps the queue', () => {
  const board = examWeight({ key: 'board', date: '2027-01-10' }, TODAY);
  const jee = examWeight({ key: 'jee-main', date: '2027-01-10' }, TODAY);
  assert.ok(board > jee);
  assert.equal(BOARD_WINDOW_DAYS, 28);
});

test('exams: a passed exam contributes nothing', () => {
  assert.equal(examWeight({ key: 'jee-main', date: '2026-12-01' }, TODAY), 0);
  const plan = subjectPlan([{ key: 'jee-main', date: '2026-12-01' }], TODAY);
  assert.equal(plan.length, 0);
});

test('exams: a day never picks more than two heavy subjects', () => {
  const plan = subjectPlan([
    { key: 'jee-main', date: '2027-01-20' },
    { key: 'neet', date: '2027-02-10' },
    { key: 'board', date: '2027-03-01' },
  ], TODAY);
  const rotation = rotationForDay(plan, TODAY);
  assert.ok(rotation.heavy.length <= MAX_HEAVY_SUBJECTS);
});

test('exams: countdown lists nearest first and drops what has passed', () => {
  const list = examCountdowns([
    { key: 'neet', date: '2027-05-03' },
    { key: 'jee-main', date: '2027-01-20' },
    { key: 'board', date: '2026-12-01' },
  ], TODAY);
  assert.deepEqual(list.map((e) => e.key), ['jee-main', 'neet']);
});

test('exams: a single old exam still reads as one exam', () => {
  const list = examsFromProfile({ goalDetail: { examDate: '2027-01-20', studyFocus: 'jee-main' } });
  assert.equal(list.length, 1);
  assert.equal(list[0].key, 'jee-main');
});

test('exams: the weekly mock and the backlog slot exist once a week', () => {
  const mock = mockForWeek([{ key: 'jee-main', date: '2027-01-20' }], TODAY);
  assert.ok(mock);
  assert.match(mock.label, /JEE Main/);
  const backlog = backlogSlot();
  assert.equal(backlog.kind, 'revision');
  assert.ok(backlog.dayOfWeek >= 0 && backlog.dayOfWeek <= 6);
});

test('exams: study sittings carry the subject and the exam they serve', () => {
  const built = buildStudentDay({
    date: TODAY,
    classCount: 2,
    exams: [{ key: 'jee-main', date: '2027-01-20' }, { key: 'board', date: '2027-03-01' }],
  });
  const study = built.tasks.filter((t) => t.kind === 'study');
  assert.ok(study.length >= 3);
  for (const task of study) {
    assert.ok(task.subject, 'every sitting names a subject');
    assert.ok(task.exam, 'every sitting names the exam it is for');
    assert.match(task.label, / - /);
  }
  assert.ok(EXAMS.length >= 6);
});

test('exams: no sitting is longer than an hour', () => {
  const built = buildStudentDay({ date: TODAY, classCount: 0, exams: [{ key: 'jee-main', date: '2027-01-20' }] });
  for (const task of built.tasks.filter((t) => t.kind === 'study' || t.kind === 'practice')) {
    assert.ok(task.minutes <= 60, task.label + ' is ' + task.minutes + ' minutes');
  }
});
