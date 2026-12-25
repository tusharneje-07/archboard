import { randomUUID } from "node:crypto";

import { and, countDistinct, desc, eq, isNotNull, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { query } from "./_db.js";
import { isDev } from "./_env.js";
import type { ApiRequest, ApiResponse } from "./_request-stream.js";
import { readBody, badRequest } from "./_request-stream.js";
import { userSkills, users } from "./_schema.js";
type Authenticator = (req: ApiRequest) => Effect.Effect<{ userId: string; email: string | null }, Error>;
const HOSTED_SKILL_LIMIT = 2;
const SKILL_CONTENT_LIMIT_BYTES = 512 * 1024;
const saveSkillSchema = Schema.Struct({
  action: Schema.Literal("save"),
  skillId: Schema.optional(Schema.NonEmptyString),
  version: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(32)),
  name: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
  description: Schema.Trim.check(Schema.isMaxLength(500)),
  content: Schema.NonEmptyString,
});
const publishSkillSchema = Schema.Struct({
  action: Schema.Literals(["publish", "unpublish"]),
  skillId: Schema.NonEmptyString,
  version: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(32)),
});
const skillMutationSchema = Schema.Union([saveSkillSchema, publishSkillSchema]);
type SkillRow = typeof userSkills.$inferSelect;

function sendJson(res: ApiResponse, status: number, payload: unknown, isPublic = false) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", isPublic ? "public, max-age=60, stale-while-revalidate=300" : "no-store");
  res.end(JSON.stringify(payload));
}

function presentSkill(skill: SkillRow) {
  return {
    id: skill.skillId,
    version: skill.version,
    name: skill.name,
    description: skill.description,
    content: skill.content,
    createdAt: skill.createdAt,
    updatedAt: skill.updatedAt,
    publishedAt: skill.publishedAt,
  };
}

function publisherDisplayName(email: string | null) {
  const localPart = email?.split("@")[0]?.trim();
  return localPart || "Archboard community member";
}

function listSkills(userId: string | null) {
  return Effect.gen(function* () {
    if (userId) {
      const skills = yield* query(
        (db) =>
          db
            .select()
            .from(userSkills)
            .where(eq(userSkills.userId, userId))
            .orderBy(desc(userSkills.updatedAt), sql`${userSkills.name} COLLATE NOCASE`, desc(userSkills.version)),
        "skills.listOwned",
      );
      return skills.map(presentSkill);
    }
    const publicSkills = yield* query(
      (db) =>
        db
          .select({
            skillId: userSkills.skillId,
            version: userSkills.version,
            userId: userSkills.userId,
            name: userSkills.name,
            description: userSkills.description,
            content: userSkills.content,
            createdAt: userSkills.createdAt,
            updatedAt: userSkills.updatedAt,
            publishedAt: userSkills.publishedAt,
            publisherEmail: users.email,
          })
          .from(userSkills)
          .leftJoin(users, eq(users.id, userSkills.userId))
          .where(isNotNull(userSkills.publishedAt))
          .orderBy(desc(userSkills.publishedAt), sql`${userSkills.name} COLLATE NOCASE`),
      "skills.listPublic",
    );
    return publicSkills.map((skill) => ({
      ...presentSkill(skill),
      publisherName: publisherDisplayName(skill.publisherEmail),
    }));
  }).pipe(Effect.withSpan("skills.listSkills"));
}

function saveSkill(userId: string, input: typeof saveSkillSchema.Type) {
  return Effect.gen(function* () {
    if (Buffer.byteLength(input.content, "utf8") > SKILL_CONTENT_LIMIT_BYTES) {
      return { status: 413, payload: { ok: false, error: "Skill content exceeds the 512 KB limit." } };
    }

    const skillId = input.skillId ?? randomUUID();
    const existingSkill = (yield* query(
      (db) => db.select({ userId: userSkills.userId }).from(userSkills).where(eq(userSkills.skillId, skillId)).limit(1),
      "skills.findOwner",
    ))[0];
    if (existingSkill && existingSkill.userId !== userId) {
      return { status: 404, payload: { ok: false, error: "Skill not found." } };
    }

    const countResult = yield* query(
      (db) =>
        db
          .select({ count: countDistinct(userSkills.skillId) })
          .from(userSkills)
          .where(eq(userSkills.userId, userId)),
      "skills.countOwned",
    );
    const count = countResult[0]?.count ?? 0;
    if (!existingSkill && count >= HOSTED_SKILL_LIMIT) {
      return {
        status: 403,
        payload: {
          ok: false,
          error: `Hosted accounts can save up to ${HOSTED_SKILL_LIMIT} skills. Delete a skill to make room.`,
          limit: HOSTED_SKILL_LIMIT,
          count,
        },
      };
    }

    const existingVersion = (yield* query(
      (db) =>
        db
          .select({ createdAt: userSkills.createdAt, publishedAt: userSkills.publishedAt })
          .from(userSkills)
          .where(and(eq(userSkills.skillId, skillId), eq(userSkills.version, input.version)))
          .limit(1),
      "skills.findVersion",
    ))[0];
    if (existingVersion?.publishedAt !== null && existingVersion !== undefined) {
      return { status: 409, payload: { ok: false, error: "Published versions are locked. Save as a new version." } };
    }

    const now = Date.now();
    yield* query(
      (db) =>
        db
          .insert(userSkills)
          .values({
            skillId,
            version: input.version,
            userId,
            name: input.name,
            description: input.description,
            content: input.content,
            createdAt: existingVersion?.createdAt ?? now,
            updatedAt: now,
            publishedAt: null,
          })
          .onConflictDoUpdate({
            target: [userSkills.skillId, userSkills.version],
            set: { name: input.name, description: input.description, content: input.content, updatedAt: now },
            setWhere: sql`${userSkills.userId} = ${userId} AND ${userSkills.publishedAt} IS NULL`,
          }),
      "skills.save",
    );
    const saved = (yield* query(
      (db) =>
        db
          .select()
          .from(userSkills)
          .where(
            and(eq(userSkills.skillId, skillId), eq(userSkills.version, input.version), eq(userSkills.userId, userId)),
          )
          .limit(1),
      "skills.findSaved",
    ))[0];
    return saved
      ? { status: 200, payload: { ok: true, skill: presentSkill(saved), count: existingSkill ? count : count + 1 } }
      : { status: 409, payload: { ok: false, error: "This version could not be saved. Try a new version label." } };
  }).pipe(Effect.withSpan("skills.saveSkill"));
}

function setSkillPublished(userId: string, input: typeof publishSkillSchema.Type) {
  return Effect.gen(function* () {
    const existing = (yield* query(
      (db) =>
        db
          .select({ publishedAt: userSkills.publishedAt })
          .from(userSkills)
          .where(
            and(
              eq(userSkills.skillId, input.skillId),
              eq(userSkills.version, input.version),
              eq(userSkills.userId, userId),
            ),
          )
          .limit(1),
      "skills.findPublishedVersion",
    ))[0];
    if (!existing) {
      return { status: 404, payload: { ok: false, error: "Skill version not found." } };
    }
    if (input.action === "publish" && existing.publishedAt === null) {
      const publishedAt = Date.now();
      yield* query(
        (db) =>
          db
            .update(userSkills)
            .set({ publishedAt: null, updatedAt: publishedAt })
            .where(and(eq(userSkills.skillId, input.skillId), eq(userSkills.userId, userId))),
        "skills.unpublishPreviousVersion",
      );
      yield* query(
        (db) =>
          db
            .update(userSkills)
            .set({ publishedAt, updatedAt: publishedAt })
            .where(
              and(
                eq(userSkills.skillId, input.skillId),
                eq(userSkills.version, input.version),
                eq(userSkills.userId, userId),
              ),
            ),
        "skills.publishVersion",
      );
    } else if (input.action === "unpublish" && existing.publishedAt !== null) {
      yield* query(
        (db) =>
          db
            .update(userSkills)
            .set({ publishedAt: null, updatedAt: Date.now() })
            .where(
              and(
                eq(userSkills.skillId, input.skillId),
                eq(userSkills.version, input.version),
                eq(userSkills.userId, userId),
              ),
            ),
        "skills.unpublishVersion",
      );
    }
    return { status: 200, payload: { ok: true } };
  }).pipe(Effect.withSpan("skills.setSkillPublished"));
}

export function handleSkills(req: ApiRequest, res: ApiResponse, authenticate: Authenticator) {
  return Effect.gen(function* () {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.end();
      return;
    }

    const requestUrl = new URL(req.url ?? "/api/skills", "http://localhost");
    if (req.method === "GET") {
      const wantsMine = requestUrl.searchParams.get("mine") === "true";
      const auth = wantsMine ? yield* authenticate(req) : null;
      return sendJson(res, 200, { ok: true, skills: yield* listSkills(auth?.userId ?? null) }, !wantsMine);
    }

    if (isDev) {
      return sendJson(res, 403, { ok: false, error: "Publishing skills is disabled in local mode." });
    }
    const auth = yield* authenticate(req);

    if (req.method === "POST") {
      const raw = yield* readBody(req);
      if (raw.length > SKILL_CONTENT_LIMIT_BYTES + 16_000) {
        return sendJson(res, 413, { ok: false, error: "Skill payload is too large." });
      }
      const parsed = yield* Effect.try({
        try: () => Schema.decodeUnknownSync(skillMutationSchema)(JSON.parse(raw.toString("utf8"))),
        catch: badRequest,
      });
      const result =
        parsed.action === "save"
          ? yield* saveSkill(auth.userId, parsed)
          : yield* setSkillPublished(auth.userId, parsed);
      return sendJson(res, result.status, result.payload);
    }

    if (req.method === "DELETE") {
      const skillId = requestUrl.searchParams.get("skillId") ?? "";
      const version = requestUrl.searchParams.get("version") ?? "";
      if (!skillId || !version) {
        return sendJson(res, 400, { ok: false, error: "Skill ID and version are required." });
      }
      const deleted = yield* query(
        (db) =>
          db
            .delete(userSkills)
            .where(
              and(eq(userSkills.skillId, skillId), eq(userSkills.version, version), eq(userSkills.userId, auth.userId)),
            )
            .returning({ skillId: userSkills.skillId }),
        "skills.delete",
      );
      return sendJson(res, deleted.length ? 200 : 404, { ok: deleted.length > 0 });
    }

    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  }).pipe(Effect.withSpan("skills.handleSkills"));
}
