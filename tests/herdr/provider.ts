import { existsSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { join } from 'node:path';

globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const body = await request.json();
  const root = process.env.XDG_RUNTIME_DIR!;
  const file = join(root, 'child.json');
  const haiku = body.model === 'claude-haiku-5.5';
  writeFileSync(file, JSON.stringify({ url: request.url, model: body.model,
    thinking: haiku ? body.messages.at(-1).output_config.effort : body.reasoning_effort,
    tools: body.tools.map((tool: { name: string; function: { name: string } }) => haiku ? tool.name : tool.function.name) }));
  for (let i = 0; i < 400 && !existsSync(join(root, 'finish')); i++) await delay(25);
  if (haiku) {
    const events = [
      { type: 'message_start', message: { id: 'fixture', role: 'assistant', model: body.model, content: [], usage: { input_tokens: 12, output_tokens: 0 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'No findings in fixture.' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } },
      { type: 'message_stop' },
    ];
    return new Response(events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''),
      { headers: { 'content-type': 'text/event-stream' } });
  }
  const content = JSON.stringify({ findings: [], changedFiles: [], verification: ['Checked fixture'], blockers: [], risks: [] });
  const event = { choices: [{ index: 0, delta: { content }, finish_reason: 'stop' }] };
  return new Response(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
};
