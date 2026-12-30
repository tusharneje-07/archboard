import { randomBytes } from "node:crypto";

import { and, asc, eq, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { normalizeEmail, resolveProjectAccess } from "./_access.js";
import { query } from "./_db.js";
import { devUserEmail, devUserId, isDev } from "./_env.js";
import type { ApiRequest, ApiResponse } from "./_request-stream.js";
import { badRequest, decodeMetadata, readBody, runHandler, sendJson } from "./_request-stream.js";
import { projectCollabLinks, projectCollaborators, projects, users } from "./_schema.js";
import { authenticate } from "./_workos-user.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const addCollaboratorSchema = Schema.Struct({
  projectId: Schema.NonEmptyString,
  email: Schema.NonEmptyString,
});

const updateCollabLinkSchema = Schema.Struct({
  action: Schema.Literal("link"),
  projectId: Schema.NonEmptyString,
  enabled: Schema.Boolean,
  regenerate: Schema.optional(Schema.Boolean),
});

const removeCollaboratorSchema = Schema.Struct({
  projectId: Schema.NonEmptyString,
  email: Schema.NonEmptyString,
});

const decodeAddCollaborator = Schema.decodeUnknownSync(addCollaboratorSchema);
const decodeUpdateCollabLink = Schema.decodeUnknownSync(updateCollabLinkSchema);
const decodeRemoveCollaborator = Schema.decodeUnknownSync(removeCollaboratorSchema);

function getAuth(req: ApiRequest) {
  return isDev ? Effect.succeed({ userId: devUserId, email: devUserEmail }) : authenticate(req);
}

function generateShareToken(): string {
  return randomBytes(18).toString("base64url");
}

function collabLinkPath(projectId: string, token: string): string {
  return `/project/${encodeURIComponent(projectId)}?share=${encodeURIComponent(token)}`;
}

function formatLinkResponse(projectId: string, row: { token: string; enabled: boolean } | undefined) {
  const enabled = row?.enabled === true;
  const token = row?.token ?? "";
  return {
    enabled,
    token: enabled ? token : "",
    sharePath: enabled && token ? collabLinkPath(projectId, token) : "",
  };
}

export default function handler(req: ApiRequest, res: ApiResponse) {
  return runHandler(
    res,
    Effect.gen(function* () {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
      if (req.method === "OPTIONS") {
        res.statusCode = 204;
        res.end();
        return;
      }

      const auth = yield* getAuth(req);
      const authEmail = normalizeEmail(auth.email ?? "");
      const requestUrl = new URL(req.url ?? "/api/project-collaborators", "http://localhost");

      if (req.method === "GET") {
        const projectId = requestUrl.searchParams.get("projectId")?.trim() ?? "";
        if (!projectId) {
          return sendJson(res, 400, { ok: false, error: "projectId is required." });
        }
        const access = yield* resolveProjectAccess(projectId, auth.userId, authEmail);
        if (!access.found || (!access.isOwner && !access.isCollaborator)) {
          return sendJson(res, 404, { ok: false, error: "Project not found." });
        }

        if (requestUrl.searchParams.get("resource") === "link") {
          const row = (yield* query(
            (db) =>
              db
                .select({ token: projectCollabLinks.token, enabled: projectCollabLinks.enabled })
                .from(projectCollabLinks)
                .where(eq(projectCollabLinks.projectId, projectId))
                .limit(1),
            "collaborators.getLink",
          ))[0];
          return sendJson(res, 200, {
            ok: true,
            canManage: access.isOwner,
            link: formatLinkResponse(projectId, row),
          });
        }

        const rows = yield* query(
          (db) =>
            db
              .select({
                email: projectCollaborators.email,
                userId: projectCollaborators.userId,
                role: projectCollaborators.role,
                createdAt: projectCollaborators.createdAt,
              })
              .from(projectCollaborators)
              .where(eq(projectCollaborators.projectId, projectId))
              .orderBy(asc(projectCollaborators.createdAt)),
          "collaborators.list",
        );
        return sendJson(res, 200, {
          ok: true,
          canManage: access.isOwner,
          collaborators: rows,
        });
      }

      if (req.method === "POST") {
        const raw = yield* readBody(req);
        if (raw.length > 64 * 1024) {
          return sendJson(res, 413, { ok: false, error: "Request payload is too large." });
        }
        const parsed = yield* Effect.try({
          try: () => decodeMetadata(JSON.parse(raw.toString("utf8"))),
          catch: badRequest,
        });

        if (parsed.action === "link") {
          const input = yield* Effect.try({
            try: () => decodeUpdateCollabLink(parsed),
            catch: badRequest,
          });
          const project = (yield* query(
            (db) =>
              db
                .select({ id: projects.id })
                .from(projects)
                .where(and(eq(projects.id, input.projectId), eq(projects.userId, auth.userId)))
                .limit(1),
            "collaborators.verifyLinkOwner",
          ))[0];
          if (!project) {
            return sendJson(res, 404, { ok: false, error: "Project not found." });
          }

          const existing = (yield* query(
            (db) =>
              db
                .select({ token: projectCollabLinks.token })
                .from(projectCollabLinks)
                .where(eq(projectCollabLinks.projectId, input.projectId))
                .limit(1),
            "collaborators.findLink",
          ))[0];
          const token = !existing || input.regenerate ? generateShareToken() : existing.token;
          const now = Date.now();
          yield* query(
            (db) =>
              db
                .insert(projectCollabLinks)
                .values({
                  projectId: input.projectId,
                  token,
                  enabled: input.enabled,
                  createdBy: auth.userId,
                  updatedAt: now,
                })
                .onConflictDoUpdate({
                  target: projectCollabLinks.projectId,
                  set: { token, enabled: input.enabled, updatedAt: now },
                }),
            "collaborators.upsertLink",
          );

          return sendJson(res, 200, {
            ok: true,
            link: formatLinkResponse(input.projectId, { token, enabled: input.enabled }),
          });
        }

        const input = yield* Effect.try({
          try: () => decodeAddCollaborator(parsed),
          catch: badRequest,
        });
        const email = normalizeEmail(input.email);
        if (!EMAIL_PATTERN.test(email)) {
          return sendJson(res, 400, { ok: false, error: "Enter a valid email address." });
        }
        if (authEmail && email === authEmail) {
          return sendJson(res, 400, { ok: false, error: "You already own this project." });
        }
        const project = (yield* query(
          (db) =>
            db
              .select({ id: projects.id })
              .from(projects)
              .where(and(eq(projects.id, input.projectId), eq(projects.userId, auth.userId)))
              .limit(1),
          "collaborators.verifyOwner",
        ))[0];
        if (!project) {
          return sendJson(res, 404, { ok: false, error: "Project not found." });
        }

        const existingUser = (yield* query(
          (db) =>
            db
              .select({ id: users.id })
              .from(users)
              .where(sql`lower(${users.email}) = ${email}`)
              .limit(1),
          "collaborators.findUserByEmail",
        ))[0];
        const now = Date.now();
        yield* query(
          (db) =>
            db
              .insert(projectCollaborators)
              .values({
                projectId: input.projectId,
                email,
                userId: existingUser?.id ?? null,
                role: "editor",
                invitedBy: auth.userId,
                createdAt: now,
              })
              .onConflictDoUpdate({
                target: [projectCollaborators.projectId, projectCollaborators.email],
                set: {
                  userId: existingUser?.id ?? null,
                  role: "editor",
                },
              }),
          "collaborators.upsert",
        );

        return sendJson(res, 200, {
          ok: true,
          collaborator: {
            email,
            userId: existingUser?.id ?? null,
            role: "editor" as const,
            createdAt: now,
          },
        });
      }

      if (req.method === "DELETE") {
        const raw = yield* readBody(req);
        if (raw.length > 64 * 1024) {
          return sendJson(res, 413, { ok: false, error: "Request payload is too large." });
        }
        const input = yield* Effect.try({
          try: () => decodeRemoveCollaborator(JSON.parse(raw.toString("utf8"))),
          catch: badRequest,
        });
        const email = normalizeEmail(input.email);
        if (!EMAIL_PATTERN.test(email)) {
          return sendJson(res, 400, { ok: false, error: "Enter a valid email address." });
        }
        const access = yield* resolveProjectAccess(input.projectId, auth.userId, authEmail);
        const isSelfRemoval = access.isCollaborator && Boolean(authEmail) && email === authEmail;
        if (!access.found || (!access.isOwner && !isSelfRemoval)) {
          return sendJson(res, 404, { ok: false, error: "Project not found." });
        }
        const deleted = yield* query(
          (db) =>
            db
              .delete(projectCollaborators)
              .where(and(eq(projectCollaborators.projectId, input.projectId), eq(projectCollaborators.email, email)))
              .returning({ email: projectCollaborators.email }),
          "collaborators.delete",
        );
        return sendJson(res, 200, { ok: true, deleted: deleted.length > 0 });
      }

      res.setHeader("Allow", "GET, POST, DELETE, OPTIONS");
      return sendJson(res, 405, { ok: false, error: "Method not allowed." });
    }).pipe(Effect.withSpan("collaborators.handle")),
  );
}
