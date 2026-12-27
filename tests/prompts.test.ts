import assert from 'node:assert/strict';
import { test } from 'node:test';
import { roles } from '../src/config.ts';
import { handoff } from '../src/handoff.ts';
import { startTask } from '../src/task.ts';

test('handoffs bound progress, file references and inspected evidence without copying conversations', t => {
  const task = startTask('sensitive objective', process.cwd());
  task.assignments.push({ name: 'example', tools: [], scope: [], model: 'fixture/a', role: 'worker', thinking: 'low',
    outcome: 'completed', accepted: true, evidence: 'Prior assessment' });
  task.progress = 'Decision: retain the existing parser. ' + 'a'.repeat(5000);
  task.outstanding = 'Run the parser tests. ' + 'b'.repeat(5000);
  for (let i = 0; i < 100; i++) task.files[`${task.cwd}/file-${i}`] = 'hash';
  for (const role of roles) {
    const { instructions, notes } = handoff(task, role, ['src']);
    assert.match(notes, /Decision: retain/);
    assert.match(notes, /file-99/);
    assert.doesNotMatch(notes, /sensitive objective|file-90|hash/);
    assert.equal(notes.includes('Prior assessment'), role !== 'reviewer');
    assert.doesNotMatch(instructions, /Prior assessment|Decision: retain/);
    const size = instructions.length + notes.length;
    t.diagnostic(`${role}: ${size} handoff characters (~${Math.ceil(size / 4)} tokens, excluding assignment)`);
    assert.ok(size < 1800);
  }
});
