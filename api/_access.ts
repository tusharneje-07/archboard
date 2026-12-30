import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

import { and, eq, or, sql } from "drizzle-orm";
import { Effect } from "effect";

import { cosmosNameForSeed } from "../src/features/collaboration/cosmosNames.js";
import { query } from "./_db.js";
import { isDev, workosApiBaseUrl } from "./_env.js";
import { projectCollabLinks, projectCollaborators, projects } from "./_schema.js";
import { resolveWorkOSUserEmail, verifyUser } from "./_workos-user.js";

export type ProjectRole = "owner" | "editor" | "viewer";
export type CollaboratorRole = "editor" | "viewer";
export type ProjectPermission = "view" | "edit" | "manage";

/**
 * Zanzibar-inspired concentric userset rewrite rules:
 *   owner  = this
 *   editor = union(this, owner)
 *   viewer = union(this, editor)
 *   manage -> owner, edit -> editor, view -> viewer
 */
const ROLE_PERMISSIONS: Record<ProjectRole, ReadonlySet<ProjectPermission>> = {
  owner: new Set<ProjectPermission>(["view", "edit", "manage"]),
  editor: new Set<ProjectPermission>(["view", "edit"]),
  viewer: new Set<ProjectPermission>(["view"]),
};

export function canPerform(role: ProjectRole | null | undefined, permission: ProjectPermission): boolean {
  if (!role) {
    return false;
  }
  return ROLE_PERMISSIONS[role].has(permission);
}

export type ProjectAccess =
  | {
      readonly found: false;
      readonly isOwner: false;
      readonly isCollaborator: false;
      readonly role: null;
      readonly aclVersion: number;
    }
  | {
      readonly found: true;
      readonly isOwner: true;
      readonly isCollaborator: false;
      readonly role: "owner";
      readonly aclVersion: number;
    }
  | {
      readonly found: true;
      readonly isOwner: false;
      readonly isCollaborator: true;
      readonly role: CollaboratorRole;
      readonly aclVersion: number;
    }
  | {
      readonly found: true;
      readonly isOwner: false;
      readonly isCollaborator: false;
      readonly role: null;
      readonly aclVersion: number;
    };

export type CollabLinkAccess =
  | { readonly allowed: true; readonly role: CollaboratorRole; readonly aclVersion: number }
  | { readonly allowed: false; readonly role: null; readonly aclVersion: number };

export type AuthorizedCollabUser = {
  readonly userId: string;
  readonly email: string;
  readonly name?: string;
  readonly isGuest?: boolean;
  readonly role: ProjectRole;
  readonly aclVersion: number;
  readonly linkRole?: CollaboratorRole;
  readonly fallbackRole?: ProjectRole | null;
};

export function normalizeEmail(email: string | null | undefined): string {
  return email?.trim().toLowerCase() ?? "";
}

export function generateShareToken(): string {
  return randomBytes(24).toString("base64url");
}

function constantTimeTokenMatch(provided: string, expected: string): boolean {
  const providedDigest = createHash("sha256").update(provided).digest();
  const expectedDigest = createHash("sha256").update(expected).digest();
  return timingSafeEqual(providedDigest, expectedDigest);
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

/**
 * Atomically increment the project's monotonic ACL version (Zanzibar zookie).
 * Must be called on every ACL mutation (invite, role change, removal, share-link update).
 */
export function bumpProjectAclVersion(projectId: string) {
  return query(
    (db) =>
      db
        .update(projects)
        .set({ aclVersion: sql`${projects.aclVersion} + 1` })
        .where(eq(projects.id, projectId))
        .returning({ aclVersion: projects.aclVersion }),
    "access.bumpAclVersion",
  ).pipe(
    Effect.map((rows) => rows[0]?.aclVersion ?? 0),
    Effect.withSpan("access.bumpAclVersion"),
  );
}

export function resolveGuestIdentity(role: ProjectRole, aclVersion: number, seed?: string): AuthorizedCollabUser {
  const normalizedSeed = seed?.trim().slice(0, 64) || randomUUID();
  const hash = createHash("sha256").update(normalizedSeed).digest("hex").slice(0, 12);
  const userId = `guest-${hash}`;
  return {
    userId,
    email: "",
    name: cosmosNameForSeed(userId),
    isGuest: true,
    role,
    aclVersion,
  };
}

function strongerRole(left: ProjectRole | null, right: ProjectRole): ProjectRole {
  const rank: Record<ProjectRole, number> = { viewer: 0, editor: 1, owner: 2 };
  return left && rank[left] > rank[right] ? left : right;
}

export function resolveProjectAccess(projectId: string, userId: string, email: string) {
  return Effect.gen(function* () {
    const project = (yield* query(
      (db) =>
        db
          .select({ id: projects.id, userId: projects.userId, aclVersion: projects.aclVersion })
          .from(projects)
          .where(eq(projects.id, projectId))
          .limit(1),
      "access.findProject",
    ))[0];
    if (!project) {
      return { found: false, isOwner: false, isCollaborator: false, role: null, aclVersion: 0 } as const;
    }
    if (project.userId === userId) {
      return {
        found: true,
        isOwner: true,
        isCollaborator: false,
        role: "owner",
        aclVersion: project.aclVersion,
      } as const;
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
    if (member?.role === "editor" || member?.role === "viewer") {
      return {
        found: true,
        isOwner: false,
        isCollaborator: true,
        role: member.role,
        aclVersion: project.aclVersion,
      } as const;
    }
    return {
      found: true,
      isOwner: false,
      isCollaborator: false,
      role: null,
      aclVersion: project.aclVersion,
    } as const;
  }).pipe(Effect.withSpan("access.resolveProjectAccess"));
}

export function resolveCollabLinkAccess(projectId: string, shareToken: string | null | undefined) {
  const token = shareToken?.trim() ?? "";
  if (!token) {
    return Effect.succeed<CollabLinkAccess>({ allowed: false, role: null, aclVersion: 0 });
  }
  return query(
    (db) =>
      db
        .select({
          token: projectCollabLinks.token,
          role: projectCollabLinks.role,
          enabled: projectCollabLinks.enabled,
          aclVersion: projects.aclVersion,
        })
        .from(projectCollabLinks)
        .innerJoin(projects, eq(projects.id, projectCollabLinks.projectId))
        .where(eq(projectCollabLinks.projectId, projectId))
        .limit(1),
    "access.checkCollabLink",
  ).pipe(
    Effect.map((rows): CollabLinkAccess => {
      const row = rows[0];
      if (!row || !row.enabled || !constantTimeTokenMatch(token, row.token)) {
        return { allowed: false, role: null, aclVersion: row?.aclVersion ?? 0 };
      }
      const role: CollaboratorRole = row.role === "editor" ? "editor" : "viewer";
      return { allowed: true, role, aclVersion: row.aclVersion };
    }),
    Effect.withSpan("access.resolveCollabLinkAccess"),
  );
}

/**
 * Authorize a collaboration WebSocket upgrade (shared between Node dev server and Cloudflare Worker).
 * Viewers are allowed to connect for live read-only updates; mutating ops are enforced inside ProjectRoom.
 */
export function authorizeCollabUser(input: {
  projectId: string;
  token: string;
  shareToken?: string;
  guestId?: string;
}) {
  const { projectId, token, shareToken, guestId } = input;
  return Effect.gen(function* () {
    if (isDev && !shareToken) {
      return resolveGuestIdentity("owner", 0, guestId);
    }

    if (shareToken) {
      const link = yield* resolveCollabLinkAccess(projectId, shareToken);
      if (!link.allowed) {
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
          const access = yield* resolveProjectAccess(projectId, maybeVerified.userId, email);
          return {
            userId: maybeVerified.userId,
            email,
            role: strongerRole(access.role, link.role),
            aclVersion: link.aclVersion,
            linkRole: link.role,
            fallbackRole: access.role,
          };
        }
      }
      return {
        ...resolveGuestIdentity(link.role, link.aclVersion, guestId),
        linkRole: link.role,
        fallbackRole: null,
      };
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
    if (!access.found || !canPerform(access.role, "view") || !access.role) {
      return null;
    }
    return { userId: verified.userId, email, role: access.role, aclVersion: access.aclVersion };
  }).pipe(Effect.withSpan("collab.authorize"));
}
