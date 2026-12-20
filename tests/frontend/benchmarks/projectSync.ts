import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";

import { logger } from "../../../scripts/logger.mjs";
import { initialNodes } from "../../../src/features/diagram/editorModel";
import type { Project } from "../../../src/features/diagram/types";
import { createLatestProjectSave } from "../../../src/features/projects/latestProjectSave";
import type { ProjectSaveOptions } from "../../../src/features/projects/latestProjectSave";
import { remoteProjectSchema, saveRemoteProject } from "../../../src/features/projects/project-api";
import { createProjectSaveSchedule, PROJECT_SAVE_IDLE_MS } from "../../../src/features/projects/projectSaveSchedule";
import { compressProject } from "../../../src/features/projects/projectStorage";

const EDITS = 20;
const NODES = 500;
const RUNS = 7;
const mode = process.argv.includes("--baseline")
  ? "baseline"
  : process.argv.includes("--queued")
    ? "queuedEffect"
    : "effect";
type Workload = { name: string; edits: number; gapMs: number; transportMs: number; rawEdits: boolean };
const workloads = [
  { name: "eligibleSnapshots", edits: EDITS, gapMs: 10, transportMs: 150, rawEdits: false },
  { name: "isolatedEdit", edits: 1, gapMs: 10, transportMs: 150, rawEdits: true },
  { name: "editBurst", edits: EDITS, gapMs: 10, transportMs: 150, rawEdits: true },
  { name: "slowActiveUpload", edits: 2, gapMs: 400, transportMs: 1000, rawEdits: true },
] satisfies Array<Workload>;
const sample = initialNodes[0];
if (!sample) {
  throw new Error("The benchmark needs a sample diagram node.");
}
const project: Project = {
  id: "synthetic-benchmark",
  name: "Synthetic benchmark",
  createdAt: 1,
  updatedAt: 1,
  nodes: Array.from({ length: NODES }, (_, index) => ({
    ...sample,
    id: `node-${index}`,
    position: { x: (index % 20) * 220, y: Math.floor(index / 20) * 100 },
    data: { ...sample.data, label: `Service ${index}: queue / cache / worker ${index * 17}` },
  })),
  edges: [],
};

async function measure(workload: Workload) {
  let requests = 0,
    bytes = 0,
    active = 0,
    maxActive = 0,
    cancelled = 0,
    completed = 0;
  let compressionMs = 0,
    savedRevision = 0,
    lastEditAt = 0,
    latestSavedAt = 0,
    lastDispatchAt = 0;
  let failure: unknown;
  let savedStatus = false;
  const pending: Array<Promise<void>> = [];
  globalThis.fetch = async (_path, init) => {
    const body = typeof init?.body === "string" ? init.body : "";
    const snapshot = remoteProjectSchema.parse(JSON.parse(body));
    requests += 1;
    bytes += Buffer.byteLength(body);
    active += 1;
    maxActive = Math.max(active, maxActive);
    try {
      await delay(workload.transportMs, undefined, init?.signal ? { signal: init.signal } : undefined);
      savedRevision = snapshot.updatedAt;
      completed += 1;
      return Response.json({ ok: true, project: snapshot });
    } catch (error) {
      cancelled += 1;
      throw error;
    } finally {
      active -= 1;
    }
  };
  const save = async (snapshot: Project, signal: AbortSignal, options: ProjectSaveOptions = {}) => {
    const start = performance.now();
    const compressed = compressProject(snapshot);
    compressionMs += performance.now() - start;
    await saveRemoteProject(async () => "benchmark-token", compressed, { signal, ...options });
    if (snapshot.updatedAt === workload.edits) {
      latestSavedAt = performance.now();
    }
  };
  const worker = createLatestProjectSave(
    save,
    (error) => {
      failure = error;
    },
    {
      onStatusChange: (status) => {
        savedStatus = status === "saved";
        if (savedStatus && savedRevision === workload.edits) {
          latestSavedAt = performance.now();
        }
      },
    },
  );
  const dispatch = (snapshot: Project) => {
    if (snapshot.updatedAt === workload.edits) {
      lastDispatchAt = performance.now();
    }
    if (mode === "baseline") {
      pending.push(save(snapshot, new AbortController().signal));
    } else {
      worker.submit(snapshot);
    }
  };
  const scheduler = createProjectSaveSchedule<Project>(dispatch);
  let legacyTimer: ReturnType<typeof setTimeout> | undefined;
  const start = performance.now();
  try {
    for (let revision = 1; revision <= workload.edits; revision += 1) {
      const snapshot = { ...project, updatedAt: revision, name: `Revision ${revision}` };
      lastEditAt = performance.now();
      if (!workload.rawEdits) {
        dispatch(snapshot);
      } else if (mode === "effect") {
        worker.markDirty();
        scheduler.submit(snapshot);
      } else {
        clearTimeout(legacyTimer);
        legacyTimer = setTimeout(() => dispatch(snapshot), PROJECT_SAVE_IDLE_MS);
      }
      if (revision < workload.edits) {
        await delay(workload.gapMs);
      }
    }
    while (latestSavedAt === 0 || (mode === "effect" && !savedStatus)) {
      if (failure !== undefined) {
        throw failure instanceof Error ? failure : new Error(String(failure));
      }
      if (performance.now() - start > 8000) {
        throw new Error("Benchmark timed out.");
      }
      await delay(1);
    }
    await Promise.all(pending);
    return {
      requests,
      bytes,
      maxActive,
      cancelled,
      completed,
      compressionMs,
      latestSaveMs: latestSavedAt - lastDispatchAt,
      lastEditToSavedMs: latestSavedAt - lastEditAt,
      elapsedMs: performance.now() - start,
      savedRevision,
    };
  } finally {
    clearTimeout(legacyTimer);
    scheduler.close();
    await worker.close();
  }
}

function median(values: Array<number>) {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
}
async function sampleWorkload(workload: Workload) {
  await measure(workload);
  const runs = [await measure(workload)];
  for (let index = 1; index < RUNS; index += 1) {
    runs.push(await measure(workload));
  }
  const metrics = Object.fromEntries(
    Object.keys(runs[0] ?? {}).map((key) => [
      key,
      median(runs.map((run) => Object.entries(run).find(([name]) => name === key)?.[1] ?? 0)),
    ]),
  );
  return { workload, metrics, runs };
}
logger.debug = () => {};
const scenarios: Record<string, Awaited<ReturnType<typeof sampleWorkload>>> = {};
for (const workload of workloads) {
  scenarios[workload.name] = await sampleWorkload(workload);
}
const eligible = scenarios.eligibleSnapshots;
process.stdout.write(
  JSON.stringify(
    {
      mode,
      node: process.version,
      warmups: 1,
      measuredRuns: RUNS,
      metrics: eligible?.metrics,
      runs: eligible?.runs,
      scenarios,
    },
    null,
    2,
  ),
);
