import { Schema } from "effect";
import sharp from "sharp";
import { describe, expect, it, vi } from "vite-plus/test";

import handler, { loadCanonicalSkill, loadDiagramContract, renderArchitectureDiagram } from "../../api/_mcp.js";
import { metadataSchema } from "../../src/lib/validation";

const input = {
  diagram: { nodes: [], edges: [] },
  format: "svg",
  mode: "render",
  layout: "manual",
  strict: true,
} satisfies Parameters<typeof renderArchitectureDiagram>[0];

describe("MCP artifact path policy", () => {
  it("returns the same inline hosted artifact whether or not a file is requested", async () => {
    const inline = await renderArchitectureDiagram(input);
    expect(inline.content[0]).toMatchObject({ type: "text", text: expect.stringMatching(/^<svg/) });
    expect(await renderArchitectureDiagram({ ...input, filePath: "/tmp/requested.svg" })).toEqual(inline);
  });

  it("passes an allowlisted filename and bytes to the local writer", async () => {
    const path = "/tmp/archboard-mcp-test/requested.svg";
    const write = vi.fn(async () => path);
    expect(await renderArchitectureDiagram({ ...input, filePath: "requested.svg" }, write)).toEqual({
      content: [
        {
          type: "text",
          text: JSON.stringify({ format: "svg", width: 816, height: 576, warnings: [], path }, null, 2),
        },
      ],
    });
    expect(write).toHaveBeenCalledExactlyOnceWith("requested.svg", expect.any(Uint8Array));
  });

  it.each(["folder/requested.svg", "requested.png", `${"a".repeat(125)}.svg`])(
    "does not write invalid local filename %s",
    async (filePath) => {
      const write = vi.fn(async () => "/tmp/archboard-mcp-test/requested.svg");
      expect(await renderArchitectureDiagram({ ...input, filePath }, write)).toMatchObject({
        isError: true,
      });
      expect(write).not.toHaveBeenCalled();
    },
  );

  it("never writes JSON or validation output", async () => {
    const write = vi.fn(async () => "/tmp/archboard-mcp-test/requested.svg");
    const args = { ...input, filePath: "requested.svg" };
    expect(await renderArchitectureDiagram({ ...args, format: "json" }, write)).not.toHaveProperty("isError");
    expect(await renderArchitectureDiagram({ ...args, mode: "validate" }, write)).not.toHaveProperty("isError");
    expect(write).not.toHaveBeenCalled();
  });
});

const validDiagram = {
  nodes: [
    {
      id: "client",
      type: "shape",
      position: { x: 0, y: 0 },
      style: { width: 180, height: 76 },
      data: { kind: "rounded", label: "Client", html: false },
    },
    {
      id: "api",
      type: "shape",
      position: { x: 320, y: 0 },
      style: { width: 180, height: 76 },
      data: { kind: "rounded", label: "API", html: false },
    },
  ],
  edges: [
    {
      id: "client-api",
      source: "client",
      target: "api",
      type: "smart",
      sourceHandle: "right",
      targetHandle: "left-target",
      data: { route: "straight", arrow: "single", label: "Request", labelAt: "mid" },
      markerEnd: { type: "arrowclosed", color: "#27576B" },
    },
  ],
} satisfies Parameters<typeof renderArchitectureDiagram>[0]["diagram"];

describe("MCP contract and artifacts", () => {
  it("generates the legacy skill resource from the executable contract", async () => {
    const skill = await loadCanonicalSkill();
    const json = skill.split("```json\n")[1]?.split("\n```")[0];
    expect(json).toBe(loadDiagramContract());
  });

  it("publishes the executable diagram contract", () => {
    const contract: unknown = JSON.parse(loadDiagramContract());
    expect(contract).toMatchObject({
      additionalProperties: false,
      properties: {
        nodes: { items: { additionalProperties: false } },
        edges: {
          items: {
            additionalProperties: false,
            properties: {
              sourceHandle: { enum: ["top", "bottom", "left", "right"], type: "string" },
            },
          },
        },
      },
      "x-archboard": {
        arrowDirection: "source-to-target",
        defaultTargetHandle: "top",
        sourceHandles: ["top", "bottom", "left", "right"],
        targetHandles: ["bottom-target", "left-target", "right-target"],
      },
    });
  });

  it("rejects malformed diagrams with repairable paths before rendering", async () => {
    const result = await renderArchitectureDiagram({
      ...input,
      diagram: { nodes: [{ id: "bad" }], edges: [] },
    });
    expect(result).toMatchObject({ isError: true });
    const content = result.content[0];
    if (content?.type !== "text") {
      throw new Error("Expected a validation report.");
    }
    expect(JSON.parse(content.text).issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "nodes.0.type" }),
        expect.objectContaining({ path: "nodes.0.position" }),
      ]),
    );
  });

  it("renders a complete skill-compliant diagram", async () => {
    const result = await renderArchitectureDiagram({ ...input, diagram: validDiagram });
    expect(result).not.toHaveProperty("isError");
    expect(result.content[0]).toMatchObject({ type: "text", text: expect.stringMatching(/^<svg/) });
  });

  it("accepts connector typography fields without unsupported-field warnings", async () => {
    const edge = validDiagram.edges[0];
    if (!edge) {
      throw new Error("Expected a valid diagram edge.");
    }
    const diagram = {
      ...validDiagram,
      edges: [
        {
          ...edge,
          data: {
            ...edge.data,
            labelFontFamily: 'Custom & "Sans"',
            labelFontSize: 13,
            labelFontWeight: 700,
          },
        },
      ],
    };
    const report = await renderArchitectureDiagram({ ...input, diagram, mode: "validate" });
    expect(report.content[0]).toMatchObject({
      type: "text",
      text: expect.not.stringContaining("unsupported_field"),
    });
    const svg = await renderArchitectureDiagram({ ...input, diagram });
    expect(svg.content[0]).toMatchObject({
      type: "text",
      text: expect.stringContaining('font-family="Custom &amp; &quot;Sans&quot;" font-size="13px" font-weight="700"'),
    });
  });

  it("returns default PNG image content with valid base64", async () => {
    const result = await renderArchitectureDiagram({
      ...input,
      diagram: validDiagram,
      format: "png",
    });
    const image = result.content.find((item) => item.type === "image");
    expect(image).toMatchObject({ type: "image", mimeType: "image/png", data: expect.any(String) });
    if (image?.type === "image") {
      expect(Buffer.from(image.data, "base64").subarray(0, 8)).toEqual(Buffer.from("89504e470d0a1a0a", "hex"));
    }
  });

  it("returns downloadable SVG and JSON resources with raster output", async () => {
    const result = await renderArchitectureDiagram({
      ...input,
      diagram: validDiagram,
      format: "png",
    });
    const resources = result.content.filter((item) => item.type === "resource");
    expect(resources).toHaveLength(3);
    const png = resources.find((item) => item.type === "resource" && item.resource.mimeType === "image/png");
    const svg = resources.find((item) => item.type === "resource" && item.resource.mimeType === "image/svg+xml");
    const json = resources.find((item) => item.type === "resource" && item.resource.mimeType === "application/json");
    expect(png).toMatchObject({
      type: "resource",
      resource: {
        uri: "file:///archboard-diagram.png",
        mimeType: "image/png",
        blob: expect.any(String),
      },
    });
    expect(svg).toMatchObject({
      type: "resource",
      resource: {
        uri: "file:///archboard-diagram.svg",
        mimeType: "image/svg+xml",
        text: expect.stringMatching(/^<svg/),
      },
    });
    expect(json).toMatchObject({
      type: "resource",
      resource: { uri: "file:///archboard-diagram.json", mimeType: "application/json" },
    });
    if (json?.type !== "resource" || !("text" in json.resource)) {
      throw new Error("Expected JSON export text.");
    }
    expect(JSON.parse(json.resource.text)).toEqual(validDiagram);
    if (png?.type !== "resource" || !("blob" in png.resource)) {
      throw new Error("Expected PNG export bytes.");
    }
    const image = result.content.find((item) => item.type === "image");
    if (image?.type !== "image") {
      throw new Error("Expected PNG preview.");
    }
    const [previewMetadata, downloadMetadata] = await Promise.all([
      sharp(Buffer.from(image.data, "base64")).metadata(),
      sharp(Buffer.from(png.resource.blob, "base64")).metadata(),
    ]);
    expect(previewMetadata).toMatchObject({ width: 816, height: 576 });
    expect(downloadMetadata).toMatchObject({ width: 3264, height: 2304 });
  });

  it("rasterizes bundled-font text into pixels", async () => {
    const withText = await renderArchitectureDiagram({
      ...input,
      diagram: validDiagram,
      format: "png",
    });
    const withoutText = await renderArchitectureDiagram({
      ...input,
      diagram: {
        ...validDiagram,
        nodes: validDiagram.nodes.map((node) => ({ ...node, data: { ...node.data, label: "" } })),
      },
      format: "png",
    });
    const textImage = withText.content.find((item) => item.type === "image");
    const emptyImage = withoutText.content.find((item) => item.type === "image");
    expect(textImage?.type).toBe("image");
    expect(emptyImage?.type).toBe("image");
    if (textImage?.type === "image" && emptyImage?.type === "image") {
      expect(textImage.data).not.toBe(emptyImage.data);
    }
  });

  it("applies tool defaults at the exported function boundary", async () => {
    const result = await renderArchitectureDiagram({ diagram: { nodes: [], edges: [] } });
    expect(result).not.toHaveProperty("isError");
    expect(result.content.find((item) => item.type === "image")).toMatchObject({
      mimeType: "image/png",
    });
  });

  it.each([
    "javascript:alert(1)",
    "data:image/svg+xml,<svg/>",
    "http://cdn.example.com/icon.png",
    "file:///tmp/icon.png",
  ])("rejects unsafe image URL %s before rendering", async (imageUrl) => {
    const firstNode = validDiagram.nodes[0];
    if (!firstNode) {
      throw new Error("Expected a valid diagram node.");
    }
    const result = await renderArchitectureDiagram({
      ...input,
      diagram: {
        ...validDiagram,
        nodes: [{ ...firstNode, data: { ...firstNode.data, imageUrl } }],
      },
    });
    expect(result).toMatchObject({ isError: true });
    const content = result.content[0];
    if (content?.type !== "text") {
      throw new Error("Expected a validation report.");
    }
    expect(JSON.parse(content.text).issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "nodes.0.data.imageUrl" })]),
    );
  });

  it("supports SVG, JSON, and validate output", async () => {
    expect(await renderArchitectureDiagram({ ...input, diagram: validDiagram, format: "svg" })).not.toHaveProperty(
      "isError",
    );
    expect(await renderArchitectureDiagram({ ...input, diagram: validDiagram, format: "json" })).not.toHaveProperty(
      "isError",
    );
    const report = await renderArchitectureDiagram({
      ...input,
      diagram: validDiagram,
      mode: "validate",
    });
    expect(report).not.toHaveProperty("isError");
    expect(report.content[0]).toMatchObject({
      type: "text",
      text: expect.stringContaining('"valid": true'),
    });
  });
});

describe("MCP complexity limits", () => {
  it("returns 413 for a streamed request over one MiB", async () => {
    const writeHead = vi.fn();
    await handler(
      {
        method: "POST",
        url: "/api/mcp",
        headers: { host: "localhost", "content-type": "application/json" },
        async *[Symbol.asyncIterator]() {
          yield Buffer.alloc(1024 * 1024);
          yield Buffer.from(" ");
        },
      },
      { writeHead, write: vi.fn(), end: vi.fn(), on: vi.fn() },
    );
    expect(writeHead.mock.calls[0]?.[0]).toBe(413);
  });

  it("caps the node and edge counts on object and string diagrams", async () => {
    const nodes = Array.from({ length: 201 }, (_, index) => ({ id: `node-${index}` }));
    const edges = Array.from({ length: 401 }, () => ({ source: "a", target: "b" }));
    expect(await renderArchitectureDiagram({ ...input, diagram: { nodes, edges: [] } })).toEqual({
      isError: true,
      content: [{ type: "text", text: "diagram must contain at most 200 nodes" }],
    });
    expect(await renderArchitectureDiagram({ ...input, diagram: JSON.stringify({ nodes: [], edges }) })).toEqual({
      isError: true,
      content: [{ type: "text", text: "diagram must contain at most 400 edges" }],
    });
  });

  it("caps operations and disallows operations that exceed a diagram limit", async () => {
    const operations = Array.from({ length: 101 }, () => ({ op: "remove_node" }));
    expect(await renderArchitectureDiagram({ ...input, operations })).toEqual({
      isError: true,
      content: [{ type: "text", text: "operations must contain at most 100 entries" }],
    });
    const nodes = Array.from({ length: 200 }, (_, index) => ({
      ...validDiagram.nodes[0],
      id: `node-${index}`,
      position: { x: index * 300, y: 0 },
    }));
    const additions = [{ op: "add_node", node: { id: "extra" } }];
    const result = await renderArchitectureDiagram({
      ...input,
      diagram: { nodes, edges: [] },
      operations: additions,
    });
    expect(result).toEqual({
      isError: true,
      content: [{ type: "text", text: "diagram must contain at most 200 nodes" }],
    });
  });

  it("counts string diagram size in UTF-8 bytes", async () => {
    const diagram = JSON.stringify({
      nodes: [{ id: "node", data: { label: "é".repeat(256 * 1024) } }],
      edges: [],
    });
    expect(await renderArchitectureDiagram({ ...input, diagram })).toEqual({
      isError: true,
      content: [{ type: "text", text: "Diagram JSON string exceeds 512 KiB." }],
    });
  });

  it.each(["png", "jpg"] as const)("caps %s dimensions and area", async (format) => {
    const tooWide = {
      nodes: [{ ...validDiagram.nodes[0], id: "wide", position: { x: 5000, y: 0 } }],
      edges: [],
    };
    const tooManyPixels = {
      nodes: [{ ...validDiagram.nodes[0], id: "large", position: { x: 3000, y: 3000 } }],
      edges: [],
    };
    expect(await renderArchitectureDiagram({ ...input, diagram: tooWide, format })).toEqual({
      isError: true,
      content: [{ type: "text", text: expect.stringContaining("4096 pixels per axis") }],
    });
    expect(await renderArchitectureDiagram({ ...input, diagram: tooManyPixels, format })).toEqual({
      isError: true,
      content: [{ type: "text", text: "Raster output exceeds the 8,000,000 pixel limit." }],
    });
    expect(await renderArchitectureDiagram({ ...input, diagram: tooManyPixels })).not.toHaveProperty("isError");
  });

  it("caps oversized SVG geometry and rejects unsafe coordinates", async () => {
    const oversized = {
      ...validDiagram,
      nodes: [{ ...validDiagram.nodes[0], position: { x: 100_000, y: 100_000 } }],
    };
    const result = await renderArchitectureDiagram({ ...input, diagram: oversized });
    expect(result).toEqual({
      isError: true,
      content: [{ type: "text", text: expect.stringContaining("SVG dimensions") }],
    });

    const unsafe = {
      ...validDiagram,
      nodes: [{ ...validDiagram.nodes[0], position: { x: Number.MAX_VALUE, y: 0 } }],
    };
    const unsafeResult = await renderArchitectureDiagram({ ...input, diagram: unsafe });
    expect(unsafeResult).toMatchObject({ isError: true });
    const content = unsafeResult.content[0];
    if (content?.type !== "text") {
      throw new Error("Expected a validation report.");
    }
    expect(JSON.parse(content.text).issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "nodes.0.position.x" })]),
    );
  });

  it("truncates warnings without allowing strict rendering", async () => {
    const nodes = Array.from({ length: 40 }, (_, index) => ({
      ...validDiagram.nodes[0],
      id: `node-${index}`,
      position: { x: 0, y: 0 },
    }));
    const result = await renderArchitectureDiagram({ ...input, diagram: { nodes, edges: [] } });
    expect(result.isError).toBe(true);
    const report = result.content[0];
    if (report?.type !== "text") {
      throw new Error("Expected a text repair report.");
    }
    const { warnings } = Schema.decodeUnknownSync(Schema.Struct({ warnings: Schema.Array(metadataSchema) }))(
      JSON.parse(report.text),
    );
    expect(warnings).toHaveLength(501);
    expect(warnings.at(-1)).toMatchObject({ code: "warnings_truncated" });
  });
});
