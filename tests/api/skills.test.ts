import { Effect, Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { query } from "../../api/_db.js";
import { userSkills, users } from "../../api/_schema.js";
import { handleSkills } from "../../api/_skills.js";
import { skillVersionSchema } from "../../src/features/skills/skills.model";

vi.mock("../../api/_env.js", () => ({ isDev: true, devUserId: "dev", devUserEmail: "dev@example.test" }));
vi.stubEnv("ARCHBOARD_DEV_DB_PATH", ":memory:");

beforeEach(() =>
  Effect.runPromise(
    Effect.gen(function* () {
      yield* query((db) => db.delete(userSkills), "tests.deleteSkills");
      yield* query((db) => db.delete(users), "tests.deleteUsers");
      yield* query(
        (db) =>
          db.insert(users).values([
            { id: "alice", email: "alice@example.test", createdAt: 1, updatedAt: 1 },
            { id: "anonymous", email: null, createdAt: 1, updatedAt: 1 },
          ]),
        "tests.insertUsers",
      );
      for (const [id, owner, published] of [
        ["public", "alice", 2],
        ["draft", "alice", null],
        ["unnamed", "anonymous", 1],
      ] as const) {
        yield* query(
          (db) =>
            db.insert(userSkills).values({
              skillId: id,
              version: "1",
              userId: owner,
              name: id,
              description: "",
              content: "Guidance",
              createdAt: 1,
              updatedAt: 1,
              publishedAt: published,
            }),
          "tests.insertSkill",
        );
      }
    }),
  ),
);

async function list(url: string) {
  const auth = vi.fn(() => Effect.succeed({ userId: "alice", email: "alice@example.test" }));
  const response = { statusCode: 0, setHeader: vi.fn(), end: vi.fn<(body?: string | Buffer) => void>() };
  await Effect.runPromise(handleSkills({ method: "GET", url, headers: {} }, response, auth));
  const payload: unknown = JSON.parse(response.end.mock.calls[0]?.[0]?.toString() ?? "null");
  return {
    response,
    auth,
    body: Schema.decodeUnknownSync(
      Schema.Struct({ ok: Schema.Literal(true), skills: Schema.mutable(Schema.Array(skillVersionSchema)) }),
    )(payload),
  };
}

describe("skill library listings", () => {
  it("includes publisher names for public skills and excludes unpublished drafts", async () => {
    const { response, auth, body } = await list("/api/skills");
    expect(response.statusCode).toBe(200);
    expect(auth).not.toHaveBeenCalled();
    expect(body.skills).toEqual([
      expect.objectContaining({ id: "public", publisherName: "alice" }),
      expect.objectContaining({ id: "unnamed", publisherName: "Archboard community member" }),
    ]);
    expect(JSON.stringify(body)).not.toContain("alice@example.test");
  });

  it("keeps owned drafts in the authenticated listing without including other owners", async () => {
    const { auth, body } = await list("/api/skills?mine=true");
    expect(auth).toHaveBeenCalledOnce();
    expect(body.skills).toHaveLength(2);
    expect(body.skills).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "public" }),
        expect.objectContaining({ id: "draft", publishedAt: null }),
      ]),
    );
  });
});
