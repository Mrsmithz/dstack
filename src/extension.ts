import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { readConfig, roles } from './config.ts';
import { guidance, selectWorkflow, workflows, type Workflow } from './workflows.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const modeEntry = 'dstack.activation';
const readTools = new Set(['read', 'grep', 'find', 'ls']);
const checkTools = new Set([...readTools, 'bash']);
const directTools = new Set([...checkTools, 'write', 'edit']);

function allowedTools(workflow: Workflow, task: string) {
  switch (workflow) {
    case 'investigate': case 'plan': case 'review': return readTools;
    case 'diagnose': return /^fix\s/i.test(task.trim()) ? directTools : checkTools;
    case 'verify': return checkTools;
    default: return directTools;
  }
}

export default function dstack(pi: ExtensionAPI) {
  let config: ReturnType<typeof readConfig> | undefined;
  let load = guidance(root);
  let sessionMode = false;
  let active: { workflow: Workflow; tools: ReadonlySet<string> } | undefined;
  let error = '';

  function display(ctx: ExtensionContext) {
    const label = active?.workflow ?? (sessionMode ? 'on' : undefined);
    ctx.ui.setStatus('dstack', label && `dstack · ${label}`);
  }

  function restoreMode(ctx: ExtensionContext) {
    const entry = ctx.sessionManager.getBranch().findLast(e => e.type === 'custom' && e.customType === modeEntry);
    const override = entry?.type === 'custom' ? entry.data : undefined;
    sessionMode = !!config && (typeof override === 'boolean' ? override : config.activation === 'session');
    display(ctx);
  }

  pi.on('session_start', (_, ctx) => {
    active = undefined;
    config = undefined;
    error = '';
    load = guidance(root);
    try {
      config = readConfig(join(homedir(), '.pi/agent/dstack/config.json'));
    } catch (cause) {
      error = `dstack disabled: ~/.pi/agent/dstack/config.json: ${(cause as Error).message} Fix it and run /reload.`;
      ctx.ui.notify(error, 'error');
    }
    restoreMode(ctx);
  });
  pi.on('session_tree', (_, ctx) => restoreMode(ctx));
  pi.on('session_shutdown', (_, ctx) => ctx.ui.setStatus('dstack', undefined));

  function status(ctx: ExtensionContext) {
    if (!config) return error;
    const mode = sessionMode ? 'session' : active ? 'single task' : 'off';
    const parent = ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : 'not selected';
    return [
      `dstack · ${mode}${active ? ` · ${active.workflow}` : ''}`, `Parent: ${parent}`,
      'Direct execution only. No delegated models selected.',
      ...roles.map(role => `${role} candidates: ${config?.candidates(role, active?.workflow)?.join(', ') ?? 'not configured'}`),
    ].join('\n');
  }

  pi.registerCommand('dstack', {
    description: 'Run a workflow or set session activation (on, off, status)',
    getArgumentCompletions(prefix) {
      return ['on', 'off', 'status', ...workflows].filter(name => name.startsWith(prefix.toLowerCase()))
        .map(name => ({ value: name, label: name }));
    },
    async handler(args, ctx) {
      const task = args.trim();
      if (!config || !task || task === 'status') return ctx.ui.notify(status(ctx), config ? 'info' : 'error');
      if (active || !ctx.isIdle()) return ctx.ui.notify('Wait for the current run to finish or interrupt it first.', 'warning');
      if (task === 'on' || task === 'off') {
        sessionMode = task === 'on';
        pi.appendEntry(modeEntry, sessionMode);
        display(ctx);
        return ctx.ui.notify(`dstack ${task} for this session.`, 'info');
      }
      const workflow = selectWorkflow(task);
      if (task.toLowerCase() === workflow) return ctx.ui.notify(`Usage: /dstack ${workflow} <task>`, 'warning');
      pi.sendUserMessage(`/dstack ${task}`, { expandPromptTemplates: false });
    },
  });

  function requested(text: string) {
    if (!config) return;
    const command = '/dstack ';
    if (!sessionMode && !text.startsWith(command)) return;
    const task = text.startsWith(command) ? text.slice(command.length) : text;
    const workflow = selectWorkflow(task);
    return { workflow, tools: allowedTools(workflow, task) };
  }

  pi.on('input', (event, ctx) => {
    const request = requested(event.text);
    if (!request || event.streamingBehavior) return;
    try {
      load(request.workflow);
    } catch (cause) {
      ctx.ui.notify(`dstack blocked: ${(cause as Error).message}`, 'error');
      return { action: 'handled' };
    }
  });

  pi.on('before_agent_start', (event, ctx) => {
    if (event.messageType !== 'user') return;
    const request = requested(event.prompt);
    if (!request) return;
    try {
      const instructions = load(request.workflow);
      active = request;
      display(ctx);
      return { systemPrompt: `${event.systemPrompt}\n\n${instructions}` };
    } catch (cause) {
      ctx.abort();
      ctx.ui.notify(`dstack blocked: ${(cause as Error).message}`, 'error');
    }
  });

  pi.on('tool_call', event => {
    if (active && !active.tools.has(event.toolName)) {
      return { block: true, reason: `dstack ${active.workflow} does not permit ${event.toolName}.` };
    }
  });

  pi.on('agent_settled', (_, ctx) => {
    if (!active) return;
    active = undefined;
    display(ctx);
  });
}
