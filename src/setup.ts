import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseConfig, readConfig } from './config.ts';
import { configuredModels, validateLists, type ModelCheck, type Registry } from './routing.ts';

function source(file: string) {
  try { return readFileSync(file, 'utf8'); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw Error('Cannot read dstack configuration.');
  }
}

function patch(previous: unknown, changes: unknown): unknown {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return changes;
  const result: Record<string, unknown> = { ...(previous && typeof previous === 'object' ? previous : {}) };
  for (const [key, value] of Object.entries(changes)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') throw Error('Unsupported key.');
    if (value === null) delete result[key];
    else result[key] = patch(result[key], value);
  }
  return result;
}

export function setup(file: string) {
  const original = source(file);
  readConfig(file);
  const current: unknown = JSON.parse(original || '{}');
  let proposal: string | undefined;
  return {
    prompt: `Configure dstack only. Current settings: ${JSON.stringify(current)}. Ask preferences. Offer economical, balanced, quality-first or custom choices as editable explicit lists. Inspect dstack_catalog; configured auth is not proof of access. Do not invent prices. Prefer exact provider/model names supported by the installed host. Use compatibility and thinking from dstack_catalog. Avoid unsupported choices; explain unverified compatibility and missing auth. Use dstack_preview with a JSON merge patch; preserve unrelated settings. Show changes and ask the developer to type yes to save, or cancel. Only the developer can save.`,
    pending: () => !!proposal,
    discard() { proposal = undefined; },
    preview(json: string, registry: Registry, inspect?: ModelCheck) {
      proposal = undefined;
      let changes: unknown;
      try { changes = JSON.parse(json); } catch { throw Error('Invalid JSON patch.'); }
      const next = patch(current, changes);
      const config = parseConfig(next);
      validateLists(config, registry);
      if (source(file) !== original) throw Error('Configuration changed. Restart /setup-dstack.');
      const checks = configuredModels(config, registry, inspect);
      proposal = JSON.stringify(next, null, 2) + '\n';
      return `Before:\n${JSON.stringify(current, null, 2)}\nProposed:\n${proposal}${checks.length ? checks.join('\n') + '\n' : ''}Type yes to save or cancel to discard.`;
    },
    save(registry: Registry) {
      if (!proposal || source(file) !== original) throw Error('Preview expired. Restart /setup-dstack.');
      validateLists(parseConfig(JSON.parse(proposal)), registry);
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      const temp = `${file}.${randomUUID()}`;
      try {
        writeFileSync(temp, proposal, { flag: 'wx', mode: 0o600 });
        renameSync(temp, file);
        proposal = undefined;
      } finally { rmSync(temp, { force: true }); }
    },
  };
}
