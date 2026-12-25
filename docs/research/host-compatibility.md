# Can supported pi-herdr-agents interfaces enforce dstack’s delegation policies?

**No, not in full.** A dstack tool can launch and supervise an ordinary child on either backend. Neither backend gives that tool a supported way to require the physical model to match before the first and every subsequent request. Under the [routing decision](https://github.com/Mrsmithz/dstack/issues/10#issuecomment-8057894214) and [conditional host choice](https://github.com/Mrsmithz/dstack/issues/12#issuecomment-8058963270), block dstack delegation on these versions even without configured model lists. This does not block direct work or authorize the parent to replace required independent review.

Static review of [Pi 1.11.0][pi], [pi-herdr-agents 3.12.1][host] and its [pinned engine][pin], `@nubl/maestro` 0.1.2. Supported means a public contract; unsupported means the required control is missing from that surface; unverified means the evidence does not establish the guarantee. Engine internals explain observed control flow, not integration APIs. No provider probes, live configuration changes or backend runtime tests.

## 1. Programmatic launch and supervision — supported from a Pi tool

Pi gives a registered tool’s `execute` handler `ctx.tools` and `ctx.executeTool(name, args)`. A deferred tool is callable when registered even before the model loads its declaration. Neither `pi.getAllTools()` metadata nor a slash command’s context is that dispatcher. Check the callable set and source, not just a matching name. Nested calls pass through tool hooks and carry `parentToolCallId`; inspect both Pi errors and host refusal details. [Pi contexts][contexts] · [exposure and nested calls][calls] · [host loading][loading] · [launch source][launch]

Call `subagent` with `name`, `task`, `fork: false`, `persistent: false`, a nonempty `tools` allowlist and one exact `provider/model-id`. Omit `agent` to avoid named-role lookup. Bare `systemPrompt` is role text in the first message, not a privileged system policy. The host needs a file-backed parent session. The acknowledgement is not completion. Observe custom `subagent_result` messages through Pi message events, and use the host’s interrupt/cancel tools for control. A help request is not success. Do not treat child prose as host evidence. [Parameters][params] · [launch source][launch] · [delivery][delivery] · [Pi message events][messages] · [cancellation][cancel]

Legacy and Core share this ordinary-child interface. Core lacks managed worktrees and legacy UI placement; do not switch backends on error. Windows support is experimental for ordinary legacy launches; the host refuses Core and managed worktrees there. Block work needing unavailable isolation. [Backend capabilities][backends] · [platforms][platforms]

## 2. Actual model before work and on every request — unsupported on both

The host passes `--model` to another Pi process. Its transcript-derived model report is retrospective. A catalog or configured-auth check does not prove provider access. Pi distinguishes selection from dispatch: a virtual selection can choose a different physical model for user requests, continuations and retries. Even a matching `ctx.model` is not universally proof of dispatch. Reject ambiguous or virtual routes rather than inferring a physical pin. [Child command][command] · [model reporting][delivery] · [fallback and access][fallback] · [virtual routing][virtual]

Pi can implement a router for requests made **through that router**. The public launch parameters do not require the child to load a trusted dstack guard, attest its route before work or keep that guard authoritative. Parent hooks do not run in the child. `before_provider_request` transforms payloads; handler exceptions are reported and processing continues. It is not a documented fail-closed model veto. [Virtual routing][virtual] · [parameters][params] · [payload hook][payload] · [exception handling][runner]

**Minimum missing contract:** require a child-side physical provider/model constraint before dispatch, reject any mismatch before sending, and keep the constraint through follow-ups and retries. Provide the parent with trusted startup and mismatch evidence. A final model field alone cannot meet this requirement.

## 3. Ordinary-child concurrency — conditional locally; recovery unverified

The [budget decision](https://github.com/Mrsmithz/dstack/issues/11#issuecomment-8058269452) limits one orchestrator’s simultaneous children, not all Herdr users. `persistent.maxAgents` protects persistent specialists only. Legacy pane grouping is layout, not admission control. Pi can execute sibling tools concurrently. [Host limits][limits] · [pane grouping][panes] · [Pi tool hooks][hooks]

A single orchestrator can reserve a slot synchronously before awaiting dispatch, refuse at zero, wait at capacity and count pending launches, replacements and retries. Enforce one launch path: gate direct and nested host launches and resumes while active, not just the wrapper. Hiding a deferred tool is insufficient. Release once on definitive non-start or confirmed termination; correlate each attempt and ignore duplicate delivery. Interrupt, `requested`, `unconfirmed`, ambiguous errors and uncertain dispatch are not release signals. Keep the reservation even when no owner ID returned if execution is possible. [Nested calls][calls] · [uncertainty][uncertain] · [cancel states][cancel]

Watchers can outlive a Pi reload. A fresh counter cannot prove capacity. No supported atomic inventory of pending and running ordinary children was established for recovery. Preserve unresolved reservations in checkpoints and stop admitting work when ownership cannot be reconciled. A stable attempt identity and authoritative reconciliation of pending, live and terminal states would permit safe recovery without permanently losing capacity. [Host lifecycle][delivery] · [uncertain ownership][uncertain]

## 4. No nesting — supported for filtered Pi tools, not a sandbox

A nonempty exact `tools` list becomes `--tools`; the host adds required protocol tools such as `caller_ping`. Omission or an empty list is not deny-all. Exclude launch, resume, alternate delegation tools and unrestricted proxies. Tool search cannot reload host tools removed by the allowlist. `spawning: false` is a named-role policy, not a bare-launch switch; the default depth of three allows grandchildren. [Allowlist construction][allow] · [child command][command] · [host filtering][loading] · [depth][limits] · [bare parameters][params]

A process-capable tool such as `bash` can start other programs. A tool allowlist does not prove process isolation or path-scoped writes. Where a role needs such powers and nondelegation cannot be enforced, block it or require a restricted execution capability. Do not rely on the role prompt. [Host warning about shell access][shell]

## 5. Retries and substitution — separate three mechanisms

- **Host fallback: controllable.** One explicit candidate leaves no next candidate. Never send dstack’s list, a task alias or an implicit default. Host fallback can otherwise follow a running-child error, broader than confirmed unavailability. Uncertain dispatch does not advance the list. [Host fallback][fallback] · [candidate loop][attempts] · [retry predicate][predicate]
- **Acceptance retries: controllable.** Omit `accept`; its optional check defaults to one extra child turn. Retrying supervision of an uncertain owner is not relaunching the work. [Parameters][params] · [uncertain ownership][uncertain]
- **Pi request retries: not controlled by these launch arguments.** Pi distinguishes automatic agent retries (default enabled, three retries) from provider retries (default zero). A request retry is not necessarily a replay of the task. These settings neither authorize a new work attempt nor prove route stability. A per-launch retry control would be needed to prohibit all automatic request retries; the current policy requires route enforcement and no automatic work replay. [Pi retry settings][retry] · [parameters][params]

Keep availability fallback in dstack. Advance only on confirmed unavailability within the applicable list and only after ruling out duplicate work. Reconcile uncertain or partially executed attempts first. An unexpected substitution, ambiguous error or poor answer is not authority to advance. Where a provider failure cannot be classified reliably, stop rather than infer eligibility from child prose. [Routing decision](https://github.com/Mrsmithz/dstack/issues/10#issuecomment-8057894214) · [host evidence boundaries][delivery]

[pi]: https://github.com/earendil-works/pi/tree/v1.11.0/packages/coding-agent
[host]: https://github.com/giuseppecrj/pi-herdr-agents/tree/v3.12.1
[pin]: https://github.com/giuseppecrj/pi-herdr-agents/blob/v3.12.1/package.json#L78
[contexts]: https://github.com/earendil-works/pi/blob/v1.11.0/packages/coding-agent/docs/extensions.md#L1165
[calls]: https://github.com/earendil-works/pi/blob/v1.11.0/packages/coding-agent/docs/extensions.md#L2791-L2828
[loading]: https://github.com/giuseppecrj/pi-herdr-agents/blob/v3.12.1/docs/tools.md#L75-L87
[launch]: https://unpkg.com/@nubl/maestro@0.1.2/dist/pi-extension/subagents/launch-tools.js#L45-L232
[params]: https://github.com/giuseppecrj/pi-herdr-agents/blob/v3.12.1/docs/tools.md#L190-L230
[delivery]: https://github.com/giuseppecrj/pi-herdr-agents/blob/v3.12.1/docs/tools.md#L95-L113
[messages]: https://github.com/earendil-works/pi/blob/v1.11.0/packages/coding-agent/docs/extensions.md#L752-L761
[cancel]: https://github.com/giuseppecrj/pi-herdr-agents/blob/v3.12.1/docs/tools.md#L430-L454
[backends]: https://github.com/giuseppecrj/pi-herdr-agents/blob/v3.12.1/docs/configuration.md#L68-L94
[platforms]: https://github.com/giuseppecrj/pi-herdr-agents/blob/v3.12.1/README.md#L50
[command]: https://unpkg.com/@nubl/maestro@0.1.2/dist/maestro/adapters/pi/launch.js#L482-L510
[fallback]: https://github.com/giuseppecrj/pi-herdr-agents/blob/v3.12.1/README.md#L188-L198
[virtual]: https://github.com/earendil-works/pi/blob/v1.11.0/packages/coding-agent/docs/virtual-models.md#L17-L86
[payload]: https://github.com/earendil-works/pi/blob/v1.11.0/packages/coding-agent/docs/extensions.md#L864-L877
[runner]: https://unpkg.com/@earendil-works/pi-coding-agent@1.11.0/dist/core/extensions/runner.js#L1081-L1109
[limits]: https://github.com/giuseppecrj/pi-herdr-agents/blob/v3.12.1/docs/configuration.md#L362-L370
[panes]: https://github.com/giuseppecrj/pi-herdr-agents/blob/v3.12.1/docs/configuration.md#L622
[hooks]: https://github.com/earendil-works/pi/blob/v1.11.0/packages/coding-agent/docs/extensions.md#L973-L988
[uncertain]: https://github.com/giuseppecrj/pi-herdr-agents/blob/v3.12.1/docs/tools.md#L293-L312
[allow]: https://unpkg.com/@nubl/maestro@0.1.2/dist/maestro/adapters/pi/launch-command.js#L40-L56
[shell]: https://github.com/giuseppecrj/pi-herdr-agents/blob/v3.12.1/docs/tools.md#L248-L255
[attempts]: https://unpkg.com/@nubl/maestro@0.1.2/dist/maestro/runtime/run-session.js#L142-L150
[predicate]: https://unpkg.com/@nubl/maestro@0.1.2/dist/maestro/runtime/run-session.js#L263-L270
[retry]: https://github.com/earendil-works/pi/blob/v1.11.0/packages/coding-agent/docs/settings.md#L132-L140
