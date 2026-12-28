# Where dstack makes decisions

## Scope is not a tool permission

An opening verb selects guidance, not an authorization ceiling. Ranking workflows blocked “plan and implement” after planning even though implementation was already authorized. The parent interprets the full request; “plan only” still means no edits. [Task state](../../src/task.ts) tracks explicit decisions, not the developer’s entire intent. See the [transition regression](https://github.com/Mrsmithz/dstack/pull/28).

Pi owns tool access. The former workflow filter also blocked unrelated extension tools. A reviewer receives the active coding tools Lite supports, potentially including `bash` and `write`. Read-only scope is an instruction, not a sandbox. See the [access change](https://github.com/Mrsmithz/dstack/pull/27), [baseline](../../principles/baseline.md) and [SDK test](../../tests/extension.test.ts).

## Routing is separate from execution

The parent keeps its model and can work directly without Lite. [Routing](../../src/routing.ts) selects a child model; a role list replaces, rather than extends, a workflow list. [Delegation](../../src/delegation.ts) reserves capacity and write ownership. Lite runs the child, checks outgoing requests and supervises the pane. A configured credential does not prove entitlement. The [host decision](https://github.com/Mrsmithz/dstack/issues/12#issuecomment-8060924367) replaced the earlier adapter plan to gain control over child requests, not because a smaller host had demonstrated performance savings.

[Tools](../../src/tools.ts) signal Pi to yield when waiting for delivery instead of asking the model to poll. Delivery is not acceptance: the parent inspects the result and supplies evidence. The [completion gate](../../src/task.ts) checks that evidence was supplied, not that the claim is true. This is why the final report still needs observable checks.
