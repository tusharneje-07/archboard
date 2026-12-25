import { createHash } from "node:crypto";

import { and, desc, eq, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { remoteProjectSchema } from "../src/lib/projectContract.js";
import type { RemoteProject } from "../src/lib/projectContract.js";
import type { ApiRequest, ApiResponse } from "./_request-stream.js";
import { RequestError, readBody, runHandler, sendJson, decodeMetadata, badRequest } from "./_request-stream.js";
import { authenticate } from "./_workos-user.js";
export type { ApiRequest, ApiResponse } from "./_request-stream.js";
import { projectCount, query } from "./_db.js";
import { devUserEmail, devUserId, isDev } from "./_env.js";
import { projects } from "./_schema.js";
import { handleSkills } from "./_skills.js";
const FREE_PROJECT_LIMIT = 25;
const projectLimit = isDev ? Number.POSITIVE_INFINITY : FREE_PROJECT_LIMIT;
const PROJECT_NOT_FOUND = { ok: false, error: "Project not found." };
function rowToProject(row: typeof projects.$inferSelect): RemoteProject {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    presentation: row.presentation,
    nodeCount: row.nodeCount,
    compression: { codec: "deflate", data: row.compressionData, originalSize: row.compressionOriginalSize },
    workspaceId: row.workspaceId,
  };
}

function listProjects(userId: string) {
  return Effect.gen(function* () {
    const result = yield* query(
      (db) => db.select().from(projects).where(eq(projects.userId, userId)).orderBy(desc(projects.updatedAt)),
      "projects.listQuery",
    );
    return result.map(rowToProject);
  }).pipe(Effect.withSpan("projects.list"));
}

const decodeProject = Schema.decodeUnknownSync(remoteProjectSchema);

export default function handler(req: ApiRequest, res: ApiResponse) {
  return runHandler(
    res,
    Effect.gen(function* () {
      const requestUrl = new URL(req.url ?? "/api/projects", "http://localhost");
      if (requestUrl.pathname === "/api/skills" || requestUrl.searchParams.get("resource") === "skills") {
        return yield* handleSkills(req, res, authenticate);
      }

      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
      if (req.method === "OPTIONS") {
        res.statusCode = 204;
        res.end();
        return;
      }

      const auth = isDev ? { userId: devUserId, email: devUserEmail } : yield* authenticate(req);
      const [pathname = ""] = (req.url ?? "").split("?");
      const profileMatch = pathname.match(/^\/([a-f0-9]{32})\/profile\/?$/);
      if (profileMatch && req.method === "GET") {
        const hash = profileMatch[1];

        const email = auth.email?.trim().toLowerCase() ?? "";
        if (!email || createHash("md5").update(email).digest("hex") !== hash) {
          return sendJson(res, 403, { ok: false, error: "Profile hash does not belong to the authenticated user." });
        }
        const count = yield* projectCount(auth.userId);
        return sendJson(res, 200, {
          ok: true,
          profile: {
            id: auth.userId,
            name: email.split("@")[0],
            email,
            projectCount: count,
            projectLimit,
            profileUrl: `/${hash}`,
            profileApiUrl: `/${hash}/profile`,
          },
        });
      }
      if (req.method === "GET") {
        const count = yield* projectCount(auth.userId);
        return sendJson(res, 200, {
          ok: true,
          limit: projectLimit,
          count,
          projects: yield* listProjects(auth.userId),
        });
      }

      if (req.method === "POST") {
        const raw = yield* readBody(req);
        if (raw.length > 6 * 1024 * 1024) {
          return sendJson(res, 413, { ok: false, error: "Project payload is too large." });
        }
        const source = yield* Effect.try({
          try: () => decodeProject(JSON.parse(raw.toString("utf8"))),
          catch: badRequest,
        });
        if (Buffer.byteLength(source.compression.data, "utf8") > 5 * 1024 * 1024) {
          return yield* new RequestError({ status: 400, message: "Compressed project exceeds 5 MB." });
        }
        const project = {
          ...source,
          name: source.name.slice(0, 160),
          presentation: source.presentation ?? false,
          workspaceId: source.workspaceId ?? null,
        };
        const existing = (yield* query(
          (db) => db.select({ userId: projects.userId }).from(projects).where(eq(projects.id, project.id)).limit(1),
          "projects.findExisting",
        ))[0];
        if (existing && existing.userId !== auth.userId) {
          return sendJson(res, 404, PROJECT_NOT_FOUND);
        }
        const count = yield* projectCount(auth.userId);

        if (!existing && count >= projectLimit) {
          return sendJson(res, 403, {
            ok: false,
            error: `Free accounts are limited to ${FREE_PROJECT_LIMIT} projects.`,
            limit: projectLimit,
            count,
          });
        }
        const saved = yield* query(
          (db) =>
            db
              .insert(projects)
              .values({
                id: project.id,
                userId: auth.userId,
                name: project.name,
                createdAt: project.createdAt,
                updatedAt: project.updatedAt,
                presentation: project.presentation,
                nodeCount: project.nodeCount,
                compressionCodec: project.compression.codec,
                compressionData: project.compression.data,
                compressionOriginalSize: project.compression.originalSize,
                workspaceId: project.workspaceId,
              })
              .onConflictDoUpdate({
                target: projects.id,
                set: {
                  name: project.name,
                  updatedAt: project.updatedAt,
                  presentation: project.presentation,
                  nodeCount: project.nodeCount,
                  compressionCodec: project.compression.codec,
                  compressionData: project.compression.data,
                  compressionOriginalSize: project.compression.originalSize,
                  workspaceId: project.workspaceId,
                },
                setWhere: sql`${projects.userId} = ${auth.userId} AND ${projects.updatedAt} <= ${project.updatedAt}`,
              })
              .returning({ id: projects.id }),
          "projects.save",
        );
        if (saved.length === 0) {
          const current = (yield* query(
            (db) => db.select({ userId: projects.userId }).from(projects).where(eq(projects.id, project.id)).limit(1),
            "projects.findAfterSave",
          ))[0];
          if (current?.userId === auth.userId) {
            return sendJson(res, 409, {
              ok: false,
              error: "A newer project revision is already saved. Reload before saving.",
            });
          }
          return sendJson(res, 404, PROJECT_NOT_FOUND);
        }
        return sendJson(res, 200, { ok: true, project });
      }

      if (req.method === "DELETE") {
        const raw = yield* readBody(req);
        const value = raw.length ? decodeMetadata(JSON.parse(raw.toString("utf8"))) : {};
        const ids = Array.isArray(value.ids) ? value.ids.filter((id): id is string => typeof id === "string") : [];
        if (!ids.length) {
          return sendJson(res, 400, { ok: false, error: "Project ids are required." });
        }
        for (const id of ids) {
          yield* query(
            (db) => db.delete(projects).where(and(eq(projects.id, id), eq(projects.userId, auth.userId))),
            "projects.delete",
          );
        }
        return sendJson(res, 200, { ok: true, deleted: ids.length });
      }

      return sendJson(res, 405, { ok: false, error: "Method not allowed." });
    }).pipe(Effect.withSpan("projects.handle")),
  );
}
