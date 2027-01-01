import { describe, expect, it } from "vite-plus/test";

import {
  buildSloppyBezierPaths,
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

  it("keeps curved line strokes as hand-drawn quadratic and cubic paths", () => {
    const quadratic = buildSloppyBezierPaths({
      id: "line-curve",
      points: [
        { x: 0, y: 0 },
        { x: 50, y: 70 },
        { x: 100, y: 0 },
      ],
      sloppiness: 2,
    });
    const cubic = buildSloppyBezierPaths({
      id: "connector-curve",
      points: [
        { x: 0, y: 0 },
        { x: 30, y: 80 },
        { x: 70, y: -80 },
        { x: 100, y: 0 },
      ],
      sloppiness: 1,
    });

    expect(quadratic).toHaveLength(2);
    expect(quadratic[0]).toContain(" Q ");
    expect(quadratic[0]).not.toBe(quadratic[1]);
    expect(cubic[0]).toContain(" C ");
    expect(cubic[0]).not.toBe(cubic[1]);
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
