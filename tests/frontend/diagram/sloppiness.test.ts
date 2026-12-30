import { describe, expect, it } from "vite-plus/test";

import { buildSloppyShapePaths, supportsSloppiness } from "../../../src/features/diagram/sloppiness";

describe("sloppiness", () => {
  it("supports sloppiness for image and standard shapes, not lines or freehand", () => {
    expect(supportsSloppiness("rectangle")).toBe(true);
    expect(supportsSloppiness("rounded")).toBe(true);
    expect(supportsSloppiness("ellipse")).toBe(true);
    expect(supportsSloppiness("diamond")).toBe(true);
    expect(supportsSloppiness("container")).toBe(true);
    expect(supportsSloppiness("image")).toBe(true);
    expect(supportsSloppiness("text")).toBe(false);
    expect(supportsSloppiness("line")).toBe(false);
    expect(supportsSloppiness("freehand")).toBe(false);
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
