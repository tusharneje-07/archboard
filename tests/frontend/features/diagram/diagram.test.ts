import { describe, expect, it } from "vite-plus/test";

import type { Diagram } from "../../../../src/features/diagram/diagram";
import { applyDiagramPatch, lintDiagram, readDiagram } from "../../../../src/features/diagram/diagram";

function exampleDiagram(): Diagram {
  return {
    nodes: [
      {
        id: "client",
        type: "shape",
        position: { x: 0, y: 0 },
        style: { width: 120, height: 60 },
        data: { kind: "rectangle", label: "Client", width: 120, height: 60 },
      },
      {
        id: "api",
        type: "shape",
        position: { x: 240, y: 0 },
        style: { width: 120, height: 60 },
        data: { kind: "rectangle", label: "API", width: 120, height: 60 },
      },
    ],
    edges: [
      {
        id: "client-api",
        source: "client",
        target: "api",
        sourceHandle: "right",
        targetHandle: "left-target",
        data: { route: "straight", arrow: "single", stroke: "#27576b", width: 2 },
      },
    ],
  };
}

describe("readDiagram", () => {
  it("strips transient fields from nodes and edges without changing the input", () => {
    const expected = exampleDiagram();
    const transient = { measured: { width: 120, height: 60 }, selected: true, dragging: false };
    const input = {
      nodes: expected.nodes.map((node) => ({ ...node, ...transient })),
      edges: expected.edges.map((edge) => ({ ...edge, ...transient })),
    };
    const original = structuredClone(input);

    expect(readDiagram(input)).toStrictEqual(expected);
    expect(input).toStrictEqual(original);
  });
});

describe("lintDiagram", () => {
  it("rejects non-square diamonds", () => {
    const diagram = exampleDiagram();
    const [node] = diagram.nodes;
    if (!node) {
      throw new Error("Expected a node.");
    }
    node.data.kind = "diamond";
    node.style = { width: 120, height: 60 };
    node.data.width = 120;
    node.data.height = 60;

    expect(lintDiagram(diagram)).toContain("node client: diamond width 120 must equal height 60.");
  });

  it("rejects a parent that is not a container", () => {
    const diagram = exampleDiagram();
    const [client, api] = diagram.nodes;
    if (!client || !api) {
      throw new Error("Expected two nodes.");
    }
    api.parentId = client.id;
    api.extent = "parent";

    expect(lintDiagram(diagram)).toContain('node api: parentId "client" must reference a container node.');
  });

  it("rejects marker metadata that contradicts a single arrow", () => {
    const diagram = exampleDiagram();
    const [edge] = diagram.edges;
    if (!edge) {
      throw new Error("Expected an edge.");
    }
    edge.markerStart = { type: "arrowclosed", color: "#27576b" };

    expect(lintDiagram(diagram)).toContain("edge client-api: arrow single cannot have markerStart.");
  });
});

describe("applyDiagramPatch", () => {
  it("applies an RFC 6902 replace without changing the input", () => {
    const diagram = exampleDiagram();
    const result = applyDiagramPatch(diagram, [{ op: "replace", path: "/nodes/0/data/label", value: "Browser" }]);

    expect(result).toStrictEqual({
      ok: true,
      diagram: {
        nodes: diagram.nodes.map((node) =>
          node.id === "client" ? { ...node, data: { ...node.data, label: "Browser" } } : node,
        ),
        edges: diagram.edges,
      },
    });
    expect(diagram).toStrictEqual(exampleDiagram());
  });

  it("rejects a patch that is not an array of operations", () => {
    const result = applyDiagramPatch(exampleDiagram(), { op: "remove", path: "/nodes/0" });

    expect(result).toMatchObject({ ok: false, errors: [expect.stringContaining("array")] });
  });

  it("rejects a malformed operation", () => {
    const result = applyDiagramPatch(exampleDiagram(), [{ op: "replace", path: "/nodes/0/data/label" }]);

    expect(result).toMatchObject({ ok: false, errors: [expect.stringContaining("Patch failed")] });
  });

  it("rejects a well-formed patch that leaves a dangling edge", () => {
    const diagram = exampleDiagram();
    const result = applyDiagramPatch(diagram, [{ op: "remove", path: "/nodes/1" }]);

    expect(result).toMatchObject({
      ok: false,
      errors: [expect.stringContaining('target "api" does not exist')],
    });
    expect(diagram).toStrictEqual(exampleDiagram());
  });
});
