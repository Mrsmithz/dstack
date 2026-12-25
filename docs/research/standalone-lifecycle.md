# Minimal one-shot execution and recovery

[Research question](https://github.com/Mrsmithz/dstack/issues/22) · [delegation requirements](https://github.com/Mrsmithz/dstack/issues/14#issuecomment-8059958216) · [workflow recovery](https://github.com/Mrsmithz/dstack/issues/15#issuecomment-8059366619). Static analysis and proposed protocol, not an implementation or runtime test.

**Keep three facts separate: did a child start, has it stopped, and what did it accomplish?** A successful launch is not a result. A result is not proof of exit. Neither means the caller should accept the work.

## Evidence the host can use

- **Herdr Core 0.1.23:** the local `hc schema` OpenRPC document (generation 1) defines `terminal.run` with labels and parent, `terminal.list`, `terminal.get`, `terminal.kill` and `events.subscribe`. `Terminal.address` is stable on that core. `state`, `reason`, `exit_code` and `finished_ms` describe program lifetime. `spawn_pending` may still start; `terminal.wait` can return while live. `terminal.kill` returns an observed terminal, not an unconditional success flag. See also `hc run --help` and `hc kill --help`.
- **Legacy Herdr 0.9.5:** `herdr agent start --help` establishes interactive readiness, not exit. `herdr pane process-info --help` exposes process inspection. Shell lifetime can differ from child lifetime; pane output is not a result protocol. Do not promise cancellation or recovery without a verifiable child identity and exit signal.
- Neither interface establishes that arbitrary detached subprocesses have stopped writing. Do not grant uncontained background-command capabilities when exclusive write ownership depends on that guarantee.

## Proposed boundary

The separate host runs a single nonpersistent child with an exact model and constrained tools. The caller owns assignments, model selection, concurrency, write scopes, approval, retries and acceptance. No shared task database, new daemon or generic role system.

1. **Reserve before dispatch.** Generate a unique execution ID at the caller. Checkpoint it with task ID, backend, scope, capacity reservation and pending state **before** the start can have side effects. Abort if checkpointing fails. A lost launch reply must not lose the correlation key.
2. **Launch once.** Pass the ID into the host. Return definitive non-start, started with the backend handle, or uncertain. Checkpoint the handle. Bind identity to the expected backend instance, parent and child address. A label can aid lookup but a mutable label or reused name alone must not authorize termination.
3. **Report independently.** Observe the owned child’s lifecycle. Publish a bounded child report separately from host metadata, e.g. via atomic rename within an access-controlled per-run directory outside the checkout. Validate the ID and schema; never treat child text as trusted control data. Retain a reference until acknowledgement. This file is a proposed local handoff, not a second task store.
4. **Reconcile.** Re-read host evidence after reload, reconnect or ambiguous return. Release capacity once on definitive non-start or confirmed termination. Preserve partial changes and inspect them before allowing conflicting work. Record result disposition separately in the caller checkpoint.

## Failure walkthrough

| Observation | Safe response |
|---|---|
| Rejected before dispatch | Release the reservation. No automatic replacement. |
| Timeout, `spawn_pending`, lost reply or ambiguous identity | Hold slot and writes; reconcile by ID and verified backend identity. No second launch or switch. |
| Stall or loss of contact | Return last known facts; caller chooses wait, intervention or cancellation. No second monitoring loop. |
| Cancellation races with completion | Record intent first. Target only the verified child. Preserve an already accepted result; quarantine later output. Do not free ownership on a kill request. |
| Result without exit | Retain ownership; do not integrate. |
| Exit without result | Release slot on confirmed termination, inspect changes and recover evidence or report incomplete work. |
| Duplicate or old-task result | Deduplicate by execution ID and keep prior tasks separate. No repeat release or merge. |
| Caller crashes mid-integration | Inspect checkpoint, repository and remaining artifacts. If uncertain, block conflicting work rather than replaying a side effect. |
| Missing terminal or `holder_lost` without reliable exit evidence | Preserve uncertainty and require reconciliation or intervention. |

This supports conservative recovery, **not exactly-once execution or delivery**. When the state cannot be reconstructed, the safe result is a blocked operation. No automatic restart, rollback, merge or worktree cleanup.
