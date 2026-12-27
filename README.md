# dstack

A Pi extension for engineering work. Run a task on your current model, move between workflows as needed, and delegate only when a separate context helps. Direct work needs no Herdr installation.

## Install

Tested with Node 24.19.0 and Pi 1.11.0. Install the package and start Pi:

```sh
pi install npm:@mrsmithz/dstack
pi
```

Or try it from this checkout without installing the package:

```sh
corepack pnpm install --frozen-lockfile
pi -e ./src/extension.ts
```

```text
/dstack why is login slow?
/dstack review the authentication changes
/dstack fix a timeout and add a regression test
/dstack status
/dstack doctor
/dstack on
/dstack off
```

`/dstack <task>` applies to one task. Name a workflow first to select it explicitly: `investigate`, `diagnose`, `implement`, `refactor`, `review`, `verify`, `plan` or `optimize`. Otherwise the opening verb selects a workflow without a classification request. Ambiguous requests start with read-only investigation. `on` and `off` override activation for this session. `status` reports task progress, blockers, the parent model, candidate lists, selections and fallback reasons.

### Workflows and recovery

During a task Pi receives the [baseline](principles/baseline.md) and only the current [workflow](workflows/). The parent uses `dstack_step` to transition, record milestones, request a decision, assess a report or record an outcome. Recorded `done` requires evidence, cleared outstanding checks, assessed child work and any required independent review. Simple tasks can finish with a short answer. The extension does not judge the truth of evidence or rewrite the model’s prose.

The starting workflow is not a permission level. For example, `/dstack plan and implement a parser` can move through Plan → Implement → Verify without asking you to approve each step. The parent chooses routine implementation details and checks. It should stop at a plan if you asked only for a plan, and ask before changing the objective, risking data loss or security, making an unapproved external commitment, or choosing between materially different outcomes.

- Answer a pending decision with `yes` or `continue` to approve, or `no` to decline. An answer applies to one proposal. A workflow transition does not expand the task you authorized.
- `retry` resumes a paused task. To revisit an earlier checkpoint on the current Pi branch, use `/dstack resume <exact original task text>`. An unmatched resume request stays local and leaves the current task intact. Checkpoints include the objective, workflow, approvals, progress, outstanding checks and assignment references. New read fingerprints are saved together at turn end; writes and decisions still save immediately. Changes to tracked files, routing or Pi tools prompt the parent to recheck evidence. They invalidate prior decisions rather than silently reusing approval. The parent must still check assumptions outside those snapshots.
- `stop` requests cancellation and preserves changes. `/dstack stop` leaves completed tasks unchanged. Escape interrupts the run and requests interruption of outstanding work. Neither proves the child has exited. No automatic retry, merge, rollback or worktree cleanup.

**Pi controls tool access.** All workflows and `/setup-dstack` keep your Pi tools, including extensions such as Hindsight. Read-only instructions, approval prompts and worker scopes guide the model; they do not prevent shell commands or file changes. Disable tools in Pi if you need to restrict access.

## Configure

Run `/dstack doctor` for a local check of Pi, active coding tools, Legacy Herdr connectivity, required binaries, configured authentication, APIs and supported thinking levels. It launches no child and makes no provider requests. With Lite 0.6.0 or newer, setup previews, `dstack_catalog` and dispatch use the host’s actual model checks. Older hosts can still delegate, but exact effort compatibility is unverified until launch.

Run `/setup-dstack` for guided setup with the current parent. It can inspect catalog metadata, not credentials. The parent can recommend economical, balanced, quality-first or custom lists. Review the before/after settings, request adjustments or type `cancel`. Only a direct `yes` or `continue` after a preview saves it. Setup refuses to overwrite settings changed since the preview began.

Alternatively edit `~/.pi/agent/dstack/config.json` directly. Example IDs below are placeholders:

```json
{
  "activation": "manual",
  "maxConcurrentAgents": 3,
  "models": {
    "workflows": { "implement": ["provider/model-a", "provider/model-b"] },
    "roles": { "reviewer": ["provider/model-c"] }
  }
}
```

Run `/reload` after changing settings or guidance. Missing settings default to manual activation, three concurrent agents and no model lists. Set `activation` to `session` to enable new sessions automatically or `maxConcurrentAgents` to `0` to disable delegation. Invalid configuration disables dstack, not ordinary Pi.

Lists contain one to three unique exact IDs. A short ID must be unambiguous. Role lists **replace** workflow lists. Without either list the parent chooses an economical model explicitly. The first eligible configured model wins. Only confirmed unavailability before dispatch permits automatic fallback. Escalation within a list and direct takeover after configured delegation fails require approval. Required independent review cannot be replaced by self-review. Configured credentials are not proof of provider access. There are no paid discovery probes or automatic parent model changes.

## Optional delegation on Linux and macOS

Install [pi-herdr-agents-lite](https://github.com/Mrsmithz/pi-herdr-agents-lite) separately (`pi install npm:pi-herdr-agents-lite@0.6.0`). Run Pi inside a trusted Legacy Herdr pane (tested with 0.9.5). macOS support is experimental and requires Lite 0.2.0 or later. Lite 0.2.0 supports `openai-completions` and `openai-codex-responses`. For `github-copilot/gpt-6-luna` and other `openai-responses` models, use Lite 0.3.0 or later. Choose an explicit supported effort such as `low` for Copilot GPT-6-Luna. For `github-copilot/claude-haiku-5.5` (`anthropic-messages`), use Lite 0.5.0 or later and `/reload`. Choose `low` rather than `minimal`: Pi maps `minimal` to `low`, which cannot preserve the requested effort. Herdr Core is not supported. An unavailable host blocks delegation, not unrelated direct work.

- `dstack_delegate` requests an exact physical model and supported thinking level. Every role gets all active Pi tools that Lite supports: `read`, `write`, `edit`, `bash`, `grep`, `find` and `ls`. As of dstack 0.2.0, shell access needs no separate opt-in. Researchers and reviewers are instructed not to modify files. Workers declare write scopes; parallel writers require disjoint scopes and separate managed branches.
- Lite 0.4.2 adds `agent_ping` and `agent_notify`, but does not load parent extensions. For example, the parent can search Hindsight and pass relevant findings to a child, but the child cannot call Hindsight directly.
- Pending, running and uncertain executions retain capacity and write ownership. `dstack_control` retrieves paged results, interrupts, cancels or explicitly resumes the latest eligible execution. A resume rechecks the original permissions and model. A model or request-policy mismatch rejects the result and suspends delegation for the session.
- Dispatching a batch of assignments pauses the parent until Lite delivers a report. No polling is needed. If the same batch includes other work, Pi can continue that turn. The parent inspects evidence before acceptance and verifies integrated changes. Use Lite for pane monitoring and explicitly authorized worktree removal.

### Assignment evidence and recovery

- Handoffs include bounded progress, outstanding checks, recent file references and parent-inspected evidence, not the conversation. Independent reviewers do not receive earlier acceptance evidence. The parent still supplies the assignment and constraints.
- dstack requests JSON arrays for `findings`, `changedFiles`, `verification`, `blockers` and `risks`. Status shows counts for recognized reports. `dstack_control` returns validated fields as `structured` or preserves the original text for plain or paginated reports. Child claims never count as acceptance.
- Repeating a normalized assignment with the same role and write scope in one task returns a warning instead of launching another child. Inspect completed results first. A justified second run needs `repeatReason`; it cannot override running or uncertain work.
- After a review starts, a changed tracked file or Git snapshot invalidates that review. Ask for a fresh review before `done`. Git checks include HEAD, staged changes, dirty and non-ignored untracked files. Large files use metadata above 4 MiB. Outside Git, explicitly track relevant paths with `dstack_step.files`; unseen external changes and ignored files still need manual inspection.
- Inspect execution errors for the failing stage. Do not relaunch uncertain work. If an ordinary pane remained open after successful execution, `/lite-panes` lists retained panes and `/lite-panes close <executionId>` rechecks ownership and idleness before closing.

## Verify

```sh
corepack pnpm check
corepack pnpm test
# Repeat just the scripted SDK prompt and handoff measurements
corepack pnpm bench:prompts
# Optional: Linux or macOS, Legacy Herdr and a local Lite installation
DSTACK_TEST_HOST=/absolute/path/to/pi-herdr-agents-lite corepack pnpm test:herdr
```

The benchmark reports dstack’s guidance, task summary and tool schemas in a scripted Pi request, plus a separate handoff fixture excluding the assignment. Token estimates use four characters per token, not provider billing. The default tests use temporary directories, the Pi SDK and fake providers. The integration test uses a private Herdr server and scripted parent and child providers. Linux also uses an isolated network namespace. macOS runs without OS-level network isolation because `sandbox-exec` blocks process identification. Neither suite requires real credentials.
