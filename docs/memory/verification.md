# Verifying dstack changes

Use [the project commands](../../README.md#verify) from the checkout root. With dependencies installed, `corepack pnpm check` checks types and `corepack pnpm test` runs the top-level tests. The Herdr suite is separate.

| Changed behavior | Closest check |
| --- | --- |
| Guidance selection, caching, config | [Core](../../tests/core.test.ts); [prompt and handoff measurements](../../tests/prompts.test.ts) estimate size, not billed tokens. |
| Approvals, model eligibility, fallback, concurrency, review freshness | [Policy](../../tests/policy.test.ts). Exercise refusal and uncertain dispatch as well as success. |
| Task controls, tool availability, checkpoint timing | [Pi SDK](../../tests/extension.test.ts). A pure state test misses prompts and session writes. |
| Host negotiation, provider compatibility, delivery and acceptance | [Herdr integration](../../tests/herdr/host.test.ts) using `DSTACK_TEST_HOST=/absolute/path/to/installed/pi-herdr-agents-lite corepack pnpm test:herdr`. |

For package changes, [CI](../../.github/workflows/macos.yml) installs both tarballs into a consumer and sets `DSTACK_TEST_PACKAGE` as well as `DSTACK_TEST_HOST`. Without the first variable the [runner](../../tests/herdr/offline.sh) defaults to source. The CI host revision is pinned, not necessarily the newest release.

The scripted providers check request and tool behavior without proving live account access. Linux isolates networking; macOS does not. Neither run establishes attached terminal behavior.
