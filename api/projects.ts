import { createRemoteJWKSet, jwtVerify } from "jose";
import { z } from "zod";

import { discoverySchema, errorStatus, isError, isRecord, metadataSchema } from "../src/lib/validation.js";
import type { RequestStream } from "./_request-stream.js";
import { requestChunks } from "./_request-stream.js";
import { handleSkills } from "./_skills.js";
import { execute, row, rows } from "./db.js";
import { devUserEmail, devUserId, isDev, workosApiBaseUrl, workosClientId } from "./env.js";
import { resolveWorkOSUserEmail } from "./workos-user.js";

type HeaderValue = string | Array<string> | undefined;
export type ApiRequest = RequestStream & {
  method?: string | undefined;
  url?: string | undefined;
  headers: Record<string, HeaderValue>;
  body?: unknown;
};
export type ApiResponse = {
  statusCode: number;
  setHeader: (name: string, value: string) => void;
  end: (body?: string | Buffer) => void;
};

type ProjectRow = {
  id: string;
  name: string;
  created_at: number;
  updated_at: number;
  presentation: number;
  node_count: number;
  compression_data: string;
  compression_original_size: number;
  workspace_id: string | null;
};

type ProjectRecord = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  presentation?: boolean;
  nodeCount: number;
  compression: { codec: "deflate"; data: string; originalSize: number };
  workspaceId?: string | null;
};

const FREE_PROJECT_LIMIT = 25;
const projectLimit = isDev ? Number.POSITIVE_INFINITY : FREE_PROJECT_LIMIT;
const PROJECT_NOT_FOUND = { ok: false, error: "Project not found." };
let jwksCache: {
  clientId: string;
  baseUrl: string;
  issuer: string;
  jwks: ReturnType<typeof createRemoteJWKSet>;
} | null = null;

function workosConfig() {
  return { clientId: workosClientId, baseUrl: workosApiBaseUrl };
}

async function workosJwks() {
  const { clientId, baseUrl } = workosConfig();
  if (!clientId) {
    return null;
  }
  if (!jwksCache || jwksCache.clientId !== clientId || jwksCache.baseUrl !== baseUrl) {
    let issuer = `${baseUrl}/`;
    let jwksUrl = `${baseUrl}/sso/jwks/${clientId}`;
    try {
      const discovery = await fetch(`${baseUrl}/user_management/${clientId}/.well-known/openid-configuration`);
      if (discovery.ok) {
        const metadata = discoverySchema.parse(await discovery.json());
        if (metadata.issuer) {
          issuer = metadata.issuer;
        }
        if (metadata.jwks_uri) {
          jwksUrl = metadata.jwks_uri;
        }
      }
    } catch {
      /* Fallback to the environment API origin and legacy JWKS URL. */
    }
    jwksCache = { clientId, baseUrl, issuer, jwks: createRemoteJWKSet(new URL(jwksUrl)) };
  }
  return { clientId, baseUrl, issuer: jwksCache.issuer, jwks: jwksCache.jwks };
}

function header(req: ApiRequest, name: string) {
  const value = req.headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

function sendJson(res: ApiResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

async function readBody(req: ApiRequest): Promise<Buffer> {
  if (Buffer.isBuffer(req.body)) {
    return req.body;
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

export async function authenticate(req: ApiRequest) {
  const config = await workosJwks();
  if (!config) {
    throw Object.assign(new Error("WorkOS client is not configured."), { status: 500 });
  }
  const accessToken = (header(req, "authorization") ?? "").match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) {
    throw Object.assign(new Error("Authentication required: missing Bearer access token."), { status: 401 });
  }
  let verified: Awaited<ReturnType<typeof jwtVerify>>;
  try {
    verified = await jwtVerify(accessToken, config.jwks);
  } catch (error) {
    const detail = isError(error) ? error.message : "invalid token";
    throw Object.assign(new Error(`Authentication failed: ${detail}`), { status: 401 });
  }
  const tokenAudience = Array.isArray(verified.payload.aud)
    ? verified.payload.aud.find((value): value is string => typeof value === "string")
    : typeof verified.payload.aud === "string"
      ? verified.payload.aud
      : "";
  const tokenClientId =
    typeof verified.payload.client_id === "string"
      ? verified.payload.client_id
      : typeof verified.payload.azp === "string"
        ? verified.payload.azp
        : tokenAudience;
  if (tokenClientId && tokenClientId !== config.clientId) {
    throw Object.assign(
      new Error(
        `Access token was issued for WorkOS client ${tokenClientId}, not configured client ${config.clientId}.`,
      ),
      { status: 401 },
    );
  }
  const userId = typeof verified.payload.sub === "string" ? verified.payload.sub : "";
  if (!userId) {
    throw Object.assign(new Error("Access token has no subject."), { status: 401 });
  }
  let email = typeof verified.payload.email === "string" ? verified.payload.email : null;
  if (!email) {
    email = await resolveWorkOSUserEmail(config.baseUrl, userId);
  }
  const now = Date.now();
  await execute(
    `INSERT INTO users(id, email, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET email=COALESCE(excluded.email, users.email), updated_at=excluded.updated_at`,
    [userId, email, now, now],
  );
  return { userId, email };
}

function rowToProject(row: ProjectRow): ProjectRecord {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    presentation: row.presentation === 1,
    nodeCount: row.node_count,
    compression: { codec: "deflate", data: row.compression_data, originalSize: row.compression_original_size },
    workspaceId: row.workspace_id ?? null,
  };
}

async function listProjects(userId: string) {
  const result = await execute(`SELECT * FROM projects WHERE user_id = ? ORDER BY updated_at DESC`, [userId]);
  return rows(
    z.object({
      id: z.string(),
      name: z.string(),
      created_at: z.number(),
      updated_at: z.number(),
      presentation: z.number(),
      node_count: z.number(),
      compression_data: z.string(),
      compression_original_size: z.number(),
      workspace_id: z.union([z.string(), z.null()]),
    }),
    result.rows,
  ).map(rowToProject);
}

function validateProject(value: unknown): ProjectRecord {
  if (!isRecord(value)) {
    throw new Error("Project body is required.");
  }
  const source = value;
  const compression = source.compression;
  if (
    typeof source.id !== "string" ||
    !source.id ||
    typeof source.name !== "string" ||
    typeof source.createdAt !== "number" ||
    typeof source.updatedAt !== "number"
  ) {
    throw new Error("Invalid project metadata.");
  }
  if (
    typeof source.nodeCount !== "number" ||
    !isRecord(compression) ||
    compression.codec !== "deflate" ||
    typeof compression.data !== "string" ||
    typeof compression.originalSize !== "number"
  ) {
    throw new Error("Project compression data is invalid.");
  }
  if (Buffer.byteLength(compression.data, "utf8") > 5 * 1024 * 1024) {
    throw new Error("Compressed project exceeds 5 MB.");
  }
  return {
    id: source.id,
    name: source.name.slice(0, 160),
    createdAt: source.createdAt,
    updatedAt: source.updatedAt,
    presentation: typeof source.presentation === "boolean" ? source.presentation : false,
    nodeCount: source.nodeCount,
    compression: { codec: "deflate", data: compression.data, originalSize: compression.originalSize },
    workspaceId: typeof source.workspaceId === "string" ? source.workspaceId : null,
  };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const requestUrl = new URL(req.url ?? "/api/projects", "http://localhost");
  if (requestUrl.pathname === "/api/skills" || requestUrl.searchParams.get("resource") === "skills") {
    return handleSkills(req, res, authenticate);
  }

  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  let auth: Awaited<ReturnType<typeof authenticate>>;
  if (isDev) {
    auth = { userId: devUserId, email: devUserEmail };
  } else {
    try {
      auth = await authenticate(req);
    } catch (error) {
      const status = errorStatus(error, 500);
      return sendJson(res, status, {
        ok: false,
        error: isError(error) ? error.message : "Authentication failed.",
      });
    }
  }

  try {
    const [pathname = ""] = (req.url ?? "").split("?");
    const profileMatch = pathname.match(/^\/([a-f0-9]{32})\/profile\/?$/);
    if (profileMatch && req.method === "GET") {
      const hash = profileMatch[1];
      const crypto = await import("node:crypto");
      const email = auth.email?.trim().toLowerCase() ?? "";
      if (!email || crypto.createHash("md5").update(email).digest("hex") !== hash) {
        return sendJson(res, 403, { ok: false, error: "Profile hash does not belong to the authenticated user." });
      }
      const countRow = row(
        z.object({ count: z.number() }),
        (await execute("SELECT COUNT(*) AS count FROM projects WHERE user_id = ?", [auth.userId])).rows[0],
      ) ?? { count: 0 };
      return sendJson(res, 200, {
        ok: true,
        profile: {
          id: auth.userId,
          name: email.split("@")[0],
          email,
          projectCount: countRow.count,
          projectLimit,
          profileUrl: `/${hash}`,
          profileApiUrl: `/${hash}/profile`,
        },
      });
    }
    if (req.method === "GET") {
      const countRow = row(
        z.object({ count: z.number() }),
        (await execute("SELECT COUNT(*) AS count FROM projects WHERE user_id = ?", [auth.userId])).rows[0],
      ) ?? { count: 0 };
      return sendJson(res, 200, {
        ok: true,
        limit: projectLimit,
        count: countRow.count,
        projects: await listProjects(auth.userId),
      });
    }

    if (req.method === "POST") {
      const raw = await readBody(req);
      if (raw.length > 6 * 1024 * 1024) {
        return sendJson(res, 413, { ok: false, error: "Project payload is too large." });
      }
      const project = validateProject(JSON.parse(raw.toString("utf8")));
      const existing = (await execute("SELECT user_id FROM projects WHERE id = ?", [project.id])).rows[0];
      if (existing && existing.user_id !== auth.userId) {
        return sendJson(res, 404, PROJECT_NOT_FOUND);
      }
      const countRow = row(
        z.object({ count: z.number() }),
        (await execute("SELECT COUNT(*) AS count FROM projects WHERE user_id = ?", [auth.userId])).rows[0],
      ) ?? { count: 0 };
      const count = countRow.count;
      if (!existing && count >= projectLimit) {
        return sendJson(res, 403, {
          ok: false,
          error: `Free accounts are limited to ${FREE_PROJECT_LIMIT} projects.`,
          limit: projectLimit,
          count,
        });
      }
      const saved = await execute(
        `INSERT INTO projects(id,user_id,name,created_at,updated_at,presentation,node_count,compression_codec,compression_data,compression_original_size,workspace_id)
        VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,updated_at=excluded.updated_at,presentation=excluded.presentation,node_count=excluded.node_count,
         compression_codec=excluded.compression_codec,compression_data=excluded.compression_data,compression_original_size=excluded.compression_original_size,workspace_id=excluded.workspace_id
        WHERE projects.user_id = excluded.user_id AND projects.updated_at <= excluded.updated_at`,
        [
          project.id,
          auth.userId,
          project.name,
          project.createdAt,
          project.updatedAt,
          project.presentation ? 1 : 0,
          project.nodeCount,
          project.compression.codec,
          project.compression.data,
          project.compression.originalSize,
          project.workspaceId ?? null,
        ],
      );
      if (saved.rowsAffected === 0) {
        const current = (await execute("SELECT user_id FROM projects WHERE id = ?", [project.id])).rows[0];
        if (current?.user_id === auth.userId) {
          return sendJson(res, 409, {
            ok: false,
            error: "A newer project revision is already saved. Reload before saving.",
          });
        }
        return sendJson(res, 404, PROJECT_NOT_FOUND);
      }
      return sendJson(res, 200, { ok: true, project });
    }

    if (req.method === "DELETE") {
      const raw = await readBody(req);
      const value = raw.length ? metadataSchema.parse(JSON.parse(raw.toString("utf8"))) : {};
      const ids = Array.isArray(value.ids) ? value.ids.filter((id): id is string => typeof id === "string") : [];
      if (!ids.length) {
        return sendJson(res, 400, { ok: false, error: "Project ids are required." });
      }
      for (const id of ids) {
        await execute("DELETE FROM projects WHERE id = ? AND user_id = ?", [id, auth.userId]);
      }
      return sendJson(res, 200, { ok: true, deleted: ids.length });
    }

    return sendJson(res, 405, { ok: false, error: "Method not allowed." });
  } catch (error) {
    return sendJson(res, error instanceof SyntaxError ? 400 : 500, {
      ok: false,
      error: isError(error) ? error.message : "Project storage failed.",
    });
  }
}
