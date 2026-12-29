import { and, asc, eq, or, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { query } from "./_db.js";
import { devUserEmail, devUserId, isDev } from "./_env.js";
import type { ApiRequest, ApiResponse } from "./_request-stream.js";
import { badRequest, readBody, runHandler, sendJson } from "./_request-stream.js";
import { projectCollaborators, projects, users } from "./_schema.js";
import { authenticate } from "./_workos-user.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const addCollaboratorSchema = Schema.Struct({
  projectId: Schema.NonEmptyString,
  email: Schema.NonEmptyString,
});

const updateCollaboratorSchema = Schema.Struct({
  projectId: Schema.NonEmptyString,
  email: Schema.NonEmptyString,
  role: Schema.Literals(["viewer", "editor"]),
});

const removeCollaboratorSchema = Schema.Struct({
  projectId: Schema.NonEmptyString,
  email: Schema.NonEmptyString,
});

const decodeAddCollaborator = Schema.decodeUnknownSync(addCollaboratorSchema);
const decodeRemoveCollaborator = Schema.decodeUnknownSync(removeCollaboratorSchema);

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function getAuth(req: ApiRequest) {
  return isDev ? Effect.succeed({ userId: devUserId, email: devUserEmail }) : authenticate(req);
}

function findProjectAccess(projectId: string, userId: string, email: string) {
  return Effect.gen(function* () {
    const project = (yield* query(
      (db) =>
        db
          .select({ id: projects.id, userId: projects.userId })
          .from(projects)
          .where(eq(projects.id, projectId))
          .limit(1),
      "collaborators.findProject",
    ))[0];
    if (!project) {
      return { found: false as const, isOwner: false, isCollaborator: false };
    }
    if (project.userId === userId) {
      return { found: true as const, isOwner: true, isCollaborator: false };
    }
    const normalized = normalizeEmail(email);
    const matchCondition = normalized
      ? or(eq(projectCollaborators.userId, userId), sql`lower(${projectCollaborators.email}) = ${normalized}`)
      : eq(projectCollaborators.userId, userId);
    const member = (yield* query(
      (db) =>
        db
          .select({ email: projectCollaborators.email, userId: projectCollaborators.userId })
          .from(projectCollaborators)
          .where(and(eq(projectCollaborators.projectId, projectId), matchCondition))
          .limit(1),
      "collaborators.checkMember",
    ))[0];
    return {
      found: true as const,
      isOwner: false,
      isCollaborator: Boolean(member),
    };
  }).pipe(Effect.withSpan("collaborators.findProjectAccess"));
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
        const access = yield* findProjectAccess(projectId, auth.userId, authEmail);
        if (!access.found || (!access.isOwner && !access.isCollaborator)) {
          return sendJson(res, 404, { ok: false, error: "Project not found." });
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

      if (req.method === "POST" || req.method === "PATCH") {
        const raw = yield* readBody(req);
        if (raw.length > 64 * 1024) {
          return sendJson(res, 413, { ok: false, error: "Request payload is too large." });
        }
        const input = yield* Effect.try({
          try: () =>
            req.method === "PATCH"
              ? Schema.decodeUnknownSync(updateCollaboratorSchema)(JSON.parse(raw.toString("utf8")))
              : { ...decodeAddCollaborator(JSON.parse(raw.toString("utf8"))), role: "editor" as const },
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

        if (req.method === "PATCH") {
          const [collaborator] = yield* query(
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
          if (!collaborator) {
            return sendJson(res, 404, { ok: false, error: "Collaborator not found." });
          }
          return sendJson(res, 200, { ok: true, collaborator });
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
        const access = yield* findProjectAccess(input.projectId, auth.userId, authEmail);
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

      res.setHeader("Allow", "GET, POST, PATCH, DELETE, OPTIONS");
      return sendJson(res, 405, { ok: false, error: "Method not allowed." });
    }).pipe(Effect.withSpan("collaborators.handle")),
  );
}
