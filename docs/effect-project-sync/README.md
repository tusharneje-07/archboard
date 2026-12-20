# Effect v4 project synchronization

The first Effect slice owns project request deadlines and autosave uploads. React Flow, Zustand, Zod, the diagram format, and the assistant engine remain in place.

Each project session has one upload supervisor and a one-slot sliding queue. A newly published snapshot interrupts the active upload, including its retry delay, before the newest pending snapshot starts. A revision guard suppresses late results from interrupted work. The edit scheduler publishes immediately after an idle period, coalesces further edits in that burst, then publishes its newest trailing snapshot after 350 ms of silence. The worker can preempt every published snapshot; the scheduler decides which raw edits to publish.

Local persistence happens before each leading/trailing publish and on unmount. Visibility becoming hidden or pagehide bypasses coalescing, persists the latest local snapshot, and starts a best-effort fetch with keepalive. Consecutive hidden/pagehide notifications deduplicate the same snapshot. The teardown upload is independent of the closing session and still has the request deadline. It does not retry during teardown. Browsers enforce keepalive payload and lifecycle limits, so delivery is not guaranteed and local recovery remains necessary.

Authenticated requests use a 12-second overall deadline, including token lookup, response reading, and one refresh on HTTP 401. Expected failures are tagged errors and the Promise bridge preserves status and project-limit details. The autosave worker retries network failures, timeouts, HTTP 429, and HTTP 500–599 only. Effect Schedule applies four retries with exponential delays starting at 500 ms and jitter between 80% and 120% of each delay. HTTP 409 and all other 4xx responses, invalid responses, and other errors are terminal. The online event immediately restarts the latest transient failure or publishes any newer pending edit, bypassing backoff. Other project API callers do not gain automatic mutation retries. Spans mark request and autosave boundaries; this change does not configure a telemetry exporter.

The server rejects incoming timestamps older than the stored timestamp with HTTP 409. This guards against delayed stale writes, including a write that completes after the browser cancels it. It is not full optimistic concurrency control: equal timestamps are accepted and client clock skew can cause conflicts. A future multi-client protocol should use server-issued revisions.

The editor header exposes idle, saving, saved, offline, retrying, and conflict status using existing theme tokens. Terminal failures also use the existing diagnostic path. Dirty edits held by the scheduler prevent an older upload from publishing a misleading saved status. This queue is not a durable offline outbox, does not promise background delivery after closing a tab, and does not merge conflicting edits. The local snapshot remains the recovery source.

## Measurements

Open `visualizer.html` for the latest interactive comparison and `metrics.latest.json` for seven raw samples per scenario and mode. `metrics.json` preserves the original pilot measurements unchanged. The comparison includes costs as well as benefits. These are synthetic workload measurements, not production traces or canvas frame-rate measurements.

Run from the repository root:

```sh
pnpm install --frozen-lockfile
pnpm exec node scripts/benchmarks/runProjectSync.mjs 4f7c74e /tmp/project-sync-metrics.json
ENVIRONMENT=dev pnpm run build --outDir /tmp/archboard-effect-build
pnpm exec node scripts/benchmarks/measureBundle.mjs /tmp/archboard-effect-build
```

The benchmark loads the original project API source from the requested Git commit. It compares baseline dispatch, the previous serial Effect worker loaded from commit a1c24b4, and the current preempting worker. All modes run the production compressor; the baseline uses its original request adapter and the two Effect modes use the current adapter. Baseline includes an idle worker outside the measured interval, so these numbers do not measure initialization or memory overhead.

The eligible-snapshot scenario retains the prior metrics: requests, attempted JSON body bytes, peak concurrency, compression time, final-dispatch acknowledgment latency (`latestSaveMs`), elapsed time, and saved revision. Its 20 snapshots arrive 10 ms apart with a 150 ms transport delay. The new `lastEditToSavedMs` metric starts before scheduling, not when an upload begins. Separate raw-edit scenarios measure one isolated edit, a 20-edit burst, and two edits 400 ms apart while transport takes 1000 ms. Baseline and serial Effect use the former trailing-only scheduler for these scenarios; current Effect uses the actual leading/trailing scheduler. The current mode waits for its saved status as well as acknowledgment. Raw-edit runs exercise the scheduler directly; React rendering and localStorage persistence costs are excluded.

Each mode/scenario has one warm-up and seven measured runs. Values are medians; raw samples are retained. The fetch adapter honors abort signals and counts cancelled versus completed attempts separately. Attempted body bytes are not delivered network bytes. Cancelled attempts can consume server resources and cannot undo a server commit, which is why the timestamp guard remains. All transport delays are simulated with real timers; no database or external service is contacted. These workloads do not measure canvas performance or typical typing.

Bundle totals include every emitted `.js` chunk, including lazy chunks, but exclude source maps, CSS, and HTML. Gzip uses Node's `gzipSync` defaults separately per file. The initial entry is reported separately. The baseline and changed build use `ENVIRONMENT=dev`, the same installed dependencies and toolchain, separate empty output directories, and no credentials. Total size is not the amount fetched at startup.

The original source-line metric covers the six original pilot modules. The latest metric includes every production module changed by this PR, with its file list in metrics.latest.json. Both count comments and blank lines. It includes new modules; it is not a net reduction claim. Tests, benchmark tooling, package-manager migration, and documentation are excluded.

Package scripts, CI, and the lockfile use pnpm. Effect is pinned to 4.2.1; TypeScript's declared minimum is raised to 5.9.3 for v4 compatibility. The former npm lockfile is replaced with pnpm-lock.yaml.
