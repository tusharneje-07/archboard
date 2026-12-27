# Compute workflows and history audit

Audit date: 2026-12-27. Code baseline: `4e307e3`.

The audit sampled thirteen relevant parent conversations, with targeted activity reads for
timings, failures, and resource measurements. These are historical observations, not a
continuous host profile. Reported performance numbers below were recorded by the original
agents and were not rerun for this document. No historical OOM kill or host-wide CPU
saturation was established. Provider waiting time is not local CPU time.

## What consumed resources

| Evidence | Resource and consequence | Status / prevention |
| --- | --- | --- |
| Parser benchmark process: 7,600,968 KiB RSS (about 7.25 GiB), 103% CPU after 55 seconds. Host: 15 GiB RAM, 1.6 GiB available, 4.1 GiB swap used. | Measured memory pressure and roughly one busy CPU core. Long lazy-parser runs retained native memory. | The experiment changed to bounded batches with cleanup. Keep benchmark memory/time budgets explicit; do not equate a JavaScript heap limit with a native-memory limit. |
| Full native-addon parsing was 3.96–4.57 times slower than native JSON parsing; lazy full materialization was 3.89–5.41 times slower. | An optimization candidate would have increased CPU work. | Rejected; keep the existing native JSON implementation. |
| Text-evaluation pilots and batches hit usage caps, unsupported account/model combinations, and closed provider streams. One pilot explored for ten minutes without producing an artifact. | Model availability and wasted agent work; no evidence this was local CPU exhaustion. | Check the requested provider end to end before fanout. Stop repeated identical failures and report the blocker. |
| Evaluation conditions used different prompts. Nine otherwise completed submissions needed replacement; nine valid ones were retained. | Avoidable model/token and validation work. | Freeze prompts and rubric before running replicates. Rerun only invalid trials. |
| Grader reports written inside submissions caused formatting failures. Shared temporary `node_modules` symlinks caused wrong-checkout resolution and repeated installation failures. | Setup, grading, and recovery work. | Put reports outside checked source trees. Install separately per worktree, sharing the pnpm content store. |
| Nine stale evaluation worktrees later required cleanup. | Retained disk and setup artifacts; idle worktrees alone do not prove active RAM use. | Assign cleanup ownership; preserve unique artifacts and honor the current authorization before removing anything. |
| A local development launch triggered dependency setup; `/home` reached 100% usage with 4.1 MiB free. Dependency installation, Vite writes, and even tool-output capture failed with ENOSPC. | Measured disk exhaustion blocked compute from making progress. | Check disk headroom before dependency/build fanout; use the committed pnpm lockfile and independent installs backed by the shared store. Do not delete unrelated caches or worktrees automatically. |

Sources (T3 links require access to the original project history):

- [Add simdjson Parsing Performance](t3-thread://v2/b721f711-fd6b-4951-8b1b-2d811d254d07/424fffc7-e5dd-4736-9be8-6b3ed70df757): activity positions 38 and 44; messages 52 and 79.
- [Agent-facing text audit](t3-thread://v2/b721f711-fd6b-4951-8b1b-2d811d254d07/b5dc5735-866e-4061-a657-e8df1c12d637): positions 586, 653, 699, 729, 755, 770–792, 839–875, 1079, 1254, 1266, and 1511.
- [Prune and Benchmark Agent Docs](t3-thread://v2/b721f711-fd6b-4951-8b1b-2d811d254d07/8127a09b-74cd-44a4-93a7-5cdd43903458): positions 110 and 173.
- [Remove closed PR worktrees](t3-thread://v2/b721f711-fd6b-4951-8b1b-2d811d254d07/2823c0d6-f4ca-46d0-8cc6-75f2493ff5eb): position 25.
- [Tailwind CSS Usage](t3-thread://v2/b721f711-fd6b-4951-8b1b-2d811d254d07/a1209ef7-421e-403f-87b4-fdd1a450146a): activity positions 695–701; messages 707 and 755. The earlier package-manager/lockfile mismatch has since been resolved.

## Avoid repeating delivered work

- [PR #43](https://github.com/tusharneje-07/archboard/pull/43) combined type checking
  with `vp check`, removed duplicate `tsc -b` passes from verification/build, switched to
  shallow checkout, and canceled stale PR CI runs. `pnpm verify` already includes type checking.
- [PR #42](https://github.com/tusharneje-07/archboard/pull/42) consolidated standalone
  checks into oxlint/Vitest. Do not add a second test runner for the same checks.
- [PR #16](https://github.com/tusharneje-07/archboard/pull/16) narrowed render subscriptions,
  deferred serialization/persistence, and split entry code. Its original three-trial
  measurements reported node drag 899.1→368.2 ms, inspector typing 741.7→347.6 ms,
  and entry JavaScript 1,142.01→411.26 kB. New work should measure remaining hot paths.

The previous build audit reported a sub-three-second test suite. Sharding, remote result
caches, additional dependency-install jobs, or a larger runner need a fresh measurement
before adding infrastructure. Faster wall time from parallelism can consume more total CPU.

## Routine development

1. Keep `node_modules` local to each isolated worktree. Run
   `pnpm install --frozen-lockfile`; pnpm reuses its content-addressed store. Do not replace
   dependency directories with shared mutable symlinks.
2. During editing, run the affected tests or checks. Run `pnpm verify` on the final tree
   before completion. Repeat after changes, failures, or unresolved concerns; reuse a
   passing result for the same unchanged tree.
3. Local verification needs local development configuration. In an isolated checkout,
   `ENVIRONMENT=dev pnpm verify` matches CI and avoids requiring production auth settings.
   It writes generated local build output; it does not require starting a preview server.
4. Record the command, revision, environment, test result, and relevant limitations in the
   PR. Separate measured savings from expectations.

## Multi-agent evaluations (when authorized)

1. Freeze the source revision, task prompt, condition-specific input, rubric, timeout,
   artifact path, and requested provider/model. Verify the grader on a known artifact.
2. Run one end-to-end pilot through artifact creation and grading. A catalog entry alone
   does not establish account access or quota. Resolve setup failures before launching
   replicates; do not silently substitute providers/models.
3. Choose a bounded wave size using available memory, per-worker peak RSS, disk headroom,
   and provider capacity. Leave headroom for the user's running applications. Do not assume every
   logical CPU can support an independent build or browser.
4. Give each worker an isolated checkout and distinct artifact directory. Keep evaluation
   reports outside directories included by format/lint checks. Persist valid completed
   results before retrying failed trials.
5. Stop repeated identical quota/auth/transport failures. Reconcile task state before replacing
   a worker whose connection failed; the original may still complete. State the blocker and
   preserve completed artifacts. Assign ownership for stopping task-owned processes and cleaning
   terminal worktrees under the applicable authorization; never remove active or unique work.

## Bounded performance measurements

Use the same fixture and outputs before and after a change. Start with a small representative
sample, then a few trials. Set a time limit and an RSS budget before a native-addon or large
diagram benchmark. Reduce batch size or stop if the budget is exceeded; monitor swap as
well as heap usage. Do not solve a memory-growth bug by raising a heap limit.

Measure wall time and total user/system CPU time separately. A process tree or worker pool
needs aggregate measurement; one process's peak RSS is not aggregate concurrent memory.
Record fixture size, trial count, machine contention, and output equivalence. Avoid fragile
timing assertions in ordinary regression tests. Do not extrapolate synthetic hot-path speedups
to the whole application or claim reduced energy use without measuring it.

## Ranking workflow improvements

Win size is expected resource reduction for the affected workload, not whole-app speedup.
High means eliminating a repeated full operation or a demonstrated scaling bottleneck;
medium means a material bounded reduction; low means small or unproven savings.

| Workflow improvement | Expected win | Risk | Qualification |
| --- | --- | --- | --- |
| Pilot/freeze evaluations before fanout; retain valid trials | High | Low | Prevents repeating invalid/unavailable runs; savings depend on future evaluations. |
| Bound native benchmark batches and memory | High | Low | Prevents recurrence of the observed 7.25 GiB process; does not speed up an accepted runtime path. |
| Focus checks while editing; one final passing verification | Medium | Low | Avoids redundant commands without removing final correctness checks. |
| Independent dependency directories with shared pnpm store | Medium | Low | Avoids observed repair work; no new package-cache service. |
| Explicit terminal artifact/worktree cleanup ownership | Medium | Low | Disk retention benefit; no automatic deletion or measured RAM savings. |

## Candidates needing profiles before implementation

Assistant snapshots decode full history and compare serialized message parts; repeated icon
catalog mounts can refetch catalogs; search text is rebuilt per query; nested absolute-position
lookups scan ancestors. These are candidates, not demonstrated wins. Assistant incremental
updates and catalog caching carry medium risk because of snapshot correctness, staleness and
retained memory; ancestor indexing needs legacy-position semantics preserved. Measure real
workloads before adding caches or broad rewrites. Existing animation components already gate
work by visibility/offscreen state; a blanket animation change is not justified by this audit.

These are reversible workflow instructions, not a new architecture or an automatic permission
to delegate, change providers, delete resources, or touch production.
