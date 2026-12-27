import type { Node } from "@xyflow/react";
import { describe, expect, it } from "vite-plus/test";

import { absoluteNodePosition, baseData } from "../../../src/features/diagram/editorModel";
import { hitTestFreehandPoints, hitTestNodeSegment } from "../../../src/features/diagram/eraser";
import type { SegmentPoint } from "../../../src/features/diagram/eraser";
import type { NodeData } from "../../../src/features/diagram/types";

function freehandNode(points: Array<SegmentPoint>): Node<NodeData> {
  return {
    id: "stroke",
    position: { x: 100, y: 200 },
    width: 100,
    height: 100,
    data: { ...baseData("freehand"), borderWidth: 12, freehandPoints: points },
  };
}

describe("freehand eraser bounds rejection", () => {
  it("does not transform points when the eraser is outside stroke-expanded bounds", () => {
    let reads = 0;
    const node = freehandNode([
      {
        get x() {
          reads += 1;
          return 0.5;
        },
        y: 0.5,
      },
    ]);
    expect(hitTestNodeSegment(node, [node], { x: 0, y: 0 }, { x: 20, y: 20 }, 2)).toBe(false);
    expect(reads).toBe(0);
  });

  it("retains border-width hits outside the node rectangle and rejects more distant swipes", () => {
    const node = freehandNode([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ]);
    expect(hitTestNodeSegment(node, [node], { x: 120, y: 192 }, { x: 180, y: 192 }, 2)).toBe(true);
    expect(hitTestNodeSegment(node, [node], { x: 120, y: 191 }, { x: 180, y: 191 }, 2)).toBe(false);
  });

  it("matches the previous world-space algorithm for parented, measured strokes and varied swipes", () => {
    const node = freehandNode([
      { x: 0, y: 0 },
      { x: 0.5, y: 1 },
      { x: 1, y: 0 },
    ]);
    node.parentId = "frame";
    node.position = { x: 10, y: 20 };
    node.measured = { width: 150, height: 80 };
    const parent: Node<NodeData> = {
      id: "frame",
      position: { x: 300, y: 400 },
      data: baseData("container"),
    };
    const nodes = [parent, node];
    const position = absoluteNodePosition(node, nodes);
    const bounds = { minX: position.x, minY: position.y, maxX: position.x + 150, maxY: position.y + 80 };
    const points = (node.data.freehandPoints ?? []).map((point) => ({
      x: position.x + point.x * 150,
      y: position.y + point.y * 80,
    }));
    for (let x = 260; x <= 500; x += 20) {
      for (let y = 380; y <= 540; y += 20) {
        const a = { x, y };
        const b = { x: x + 40, y: y + 30 };
        expect(hitTestNodeSegment(node, nodes, a, b, 2)).toBe(hitTestFreehandPoints(points, bounds, a, b, 8));
      }
    }
  });

  it("continues to reject empty and missing stroke points", () => {
    const node = freehandNode([]);
    expect(hitTestNodeSegment(node, [node], node.position, node.position, 2)).toBe(false);
    delete node.data.freehandPoints;
    expect(hitTestNodeSegment(node, [node], node.position, node.position, 2)).toBe(false);
  });
});
