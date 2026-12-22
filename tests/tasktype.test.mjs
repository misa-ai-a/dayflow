/** Task type: guessed from the name, correctable with one tap. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { inferType, kindForType, isStudyType, typicalMinutes, TASK_TYPES, DEFAULT_TYPE, typeLabel } from '../web/js/core/tasktype.js';

test('type: the name is enough for the common cases', () => {
  assert.equal(inferType('JEE mock paper'), 'practice');
  assert.equal(inferType('Revise Physics notes'), 'revision');
  assert.equal(inferType('Read chapter 4'), 'study');
  assert.equal(inferType('Morning walk'), 'exercise');
  assert.equal(inferType('Wash the dishes'), 'chore');
  assert.equal(inferType('Design the poster'), 'creative');
  assert.equal(inferType('Short nap'), 'rest');
  assert.equal(inferType('Call the plumber'), DEFAULT_TYPE);
  assert.equal(inferType(''), DEFAULT_TYPE);
});

test('type: every type maps to a plan kind the engine already knows', () => {
  for (const type of TASK_TYPES) {
    assert.ok(kindForType(type.key), type.key + ' has no kind');
    assert.equal(typeof isStudyType(type.key), 'boolean');
  }
  assert.equal(isStudyType('practice'), true);
  assert.equal(isStudyType('revision'), true);
  assert.equal(isStudyType('exercise'), false);
  assert.equal(isStudyType('rest'), false);
});

test('type: lengths follow the type, practice long and revision short', () => {
  assert.ok(typicalMinutes('practice') > typicalMinutes('revision'));
  assert.ok(typicalMinutes('rest') <= 15);
});

test('type: the label follows the app language', () => {
  assert.equal(typeLabel('study', 'en'), 'Study');
  assert.equal(typeLabel('study', 'hi-Latn'), 'Padhna');
  assert.equal(typeLabel('chore', 'hi-Latn'), 'Ghar ka kaam');
});
