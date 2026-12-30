import { createHash } from "node:crypto";

import { and, eq, or, sql } from "drizzle-orm";
import { Effect } from "effect";

import { cosmosNameForSeed, normalizeIpAddress } from "../src/features/collaboration/cosmosNames.js";
import { query } from "./_db.js";
import { isDev, workosApiBaseUrl } from "./_env.js";
import { projectCollabLinks, projectCollaborators, projects } from "./_schema.js";
import { resolveWorkOSUserEmail, verifyUser } from "./_workos-user.js";

export type ProjectAccess =
  | { readonly found: false; readonly isOwner: false; readonly isCollaborator: false; readonly role: null }
  | { readonly found: true; readonly isOwner: true; readonly isCollaborator: false; readonly role: "owner" }
  | { readonly found: true; readonly isOwner: false; readonly isCollaborator: true; readonly role: "editor" }
  | { readonly found: true; readonly isOwner: false; readonly isCollaborator: false; readonly role: null };

export type AuthorizedCollabUser = {
  readonly userId: string;
  readonly email: string;
  readonly name?: string;
  readonly isGuest?: boolean;
};

export function normalizeEmail(email: string | null | undefined): string {
  return email?.trim().toLowerCase() ?? "";
}

export function collaboratorMatch(userId: string, email: string) {
  const normalized = normalizeEmail(email);
  return normalized
    ? or(eq(projectCollaborators.userId, userId), sql`lower(${projectCollaborators.email}) = ${normalized}`)
    : eq(projectCollaborators.userId, userId);
}

export function backfillCollaboratorUserId(userId: string, email: string) {
  const normalized = normalizeEmail(email);
  if (!normalized) {
    return Effect.void;
  }
  return query(
    (db) =>
      db
        .update(projectCollaborators)
        .set({ userId })
        .where(
          and(sql`lower(${projectCollaborators.email}) = ${normalized}`, sql`${projectCollaborators.userId} IS NULL`),
        ),
    "access.backfillCollaboratorUser",
  ).pipe(Effect.asVoid);
}

export function resolveGuestIdentity(clientIp: string): AuthorizedCollabUser {
  const normalized = normalizeIpAddress(clientIp);
  const hash = createHash("sha256").update(normalized).digest("hex").slice(0, 12);
  const userId = `ip-${hash}`;
  return {
    userId,
    email: "",
    name: cosmosNameForSeed(userId),
    isGuest: true,
  };
}

export function resolveProjectAccess(projectId: string, userId: string, email: string) {
  return Effect.gen(function* () {
    const project = (yield* query(
      (db) =>
        db
          .select({ id: projects.id, userId: projects.userId })
          .from(projects)
          .where(eq(projects.id, projectId))
          .limit(1),
      "access.findProject",
    ))[0];
    if (!project) {
      return { found: false, isOwner: false, isCollaborator: false, role: null } as const;
    }
    if (project.userId === userId) {
      return { found: true, isOwner: true, isCollaborator: false, role: "owner" } as const;
    }
    const member = (yield* query(
      (db) =>
        db
          .select({ role: projectCollaborators.role })
          .from(projectCollaborators)
          .where(and(eq(projectCollaborators.projectId, projectId), collaboratorMatch(userId, email)))
          .limit(1),
      "access.checkCollaborator",
    ))[0];
    if (member?.role === "editor") {
      return { found: true, isOwner: false, isCollaborator: true, role: "editor" } as const;
    }
    return { found: true, isOwner: false, isCollaborator: false, role: null } as const;
  }).pipe(Effect.withSpan("access.resolveProjectAccess"));
}

export function resolveCollabLinkAccess(projectId: string, shareToken: string | null | undefined) {
  const token = shareToken?.trim() ?? "";
  if (!token) {
    return Effect.succeed(false);
  }
  return query(
    (db) =>
      db
        .select({ projectId: projectCollabLinks.projectId })
        .from(projectCollabLinks)
        .where(
          and(
            eq(projectCollabLinks.projectId, projectId),
            eq(projectCollabLinks.token, token),
            eq(projectCollabLinks.enabled, true),
          ),
        )
        .limit(1),
    "access.checkCollabLink",
  ).pipe(
    Effect.map((rows) => rows.length > 0),
    Effect.withSpan("access.resolveCollabLinkAccess"),
  );
}

/**
 * Authorize a collaboration WebSocket upgrade (shared between Node dev server and Cloudflare Worker).
 * Returns:
 * - `AuthorizedCollabUser` when allowed
 * - `null` when authenticated/known but forbidden for this project
 * - fails with `verifyUser` error when unauthenticated without a valid share token
 */
export function authorizeCollabUser(input: {
  projectId: string;
  token: string;
  shareToken?: string;
  clientIp: string;
}) {
  const { projectId, token, shareToken, clientIp } = input;
  return Effect.gen(function* () {
    if (isDev && !shareToken) {
      return resolveGuestIdentity(clientIp);
    }

    if (shareToken) {
      const linkAllowed = yield* resolveCollabLinkAccess(projectId, shareToken);
      if (!linkAllowed) {
        return null;
      }
      if (token) {
        const maybeVerified = yield* verifyUser({
          method: "GET",
          url: "/api/collab/ws",
          headers: { authorization: `Bearer ${token}` },
        }).pipe(Effect.catch(() => Effect.succeed(null)));
        if (maybeVerified) {
          const email =
            normalizeEmail(maybeVerified.email) ||
            normalizeEmail(yield* resolveWorkOSUserEmail(workosApiBaseUrl, maybeVerified.userId));
          return { userId: maybeVerified.userId, email };
        }
      }
      return resolveGuestIdentity(clientIp);
    }

    const verified = yield* verifyUser({
      method: "GET",
      url: "/api/collab/ws",
      headers: { authorization: token ? `Bearer ${token}` : "" },
    });
    const email =
      normalizeEmail(verified.email) ||
      normalizeEmail(yield* resolveWorkOSUserEmail(workosApiBaseUrl, verified.userId));
    const access = yield* resolveProjectAccess(projectId, verified.userId, email);
    if (!access.found || (!access.isOwner && !access.isCollaborator)) {
      return null;
    }
    return { userId: verified.userId, email };
  }).pipe(Effect.withSpan("collab.authorize"));
}
