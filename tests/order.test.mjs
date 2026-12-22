/**
 * The tick is the flow's result, not its precondition. A source-level guard:
 * nothing outside the done flow may write "done", because a write that happens
 * before the questions leaves the block ticked when the person cancels.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL(`../web/js/ui/${name}`, import.meta.url), 'utf8');

test('done is written only by the done flow', () => {
  for (const file of ['home.js', 'plan.js']) {
    const source = read(file);
    const offenders = source.split('\n')
      .map((line, i) => ({ line: line.trim(), n: i + 1 }))
      .filter((entry) => /markBlock\([^)]*'done'/.test(entry.line));
    assert.deepEqual(offenders, [], file + ' marks done before the flow: ' + JSON.stringify(offenders));
  }
  const flow = read('doneflow.js');
  assert.match(flow, /markBlock\(block\.id, 'done'/, 'the flow writes the tick when it finishes');
  // And it writes it after the dialog is gone, never on open.
  const finishAt = flow.indexOf("markBlock(block.id, 'done'");
  const openAt = flow.indexOf('export function openDoneFlow');
  assert.ok(finishAt > openAt);
});
