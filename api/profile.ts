import { createHash } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { getOrCreateAuthToken } from "./auth-tokens.js";
import { execute, row } from "./db.js";
import { devProfileHash, devUserEmail, devUserId, isDev, workosApiBaseUrl, workosClientId } from "./env.js";
import { resolveWorkOSUserEmail } from "./workos-user.js";

type HeaderValue = string | string[] | undefined;
type ApiRequest = { method?: string; url?: string; headers: Record<string, HeaderValue> };
type ApiResponse = {
  statusCode: number;
  setHeader: (name: string, value: string) => void;
  end: (body?: string | Buffer) => void;
};

const FREE_PROJECT_LIMIT = 25;
const projectLimit = isDev ? Number.POSITIVE_INFINITY : FREE_PROJECT_LIMIT;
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

async function resolveEmail(userId: string, baseUrl: string) {
  const stored = row<{ email?: unknown }>((await execute("SELECT email FROM users WHERE id = ?", [userId])).rows[0]);
  const storedEmail = normalizedEmail(stored?.email);
  if (storedEmail) return storedEmail;

  return (await resolveWorkOSUserEmail(baseUrl, userId)) ?? "";
}

function normalizedEmail(value: unknown) {
  if (typeof value !== "string") return "";
  const email = value.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

function profileHashFor(email: string) {
  return createHash("md5").update(email).digest("hex");
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Archboard-Email");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== "GET" && req.method !== "POST" && req.method !== "DELETE")
    return sendJson(res, 405, { ok: false, error: "Method not allowed." });

  if (isDev) {
    const now = Date.now();
    await execute(
      `INSERT INTO users(id, email, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET email=excluded.email, updated_at=excluded.updated_at`,
      [devUserId, devUserEmail, now, now],
    );
    const authToken = await getOrCreateAuthToken(devUserId, devUserEmail);
    const countRow = row<{ count: number }>(
      (await execute("SELECT COUNT(*) AS count FROM projects WHERE user_id = ?", [devUserId])).rows[0],
    ) ?? { count: 0 };

    if (req.method === "POST") {
      return sendJson(res, 200, { ok: true, authToken });
    }
    if (req.method === "DELETE") {
      const result = await execute("DELETE FROM user_auth_tokens WHERE user_id = ?", [devUserId]);
      return sendJson(res, 200, { ok: true, deleted: result.rowsAffected > 0 });
    }
    return sendJson(res, 200, {
      ok: true,
      profile: {
        id: devUserId,
        name: "dev",
        email: devUserEmail,
        authToken,
        projectCount: countRow.count,
        projectLimit: projectLimit,
        profileUrl: `/${devProfileHash}`,
        profileApiUrl: `/${devProfileHash}/profile`,
      },
    });
  }

  const clientId = workosClientId;
  const baseUrl = workosApiBaseUrl;
  if (!clientId) return sendJson(res, 500, { ok: false, error: "WorkOS client is not configured." });
  const accessToken = (header(req, "authorization") ?? "").match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) return sendJson(res, 401, { ok: false, error: "Authentication required." });

  try {
    let jwksUrl = `${baseUrl}/sso/jwks/${clientId}`;
    try {
      const discovery = await fetch(`${baseUrl}/user_management/${clientId}/.well-known/openid-configuration`);
      if (discovery.ok) {
        const metadata = (await discovery.json()) as { issuer?: string; jwks_uri?: string };
        if (metadata.jwks_uri) jwksUrl = metadata.jwks_uri;
      }
    } catch {
      /* Fallback issuer/JWKS configuration is used. */
    }
    let verified: Awaited<ReturnType<typeof jwtVerify>>;
    try {
      verified = await jwtVerify(accessToken, createRemoteJWKSet(new URL(jwksUrl)));
    } catch (error) {
      const detail = error instanceof Error ? error.message : "invalid token";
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
    if (tokenClientId && tokenClientId !== clientId) {
      return sendJson(res, 401, { ok: false, error: "Access token was issued for a different WorkOS application." });
    }
    const userId = typeof verified.payload.sub === "string" ? verified.payload.sub : "";
    if (!userId) return sendJson(res, 401, { ok: false, error: "Access token has no subject." });

    const [pathname = ""] = (req.url ?? "").split("?");
    const requestUrl = new URL(req.url ?? "", "http://localhost");
    const routeHash =
      requestUrl.searchParams.get("profileHash") ?? pathname.match(/^\/([a-f0-9]{32})\/profile\/?$/)?.[1];
    if (!routeHash || !/^[a-f0-9]{32}$/.test(routeHash))
      return sendJson(res, 403, { ok: false, error: "A valid profile hash is required." });

    const existingToken = row<{ token?: unknown }>(
      (await execute("SELECT token FROM user_auth_tokens WHERE user_id = ?", [userId])).rows[0],
    );
    const authToken = typeof existingToken?.token === "string" && existingToken.token ? existingToken.token : null;

    const storedRow = row<{ email?: unknown }>(
      (await execute("SELECT email FROM users WHERE id = ?", [userId])).rows[0],
    );
    const storedEmail = normalizedEmail(storedRow?.email);
    const sessionEmail = normalizedEmail(header(req, "x-archboard-email"));
    const sessionEmailMatchesRoute = sessionEmail !== "" && profileHashFor(sessionEmail) === routeHash;
    if (storedEmail && profileHashFor(storedEmail) !== routeHash) {
      return sendJson(res, 403, { ok: false, error: "Profile hash does not belong to the authenticated user." });
    }
    if (sessionEmail && !sessionEmailMatchesRoute) {
      return sendJson(res, 403, { ok: false, error: "Session email does not match the profile hash." });
    }

    if (req.method === "POST") {
      let email = storedEmail;
      let workosEmail = "";
      if (!email) {
        workosEmail = await resolveEmail(userId, baseUrl);
        if (workosEmail && profileHashFor(workosEmail) === routeHash) email = workosEmail;
      }
      if (!email) {
        return sendJson(res, 422, {
          ok: false,
          error: "Could not determine a valid email for this profile. Sign in again.",
        });
      }
      if (!storedEmail && workosEmail === email) {
        await execute(
          `INSERT INTO users(id, email, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET email=excluded.email, updated_at=excluded.updated_at`,
          [userId, email, Date.now(), Date.now()],
        );
      }
      const createdToken = await getOrCreateAuthToken(userId, email);
      return sendJson(res, 200, { ok: true, authToken: createdToken });
    }

    if (req.method === "DELETE") {
      const result = await execute("DELETE FROM user_auth_tokens WHERE user_id = ?", [userId]);
      return sendJson(res, 200, { ok: true, deleted: result.rowsAffected > 0 });
    }

    const countRow = row<{ count: number }>(
      (await execute("SELECT COUNT(*) AS count FROM projects WHERE user_id = ?", [userId])).rows[0],
    ) ?? { count: 0 };
    let workosEmail = "";
    if (!storedEmail) {
      workosEmail = await resolveEmail(userId, baseUrl);
      if (workosEmail && profileHashFor(workosEmail) !== routeHash) {
        return sendJson(res, 403, { ok: false, error: "Profile hash does not belong to the authenticated user." });
      }
    }
    let profileEmail = storedEmail;
    if (workosEmail) profileEmail = workosEmail;
    if (workosEmail) {
      await execute(
        `INSERT INTO users(id, email, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET email=excluded.email, updated_at=excluded.updated_at`,
        [userId, profileEmail, Date.now(), Date.now()],
      );
    }
    return sendJson(res, 200, {
      ok: true,
      profile: {
        id: userId,
        name: profileEmail ? profileEmail.split("@")[0] : "",
        email: profileEmail,
        authToken,
        projectCount: countRow.count,
        projectLimit: projectLimit,
        profileUrl: `/${routeHash}`,
        profileApiUrl: `/${routeHash}/profile`,
      },
    });
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    return sendJson(res, status, {
      ok: false,
      error: error instanceof Error ? error.message : "Authentication failed.",
    });
  }
}
