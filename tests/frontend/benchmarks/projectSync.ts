import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";

import { logger } from "../../../scripts/logger.mjs";
import { initialNodes } from "../../../src/features/diagram/editorModel";
import type { Project } from "../../../src/features/diagram/types";
import { createLatestProjectSave } from "../../../src/features/projects/latestProjectSave";
import { remoteProjectSchema, saveRemoteProject } from "../../../src/features/projects/project-api";
import { compressProject } from "../../../src/features/projects/projectStorage";

const EDITS = 20;
const NODES = 500;
const GAP_MS = 10;
const TRANSPORT_MS = 150;
const RUNS = 7;
const baseline = process.argv.includes("--baseline");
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

async function measure() {
  let requests = 0;
  let bytes = 0;
  let active = 0;
  let maxActive = 0;
  let compressionMs = 0;
  let savedRevision = 0;
  let lastEditAt = 0;
  let latestSavedAt = 0;
  const pending: Array<Promise<unknown>> = [];
  globalThis.fetch = async (_path, init) => {
    const body = typeof init?.body === "string" ? init.body : "";
    const snapshot = remoteProjectSchema.parse(JSON.parse(body));
    requests += 1;
    bytes += Buffer.byteLength(body);
    active += 1;
    maxActive = Math.max(active, maxActive);
    await delay(TRANSPORT_MS);
    savedRevision = snapshot.updatedAt;
    if (savedRevision === EDITS) {
      latestSavedAt = performance.now();
    }
    active -= 1;
    return Response.json({ ok: true, project: snapshot });
  };
  const save = async (snapshot: Project, signal: AbortSignal) => {
    const start = performance.now();
    const compressed = compressProject(snapshot);
    compressionMs += performance.now() - start;
    await saveRemoteProject(async () => "benchmark-token", compressed, { signal });
  };
  let failure: unknown;
  const worker = createLatestProjectSave(save, (error) => {
    failure = error;
  });
  const start = performance.now();
  try {
    for (let revision = 1; revision <= EDITS; revision += 1) {
      const snapshot = { ...project, updatedAt: revision, name: `Revision ${revision}` };
      lastEditAt = performance.now();
      if (baseline) {
        pending.push(save(snapshot, new AbortController().signal));
      } else {
        worker.submit(snapshot);
      }
      await delay(GAP_MS);
    }
    await Promise.all(pending);
    while (savedRevision !== EDITS && failure === undefined) {
      if (performance.now() - start > 5000) {
        throw new Error("Benchmark timed out.");
      }
      await delay(1);
    }
    if (failure !== undefined) {
      throw failure instanceof Error ? failure : new Error(String(failure));
    }
    return {
      requests,
      bytes,
      maxActive,
      compressionMs,
      latestSaveMs: latestSavedAt - lastEditAt,
      elapsedMs: performance.now() - start,
      savedRevision,
    };
  } finally {
    await worker.close();
  }
}

// Suppress legacy request diagnostics so stdout remains machine-readable JSON.
logger.debug = () => {};
await measure();
const runs = [await measure()];
for (let index = 1; index < RUNS; index += 1) {
  runs.push(await measure());
}
function median(values: Array<number>) {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
}
const metrics = Object.fromEntries(
  Object.keys(runs[0] ?? {}).map((key) => {
    const values = runs.map((run) => Object.entries(run).find(([name]) => name === key)?.[1] ?? 0);
    return [key, median(values)];
  }),
);
process.stdout.write(
  JSON.stringify(
    {
      mode: baseline ? "baseline" : "effect",
      node: process.version,
      workload: { edits: EDITS, nodes: NODES, gapMs: GAP_MS, transportMs: TRANSPORT_MS, warmups: 1, runs: RUNS },
      metrics,
      runs,
    },
    null,
    2,
  ),
);
