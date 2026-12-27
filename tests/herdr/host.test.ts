import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createAgentSession, DefaultResourceLoader, SessionManager, SettingsManager } from '@earendil-works/pi-coding-agent';
import type { Task } from '../../src/task.ts';

const root = process.env.XDG_RUNTIME_DIR!;
assert.match(root, /^(?:\/private)?\/tmp\/dstack-test\.[a-zA-Z0-9]+$/);
assert.equal(process.env.HERDR_SOCKET_PATH, join(root, 'herdr.sock'));
const cwd = join(root, 'repo');
const agentDir = join(root, 'home/.pi/agent');
assert.equal(process.env.PI_CODING_AGENT_DIR, agentDir);

async function until(check: () => boolean, state: () => unknown) {
  for (let i = 0; i < 400; i++) {
    if (check()) return;
    await delay(25);
  }
  assert.fail(JSON.stringify(state()));
}

const haiku = process.env.DSTACK_TEST_CHILD === 'github-copilot/claude-haiku-5.5';
const reviewer = haiku ? 'github-copilot/claude-haiku-5.5' : 'fixture/child';

test(`Pi dispatches a pinned review to ${reviewer} with the active coding tools and accepts delivery once`, async t => {
  const server = spawn('herdr', ['server'], { cwd, stdio: 'ignore', env: {
    ...process.env, NODE_OPTIONS: `--import=${new URL('provider.ts', import.meta.url).href}`,
  } });
  const exited = once(server, 'exit');
  t.after(async () => { server.kill(); await exited; });
  await until(() => existsSync(process.env.HERDR_SOCKET_PATH!), () => server.exitCode);
  const workspace = execFileSync('herdr', ['workspace', 'create', '--label', 'Parent', '--cwd', cwd, '--focus']);
  process.env.HERDR_PANE_ID = JSON.parse(workspace.toString()).result.root_pane.pane_id;
  const model = { api: 'openai-completions', provider: 'fixture', id: 'parent', name: 'Parent',
    baseUrl: 'https://fixture.invalid/v1', reasoning: true, input: ['text' as const],
    contextWindow: 65536, maxTokens: 1024, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  writeFileSync(join(agentDir, 'models.json'), JSON.stringify({ providers: { fixture: { baseUrl: model.baseUrl,
    apiKey: 'synthetic-key', api: model.api, models: [model, { ...model, id: 'child', name: 'Child' }] } } }));
  if (haiku) writeFileSync(join(agentDir, 'auth.json'), JSON.stringify({ 'github-copilot': {
    type: 'oauth', access: 'synthetic;proxy-ep=proxy.copilot.invalid;', refresh: 'fixture',
    expires: Date.now() + 3600000, availableModelIds: ['claude-haiku-5.5'],
  } }), { mode: 0o600 });
  writeFileSync(join(agentDir, 'dstack/config.json'), JSON.stringify({ models: { roles: { reviewer: ['missing', reviewer] } } }));
  const settingsManager = SettingsManager.inMemory({ retry: { enabled: false } }, { projectTrusted: true });
  const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager, noSkills: true, noPromptTemplates: true,
    noThemes: true, noContextFiles: true, additionalExtensionPaths: [process.env.DSTACK_TEST_PACKAGE ?? join(process.cwd(), 'src/extension.ts'), process.env.DSTACK_TEST_HOST!] });
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  const sessionManager = SessionManager.inMemory(cwd);
  const { session } = await createAgentSession({ cwd, agentDir, model, resourceLoader: loader, settingsManager, sessionManager });
  t.after(() => session.dispose());
  const errors: unknown[] = [];
  await session.bindExtensions({ onError: err => errors.push(err) });
  const task = () => {
    const entry = sessionManager.getBranch().findLast(e => e.type === 'custom' && e.customType === 'dstack.task.v1');
    if (entry?.type === 'custom') return (entry.data as { task: Task }).task;
  };
  let calls = 0;
  const results: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = await new Request(input, init).json();
    assert.equal(body.model, 'parent');
    const last = body.messages.at(-1);
    if (last.role === 'tool') results.push(last.content);
    const index = ++calls;
    const name = index === 1 ? 'dstack_delegate' : index === 2 ? 'dstack_step' : undefined;
    if (index === 2) assert.ok(session.messages.some(m => m.role === 'custom' && m.customType === 'pi-herdr-agents-lite'));
    const args = index === 1 ? { role: 'reviewer', task: 'Review the fixture.', thinking: 'medium' } :
      { accept: task()?.assignments[0]?.executionId, evidence: 'No findings in fixture.', outcome: 'done' };
    const delta = name ? { tool_calls: [{ index: 0, id: `call_${index}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] } : { content: 'ok' };
    const event = { choices: [{ index: 0, delta, finish_reason: name ? 'tool_calls' : 'stop' }] };
    return new Response(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
  });
  await session.prompt('/dstack doctor');
  assert.equal(calls, 0);
  assert.equal(existsSync(join(root, 'child.json')), false);
  await session.prompt('/dstack review fixture with independent review');
  await until(() => existsSync(join(root, 'child.json')) && !session.isStreaming, () => ({ calls, errors, task: task() }));
  const running = task();
  assert.ok(running?.assignments[0]?.executionId);
  await session.prompt('/dstack resume misspelled objective');
  assert.equal(calls, 1);
  assert.deepEqual(task(), running);
  writeFileSync(join(root, 'finish'), '');
  await until(() => calls >= 3 && !session.isStreaming, () => ({ calls, errors, results, task: task() }));
  assert.deepEqual(errors, []);
  assert.equal(task()?.outcome, 'done', JSON.stringify({ results, task: task() }));
  assert.equal(task()?.assignments[0]?.accepted, true);
  if (!haiku) assert.match(task()?.assignments[0]?.reportSummary ?? '', /verification: 1/);
  else assert.equal(task()?.assignments[0]?.reportSummary, undefined);
  assert.match(task()!.routing.join(), /missing: not in catalog/);
  const child = JSON.parse(readFileSync(join(root, 'child.json'), 'utf8'));
  assert.equal(child.url, haiku ? 'https://api.copilot.invalid/v1/messages?beta=true' : 'https://fixture.invalid/v1/chat/completions');
  assert.equal(child.model, haiku ? 'claude-haiku-5.5' : 'child');
  assert.equal(child.thinking, 'medium');
  for (const tool of ['read', 'write', 'edit', 'bash']) assert.ok(child.tools.includes(tool), tool);
  await session.reload();
  assert.equal(calls, 3);
  assert.equal(session.messages.filter(m => m.role === 'custom' && m.customType === 'pi-herdr-agents-lite').length, 1);
});
