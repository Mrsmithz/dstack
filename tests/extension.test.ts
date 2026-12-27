import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Type } from 'typebox';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

test('Pi keeps built-in and extension tools available across dstack workflows and setup', async t => {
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
    extensionFactories: [pi => {
      pi.registerTool({ name: 'extra_tool', label: 'Extra', description: 'Activated during a task', defaultActive: false,
        parameters: Type.Object({}), async execute() { return { content: [], details: {} }; } });
      pi.registerTool({ name: 'hindsight_search_knowledge_pages', label: 'Memory', description: 'Search fixture memory',
        parameters: Type.Object({}), async execute() {
          if (!pi.getActiveTools().includes('extra_tool')) pi.setActiveTools([...pi.getActiveTools(), 'extra_tool']);
          return { content: [{ type: 'text', text: 'fixture memory result' }], details: {} };
        } });
    }],
    noContextFiles: true, noPromptTemplates: true, additionalExtensionPaths: [process.env.DSTACK_TEST_PACKAGE ?? `${process.cwd()}/src/extension.ts`] });
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  const { session } = await createAgentSession({ cwd, agentDir, settingsManager, model: { ...model, input: ['text'] },
    sessionManager: SessionManager.inMemory(cwd), resourceLoader: loader });
  t.after(() => session.dispose());
  const errors: unknown[] = [];
  const prompts: string[] = [];
  const toolResults: string[] = [];
  const calls: [string, object][] = [];
  const declared: string[][] = [];
  const schemaSizes: number[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    assert.equal(request.url, `${model.baseUrl}/chat/completions`);
    const body = await request.json() as { model: string; messages: { role: string; content: string }[]; tools?: { function: { name: string } }[] };
    declared.push(body.tools?.map(t => t.function.name) ?? []);
    const owned = body.tools?.filter(t => t.function.name.startsWith('dstack_'));
    schemaSizes.push(owned?.length ? JSON.stringify(owned).length : 0);
    assert.equal(body.model, model.id);
    const last = body.messages.at(-1);
    if (last?.role === 'tool') toolResults.push(last.content);
    prompts.push(body.messages.filter(m => m.role === 'system' || m.role === 'developer').map(m => m.content).join('\n'));
    const call = calls.shift();
    const delta = call ? { tool_calls: [{ index: 0, id: `call${prompts.length}`, type: 'function', function: {
      name: call[0], arguments: JSON.stringify(call[1]),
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
  await send('/dstack doctor', 0);
  const ordinary = await send('hello', 1);
  assert.doesNotMatch(ordinary, /# dstack|Unslop:/);
  assert.equal(schemaSizes.at(-1), 0);
  t.diagnostic('Inactive: 0 dstack guidance and tool schema characters');
  const memory: [string, object] = ['hindsight_search_knowledge_pages', {}];
  for (const workflow of ['plan', 'investigate', 'diagnose', 'review', 'verify', 'implement', 'optimize', 'refactor']) {
    calls.push(memory, ['write', { path: 'probe.txt', content: workflow }]);
    const prompt = await send(`/dstack ${workflow} behavior`, 3);
    const start = prompt.indexOf('# dstack');
    assert.ok(start >= 0);
    const guidance = prompt.length - start;
    const schemas = schemaSizes.at(-1)!;
    t.diagnostic(`${workflow}: ${guidance} guidance and task characters + ${schemas} tool schema characters (~${Math.ceil((guidance + schemas) / 4)} tokens)`);
    assert.ok(guidance < 3500 && schemas > 0 && schemas < 6000);
    assert.match(toolResults.at(-2)!, /fixture memory result/);
    assert.equal(readFileSync(join(cwd, 'probe.txt'), 'utf8'), workflow);
  }
  assert.doesNotMatch(await send('hello again', 1), /# dstack|## Review/);
  assert.ok(declared.at(-1)?.includes('extra_tool'));
  await send('/dstack on', 0);
  assert.match(await send('why is this slow?', 1), /## Investigate/);
  await session.reload();
  const plan = await send('plan a fix', 1);
  assert.match(plan, /## Plan/);
  assert.doesNotMatch(plan, /## Investigate/);
  await send('/dstack off', 0);
  assert.match(await send('/dstack implement the file', 1), /## Implement/);
  assert.ok(declared.at(-1)?.includes('dstack_step'));
  await send('plain', 1);
  assert.ok(!declared.at(-1)?.some(t => t.startsWith('dstack_')));
  calls.push(['dstack_step', { workflow: 'implement', completed: 'reproduced' }], ['dstack_step', { workflow: 'verify' }]);
  const verify = await send('/dstack fix a defect', 3);
  assert.match(prompts.at(-2)!, /## Implement/);
  assert.match(verify, /## Verify/);
  assert.doesNotMatch(verify, /## Implement|## Diagnose/);
  calls.push(['dstack_step', { workflow: 'review' }], ['bash', { command: 'echo shell-available' }], ['dstack_step', { workflow: 'verify' }]);
  assert.match(await send('/dstack implement with an independent dstack reviewer', 4), /## Verify/);
  assert.match(prompts.at(-2)!, /Independent review required/);
  assert.match(toolResults.at(-2)!, /shell-available/);
  calls.push(['dstack_step', { workflow: 'implement', files: ['probe.txt'], outstanding: 'test parser', outcome: 'partial' }]);
  const implementation = await send('/dstack plan and implement a parser', 2);
  assert.match(implementation, /## Implement/);
  assert.doesNotMatch(implementation, /## Plan|Awaiting approval|scope: plan/);
  writeFileSync(join(cwd, 'probe.txt'), 'revised fixture');
  calls.push(['dstack_step', { workflow: 'verify' }]);
  const resumed = await send('retry', 2);
  assert.match(resumed, /## Verify/);
  assert.match(resumed, /test parser/);
  assert.match(resumed, /probe\.txt/);
  assert.doesNotMatch(resumed, /Awaiting approval/);
  calls.push(['dstack_step', { approval: 'Change the API?', workflow: 'implement', files: ['probe.txt'] }]);
  await send('/dstack plan next change', 2);
  await session.reload();
  writeFileSync(join(cwd, 'unrelated'), 'unrelated');
  await send('yes but change the approach', 0);
  assert.match(await send('yes', 1), /Approved only: Change the API/);
  calls.push(['dstack_step', { approval: 'Edit the fixture?', files: ['probe.txt'] }]);
  await send('/dstack implement the fixture', 2);
  writeFileSync(join(cwd, 'probe.txt'), 'developer edit');
  calls.push(memory);
  const stale = await send('yes', 2);
  assert.match(stale, /Awaiting approval: Working state changed/);
  assert.doesNotMatch(stale, /Approved only:/);
  assert.match(toolResults.at(-1)!, /fixture memory result/);
  assert.equal(readFileSync(join(cwd, 'probe.txt'), 'utf8'), 'developer edit');
  await send('no', 1);
  calls.push(['dstack_step', { approval: 'Change the implementation?', workflow: 'implement' }]);
  await send('/dstack review request', 2);
  await send('/dstack off', 0);
  await session.reload();
  assert.doesNotMatch(await send('yes', 1), /Approved only|# dstack/);
  calls.push(['dstack_delegate', { role: 'reviewer', task: 'check behavior', thinking: 'off' }]);
  await send('/dstack review behavior', 2);
  assert.match(toolResults.at(-1)!, /pi-herdr-agents-lite/);
  calls.push(memory, ['dstack_preview', { patch: JSON.stringify({ models: { roles: { reviewer: ['fixture/alpha'] } } }) }]);
  assert.match(await send('/setup-dstack', 3), /Configure dstack only/);
  assert.match(toolResults.at(-2)!, /fixture memory result/);
  assert.match(toolResults.at(-1)!, /Proposed/);
  const settings = join(agentDir, 'dstack/config.json');
  assert.equal(existsSync(settings), false);
  await send('yes', 0);
  assert.deepEqual(JSON.parse(readFileSync(settings, 'utf8')), { models: { roles: { reviewer: ['fixture/alpha'] } } });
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
