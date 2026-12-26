import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readConfig } from '../src/config.ts';
import { guidance, selectWorkflow, workflows } from '../src/workflows.ts';

function temp(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'dstack-'));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  return dir;
}

test('only the baseline and selected workflow are loaded, once per session', t => {
  const dir = temp(t);
  for (const folder of ['principles', 'workflows']) mkdirSync(join(dir, folder));
  writeFileSync(join(dir, 'principles/baseline.md'), 'baseline');
  const guide = join(dir, 'workflows/review.md');
  writeFileSync(guide, 'first');
  const load = guidance(dir);
  assert.equal(load('review'), 'baseline\n\nfirst');
  writeFileSync(guide, 'second');
  assert.throws(() => load('plan'), /workflows\/plan.md/);
  assert.equal(load('review'), 'baseline\n\nfirst');
  assert.equal(guidance(dir)('review'), 'baseline\n\nsecond');
  writeFileSync(guide, '  ');
  assert.throws(() => guidance(dir)('review'), /review.md/);
});

test('all eight workflows resolve, ambiguous observations grant no edits', () => {
  assert.equal(workflows.length, 8);
  const load = guidance(process.cwd());
  for (const workflow of workflows) {
    assert.equal(selectWorkflow(` ${workflow.toUpperCase()}   the implementation`), workflow);
    const body = load(workflow);
    assert.deepEqual(body.match(/^## .+$/gm)?.map(s => s.slice(3).toLowerCase()), [workflow]);
  }
  assert.equal(selectWorkflow('the authentication module is a mess'), 'investigate');
  assert.equal(selectWorkflow('why is this slow?'), 'investigate');
  assert.equal(selectWorkflow('fix the timeout'), 'diagnose');
  assert.equal(selectWorkflow('add a CLI flag'), 'implement');
});

test('absent configuration permits direct work; role lists replace workflow lists', t => {
  const file = join(temp(t), 'config.json');
  assert.equal(readConfig(file).activation, 'manual');
  assert.equal(readConfig(file).maxConcurrentAgents, 3);
  writeFileSync(file, JSON.stringify({ activation: 'session', maxConcurrentAgents: 0,
    models: { roles: { reviewer: ['fixture/b'] }, workflows: { implement: ['a', 'c'] } } }));
  const config = readConfig(file);
  assert.equal(config.activation, 'session');
  assert.equal(config.maxConcurrentAgents, 0);
  assert.deepEqual(config.candidates('reviewer', 'implement'), ['fixture/b']);
  assert.deepEqual(config.candidates('worker', 'implement'), ['a', 'c']);
  assert.equal(config.candidates('worker', 'verify'), undefined);
});

test('malformed settings fail closed without echoing input', t => {
  const file = join(temp(t), 'config.json');
  for (const invalid of ['{"secret":', 'null', '[]', '{"unexpected":1}', '{"activation":"auto"}',
    '{"maxConcurrentAgents":-1}', '{"maxConcurrentAgents":0.5}', '{"models":{"roles":{"boss":[]}}}',
    '{"models":{"workflows":{"bad":[]}}}', ...[[], ['a','a'], ['a','b','c','d'], ['a/*'], [null], ['secret ']]
      .map(reviewer => JSON.stringify({ models: { roles: { reviewer } } }))]) {
    writeFileSync(file, invalid);
    assert.throws(() => readConfig(file), err => err instanceof Error && !err.message.includes('secret'));
  }
});
