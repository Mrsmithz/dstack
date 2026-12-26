import { readFileSync } from 'node:fs';
import { workflows, type Workflow } from './workflows.ts';

export const roles = ['researcher', 'worker', 'reviewer'] as const;
export type Role = typeof roles[number];
export type Config = ReturnType<typeof readConfig>;
type Lists<K extends string> = Partial<Record<K, string[]>>;

function object(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k => !keys.includes(k))) {
    throw Error('Expected an object with supported keys only.');
  }
  return value as Record<string, unknown>;
}

function lists<K extends string>(value: unknown, keys: readonly K[]) {
  const result: Lists<K> = {};
  const input = object(value === undefined ? {} : value, keys);
  for (const key of keys) {
    const ids = input[key];
    if (ids === undefined) continue;
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 3 || new Set(ids).size !== ids.length ||
        ids.some(id => typeof id !== 'string' || !/^[\w][\w.+:-]*(?:\/[\w][\w.+:-]*)*$/.test(id))) {
      throw Error(`Expected 1–3 distinct exact models for ${key}.`);
    }
    result[key] = ids;
  }
  return result;
}

export function readConfig(path: string) {
  let raw = '{}';
  try { raw = readFileSync(path, 'utf8'); }
  catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw Error('Cannot read configuration.');
  }
  let input: unknown;
  try { input = JSON.parse(raw); } catch { throw Error('Malformed JSON.'); }
  return parseConfig(input);
}

export function parseConfig(input: unknown) {
  const { activation = 'manual', maxConcurrentAgents = 3, models = {} } = object(input, ['activation', 'maxConcurrentAgents', 'models']);
  if (activation !== 'manual' && activation !== 'session') throw Error('Expected manual or session activation.');
  if (typeof maxConcurrentAgents !== 'number' || !Number.isSafeInteger(maxConcurrentAgents) || maxConcurrentAgents < 0) {
    throw Error('Expected a nonnegative integer for maxConcurrentAgents.');
  }
  const modelLists = object(models, ['roles', 'workflows']);
  const byRole = lists(modelLists.roles, roles);
  const byWorkflow = lists(modelLists.workflows, workflows);
  return { activation, maxConcurrentAgents, models: { roles: byRole, workflows: byWorkflow },
    candidates: (role: Role, workflow?: Workflow) => byRole[role] ?? (workflow && byWorkflow[workflow]),
  };
}
