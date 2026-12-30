import { createHash } from "node:crypto";

import { and, desc, eq, or, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { remoteProjectSchema } from "../src/lib/projectContract.js";
import type { RemoteProject } from "../src/lib/projectContract.js";
import type { ApiRequest, ApiResponse } from "./_request-stream.js";
import { RequestError, readBody, runHandler, sendJson, decodeMetadata, badRequest } from "./_request-stream.js";
import { authenticate } from "./_workos-user.js";
export type { ApiRequest, ApiResponse } from "./_request-stream.js";
import { projectCount, query } from "./_db.js";
import { getDevTunnelConfig, isGuestTunnelRequest } from "./_dev-tunnel.js";
import { devUserEmail, devUserId, isDev } from "./_env.js";
import { projectCollaborators, projects, users } from "./_schema.js";
import { handleSkills } from "./_skills.js";
const FREE_PROJECT_LIMIT = 25;
const projectLimit = isDev ? Number.POSITIVE_INFINITY : FREE_PROJECT_LIMIT;
const PROJECT_NOT_FOUND = { ok: false, error: "Project not found." };
function rowToProject(
  row: typeof projects.$inferSelect,
  extras?: { sharedRole?: "owner" | "viewer" | "editor"; ownerEmail?: string | null },
): RemoteProject {
  const base = {
    id: row.id,
    name: row.name,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    presentation: row.presentation,
    nodeCount: row.nodeCount,
    compression: { codec: "deflate" as const, data: row.compressionData, originalSize: row.compressionOriginalSize },
    workspaceId: row.workspaceId,
  };
  if (extras?.sharedRole && extras.ownerEmail !== undefined) {
    return { ...base, sharedRole: extras.sharedRole, ownerEmail: extras.ownerEmail };
  }
  if (extras?.sharedRole) {
    return { ...base, sharedRole: extras.sharedRole };
  }
  if (extras?.ownerEmail !== undefined) {
    return { ...base, ownerEmail: extras.ownerEmail };
  }
  return base;
}

function normalizedEmail(email: string | null | undefined) {
  return email?.trim().toLowerCase() ?? "";
}

function collaboratorMatch(userId: string, email: string) {
  return email
    ? or(eq(projectCollaborators.userId, userId), sql`lower(${projectCollaborators.email}) = ${email}`)
    : eq(projectCollaborators.userId, userId);
}

function backfillCollaboratorUserId(userId: string, email: string) {
  if (!email) {
    return Effect.void;
  }
  return query(
    (db) =>
      db
        .update(projectCollaborators)
        .set({ userId })
        .where(and(sql`lower(${projectCollaborators.email}) = ${email}`, sql`${projectCollaborators.userId} IS NULL`)),
    "projects.backfillCollaboratorUser",
  ).pipe(Effect.asVoid);
}

function listProjects(userId: string) {
  return Effect.gen(function* () {
    const result = yield* query(
      (db) => db.select().from(projects).where(eq(projects.userId, userId)).orderBy(desc(projects.updatedAt)),
      "projects.listQuery",
    );
    return result.map((row) => rowToProject(row, { sharedRole: "owner" }));
  }).pipe(Effect.withSpan("projects.list"));
}

function listSharedProjects(userId: string, email: string) {
  return Effect.gen(function* () {
    yield* backfillCollaboratorUserId(userId, email);
    const result = yield* query(
      (db) =>
        db
          .select({
            project: projects,
            ownerEmail: users.email,
            role: projectCollaborators.role,
          })
          .from(projectCollaborators)
          .innerJoin(projects, eq(projects.id, projectCollaborators.projectId))
          .leftJoin(users, eq(users.id, projects.userId))
          .where(and(collaboratorMatch(userId, email), sql`${projects.userId} <> ${userId}`))
          .orderBy(desc(projects.updatedAt)),
      "projects.listSharedQuery",
    );
    return result.map(({ project, ownerEmail, role }) =>
      rowToProject(project, { sharedRole: role, ownerEmail: ownerEmail ?? null }),
    );
  }).pipe(Effect.withSpan("projects.listShared"));
}

function getAccessibleProject(projectId: string, userId: string, email: string) {
  return Effect.gen(function* () {
    const owned = (yield* query(
      (db) =>
        db
          .select()
          .from(projects)
          .where(and(eq(projects.id, projectId), eq(projects.userId, userId)))
          .limit(1),
      "projects.getOwned",
    ))[0];
    if (owned) {
      return rowToProject(owned, { sharedRole: "owner" });
    }
    yield* backfillCollaboratorUserId(userId, email);
    const shared = (yield* query(
      (db) =>
        db
          .select({
            project: projects,
            ownerEmail: users.email,
            role: projectCollaborators.role,
          })
          .from(projectCollaborators)
          .innerJoin(projects, eq(projects.id, projectCollaborators.projectId))
          .leftJoin(users, eq(users.id, projects.userId))
          .where(and(eq(projectCollaborators.projectId, projectId), collaboratorMatch(userId, email)))
          .limit(1),
      "projects.getShared",
    ))[0];
    if (!shared) {
      return null;
    }
    return rowToProject(shared.project, { sharedRole: shared.role, ownerEmail: shared.ownerEmail ?? null });
  }).pipe(Effect.withSpan("projects.getAccessible"));
}

function isEditorCollaborator(projectId: string, userId: string, email: string) {
  return Effect.gen(function* () {
    const row = (yield* query(
      (db) =>
        db
          .select({ role: projectCollaborators.role })
          .from(projectCollaborators)
          .where(and(eq(projectCollaborators.projectId, projectId), collaboratorMatch(userId, email)))
          .limit(1),
      "projects.checkCollaborator",
    ))[0];
    return row?.role === "editor";
  }).pipe(Effect.withSpan("projects.isEditorCollaborator"));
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

      const isTunnelGuest = isDev && isGuestTunnelRequest(req);
      const tunnelConfig = isTunnelGuest ? getDevTunnelConfig() : null;
      const sharedTunnelProjectId = tunnelConfig?.enabled ? tunnelConfig.sharedProjectId : null;
      if (isTunnelGuest && !sharedTunnelProjectId) {
        return sendJson(res, 403, { ok: false, error: "This tunnel is not currently sharing a project." });
      }

      const auth = isDev ? { userId: devUserId, email: devUserEmail } : yield* authenticate(req);
      const [pathname = ""] = (req.url ?? "").split("?");
      const profileMatch = pathname.match(/^\/([a-f0-9]{32})\/profile\/?$/);
      if (profileMatch && req.method === "GET") {
        if (isTunnelGuest) {
          return sendJson(res, 403, { ok: false, error: "Access restricted to the shared project." });
        }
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
        const authEmail = normalizedEmail(auth.email);
        const requestedProjectId = requestUrl.searchParams.get("projectId")?.trim();
        if (isTunnelGuest && (!requestedProjectId || requestedProjectId !== sharedTunnelProjectId)) {
          return sendJson(res, 403, { ok: false, error: "Access restricted to the shared project." });
        }
        if (requestedProjectId) {
          const accessible = yield* getAccessibleProject(requestedProjectId, auth.userId, authEmail);
          if (!accessible) {
            return sendJson(res, 404, PROJECT_NOT_FOUND);
          }
          return sendJson(res, 200, { ok: true, project: accessible });
        }
        const count = yield* projectCount(auth.userId);
        return sendJson(res, 200, {
          ok: true,
          limit: projectLimit,
          count,
          projects: yield* listProjects(auth.userId),
          sharedProjects: yield* listSharedProjects(auth.userId, authEmail),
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
        if (isTunnelGuest && source.id !== sharedTunnelProjectId) {
          return sendJson(res, 403, { ok: false, error: "Access restricted to the shared project." });
        }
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
          (db) =>
            db
              .select({ userId: projects.userId, updatedAt: projects.updatedAt })
              .from(projects)
              .where(eq(projects.id, project.id))
              .limit(1),
          "projects.findExisting",
        ))[0];
        const authEmail = normalizedEmail(auth.email);
        const isOwner = existing?.userId === auth.userId;
        const canEditAsCollaborator =
          Boolean(existing) && !isOwner && (yield* isEditorCollaborator(project.id, auth.userId, authEmail));
        if (existing && !isOwner && !canEditAsCollaborator) {
          return sendJson(res, 404, PROJECT_NOT_FOUND);
        }
        if (canEditAsCollaborator && existing) {
          const savedAt = Math.max(existing.updatedAt, project.updatedAt, Date.now());
          const updated = yield* query(
            (db) =>
              db
                .update(projects)
                .set({
                  name: project.name,
                  updatedAt: savedAt,
                  presentation: project.presentation,
                  nodeCount: project.nodeCount,
                  compressionCodec: project.compression.codec,
                  compressionData: project.compression.data,
                  compressionOriginalSize: project.compression.originalSize,
                })
                .where(eq(projects.id, project.id))
                .returning({ id: projects.id }),
            "projects.saveCollaborator",
          );
          if (updated.length === 0) {
            return sendJson(res, 404, PROJECT_NOT_FOUND);
          }
          return sendJson(res, 200, { ok: true, project: { ...project, updatedAt: savedAt } });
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
        const savedAt = existing ? Math.max(existing.updatedAt, project.updatedAt, Date.now()) : project.updatedAt;
        const saved = yield* query(
          (db) =>
            db
              .insert(projects)
              .values({
                id: project.id,
                userId: auth.userId,
                name: project.name,
                createdAt: project.createdAt,
                updatedAt: savedAt,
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
                  updatedAt: savedAt,
                  presentation: project.presentation,
                  nodeCount: project.nodeCount,
                  compressionCodec: project.compression.codec,
                  compressionData: project.compression.data,
                  compressionOriginalSize: project.compression.originalSize,
                  workspaceId: project.workspaceId,
                },
                setWhere: sql`${projects.userId} = ${auth.userId}`,
              })
              .returning({ id: projects.id }),
          "projects.save",
        );
        if (saved.length === 0) {
          return sendJson(res, 404, PROJECT_NOT_FOUND);
        }
        return sendJson(res, 200, { ok: true, project: { ...project, updatedAt: savedAt } });
      }

      if (req.method === "DELETE") {
        if (isTunnelGuest) {
          return sendJson(res, 403, { ok: false, error: "Only the local host can delete projects." });
        }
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
