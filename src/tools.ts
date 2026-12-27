import type { ExtensionAPI, ExtensionToolContext } from '@earendil-works/pi-coding-agent';
import { Type, type Static, type TSchema } from 'typebox';
import { roles } from './config.ts';
import { catalog, type ModelCheck } from './routing.ts';
import { outcomes } from './task.ts';
import { workflows } from './workflows.ts';

const text = Type.String({ minLength: 1, pattern: '\\S' });
const paths = Type.Array(text, { maxItems: 100 });
const strict = { additionalProperties: false };
const choice = <T extends string>(names: readonly T[]) => Type.Union(names.map(n => Type.Literal(n)));
const step = Type.Object({ workflow: Type.Optional(choice(workflows)), completed: Type.Optional(text),
  outstanding: Type.Optional(Type.String()), evidence: Type.Optional(text), outcome: Type.Optional(choice(outcomes)),
  approval: Type.Optional(text), model: Type.Optional(text), role: Type.Optional(choice(roles)),
  takeover: Type.Optional(Type.Boolean()), independentReview: Type.Optional(Type.Boolean()),
  accept: Type.Optional(text), files: Type.Optional(paths) }, strict);
const delegate = Type.Object({ role: choice(roles), task: text, model: Type.Optional(text),
  thinking: choice(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const),
  scope: Type.Optional(paths), branch: Type.Optional(text), repeatReason: Type.Optional(text) }, strict);
const control = Type.Object({ action: choice(['cancel', 'interrupt', 'resume', 'result'] as const), executionId: text,
  message: Type.Optional(text), offset: Type.Optional(Type.Integer({ minimum: 0 })) }, strict);

export class AwaitDelivery {
  readonly details: unknown;
  constructor(details: unknown) { this.details = details; }
}

type Handler<T extends TSchema> = (input: Static<T>, ctx: ExtensionToolContext, signal?: AbortSignal) => unknown;
export const taskTools = ['dstack_step', 'dstack_delegate', 'dstack_control', 'dstack_catalog'];
export const setupTools = ['dstack_preview', 'dstack_catalog'];

export function register(pi: ExtensionAPI, handlers: { inspector(ctx: ExtensionToolContext): ModelCheck | undefined; step: Handler<typeof step>; delegate: Handler<typeof delegate>;
  control: Handler<typeof control>; preview: (patch: string, ctx: ExtensionToolContext) => string; enabled(name: string): boolean }) {
  function tool<T extends TSchema>(name: string, description: string, parameters: T, handler: Handler<T>) {
    pi.registerTool({ name, label: name, description, parameters, exposure: 'model-only', defaultActive: false,
      executionMode: 'sequential', async execute(_, request, signal, __, ctx) {
        if (!handlers.enabled(name)) throw Error('Not active.');
        const result = await handler(request, ctx, signal);
        const details = result instanceof AwaitDelivery ? result.details : result;
        return { terminate: result instanceof AwaitDelivery, content: [{ type: 'text', text: typeof details === 'string' ? details : JSON.stringify(details) }], details };
      } });
  }
  tool('dstack_step', 'Change workflow within the requested task without approval, checkpoint progress, pause for a critical decision via approval, or finish with evidence. Set outstanding to empty when verified. To accept a completed report, set accept to its execution ID and evidence to your inspection findings. files tracks relevant paths for recovery.', step, handlers.step);
  tool('dstack_delegate', 'Start a standalone assignment only when useful. Provide scope paths for workers. Dispatch ends the turn for automatic delivery; batch independent assignments together. Parallel writers need distinct branches. Omit model for configured routing. Use repeatReason only for justified repeats of completed work. Never retry uncertain work.', delegate, handlers.delegate);
  tool('dstack_control', 'Read a completed report page (use nextOffset, never poll), interrupt, cancel or explicitly resume a task execution after checking its effects. Resume preserves permissions. Cancellation is not rollback.', control, handlers.control);
  tool('dstack_catalog', 'Discover exact physical model IDs by substring and offset. Configured auth does not prove access.',
    Type.Object({ filter: Type.Optional(Type.String()), offset: Type.Optional(Type.Integer({ minimum: 0 })) }, strict),
    ({ filter, offset }, ctx) => catalog(ctx.modelRegistry, filter, offset, handlers.inspector(ctx)));
  tool('dstack_preview', 'Preview a JSON merge patch string. Keys: activation (manual/session), maxConcurrentAgents, models.roles (researcher/worker/reviewer), models.workflows (investigate/diagnose/implement/refactor/review/verify/plan/optimize). Each model list: 1–3 exact IDs. null removes an entry. Never saves.',
    Type.Object({ patch: text }, strict), ({ patch }, ctx) => handlers.preview(patch, ctx));
}
