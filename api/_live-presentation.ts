import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import { inflateSync, strFromU8 } from "fflate";

import { query } from "./_db.js";
import { devUserId, isDev } from "./_env.js";
import type { ApiRequest, ApiResponse } from "./_request-stream.js";
import { readBody, runHandler, sendJson, header, decodeMetadata, badRequest } from "./_request-stream.js";
import { projectLiveShares, projects } from "./_schema.js";
import { authenticate } from "./_workos-user.js";
const indexFile = resolve(process.cwd(), "dist/index.html");
function requestUrl(req: ApiRequest) {
  return new URL(req.url ?? "/", "https://archboard.local");
}

function sendHtml(res: ApiResponse, status: number, html: string) {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(html);
}

function shareIdFromRequest(req: ApiRequest) {
  const url = requestUrl(req);
  const shareId = url.pathname.match(/^\/live\/presentation\/([^/]+)\/?$/)?.[1];
  if (shareId) {
    try {
      return decodeURIComponent(shareId);
    } catch {
      return shareId;
    }
  }
  return url.searchParams.get("shareId") ?? "";
}

function wantsJson(req: ApiRequest) {
  return (
    (header(req, "accept") ?? "").includes("application/json") ||
    requestUrl(req).searchParams.get("response") === "json"
  );
}

function publicSharePath(shareId: string) {
  return `/live/presentation/${shareId}`;
}

function settingsPayload(row: { shareId: string; enabled: boolean; tools: boolean } | undefined) {
  const enabled = row?.enabled === true;
  return {
    ok: true as const,
    enabled,
    tools: row?.tools === true,
    sharePath: enabled && row ? publicSharePath(row.shareId) : "",
  };
}

function handleSettingsGet(req: ApiRequest, res: ApiResponse, projectId: string) {
  return Effect.gen(function* () {
    const auth = isDev ? { userId: devUserId } : yield* authenticate(req);
    const share = (yield* query(
      (db) =>
        db
          .select({
            shareId: projectLiveShares.shareId,
            enabled: projectLiveShares.enabled,
            tools: projectLiveShares.tools,
          })
          .from(projectLiveShares)
          .where(and(eq(projectLiveShares.projectId, projectId), eq(projectLiveShares.userId, auth.userId)))
          .limit(1),
      "presentation.getSettings",
    ))[0];
    return sendJson(res, 200, settingsPayload(share));
  }).pipe(Effect.withSpan("presentation.handleSettingsGet"));
}

function handleSettingsPost(req: ApiRequest, res: ApiResponse) {
  return Effect.gen(function* () {
    const auth = isDev ? { userId: devUserId } : yield* authenticate(req);
    let body: { projectId?: unknown; enabled?: unknown; tools?: unknown };
    try {
      const raw = yield* readBody(req);
      if (raw.length > 64 * 1024) {
        return sendJson(res, 413, { ok: false, error: "Settings payload is too large." });
      }
      body = decodeMetadata(JSON.parse(raw.toString("utf8")));
    } catch {
      return sendJson(res, 400, { ok: false, error: "Invalid settings body." });
    }
    const projectId = typeof body.projectId === "string" ? body.projectId : "";
    if (!projectId || typeof body.enabled !== "boolean" || typeof body.tools !== "boolean") {
      return sendJson(res, 400, { ok: false, error: "projectId, enabled, and tools are required." });
    }
    const enabled = body.enabled;
    const tools = body.tools;
    const updatedAt = Date.now();
    const project = (yield* query(
      (db) =>
        db
          .select({ id: projects.id })
          .from(projects)
          .where(and(eq(projects.id, projectId), eq(projects.userId, auth.userId)))
          .limit(1),
      "presentation.checkOwner",
    ))[0];
    if (!project) {
      return sendJson(res, 404, { ok: false, error: "Project not found." });
    }

    const existing = (yield* query(
      (db) =>
        db
          .select({ shareId: projectLiveShares.shareId })
          .from(projectLiveShares)
          .where(eq(projectLiveShares.projectId, projectId))
          .limit(1),
      "presentation.findShare",
    ))[0];
    const shareId = existing?.shareId ?? randomUUID();
    yield* query(
      (db) =>
        db
          .insert(projectLiveShares)
          .values({
            projectId,
            userId: auth.userId,
            shareId,
            enabled,
            tools,
            updatedAt,
          })
          .onConflictDoUpdate({
            target: projectLiveShares.projectId,
            set: { enabled, tools, updatedAt },
          }),
      "presentation.saveSettings",
    );
    return sendJson(res, 200, {
      ok: true as const,
      enabled,
      tools,
      sharePath: enabled ? publicSharePath(shareId) : "",
    });
  }).pipe(Effect.withSpan("presentation.handleSettingsPost"));
}

function handlePublicPresentation(res: ApiResponse, shareId: string) {
  return Effect.gen(function* () {
    const share = (yield* query(
      (db) =>
        db
          .select({
            enabled: projectLiveShares.enabled,
            tools: projectLiveShares.tools,
            name: projects.name,
            compressionData: projects.compressionData,
          })
          .from(projectLiveShares)
          .innerJoin(projects, eq(projects.id, projectLiveShares.projectId))
          .where(eq(projectLiveShares.shareId, shareId))
          .limit(1),
      "presentation.findPublicShare",
    ))[0];
    if (share?.enabled !== true) {
      return sendJson(res, 404, { ok: false, error: "This presentation link is not available." });
    }
    let diagram: { nodes?: unknown; edges?: unknown };
    try {
      diagram = decodeMetadata(JSON.parse(strFromU8(inflateSync(Buffer.from(share.compressionData, "base64")))));
    } catch {
      return sendJson(res, 500, { ok: false, error: "The shared diagram could not be read." });
    }
    if (!Array.isArray(diagram.nodes) || !Array.isArray(diagram.edges)) {
      return sendJson(res, 500, { ok: false, error: "The shared diagram is invalid." });
    }
    return sendJson(res, 200, {
      ok: true,
      name: share.name,
      presentation: share.tools,
      nodes: diagram.nodes,
      edges: diagram.edges,
    });
  }).pipe(Effect.withSpan("presentation.handlePublicPresentation"));
}

function handleHtml(res: ApiResponse) {
  return Effect.gen(function* () {
    const html = yield* Effect.tryPromise({ try: () => readFile(indexFile, "utf8"), catch: badRequest })
      .pipe(Effect.withSpan("presentation.readHtml"))
      .pipe(Effect.catch(() => Effect.succeed(null)));
    if (html !== null) {
      sendHtml(res, 200, html);
    } else {
      sendHtml(
        res,
        500,
        "<!doctype html><html><body><h1>Archboard presentation is unavailable</h1><p>The presentation bundle could not be loaded.</p></body></html>",
      );
    }
  }).pipe(Effect.withSpan("presentation.handleHtml"));
}

export default function handler(req: ApiRequest, res: ApiResponse) {
  return runHandler(
    res,
    Effect.gen(function* () {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Max-Age", "86400");
      if (req.method === "OPTIONS") {
        res.statusCode = 204;
        res.end();
        return;
      }

      if (req.method === "GET") {
        const projectId = requestUrl(req).searchParams.get("projectId");
        if (projectId) {
          return yield* handleSettingsGet(req, res, projectId);
        }
        const shareId = shareIdFromRequest(req);
        if (!shareId) {
          return sendJson(res, 400, { ok: false, error: "A share id is required." });
        }
        if (wantsJson(req)) {
          return yield* handlePublicPresentation(res, shareId);
        }
        return yield* handleHtml(res);
      }
      if (req.method === "POST") {
        return yield* handleSettingsPost(req, res);
      }
      res.setHeader("Allow", "GET, POST, OPTIONS");
      return sendJson(res, 405, { ok: false, error: "Method not allowed." });
    }).pipe(Effect.withSpan("presentation.handle")),
  );
}
