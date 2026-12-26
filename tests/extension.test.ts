import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

test('Pi loads dstack, scopes a real tool call and switches modes without extra model calls', async t => {
  const home = mkdtempSync(join(tmpdir(), 'dstack-pi-'));
  const agentDir = join(home, '.pi/agent');
  const cwd = join(home, 'repo');
  mkdirSync(join(agentDir, 'dstack'), { recursive: true });
  mkdirSync(cwd);
  const env = { ...process.env };
  for (const key of Object.keys(env)) delete process.env[key];
  Object.assign(process.env, { HOME: home, PATH: env.PATH, PI_CODING_AGENT_DIR: agentDir, PI_OFFLINE: '1' });
  t.after(() => {
    for (const key of Object.keys(process.env)) delete process.env[key];
    Object.assign(process.env, env);
    rmSync(home, { recursive: true, force: true });
  });
  const { createAgentSession, DefaultResourceLoader, SessionManager, SettingsManager } = await import('@earendil-works/pi-coding-agent');
  const model = { id: 'alpha', name: 'Alpha', api: 'openai-completions', provider: 'fixture',
    baseUrl: 'https://fixture.invalid/v1', reasoning: false, input: ['text' as const], contextWindow: 65536,
    maxTokens: 2048, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } } as const;
  writeFileSync(join(agentDir, 'models.json'), JSON.stringify({ providers: { fixture: {
    api: model.api, baseUrl: model.baseUrl, apiKey: 'fake', models: [model],
  } } }));
  const settingsManager = SettingsManager.inMemory({ retry: { enabled: false } }, { projectTrusted: true });
  const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager, noSkills: true, noThemes: true,
    noContextFiles: true, noPromptTemplates: true, additionalExtensionPaths: [process.cwd()] });
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  const { session } = await createAgentSession({ cwd, agentDir, settingsManager, model: { ...model, input: ['text'] },
    sessionManager: SessionManager.inMemory(cwd), resourceLoader: loader });
  t.after(() => session.dispose());
  const errors: unknown[] = [];
  const prompts: string[] = [];
  const toolResults: string[] = [];
  let write = false;
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    assert.equal(request.url, `${model.baseUrl}/chat/completions`);
    const body = await request.json() as { model: string; messages: { role: string; content: string }[] };
    assert.equal(body.model, model.id);
    const last = body.messages.at(-1);
    if (last?.role === 'tool') toolResults.push(last.content);
    prompts.push(body.messages.filter(m => m.role === 'system' || m.role === 'developer').map(m => m.content).join('\n'));
    const call = write;
    write = false;
    const delta = call ? { tool_calls: [{ index: 0, id: `call${prompts.length}`, type: 'function', function: {
      name: 'write', arguments: JSON.stringify({ path: 'probe.txt', content: 'hello' }),
    } }] } : { content: 'ok' };
    const event = { choices: [{ index: 0, delta, finish_reason: call ? 'tool_calls' : 'stop' }] };
    return new Response(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
  });
  await session.bindExtensions({ onError: error => errors.push(error) });
  async function send(text: string, calls: number) {
    const before = prompts.length;
    await session.prompt(text);
    for (let n = 0; n < 100 && prompts.length - before < calls && !errors.length; n++) await delay(10);
    await session.waitForIdle();
    assert.deepEqual(errors, []);
    assert.equal(prompts.length - before, calls, text);
    return prompts.at(-1)!;
  }
  await send('/dstack status', 0);
  const ordinary = await send('hello', 1);
  assert.doesNotMatch(ordinary, /# dstack|Unslop:/);
  write = true;
  assert.match(await send('/dstack review changes', 2), /## Review/);
  assert.match(toolResults.at(-1)!, /review does not permit write/);
  for (const workflow of ['verify', 'diagnose', 'plan', 'investigate']) {
    write = true;
    await send(`/dstack ${workflow} behavior`, 2);
    assert.match(toolResults.at(-1)!, new RegExp(`${workflow} does not permit write`));
  }
  assert.equal(existsSync(join(cwd, 'probe.txt')), false);
  assert.doesNotMatch(await send('hello again', 1), /# dstack|## Review/);
  await send('/dstack on', 0);
  assert.match(await send('why is this slow?', 1), /## Investigate/);
  await session.reload();
  const plan = await send('plan a fix', 1);
  assert.match(plan, /## Plan/);
  assert.doesNotMatch(plan, /## Investigate/);
  await send('/dstack off', 0);
  write = true;
  assert.match(await send('/dstack implement the file', 2), /## Implement/);
  assert.ok(existsSync(join(cwd, 'probe.txt')));
  writeFileSync(join(agentDir, 'dstack/config.json'), '{');
  await session.reload();
  await send('/dstack review changes', 0);
  assert.doesNotMatch(await send('still ordinary', 1), /# dstack/);
  writeFileSync(join(agentDir, 'dstack/config.json'), '{"activation":"session"}');
  await session.reload();
  assert.doesNotMatch(await send('off override survives reload', 1), /# dstack/);
  await send('/dstack on', 0);
  assert.match(await send('hello', 1), /## Investigate/);
});
