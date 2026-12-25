import { EventEmitter } from "node:events";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";

import { Schema } from "effect";
import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import { createArchboardMcpHandler } from "../../api/_mcp.js";
import type { Metadata } from "../../src/lib/validation";
import { metadataSchema } from "../../src/lib/validation";

async function callMcp(method: string, id: number, params: Metadata = {}): Promise<Metadata> {
  const body = JSON.stringify({
    jsonrpc: "2.0",
    id,
    method,
    params:
      method === "initialize"
        ? {
            protocolVersion: "2025-06-18",
            capabilities: {},
            clientInfo: { name: "test", version: "1.0.0" },
          }
        : params,
  });
  const request = Object.assign(Readable.from([body]), {
    method: "POST",
    url: "/api/mcp",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
  });
  const chunks: Array<Uint8Array> = [];
  const response = Object.assign(new EventEmitter(), {
    writeHead: () => undefined,
    write(chunk: string | Uint8Array) {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
      return true;
    },
    end(chunk?: string | Uint8Array) {
      if (chunk !== undefined) {
        this.write(chunk);
      }
    },
  });
  await createArchboardMcpHandler()(request, response);
  const payload = Buffer.concat(chunks).toString("utf8");
  const direct = parseJsonRecord(payload);
  if (direct) {
    return direct;
  }
  const dataPayload = payload
    .split(/\r?\n\r?\n/)
    .reverse()
    .flatMap((event) =>
      event
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice("data:".length).trimStart()),
    )
    .join("\n");
  const parsed = parseJsonRecord(dataPayload);
  if (!parsed) {
    throw new Error("MCP response did not contain a JSON or SSE data payload.");
  }
  return parsed;
}

function parseJsonRecord(value: string): Metadata | null {
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? Schema.decodeUnknownSync(metadataSchema)(parsed)
      : null;
  } catch {
    return null;
  }
}

describe("MCP Apps diagram resource", () => {
  it("advertises the app resource on the diagram tool", async () => {
    await callMcp("initialize", 1);
    const response = await callMcp("tools/list", 2);
    const tools = z
      .looseObject({
        tools: z.array(
          z.looseObject({
            name: z.string(),
            description: z.string().optional(),
            _meta: z
              .looseObject({
                ui: z.looseObject({ resourceUri: z.string().optional() }).optional(),
                "openai/outputTemplate": z.string().optional(),
              })
              .optional(),
          }),
        ),
      })
      .parse(response.result).tools;
    const tool = tools.find((item) => item.name === "generate_architecture_diagram");
    expect(tool).toMatchObject({
      _meta: {
        ui: { resourceUri: "ui://archboard/diagram.html" },
        "openai/outputTemplate": "ui://archboard/diagram.html",
      },
    });
    expect(tool?.description).toContain("FIRST read archboard://schema");
    expect(tool?.description).toContain("FIRST call read_archboard_schema instead");
    expect(tool?.description).toContain("Do not call this tool until one of those reads succeeds");
    expect(tool?.description).toContain("machine-readable contract");
  });

  it("requires the machine-readable schema before diagram generation", async () => {
    const response = await callMcp("initialize", 1);
    const result = z.looseObject({ instructions: z.string().optional() }).parse(response.result);
    expect(result.instructions).toContain(
      "Before generating a diagram, read archboard://schema with resources/read when available",
    );
    expect(result.instructions).toContain("If resources/read is unavailable, call read_archboard_schema first");
    expect(result.instructions).toContain("This read-first step is required");
    expect(result.instructions).toContain("Validation remains required");
    expect(result.instructions).toContain(
      "Never call generate_architecture_diagram before one of these reads succeeds",
    );
  });

  it("exposes the schema as a tool for clients without resource reading", async () => {
    const response = await callMcp("tools/list", 2);
    const tools = z
      .looseObject({ tools: z.array(z.looseObject({ name: z.string(), description: z.string().optional() })) })
      .parse(response.result).tools;
    const schemaTool = tools.find((tool) => tool.name === "read_archboard_schema");
    expect(schemaTool?.description).toContain("Required first step");

    const read = await callMcp("tools/call", 3, {
      name: "read_archboard_schema",
      arguments: {},
    });
    expect(read.result).toMatchObject({
      content: [{ type: "text", text: expect.stringContaining('"x-archboard"') }],
    });
  });

  it("returns structured metadata alongside the PNG image", async () => {
    const response = await callMcp("tools/call", 5, {
      name: "generate_architecture_diagram",
      arguments: {
        diagram: JSON.stringify({
          nodes: [
            {
              id: "service",
              type: "shape",
              position: { x: 0, y: 0 },
              style: { width: 180, height: 80 },
              data: { kind: "rectangle", label: "Service" },
            },
          ],
          edges: [],
        }),
        format: "png",
        png_bytes: "base64",
      },
    });
    const result = z
      .looseObject({
        content: z.array(
          z.looseObject({ type: z.string(), data: z.string().optional(), mimeType: z.string().optional() }),
        ),
        structuredContent: z
          .looseObject({
            format: z.unknown().optional(),
            width: z.unknown().optional(),
            height: z.unknown().optional(),
            warnings: z.unknown().optional(),
          })
          .optional(),
      })
      .parse(response.result);
    const image = result.content.find((item) => item.type === "image");
    expect(result.structuredContent).toMatchObject({
      format: "png",
      width: expect.any(Number),
      height: expect.any(Number),
      warnings: expect.any(Array),
    });
    expect(image?.mimeType).toBe("image/png");
    expect(image?.data).toMatch(/^iVBOR/);
  });

  it("bundles the bridge-powered download UI without a remote script", async () => {
    const html = await readFile("api/mcp-app.html", "utf8");
    expect(html).toContain("Download PNG");
    expect(html).toContain("Download SVG");
    expect(html).toContain("Download JSON");
    expect(html).toContain("downloadFile");
    expect(html).toContain("maximum detail");
    expect(html).toContain("ontoolresult");
    expect(html).toContain("@modelcontextprotocol/ext-apps");
    expect(html).not.toMatch(/https?:\/\/[^"' ]+\.js/);
  });

  it("lists and reads the MCP Apps HTML resource", async () => {
    const listing = await callMcp("resources/list", 3);
    const resources = z
      .looseObject({ resources: z.array(z.looseObject({ uri: z.string(), mimeType: z.string().optional() })) })
      .parse(listing.result).resources;
    expect(resources.find((resource) => resource.uri === "ui://archboard/diagram.html")).toMatchObject({
      uri: "ui://archboard/diagram.html",
      mimeType: "text/html;profile=mcp-app",
    });
    const read = await callMcp("resources/read", 4, { uri: "ui://archboard/diagram.html" });
    expect(read.result).toMatchObject({
      contents: [{ uri: "ui://archboard/diagram.html", mimeType: "text/html;profile=mcp-app" }],
    });
  });
});
