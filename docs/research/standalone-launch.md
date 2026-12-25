# Direct Herdr launch without Maestro

[Research question](https://github.com/Mrsmithz/dstack/issues/21) · static review of installed, versioned command help and schemas. No launch or settings changes. The sequences below are designs to validate, not tested integrations.

**Yes: Core can launch a standalone Pi runner as a program.** No registration as an interactive Pi agent is needed for that. Legacy offers a different, pane-oriented path. Neither backend supplies a Pi result protocol. This extends the [previous SDK review](https://github.com/Mrsmithz/dstack/issues/5): missing methods in a particular SDK reference do not imply missing methods in Core’s own API.

## Core: smallest direct path

Sources: `hc --version` (0.1.23), `hc schema` (OpenRPC, protocol generation 1; `hello`, `terminal.run`, `RunResult`, `Terminal`, `terminal.list`, `terminal.get`, `terminal.kill`, `events.subscribe`), `hc run --help`, `hc ls --help`, `hc kill --help`.

1. **Preflight.** Require native local Core context, expected parent identity and compatible capabilities. Use the local CLI or documented RPC methods; do not discover a different backend on failure. The caller reserves ownership and records a unique execution ID before dispatch.
2. **Transfer.** Stage the bounded assignment outside the checkout in a private directory. Pass only a reference, not task text or secrets, as a runner argument. Use a trusted absolute executable path, check for template interpretation (`argv[0]` can select a template), set `cwd` explicitly and avoid `line` shell expansion. Environment overrides are not proof of isolation: validate inherited configuration and restrict credential access separately.
3. **Start.** Use `terminal.run` with `argv`, `cwd`, `parent`, `labels` containing the correlation ID, `no_notify: true`, `wait: false`, `outlive_parent: false`, `keep: false`, `rm: false`. This requests a one-shot child without automatic notes, recovery shells or immediate record deletion. CLI equivalents include `hc run --bg --json --parent … --cwd … --label … --no-notify …`. A single CLI string with spaces or shell signs may be interpreted as a shell line; prefer structured argv.
4. **Identify.** Preserve the returned address scoped to the same core, parent, creation time and launch identity. Check expected executable and absence of template substitution. Names are unique only among live terminals. If the response is lost or `reason` is `spawn_pending`, do not resubmit. Search including finished records (`terminal.list` with `all` and `labels`); labels are mutable and alone are not authority to cancel.
5. **Observe.** Use events as notifications and `terminal.get` for reconciliation. `terminal.wait` may report a status or timeout without process exit. Collect a separate execution-ID-bound final report from the runner. Program exit, report validity and caller acceptance are different checks.
6. **Cancel.** Record intent, verify ownership and target the exact address with `terminal.kill`. It escalates from hangup to termination and kill and returns the observed terminal. Require conclusive termination evidence; do not treat an interrupt, lost holder or missing record as proof. Preserve the checkout. Detached subprocesses require separate containment.

## Legacy: different launch semantics

Sources: `herdr --version` (0.9.5), `herdr api schema --json` (protocol 22, schema 1: `pane.split`, `agent.start`, `agent.prompt`, `agent.wait`, `pane.process_info`, `pane.close`), and `herdr pane run --help`, `herdr agent start --help`, `herdr agent prompt --help`.

- For an **interactive Pi CLI**, provision an owned shell pane, then `herdr agent start <NAME> --kind pi --pane <ID> -- …`. Success means the expected agent is ready. `agent.prompt` accepts text and optional wait criteria; the wait does not identify a particular turn. This is not a generic runner or immutable model pin.
- For a **custom Pi program**, `herdr pane run` is a possible command path. Use only a trusted fixed command with a constrained opaque reference. Do not interpolate the assignment. Require a separate startup receipt, owned-process identity, report and termination evidence. Pane closure is destructive and the surrounding shell can outlive the child. This review does not establish safe cross-platform cancellation for that path.

## Before relying on this

Test template collisions, parent loss, timeout after submission, cancellation races, missing reports, descendant writers and restart reconciliation with a harmless offline fixture. Keep the host independent of dstack roles and approvals. The [caller contract](https://github.com/Mrsmithz/dstack/issues/14#issuecomment-8059958216) requires blocking rather than silently substituting an unsupported launch mode.
