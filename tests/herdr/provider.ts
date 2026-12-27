import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const body = await request.json();
  const file = join(process.env.XDG_RUNTIME_DIR!, 'child.json');
  if (body.model === 'claude-haiku-5.5') {
    writeFileSync(file, JSON.stringify({ url: request.url, model: body.model,
      thinking: body.messages.at(-1).output_config.effort, tools: body.tools.map((tool: { name: string }) => tool.name) }));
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
  writeFileSync(file, JSON.stringify({ url: request.url,
    model: body.model, thinking: body.reasoning_effort, tools: body.tools.map((tool: { function: { name: string } }) => tool.function.name) }));
  const content = JSON.stringify({ findings: [], changedFiles: [], verification: ['Checked fixture'], blockers: [], risks: [] });
  const event = { choices: [{ index: 0, delta: { content }, finish_reason: 'stop' }] };
  return new Response(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
};
