import { describe, expect, it } from "vite-plus/test";

import { shapeKinds } from "../../../src/features/diagram/dataSchemas";
import {
  baseData,
  initialEdges,
  initialNodes,
  normalizeNodeDimensions,
} from "../../../src/features/diagram/editorModel";
import {
  COMPACT_SCHEMA_VERSION,
  InvalidCompactReferenceError,
  UnsupportedSchemaVersionError,
  decodeDiagram,
  encodeDiagram,
  stringifyCompactDiagram,
} from "../../../src/features/diagram/storageCodec";
import { compressProject, decompressProject } from "../../../src/features/projects/projectStorage";

describe("storageCodec", () => {
  it("round-trips the default initial diagram losslessly across all modes", () => {
    const original = {
      nodes: initialNodes.map(normalizeNodeDimensions),
      edges: initialEdges,
    };
    const encoded = encodeDiagram(original);
    expect(encoded.schemaVersion).toBe(COMPACT_SCHEMA_VERSION);

    for (const mode of ["compact", "plain", "minified"] as const) {
      const text = stringifyCompactDiagram(encoded, mode);
      const parsed: unknown = JSON.parse(text);
      const decoded = decodeDiagram(parsed);
      expect(decoded.nodes).toEqual(original.nodes);
      expect(decoded.edges).toEqual(original.edges);
    }
  });

  it("round-trips all 9 shape kinds and deduplicates repeated styles and assets", () => {
    const sharedAsset = {
      imageUrl: "https://example.com/shared-icon.svg",
      imageSource: "store" as const,
      imageAssetId: "aws-s3",
      imageAssetSource: "aws" as const,
      imageAssetName: "Amazon S3",
    };
    const nodes = shapeKinds.map((kind, i) => {
      const data = {
        ...baseData(kind, `Shape ${kind}`),
        fill: "#AABBCC",
        border: "#112233",
        textColor: "#010203",
        width: kind === "diamond" ? 120 : 180,
        height: kind === "diamond" ? 120 : 90,
      };
      if (kind === "image" || i < 2) {
        Object.assign(data, sharedAsset);
      }
      return normalizeNodeDimensions({
        id: `n-${i}`,
        type: kind === "freehand" ? "freehand" : "shape",
        position: { x: i * 200.1234567890123, y: 1651.1019891048668 },
        style: { width: kind === "diamond" ? 120 : 180, height: kind === "diamond" ? 120 : 90 },
        zIndex: 2,
        draggable: kind !== "line",
        data,
      });
    });

    const original = { nodes, edges: [] };
    const encoded = encodeDiagram(original);
    expect(encoded.assets).toBeDefined();
    expect(Object.keys(encoded.assets ?? {}).length).toBeGreaterThanOrEqual(1);
    const decoded = decodeDiagram(JSON.parse(stringifyCompactDiagram(encoded, "minified")));
    expect(decoded.nodes).toEqual(original.nodes);
  });

  it("preserves explicit false, zero, empty strings, empty arrays, null, and absent keys", () => {
    const original = {
      nodes: [
        {
          id: "edge-cases",
          position: { x: 0, y: 0 },
          style: { width: 100, height: 50 },
          data: {
            kind: "rectangle",
            label: "",
            html: false,
            fillOpacity: 0,
            borderWidth: 0,
            customNull: null,
            customEmpty: [],
            customZero: 0,
            customFalse: false,
          },
        },
      ],
      edges: [
        {
          id: "e1",
          source: "edge-cases",
          target: "edge-cases",
          sourceHandle: null,
          targetHandle: "top-target",
          data: {
            route: "straight",
            arrow: "single",
            stroke: "#27576B",
            width: 1.5,
            dashed: false,
            dash: 6,
            gap: 5,
            labelOffset: { x: 0, y: 0 },
            waypoints: [],
          },
        },
      ],
    };

    const encoded = encodeDiagram(original);
    const decoded = decodeDiagram(JSON.parse(stringifyCompactDiagram(encoded, "compact")));
    expect(decoded.nodes).toEqual(original.nodes);
    expect(decoded.edges).toEqual(original.edges);
    expect("type" in (decoded.nodes[0] ?? {})).toBe(false);
    expect("zIndex" in (decoded.nodes[0] ?? {})).toBe(false);
    expect("draggable" in (decoded.nodes[0] ?? {})).toBe(false);
    const firstData = decoded.nodes[0]?.data;
    expect(typeof firstData === "object" && firstData !== null && "fontFamily" in firstData).toBe(false);
  });

  it("preserves conflicting legacy dimensions and independent marker colors", () => {
    const original = {
      nodes: [
        {
          id: "conflict",
          type: "shape",
          position: { x: 10, y: 20 },
          width: 200,
          height: 100,
          style: { width: 210, height: 105 },
          zIndex: 2,
          draggable: true,
          data: {
            ...baseData("rectangle", "Conflict"),
            width: 220,
            height: 110,
            customField: "keep-me",
          },
        },
      ],
      edges: [
        {
          id: "e-color",
          type: "smart",
          source: "conflict",
          target: "conflict",
          markerEnd: { type: "arrowclosed", color: "#FF00AA" },
          markerStart: { type: "arrowclosed", color: "#27576B" },
          data: {
            route: "orthogonal",
            arrow: "double",
            stroke: "#27576B",
            width: 2,
            dashed: true,
            dash: 8,
            gap: 4,
            labelOffset: { x: 12, y: -6 },
            waypoints: [{ x: 100, y: 50 }],
          },
        },
      ],
    };

    const encoded = encodeDiagram(original);
    const decoded = decodeDiagram(JSON.parse(stringifyCompactDiagram(encoded, "minified")));
    expect(decoded.nodes).toEqual(original.nodes);
    expect(decoded.edges).toEqual(original.edges);
  });

  it("separates runtime metadata and restores it losslessly", () => {
    const original = {
      nodes: [
        {
          id: "rt",
          type: "shape",
          position: { x: 5, y: 10 },
          width: 120,
          height: 60,
          style: { width: 120, height: 60 },
          zIndex: 2,
          draggable: true,
          selected: true,
          resizing: false,
          measured: { width: 124, height: 62 },
          data: { ...baseData("rectangle", "Runtime"), width: 120, height: 60 },
        },
      ],
      edges: [],
    };
    const encoded = encodeDiagram(original);
    expect(encoded.runtime?.nodes?.rt).toEqual({
      selected: true,
      resizing: false,
      measured: { width: 124, height: 62 },
    });
    expect("selected" in (encoded.nodes[0] ?? {})).toBe(false);
    const decoded = decodeDiagram(JSON.parse(stringifyCompactDiagram(encoded, "compact")));
    expect(decoded.nodes).toEqual(original.nodes);
  });

  it("passes through legacy unversioned diagrams and rejects unsupported versions or dangling refs", () => {
    const legacy = { nodes: [{ id: "a", position: { x: 1, y: 2 }, data: { kind: "rectangle" } }], edges: [] };
    expect(decodeDiagram(legacy)).toEqual(legacy);

    expect(() => decodeDiagram({ schemaVersion: 99, nodes: [], edges: [] })).toThrow(UnsupportedSchemaVersionError);
    expect(() =>
      decodeDiagram({
        schemaVersion: COMPACT_SCHEMA_VERSION,
        nodes: [{ id: "n1", pos: [0, 0], s: "s-missing" }],
        edges: [],
      }),
    ).toThrow(InvalidCompactReferenceError);
  });

  it("compressProject and decompressProject round-trip via compact v2", () => {
    const project = {
      id: "proj-1",
      name: "Test",
      createdAt: 1,
      updatedAt: 2,
      nodes: initialNodes.map(normalizeNodeDimensions),
      edges: initialEdges,
    };
    const summary = compressProject(project);
    const restored = decompressProject(summary);
    expect(restored).not.toBeNull();
    expect(restored?.nodes.length).toBe(project.nodes.length);
    expect(restored?.edges.length).toBe(project.edges.length);
    expect(restored?.nodes.map((n) => n.data.label)).toEqual(project.nodes.map((n) => n.data.label));
  });
});
