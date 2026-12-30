import { createHash } from "node:crypto";

import { and, desc, eq, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { remoteProjectSchema } from "../src/lib/projectContract.js";
import type { RemoteProject } from "../src/lib/projectContract.js";
import {
  backfillCollaboratorUserId,
  canPerform,
  collaboratorMatch,
  normalizeEmail,
  resolveCollabLinkAccess,
  resolveProjectAccess,
} from "./_access.js";
import type { ProjectRole } from "./_access.js";
import { projectCount, query } from "./_db.js";
import { devUserEmail, devUserId, isDev } from "./_env.js";
import type { ApiRequest, ApiResponse } from "./_request-stream.js";
import { badRequest, decodeMetadata, header, readBody, RequestError, runHandler, sendJson } from "./_request-stream.js";
import { projectCollaborators, projects, users } from "./_schema.js";
import { handleSkills } from "./_skills.js";
import { authenticate } from "./_workos-user.js";

export type { ApiRequest, ApiResponse } from "./_request-stream.js";

const FREE_PROJECT_LIMIT = 25;
const projectLimit = isDev ? Number.POSITIVE_INFINITY : FREE_PROJECT_LIMIT;
const PROJECT_NOT_FOUND = { ok: false, error: "Project not found." };

function rowToProject(
  row: typeof projects.$inferSelect,
  extras?: { sharedRole?: ProjectRole; ownerEmail?: string | null },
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
    aclVersion: row.aclVersion,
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

function readAclVersionHeader(req: ApiRequest): number | null {
  const raw = header(req, "x-archboard-acl-version")?.trim();
  if (!raw || !/^\d+$/.test(raw)) {
    return null;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function rejectInvalidAclVersion(res: ApiResponse, clientVersion: number | null, currentVersion: number): boolean {
  if (clientVersion === null) {
    sendJson(res, 428, {
      ok: false,
      error: "The project access version is required. Reload before saving.",
      aclVersion: currentVersion,
    });
    return true;
  }
  if (clientVersion !== currentVersion) {
    sendJson(res, 409, {
      ok: false,
      error: "Project access settings changed. Reload before saving.",
      aclVersion: currentVersion,
    });
    return true;
  }
  return false;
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

function getProjectById(projectId: string, role: ProjectRole) {
  return query(
    (db) =>
      db
        .select({ project: projects, ownerEmail: users.email })
        .from(projects)
        .leftJoin(users, eq(users.id, projects.userId))
        .where(eq(projects.id, projectId))
        .limit(1),
    "projects.getById",
  ).pipe(
    Effect.map((rows) => {
      const row = rows[0];
      return row ? rowToProject(row.project, { sharedRole: role, ownerEmail: row.ownerEmail ?? null }) : null;
    }),
    Effect.withSpan("projects.getById"),
  );
}

function readShareToken(req: ApiRequest, requestUrl: URL): string {
  const fromQuery = requestUrl.searchParams.get("share")?.trim() ?? "";
  if (fromQuery) {
    return fromQuery;
  }
  return header(req, "x-archboard-share-token")?.trim() ?? "";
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
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Authorization, Content-Type, X-Archboard-Share-Token, X-Archboard-Acl-Version",
      );
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
      if (req.method === "OPTIONS") {
        res.statusCode = 204;
        res.end();
        return;
      }

      const shareToken = readShareToken(req, requestUrl);
      const requestedProjectId = requestUrl.searchParams.get("projectId")?.trim() ?? "";
      const clientAclVersion = readAclVersionHeader(req);

      // Share-link guest read (works in both dev and production, strictly scoped to one project).
      if (req.method === "GET" && shareToken && requestedProjectId) {
        const link = yield* resolveCollabLinkAccess(requestedProjectId, shareToken);
        if (!link.allowed || !canPerform(link.role, "view")) {
          return sendJson(res, 404, PROJECT_NOT_FOUND);
        }
        const project = yield* getProjectById(requestedProjectId, link.role);
        if (!project) {
          return sendJson(res, 404, PROJECT_NOT_FOUND);
        }
        return sendJson(res, 200, { ok: true, project });
      }

      // Share-link guest save (strictly requires an enabled editor link token).
      if (req.method === "POST" && shareToken) {
        const raw = yield* readBody(req);
        if (raw.length > 6 * 1024 * 1024) {
          return sendJson(res, 413, { ok: false, error: "Project payload is too large." });
        }
        const source = yield* Effect.try({
          try: () => decodeProject(JSON.parse(raw.toString("utf8"))),
          catch: badRequest,
        });
        const link = yield* resolveCollabLinkAccess(source.id, shareToken);
        if (!link.allowed || !canPerform(link.role, "edit")) {
          return sendJson(res, 403, { ok: false, error: "Edit access via share link is required." });
        }
        if (rejectInvalidAclVersion(res, clientAclVersion, link.aclVersion)) {
          return;
        }
        if (Buffer.byteLength(source.compression.data, "utf8") > 5 * 1024 * 1024) {
          return yield* new RequestError({ status: 400, message: "Compressed project exceeds 5 MB." });
        }
        const existing = (yield* query(
          (db) =>
            db.select({ updatedAt: projects.updatedAt }).from(projects).where(eq(projects.id, source.id)).limit(1),
          "projects.findSharedExisting",
        ))[0];
        if (!existing) {
          return sendJson(res, 404, PROJECT_NOT_FOUND);
        }
        const savedAt = Math.max(existing.updatedAt, source.updatedAt, Date.now());
        const saved = yield* query(
          (db) =>
            db
              .update(projects)
              .set({
                name: source.name.slice(0, 160),
                updatedAt: savedAt,
                presentation: source.presentation ?? false,
                nodeCount: source.nodeCount,
                compressionCodec: source.compression.codec,
                compressionData: source.compression.data,
                compressionOriginalSize: source.compression.originalSize,
              })
              .where(and(eq(projects.id, source.id), eq(projects.aclVersion, link.aclVersion)))
              .returning({ aclVersion: projects.aclVersion }),
          "projects.saveByShareLink",
        );
        if (!saved[0]) {
          return sendJson(res, 409, {
            ok: false,
            error: "Project access settings changed. Reload before saving.",
            aclVersion: link.aclVersion,
          });
        }
        return sendJson(res, 200, {
          ok: true,
          project: { ...source, updatedAt: savedAt, aclVersion: saved[0].aclVersion },
        });
      }

      const auth = isDev ? { userId: devUserId, email: devUserEmail } : yield* authenticate(req);
      const [pathname = ""] = (req.url ?? "").split("?");
      const profileMatch = pathname.match(/^\/([a-f0-9]{32})\/profile\/?$/);
      if (profileMatch && req.method === "GET") {
        const hash = profileMatch[1];
        const email = normalizeEmail(auth.email);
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
        const authEmail = normalizeEmail(auth.email);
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
        if (Buffer.byteLength(source.compression.data, "utf8") > 5 * 1024 * 1024) {
          return yield* new RequestError({ status: 400, message: "Compressed project exceeds 5 MB." });
        }
        const project = {
          ...source,
          name: source.name.slice(0, 160),
          presentation: source.presentation ?? false,
          workspaceId: source.workspaceId ?? null,
        };
        const authEmail = normalizeEmail(auth.email);
        const access = yield* resolveProjectAccess(project.id, auth.userId, authEmail);
        if (access.found && !canPerform(access.role, "edit")) {
          return sendJson(res, 404, PROJECT_NOT_FOUND);
        }
        // Zanzibar zookie check: reject stale saves written against an older ACL snapshot.
        if (access.found && rejectInvalidAclVersion(res, clientAclVersion, access.aclVersion)) {
          return;
        }
        if (access.found && access.isCollaborator) {
          const existing = (yield* query(
            (db) =>
              db.select({ updatedAt: projects.updatedAt }).from(projects).where(eq(projects.id, project.id)).limit(1),
            "projects.findExisting",
          ))[0];
          const savedAt = Math.max(existing?.updatedAt ?? 0, project.updatedAt, Date.now());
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
                .where(and(eq(projects.id, project.id), eq(projects.aclVersion, access.aclVersion)))
                .returning({ id: projects.id, aclVersion: projects.aclVersion }),
            "projects.saveCollaborator",
          );
          if (updated.length === 0) {
            return sendJson(res, 404, PROJECT_NOT_FOUND);
          }
          return sendJson(res, 200, {
            ok: true,
            project: { ...project, updatedAt: savedAt, aclVersion: updated[0]?.aclVersion ?? access.aclVersion },
          });
        }

        const existing = access.found
          ? (yield* query(
              (db) =>
                db.select({ updatedAt: projects.updatedAt }).from(projects).where(eq(projects.id, project.id)).limit(1),
              "projects.findExisting",
            ))[0]
          : undefined;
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
        const setWhere = access.found
          ? sql`${projects.userId} = ${auth.userId} AND ${projects.aclVersion} = ${access.aclVersion}`
          : eq(projects.userId, auth.userId);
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
                setWhere,
              })
              .returning({ id: projects.id, aclVersion: projects.aclVersion }),
          "projects.save",
        );
        if (saved.length === 0) {
          if (access.found) {
            return sendJson(res, 409, {
              ok: false,
              error: "Project access settings changed. Reload before saving.",
              aclVersion: access.aclVersion,
            });
          }
          return sendJson(res, 404, PROJECT_NOT_FOUND);
        }
        return sendJson(res, 200, {
          ok: true,
          project: { ...project, updatedAt: savedAt, aclVersion: saved[0]?.aclVersion ?? 0 },
        });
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
