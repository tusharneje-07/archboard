import { EventEmitter } from "node:events";
import { Readable } from "node:stream";

import { describe, expect, it } from "vite-plus/test";

import { createArchboardMcpHandler } from "../../api/_mcp.js";

const BODY_LIMIT = 1024 * 1024;

async function sendRequest(chunks: Array<Buffer>, parsedBody?: unknown) {
  const handler = createArchboardMcpHandler();
  const req = Object.assign(Readable.from(chunks), {
    method: "POST",
    url: "/api/mcp",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
  });
  let status = 0;
  const body: Array<Uint8Array> = [];
  const res = Object.assign(new EventEmitter(), {
    writeHead(code: number) {
      status = code;
    },
    write(chunk: string | Uint8Array) {
      body.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
      return true;
    },
    end(chunk?: string | Uint8Array) {
      if (chunk !== undefined) {
        this.write(chunk);
      }
    },
  });
  await handler(req, res, parsedBody);
  const json: unknown = JSON.parse(Buffer.concat(body).toString("utf8"));
  return { status, body: json };
}

describe("MCP HTTP body size limit", () => {
  it("caps bytes read from a stream without a declared content length", async () => {
    const response = await sendRequest([Buffer.alloc(BODY_LIMIT), Buffer.alloc(1)]);
    expect(response.status).toBe(413);
    expect(response.body).toMatchObject({ jsonrpc: "2.0", error: { code: -32_000 }, id: null });
  });

  it("also caps explicitly pre-parsed request bodies", async () => {
    const response = await sendRequest([], { padding: "a".repeat(BODY_LIMIT) });
    expect(response.status).toBe(413);
    expect(response.body).toMatchObject({ jsonrpc: "2.0", error: { code: -32_000 }, id: null });
  });
});
