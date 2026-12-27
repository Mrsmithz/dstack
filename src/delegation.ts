import { randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import type { ModelThinkingLevel } from '@earendil-works/pi-ai';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import type { Config, Role } from './config.ts';
import { route, type Registry } from './routing.ts';
import { permits, type Task } from './task.ts';

type Execution = { name: string; executionId: string; state: string; assignmentId: string; worktreeId?: string };
type Report = Execution & { outcome?: string; model: string; thinking: string; observedModel?: string; error?: { code: string } };
export type Host = {
  apiVersion: number;
  capabilities(): { backend: string; platform: string; apis: string[]; features: string[] };
  list(filter?: { includeFinished: boolean }): Execution[];
  result(id: string, options?: { offset?: number }): Report;
  launch(request: { name: string; task: string; model: string; thinking: ModelThinkingLevel;
    tools: string[]; instructions: string; worktree?: { branch: string } }): Promise<Execution>;
  resume(request: { executionId: string; message?: string }): Promise<Execution>;
  cancel(id: string): unknown;
  interrupt(id: string): unknown;
};

export function connect(pi: Pick<ExtensionAPI, 'events'>) {
  const requires = ['modelPinning', 'thinkingEnforcement', 'resume', 'notifications'];
  const replies: Host[] = [];
  pi.events.emit('pi-herdr-agents-lite:request', { apiVersion: 1, requires,
    respond: ({ api }: { api?: Host }) => { if (api) replies.push(api); } });
  const host = replies[0];
  if (!host || replies.length !== 1 || host.apiVersion !== 1) throw Error('Install or enable one compatible pi-herdr-agents-lite (API v1) and /reload.');
  const caps = host.capabilities();
  if (!['linux', 'darwin'].includes(caps.platform) || caps.backend !== 'legacy-herdr' || requires.some(f => !caps.features.includes(f))) {
    throw Error('Delegation requires Legacy Herdr on Linux or macOS with model and effort enforcement.');
  }
  return host;
}

export type Assignment = {
  name: string; role: Role; scope: string[]; branch?: string; model: string; thinking: ModelThinkingLevel; tools: string[];
  executionId?: string; assignmentId?: string; worktreeId?: string; outcome?: string; accepted?: boolean;
  previous?: string; stopping?: 'cancel' | 'interrupt'; uncertain?: boolean;
};
export type Request = { role: Role; task: string; thinking: ModelThinkingLevel; model?: string;
  scope?: string[]; branch?: string; shell?: boolean };

export function scopePath(root: string, path: string): string {
  const absolute = resolve(root, path);
  function canonical(file: string): string {
    try { return realpathSync(file); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || dirname(file) === file) throw Error('Cannot verify write scope.');
      return resolve(canonical(dirname(file)), relative(dirname(file), file));
    }
  }
  const name = relative(realpathSync(root), canonical(absolute));
  if (name === '..' || name.startsWith(`..${sep}`)) throw Error('Worker scope must stay inside the checkout.');
  return name || '.';
}

function overlaps(a: string, b: string) {
  return a === '.' || b === '.' || a === b || a.startsWith(b + sep) || b.startsWith(a + sep);
}

export function outstanding(tasks: Iterable<Task>) {
  return Array.from(tasks).flatMap(t => t.assignments).filter(a => !a.outcome);
}

export function conflicts(active: Assignment[], path?: string) {
  return active.some(a => a.role === 'worker' && (!path || a.scope.some(p => overlaps(path, p))));
}

export function reconcile(host: Host, tasks: Iterable<Task>, save: (t: Task) => void) {
  const records = host.list({ includeFinished: true });
  for (const task of tasks) {
    for (const a of task.assignments) {
      if (a.outcome) continue;
      const match = records.find(r => a.executionId ? r.executionId === a.executionId :
        r.name === a.name && !task.assignments.some(other => other.executionId === r.executionId));
      if (!match) continue;
      const changed = !a.executionId || a.uncertain !== (match.state === 'uncertain');
      a.executionId = match.executionId;
      a.assignmentId = match.assignmentId;
      a.worktreeId = match.worktreeId;
      a.uncertain = match.state === 'uncertain';
      if (match.state !== 'finished') {
        if (changed) save(task);
        continue;
      }
      const result = host.result(match.executionId);
      if (result.state !== 'finished' || !result.outcome) continue;
      if (result.model !== a.model || result.thinking !== a.thinking || (result.observedModel && result.observedModel !== a.model) ||
          ['MODEL_MISMATCH', 'REQUEST_POLICY'].includes(result.error?.code ?? '')) {
        a.outcome = 'rejected';
        task.blocker = 'Request policy mismatch. Reject the result, inspect changes and start a new session after resolving the cause.';
      } else {
        a.outcome = a.stopping === 'cancel' ? 'cancelled' : result.outcome;
      }
      save(task);
    }
  }
  return records.filter(r => r.state !== 'finished');
}

const instructions = {
  researcher: 'Read-only investigation. Cite relevant sources and distinguish findings from hypotheses.',
  reviewer: 'Independent read-only review. Give prioritized findings with locations and failure cases, or explicitly state no findings and coverage.',
  worker: 'Implement only assigned changes. Create requested new files within scope; a missing target is not a permission denial. Respect existing work and report changed paths.',
};

export function stop(host: Host, a: Assignment, action: 'cancel' | 'interrupt') {
  if (!a.executionId || a.outcome) throw Error('Reconcile execution before stopping it.');
  if (a.stopping === 'cancel' || a.stopping === action) return;
  a.stopping = action;
  try { host[action](a.executionId); }
  catch {
    a.uncertain = true;
    throw Error('Stop unconfirmed. Reconcile with Herdr before continuing.');
  }
}

export async function dispatch(host: Host, ctx: { modelRegistry: Registry; isProjectTrusted(): boolean },
  config: Config, tasks: Task[], task: Task, request: Request | { resume: Assignment; message?: string },
  enabled: string[], save: (task: Task) => void, signal?: AbortSignal,
  unavailable = new Map<string, string>()): Promise<Execution & { model: string; thinking: string; note: string }> {
  if (!ctx.isProjectTrusted() || task.pending || task.outcome) throw Error('Requires a trusted project and an active task.');
  const live = reconcile(host, tasks, save);
  const active = outstanding(tasks);
  if (tasks.some(t => t.assignments.some(a => a.outcome === 'rejected'))) throw Error('Delegation suspended: request policy mismatch.');
  const unknown = live.filter(e => !active.some(a => a.executionId === e.executionId));
  if (active.some(a => a.uncertain || !a.executionId)) throw Error('Reconcile the pending or uncertain execution first.');
  if (active.length + unknown.length >= config.maxConcurrentAgents) throw Error('Delegation disabled or at capacity. Wait for confirmed termination.');
  const prior = 'resume' in request ? request.resume : undefined;
  if (prior && (!task.assignments.includes(prior) || !prior.executionId || !['blocked', 'interrupted', 'failed'].includes(prior.outcome ?? '') ||
    task.assignments.some(a => a.previous === prior.executionId))) throw Error('Only the latest eligible execution can resume.');
  const spec = 'resume' in request ? request.resume : request;
  const { role, thinking, branch } = spec;
  const writing = role === 'worker';
  if (writing && !permits({ ...task, takeover: undefined }, 'edit')) throw Error('Current workflow does not authorize worker writes.');
  if (branch && (!writing || !host.capabilities().features.includes('worktrees'))) throw Error('Managed worker worktree unavailable.');
  const scope = writing ? (spec.scope ?? []).map(p => scopePath(task.cwd, p)) : [];
  if (writing && (!scope.length || unknown.length || scope.some(p => conflicts(active, p)) ||
    active.some(a => a.role === 'worker' && (!branch || !a.branch || a.branch === branch)))) {
    throw Error('Declare disjoint write scopes. Parallel writers need separate managed worktrees.');
  }
  const tools = prior?.tools ?? ['read', 'grep', 'find', 'ls', ...(writing ? ['edit', 'write'] : []),
    ...(writing && 'shell' in spec && spec.shell ? ['bash'] : [])].filter(t => enabled.includes(t));
  if (!tools.includes('read') || tools.some(t => !enabled.includes(t)) || (writing && !tools.some(t => t === 'edit' || t === 'write'))) {
    throw Error('Required Pi tools are disabled.');
  }
  const reasons: string[] = [];
  const candidates = config.candidates(role, task.workflow);
  let model: string;
  try {
    model = route(ctx.modelRegistry, candidates, spec.model, thinking, host.capabilities().apis, reasons,
      task.approved?.role === role ? task.approved.model : undefined, unavailable);
    if (prior && model !== prior.model) throw Error('Original model no longer eligible. Cannot change pins on resume.');
  } catch (error) {
    if (candidates && reasons.length === candidates.length) task.takeover = role;
    throw error;
  } finally {
    task.routing = [...new Set([...task.routing, ...reasons.map(reason => `${role}: ${reason}`)])].slice(-12);
    save(task);
  }
  const a: Assignment = { name: prior?.name ?? `dstack-${role}-${randomUUID()}`, model, thinking, tools, scope, role, branch,
    previous: prior?.executionId };
  signal?.throwIfAborted();
  task.assignments.push(a);
  task.approved = undefined;
  save(task);
  try {
    const started = 'resume' in request ? await host.resume({ executionId: request.resume.executionId!, ...(request.message && { message: request.message }) }) :
      await host.launch({ name: a.name, task: request.task, model, thinking, tools, ...(branch && { worktree: { branch } }),
        instructions: `${instructions[role]} ${writing ? `Write scope: ${JSON.stringify(scope)}. ${tools.includes('bash') ? 'Verify behavior.' : 'Inspect your changes. The parent runs tests; no shell is expected.'}` : ''} Follow applicable repository instructions. No delegation, commits, pushes, merges, cleanup or destructive commands. Use agent_ping if blocked. Report concise evidence and outstanding concerns.` });
    a.executionId = started.executionId;
    a.assignmentId = started.assignmentId;
    a.worktreeId = started.worktreeId;
    a.uncertain = started.state === 'uncertain';
    if (task.takeover === role) task.takeover = undefined;
    task.blocker = undefined;
    if (signal?.aborted && !a.outcome) stop(host, a, task.outcome === 'partial' ? 'cancel' : 'interrupt');
    return { ...started, model, thinking, note: 'Wait for automatic delivery. No acceptance until evidence is inspected.' };
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (!a.executionId && (code === 'MODEL_MISMATCH' || code === 'REQUEST_POLICY')) {
      a.outcome = 'rejected';
      throw Error('Request policy mismatch. Delegation suspended for this session.');
    }
    if (!a.executionId && code && /^(?:INVALID_\w+|UNSUPPORTED_\w+|MISSING_AUTH|TOOL_DENIED|TOOL_UNAVAILABLE|MODEL_UNAVAILABLE|NOT_RESUMABLE|CHECKOUT_CHANGED|ENDPOINT_CHANGED|SUPERSEDED|UNCONFIRMED_TOOL|HERDR_UNAVAILABLE)$/.test(code)) {
      task.assignments.splice(task.assignments.indexOf(a), 1);
      if (!prior && candidates && (code === 'MISSING_AUTH' || code === 'MODEL_UNAVAILABLE')) {
        unavailable.set(model, code === 'MISSING_AUTH' ? 'missing authentication' : 'model unavailable');
        return dispatch(host, ctx, config, tasks, task, request, enabled, save, signal, unavailable);
      }
      if (code === 'HERDR_UNAVAILABLE') throw Error('Run inside a compatible Legacy Herdr pane on Linux or macOS.');
      throw Error(`Host refused dispatch: ${code}. Check configuration and permissions.`);
    }
    a.uncertain = true;
    throw Error('Unconfirmed execution. Reconcile with Herdr before retrying.');
  } finally { save(task); }
}
