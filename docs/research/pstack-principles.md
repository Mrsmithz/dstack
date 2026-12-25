# pstack principles relevant to dstack

**Scope.** Source audit of Cursor’s `pstack` at [`3f7f415a493a0d5d42c8a178469f0146e8e7f6a1`](https://github.com/cursor/plugins/tree/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack). This is evidence about that plugin, not a dstack specification. Issue [#1](https://github.com/Mrsmithz/dstack/issues/1) defines dstack’s eight workflows and principles; [#2](https://github.com/Mrsmithz/dstack/issues/2) asks which checks need model calls and what cheaper alternatives preserve them.

## Evidence from upstream

The pstack README describes `poteto-mode` as the coordinator for situational skills and playbooks, with 24 concise principles indexed inline and full principle files loaded as needed. It explicitly says the principle files are available for references, while the mode reads the index at task start. [README](https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/README.md#L110-L115) [Principles table](https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/README.md#L225-L257)

| dstack workflow | Closest upstream evidence | Observed practice; not a claim of one-to-one equivalence |
|---|---|---|
| Investigate | [investigation playbook](https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/skills/poteto-mode/playbooks/investigation.md) | Read-only cited explanation/recommendation; apply unslop to reply. |
| Diagnose | [bug-fix playbook](https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/skills/poteto-mode/playbooks/bug-fix.md) | Reproduce first, trace/fix, then verify on the same surface; delegate investigation/fix. |
| Implement | [feature playbook](https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/skills/poteto-mode/playbooks/feature.md) | Owner designs and verifies; independent workstreams can parallelize, shared writes serialize; delegates implementation. |
| Refactor | [refactoring playbook](https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/skills/poteto-mode/playbooks/refactoring.md) | Pin behavior before changing structure; make small preserving steps and keep the pin green. |
| Review | [README skills index](https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/README.md#L145-L160) | Review is split among judgment/review skills; `/no-comments` invokes a separate comment reviewer. |
| Verify | [prove-it-works principle](https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/skills/principle-prove-it-works/SKILL.md) | Check the real artifact, not a proxy or compilation alone; unit tests are not the whole of verification. |
| Plan | [multi-phase plan playbook](https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/skills/poteto-mode/playbooks/multi-phase-plan.md) | Multi-phase plan is a checklist with dependencies, per-unit evidence, and an explicit stop; skip for obvious one/two-file work. |
| Optimize | [perf-issue playbook](https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/skills/poteto-mode/playbooks/perf-issue.md) | Measure before/after, review the numbers, and verify each attempt; source reading is not a substitute for measurement. |

### Model/context cost and cheaper alternatives

**Observed:** pstack routes work to configured role models and uses subagents for defined work; the mode skill specifies explicit defaults and model fallback behavior. This is a pstack policy, not evidence that a second model is necessary for every task. [poteto-mode subagents](https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/skills/poteto-mode/SKILL.md#L84-L100) Its playbooks call for delegation in feature/bug-fix/refactoring, while investigation is read-only. Model calls are therefore attached to judgment, implementation or independent review—not to deterministic checks such as running a test suite or collecting a measurement.

**Design alternatives for dstack (proposal):**

- Keep one default agent. Use deterministic commands (tests, type checks, diff checks, repro scripts, benchmark probes) as the baseline verification; report exact command/result and mark unavailable or inconclusive evidence honestly. This retains an observable check without a reviewer-model call.
- Add a second model only where its independence has a defined target: high-risk or broad changes, contested architecture, or a review whose failure mode differs from the implementer’s. Scale to risk rather than invoking a standing panel. This is a dstack proposal, not upstream behavior.
- Repeat context only at a meaningful boundary: hand a child a bounded task with relevant files/contract and success criteria; return a summary/evidence, not the full transcript. For one-agent work, retain a compact checkpoint (goal, decisions, changed surface, next check) rather than restating the whole task. Upstream’s context-window principle favors routing bulk out and keeping summaries in the main thread. [principle](https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/skills/principle-guard-the-context-window/SKILL.md)
- For refactors, a characterization test or equivalence check can replace a separate model’s assertion that behavior was preserved; it cannot establish untested behavior. For diagnosis, the original repro is the gate. For optimization, baseline and post-change measurements are the gate. Human/model judgment remains useful for selecting the right surface and interpreting ambiguous evidence.

### Unslop and no-comments

`unslop` is an explicitly invoked prose-cleanup skill (`disable-model-invocation: true`), with concrete editing constraints; it is not a required independent agent on every response. [unslop](https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/skills/unslop/SKILL.md) Lower-cost dstack option: make concise, specific prose the default; use a checklist or optional final pass only for substantial user-facing prose. A checklist is not equivalent to an independent semantic edit, so do not claim it is.

`no-comments` is likewise explicitly invoked and does spawn the read-only Comment Sicko. It requires the owner to inspect report and diff, reject scope/correctness errors, resolve constraint comments by offering executable encodings, and report unresolved constraints. [no-comments](https://github.com/cursor/plugins/blob/3f7f415a493a0d5d42c8a178469f0146e8e7f6a1/pstack/skills/no-comments/SKILL.md) Lower-cost option: lint/check mechanically identifiable comment classes, then have the primary agent inspect only scoped suppressions and constraint-bearing comments. This preserves an auditable inventory but not the independent reviewer’s fresh perspective; reserve the separate reviewer for broad/high-risk diffs or when the comment policy is specifically in scope. Don’t indiscriminately delete explanatory comments: upstream documents exceptions and requires proof/inspection.

## Limits

The upstream project contains many more playbooks than dstack’s eight; this table maps nearest evidence, not exact equivalents. The source establishes pstack’s procedures, not their measured cost-effectiveness or correctness. Model savings and alternatives above are proposals for dstack to test against acceptance fixtures; no cost or quality benchmark was available in this source audit.
