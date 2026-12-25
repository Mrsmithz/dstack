# Existing Pi pstack: activation, costs, and reuse boundaries

Research requested by [What does the existing Pi pstack port load and delegate?](https://github.com/Mrsmithz/dstack/issues/3), in the context of [Design dstack: budget-conscious engineering workflows for Pi and Herdr](https://github.com/Mrsmithz/dstack/issues/1). Scope is the locally installed package, not a claim about every release.

## Snapshot and evidence

The inspected installation is `@casualjim/pi-pstack` **0.1.36**, Node `>=22`, MIT, repository metadata points to `https://github.com/casualjim/pi-mimir` ([installed `package.json`, lines 2–5, 22–23, 28–30](https://github.com/casualjim/pi-mimir/blob/main/packages/pi-pstack/package.json)). Package metadata advertises extension entry `./extensions/pstack` and skill root `./skills` (lines 32–38). Local primary sources were under `~/.pi/agent/npm/node_modules/@casualjim/pi-pstack/`; links below are upstream source paths and may move independently of this installed snapshot. Source-file line numbers refer to the inspected installation.

## Activation and always-incurred work

- The extension entrypoint runs `registerPstackRoles(pi)`, resolves config, and computes `confirmExternalActions` immediately when extension initializes (`extensions/pstack/index.ts:31–34`). It reads/parses the configuration file synchronously; absent, unreadable, malformed or non-false values leave the guard enabled (`extensions/pstack/config.ts:33–46`). Thus the guard check is startup work, not an opt-in workflow.
- The entrypoint registers session-start, input, and before-agent-start handlers; it also registers a tool-call handler when the guard is enabled, plus the `/poteto-mode` command (`index.ts:35–124`). The handler checks shell commands against a fixed list of recognizable external/irreversible operations (`index.ts:18–29,81–104`). No per-call confirmation cost arises unless a matching bash command is attempted. A noninteractive host blocks it; interactive flow asks or falls back to native confirmation (`index.ts:89–103`; `interaction.ts:77–83`). This is not a general shell sandbox (README lines 44–50).
- The role-pack discovery listener is registered at extension load and removed on session shutdown (`roles.ts:24–32`); the bundled `agents/` directory is only registered when the host requests discovery with API version 1. The package README says pi-herdr-agents resolves and validates definitions in place (README lines 18–28). Role definitions are inputs to host delegation, not an agent/tool launched by pstack itself.
- The extension has no ordinary system-prompt addition when no UI ask tool is active, Poteto Mode is off, and the confirmation guard is enabled: `before_agent_start` builds optional sections and returns without mutation if none (`index.ts:59–79`). If Poteto Mode is on, the prompt points to the full skill path rather than embedding its content (`index.ts:65–68`). If config disables confirmation, a warning/instruction is added (`index.ts:69–72`).

## Conditional costs and loading

- **Skills:** package metadata makes the whole `skills/` tree discoverable; it does not prove that every skill body is inserted into every model request. Individual skill content is conditional on host skill invocation/discovery policy. `poteto-mode` explicitly has `disable-model-invocation: true` (`skills/poteto-mode/SKILL.md:1–6`); the command sends `/skill:poteto-mode`, and the input hook also recognizes direct skill invocation (`index.ts:106–122`). The extension's sticky mode state is persisted as custom session entries and restored from the branch (`index.ts:37–55`).
- **Poteto Mode:** once enabled, every `before_agent_start` adds the mode instruction and absolute skill path; the skill itself directs selection of playbooks and leaf principles as needed (`index.ts:65–68`; skill `SKILL.md`). Playbooks/principles are conditional guidance, not all automatically appended by this extension.
- **Ask routing:** when UI exists, the entrypoint can add a short instruction naming the preferred active ask tool (`index.ts:61–64`). `interaction.ts` detects available tools and only calls one when confirmation/selection is needed; it supports OMP `ask` and Pi `ask_user`/`ask_user_question`, falling back to native UI (`interaction.ts:23–30,53–91`).
- **Delegation:** no pstack subagent tool is installed. Bundled agent role definitions are exposed to pi-herdr-agents; delegation cost is incurred only when the user/agent invokes that host's subagent (`README.md:16–28,30–40`).

## What an independent dstack can learn

The useful transferable patterns are small lifecycle hooks with a zero/near-zero default prompt delta, explicit opt-in sticky mode, mode state stored in session history, discoverable role-pack registration rather than copied host config, host-aware interaction adapters, and safety checks gated at the actual external-action boundary. For dstack, these are design patterns only: the design map explicitly calls for independent implementation and principles rather than a runtime dependency.

Do not assume the installed extension is cost-free: its handlers/config read still run, guard handling is registered by default, and enabled mode changes each agent-start prompt. Avoid claiming token/latency amounts; source inspection establishes behavior, not measured cost.

## License and attribution constraints

The inspected package declares MIT (`package.json:5`) and its bundled `LICENSE` is MIT with copyright notice “Copyright (c) 2026 Lauren Tan” (`LICENSE:1–13`). MIT permits use, copying, modification, distribution, sublicensing, and sale, provided the copyright and permission notice are included in copies or substantial portions. It is provided without warranty (`LICENSE:15–21`). The README describes the package as derived from Cursor pstack and links its MIT provenance (`README.md:3,52–54`). These terms apply to the inspected package; verify each source/asset's provenance before copying substantial upstream material, preserve applicable notices, and do not treat “learn from” as permission to omit attribution.

## Primary sources

- Installed package metadata: [`package.json`](https://github.com/casualjim/pi-mimir/blob/main/packages/pi-pstack/package.json)
- Extension lifecycle and prompt/guard registration: [`extensions/pstack/index.ts`](https://github.com/casualjim/pi-mimir/blob/main/packages/pi-pstack/extensions/pstack/index.ts)
- Role-pack discovery: [`extensions/pstack/roles.ts`](https://github.com/casualjim/pi-mimir/blob/main/packages/pi-pstack/extensions/pstack/roles.ts)
- Configuration resolution: [`extensions/pstack/config.ts`](https://github.com/casualjim/pi-mimir/blob/main/packages/pi-pstack/extensions/pstack/config.ts)
- Ask/confirmation routing: [`extensions/pstack/interaction.ts`](https://github.com/casualjim/pi-mimir/blob/main/packages/pi-pstack/extensions/pstack/interaction.ts)
- Package behavior and exclusions: [`README.md`](https://github.com/casualjim/pi-mimir/blob/main/packages/pi-pstack/README.md)
- MIT notice: [`LICENSE`](https://github.com/casualjim/pi-mimir/blob/main/packages/pi-pstack/LICENSE)
