import { randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import type { ModelThinkingLevel } from '@earendil-works/pi-ai';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import type { Config, Role } from './config.ts';
import { route, type ModelCheck, type Registry } from './routing.ts';
import { handoff, parseReport, signature, type Findings } from './handoff.ts';
import { invalidateReviews, reviewStamp } from './review.ts';
import { track, type Task } from './task.ts';

type Execution = { name: string; executionId: string; state: string; assignmentId: string; worktreeId?: string };
type Report = Execution & { outcome?: string; model: string; thinking: string; observedModel?: string; report?: string; nextOffset?: number; error?: { code: string; message?: string; stage?: string } };
export type Host = {
  apiVersion: number;
  inspectModel?: ModelCheck;
  health?(): Promise<{ error?: string; workspace?: string; tools: string[]; missing: string[] }>;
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

export function modelCheck(host: Host): ModelCheck | undefined {
  return host.inspectModel?.bind(host);
}

export type Assignment = {
  name: string; role: Role; scope: string[]; branch?: string; model: string; thinking: ModelThinkingLevel; tools: string[];
  executionId?: string; assignmentId?: string; worktreeId?: string; outcome?: string; accepted?: boolean;
  previous?: string; stopping?: 'cancel' | 'interrupt'; uncertain?: boolean;
  signature?: string; evidence?: string; reviewStamp?: string; stale?: boolean; diagnostic?: string; reportSummary?: string;
};
export type Request = { role: Role; task: string; thinking: ModelThinkingLevel; model?: string;
  scope?: string[]; branch?: string; repeatReason?: string };

export function liteTools(active: string[]) {
  return active.filter(name => ['read', 'write', 'edit', 'bash', 'grep', 'find', 'ls'].includes(name));
}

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
      if (a.uncertain) a.diagnostic = host.result(match.executionId).error?.message;
      if (match.state !== 'finished') {
        if (changed) save(task);
        continue;
      }
      const result = host.result(match.executionId);
      if (result.state !== 'finished' || !result.outcome) continue;
      a.diagnostic = result.error && [result.error.code, result.error.message].filter(Boolean).join(': ');
      if (result.model !== a.model || result.thinking !== a.thinking || (result.observedModel && result.observedModel !== a.model) ||
          ['MODEL_MISMATCH', 'REQUEST_POLICY'].includes(result.error?.code ?? '')) {
        a.outcome = 'rejected';
        task.blocker = 'Request policy mismatch. Reject the result, inspect changes and start a new session after resolving the cause.';
      } else {
        a.outcome = a.stopping === 'cancel' ? 'cancelled' : result.outcome;
        const report = a.outcome === 'completed' && reportPage(result).structured;
        if (report) a.reportSummary = Object.entries(report).map(([key, values]) => `${key}: ${values.length}`).join(', ');
      }
      save(task);
    }
  }
  return records.filter(r => r.state !== 'finished');
}

export function reportPage(result: Report, offset = 0): Report & { structured?: Findings } {
  const structured = offset === 0 && result.nextOffset === undefined && result.outcome === 'completed' ? parseReport(result.report) : undefined;
  return structured ? { ...result, report: undefined, structured } : result;
}

export class DuplicateAssignment extends Error {}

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
  if (branch && (!writing || !host.capabilities().features.includes('worktrees'))) throw Error('Managed worker worktree unavailable.');
  const scope = writing ? (spec.scope ?? []).map(p => scopePath(task.cwd, p)) : [];
  const key = 'resume' in request ? prior?.signature : signature(role, request.task, scope);
  let stamp: string | undefined;
  if (role === 'reviewer') {
    for (const file of Object.keys(task.files)) track(task, file);
    stamp = invalidateReviews(task) ?? reviewStamp(task.cwd);
  }
  if (!prior) {
    const duplicate = task.assignments.findLast(a => a.signature === key && (!a.outcome || (!a.stale && a.outcome === 'completed')));
    if (duplicate && (!duplicate.outcome || !('repeatReason' in request && request.repeatReason?.trim()))) {
      throw new DuplicateAssignment(`Duplicate ${role} assignment ${duplicate.executionId}. ${duplicate.outcome ? 'Inspect the prior result or give repeatReason for a fresh run.' : 'Wait for its delivery.'}`);
    }
  }
  if (writing && (!scope.length || unknown.length || scope.some(p => conflicts(active, p)) ||
    active.some(a => a.role === 'worker' && (!branch || !a.branch || a.branch === branch)))) {
    throw Error('Declare disjoint write scopes. Parallel writers need separate managed worktrees.');
  }
  const tools = prior?.tools ?? liteTools(enabled);
  const reasons: string[] = [];
  const candidates = config.candidates(role, task.workflow);
  let model: string;
  try {
    model = route(ctx.modelRegistry, candidates, spec.model, thinking, host.capabilities().apis, reasons,
      task.approved?.role === role ? task.approved.model : undefined, unavailable, modelCheck(host));
    if (prior && model !== prior.model) throw Error('Original model no longer eligible. Cannot change pins on resume.');
  } catch (error) {
    if (candidates && reasons.length === candidates.length) task.takeover = role;
    throw error;
  } finally {
    task.routing = [...new Set([...task.routing, ...reasons.map(reason => `${role}: ${reason}`)])].slice(-12);
    save(task);
  }
  const a: Assignment = { name: prior?.name ?? `dstack-${role}-${randomUUID()}`, model, thinking, tools, scope, role, branch,
    previous: prior?.executionId, signature: key, reviewStamp: stamp };
  const context = handoff(task, role, scope);
  signal?.throwIfAborted();
  task.assignments.push(a);
  task.approved = undefined;
  save(task);
  try {
    const started = 'resume' in request ? await host.resume({ executionId: request.resume.executionId!, ...(request.message && { message: request.message }) }) :
      await host.launch({ name: a.name, task: request.task + context.notes, model, thinking, tools, ...(branch && { worktree: { branch } }),
        instructions: context.instructions });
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
    if (!a.executionId && code && /^(?:INVALID_\w+|UNSUPPORTED_\w+|MISSING_AUTH|TOOL_DENIED|TOOL_UNAVAILABLE|MODEL_UNAVAILABLE|NOT_RESUMABLE|CHECKOUT_CHANGED|ENDPOINT_CHANGED|SUPERSEDED|UNCONFIRMED_TOOL|HERDR_UNAVAILABLE|BRANCH_EXISTS)$/.test(code)) {
      task.assignments.splice(task.assignments.indexOf(a), 1);
      if (!prior && candidates && (code === 'MISSING_AUTH' || code === 'MODEL_UNAVAILABLE')) {
        unavailable.set(model, code === 'MISSING_AUTH' ? 'missing authentication' : 'model unavailable');
        return dispatch(host, ctx, config, tasks, task, request, enabled, save, signal, unavailable);
      }
      if (code === 'BRANCH_EXISTS') throw Error(`Worktree branch ${branch} already exists. No child started. Choose a new branch.`);
      if (code === 'HERDR_UNAVAILABLE') throw Error('Legacy Herdr unavailable. Run /dstack doctor inside the parent pane.');
      throw Error(`Host refused dispatch: ${code}. Check configuration and permissions.`);
    }
    a.uncertain = true;
    throw Error('Unconfirmed execution. Reconcile with Herdr before retrying.');
  } finally { save(task); }
}
