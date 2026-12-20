# Effect v4 project synchronization

The first Effect slice owns project request deadlines and autosave uploads. React Flow, Zustand, Zod, the diagram format, and the assistant engine remain in place.

Each project session has one upload worker and a one-slot sliding queue. Edits still save locally after the existing 350 ms debounce. An active upload finishes before the newest pending snapshot starts; intermediate pending snapshots are discarded before compression. Closing the session interrupts the worker and propagates cancellation to fetch. Local pagehide and unmount flushes remain synchronous.

Authenticated requests use a 12-second overall deadline, including token lookup, response reading, and one refresh on HTTP 401. Expected failures are tagged errors and the Promise bridge preserves status and project-limit details. Mutations are not automatically retried. Spans mark request and autosave boundaries; this change does not configure a telemetry exporter.

The server rejects incoming timestamps older than the stored timestamp with HTTP 409. This guards against delayed stale writes, including a write that completes after the browser cancels it. It is not full optimistic concurrency control: equal timestamps are accepted and client clock skew can cause conflicts. A future multi-client protocol should use server-issued revisions.

Failed uploads are reported through the existing diagnostic path. This queue is not a durable offline outbox, does not promise background delivery after closing a tab, and does not merge conflicting edits. The local snapshot remains the recovery source.

## Measurements

Open `visualizer.html` for the interactive comparison and `metrics.json` for all seven raw samples per mode. The comparison includes costs as well as benefits. These are synthetic workload measurements, not production traces or canvas frame-rate measurements.

Run from the repository root:

```sh
pnpm install --frozen-lockfile
pnpm exec node scripts/benchmarks/runProjectSync.mjs 4f7c74e /tmp/project-sync-metrics.json
ENVIRONMENT=dev pnpm run build --outDir /tmp/archboard-effect-build
pnpm exec node scripts/benchmarks/measureBundle.mjs /tmp/archboard-effect-build
```

The benchmark loads the original project API source directly from the requested Git commit. Baseline dispatch starts every eligible snapshot immediately, matching the former autosave callback. The Effect mode uses the actual new worker. Both modes run the production compressor and their respective request adapter. Baseline includes an idle worker outside the measured interval, so these numbers do not measure runtime initialization or memory overhead.

Each run submits 20 synthetic 500-node snapshots, 10 ms apart, to an in-memory fetch adapter with a real 150 ms timer. Inputs represent snapshots that already survived the UI debounce; this accelerated event spacing is intended to create overlap, not reproduce ordinary typing. Compression cost can delay submission in the baseline. Both modes have one warm-up and seven sequential samples. Reported values are medians; retain the raw samples to inspect variance. Requests, concurrency, bytes, compression wall time, elapsed time, and latency from the last submission to its acknowledgment are recorded. No database or external service is contacted.

Bundle totals include every emitted `.js` chunk, including lazy chunks, but exclude source maps, CSS, and HTML. Gzip uses Node's `gzipSync` defaults separately per file. The initial entry is reported separately. The baseline and changed build use `ENVIRONMENT=dev`, the same installed dependencies and toolchain, separate empty output directories, and no credentials. Total size is not the amount fetched at startup.

The source-line metric counts all lines in App.tsx, Editor.tsx, project-api.ts, projectRequest.ts, latestProjectSave.ts, and useProjectPersistence.ts, including comments and blank lines. It includes new modules; it is not a net reduction claim. Tests, benchmark tooling, package-manager migration, and documentation are excluded.

Package scripts, CI, and the lockfile use pnpm. Effect is pinned to 4.2.1; TypeScript's declared minimum is raised to 5.9.3 for v4 compatibility. The former npm lockfile is replaced with pnpm-lock.yaml.
