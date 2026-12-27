import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Role } from './config.ts';
import { selectWorkflow, type Workflow } from './workflows.ts';
import type { Assignment } from './delegation.ts';

export const outcomes = ['done', 'partial', 'blocked', 'failed'] as const;
export type Outcome = typeof outcomes[number];
export type Decision = { question: string; workflow?: Workflow; model?: string; role?: Role; takeover?: boolean };
export type Task = {
  id: string; objective: string; workflow: Workflow; scope: Workflow; cwd: string;
  progress: string; outstanding: string; independent: boolean; outcome?: Outcome;
  pending?: Decision; approved?: Decision; blocker?: string; takeover?: Role; policy?: string;
  files: Record<string, string>; assignments: Assignment[]; routing: string[];
};

export function startTask(objective: string, cwd: string): Task {
  const workflow = selectWorkflow(objective);
  return { id: randomUUID(), objective, workflow, scope: /^fix\s/i.test(objective) ? 'implement' : workflow,
    cwd, progress: '', outstanding: '', files: {}, assignments: [], routing: [],
    independent: /\b(?:independent|second[- ]party)\s+(?:dstack\s+)?(?:code\s+)?review(?:er)?\b/i.test(objective) };
}

const levels: Record<Workflow, number> = {
  investigate: 0, plan: 0, review: 0, verify: 1, diagnose: 1, implement: 2, optimize: 2, refactor: 2,
};

export function verificationHint(task: Task) {
  if (levels[task.scope] >= levels.verify && levels[task.workflow] < levels.verify && !task.pending && !task.outcome && !task.takeover) {
    return 'For authorized tests, call dstack_step with workflow "verify" before bash. No new approval needed.';
  }
}

export function permits(task: Task, tool: string) {
  if (task.pending || task.outcome || task.takeover) return false;
  if (['read', 'grep', 'ls', 'find'].includes(tool)) return true;
  const level = task.workflow === 'diagnose' && task.scope === 'implement' ? 2 : levels[task.workflow];
  if (tool === 'bash') return level >= 1;
  return level === 2 && (tool === 'edit' || tool === 'write');
}

function fingerprint(path: string) {
  try {
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > 4_194_304) return `${stat.ino}:${stat.size}:${stat.mtimeMs}`;
    return createHash('sha256').update(readFileSync(path)).digest('hex');
  } catch { return 'unavailable'; }
}

export function track(task: Task, file: string) {
  const path = resolve(task.cwd, file);
  task.files[path] = fingerprint(path);
}

export function revalidate(task: Task, cwd: string, policy?: string) {
  if (cwd !== task.cwd) throw Error('Return to the original working directory before resuming.');
  const changed = Object.entries(task.files).filter(([path, value]) => fingerprint(path) !== value);
  const policyChanged = policy !== undefined && policy !== task.policy;
  if (changed.length || policyChanged) {
    for (const [path] of changed) track(task, path);
    task.policy = policy;
    task.approved = undefined;
    const reasons = changed.map(([path]) => path);
    if (policyChanged) reasons.push('routing or Pi tool permissions');
    task.pending = { question: `Working state changed: ${reasons.join(', ')}. Reassess before continuing?` };
    task.outstanding = 'Recheck affected evidence and request any invalidated approval again.';
    task.outcome = 'blocked';
    return false;
  }
  return true;
}

export function approve(task: Task) {
  const decision = task.pending;
  if (!decision) throw Error('No pending approval.');
  if (decision.workflow) task.scope = task.workflow = decision.workflow;
  if (decision.takeover) task.takeover = undefined;
  task.approved = decision;
  task.pending = undefined;
  task.blocker = task.outcome = undefined;
}

export type Step = {
  workflow?: Workflow; completed?: string; outstanding?: string; evidence?: string; outcome?: Outcome;
  approval?: string; model?: string; role?: Role; takeover?: boolean; independentReview?: boolean;
  accept?: string; files?: string[];
};

export function advance(task: Task, step: Step) {
  const draft = structuredClone(task);
  applyStep(draft, step);
  Object.assign(task, draft);
}

function applyStep(task: Task, step: Step) {
  if (task.pending || task.outcome) throw Error('Paused or finished. Wait for the developer.');
  if (step.independentReview) task.independent = true;
  if (step.approval) {
    if (step.outcome || step.accept) throw Error('Request one decision at a time.');
    if (step.takeover && (!task.takeover || (task.independent && task.takeover === 'reviewer'))) throw Error('Direct takeover is not permitted.');
    if (step.model && !step.role) throw Error('Specify the delegated role for escalation.');
    if ([step.model, step.takeover, step.workflow].filter(Boolean).length > 1) throw Error('Request one decision at a time.');
    task.pending = { question: step.approval, workflow: step.workflow, model: step.model, role: step.role, takeover: step.takeover };
    task.approved = undefined;
    task.outcome = 'blocked';
  } else if (step.workflow) {
    if (levels[step.workflow] > levels[task.scope]) throw Error('Scope expansion requires developer approval.');
    task.workflow = step.workflow;
  }
  if (step.accept) {
    const assignment = task.assignments.find(a => a.executionId === step.accept);
    if (!assignment || assignment.outcome !== 'completed' || !step.evidence?.trim()) throw Error('Inspect completed work and provide acceptance evidence.');
    assignment.accepted = true;
  }
  for (const file of step.files ?? []) track(task, file);
  task.progress = step.completed ?? task.progress;
  task.outstanding = step.outstanding ?? task.outstanding;
  if (step.outcome === 'done') {
    if (task.assignments.some(a => a.outcome === 'rejected')) throw Error('Cannot accept rejected execution results.');
    if (!step.evidence?.trim() || task.outstanding.trim() || task.takeover) throw Error('Completion requires evidence and no outstanding checks.');
    if (task.independent && !task.assignments.some(a => a.role === 'reviewer' && a.accepted)) throw Error('Required independent review is missing.');
    if (task.assignments.some(a => !a.outcome || (a.outcome === 'completed' && !a.accepted))) throw Error('Resolve and assess outstanding assignments first.');
  }
  if (step.outcome) {
    task.outcome = step.outcome;
    if (step.outcome === 'done') task.blocker = undefined;
    if (step.evidence) task.progress = [task.progress, step.evidence].filter(Boolean).join(' · ');
  }
}
