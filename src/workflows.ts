import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const workflows = ['investigate', 'diagnose', 'implement', 'refactor', 'review', 'verify', 'plan', 'optimize'] as const;
export type Workflow = typeof workflows[number];

export function selectWorkflow(text: string) {
  const [verb] = text.trim().toLowerCase().split(/\s+/, 1);
  const explicit = workflows.find(name => name === verb);
  if (explicit) return explicit;
  switch (verb) {
    case 'fix': case 'debug': case 'reproduce': return 'diagnose';
    case 'add': case 'create': case 'build': return 'implement';
    case 'test': case 'validate': return 'verify';
    default: return 'investigate';
  }
}

export function guidance(root: string) {
  const cache = new Map<string, string>();
  function load(file: string) {
    const cached = cache.get(file);
    if (cached) return cached;
    let body: string;
    try {
      body = readFileSync(join(root, file), 'utf8').trim();
      if (!body || /[\0\uFFFD]/.test(body)) throw Error();
    } catch {
      throw Error(`Cannot load ${file}. Restore the bundled guidance and run /reload.`);
    }
    cache.set(file, body);
    return body;
  }
  return (workflow: Workflow) => `${load('principles/baseline.md')}\n\n${load(`workflows/${workflow}.md`)}`;
}
