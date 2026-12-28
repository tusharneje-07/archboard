# Test audit, 2026-12-28

The baseline did not support deleting half the suite. All ten baseline runs passed. Review removed eight redundant active cases, trimmed duplicate assertions and copied algorithms, and preserved eleven historically supported regression checks. Reusing workers only for eleven audited pure suites reduced repeated module loading; new suites and every database/global-mocking suite remain isolated.

## Measurements

Baseline revision: `6190bd670ec0121063f7f8cd5048121d37f45007` (`upstream/main`). Same worktree, frozen lockfile, Node 24.24.0, pnpm 12.14.0, `CI=true ENVIRONMENT=dev pnpm test`, ten sequential runs per condition. Wall and child user/system CPU are measured with zsh `time` (`TIMEFMT='wall=%E user=%U sys=%S rss_kb=%M'`). This is a shared workstation, not a dedicated benchmark host. The first baseline run was cold; all ten values are retained below. Medians reduce the effect of cache/host noise. No local builds or benchmark jobs overlapped the accepted trials. Only the last after trial was replaced because another task overlapped it; the other nine valid trials were retained.

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| Active test cases | 185 | 177 | 8 fewer (4.3%) |
| Default discovered files | 31 | 29 | Two opt-in benchmarks excluded |
| Conditional skips | 3 | 1 | Release-tag test still conditional; benchmarks still opt-in |
| Median full test command wall | 6.210 s | 4.895 s | 21.2% lower |
| Median Vitest duration | 5.865 s | 4.600 s | 21.6% lower |
| Median child CPU (user + system) | 14.330 s | 11.175 s | 22.0% lower |
| Total wall for ten trials | 78.060 s | 48.750 s | Includes cold baseline run; not a warm-cache speedup claim |
| Failed full-suite runs | 0/10 | 0/10 | No reproduced flakes |

| Trial | Before wall (s) | After wall (s) | Before CPU (s) | After CPU (s) |
| --- | ---: | ---: | ---: | ---: |
| 1 | 17.36 | 4.94 | 15.51 | 11.40 |
| 2 | 7.32 | 4.93 | 13.84 | 11.56 |
| 3 | 6.57 | 4.72 | 15.02 | 11.01 |
| 4 | 9.93 | 4.79 | 14.06 | 11.09 |
| 5 | 6.14 | 4.93 | 14.27 | 11.20 |
| 6 | 6.02 | 4.90 | 14.12 | 11.08 |
| 7 | 6.15 | 4.88 | 14.00 | 11.33 |
| 8 | 6.15 | 4.92 | 14.39 | 11.42 |
| 9 | 6.26 | 4.89 | 14.51 | 11.15 |
| 10 | 6.16 | 4.85 | 14.46 | 11.01 |

Before warm-only median (trials 2–10) is 6.16 s: the reduction is still 20.5%. Peak single-child RSS is not aggregate concurrent memory; no RAM saving is claimed. A threads-pool pilot passed but used about 733 MiB single-child RSS versus about 285 MiB in the baseline and did not establish a latency win, so it was rejected. The retained configuration still caps total workers at two.

## Hosted CI

The latest pre-change upstream PR [run 52147416995](https://github.com/tusharneje-07/archboard/actions/runs/52147416995) took 67 s from creation to completion, a 44 s job, and a 20 s verification step. Test duration was 6.12 s; format/lint/type checks took about 11 s, pnpm setup about 8 s, Node/store-cache setup about 7 s, dependency install about 1 s, and builds about 2 s. The 134 MiB pnpm store was a cache hit. Queue/setup and checks, rather than test assertions alone, dominate CI.

The matching post-merge baseline [run 52147681514](https://github.com/tusharneje-07/archboard/actions/runs/52147681514) took 57 s end to end, a 49 s job, and a 29 s verification step. These two runs have the baseline's source tree; their medians are 62 s end to end, 46.5 s job wall, and 24.5 s verify. The 13 successful upstream PR runs on December 27 had a 51 s median end-to-end time, but contain different feature/test revisions and are context rather than a controlled baseline.

After-change hosted CI measurements will be added from this PR before handback. Local suite reductions are measured; hosted savings are not inferred from them.

## Thirty-day failure history

The [CI failure audit](test-audit-ci.md) accounts for all 323 Actions runs in upstream and fork from November 28 through December 28: 47 failed logs were retrievable. Upstream PR CI failed 17/87 times (19.5%). None was established to be intermittent. Seven upstream PR failures were deterministic setup/configuration failures, two were obsolete assistant-skill assertions, one caught a real line-label font regression, and seven were formatting/lint/type defects. The fork adds 3 failures among 24 PR runs. Duplicate push/PR events are separate CI runs, not independent bugs. External Vercel authorization checks are outside the test-flake denominator.

Local history: read all 41 pre-existing user threads and 102 additional agent/evaluation threads listed for this project in the window, totaling 10,778 activity items. The archived-thread query returned none. Read continuations of 18 truncated test/verification command outputs. This covers accessible T3 activity, not unrecorded shell sessions or other machines. Searches included failed assertions, suites, timeouts, and test/verify invocations; copied reports and repeated log reads were deduplicated by underlying failure.

| Local failure | Classification and outcome |
| --- | --- |
| State-machine audit: seven red save/storage cases, activity 20 | Real bugs reproduced before fixes: cross-Project history, broken nested duplicates, lost reference image, false successful storage, exhausted retry status and stale retry invalidation. Keep these regression cases. |
| State-machine audit, activity 23 | Existing migration compatibility test caught a new regression during the fix. Keep it. |
| Agent text audit, activity 280/283; independent race evaluation variants | Real stale-queue/keepalive abort race, reproduced and fixed. Keep the current regression. |
| Agent text audit, activity 1289/1402 | Old fallback skill tool returned empty text. Keep the current renamed schema-fallback boundary; this is successor coverage, not evidence the current title failed historically. |
| Drizzle migration: API same-owner assertion | Stale test expected `user_id`; helper now returns `userId`. Test maintenance, not a product bug or flake. |
| Schema migration: nullable handle representation | Old schema-shape expectation after migration. Test maintenance; preserve runtime contract validation. |
| Tailwind migration: version display expected `class="auth-version"` | Markup-overfitted test failed on an intentional styling change. Current redundant span regex is removed; visible version assertion stays. |
| Initial request suite failed to resolve `@/lib/validation` | Checkout/alias/dependency setup defect, before test execution. |
| Six permanent-HTTP retry cases timed out in an early save-worker experiment | Deterministic test harness/deferred failure signaling, not evidence of an intermittent flake. Later cases use controlled timers and deferred completion. |
| Ablation hierarchy probe expected no lint errors for an invalid fixture | Evaluation fixture omitted required parent extent/zIndex. Not a current product regression test. |

Local sources: [state-machine audit](t3-thread://v2/b721f711-fd6b-4951-8b1b-2d811d254d07/472b8829-0413-43ba-ab00-229f387f7e61), [agent text audit](t3-thread://v2/b721f711-fd6b-4951-8b1b-2d811d254d07/b5dc5735-866e-4061-a657-e8df1c12d637), [Drizzle migration](t3-thread://v2/b721f711-fd6b-4951-8b1b-2d811d254d07/a387be3d-6bb4-4d78-96aa-d24b2f37dccd), [styling migration child](t3-thread://v2/b721f711-fd6b-4951-8b1b-2d811d254d07/thread:delegated-task:command%3Amcp%3A8eedf4be-8169-40c4-8613-06a3749eb921%3Adelegate-task%3Aa9e82bcc-dc6d-45fd-af0d-44e94ef9039b), [ablation audit](t3-thread://v2/b721f711-fd6b-4951-8b1b-2d811d254d07/8127a09b-74cd-44a4-93a7-5cdd43903458).

## Good tests

“Good” is historical evidence, not a requirement that every useful test previously failed. These eleven cases/boundaries remain protected:

- `lineData`: preserves line styles and font settings when converting to connector controls — upstream PR #24 failed on DM Mono/18 becoming Google Sans/10; product fix `c18da3e360b72afe65fa011d366faa2c089307b3` restores fallback fields, merged in `acb64ee`.
- `projectStorage`: keeps current extensions and migrates both legacy formats in order — existing test caught a regression during the state-machine fix.
- `projectStorage`: isolates undo, redo and editing state on opening another Project; keeps nested nodes attached in a duplicate; round trips a changed reference image through active and compressed storage; rejects a failed write instead of publishing the old active snapshot — four failing regression cases before the product fixes merged in PR #44 (`fc77803`).
- `latestProjectSave`: stops indicating retries when exhausted, for both normal and keepalive saves; invalidates a retry when a newer edit cannot be stored — three failing regression cases from the same audit.
- `latestProjectSave`: does not let a stale queued publication abort the keepalive flush — explicitly reproduced real abort race in the local agent text audit.
- `mcp-app`: exposes the schema as a tool for clients without resource reading — successor of the fallback tool boundary that exposed empty skill text locally. Preserve actual content retrieval, not just registration.

## Review workflow and decisions

Requested model: `gpt-6-luna`, medium, Codex provider. One end-to-end classification pilot covered four cases and produced an artifact with mutation and overlap reasoning; parent grading accepted all four. Freeze revision/prompt/rubric, then two waves of two read-only agents: API (55), Project lifecycle (54), diagram/editor (43), assistant/fonts/policy (32 registered cases). Together with the pilot, all 188 registered cases are covered. No provider substitutions or delegate code edits occurred. The historical CI audit used the same requested model; parent inspection corrected its initially over-conservative classification of the font regression.

The two-worker bound used about 4 GiB available RAM, 4.7 GiB disk headroom and an observed Codex process around 427 MiB RSS. Review workers installed nothing and ran no builds. Their separate prepared checkouts shared no node_modules. Reports stayed in distinct `/tmp` files; the final decisions are durable here. Parent owns integration and verification. No architecture or hard-to-reverse decision was introduced.

The [complete 188-case matrix](test-audit-decisions.md) has 166 keep, 17 trim and five delete decisions. Three trim cases are merged into existing cases; five duplicate cases are deleted outright. Identity checks stay because they can detect unwanted cloning. Active negative security/ownership rules and legacy saved-format compatibility stay. The obsolete removed-file assistant test found in historical CI was already gone at baseline.

The main latency improvement comes from an explicit allowlist of eleven pure suites sharing workers. This is not a global isolation disable: mocked globals, timers, API/database tests and new suites keep default per-file isolation. Reassess an allowlisted suite before adding side effects. Both benchmark commands retain `ARCHBOARD_BENCHMARK=1`; their equivalence assertions passed after discovery changed.

Final checks: `CI=true ENVIRONMENT=dev pnpm verify`; ten accepted full-suite runs before/after; both opt-in benchmarks. Build output is local. No production, live database, daily-driver build/preview, or deployment channel was changed. Zero failures in ten runs does not establish a zero future flake rate.
