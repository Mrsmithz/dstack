import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const body = await request.json();
  writeFileSync(join(process.env.XDG_RUNTIME_DIR!, 'child.json'), JSON.stringify({ url: request.url,
    model: body.model, thinking: body.reasoning_effort, tools: body.tools.map((tool: { function: { name: string } }) => tool.function.name) }));
  const event = { choices: [{ index: 0, delta: { content: 'No findings in fixture.' }, finish_reason: 'stop' }] };
  return new Response(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
};
