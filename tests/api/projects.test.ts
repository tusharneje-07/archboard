import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { afterAll, afterEach, describe, expect, it, vi } from "vite-plus/test";

import presentation from "../../api/_live-presentation.js";
import profile from "../../api/_profile.js";
import collaborators from "../../api/_project-collaborators.js";
import share from "../../api/_project-share.js";
import handler from "../../api/_projects.js";
import { projectCollaborators, projects, users, userAuthTokens } from "../../api/_schema.js";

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

function project(id: string, name = "Updated") {
  return {
    id,
    name,
    createdAt: 1,
    updatedAt: 2,
    nodeCount: 0,
    compression: { codec: "deflate", data: "", originalSize: 0 },
  };
}

async function post(body: ReturnType<typeof project>) {
  const response = {
    statusCode: 0,
    setHeader: vi.fn(),
    end: vi.fn<(body?: string | Buffer) => void>(),
  };
  await handler({ method: "POST", headers: { "x-archboard-acl-version": "0" }, body }, response);
  const payload = response.end.mock.calls[0]?.[0];
  return { status: response.statusCode, body: JSON.parse(payload?.toString() ?? "null") };
}

function insertOtherOwnerProject(id: string, runQuery = db.query) {
  return Effect.gen(function* () {
    yield* runQuery(
      (db) =>
        db.insert(users).values({ id: "other-account", email: null, createdAt: 1, updatedAt: 1 }).onConflictDoNothing(),
      "tests.insertOwner",
    );
    yield* runQuery(
      (db) =>
        db.insert(projects).values({
          id,
          userId: "other-account",
          name: "Original",
          createdAt: 1,
          updatedAt: 1,
          presentation: false,
          nodeCount: 0,
          compressionCodec: "deflate",
          compressionData: "",
          compressionOriginalSize: 0,
          workspaceId: null,
        }),
      "tests.insertProject",
    );
  });
}

async function projectOwnerAndName(id: string) {
  const result = await Effect.runPromise(
    db.query(
      (database) =>
        database
          .select({ userId: projects.userId, name: projects.name })
          .from(projects)
          .where(eq(projects.id, id))
          .limit(1),
      "tests.findProject",
    ),
  );
  return result[0];
}

describe("POST project ownership", () => {
  it("keeps a monotonic updatedAt timestamp when saving over an existing project", async () => {
    await post({ ...project("revision-order", "Newest"), updatedAt: 10 });
    const result = await post({ ...project("revision-order", "Next"), updatedAt: 9 });
    expect(result).toMatchObject({
      status: 200,
      body: { ok: true },
    });
    expect(await projectOwnerAndName("revision-order")).toMatchObject({ name: "Next" });
  });

  it("accepts a newer snapshot after rejecting a stale one", async () => {
    await post({ ...project("revision-next", "Initial"), updatedAt: 10 });
    await post({ ...project("revision-next", "Stale"), updatedAt: 9 });
    expect(await post({ ...project("revision-next", "Latest"), updatedAt: 11 })).toMatchObject({ status: 200 });
    expect(await projectOwnerAndName("revision-next")).toMatchObject({ name: "Latest" });
  });

  it("updates a project under the same owner", async () => {
    expect(await post(project("owned", "Original"))).toMatchObject({
      status: 200,
      body: { ok: true },
    });
    expect(await post(project("owned"))).toMatchObject({
      status: 200,
      body: { ok: true, project: { name: "Updated" } },
    });
    expect(await projectOwnerAndName("owned")).toEqual({
      userId: "current-account",
      name: "Updated",
    });
  });

  it("returns not found when another account already owns the ID", async () => {
    await Effect.runPromise(insertOtherOwnerProject("foreign"));
    expect(await post(project("foreign"))).toEqual({
      status: 404,
      body: { ok: false, error: "Project not found." },
    });
    expect(await projectOwnerAndName("foreign")).toEqual({
      userId: "other-account",
      name: "Original",
    });
  });

  it("cannot overwrite a different owner inserted after the ownership lookup", async () => {
    const query = db.query;
    vi.spyOn(db, "query").mockImplementationOnce((operation, span) =>
      Effect.gen(function* () {
        const result = yield* query(operation, span);
        yield* insertOtherOwnerProject("race", query);
        return result;
      }),
    );

    expect(await post(project("race"))).toEqual({
      status: 404,
      body: { ok: false, error: "Project not found." },
    });
    expect(await projectOwnerAndName("race")).toEqual({
      userId: "other-account",
      name: "Original",
    });
  });
});

async function request(route: typeof handler, method: string, url: string, body?: unknown) {
  const response = { statusCode: 0, setHeader: vi.fn(), end: vi.fn<(body?: string | Buffer) => void>() };
  await route({ method, url, headers: {}, body }, response);
  return { status: response.statusCode, text: response.end.mock.calls[0]?.[0]?.toString() ?? "" };
}

describe("project routes", () => {
  it("returns client errors for malformed project bodies", async () => {
    expect((await request(handler, "POST", "/api/projects", "{")).status).toBe(400);
    expect((await request(handler, "POST", "/api/projects", {})).status).toBe(400);
  });

  it("stores, reads and removes a public SVG share", async () => {
    const projectId = "svg-share";
    await post(project(projectId));
    const data = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>';
    const path = "/098f6bcd4621d373cade4e832627b4f6/live/img/svg/svg-share.svg";
    const input = { projectId, format: "svg", data, revision: "1", sourceUpdatedAt: 2 };
    expect((await request(share, "POST", "/api/project-share", input)).status).toBe(200);
    expect(await request(share, "GET", path)).toEqual({ status: 200, text: data });
    expect((await request(share, "DELETE", "/api/project-share", input)).status).toBe(200);
    expect((await request(share, "GET", path)).status).toBe(404);
  });

  it("round trips presentation settings", async () => {
    const projectId = "presentation";
    await post(project(projectId));
    const settings = { projectId, enabled: true, tools: false };
    const saved = await request(presentation, "POST", "/api/live-presentation", settings);
    expect(saved.status).toBe(200);
    expect(await request(presentation, "GET", "/api/live-presentation?projectId=presentation")).toEqual(saved);
  });

  it("reuses the profile token until revoked", async () => {
    const initial = await request(profile, "POST", "/profile");
    expect(initial.status).toBe(200);
    expect(await request(profile, "POST", "/profile")).toEqual(initial);
    expect((await request(profile, "DELETE", "/profile")).status).toBe(200);
    expect(await dbTokenCount()).toBe(0);
  });
});
async function dbTokenCount() {
  return (
    await Effect.runPromise(
      db.query(
        (database) => database.select({ token: userAuthTokens.token }).from(userAuthTokens),
        "tests.countTokens",
      ),
    )
  ).length;
}

async function requestAccess(method: string, body: { projectId: string; email: string; role?: string }) {
  const response = { statusCode: 0, setHeader: vi.fn(), end: vi.fn<(body?: string | Buffer) => void>() };
  await collaborators({ method, headers: {}, body }, response);
  return { status: response.statusCode, body: JSON.parse(response.end.mock.calls[0]?.[0]?.toString() ?? "null") };
}

describe("collaborator access", () => {
  it("lets the owner switch an existing collaborator between view and edit", async () => {
    await post(project("access-settings"));
    const body = { projectId: "access-settings", email: "teammate@example.test" };
    expect(await requestAccess("POST", body)).toMatchObject({
      status: 200,
      body: { collaborator: { role: "editor" } },
    });
    expect(await requestAccess("PATCH", { ...body, role: "viewer" })).toMatchObject({
      status: 200,
      body: { collaborator: { role: "viewer" } },
    });
    expect(await requestAccess("PATCH", { ...body, role: "editor" })).toMatchObject({
      status: 200,
      body: { collaborator: { role: "editor" } },
    });
    expect(await requestAccess("PATCH", { ...body, role: "owner" })).toMatchObject({ status: 400 });
  });

  it("allows viewers to read but rejects saves and access changes", async () => {
    await Effect.runPromise(
      Effect.gen(function* () {
        yield* insertOtherOwnerProject("viewer-project");
        yield* db.query(
          (database) =>
            database.insert(projectCollaborators).values({
              projectId: "viewer-project",
              email: "current@example.test",
              role: "viewer",
              invitedBy: "other-account",
              createdAt: 1,
            }),
          "tests.insertViewer",
        );
      }),
    );
    const response = { statusCode: 0, setHeader: vi.fn(), end: vi.fn<(body?: string | Buffer) => void>() };
    await handler({ method: "GET", url: "/api/projects?projectId=viewer-project", headers: {} }, response);
    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.end.mock.calls[0]?.[0]?.toString() ?? "null").project.sharedRole).toBe("viewer");
    expect(await post(project("viewer-project"))).toMatchObject({ status: 404 });
    expect(
      await requestAccess("PATCH", { projectId: "viewer-project", email: "another@example.test", role: "editor" }),
    ).toMatchObject({ status: 404 });
    expect(await projectOwnerAndName("viewer-project")).toMatchObject({ name: "Original" });
  });
});
