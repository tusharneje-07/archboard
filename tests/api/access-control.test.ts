import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { afterAll, afterEach, describe, expect, it, vi } from "vite-plus/test";

import { authorizeCollabUser, canPerform } from "../../api/_access.js";
import collaboratorsHandler from "../../api/_project-collaborators.js";
import projectsHandler from "../../api/_projects.js";
import { projectCollabLinks, projectCollaborators, projects, users } from "../../api/_schema.js";
import { ProjectRoom } from "../../api/collaboration/project-room.js";
import { COLLAB_PROTOCOL_VERSION, collaboratorColor } from "../../src/features/collaboration/collaboration-protocol.js";
import type { ServerMessage } from "../../src/features/collaboration/collaboration-protocol.js";
import { isRecord } from "../../src/lib/validation.js";

vi.mock("../../api/_workos-user.js", async () => {
  const { Effect } = await import("effect");
  return {
    authenticate: () => Effect.succeed({ userId: "current-account", email: "current@example.test" }),
    resolveWorkOSUserEmail: () => Effect.succeed(null),
    verifyUser: (request: { headers?: Record<string, string | undefined> }) => {
      const authorization = request.headers?.authorization ?? "";
      const token = authorization.replace(/^Bearer\s+/i, "");
      return Effect.succeed(
        token === "signed-user-token"
          ? { userId: "link-user", email: "link@example.test" }
          : { userId: "current-account", email: "current@example.test" },
      );
    },
  };
});

const db = await import("../../api/_db.js");

vi.mock("../../api/_env.js", () => ({
  isDev: true,
  devProfileHash: "098f6bcd4621d373cade4e832627b4f6",
  devUserId: "current-account",
  devUserEmail: "current@example.test",
  workosClientId: "",
  getWorkosClientId: () => "",
  getWorkosApiKey: () => "",
  getEnv: () => "",
  setRuntimeEnv: () => {},
  workosApiBaseUrl: "https://example.test",
}));

vi.stubEnv("ARCHBOARD_DEV_DB_PATH", ":memory:");

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(() => {
  vi.unstubAllEnvs();
});

async function call(
  route: typeof projectsHandler,
  method: string,
  url: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const response = {
    statusCode: 0,
    setHeader: vi.fn(),
    end: vi.fn<(payload?: string | Buffer) => void>(),
  };
  await route({ method, url, headers, body }, response);
  const text = response.end.mock.calls[0]?.[0]?.toString() ?? "";
  const parsed: unknown = text ? JSON.parse(text) : null;
  return { status: response.statusCode, body: isRecord(parsed) ? parsed : null };
}

function makeProject(id: string, name = "Original") {
  return {
    id,
    name,
    createdAt: 1,
    updatedAt: 2,
    nodeCount: 0,
    compression: { codec: "deflate", data: "", originalSize: 0 },
  };
}

function readLink(body: ReturnType<typeof Object> | null) {
  if (!isRecord(body) || !isRecord(body.link)) {
    throw new Error("Expected link response object.");
  }
  return {
    enabled: body.link.enabled === true,
    role: body.link.role === "editor" ? "editor" : "viewer",
    token: typeof body.link.token === "string" ? body.link.token : "",
    aclVersion: typeof body.aclVersion === "number" ? body.aclVersion : -1,
  };
}

async function getProjectAclVersion(projectId: string) {
  const rows = await Effect.runPromise(
    db.query(
      (database) =>
        database.select({ aclVersion: projects.aclVersion }).from(projects).where(eq(projects.id, projectId)).limit(1),
      "tests.getAclVersion",
    ),
  );
  return rows[0]?.aclVersion ?? -1;
}

async function insertForeignProject(id: string, memberRole?: "viewer" | "editor") {
  await Effect.runPromise(
    Effect.gen(function* () {
      yield* db.query(
        (database) =>
          database
            .insert(users)
            .values({ id: "other-owner", email: "owner@other.test", createdAt: 1, updatedAt: 1 })
            .onConflictDoNothing(),
        "tests.insertOtherOwner",
      );
      yield* db.query(
        (database) =>
          database
            .insert(projects)
            .values({
              id,
              userId: "other-owner",
              name: "Foreign",
              createdAt: 1,
              updatedAt: 1,
              presentation: false,
              nodeCount: 0,
              compressionCodec: "deflate",
              compressionData: "",
              compressionOriginalSize: 0,
              workspaceId: null,
            })
            .onConflictDoNothing(),
        "tests.insertForeignProject",
      );
      if (memberRole) {
        yield* db.query(
          (database) =>
            database.insert(projectCollaborators).values({
              projectId: id,
              email: "current@example.test",
              userId: "current-account",
              role: memberRole,
              invitedBy: "other-owner",
              createdAt: 1,
            }),
          "tests.insertForeignMember",
        );
      }
    }),
  );
}

describe("Zanzibar concentric relation model", () => {
  it("evaluates owner ⊃ editor ⊃ viewer and denies unknown roles by default", () => {
    expect(canPerform("owner", "manage")).toBe(true);
    expect(canPerform("owner", "edit")).toBe(true);
    expect(canPerform("owner", "view")).toBe(true);

    expect(canPerform("editor", "manage")).toBe(false);
    expect(canPerform("editor", "edit")).toBe(true);
    expect(canPerform("editor", "view")).toBe(true);

    expect(canPerform("viewer", "manage")).toBe(false);
    expect(canPerform("viewer", "edit")).toBe(false);
    expect(canPerform("viewer", "view")).toBe(true);

    expect(canPerform(null, "view")).toBe(false);
    expect(canPerform(null, "edit")).toBe(false);
    expect(canPerform(null, "manage")).toBe(false);
  });
});

describe("HTTP collaborator & share-link access control", () => {
  it("supports inviting, switching viewer/editor, rejecting escalation, and bumping aclVersion", async () => {
    await call(projectsHandler, "POST", "/api/projects", makeProject("rebac-owner-proj"));
    const v0 = await getProjectAclVersion("rebac-owner-proj");

    const added = await call(collaboratorsHandler, "POST", "/api/project-collaborators", {
      projectId: "rebac-owner-proj",
      email: "teammate@example.test",
      role: "viewer",
    });
    expect(added.status).toBe(200);
    expect(added.body).toMatchObject({ collaborator: { role: "viewer" } });
    const v1 = await getProjectAclVersion("rebac-owner-proj");
    expect(v1).toBeGreaterThan(v0);

    const promoted = await call(collaboratorsHandler, "PATCH", "/api/project-collaborators", {
      projectId: "rebac-owner-proj",
      email: "teammate@example.test",
      role: "editor",
    });
    expect(promoted.status).toBe(200);
    expect(promoted.body).toMatchObject({ collaborator: { role: "editor" } });
    const v2 = await getProjectAclVersion("rebac-owner-proj");
    expect(v2).toBeGreaterThan(v1);

    const demoted = await call(collaboratorsHandler, "PATCH", "/api/project-collaborators", {
      projectId: "rebac-owner-proj",
      email: "teammate@example.test",
      role: "viewer",
    });
    expect(demoted.status).toBe(200);
    expect(demoted.body).toMatchObject({ collaborator: { role: "viewer" } });
    const v3 = await getProjectAclVersion("rebac-owner-proj");
    expect(v3).toBeGreaterThan(v2);

    // Reject privilege escalation to owner
    const escalate = await call(collaboratorsHandler, "PATCH", "/api/project-collaborators", {
      projectId: "rebac-owner-proj",
      email: "teammate@example.test",
      role: "owner",
    });
    expect(escalate.status).toBe(400);

    // Remove bumps aclVersion too
    const removed = await call(collaboratorsHandler, "DELETE", "/api/project-collaborators", {
      projectId: "rebac-owner-proj",
      email: "teammate@example.test",
    });
    expect(removed.status).toBe(200);
    expect(await getProjectAclVersion("rebac-owner-proj")).toBeGreaterThan(v3);
  });

  it("allows viewers to read and leave, but blocks saves, invites, role changes, and deletes", async () => {
    await insertForeignProject("rebac-viewer-proj", "viewer");

    const read = await call(projectsHandler, "GET", "/api/projects?projectId=rebac-viewer-proj");
    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({ project: { sharedRole: "viewer" } });

    const save = await call(projectsHandler, "POST", "/api/projects", makeProject("rebac-viewer-proj", "Hacked"));
    expect(save.status).toBe(404);

    const patchRole = await call(collaboratorsHandler, "PATCH", "/api/project-collaborators", {
      projectId: "rebac-viewer-proj",
      email: "current@example.test",
      role: "editor",
    });
    expect(patchRole.status).toBe(404);

    const invite = await call(collaboratorsHandler, "POST", "/api/project-collaborators", {
      projectId: "rebac-viewer-proj",
      email: "attacker@example.test",
      role: "editor",
    });
    expect(invite.status).toBe(404);

    // Viewer can leave the project themselves.
    const selfLeave = await call(collaboratorsHandler, "DELETE", "/api/project-collaborators", {
      projectId: "rebac-viewer-proj",
      email: "current@example.test",
    });
    expect(selfLeave.status).toBe(200);
    expect(selfLeave.body).toMatchObject({ deleted: true });

    // After leaving, reading is denied immediately.
    const afterLeave = await call(projectsHandler, "GET", "/api/projects?projectId=rebac-viewer-proj");
    expect(afterLeave.status).toBe(404);
  });

  it("blocks stale auto-saves when client aclVersion lags behind (prevents new-enemy writes)", async () => {
    await insertForeignProject("rebac-zookie-proj", "editor");
    const read = await call(projectsHandler, "GET", "/api/projects?projectId=rebac-zookie-proj");
    expect(read.status).toBe(200);

    // Simulate owner bumping aclVersion (e.g. role change or policy update).
    await Effect.runPromise(
      db.query(
        (database) => database.update(projects).set({ aclVersion: 5 }).where(eq(projects.id, "rebac-zookie-proj")),
        "tests.bumpAclVersion",
      ),
    );

    const missingVersion = await call(
      projectsHandler,
      "POST",
      "/api/projects",
      makeProject("rebac-zookie-proj", "Missing version"),
    );
    expect(missingVersion.status).toBe(428);

    const staleSave = await call(
      projectsHandler,
      "POST",
      "/api/projects",
      makeProject("rebac-zookie-proj", "Stale write"),
      { "x-archboard-acl-version": "0" },
    );
    expect(staleSave.status).toBe(409);
  });

  it("does not disclose the share-link token to a viewer", async () => {
    await insertForeignProject("rebac-link-token-viewer", "viewer");
    await Effect.runPromise(
      db.query(
        (database) =>
          database.insert(projectCollabLinks).values({
            projectId: "rebac-link-token-viewer",
            token: "private-share-token",
            enabled: true,
            role: "editor",
            createdBy: "other-owner",
            updatedAt: 1,
          }),
        "tests.insertPrivateCollabLink",
      ),
    );

    const response = await call(
      collaboratorsHandler,
      "GET",
      "/api/project-collaborators?projectId=rebac-link-token-viewer&resource=link",
    );
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      canManage: false,
      link: { enabled: true, token: "", sharePath: "" },
    });
    expect(JSON.stringify(response.body)).not.toContain("private-share-token");
  });

  it("defaults DB share links to viewer (least privilege) and enforces link role", async () => {
    const p = makeProject("rebac-link-proj", "Link Project");
    await call(projectsHandler, "POST", "/api/projects", p);

    const enabled = await call(collaboratorsHandler, "POST", "/api/project-collaborators", {
      action: "link",
      projectId: p.id,
      enabled: true,
    });
    expect(enabled.status).toBe(200);
    const viewerLink = readLink(enabled.body);
    expect(viewerLink.role).toBe("viewer");

    // Viewer link can read, cannot save.
    const read = await call(projectsHandler, "GET", `/api/projects?projectId=${p.id}&share=${viewerLink.token}`);
    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({ project: { sharedRole: "viewer" } });

    const deniedSave = await call(
      projectsHandler,
      "POST",
      `/api/projects?share=${viewerLink.token}`,
      makeProject(p.id, "Denied"),
    );
    expect(deniedSave.status).toBe(403);

    // Promote link to editor -> saves allowed.
    const promoted = await call(collaboratorsHandler, "POST", "/api/project-collaborators", {
      action: "link",
      projectId: p.id,
      enabled: true,
      role: "editor",
    });
    const editorLink = readLink(promoted.body);
    expect(editorLink.role).toBe("editor");

    const missingVersion = await call(
      projectsHandler,
      "POST",
      `/api/projects?share=${editorLink.token}`,
      makeProject(p.id, "Missing version"),
    );
    expect(missingVersion.status).toBe(428);

    const staleVersion = await call(
      projectsHandler,
      "POST",
      `/api/projects?share=${editorLink.token}`,
      makeProject(p.id, "Stale version"),
      { "x-archboard-acl-version": String(editorLink.aclVersion - 1) },
    );
    expect(staleVersion.status).toBe(409);

    const allowedSave = await call(
      projectsHandler,
      "POST",
      `/api/projects?share=${editorLink.token}`,
      makeProject(p.id, "Edited via link"),
      { "x-archboard-acl-version": String(editorLink.aclVersion) },
    );
    expect(allowedSave.status).toBe(200);
    expect(allowedSave.body).toMatchObject({ project: { name: "Edited via link" } });
  });
});

describe("share-link authorization provenance and active sessions", () => {
  it("revokes link-only signed-in sessions but preserves their direct collaborator role", async () => {
    const projectId = "rebac-link-provenance";
    await call(projectsHandler, "POST", "/api/projects", makeProject(projectId));
    await Effect.runPromise(
      db.query(
        (database) =>
          database
            .insert(users)
            .values({ id: "link-user", email: "link@example.test", createdAt: 1, updatedAt: 1 })
            .onConflictDoNothing(),
        "tests.insertLinkUser",
      ),
    );
    await Effect.runPromise(
      db.query(
        (database) =>
          database.insert(projectCollaborators).values({
            projectId,
            email: "link@example.test",
            userId: "link-user",
            role: "viewer",
            invitedBy: "current-account",
            createdAt: 1,
          }),
        "tests.insertLinkCollaborator",
      ),
    );
    const linkResponse = await call(collaboratorsHandler, "POST", "/api/project-collaborators", {
      action: "link",
      projectId,
      enabled: true,
      role: "editor",
    });
    const link = readLink(linkResponse.body);
    const user = await Effect.runPromise(
      authorizeCollabUser({ projectId, token: "signed-user-token", shareToken: link.token }),
    );
    expect(user).toMatchObject({
      userId: "link-user",
      role: "editor",
      linkRole: "editor",
      fallbackRole: "viewer",
    });
    if (!user) {
      throw new Error("Expected signed-in share-link authorization.");
    }

    const room = new ProjectRoom(projectId);
    const messages: Array<ServerMessage> = [];
    room.handleRawMessage(
      "signed-session",
      user,
      JSON.stringify({
        type: "join",
        projectId,
        protocolVersion: COLLAB_PROTOCOL_VERSION,
        user: {
          userId: user.userId,
          name: user.name ?? "Link user",
          email: user.email,
          color: collaboratorColor(user.userId),
        },
      }),
      (message) => messages.push(message),
    );

    room.revokeLinkAccess();
    expect(room.size).toBe(1);
    room.handleRawMessage(
      "signed-session",
      user,
      JSON.stringify({
        type: "op",
        opId: "viewer-link-op",
        baseRevision: 0,
        op: { type: "node.patch", id: "missing", patch: { type: "hacked" } },
      }),
      (message) => messages.push(message),
    );
    expect(room.currentRevision).toBe(0);
    expect(messages.at(-1)).toMatchObject({ type: "error" });

    const linkOnlyProject = "rebac-link-only-provenance";
    await call(projectsHandler, "POST", "/api/projects", makeProject(linkOnlyProject));
    const linkOnlyResult = await call(collaboratorsHandler, "POST", "/api/project-collaborators", {
      action: "link",
      projectId: linkOnlyProject,
      enabled: true,
      role: "editor",
    });
    const linkOnly = readLink(linkOnlyResult.body);
    const linkOnlyUser = await Effect.runPromise(
      authorizeCollabUser({ projectId: linkOnlyProject, token: "signed-user-token", shareToken: linkOnly.token }),
    );
    if (!linkOnlyUser) {
      throw new Error("Expected link-only authorization.");
    }
    const linkOnlyRoom = new ProjectRoom(linkOnlyProject);
    linkOnlyRoom.handleRawMessage(
      "link-only-session",
      linkOnlyUser,
      JSON.stringify({
        type: "join",
        projectId: linkOnlyProject,
        protocolVersion: COLLAB_PROTOCOL_VERSION,
        user: {
          userId: linkOnlyUser.userId,
          name: linkOnlyUser.name ?? "Link user",
          email: linkOnlyUser.email,
          color: collaboratorColor(linkOnlyUser.userId),
        },
      }),
      () => {},
    );
    linkOnlyRoom.revokeLinkAccess();
    expect(linkOnlyRoom.size).toBe(0);
  });

  it("rechecks active-session permissions when a role changes without room sync", async () => {
    const projectId = "rebac-active-role-refresh";
    await call(projectsHandler, "POST", "/api/projects", makeProject(projectId));
    await Effect.runPromise(
      db.query(
        (database) =>
          database
            .insert(users)
            .values({ id: "link-user", email: "link@example.test", createdAt: 1, updatedAt: 1 })
            .onConflictDoNothing(),
        "tests.insertRefreshUser",
      ),
    );
    await Effect.runPromise(
      db.query(
        (database) =>
          database.insert(projectCollaborators).values({
            projectId,
            email: "link@example.test",
            userId: "link-user",
            role: "editor",
            invitedBy: "current-account",
            createdAt: 1,
          }),
        "tests.insertRefreshCollaborator",
      ),
    );
    const linkResponse = await call(collaboratorsHandler, "POST", "/api/project-collaborators", {
      action: "link",
      projectId,
      enabled: true,
      role: "viewer",
    });
    const link = readLink(linkResponse.body);
    const authorization = { projectId, token: "signed-user-token", shareToken: link.token };
    const initialUser = await Effect.runPromise(authorizeCollabUser(authorization));
    expect(initialUser?.role).toBe("editor");
    if (!initialUser) {
      throw new Error("Expected active editor authorization.");
    }

    const room = new ProjectRoom(projectId);
    const messages: Array<ServerMessage> = [];
    room.handleRawMessage(
      "active-editor",
      initialUser,
      JSON.stringify({
        type: "join",
        projectId,
        protocolVersion: COLLAB_PROTOCOL_VERSION,
        user: {
          userId: initialUser.userId,
          name: initialUser.name ?? "Link user",
          email: initialUser.email,
          color: collaboratorColor(initialUser.userId),
        },
      }),
      (message) => messages.push(message),
    );
    await Effect.runPromise(
      db.query(
        (database) =>
          database
            .update(projectCollaborators)
            .set({ role: "viewer" })
            .where(eq(projectCollaborators.projectId, projectId)),
        "tests.downgradeWithoutRoomSync",
      ),
    );

    const refreshedUser = await Effect.runPromise(authorizeCollabUser(authorization));
    expect(refreshedUser?.role).toBe("viewer");
    if (!refreshedUser) {
      throw new Error("Expected viewer authorization after downgrade.");
    }
    expect(room.refreshSessionAccess("active-editor", refreshedUser)).toBe(true);
    room.handleRawMessage(
      "active-editor",
      refreshedUser,
      JSON.stringify({
        type: "op",
        opId: "stale-editor-op",
        baseRevision: 0,
        op: { type: "node.patch", id: "n1", patch: { type: "blocked" } },
      }),
      (message) => messages.push(message),
    );
    expect(room.currentRevision).toBe(0);
    expect(messages.at(-1)).toMatchObject({ type: "error" });
  });
});

function joinRoomPeer(
  room: ProjectRoom,
  sessionId: string,
  userId: string,
  role: "owner" | "editor" | "viewer",
  out: Array<ServerMessage>,
) {
  room.handleRawMessage(
    sessionId,
    { userId, email: `${userId}@test.com`, name: userId, role },
    JSON.stringify({
      type: "join",
      projectId: room.projectId,
      protocolVersion: COLLAB_PROTOCOL_VERSION,
      user: { userId, name: userId, email: `${userId}@test.com`, color: collaboratorColor(userId) },
      initialDiagram: { nodes: [{ id: "n1", type: "service" }], edges: [] },
    }),
    (msg) => out.push(msg),
  );
}

describe("ProjectRoom live role enforcement & immediate revocation", () => {
  it("lets viewers receive snapshots and send presence, but rejects every mutating op", () => {
    const room = new ProjectRoom("room-viewer");
    const ownerOut: Array<ServerMessage> = [];
    const viewerOut: Array<ServerMessage> = [];
    joinRoomPeer(room, "s-owner", "owner", "owner", ownerOut);
    joinRoomPeer(room, "s-viewer", "viewer", "viewer", viewerOut);

    // Viewer gets snapshot
    expect(viewerOut.some((m) => m.type === "snapshot")).toBe(true);

    // Viewer sends mutating op -> rejected, revision stays 0
    room.handleRawMessage(
      "s-viewer",
      { userId: "viewer", email: "viewer@test.com", name: "viewer", role: "viewer" },
      JSON.stringify({
        type: "op",
        opId: "v-op-1",
        baseRevision: 0,
        op: { type: "node.patch", id: "n1", patch: { type: "hacked" } },
      }),
      (msg) => viewerOut.push(msg),
    );
    expect(room.currentRevision).toBe(0);
    expect(viewerOut.at(-1)).toMatchObject({ type: "error" });
    expect(room.currentSnapshot?.nodes[0]).toMatchObject({ type: "service" });
  });

  it("enforces live role downgrades and session revocations immediately", () => {
    const room = new ProjectRoom("room-revoke");
    const ownerOut: Array<ServerMessage> = [];
    const editorOut: Array<ServerMessage> = [];
    joinRoomPeer(room, "s-owner", "owner", "owner", ownerOut);
    joinRoomPeer(room, "s-editor", "editor", "editor", editorOut);

    // Allowed while editor
    room.handleRawMessage(
      "s-editor",
      { userId: "editor", email: "editor@test.com", name: "editor", role: "editor" },
      JSON.stringify({
        type: "op",
        opId: "e-op-1",
        baseRevision: 0,
        op: { type: "node.patch", id: "n1", patch: { type: "queue" } },
      }),
      (msg) => editorOut.push(msg),
    );
    expect(room.currentRevision).toBe(1);

    // Owner downgrades editor -> viewer immediately
    room.updateUserRole("editor", "viewer");
    room.handleRawMessage(
      "s-editor",
      { userId: "editor", email: "editor@test.com", name: "editor", role: "editor" },
      JSON.stringify({
        type: "op",
        opId: "e-op-2",
        baseRevision: 1,
        op: { type: "node.patch", id: "n1", patch: { type: "blocked" } },
      }),
      (msg) => editorOut.push(msg),
    );
    expect(room.currentRevision).toBe(1);
    expect(editorOut.at(-1)).toMatchObject({ type: "error" });

    // Owner revokes user completely -> peer_left broadcast & removed from room
    room.revokeUser("editor");
    expect(room.size).toBe(1);
    expect(ownerOut.some((m) => m.type === "peer_left" && m.sessionId === "s-editor")).toBe(true);
  });
});
