import { describe, expect, it } from "vite-plus/test";

import {
  buildSloppyPolylinePaths,
  buildSloppyShapePaths,
  supportsSloppiness,
} from "../../../src/features/diagram/sloppiness";

describe("sloppiness", () => {
  it("supports sloppiness for lines, images, and standard shapes, not freehand", () => {
    expect(supportsSloppiness("rectangle")).toBe(true);
    expect(supportsSloppiness("rounded")).toBe(true);
    expect(supportsSloppiness("ellipse")).toBe(true);
    expect(supportsSloppiness("diamond")).toBe(true);
    expect(supportsSloppiness("container")).toBe(true);
    expect(supportsSloppiness("image")).toBe(true);
    expect(supportsSloppiness("text")).toBe(false);
    expect(supportsSloppiness("line")).toBe(true);
    expect(supportsSloppiness("freehand")).toBe(false);
  });

  it("builds deterministic double-pass paths for line strokes", () => {
    const points = [
      { x: 0, y: 10 },
      { x: 50, y: 20 },
      { x: 100, y: 10 },
    ];
    const first = buildSloppyPolylinePaths({ id: "line-1", points, sloppiness: 1 });
    const second = buildSloppyPolylinePaths({ id: "line-1", points, sloppiness: 1 });

    expect(first).toEqual(second);
    expect(first).toHaveLength(2);
    expect(first[0]).toContain("M ");
    expect(first[0]).not.toBe(first[1]);
  });

  it("builds deterministic double-pass paths for image shapes", () => {
    const first = buildSloppyShapePaths({
      id: "image-1",
      kind: "image",
      width: 300,
      height: 180,
      radius: 4,
      sloppiness: 1,
    });
    const second = buildSloppyShapePaths({
      id: "image-1",
      kind: "image",
      width: 300,
      height: 180,
      radius: 4,
      sloppiness: 1,
    });

    expect(first).toEqual(second);
    expect(first.fillPath).toContain("M ");
    expect(first.strokePaths).toHaveLength(2);
    expect(first.strokePaths[0]).not.toBe(first.strokePaths[1]);
  });
});
