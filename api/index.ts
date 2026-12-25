import type { IncomingMessage, ServerResponse } from "node:http";

import fonts from "./_fonts.js";
import livePresentation from "./_live-presentation.js";
import mcp from "./_mcp.js";
import profile from "./_profile.js";
import projectShare from "./_project-share.js";
import projects from "./_projects.js";
import type { ApiRequest, ApiResponse } from "./_request-stream.js";
import viewArchboardDig from "./_view-archboard-dig.js";
import workspaces from "./_workspaces.js";

const handlers = {
  fonts,
  "live-presentation": livePresentation,
  profile,
  "project-share": projectShare,
  projects,
  skills: projects,
  "view-archboard-dig": viewArchboardDig,
  workspaces,
} satisfies Record<string, (req: ApiRequest, res: ApiResponse) => void | Promise<void>>;

export default function handler(req: IncomingMessage & ApiRequest, res: ServerResponse & ApiResponse) {
  const url = new URL(req.url ?? "/api", "https://archboard.local");
  const route = url.searchParams.get("route") ?? "";
  if (route === "mcp") {
    const mcpRequest = Object.assign(req, { method: req.method ?? "GET", url: req.url ?? "/api/mcp" });
    void mcp(mcpRequest, res);
    return;
  }
  const selected = Object.entries(handlers).find(([name]) => name === route)?.[1];
  if (!selected) {
    res.statusCode = 404;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ ok: false, error: "API route not found." }));
    return;
  }

  url.searchParams.delete("route");
  req.url = `/api/${route}${url.search}`;
  void selected(req, res);
}
