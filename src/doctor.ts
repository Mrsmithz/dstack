import { VERSION, type ExtensionAPI } from '@earendil-works/pi-coding-agent';
import type { Config } from './config.ts';
import { connect, liteTools, modelCheck } from './delegation.ts';
import { configuredModels, type Registry } from './routing.ts';

export async function doctor(pi: Pick<ExtensionAPI, 'events' | 'getActiveTools'>, ctx: { isProjectTrusted(): boolean; modelRegistry: Registry }, config: Config) {
  const lines = [`Pi ${VERSION} · offline checks only`, `Active coding tools: ${liteTools(pi.getActiveTools()).join(', ') || 'none'}`];
  if (!config.maxConcurrentAgents) lines.push('Delegation disabled: maxConcurrentAgents = 0.');
  let inspect;
  if (!ctx.isProjectTrusted()) lines.push('Delegation unavailable: project not trusted.');
  else {
    try {
      const host = connect(pi);
      lines.push(`Lite API v${host.apiVersion}: ${host.capabilities().apis.join(', ')}`);
      inspect = modelCheck(host);
      if (host.health) {
        const check = await host.health();
        lines.push(check.error ?? `Legacy Herdr workspace: ${check.workspace}`);
        if (check.missing.length) lines.push(`Missing executables: ${check.missing.join(', ')}`);
      }
      if (!inspect || !host.health) lines.push('Install Lite 0.6.0 or later for full diagnostics.');
    } catch { lines.push('Cannot verify the host. Enable one compatible pi-herdr-agents-lite and /reload.'); }
  }
  const models = configuredModels(config, ctx.modelRegistry, inspect);
  lines.push(...models);
  if (!models.length) {
    const candidates = ctx.modelRegistry.getAll().filter(m => m.api !== 'pi-virtual' && ctx.modelRegistry.hasConfiguredAuth(m));
    const compatible = inspect && candidates.filter(m => inspect(`${m.provider}/${m.id}`).thinking.length > 0);
    lines.push(`Budget-aware: ${candidates.length} models with configured authentication${compatible ? `, ${compatible.length} compatible` : ''}.`);
  }
  lines.push('Configured authentication does not prove provider access.');
  return lines.join('\n');
}
