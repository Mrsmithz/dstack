# dstack regression notes

## A rejected branch can look like occupied capacity

An existing worktree branch once left an assignment reserved even though Lite launched nothing. In [delegation](../../src/delegation.ts), `BRANCH_EXISTS` before an execution ID is a known refusal: release the reservation and suggest a new branch. It is not a model availability failure. In contrast, a lost dispatch reply or stop request does not prove termination. Retain ownership and reconcile before retrying. [Fix](https://github.com/Mrsmithz/dstack/pull/31) · [policy tests](../../tests/policy.test.ts)

## Control text can accidentally become a new task

A mistyped resume once reached the model. An unmatched `/dstack resume` should stay local, and stopping an already completed task should not change it. Also distinguish “no independent review required” from a later positive requirement. [Reproduction and fix](https://github.com/Mrsmithz/dstack/pull/31) · [SDK tests](../../tests/extension.test.ts) · [task parsing](../../src/task.ts)

## Evidence can outlive the change it described

An accepted review used to survive edits. [Review stamps](../../src/review.ts) include dirty and non-ignored untracked files, not just HEAD. Reaccepting a stale report cannot make it current. Files over 4 MiB use metadata; ignored files and untracked changes outside Git need separate inspection. [Freshness change](https://github.com/Mrsmithz/dstack/pull/30) · [regressions](../../tests/policy.test.ts)

## Reads can inflate session history

Saving the whole growing task on each read repeatedly serialized earlier paths. [Session handling](../../src/extension.ts) batches changed read fingerprints at turn end and flushes on shutdown. Writes and decisions still need immediate checkpoints for recovery. [Batching change](https://github.com/Mrsmithz/dstack/pull/31)
