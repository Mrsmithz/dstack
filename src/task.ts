import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Role } from './config.ts';
import { selectWorkflow, type Workflow } from './workflows.ts';
import { invalidateReviews } from './review.ts';
import type { Assignment } from './delegation.ts';

export const outcomes = ['done', 'partial', 'blocked', 'failed'] as const;
export type Outcome = typeof outcomes[number];
export type Decision = { question: string; workflow?: Workflow; model?: string; role?: Role; takeover?: boolean };
export type Task = {
  id: string; objective: string; workflow: Workflow; cwd: string;
  progress: string; outstanding: string; independent: boolean; outcome?: Outcome;
  pending?: Decision; approved?: Decision; blocker?: string; takeover?: Role; policy?: string;
  files: Record<string, string>; assignments: Assignment[]; routing: string[];
};

function requiresReview(objective: string) {
  const review = /\b(?:independent|second[- ]party)\s+(?:dstack\s+)?(?:code\s+)?review(?:er)?\b/gi;
  for (const match of objective.matchAll(review)) {
    const before = objective.slice(0, match.index).trimEnd().replace(/\s+(?:an?|the)$/i, '');
    const after = objective.slice(match.index + match[0].length).trimStart();
    if (/\b(?:not|don't|never|cannot|can't)\b[^.;,!?]*\b(?:skip|without)$/i.test(before)) return true;
    if (/\b(?:no|skip|without|do not require|don't require)$/i.test(before)) continue;
    if (/^(?:is\s+not|isn't|not)\s+(?:required|needed|necessary)\b/i.test(after)) continue;
    return true;
  }
  return false;
}

export function startTask(objective: string, cwd: string): Task {
  return { id: randomUUID(), objective, workflow: selectWorkflow(objective),
    cwd, progress: '', outstanding: '', files: {}, assignments: [], routing: [],
    independent: requiresReview(objective) };
}

function fingerprint(path: string) {
  try {
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > 4_194_304) return `${stat.ino}:${stat.size}:${stat.mtimeMs}`;
    return createHash('sha256').update(readFileSync(path)).digest('hex');
  } catch { return 'unavailable'; }
}

export function track(task: Task, file: string, written = false) {
  const path = resolve(task.cwd, file);
  const value = fingerprint(path);
  if (value === task.files[path]) return false;
  if (written || path in task.files) invalidateReviews(task, true);
  task.files[path] = value;
  return true;
}

export function revalidate(task: Task, cwd: string, policy?: string) {
  if (cwd !== task.cwd) throw Error('Return to the original working directory before resuming.');
  const changed = Object.entries(task.files).filter(([path, value]) => fingerprint(path) !== value);
  invalidateReviews(task, changed.length > 0);
  const policyChanged = policy !== undefined && policy !== task.policy;
  if (changed.length || policyChanged) {
    for (const [path] of changed) track(task, path);
    task.policy = policy;
    const reasons = changed.map(([path]) => path);
    if (policyChanged) reasons.push('routing or Pi tool permissions');
    const changes = `Working state changed: ${reasons.join(', ')}.`;
    task.outstanding = [task.outstanding, changes, 'Recheck affected evidence before continuing.'].filter(Boolean).join(' ');
    if (!task.pending && !task.approved) return true;
    task.approved = undefined;
    task.pending = { question: `${changes} Reassess and request any invalidated approval again?` };
    task.outcome = 'blocked';
    return false;
  }
  return true;
}

export function approve(task: Task) {
  const decision = task.pending;
  if (!decision) throw Error('No pending approval.');
  if (decision.workflow) task.workflow = decision.workflow;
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
  if (step.accept || step.outcome === 'done') {
    const changed = Object.entries(task.files).some(([path, value]) => fingerprint(path) !== value);
    invalidateReviews(task, changed);
  }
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
    task.workflow = step.workflow;
  }
  if (step.accept) {
    const assignment = task.assignments.find(a => a.executionId === step.accept);
    if (!assignment || assignment.outcome !== 'completed' || !step.evidence?.trim()) throw Error('Inspect completed work and provide acceptance evidence.');
    if (assignment.stale) throw Error('Review is stale. Request a fresh review of the current changes.');
    assignment.accepted = true;
    assignment.evidence = step.evidence.trim().slice(0, 180);
  }
  for (const file of step.files ?? []) track(task, file);
  task.progress = step.completed ?? task.progress;
  task.outstanding = step.outstanding ?? task.outstanding;
  if (step.outcome === 'done') {
    if (task.assignments.some(a => a.outcome === 'rejected')) throw Error('Cannot accept rejected execution results.');
    if (!step.evidence?.trim() || task.outstanding.trim() || task.takeover) throw Error('Completion requires evidence and no outstanding checks.');
    const stale = task.assignments.some(a => a.stale && a.outcome === 'completed');
    if ((task.independent || stale) && !task.assignments.some(a => a.role === 'reviewer' && a.accepted && !a.stale)) {
      throw Error(stale ? 'Review is stale. Request a fresh review.' : 'Required independent review is missing.');
    }
    if (task.assignments.some(a => !a.outcome || (a.outcome === 'completed' && !a.accepted && !a.stale))) throw Error('Resolve and assess outstanding assignments first.');
  }
  if (step.outcome) {
    task.outcome = step.outcome;
    if (step.outcome === 'done') task.blocker = undefined;
    if (step.evidence) task.progress = [task.progress, step.evidence].filter(Boolean).join(' · ');
  }
}
