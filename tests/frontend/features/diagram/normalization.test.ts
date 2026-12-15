import { describe, expect, it } from "vite-plus/test";

import { baseData, normalizeDiagramEdges, normalizeDiagramNodes } from "../../../../src/features/diagram/editorModel";

describe("diagram import compatibility", () => {
  it("preserves fonts, image metadata, custom fields, and frame relationships", () => {
    const source = {
      id: "logo",
      type: "shape",
      parentId: "frame",
      extent: "parent",
      position: { x: 12, y: 24 },
      style: { width: 180, height: 100, opacity: 0.8 },
      customNode: "preserved",
      data: {
        ...baseData("image", "Service"),
        fontFamily: "DM Mono",
        fontSize: 18,
        fontWeight: 400,
        imageAssetSource: "iconify",
        imageAssetId: "service-icon",
        customData: { nested: [1, 2] },
      },
    };
    const [node] = normalizeDiagramNodes([source]);
    expect(node).toMatchObject(source);
    expect(node?.width).toBe(180);
    expect(node?.height).toBe(100);
    expect(source.data).not.toHaveProperty("width");
  });

  it("retains legacy fallback labels and shape kinds and the original validation messages", () => {
    const [node] = normalizeDiagramNodes([
      { id: "legacy", position: { x: 0, y: 0 }, data: { kind: "old-shape", label: null } },
    ]);
    expect(node?.data).toMatchObject({ kind: "rectangle", label: "Component" });
    expect(() => normalizeDiagramNodes([{ position: { x: 0, y: 0 } }])).toThrow("Node 1 is missing an id.");
    expect(() => normalizeDiagramNodes([{ id: "broken", position: {} }])).toThrow(
      'Node "broken" has an invalid position.',
    );
  });

  it("preserves connector routing, markers, handles, custom metadata, and label fonts", () => {
    const edge = {
      id: "edge",
      source: "a",
      target: "b",
      sourceHandle: "right",
      targetHandle: "left-target",
      markerEnd: { type: "arrowclosed", color: "#123456" },
      customEdge: 42,
      data: {
        route: "free",
        arrow: "double",
        stroke: "#123456",
        width: 2,
        labelFontFamily: "Google Sans",
        labelFontSize: 16,
        waypoints: [{ x: 20, y: 30 }],
        customData: ["preserved"],
      },
    };
    expect(normalizeDiagramEdges([edge])).toMatchObject([edge]);
  });
});
