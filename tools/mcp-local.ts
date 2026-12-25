import { randomUUID } from "node:crypto";
import { mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";

import { createArchboardMcpHandler } from "../api/_mcp";
import { logger } from "../src/lib/logger";

const port = Number(process.env.PORT ?? 3000);
let scratchDirectory: Promise<string> | undefined;
const handler = createArchboardMcpHandler(async (filename, bytes) => {
  scratchDirectory ??= mkdtemp(join(tmpdir(), "archboard-mcp-"));
  const path = join(await scratchDirectory, `${randomUUID()}${extname(filename)}`);
  await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
  return path;
});

createServer((request, response) => {
  if (request.url?.startsWith("/api/mcp")) {
    const { headers, method, url } = request;
    const input: Parameters<typeof handler>[0] = {
      headers,
      url,
      [Symbol.asyncIterator]: () => request[Symbol.asyncIterator](),
    };
    if (method !== undefined) {
      input.method = method;
    }
    void handler(input, response);
    return;
  }
  response.statusCode = 404;
  response.end("Archboard MCP server: use /api/mcp");
}).listen(port, "127.0.0.1", () => {
  logger.log(`Archboard MCP listening at http://127.0.0.1:${port}/api/mcp`);
});
