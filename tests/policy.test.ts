import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseConfig } from '../src/config.ts';
import { doctor } from '../src/doctor.ts';
import { conflicts, connect, dispatch, outstanding, reconcile, reportPage, scopePath, stop, type Host, type Request } from '../src/delegation.ts';
import { catalog, route, validateLists, type Registry } from '../src/routing.ts';
import { setup } from '../src/setup.ts';
import { advance, approve, startTask, track } from '../src/task.ts';

function model(id: string, provider = 'fixture', api = 'openai-completions'): ReturnType<Registry['getAll']>[number] {
  return { provider, id, api, name: id, baseUrl: 'https://fixture.invalid', reasoning: false,
    input: ['text'], contextWindow: 65536, maxTokens: 1024, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
}
const registry: Registry = { getAll: () => [model('a'), model('b'), model('c'), model('locked'), model('c', 'other'),
  model('virtual', 'fixture', 'pi-virtual')], hasConfiguredAuth: m => m.id !== 'locked' };
const apis = ['openai-completions'];
const tools = ['read', 'edit', 'write', 'find', 'grep', 'bash', 'ls'];
const review: Request = { role: 'reviewer', thinking: 'off', task: 'Review changes.' };
const worker: Request = { role: 'worker', thinking: 'off', task: 'Make changes.', scope: ['src'], branch: 'one' };
const config = parseConfig({ models: { roles: { reviewer: ['a', 'b'], worker: ['b'] }, workflows: { implement: ['fixture/c'] } } });

test('Copilot GPT routing requires the host to advertise Responses, not just Codex', () => {
  const luna = { ...model('gpt-6-luna', 'github-copilot', 'openai-responses'), reasoning: true };
  const copilot = { ...registry, getAll: () => [luna] };
  const id = 'github-copilot/gpt-6-luna';
  const legacy = [...apis, 'openai-codex-responses'];
  assert.throws(() => route(copilot, [id], undefined, 'low', legacy, []), /unsupported host API/);
  assert.equal(route(copilot, [id], undefined, 'low', [...legacy, 'openai-responses'], []), id);
});

test('Copilot Haiku needs Anthropic Messages and a thinking level Lite can pin', () => {
  const haiku = { ...model('claude-haiku-5.5', 'github-copilot', 'anthropic-messages'), reasoning: true };
  const copilot = { ...registry, getAll: () => [haiku] };
  const id = 'github-copilot/claude-haiku-5.5';
  assert.throws(() => route(copilot, [id], undefined, 'low', apis, []), /anthropic-messages.*0\.5\.0.*reload/);
  assert.equal(route(copilot, [id], undefined, 'low', [haiku.api], []), id);
  assert.equal(catalog(copilot).models[0]?.thinking.includes('minimal'), false);
  assert.throws(() => route(copilot, [id], undefined, 'minimal', [haiku.api], []), /thinking level: .*low/);
});

test('selection distinguishes eligibility, configuration errors and approved escalation', () => {
  const reasons: string[] = [];
  assert.equal(route(registry, ['missing', 'locked', 'b'], undefined, 'off', apis, reasons), 'fixture/b');
  assert.deepEqual(reasons, ['missing: not in catalog', 'locked: missing authentication']);
  assert.throws(() => route(registry, ['c', 'b'], undefined, 'off', apis, []), /Ambiguous/);
  assert.throws(() => route(registry, ['virtual', 'b'], undefined, 'off', apis, []), /Virtual/);
  assert.throws(() => route(registry, ['a'], 'b', 'off', apis, []), /outside/);
  assert.throws(() => route(registry, ['a', 'b'], 'b', 'off', apis, []), /Approval/);
  assert.equal(route(registry, ['a', 'b'], 'b', 'off', apis, [], 'fixture/b'), 'fixture/b');
  assert.throws(() => route(registry, ['locked'], undefined, 'off', apis, []), /No eligible/);
  assert.throws(() => route(registry, undefined, 'a', 'medium', apis, []), /thinking/);
  assert.throws(() => route(registry, undefined, 'a', 'off', [], []), /unsupported/);
  assert.throws(() => route(registry, undefined, undefined, 'off', apis, []), /economical/);
  assert.equal(route(registry, undefined, 'other/c', 'off', apis, []), 'other/c');
  assert.throws(() => validateLists(parseConfig({ models: { roles: { worker: ['a', 'fixture/a'] } } }), registry), /Duplicate/);
  const discovered = catalog(registry);
  assert.equal(discovered.total, 5);
  assert.ok(discovered.models.every(m => !m.listedPerMillion && !m.model.includes('virtual')));
});

test('setup preserves unrelated choices, validates before preview and refuses stale or discarded edits', t => {
  const dir = mkdtempSync(join(tmpdir(), 'dstack-setup-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'settings');
  const original = { activation: 'session', models: { roles: { worker: ['a'] } } };
  writeFileSync(file, JSON.stringify(original));
  const wizard = setup(file);
  assert.throws(() => wizard.preview('{"models":{"roles":{"reviewer":["c"]}}}', registry), /Ambiguous/);
  wizard.preview('{"models":{"roles":{"reviewer":["b"]}}}', registry);
  wizard.discard();
  assert.throws(() => wizard.save(registry), /expired/);
  wizard.preview('{"maxConcurrentAgents":0}', registry);
  writeFileSync(file, '{}');
  assert.throws(() => wizard.save(registry), /expired/);
  assert.equal(readFileSync(file, 'utf8'), '{}');
  writeFileSync(file, JSON.stringify(original));
  const next = setup(file);
  next.preview('{"models":{"roles":{"reviewer":["b"]}}}', registry);
  next.save(registry);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { activation: 'session', models: { roles: { worker: ['a'], reviewer: ['b'] } } });
  symlinkSync(tmpdir(), join(dir, 'escape'));
  assert.throws(() => scopePath(dir, 'escape/path'), /checkout/);
});

test('the parent can implement and verify the full request regardless of its opening verb', () => {
  for (const objective of ['plan and implement a parser', 'please implement a parser', 'diagnose and fix the bug', 'review and fix defects']) {
    const task = startTask(objective, process.cwd());
    advance(task, { workflow: 'implement' });
    assert.equal(task.workflow, 'implement');
    advance(task, { workflow: 'verify' });
    assert.equal(task.workflow, 'verify');
    assert.equal(task.objective, objective);
    assert.equal(task.pending, undefined);
  }
});

test('explicitly declining independent review does not require one or weaken a later requirement', () => {
  for (const objective of ['Implement it; no independent review required.', 'Skip the independent code review.',
    'Implement without an independent reviewer', 'Independent review is not needed.']) {
    const task = startTask(objective, process.cwd());
    assert.equal(task.independent, false, objective);
    advance(task, { independentReview: true });
    assert.throws(() => advance(task, { outcome: 'done', evidence: 'verified' }), /independent review/);
  }
  for (const objective of ['Require independent review', 'Do not skip independent review', 'Use a second-party reviewer',
    'Never skip the independent review', 'Do not proceed without an independent reviewer',
    'No independent review for docs; require independent code review for source']) {
    assert.equal(startTask(objective, process.cwd()).independent, true, objective);
  }
});

test('approval is scoped and completion needs evidence and required independent review', () => {
  const task = startTask('review changes', process.cwd());
  advance(task, { approval: 'Make the fix?', workflow: 'implement' });
  assert.equal(task.workflow, 'review');
  assert.throws(() => advance(task, { workflow: 'implement' }), /Paused/);
  approve(task);
  assert.equal(task.workflow, 'implement');
  assert.throws(() => approve(task));
  advance(task, { workflow: 'verify', outstanding: 'smoke test' });
  assert.equal(task.workflow, 'verify');
  assert.throws(() => advance(task, { outcome: 'done', evidence: 'compile OK' }), /outstanding/);
  advance(task, { outstanding: '' });
  assert.throws(() => advance(task, { outcome: 'done', evidence: ' ' }), /evidence/);
  advance(task, { independentReview: true });
  assert.throws(() => advance(task, { outcome: 'done', evidence: 'smoke OK' }), /review/);
  task.takeover = 'reviewer';
  assert.throws(() => advance(task, { approval: 'Self-review?', takeover: true }), /not permitted/);
});

function fixture(settings = config) {
  const task = startTask('implement a feature', process.cwd());
  const records: ReturnType<Host['result']>[] = [];
  const launches: Parameters<Host['launch']>[0][] = [];
  const stops: string[] = [];
  const host: Host = {
    apiVersion: 1, capabilities: () => ({ apis, platform: 'linux', backend: 'legacy-herdr',
      features: ['modelPinning', 'thinkingEnforcement', 'notifications', 'resume', 'worktrees'] }),
    list: () => records, result: id => records.find(r => r.executionId === id)!,
    async launch(spec) {
      launches.push(spec);
      const record = { ...spec, state: 'running', assignmentId: `a${records.length}`, executionId: `e${records.length}` };
      records.push(record);
      return record;
    },
    async resume({ executionId }) {
      const record = { ...host.result(executionId), state: 'running', outcome: undefined, executionId: `e${records.length}` };
      records.push(record);
      return record;
    },
    cancel: id => stops.push(`cancel ${id}`), interrupt: id => stops.push(`interrupt ${id}`),
  };
  const run = (request: Parameters<typeof dispatch>[5], enabled = tools) => dispatch(host,
    { isProjectTrusted: () => true, modelRegistry: registry }, settings, [task], task, request, enabled, () => {});
  return { host, records, stops, task, launches, run };
}

test('doctor, catalog, setup and dispatch use the same host checks without authentication requests', async () => {
  const { host, launches, run } = fixture();
  const pi = { getActiveTools: () => ['read', 'other'], events: { on: () => () => {}, emit(_name: string, data: unknown) {
    (data as { respond(r: { api: Host }): void }).respond({ api: host });
  } } };
  host.inspectModel = () => ({ error: 'INVALID_ENDPOINT', thinking: [] });
  host.health = async () => ({ error: 'Missing parent pane', tools: ['read'], missing: ['rg'] });
  const settings = parseConfig({ models: { roles: { worker: ['locked', 'missing'] }, workflows: { review: ['a'] } } });
  const status = await doctor(pi, { isProjectTrusted: () => true, modelRegistry: registry }, settings);
  for (const message of ['Missing parent pane', 'Missing executables: rg', 'missing authentication', 'not in catalog', 'review: fixture/a', 'INVALID_ENDPOINT']) assert.ok(status.includes(message), status);
  assert.deepEqual(catalog(registry, 'fixture/a', 0, host.inspectModel).models[0]?.thinking, []);
  assert.match(setup(join(tmpdir(), 'dstack-no-settings-fixture')).preview('{"models":{"roles":{"reviewer":["a"]}}}', registry, host.inspectModel), /INVALID_ENDPOINT/);
  await assert.rejects(run(review), /INVALID_ENDPOINT/);
  assert.equal(launches.length, 0);
});

test('same-task duplicate warnings preserve capacity and structured reports fall back to text', async () => {
  const { task, host, launches, records, run } = fixture();
  const first = await run(review);
  await assert.rejects(run({ ...review, task: '  REVIEW  changes! ', repeatReason: 'again' }), /Duplicate.*Wait/);
  const report = { findings: ['No findings'], changedFiles: [], verification: ['read source'], blockers: [], risks: [] };
  Object.assign(records[0]!, { state: 'finished', outcome: 'completed', report: JSON.stringify(report) });
  await assert.rejects(run(review), /repeatReason/);
  assert.equal(launches.length, 1);
  assert.match(launches[0]!.instructions, /changedFiles, verification/);
  const result = host.result(first.executionId);
  assert.deepEqual(reportPage(result).structured, report);
  assert.equal(reportPage(result, 1).structured, undefined);
  for (const text of ['free text', '{', JSON.stringify({ ...report, risks: [42] })]) {
    assert.equal(reportPage({ ...result, report: text }).report, text);
  }
  advance(task, { accept: first.executionId, evidence: 'Checked files' });
  await run({ ...review, repeatReason: 'second opinion' });
  assert.equal(launches.length, 2);
});

test('a tracked write or external dirty-file edit requires fresh independent review, not reacceptance', async t => {
  for (const git of [false, true]) {
    const cwd = mkdtempSync(join(tmpdir(), 'review-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    if (git) execFileSync('git', ['init', '-q'], { cwd });
    const { task, host, run, records } = fixture();
    task.cwd = cwd;
    task.independent = true;
    const file = join(cwd, 'dirty file');
    writeFileSync(file, 'before');
    if (!git) track(task, file);
    const first = await run(review);
    Object.assign(records[0]!, { state: 'finished', outcome: 'completed' });
    reconcile(host, [task], () => {});
    advance(task, { accept: first.executionId, evidence: 'inspected' });
    writeFileSync(file, 'edited');
    if (!git) track(task, file, true);
    assert.throws(() => advance(task, { outcome: 'done', evidence: 'old' }), /stale/);
    assert.throws(() => advance(task, { accept: first.executionId, evidence: 'old' }), /stale/);
    const fresh = await run(review);
    Object.assign(records[1]!, { state: 'finished', outcome: 'completed' });
    reconcile(host, [task], () => {});
    advance(task, { accept: fresh.executionId, outcome: 'done', evidence: 'reassessed' });
    assert.equal(task.outcome, 'done');
  }
});

test('capability negotiation fails closed for missing and incompatible hosts', () => {
  const { host } = fixture();
  const pi = { events: { on: () => () => {}, emit(_name: string, data: unknown) {
    (data as { respond(r: { api: Host }): void }).respond({ api: host });
  } } };
  assert.equal(connect(pi), host);
  const caps = host.capabilities();
  host.capabilities = () => ({ ...caps, platform: 'darwin' });
  assert.equal(connect(pi), host);
  for (const unsupported of [{ platform: 'win32' }, { platform: 'darwin', backend: 'core' },
    { platform: 'darwin', features: [] }, { features: [] }]) {
    host.capabilities = () => ({ ...caps, ...unsupported });
    assert.throws(() => connect(pi), /enforcement/);
  }
  assert.throws(() => connect({ events: { ...pi.events, emit() {} } }), /Install/);
});

test('fallback only on confirmed non-start, active Pi tools for reviewers, no implicit acceptance or double release', async () => {
  const { host, task, run, records, launches } = fixture();
  const launch = host.launch;
  host.launch = async spec => {
    if (spec.model === 'fixture/a') throw Object.assign(Error('secret'), { code: 'MISSING_AUTH' });
    return launch(spec);
  };
  const child = await run(review);
  assert.equal(child.model, 'fixture/b');
  assert.deepEqual(launches[0]?.tools, tools);
  assert.deepEqual(task.routing, ['reviewer: a: missing authentication']);
  assert.equal(task.assignments.length, 1);
  Object.assign(records[0]!, { state: 'finished', outcome: 'completed' });
  let saves = 0;
  for (let i = 0; i < 2; i++) reconcile(host, [task], () => saves++);
  assert.equal(saves, 1);
  assert.throws(() => advance(task, { outcome: 'done', evidence: 'compiles' }), /assess/);
  advance(task, { independentReview: true, accept: child.executionId, outcome: 'done', evidence: 'Inspected diff and review.' });
  assert.equal(task.outcome, 'done');
});

test('an existing branch is a confirmed non-start, not a permanent reservation or automatic retry', async () => {
  const { host, task, run, records } = fixture();
  const launch = host.launch;
  let attempts = 0;
  host.launch = async spec => {
    attempts++;
    if (spec.worktree?.branch === 'one') throw Object.assign(Error(), { code: 'BRANCH_EXISTS' });
    return launch(spec);
  };
  await assert.rejects(run(worker), /branch.*one.*already exists/i);
  assert.equal(attempts, 1);
  assert.equal(records.length, 0);
  assert.deepEqual(task.assignments, []);
  await run({ ...worker, branch: 'two' });
  assert.equal(attempts, 2);
  assert.equal(outstanding([task]).length, 1);
});

test('reserves before dispatch, and neither cancellation nor uncertain dispatch frees a slot', async () => {
  const { host, run, task } = fixture();
  const launch = Promise.withResolvers<never>();
  host.launch = () => launch.promise;
  const first = run(worker);
  await assert.rejects(run(review), /pending/);
  launch.reject(Error('do not echo sensitive error text'));
  await assert.rejects(first, /Unconfirmed execution/);
  assert.equal(outstanding([task]).length, 1);
  assert.ok(conflicts(outstanding([task]), 'src/file'));
  await assert.rejects(run(worker), /uncertain/);
  const disabled = fixture(parseConfig({ maxConcurrentAgents: 0 }));
  await assert.rejects(disabled.run(review), /disabled/);
});

test('all roles inherit active Lite tools without requiring read, write or shell opt-in', async () => {
  for (const request of [worker, review, { ...review, role: 'researcher' as const, model: 'fixture/a' }]) {
    const { run, launches, task } = fixture();
    task.workflow = 'plan';
    await run(request, ['bash', 'hindsight_search_knowledge_pages', 'edit']);
    assert.deepEqual(launches[0]?.tools, ['bash', 'edit']);
  }
  const { run, launches } = fixture();
  await run(review, []);
  assert.deepEqual(launches[0]?.tools, []);
});

test('parallel writers require independent worktrees, scopes and retained ownership through stop', async () => {
  const { host, task, run, stops, records } = fixture();
  await run(worker);
  await assert.rejects(run({ ...worker, scope: ['other'], branch: undefined }), /worktrees/);
  await assert.rejects(run({ ...worker, scope: ['src/subdir'], branch: 'two' }), /disjoint/);
  await run({ ...worker, scope: ['other'], branch: 'two' });
  await run(review);
  stop(host, task.assignments[0]!, 'cancel');
  await assert.rejects(run(review), /capacity/);
  assert.deepEqual(stops, ['cancel e0']);
  Object.assign(records[0]!, { state: 'finished', outcome: 'completed' });
  reconcile(host, [task], () => {});
  assert.equal(task.assignments[0]?.outcome, 'cancelled');
  await assert.rejects(run({ resume: task.assignments[0]! }), /eligible/);
  assert.equal(conflicts(outstanding([task]), 'src'), false);
});

test('interrupt permits explicit resume once, preserving permissions, mismatch rejects result and suspends launches', async () => {
  const { host, task, run, records } = fixture();
  await run(worker);
  const prior = task.assignments[0]!;
  stop(host, prior, 'interrupt');
  Object.assign(records[0]!, { state: 'finished', outcome: 'interrupted' });
  const resume = host.resume;
  host.resume = async () => { throw Object.assign(Error(), { code: 'TOOL_DENIED' }); };
  await assert.rejects(run({ resume: prior }, ['read']), /Host refused dispatch: TOOL_DENIED/);
  host.resume = resume;
  await run({ resume: prior });
  await assert.rejects(run({ resume: prior }), /eligible/);
  Object.assign(records[1]!, { state: 'finished', outcome: 'completed', observedModel: 'fixture/c' });
  await assert.rejects(run(review), /suspended/);
  assert.equal(task.assignments[1]?.outcome, 'rejected');
  assert.throws(() => advance(task, { accept: 'e1', evidence: 'ignore mismatch' }), /Inspect/);
});
