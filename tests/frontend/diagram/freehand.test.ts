import type { Node } from "@xyflow/react";
import { describe, expect, it } from "vite-plus/test";

import {
  hitTestFreehandPoints,
  hitTestNodeSegment,
  hitTestPolylineSegment,
  segmentsIntersect,
} from "../../../src/features/diagram/eraser";
import {
  buildFreehandPathData,
  getCenterlineSvgPath,
  getFreehandDashArray,
  getFreehandStrokeOptions,
  getSvgPathFromStroke,
  isPenPressure,
} from "../../../src/features/diagram/freehand";
import type { NodeData } from "../../../src/features/diagram/types";

describe("freehand (tldraw parity)", () => {
  it("detects real pen/stylus pressure identically to tldraw", () => {
    expect(isPenPressure("mouse", 0.5)).toBe(false);
    expect(isPenPressure("mouse", 0)).toBe(false);
    expect(isPenPressure("touch", 0.5)).toBe(false);
    expect(isPenPressure("pen", 0)).toBe(false);
    expect(isPenPressure("pen", 0.5)).toBe(true);
    expect(isPenPressure("pen", 0.32)).toBe(true);
    expect(isPenPressure("mouse", 0.32)).toBe(true);
    expect(isPenPressure("mouse", 0.78)).toBe(true);
  });

  it("matches tldraw stroke options for solid, pen, dashed, and highlighter", () => {
    const mouseSolid = getFreehandStrokeOptions({ strokeWidth: 4, style: "solid", isPen: false, last: true });
    expect(mouseSolid.thinning).toBe(0.5);
    expect(mouseSolid.smoothing).toBe(0.62);
    expect(mouseSolid.simulatePressure).toBe(true);

    const penSolid = getFreehandStrokeOptions({ strokeWidth: 4, style: "solid", isPen: true, last: true });
    expect(penSolid.thinning).toBe(0.62);
    expect(penSolid.streamline).toBe(0.62);
    expect(penSolid.simulatePressure).toBe(false);
    expect(penSolid.size).toBeCloseTo(5.8);

    const dashed = getFreehandStrokeOptions({ strokeWidth: 4, style: "dashed", isPen: false, last: true });
    expect(dashed.thinning).toBe(0);
    expect(dashed.simulatePressure).toBe(false);

    const highlighter = getFreehandStrokeOptions({ strokeWidth: 16, isHighlighter: true, last: false });
    expect(highlighter.size).toBe(17);
    expect(highlighter.thinning).toBe(0);
    expect(highlighter.smoothing).toBe(0.5);
    expect(highlighter.streamline).toBe(0.5);
    expect(highlighter.last).toBe(false);
  });

  it("converts stroke outlines into smooth closed quadratic Bezier paths", () => {
    const d = getSvgPathFromStroke(
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ],
      true,
    );
    expect(d).toContain("Q ");
    expect(d).toMatch(/Z$/);
    expect(d).not.toContain(" L ");
  });

  it("produces smooth centerline paths for dashed/dotted strokes and dot paths for taps", () => {
    const circle = Array.from({ length: 48 }, (_, index) => {
      const angle = (index / 48) * Math.PI * 2;
      return { x: 30 + Math.cos(angle) * 20, y: 30 + Math.sin(angle) * 20 };
    });

    const solid = buildFreehandPathData(circle, { strokeWidth: 1.5, style: "solid", last: true });
    expect(solid.mode).toBe("fill");
    expect(solid.d).toContain("Q ");
    expect(solid.d).toMatch(/Z$/);

    const dashed = buildFreehandPathData(circle, { strokeWidth: 3, style: "dashed", last: true });
    expect(dashed.mode).toBe("stroke");
    if (dashed.mode === "stroke") {
      expect(dashed.d).toContain("Q ");
      expect(dashed.strokeWidth).toBe(3);
      expect(dashed.strokeDasharray).toBe("6 6");
    }

    expect(getFreehandDashArray("dotted", 3, 0.1)).toBe("0.1 6");
    expect(
      getCenterlineSvgPath([
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 20, y: 10 },
      ]),
    ).toContain("Q ");

    const dot = buildFreehandPathData([{ x: 12, y: 24 }], { strokeWidth: 4, style: "solid", last: true });
    expect(dot.mode).toBe("fill");
    expect(dot.d).toContain("M 12 24");
  });
});

describe("eraser (tldraw segment hit testing)", () => {
  it("detects fast crossing swipes without tunneling", () => {
    expect(segmentsIntersect({ x: 0, y: 50 }, { x: 100, y: 50 }, { x: 50, y: 0 }, { x: 50, y: 100 })).toBe(true);
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 100 })).toBe(false);

    const verticalLine = [
      { x: 50, y: 0 },
      { x: 50, y: 100 },
    ];
    expect(hitTestPolylineSegment(verticalLine, { x: 0, y: 50 }, { x: 100, y: 50 }, 1)).toBe(true);
    expect(hitTestPolylineSegment(verticalLine, { x: 0, y: 50 }, { x: 40, y: 50 }, 2)).toBe(false);
    expect(hitTestPolylineSegment(verticalLine, { x: 0, y: 50 }, { x: 48, y: 50 }, 3)).toBe(true);
  });

  it("hit tests freehand bounds and exact stroke polyline", () => {
    const stroke = [
      { x: 10, y: 10 },
      { x: 90, y: 10 },
      { x: 90, y: 90 },
    ];
    const bounds = { minX: 10, minY: 10, maxX: 90, maxY: 90 };
    // Inside empty interior of L-shape should miss!
    expect(hitTestFreehandPoints(stroke, bounds, { x: 20, y: 80 }, { x: 40, y: 60 }, 4)).toBe(false);
    // Crossing the actual stroke hits!
    expect(hitTestFreehandPoints(stroke, bounds, { x: 50, y: 0 }, { x: 50, y: 30 }, 2)).toBe(true);
  });

  it("hit tests freehand nodes in world space including borderWidth margin", () => {
    const node: Node<NodeData> = {
      id: "freehand-1",
      type: "freehand",
      position: { x: 100, y: 200 },
      width: 100,
      height: 100,
      style: { width: 100, height: 100 },
      data: {
        kind: "freehand",
        label: "",
        html: false,
        fill: "transparent",
        border: "#176b7d",
        textColor: "#000",
        borderWidth: 4,
        borderStyle: "solid",
        radius: 0,
        fontFamily: "sans-serif",
        fontSize: 14,
        fontWeight: 400,
        align: "center",
        vertical: "center",
        padding: 0,
        freehandPoints: [
          { x: 0, y: 0.5 },
          { x: 1, y: 0.5 },
        ],
        freehandStyle: "solid",
      },
    };
    expect(hitTestNodeSegment(node, [node], { x: 150, y: 240 }, { x: 150, y: 260 }, 2)).toBe(true);
    expect(hitTestNodeSegment(node, [node], { x: 150, y: 200 }, { x: 150, y: 210 }, 2)).toBe(false);
  });
});
