import type { DatabaseSync as NodeDatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import handler from "../../api/projects.js";

const db = await import("../../api/db.js");

vi.mock("../../api/env.js", () => ({
  isDev: true,
  devUserId: "current-account",
  devUserEmail: "current@example.test",
  workosClientId: "",
  workosApiBaseUrl: "https://example.test",
}));

vi.mock("node:sqlite", async (importOriginal) => {
  const { DatabaseSync } = await importOriginal<{ DatabaseSync: typeof NodeDatabaseSync }>();
  return {
    DatabaseSync: class extends DatabaseSync {
      constructor() {
        super(":memory:");
      }
    },
  };
});

afterEach(() => {
  vi.restoreAllMocks();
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
  await handler({ method: "POST", headers: {}, body }, response);
  const payload = response.end.mock.calls[0]?.[0];
  return { status: response.statusCode, body: JSON.parse(payload?.toString() ?? "null") };
}

async function insertOtherOwnerProject(id: string, execute = db.execute) {
  await execute(
    `INSERT INTO projects(id,user_id,name,created_at,updated_at,node_count,compression_codec,compression_data,compression_original_size)
     VALUES(?, ?, ?, 1, 1, 0, 'deflate', '', 0)`,
    [id, "other-account", "Original"],
  );
}

async function projectOwnerAndName(id: string) {
  const result = await db.execute("SELECT user_id, name FROM projects WHERE id = ?", [id]);
  return result.rows[0];
}

describe("POST project ownership", () => {
  it("rejects an older timestamp without overwriting the saved project", async () => {
    await post({ ...project("revision-order", "Newest"), updatedAt: 10 });
    expect(await post({ ...project("revision-order", "Old"), updatedAt: 9 })).toMatchObject({
      status: 409,
      body: { ok: false },
    });
    expect(await projectOwnerAndName("revision-order")).toMatchObject({ name: "Newest" });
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
      user_id: "current-account",
      name: "Updated",
    });
  });

  it("returns not found when another account already owns the ID", async () => {
    await insertOtherOwnerProject("foreign");
    expect(await post(project("foreign"))).toEqual({
      status: 404,
      body: { ok: false, error: "Project not found." },
    });
    expect(await projectOwnerAndName("foreign")).toEqual({
      user_id: "other-account",
      name: "Original",
    });
  });

  it("cannot overwrite a different owner inserted after the ownership lookup", async () => {
    const execute = db.execute;
    vi.spyOn(db, "execute").mockImplementationOnce(async (sql, args) => {
      const result = await execute(sql, args);
      await insertOtherOwnerProject("race", execute);
      return result;
    });

    expect(await post(project("race"))).toEqual({
      status: 404,
      body: { ok: false, error: "Project not found." },
    });
    expect(await projectOwnerAndName("race")).toEqual({
      user_id: "other-account",
      name: "Original",
    });
  });
});
