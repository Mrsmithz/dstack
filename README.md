# dstack

A Pi extension for scoped engineering work. This first version runs directly on the developer’s current Pi model. It does not require Herdr or launch subagents.

## Try it locally

Use Node 24.19.0 and Pi 1.11.0. From this checkout:

```sh
corepack pnpm install --frozen-lockfile
pi -e ./src/extension.ts
```

```text
/dstack why is login slow?
/dstack review the authentication changes
/dstack implement a timeout regression test
/dstack status
/dstack on
/dstack off
```

`/dstack <task>` applies to one Pi run. Name a workflow as the first word to select it explicitly: `investigate`, `diagnose`, `implement`, `refactor`, `review`, `verify`, `plan` or `optimize`. Otherwise dstack uses the opening verb, falling back to read-only investigation. There is no separate model call to classify a request.

`on` and `off` override activation in the current session. To start new sessions with dstack on, set `{"activation":"session"}` in `~/.pi/agent/dstack/config.json`. The default is `manual`. Run `/reload` after editing configuration or bundled guidance. Invalid settings disable dstack, not ordinary Pi.

## Current limits

- Investigate, Review and Plan allow only `read`, `grep`, `find` and `ls`. Verify and Diagnose also allow `bash`. Change workflows and requests starting with `fix` additionally allow `edit` and `write`. These are Pi tool-name checks, not a sandbox: shell commands can modify files. Use only trusted tools and extensions.
- Each active run gets the [baseline](principles/baseline.md) and one [workflow](workflows/). Session history records activation overrides, not yet task progress. Automatic workflow transitions, resumable approvals and evidence tracking are not implemented.
- Model lists and `maxConcurrentAgents` are validated, but delegation and `/setup-dstack` are not available yet. `/dstack status` shows candidates, not provider availability.

## Verify

```sh
corepack pnpm check
corepack pnpm test
```

Tests use temporary directories and a recording fake provider with the Pi SDK. They require no credentials or paid calls.
