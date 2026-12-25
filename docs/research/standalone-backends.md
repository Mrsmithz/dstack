# Which Herdr backend fits a standalone execution host?

[Research question](https://github.com/Mrsmithz/dstack/issues/23) · installed interface review, not a live compatibility test.

**Core has the simpler direct process contract. Legacy has the stronger match for a developer relying on visible panes and managed worktrees.** They can share the vocabulary of an execution, not an assumption of equivalent capabilities. Choose one initial target rather than building two supervisors before testing either.

## Versioned evidence

| Capability | Legacy Herdr 0.9.5 | Herdr Core `hc` 0.1.23 |
|---|---|---|
| Public interface | `herdr api schema --json`: protocol 22, schema 1 | `hc schema`: OpenRPC, protocol generation 1 |
| Context used by the existing extension | `HERDR_ENV=1`, `herdr` CLI | Native `HC_TERMINAL_ID` and local socket |
| Provisioning | `pane.split`, `agent.start` for supported interactive agents; CLI `pane run` for commands | `terminal.run` with argv, parent, labels and cwd |
| Observation | `agent.wait`, `agent.read`, `pane.process_info`; interactive readiness/status is not exit | `terminal.get`, `terminal.wait`, `events.subscribe`; `Terminal` includes address, lifecycle state, exit code and reason |
| Stop | `agent.send_keys` or `pane.close` do not establish safe process-specific cancellation for a retained checkout | `terminal.kill` returns observed state. Confirm the owned program ended, not just a request or interruption |
| Worktree support | `worktree.create/list/open/remove` in protocol and CLI. Creation accepts branch, base and path | No managed worktree methods in this schema. A supplied `cwd` is not checkout management |
| Placement | Panes, tabs and workspaces. Grouping and sidebar behavior depend on integration | Terminal hierarchy, not the existing extension’s Legacy Agents tabs or sidebar |

Primary evidence: the two schema commands above; `herdr agent start --help`, `herdr pane --help`, `herdr worktree create --help`, `hc run --help`, `hc kill --help`. Existing host behavior is from installed `pi-herdr-agents` **3.12.1**, `README.md:40–50,286–289,341` and `docs/configuration.md:68–96`. These describe the extension, not universal limits of the operating systems or binaries. That release treats ordinary Legacy agents on Windows as experimental and refuses Windows worktrees and Core. Its sidebar targets Linux/macOS. Neither schema proves platform parity for a new host. Start with the actual target OS and versions and qualify others separately.

## Proposed support boundary

- **If minimizing implementation is decisive**, validate local Core with one nonpersistent child. Keep direct work independent of the host. Permit parallel readers; serialize writers when safe and permitted. Block required isolation until a separately verified worktree mechanism exists. This is not a drop-in replacement in a Legacy session.
- **If preserving Legacy workflows is decisive**, retain the existing adapter baseline while validating a separate Legacy launcher. Worktree creation alone does not supply safe ownership, interrupted-launch recovery, retained checkout inventory or cleanup authorization. Require evidence for those before switching. Do not assume a custom runner is recognized as a Pi CLI agent.
- **If both become necessary**, give the caller versioned capabilities and operations for launch, observation, cancellation and result retrieval. Bind execution handles to their originating backend. Reject unavailable capabilities rather than moving a request to the other backend. Keep role, model selection, approval, concurrency, acceptance and integration decisions outside the host. No need for a second routing configuration.

This preserves the [delegation requirements](https://github.com/Mrsmithz/dstack/issues/14#issuecomment-8059958216) without claiming the [current host model policy](https://github.com/Mrsmithz/dstack/issues/17#issuecomment-8059773059) proves process control or model enforcement. Neither backend alone supplies a trustworthy semantic result or guarantees which model a runner requests.
