import { getSupportedThinkingLevels, type ModelThinkingLevel } from '@earendil-works/pi-ai';
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import type { Config } from './config.ts';

export type Registry = Pick<ExtensionContext['modelRegistry'], 'getAll' | 'hasConfiguredAuth'>;
type Model = ReturnType<Registry['getAll']>[number];
export type ModelCheck = (selector: string) => { thinking: ModelThinkingLevel[]; error?: string };
const full = (m: Model) => `${m.provider}/${m.id}`;

function lookup(all: Model[], name: string) {
  const matches = all.filter(m => (name.includes('/') ? full(m) : m.id) === name);
  if (matches.length > 1) throw Error(`Ambiguous model ${name}. Specify provider/model.`);
  const model = matches[0];
  if (model?.api === 'pi-virtual') throw Error('Virtual models cannot be pinned. Choose a physical model.');
  return model;
}

export function validateLists(config: Config, registry: Registry) {
  const lists = [...Object.values(config.models.roles), ...Object.values(config.models.workflows)];
  if (!lists.length) return;
  const all = registry.getAll();
  for (const ids of lists) {
    const resolved = ids.map(id => {
      const model = lookup(all, id);
      return model ? full(model) : id;
    });
    if (new Set(resolved).size !== ids.length) throw Error('Duplicate models after resolving short IDs.');
  }
}

function thinkingLevels(model: Model) {
  const levels = getSupportedThinkingLevels(model);
  // Pi advertises minimal but maps it to low for adaptive Anthropic models.
  return model.api === 'anthropic-messages' ? levels.filter(level => level !== 'minimal') : levels;
}

function details(model: Model, registry: Registry, inspect?: ModelCheck) {
  const id = full(model);
  const check = inspect?.(id);
  return { model: id, api: model.api, configured: registry.hasConfiguredAuth(model),
    thinking: check?.thinking ?? thinkingLevels(model), compatibility: check ? check.error ?? 'supported' : 'unverified' };
}

export function configuredModels(config: Config, registry: Registry, inspect?: ModelCheck) {
  const all = registry.getAll();
  const lines: string[] = [];
  for (const lists of [config.models.roles, config.models.workflows]) {
    for (const [key, ids] of Object.entries(lists)) {
      for (const id of ids) {
        const model = lookup(all, id);
        if (!model) { lines.push(`${key}: ${id} — not in catalog`); continue; }
        const info = details(model, registry, inspect);
        lines.push(`${key}: ${info.model} · ${info.api} · ${info.configured ? 'auth configured' : 'missing authentication'} · ${info.compatibility} · effort: ${info.thinking.join('/') || 'none'}`);
      }
    }
  }
  return lines;
}

export function catalog(registry: Registry, filter = '', offset = 0, inspect?: ModelCheck) {
  const models = registry.getAll().filter(m => m.api !== 'pi-virtual' && full(m).includes(filter));
  const configured = models.filter(m => registry.hasConfiguredAuth(m));
  const ordered = [...configured, ...models.filter(m => !registry.hasConfiguredAuth(m))];
  return { total: ordered.length, configured: configured.length, offset,
    models: ordered.slice(offset, offset + 25).map(m => ({ ...details(m, registry, inspect),
      ...(m.cost.input > 0 && m.cost.output > 0 && { listedPerMillion: [m.cost.input, m.cost.output] }),
    })) };
}

export function route(registry: Registry, configured: string[] | undefined, requested: string | undefined,
  thinking: ModelThinkingLevel, apis: readonly string[], reasons: string[], approved?: string,
  unavailable = new Map<string, string>(), inspect?: ModelCheck) {
  if (!configured && !requested) throw Error('Choose an economical exact model from dstack_catalog. Unknown cost is not zero.');
  const all = registry.getAll();
  const choices = (configured ?? [requested!]).map(id => ({ id, model: lookup(all, id) }));
  const target = requested ? lookup(all, requested) : undefined;
  if (requested && !choices.some(c => c.id === requested || (target && c.model === target))) {
    throw Error('Requested model is outside the configured list.');
  }
  for (const { id, model } of choices) {
    const reason = model && unavailable.get(full(model));
    if (!model || reason || !registry.hasConfiguredAuth(model)) {
      reasons.push(`${id}: ${reason ?? (model ? 'missing authentication' : 'not in catalog')}`);
      continue;
    }
    const selected = full(model);
    if (target && model !== target && !unavailable.has(full(target)) && registry.hasConfiguredAuth(target)) {
      if (approved !== full(target)) throw Error(`Approval required to move beyond ${selected} to ${full(target)}.`);
      continue;
    }
    if (!apis.includes(model.api)) {
      const hint = model.api === 'anthropic-messages' ? ' Install pi-herdr-agents-lite 0.5.0 or later and /reload.' : '';
      throw Error(`${selected}: unsupported host API ${model.api}.${hint}`);
    }
    const check = inspect?.(selected);
    if (check?.error) throw Error(`${selected}: ${check.error}. Check /dstack doctor.`);
    const levels = check?.thinking ?? thinkingLevels(model);
    if (!levels.includes(thinking)) throw Error(`${selected}: choose a supported thinking level: ${levels.join(', ')}.`);
    return selected;
  }
  throw Error('No eligible model. Check authentication or /setup-dstack.');
}
