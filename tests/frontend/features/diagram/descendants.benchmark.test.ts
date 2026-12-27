// Opt in with ARCHBOARD_BENCHMARK=1 ENVIRONMENT=dev pnpm exec vp test run tests/frontend/features/diagram/descendants.benchmark.test.ts --reporter=verbose --silent=false
import { performance } from "node:perf_hooks";

import { expect, it } from "vite-plus/test";

import { collectDescendantNodeIds } from "../../../../src/features/diagram/editorModel";
import { logger } from "../../../../src/lib/logger";

type Item = { id: string; parentId?: string };
function previousCollect(nodes: Array<Item>, selected: Array<string>) {
  const included = new Set(selected);
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of nodes) {
      if (node.parentId && included.has(node.parentId) && !included.has(node.id)) {
        included.add(node.id);
        changed = true;
      }
    }
  }
  return included;
}
function measure(run: () => Set<string>) {
  const samples = Array.from({ length: 7 }, () => {
    const start = performance.now();
    run();
    return performance.now() - start;
  }).sort((a, b) => a - b);
  return samples[3];
}
it.skipIf(process.env.ARCHBOARD_BENCHMARK !== "1")("measures identical descendant closure fixtures", () => {
  const nodes: Array<Item> = Array.from({ length: 2000 }, (_, index) => ({
    id: `node-${index}`,
    parentId: `node-${index - 1}`,
  }));
  for (const [name, fixture] of [
    ["forward", nodes],
    ["reverse", [...nodes].reverse()],
  ] as const) {
    const before = () => previousCollect(fixture, ["node-0"]);
    const after = () => collectDescendantNodeIds(fixture, ["node-0"]);
    expect(after()).toEqual(before());
    before();
    after();
    logger.log(
      JSON.stringify({
        name,
        nodes: nodes.length,
        selected: 1,
        included: after().size,
        beforeMedianMs: measure(before),
        afterMedianMs: measure(after),
      }),
    );
  }
});
