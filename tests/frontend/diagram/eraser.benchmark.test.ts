import { performance } from "node:perf_hooks";

// Opt in: ARCHBOARD_BENCHMARK=1 ENVIRONMENT=dev pnpm exec vp test run tests/frontend/diagram/eraser.benchmark.test.ts
import type { Node } from "@xyflow/react";
import { expect, it } from "vite-plus/test";

import { absoluteNodePosition, baseData } from "../../../src/features/diagram/editorModel";
import { hitTestFreehandPoints, hitTestNodeSegment } from "../../../src/features/diagram/eraser";
import type { SegmentPoint } from "../../../src/features/diagram/eraser";
import type { NodeData } from "../../../src/features/diagram/types";
import { logger } from "../../../src/lib/logger";

// The previous freehand branch, including the broad-phase check after point allocation.
function previousHit(node: Node<NodeData>, nodes: Array<Node<NodeData>>, a: SegmentPoint, b: SegmentPoint) {
  const position = absoluteNodePosition(node, nodes);
  const width = Number(node.measured?.width ?? node.width ?? node.style?.width ?? node.data.width ?? 170);
  const height = Number(node.measured?.height ?? node.height ?? node.style?.height ?? node.data.height ?? 76);
  const points = node.data.freehandPoints;
  if (!points || points.length === 0) {
    return false;
  }
  const worldPoints = points.map((point) => ({ x: position.x + point.x * width, y: position.y + point.y * height }));
  return hitTestFreehandPoints(
    worldPoints,
    {
      minX: position.x,
      minY: position.y,
      maxX: position.x + width,
      maxY: position.y + height,
    },
    a,
    b,
    2 + Math.max(0, node.data.borderWidth) / 2,
  );
}
function measure(run: () => number) {
  const samples = Array.from({ length: 7 }, () => {
    const start = performance.now();
    run();
    return performance.now() - start;
  }).sort((a, b) => a - b);
  return samples[3];
}

it.skipIf(process.env.ARCHBOARD_BENCHMARK !== "1")("measures identical bounded eraser sweeps", () => {
  const nodes: Array<Node<NodeData>> = Array.from({ length: 120 }, (_, index) => ({
    id: `stroke-${index}`,
    position: { x: index * 200, y: 0 },
    width: 100,
    height: 100,
    data: {
      ...baseData("freehand"),
      borderWidth: 4,
      freehandPoints: Array.from({ length: 512 }, (_, point) => ({
        x: point / 511,
        y: 0.5 + Math.sin(point) * 0.1,
      })),
    },
  }));
  for (const offset of [-1000, 0]) {
    const run = (hit: typeof previousHit) => {
      let hits = 0;
      for (let sweep = 0; sweep < 20; sweep += 1) {
        const a = { x: offset - 10, y: 20 + sweep * 3 };
        const b = { x: offset + 110, y: a.y };
        for (const node of nodes) {
          hits += Number(hit(node, nodes, a, b));
        }
      }
      return hits;
    };
    const before = () => run(previousHit);
    const after = () => run((node, all, a, b) => hitTestNodeSegment(node, all, a, b, 2));
    expect(after()).toBe(before());
    before();
    after();
    logger.log(
      JSON.stringify({
        nodes: nodes.length,
        pointsPerNode: 512,
        sweeps: 20,
        offset,
        hits: after(),
        beforeMedianMs: measure(before),
        afterMedianMs: measure(after),
        beforeMappedPoints: 120 * 512 * 20,
        afterMappedPoints: offset === 0 ? 512 * 20 : 0,
      }),
    );
  }
});
