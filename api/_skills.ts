import { randomUUID } from "node:crypto";

import { z } from "zod";

import { errorStatus, isError } from "../src/lib/validation.js";
import { requestChunks } from "./_request-stream.js";
import { execute, row } from "./db.js";
import { isDev } from "./env.js";
import type { ApiRequest, ApiResponse } from "./projects.js";

type Authenticator = (req: ApiRequest) => Promise<{ userId: string; email: string | null }>;

const HOSTED_SKILL_LIMIT = 2;
const SKILL_CONTENT_LIMIT_BYTES = 512 * 1024;
const saveSkillSchema = z.object({
  action: z.literal("save"),
  skillId: z.string().min(1).optional(),
  version: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500),
  content: z.string().min(1),
});
const publishSkillSchema = z.object({
  action: z.union([z.literal("publish"), z.literal("unpublish")]),
  skillId: z.string().min(1),
  version: z.string().trim().min(1).max(32),
});
const skillMutationSchema = z.discriminatedUnion("action", [saveSkillSchema, publishSkillSchema]);
const skillRowSchema = z.object({
  skill_id: z.string(),
  version: z.string(),
  name: z.string(),
  description: z.string(),
  content: z.string(),
  created_at: z.number(),
  updated_at: z.number(),
  published_at: z.number().nullable(),
});

type SkillRow = z.infer<typeof skillRowSchema>;

function sendJson(res: ApiResponse, status: number, payload: unknown, isPublic = false) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", isPublic ? "public, max-age=60, stale-while-revalidate=300" : "no-store");
  res.end(JSON.stringify(payload));
}

async function readBody(req: ApiRequest) {
  if (Buffer.isBuffer(req.body)) {
    return Buffer.from(req.body);
  }
  if (typeof req.body === "string") {
    return Buffer.from(req.body);
  }
  if (req.body && typeof req.body === "object") {
    return Buffer.from(JSON.stringify(req.body));
  }
  const chunks: Array<Buffer> = [];
  for await (const chunk of requestChunks(req)) {
    chunks.push(Buffer.isBuffer(chunk) ? Buffer.from(chunk) : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function presentSkill(skill: SkillRow) {
  return {
    id: skill.skill_id,
    version: skill.version,
    name: skill.name,
    description: skill.description,
    content: skill.content,
    createdAt: skill.created_at,
    updatedAt: skill.updated_at,
    publishedAt: skill.published_at,
  };
}

function publisherDisplayName(email: string | null) {
  const localPart = email?.split("@")[0]?.trim();
  return localPart || "Archboard community member";
}

async function listSkills(userId: string | null) {
  const result = userId
    ? await execute(
        `SELECT skill_id, version, name, description, content, created_at, updated_at, published_at
         FROM user_skills WHERE user_id = ? ORDER BY updated_at DESC, name COLLATE NOCASE, version DESC`,
        [userId],
      )
    : await execute(
        `SELECT user_skills.skill_id, user_skills.version, user_skills.name, user_skills.description,
                user_skills.content, user_skills.created_at, user_skills.updated_at, user_skills.published_at,
                users.email AS publisher_email
         FROM user_skills LEFT JOIN users ON users.id = user_skills.user_id
         WHERE user_skills.published_at IS NOT NULL ORDER BY user_skills.published_at DESC, user_skills.name COLLATE NOCASE`,
      );
  return result.rows.map((value) => {
    if (userId) {
      return presentSkill(skillRowSchema.parse(value));
    }
    const publicSkill = z.object({ publisher_email: z.string().nullable() }).passthrough().parse(value);
    return {
      ...presentSkill(skillRowSchema.parse(value)),
      publisherName: publisherDisplayName(publicSkill.publisher_email),
    };
  });
}

async function saveSkill(userId: string, input: z.infer<typeof saveSkillSchema>) {
  if (Buffer.byteLength(input.content, "utf8") > SKILL_CONTENT_LIMIT_BYTES) {
    return { status: 413, payload: { ok: false, error: "Skill content exceeds the 512 KB limit." } };
  }

  const skillId = input.skillId ?? randomUUID();
  const existingSkill = row(
    z.object({ user_id: z.string() }),
    (await execute("SELECT user_id FROM user_skills WHERE skill_id = ? LIMIT 1", [skillId])).rows[0],
  );
  if (existingSkill && existingSkill.user_id !== userId) {
    return { status: 404, payload: { ok: false, error: "Skill not found." } };
  }

  const count =
    row(
      z.object({ count: z.number() }),
      (await execute("SELECT COUNT(DISTINCT skill_id) AS count FROM user_skills WHERE user_id = ?", [userId])).rows[0],
    )?.count ?? 0;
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

  const existingVersion = row(
    z.object({ created_at: z.number(), published_at: z.number().nullable() }),
    (
      await execute("SELECT created_at, published_at FROM user_skills WHERE skill_id = ? AND version = ?", [
        skillId,
        input.version,
      ])
    ).rows[0],
  );
  if (existingVersion?.published_at !== null && existingVersion !== undefined) {
    return { status: 409, payload: { ok: false, error: "Published versions are locked. Save as a new version." } };
  }

  const now = Date.now();
  await execute(
    `INSERT INTO user_skills(skill_id, version, user_id, name, description, content, created_at, updated_at, published_at)
     VALUES(?,?,?,?,?,?,?,?,NULL)
     ON CONFLICT(skill_id, version) DO UPDATE SET name=excluded.name, description=excluded.description,
       content=excluded.content, updated_at=excluded.updated_at
     WHERE user_skills.user_id = excluded.user_id AND user_skills.published_at IS NULL`,
    [
      skillId,
      input.version,
      userId,
      input.name,
      input.description,
      input.content,
      existingVersion?.created_at ?? now,
      now,
    ],
  );
  const saved = row(
    skillRowSchema,
    (
      await execute(
        `SELECT skill_id, version, name, description, content, created_at, updated_at, published_at
       FROM user_skills WHERE skill_id = ? AND version = ? AND user_id = ?`,
        [skillId, input.version, userId],
      )
    ).rows[0],
  );
  return saved
    ? { status: 200, payload: { ok: true, skill: presentSkill(saved), count: existingSkill ? count : count + 1 } }
    : { status: 409, payload: { ok: false, error: "This version could not be saved. Try a new version label." } };
}

async function setSkillPublished(userId: string, input: z.infer<typeof publishSkillSchema>) {
  const existing = row(
    z.object({ published_at: z.number().nullable() }),
    (
      await execute("SELECT published_at FROM user_skills WHERE skill_id = ? AND version = ? AND user_id = ?", [
        input.skillId,
        input.version,
        userId,
      ])
    ).rows[0],
  );
  if (!existing) {
    return { status: 404, payload: { ok: false, error: "Skill version not found." } };
  }
  if (input.action === "publish" && existing.published_at === null) {
    const publishedAt = Date.now();
    await execute("UPDATE user_skills SET published_at = NULL, updated_at = ? WHERE skill_id = ? AND user_id = ?", [
      publishedAt,
      input.skillId,
      userId,
    ]);
    await execute(
      "UPDATE user_skills SET published_at = ?, updated_at = ? WHERE skill_id = ? AND version = ? AND user_id = ?",
      [publishedAt, publishedAt, input.skillId, input.version, userId],
    );
  } else if (input.action === "unpublish" && existing.published_at !== null) {
    await execute(
      "UPDATE user_skills SET published_at = NULL, updated_at = ? WHERE skill_id = ? AND version = ? AND user_id = ?",
      [Date.now(), input.skillId, input.version, userId],
    );
  }
  return { status: 200, payload: { ok: true } };
}

export async function handleSkills(req: ApiRequest, res: ApiResponse, authenticate: Authenticator) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  const requestUrl = new URL(req.url ?? "/api/skills", "http://localhost");
  try {
    if (req.method === "GET") {
      const wantsMine = requestUrl.searchParams.get("mine") === "true";
      const auth = wantsMine ? await authenticate(req) : null;
      return sendJson(res, 200, { ok: true, skills: await listSkills(auth?.userId ?? null) }, !wantsMine);
    }

    if (isDev) {
      return sendJson(res, 403, { ok: false, error: "Publishing skills is disabled in local mode." });
    }
    const auth = await authenticate(req);

    if (req.method === "POST") {
      const raw = await readBody(req);
      if (raw.length > SKILL_CONTENT_LIMIT_BYTES + 16_000) {
        return sendJson(res, 413, { ok: false, error: "Skill payload is too large." });
      }
      const parsed = skillMutationSchema.parse(JSON.parse(raw.toString("utf8")));
      const result =
        parsed.action === "save" ? await saveSkill(auth.userId, parsed) : await setSkillPublished(auth.userId, parsed);
      return sendJson(res, result.status, result.payload);
    }

    if (req.method === "DELETE") {
      const skillId = requestUrl.searchParams.get("skillId") ?? "";
      const version = requestUrl.searchParams.get("version") ?? "";
      if (!skillId || !version) {
        return sendJson(res, 400, { ok: false, error: "Skill ID and version are required." });
      }
      const result = await execute("DELETE FROM user_skills WHERE skill_id = ? AND version = ? AND user_id = ?", [
        skillId,
        version,
        auth.userId,
      ]);
      return sendJson(res, result.rowsAffected ? 200 : 404, { ok: result.rowsAffected > 0 });
    }

    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  } catch (error) {
    const status = error instanceof SyntaxError ? 400 : errorStatus(error, 500);
    return sendJson(res, status, {
      ok: false,
      error: isError(error) ? error.message : "Skill storage failed.",
    });
  }
}
