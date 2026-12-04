import { describe, expect, it, vi } from "vitest";
import handler, { renderArchitectureDiagram } from "../mcp.js";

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
        { type: "text", text: JSON.stringify({ format: "svg", width: 816, height: 576, warnings: [], path }, null, 2) },
      ],
    });
    expect(write).toHaveBeenCalledExactlyOnceWith("requested.svg", expect.any(Uint8Array));
  });

  it.each(["folder/requested.svg", "requested.png", `${"a".repeat(125)}.svg`])(
    "does not write invalid local filename %s",
    async (filePath) => {
      const write = vi.fn(async () => "/tmp/archboard-mcp-test/requested.svg");
      expect(await renderArchitectureDiagram({ ...input, filePath }, write)).toMatchObject({ isError: true });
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
    const nodes = Array.from({ length: 200 }, (_, index) => ({ id: `node-${index}` }));
    const additions = [{ op: "add_node", node: { id: "extra" } }];
    const result = await renderArchitectureDiagram({ ...input, diagram: { nodes, edges: [] }, operations: additions });
    expect(result).toEqual({
      isError: true,
      content: [{ type: "text", text: "diagram must contain at most 200 nodes" }],
    });
  });

  it("counts string diagram size in UTF-8 bytes", async () => {
    const diagram = JSON.stringify({ nodes: [{ id: "node", data: { label: "é".repeat(256 * 1024) } }], edges: [] });
    expect(await renderArchitectureDiagram({ ...input, diagram })).toEqual({
      isError: true,
      content: [{ type: "text", text: "Diagram JSON string exceeds 512 KiB." }],
    });
  });

  it.each(["png", "jpg"] as const)("caps %s dimensions and area without limiting SVG output", async (format) => {
    const tooWide = { nodes: [{ id: "wide", position: { x: 5_000, y: 0 } }], edges: [] };
    const tooManyPixels = { nodes: [{ id: "large", position: { x: 3_000, y: 3_000 } }], edges: [] };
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

  it("truncates warnings without allowing strict rendering", async () => {
    const nodes = Array.from({ length: 40 }, (_, index) => ({ id: `node-${index}` }));
    const result = await renderArchitectureDiagram({ ...input, diagram: { nodes, edges: [] } });
    expect(result.isError).toBe(true);
    const report = result.content[0];
    if (report?.type !== "text") throw new Error("Expected a text repair report.");
    const { warnings } = JSON.parse(report.text);
    expect(warnings).toHaveLength(501);
    expect(warnings.at(-1)).toMatchObject({ code: "warnings_truncated" });
  });
});
