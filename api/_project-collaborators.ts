import { and, asc, eq, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";

import {
  bumpProjectAclVersion,
  canPerform,
  generateShareToken,
  normalizeEmail,
  resolveProjectAccess,
} from "./_access.js";
import type { CollaboratorRole } from "./_access.js";
import { query } from "./_db.js";
import { devUserEmail, devUserId, isDev } from "./_env.js";
import type { ApiRequest, ApiResponse } from "./_request-stream.js";
import { badRequest, decodeMetadata, readBody, runHandler, sendJson } from "./_request-stream.js";
import { projectCollabLinks, projectCollaborators, users } from "./_schema.js";
import { authenticate } from "./_workos-user.js";
import { collabRegistry } from "./collaboration/dev-ws-server.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const collaboratorRoleSchema = Schema.Literals(["viewer", "editor"]);

const addCollaboratorSchema = Schema.Struct({
  projectId: Schema.NonEmptyString,
  email: Schema.NonEmptyString,
  role: Schema.optional(collaboratorRoleSchema),
});

const updateCollaboratorSchema = Schema.Struct({
  projectId: Schema.NonEmptyString,
  email: Schema.NonEmptyString,
  role: collaboratorRoleSchema,
});

const updateCollabLinkSchema = Schema.Struct({
  action: Schema.Literal("link"),
  projectId: Schema.NonEmptyString,
  enabled: Schema.Boolean,
  role: Schema.optional(collaboratorRoleSchema),
  regenerate: Schema.optional(Schema.Boolean),
});

const removeCollaboratorSchema = Schema.Struct({
  projectId: Schema.NonEmptyString,
  email: Schema.NonEmptyString,
});

const decodeAddCollaborator = Schema.decodeUnknownSync(addCollaboratorSchema);
const decodeUpdateCollaborator = Schema.decodeUnknownSync(updateCollaboratorSchema);
const decodeUpdateCollabLink = Schema.decodeUnknownSync(updateCollabLinkSchema);
const decodeRemoveCollaborator = Schema.decodeUnknownSync(removeCollaboratorSchema);

function getAuth(req: ApiRequest) {
  return isDev ? Effect.succeed({ userId: devUserId, email: devUserEmail }) : authenticate(req);
}

function collabLinkPath(projectId: string, token: string): string {
  return `/project/${encodeURIComponent(projectId)}?share=${encodeURIComponent(token)}`;
}

function formatLinkResponse(
  projectId: string,
  row: { token: string; enabled: boolean; role: CollaboratorRole } | undefined,
  includeToken = true,
) {
  const enabled = row?.enabled === true;
  const token = includeToken ? (row?.token ?? "") : "";
  const role: CollaboratorRole = row?.role === "editor" ? "editor" : "viewer";
  return {
    enabled,
    role,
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
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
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
        if (!access.found || !canPerform(access.role, "view")) {
          return sendJson(res, 404, { ok: false, error: "Project not found." });
        }

        if (requestUrl.searchParams.get("resource") === "link") {
          const canManage = canPerform(access.role, "manage");
          const row = (yield* query(
            (db) =>
              db
                .select({
                  token: projectCollabLinks.token,
                  enabled: projectCollabLinks.enabled,
                  role: projectCollabLinks.role,
                })
                .from(projectCollabLinks)
                .where(eq(projectCollabLinks.projectId, projectId))
                .limit(1),
            "collaborators.getLink",
          ))[0];
          return sendJson(res, 200, {
            ok: true,
            canManage,
            aclVersion: access.aclVersion,
            link: formatLinkResponse(projectId, row, canManage),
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
          canManage: canPerform(access.role, "manage"),
          aclVersion: access.aclVersion,
          collaborators: rows,
        });
      }

      if (req.method === "POST" || req.method === "PATCH") {
        const raw = yield* readBody(req);
        if (raw.length > 64 * 1024) {
          return sendJson(res, 413, { ok: false, error: "Request payload is too large." });
        }
        const parsed = yield* Effect.try({
          try: () => decodeMetadata(JSON.parse(raw.toString("utf8"))),
          catch: badRequest,
        });

        // Share link configuration (owner only, least-privilege default: viewer).
        if (req.method === "POST" && parsed.action === "link") {
          const input = yield* Effect.try({
            try: () => decodeUpdateCollabLink(parsed),
            catch: badRequest,
          });
          const access = yield* resolveProjectAccess(input.projectId, auth.userId, authEmail);
          if (!access.found || !canPerform(access.role, "manage")) {
            return sendJson(res, 404, { ok: false, error: "Project not found." });
          }

          const existing = (yield* query(
            (db) =>
              db
                .select({ token: projectCollabLinks.token, role: projectCollabLinks.role })
                .from(projectCollabLinks)
                .where(eq(projectCollabLinks.projectId, input.projectId))
                .limit(1),
            "collaborators.findLink",
          ))[0];
          const token = !existing || input.regenerate ? generateShareToken() : existing.token;
          const role: CollaboratorRole = input.role ?? (existing?.role === "editor" ? "editor" : "viewer");
          const now = Date.now();
          yield* query(
            (db) =>
              db
                .insert(projectCollabLinks)
                .values({
                  projectId: input.projectId,
                  token,
                  enabled: input.enabled,
                  role,
                  createdBy: auth.userId,
                  updatedAt: now,
                })
                .onConflictDoUpdate({
                  target: projectCollabLinks.projectId,
                  set: { token, enabled: input.enabled, role, updatedAt: now },
                }),
            "collaborators.upsertLink",
          );
          const aclVersion = yield* bumpProjectAclVersion(input.projectId);
          const room = collabRegistry.get(input.projectId);
          if (room) {
            if (!input.enabled || input.regenerate) {
              room.revokeLinkAccess();
            } else {
              room.updateLinkRole(role);
            }
          }

          return sendJson(res, 200, {
            ok: true,
            aclVersion,
            link: formatLinkResponse(input.projectId, { token, enabled: input.enabled, role }),
          });
        }

        // Update an existing collaborator's role (owner only; rejects "owner").
        if (req.method === "PATCH") {
          const input = yield* Effect.try({
            try: () => decodeUpdateCollaborator(parsed),
            catch: badRequest,
          });
          const email = normalizeEmail(input.email);
          if (!EMAIL_PATTERN.test(email)) {
            return sendJson(res, 400, { ok: false, error: "Enter a valid email address." });
          }
          const access = yield* resolveProjectAccess(input.projectId, auth.userId, authEmail);
          if (!access.found || !canPerform(access.role, "manage")) {
            return sendJson(res, 404, { ok: false, error: "Project not found." });
          }
          const [updated] = yield* query(
            (db) =>
              db
                .update(projectCollaborators)
                .set({ role: input.role })
                .where(and(eq(projectCollaborators.projectId, input.projectId), eq(projectCollaborators.email, email)))
                .returning({
                  email: projectCollaborators.email,
                  userId: projectCollaborators.userId,
                  role: projectCollaborators.role,
                  createdAt: projectCollaborators.createdAt,
                }),
            "collaborators.updateRole",
          );
          if (!updated) {
            return sendJson(res, 404, { ok: false, error: "Collaborator not found." });
          }
          const aclVersion = yield* bumpProjectAclVersion(input.projectId);
          if (updated.userId) {
            collabRegistry.get(input.projectId)?.updateUserRole(updated.userId, input.role);
          }
          return sendJson(res, 200, { ok: true, aclVersion, collaborator: updated });
        }

        // Invite collaborator (owner only; default role: editor for backwards compatibility).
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
        const access = yield* resolveProjectAccess(input.projectId, auth.userId, authEmail);
        if (!access.found || !canPerform(access.role, "manage")) {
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
        const role: CollaboratorRole = input.role ?? "editor";
        const now = Date.now();
        yield* query(
          (db) =>
            db
              .insert(projectCollaborators)
              .values({
                projectId: input.projectId,
                email,
                userId: existingUser?.id ?? null,
                role,
                invitedBy: auth.userId,
                createdAt: now,
              })
              .onConflictDoUpdate({
                target: [projectCollaborators.projectId, projectCollaborators.email],
                set: {
                  userId: existingUser?.id ?? null,
                  role,
                },
              }),
          "collaborators.upsert",
        );
        const aclVersion = yield* bumpProjectAclVersion(input.projectId);
        if (existingUser?.id) {
          collabRegistry.get(input.projectId)?.updateUserRole(existingUser.id, role);
        }

        return sendJson(res, 200, {
          ok: true,
          aclVersion,
          collaborator: {
            email,
            userId: existingUser?.id ?? null,
            role,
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
        if (!access.found || (!canPerform(access.role, "manage") && !isSelfRemoval)) {
          return sendJson(res, 404, { ok: false, error: "Project not found." });
        }
        const [deleted] = yield* query(
          (db) =>
            db
              .delete(projectCollaborators)
              .where(and(eq(projectCollaborators.projectId, input.projectId), eq(projectCollaborators.email, email)))
              .returning({ email: projectCollaborators.email, userId: projectCollaborators.userId }),
          "collaborators.delete",
        );
        const aclVersion = deleted ? yield* bumpProjectAclVersion(input.projectId) : access.aclVersion;
        if (deleted?.userId) {
          collabRegistry.get(input.projectId)?.revokeUser(deleted.userId);
        }
        return sendJson(res, 200, {
          ok: true,
          aclVersion,
          deleted: Boolean(deleted),
          revokedUserId: deleted?.userId ?? null,
        });
      }

      res.setHeader("Allow", "GET, POST, PATCH, DELETE, OPTIONS");
      return sendJson(res, 405, { ok: false, error: "Method not allowed." });
    }).pipe(Effect.withSpan("collaborators.handle")),
  );
}
