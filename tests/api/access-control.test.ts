import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { afterAll, afterEach, describe, expect, it, vi } from "vite-plus/test";

import { canPerform } from "../../api/_access.js";
import collaboratorsHandler from "../../api/_project-collaborators.js";
import projectsHandler from "../../api/_projects.js";
import { projectCollaborators, projects, users } from "../../api/_schema.js";
import { ProjectRoom } from "../../api/collaboration/project-room.js";
import { COLLAB_PROTOCOL_VERSION, collaboratorColor } from "../../src/features/collaboration/collaboration-protocol.js";
import type { ServerMessage } from "../../src/features/collaboration/collaboration-protocol.js";
import { isRecord } from "../../src/lib/validation.js";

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

    const staleSave = await call(
      projectsHandler,
      "POST",
      "/api/projects",
      makeProject("rebac-zookie-proj", "Stale write"),
      { "x-archboard-acl-version": "0" },
    );
    expect(staleSave.status).toBe(409);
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

    const allowedSave = await call(
      projectsHandler,
      "POST",
      `/api/projects?share=${editorLink.token}`,
      makeProject(p.id, "Edited via link"),
    );
    expect(allowedSave.status).toBe(200);
    expect(allowedSave.body).toMatchObject({ project: { name: "Edited via link" } });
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
