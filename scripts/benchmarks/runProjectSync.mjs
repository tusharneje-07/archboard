import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { build } from "esbuild";

const baselineCommit = process.argv[2] ?? "4f7c74e";
const output = resolve(process.argv[3] ?? "/tmp/archboard-effect-sync-metrics.json");
const scratch = await mkdtemp(join(tmpdir(), "archboard-sync-bench-"));
try {
  const root = process.cwd();
  const baselineApi = execFileSync("git", ["show", `${baselineCommit}:src/features/projects/project-api.ts`], {
    encoding: "utf8",
  })
    .replaceAll('"../../../scripts/logger.mjs"', JSON.stringify(join(root, "scripts/logger.mjs")))
    .replaceAll('"../../lib/validation"', JSON.stringify(join(root, "src/lib/validation.ts")));
  const results = {};
  const queuedCommit = "a1c24b4";
  const queuedWorker = execFileSync("git", ["show", `${queuedCommit}:src/features/projects/latestProjectSave.ts`], {
    encoding: "utf8",
  });
  for (const mode of ["baseline", "queuedEffect", "effect"]) {
    const outfile = join(scratch, `${mode}.mjs`);
    await build({
      tsconfig: "tsconfig.app.json",
      entryPoints: ["tests/frontend/benchmarks/projectSync.ts"],
      outfile,
      bundle: true,
      platform: "node",
      format: "esm",
      target: "node24",
      logLevel: "silent",
      plugins:
        mode === "queuedEffect"
          ? [
              {
                name: "previous-serial-worker",
                setup(builder) {
                  builder.onLoad({ filter: /src\/features\/projects\/latestProjectSave\.ts$/ }, () => ({
                    contents: queuedWorker,
                    loader: "ts",
                    resolveDir: root,
                  }));
                },
              },
            ]
          : mode === "baseline"
            ? [
                {
                  name: "committed-project-api",
                  setup(builder) {
                    builder.onLoad({ filter: /src\/features\/projects\/project-api\.ts$/ }, () => ({
                      contents: baselineApi,
                      loader: "ts",
                      resolveDir: root,
                    }));
                  },
                },
              ]
            : [],
    });
    const data = execFileSync(
      process.execPath,
      [outfile, ...(mode === "baseline" ? ["--baseline"] : mode === "queuedEffect" ? ["--queued"] : [])],
      {
        encoding: "utf8",
      },
    );
    results[mode] = JSON.parse(data);
  }
  const result = {
    baselineCommit: execFileSync("git", ["rev-parse", baselineCommit], { encoding: "utf8" }).trim(),
    queuedCommit: execFileSync("git", ["rev-parse", queuedCommit], { encoding: "utf8" }).trim(),
    effectCommit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    measuredAt: new Date().toISOString(),
    description:
      "Real compression and request adapters with abort-aware simulated transport. Eligible-snapshot metrics are retained; raw-edit scenarios include scheduler delay and measure the last edit to saved. No external service.",
    ...results,
  };
  await writeFile(output, JSON.stringify(result, null, 2) + "\n");
  process.stdout.write(await readFile(output, "utf8"));
} finally {
  await rm(scratch, { recursive: true, force: true });
}
