import { resolve } from "node:path";

import { defineConfig } from "vite-plus";

// Only audited pure suites share workers. New suites stay isolated by default.
const diagramTests = [
  "tests/frontend/diagram/freehand.test.ts",
  "tests/frontend/diagram/eraserBounds.test.ts",
  "tests/frontend/features/diagram/compression.test.ts",
  "tests/frontend/features/diagram/diagram.test.ts",
  "tests/frontend/features/diagram/editorModel.test.ts",
  "tests/frontend/features/diagram/huffman.test.ts",
  "tests/frontend/features/diagram/lineData.test.ts",
  "tests/frontend/features/diagram/normalization.test.ts",
  "tests/frontend/features/editor/diagramLayers.test.ts",
  "tests/frontend/features/editor/iconSearch.test.ts",
  "tests/frontend/features/themes/renderedColors.test.ts",
];
const benchmarkTests = process.env.ARCHBOARD_BENCHMARK === "1" ? [] : ["**/*.benchmark.test.ts"];

export default defineConfig({
  resolve: { alias: { "@": resolve(import.meta.dirname, "src") } },
  test: {
    environment: "node",
    // Bound module loading across both projects; stateful suites retain per-file isolation.
    maxWorkers: 2,
    allowOnly: !process.env.CI,
    projects: [
      {
        extends: true,
        test: { name: "diagram", include: diagramTests, isolate: false },
      },
      {
        extends: true,
        test: { name: "isolated", include: ["tests/**/*.test.ts"], exclude: [...diagramTests, ...benchmarkTests] },
      },
    ],
  },
});
