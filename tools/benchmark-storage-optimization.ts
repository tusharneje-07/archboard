import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";

import type { Edge, Node } from "@xyflow/react";
import { Schema } from "effect";

import { shapeKinds } from "../src/features/diagram/dataSchemas.ts";
import {
  baseData,
  normalizeDiagramEdges,
  normalizeDiagramNodes,
  normalizeNodeDimensions,
} from "../src/features/diagram/editorModel.ts";
import { decodeDiagram, encodeDiagram, stringifyCompactDiagram } from "../src/features/diagram/storageCodec.ts";
import type { EdgeData, NodeData, ShapeKind } from "../src/features/diagram/types.ts";
import { isRecord } from "../src/lib/validation.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const BENCH_DIR = path.join(ROOT, ".benchmark", "storage-optimization");
const FIXTURES_DIR = path.join(BENCH_DIR, "fixtures");
const RESULTS_DIR = path.join(BENCH_DIR, "results");

type Phase = "current" | "new";
type ProjectName = "Project-1" | "Project-2" | "Project-3";

type FixtureDiagram = {
  nodes: Array<Node<NodeData>>;
  edges: Array<Edge<EdgeData>>;
};

type ThemeConfig = {
  fill: string;
  border: string;
  textColor: string;
  borderWidth: number;
  borderStyle: "solid" | "dashed";
  dashLength: number;
  dashGap: number;
  fillOpacity: number;
  borderOpacity: number;
  textOpacity: number;
  radius: number;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  align: "left" | "center" | "right";
  vertical: "top" | "center" | "bottom";
  padding: number;
  wrapMode: "wrap" | "nowrap" | "break-word";
  lineHeight: number;
};

type ValidationEntry = {
  nodes: number;
  distinctKinds: number;
  distinctThemes: number;
  roundTripOk: boolean;
  note?: string;
};

type SizeRow = {
  phase: Phase;
  project: ProjectName;
  nodes: number;
  distinctKinds: number;
  distinctThemes: number;
  actualBytes: number;
  plainBytes: number;
  minifiedBytes: number;
  actualLines: number;
  plainLines: number;
};

type SampleRow = {
  phase: Phase;
  project: ProjectName;
  representation: "actual" | "plain" | "minified";
  run: number;
  ms: number;
};

type SummaryRow = {
  phase: Phase;
  project: ProjectName;
  representation: "actual" | "plain" | "minified";
  failures: number;
  count: number;
  median: number;
  mean: number;
  p95: number;
  min: number;
  max: number;
};

const FONTS = ["Arial", "Inter", "Georgia", "Verdana", "Courier New"] as const;
const ALIGNS = ["left", "center", "right"] as const;
const VERTICALS = ["top", "center", "bottom"] as const;
const WRAPS = ["wrap", "nowrap", "break-word"] as const;

const fixtureSchema = Schema.Struct({
  nodes: Schema.mutable(Schema.Array(Schema.Unknown)),
  edges: Schema.mutable(Schema.Array(Schema.Unknown)),
});

function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r: number;
  let g: number;
  let b: number;
  if (h < 60) {
    [r, g, b] = [c, x, 0];
  } else if (h < 120) {
    [r, g, b] = [x, c, 0];
  } else if (h < 180) {
    [r, g, b] = [0, c, x];
  } else if (h < 240) {
    [r, g, b] = [0, x, c];
  } else if (h < 300) {
    [r, g, b] = [x, 0, c];
  } else {
    [r, g, b] = [c, 0, x];
  }
  const toHex = (n: number) =>
    Math.round((n + m) * 255)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function makeTheme(index: number): ThemeConfig {
  const hue = (index * 37) % 360;
  const isDashed = index % 3 === 1;
  return {
    fill: hslToHex(hue, 0.58, 0.9 - (index % 4) * 0.04),
    border: hslToHex(hue, 0.48, 0.45 + (index % 3) * 0.06),
    textColor: hslToHex((hue + 180) % 360, 0.45, 0.18 + (index % 3) * 0.05),
    borderWidth: 1 + (index % 4) * 0.5,
    borderStyle: isDashed ? "dashed" : "solid",
    dashLength: isDashed ? 6 + (index % 5) * 2 : 8,
    dashGap: isDashed ? 4 + (index % 3) * 2 : 5,
    fillOpacity: 100 - (index % 5) * 5,
    borderOpacity: 100 - (index % 4) * 5,
    textOpacity: 100,
    radius: (index % 6) * 4,
    fontFamily: FONTS[index % FONTS.length] ?? "Arial",
    fontSize: 12 + (index % 5),
    fontWeight: 400 + (index % 4) * 100,
    align: ALIGNS[index % ALIGNS.length] ?? "center",
    vertical: VERTICALS[index % VERTICALS.length] ?? "center",
    padding: 8 + (index % 4) * 4,
    wrapMode: WRAPS[index % WRAPS.length] ?? "wrap",
    lineHeight: Number((1.2 + (index % 4) * 0.1).toFixed(2)),
  };
}

function buildNode(index: number, kind: ShapeKind, theme: ThemeConfig): Node<NodeData> {
  const num = String(index + 1).padStart(2, "0");
  const col = index % 10;
  const row = Math.floor(index / 10);
  const width = kind === "diamond" ? 120 : 180;
  const height = kind === "diamond" ? 120 : kind === "line" ? 40 : 90;
  const label = `Node ${num} - Unit ${String.fromCharCode(65 + (index % 26))}`;
  const base = baseData(kind, label);
  const data: NodeData = {
    ...base,
    ...theme,
    kind,
    label,
    width,
    height,
  };
  if (kind === "freehand") {
    data.freehandPoints = [
      { x: 10, y: 45 },
      { x: 60, y: 20 },
      { x: 120, y: 65 },
      { x: 170, y: 35 },
    ];
    data.freehandStyle = "solid";
    data.freehandHighlighter = false;
  }
  return normalizeNodeDimensions({
    id: `shape-${num}`,
    type: kind === "freehand" ? "freehand" : "shape",
    position: { x: col * 220, y: row * 150 },
    style: { width, height },
    zIndex: kind === "container" ? 0 : 2,
    draggable: kind !== "line",
    data,
  });
}

function generateFixtures(): Map<ProjectName, FixtureDiagram> {
  const singleTheme = makeTheme(0);
  return new Map<ProjectName, FixtureDiagram>([
    [
      "Project-1",
      {
        nodes: Array.from({ length: 50 }, (_, i) => {
          const kind = shapeKinds[i % shapeKinds.length] ?? "rectangle";
          return buildNode(i, kind, makeTheme(i));
        }),
        edges: [],
      },
    ],
    [
      "Project-2",
      {
        nodes: Array.from({ length: 50 }, (_, i) => buildNode(i, "rectangle", singleTheme)),
        edges: [],
      },
    ],
    [
      "Project-3",
      {
        nodes: Array.from({ length: 50 }, (_, i) => buildNode(i, "rectangle", makeTheme(Math.floor(i / 5)))),
        edges: [],
      },
    ],
  ]);
}

function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function ensureDirs() {
  for (const dir of [
    FIXTURES_DIR,
    RESULTS_DIR,
    path.join(BENCH_DIR, "current"),
    path.join(BENCH_DIR, "new"),
    path.join(BENCH_DIR, "graphs"),
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function gitCommit(): string {
  try {
    return execSync("git rev-parse HEAD", { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

function percentileNearestRank(sorted: Array<number>, p: number): number {
  if (sorted.length === 0) {
    return 0;
  }
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))] ?? 0;
}

function summarize(samples: Array<number>) {
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
  return {
    count: sorted.length,
    median: Number(median.toFixed(4)),
    mean: Number((sum / sorted.length).toFixed(4)),
    p95: Number(percentileNearestRank(sorted, 95).toFixed(4)),
    min: Number((sorted[0] ?? 0).toFixed(4)),
    max: Number((sorted.at(-1) ?? 0).toFixed(4)),
  };
}

function parsePhase(): Phase {
  const idx = process.argv.indexOf("--phase");
  const value = idx >= 0 ? process.argv[idx + 1] : "current";
  if (value !== "current" && value !== "new") {
    throw new Error(`Invalid --phase value: ${value}. Use "current" or "new".`);
  }
  return value;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => deepEqual(item, b[i]));
  }
  if (!isRecord(a) || !isRecord(b)) {
    return false;
  }
  const ak = Object.keys(a).sort();
  const bk = Object.keys(b).sort();
  return ak.length === bk.length && ak.every((k, i) => k === bk[i] && deepEqual(a[k], b[k]));
}

function verifyThemeDistinctness(name: ProjectName, nodes: Array<Node<NodeData>>): number {
  const set = new Set<string>();
  for (const node of nodes) {
    const d = node.data;
    set.add(
      JSON.stringify({
        fill: d.fill,
        border: d.border,
        textColor: d.textColor,
        borderWidth: d.borderWidth,
        borderStyle: d.borderStyle,
        dashLength: d.dashLength,
        dashGap: d.dashGap,
        fillOpacity: d.fillOpacity,
        borderOpacity: d.borderOpacity,
        textOpacity: d.textOpacity,
        radius: d.radius,
        fontFamily: d.fontFamily,
        fontSize: d.fontSize,
        fontWeight: d.fontWeight,
        align: d.align,
        vertical: d.vertical,
        padding: d.padding,
        wrapMode: d.wrapMode,
        lineHeight: d.lineHeight,
      }),
    );
  }
  const expected = name === "Project-1" ? 50 : name === "Project-2" ? 1 : 10;
  if (set.size !== expected) {
    throw new Error(`${name}: expected ${expected} distinct themes, found ${set.size}.`);
  }
  return set.size;
}

const envSchema = Schema.Struct({
  os: Schema.optional(Schema.String),
  cpu: Schema.optional(Schema.String),
  cpuCores: Schema.optional(Schema.Finite),
  ramBytes: Schema.optional(Schema.Finite),
  nodeVersion: Schema.optional(Schema.String),
  currentCommit: Schema.optional(Schema.String),
  currentTimestamp: Schema.optional(Schema.String),
  newCommit: Schema.optional(Schema.String),
  newTimestamp: Schema.optional(Schema.String),
});
type EnvInfo = typeof envSchema.Type;

function loadEnv(filePath: string): EnvInfo {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  const parsed: unknown = JSON.parse(fs.readFileSync(filePath, "utf8"));
  return Schema.decodeUnknownSync(envSchema)(parsed);
}

const validationEntrySchema = Schema.Struct({
  nodes: Schema.Finite,
  distinctKinds: Schema.Finite,
  distinctThemes: Schema.Finite,
  roundTripOk: Schema.Boolean,
  note: Schema.optional(Schema.String),
});
const validationFileSchema = Schema.Struct({
  current: Schema.optional(Schema.Record(Schema.String, validationEntrySchema)),
  new: Schema.optional(Schema.Record(Schema.String, validationEntrySchema)),
});
type ValidationFile = typeof validationFileSchema.Type;

function loadValidation(filePath: string): ValidationFile {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  const parsed: unknown = JSON.parse(fs.readFileSync(filePath, "utf8"));
  return Schema.decodeUnknownSync(validationFileSchema)(parsed);
}

function writeCsv<T extends Record<string, string | number>>(
  fileName: string,
  header: ReadonlyArray<keyof T>,
  rows: ReadonlyArray<T>,
  replacePhase: Phase,
) {
  const filePath = path.join(RESULTS_DIR, fileName);
  let existing: Array<string> = [];
  if (fs.existsSync(filePath)) {
    const lines = fs.readFileSync(filePath, "utf8").trim().split("\n");
    existing = lines.slice(1).filter((line) => !line.startsWith(`${replacePhase},`));
  }
  const newLines = rows.map((row) => header.map((k) => String(row[k])).join(","));
  fs.writeFileSync(filePath, [header.join(","), ...existing, ...newLines].join("\n") + "\n", "utf8");
}

type CodecApi = {
  encode: (diagram: FixtureDiagram, mode: "plain" | "compact" | "minified") => string;
  decode: (input: unknown) => { nodes: Array<unknown>; edges: Array<unknown> };
};

function loadCodecIfAvailable(): CodecApi {
  return {
    encode: (diagram, mode) => stringifyCompactDiagram(encodeDiagram(diagram), mode),
    decode: (input) => {
      const decoded = decodeDiagram(input);
      return { nodes: decoded.nodes, edges: decoded.edges };
    },
  };
}

const phase = parsePhase();
ensureDirs();

const phaseDir = path.join(BENCH_DIR, phase);
const projectNames: Array<ProjectName> = ["Project-1", "Project-2", "Project-3"];
const freshFixtures = generateFixtures();
const fixtures = new Map<ProjectName, FixtureDiagram>();

for (const name of projectNames) {
  const fixturePath = path.join(FIXTURES_DIR, `${name}.json`);
  if (fs.existsSync(fixturePath)) {
    const raw: unknown = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
    const decoded = Schema.decodeUnknownSync(fixtureSchema)(raw);
    fixtures.set(name, {
      nodes: normalizeDiagramNodes(decoded.nodes),
      edges: normalizeDiagramEdges(decoded.edges),
    });
  } else {
    const created = freshFixtures.get(name);
    if (!created) {
      throw new Error(`Missing fixture ${name}`);
    }
    fixtures.set(name, created);
    fs.writeFileSync(fixturePath, JSON.stringify(created, null, 2), "utf8");
  }
}

const codec = phase === "new" ? loadCodecIfAvailable() : null;
if (phase === "new" && !codec) {
  throw new Error("storageCodec.ts not found or invalid for --phase new.");
}

const sizeRows: Array<SizeRow> = [];
const sampleRows: Array<SampleRow> = [];
const summaryRows: Array<SummaryRow> = [];
const validationEntries: Record<string, ValidationEntry> = {};

for (const name of projectNames) {
  const fixture = fixtures.get(name);
  if (!fixture) {
    continue;
  }
  const distinctKinds = new Set(fixture.nodes.map((n) => n.data.kind)).size;
  const distinctThemes = verifyThemeDistinctness(name, fixture.nodes);

  const actual =
    phase === "new" && codec
      ? codec.encode(fixture, "compact")
      : JSON.stringify({ nodes: fixture.nodes.map(normalizeNodeDimensions), edges: fixture.edges }, null, 2);
  const parsed: unknown = JSON.parse(actual);
  const plain = JSON.stringify(parsed, null, 2);
  const minified = JSON.stringify(parsed);

  fs.writeFileSync(path.join(phaseDir, `${name}.actual.json`), actual, "utf8");
  fs.writeFileSync(path.join(phaseDir, `${name}.plain.json`), plain, "utf8");
  fs.writeFileSync(path.join(phaseDir, `${name}.minified.json`), minified, "utf8");

  let roundTripOk = true;
  if (phase === "new" && codec) {
    const decoded = codec.decode(parsed);
    const expectedNodes = fixture.nodes.map(normalizeNodeDimensions);
    roundTripOk = deepEqual(decoded.nodes, expectedNodes) && deepEqual(decoded.edges, fixture.edges);
  }

  sizeRows.push({
    phase,
    project: name,
    nodes: fixture.nodes.length,
    distinctKinds,
    distinctThemes,
    actualBytes: utf8Bytes(actual),
    plainBytes: utf8Bytes(plain),
    minifiedBytes: utf8Bytes(minified),
    actualLines: actual.split("\n").length,
    plainLines: plain.split("\n").length,
  });

  const entry: ValidationEntry = { nodes: fixture.nodes.length, distinctKinds, distinctThemes, roundTripOk };
  if (name === "Project-1") {
    entry.note = "Archboard supports 9 shape kinds; cycled across 50 shapes with 50 distinct themes (user approved).";
  }
  validationEntries[name] = entry;

  for (const repr of ["actual", "plain", "minified"] as const) {
    const payload = repr === "actual" ? actual : repr === "plain" ? plain : minified;
    const runOnce = () => {
      const start = performance.now();
      const obj: unknown = JSON.parse(payload);
      const decoded = phase === "new" && codec ? codec.decode(obj) : Schema.decodeUnknownSync(fixtureSchema)(obj);
      const nodes = normalizeDiagramNodes(decoded.nodes);
      const edges = normalizeDiagramEdges(decoded.edges);
      const elapsed = performance.now() - start;
      if (nodes.length !== 50 || edges.length !== 0) {
        throw new Error(`${name} (${repr}): unexpected loaded count ${nodes.length}/${edges.length}`);
      }
      return elapsed;
    };
    for (let w = 0; w < 5; w++) {
      runOnce();
    }
    const samples: Array<number> = [];
    for (let r = 0; r < 30; r++) {
      const ms = runOnce();
      samples.push(ms);
      sampleRows.push({ phase, project: name, representation: repr, run: r + 1, ms: Number(ms.toFixed(4)) });
    }
    summaryRows.push({ phase, project: name, representation: repr, failures: 0, ...summarize(samples) });
  }
}

writeCsv(
  "json-size.csv",
  [
    "phase",
    "project",
    "nodes",
    "distinctKinds",
    "distinctThemes",
    "actualBytes",
    "plainBytes",
    "minifiedBytes",
    "actualLines",
    "plainLines",
  ],
  sizeRows,
  phase,
);
writeCsv("loading-samples.csv", ["phase", "project", "representation", "run", "ms"], sampleRows, phase);
writeCsv(
  "loading-summary.csv",
  ["phase", "project", "representation", "failures", "count", "median", "mean", "p95", "min", "max"],
  summaryRows,
  phase,
);

const envPath = path.join(RESULTS_DIR, "environment.json");
const prevEnv = loadEnv(envPath);
const env: EnvInfo =
  phase === "current"
    ? {
        ...prevEnv,
        os: `${os.type()} ${os.release()} ${os.arch()}`,
        cpu: os.cpus()[0]?.model ?? "unknown",
        cpuCores: os.cpus().length,
        ramBytes: os.totalmem(),
        nodeVersion: process.version,
        currentCommit: gitCommit(),
        currentTimestamp: new Date().toISOString(),
      }
    : {
        ...prevEnv,
        os: `${os.type()} ${os.release()} ${os.arch()}`,
        cpu: os.cpus()[0]?.model ?? "unknown",
        cpuCores: os.cpus().length,
        ramBytes: os.totalmem(),
        nodeVersion: process.version,
        newCommit: gitCommit(),
        newTimestamp: new Date().toISOString(),
      };
fs.writeFileSync(envPath, JSON.stringify(env, null, 2) + "\n", "utf8");

const valPath = path.join(RESULTS_DIR, "validation-results.json");
const prevVal = loadValidation(valPath);
const nextVal: ValidationFile =
  phase === "current" ? { ...prevVal, current: validationEntries } : { ...prevVal, new: validationEntries };
fs.writeFileSync(valPath, JSON.stringify(nextVal, null, 2) + "\n", "utf8");

process.stdout.write(`\n=== ${phase.toUpperCase()} JSON Size Results ===\n`);
for (const row of sizeRows) {
  process.stdout.write(
    `${row.project}: actual=${row.actualBytes}B (${row.actualLines}L) plain=${row.plainBytes}B (${row.plainLines}L) minified=${row.minifiedBytes}B\n`,
  );
}
process.stdout.write(`\n=== ${phase.toUpperCase()} Load Summary (parse+decode+normalize, ms) ===\n`);
for (const row of summaryRows) {
  process.stdout.write(
    `${row.project} [${row.representation}]: median=${row.median}ms p95=${row.p95}ms mean=${row.mean}ms min=${row.min}ms max=${row.max}ms\n`,
  );
}
