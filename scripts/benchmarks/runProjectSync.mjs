import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { build } from "esbuild";

const baselineCommit = process.argv[2] ?? "4f7c74e";
const output = resolve(process.argv[3] ?? "/tmp/archboard-effect-sync-metrics.json");
const scratch = await mkdtemp(join(tmpdir(), "archboard-sync-bench-"));
const root = process.cwd();
const baselineApi = execFileSync("git", ["show", `${baselineCommit}:src/features/projects/project-api.ts`], {
  encoding: "utf8",
})
  .replaceAll('"../../../scripts/logger.mjs"', JSON.stringify(join(root, "scripts/logger.mjs")))
  .replaceAll('"../../lib/validation"', JSON.stringify(join(root, "src/lib/validation.ts")));
const results = {};
for (const mode of ["baseline", "effect"]) {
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
      mode === "baseline"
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
  const data = execFileSync(process.execPath, [outfile, ...(mode === "baseline" ? ["--baseline"] : [])], {
    encoding: "utf8",
  });
  results[mode] = JSON.parse(data);
}
const result = {
  baselineCommit: execFileSync("git", ["rev-parse", baselineCommit], { encoding: "utf8" }).trim(),
  measuredAt: new Date().toISOString(),
  description:
    "Synthetic snapshots that survived debounce; real compression and request adapters; simulated 150ms transport, no external service.",
  ...results,
};
await writeFile(output, JSON.stringify(result, null, 2) + "\n");
process.stdout.write(await readFile(output, "utf8"));
