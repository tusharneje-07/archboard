import { createHash } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { execute, row, rows } from "./db.js";
import { devProfileHash, devUserEmail, devUserId, isDev, workosApiBaseUrl, workosClientId } from "./env.js";
import { resolveWorkOSUserEmail } from "./workos-user.js";

type HeaderValue = string | string[] | undefined;
type ApiRequest = { method?: string; url?: string; headers: Record<string, HeaderValue>; body?: unknown };
type ApiResponse = {
  statusCode: number;
  setHeader: (name: string, value: string) => void;
  end: (body?: string | Buffer) => void;
};
type ShareFormat = "png" | "svg";
function header(req: ApiRequest, name: string) {
  const value = req.headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}
function json(res: ApiResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}
async function body(req: ApiRequest) {
  if (Buffer.isBuffer(req.body)) return req.body.toString("utf8");
  if (typeof req.body === "string") return req.body;
  if (req.body && typeof req.body === "object") return JSON.stringify(req.body);
  const chunks: Buffer[] = [];
  for await (const chunk of req as unknown as AsyncIterable<Buffer | string>) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}
function env() {
  return {
    clientId: workosClientId,
    baseUrl: workosApiBaseUrl,
  };
}
let jwks: { id: string; baseUrl: string; issuer: string; keys: ReturnType<typeof createRemoteJWKSet> } | null = null;
async function authenticate(req: ApiRequest) {
  const config = env();
  if (!config.clientId) throw Object.assign(new Error("WorkOS client is not configured."), { status: 500 });
  if (!jwks || jwks.id !== config.clientId || jwks.baseUrl !== config.baseUrl) {
    let issuer = `${config.baseUrl}/`,
      url = `${config.baseUrl}/sso/jwks/${config.clientId}`;
    try {
      const response = await fetch(
        `${config.baseUrl}/user_management/${config.clientId}/.well-known/openid-configuration`,
      );
      if (response.ok) {
        const metadata = (await response.json()) as { issuer?: string; jwks_uri?: string };
        issuer = metadata.issuer ?? issuer;
        url = metadata.jwks_uri ?? url;
      }
    } catch {
      /* fallback */
    }
    jwks = { id: config.clientId, baseUrl: config.baseUrl, issuer, keys: createRemoteJWKSet(new URL(url)) };
  }
  const token = (header(req, "authorization") ?? "").match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) throw Object.assign(new Error("Authentication required."), { status: 401 });
  const verified = await jwtVerify(token, jwks.keys);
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
    throw Object.assign(new Error("Access token was issued for a different WorkOS application."), { status: 401 });
  }
  const userId = typeof verified.payload.sub === "string" ? verified.payload.sub : "";
  if (!userId) throw Object.assign(new Error("Access token has no subject."), { status: 401 });
  let email = typeof verified.payload.email === "string" ? verified.payload.email.trim().toLowerCase() : "";
  if (!email) email = (await resolveWorkOSUserEmail(config.baseUrl, userId)) ?? "";
  const now = Date.now();
  await execute(
    "INSERT INTO users(id,email,created_at,updated_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET email=COALESCE(excluded.email,users.email),updated_at=excluded.updated_at",
    [userId, email || null, now, now],
  );
  return { userId, email, profileHash: createHash("md5").update(email).digest("hex") };
}
function normalizeSvgArtifact(value: string) {
  let svg = value;
  const dataUri = value.match(/^data:([^,]*),([\s\S]*)$/i);
  if (dataUri) {
    const [, header, payload] = dataUri;
    if (header === undefined || payload === undefined) throw new Error("Invalid SVG artifact.");
    const metadata = header.split(";").map((part) => part.trim().toLowerCase());
    if (metadata[0] !== "image/svg+xml") throw new Error("Invalid SVG artifact.");
    if (metadata.includes("base64")) {
      const encodedPayload = decodeURIComponent(payload);
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(encodedPayload) || encodedPayload.length % 4 === 1)
        throw new Error("Invalid SVG artifact.");
      svg = Buffer.from(encodedPayload, "base64").toString("utf8");
    } else {
      svg = decodeURIComponent(payload);
    }
  } else {
    // Legacy rows sometimes contain a URI-encoded SVG without its data URI.
    // Only attempt this once, and only when the value does not already expose
    // an SVG root.
    const withoutBom = value.replace(/^\uFEFF/, "");
    if (!/<svg(?:\s|>)/i.test(withoutBom) && /%[0-9a-f]{2}/i.test(value)) {
      try {
        svg = decodeURIComponent(value);
      } catch {
        /* validate the original below */
      }
    }
  }

  const withoutBom = svg.replace(/^\uFEFF/, "");
  const svgRoot = withoutBom.search(/<svg(?:\s|>)/i);
  if (svgRoot < 0) throw new Error("Invalid SVG artifact.");
  const xmlDeclaration = withoutBom.search(/<\?xml\b/i);
  const start = xmlDeclaration >= 0 && xmlDeclaration < svgRoot ? xmlDeclaration : svgRoot;
  const normalized = withoutBom.slice(start);
  if (!/^<(?:(?:\?xml)\b|svg(?:\s|>))/i.test(normalized) || !/<svg(?:\s|>)/i.test(normalized)) {
    throw new Error("Invalid SVG artifact.");
  }
  if (Buffer.byteLength(normalized, "utf8") > 10 * 1024 * 1024) throw new Error("Shared artifact exceeds 10 MB.");
  return normalized;
}
function parseArtifact(format: ShareFormat, data: string) {
  if (format === "png") {
    const match = data.match(/^data:([^,]*),([\s\S]*)$/i);
    const [, header, payload] = match ?? [];
    if (header === undefined || payload === undefined) throw new Error("Invalid PNG artifact.");
    const metadata = header.toLowerCase();
    if (metadata !== "image/png;base64" || !/^[A-Za-z0-9+/=]+$/.test(payload)) throw new Error("Invalid PNG artifact.");
    if (Buffer.byteLength(payload, "utf8") > 10 * 1024 * 1024) throw new Error("Shared artifact exceeds 10 MB.");
    return payload;
  }
  const normalized = normalizeSvgArtifact(data);
  return normalized;
}
function publicUrl(hash: string, format: ShareFormat, projectId: string) {
  return `/${hash}/live/img/${format}/${encodeURIComponent(projectId)}.${format}`;
}
export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }
  const requestUrl = new URL(req.url ?? "/", "http://localhost");
  const path = requestUrl.pathname;
  const originalMatch = path.match(/^\/([a-f0-9]{32})\/live\/img\/(svg|png)\/([^/]+)\.(svg|png)\/?$/);
  const [, originalHash, originalFormat, originalFilename] = originalMatch ?? [];
  const rewrittenHash = requestUrl.searchParams.get("profileHash");
  const rewrittenFormat = requestUrl.searchParams.get("format");
  const rewrittenFilename = requestUrl.searchParams.get("filename");
  const [, rewrittenName, rewrittenExtension] = rewrittenFilename?.match(/^(.+)\.(svg|png)$/) ?? [];
  const rewrittenPublicMatch =
    rewrittenHash &&
    rewrittenName &&
    (rewrittenFormat === "png" || rewrittenFormat === "svg") &&
    rewrittenFormat === rewrittenExtension &&
    /^[a-f0-9]{32}$/.test(rewrittenHash)
      ? { hash: rewrittenHash, format: rewrittenFormat, filename: rewrittenName }
      : null;
  const publicMatch =
    originalHash && originalFilename && (originalFormat === "png" || originalFormat === "svg")
      ? { hash: originalHash, format: originalFormat, filename: originalFilename }
      : rewrittenPublicMatch;
  if (publicMatch && req.method === "GET") {
    try {
      const projectId = decodeURIComponent(publicMatch.filename);
      const share = row<{ artifact: string; format: ShareFormat }>(
        (
          await execute(
            "SELECT artifact, format FROM project_shares WHERE profile_hash=? AND project_id=? AND format=?",
            [publicMatch.hash, projectId, publicMatch.format],
          )
        ).rows[0],
      );
      if (!share) {
        res.statusCode = 404;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.end("Shared image not found.");
        return;
      }
      const data =
        share.format === "png"
          ? Buffer.from(share.artifact, "base64")
          : Buffer.from(normalizeSvgArtifact(share.artifact), "utf8");
      res.statusCode = 200;
      res.setHeader("Content-Type", share.format === "png" ? "image/png" : "image/svg+xml; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=60, must-revalidate");
      res.end(data);
      return;
    } catch {
      res.statusCode = 404;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("Shared image not found.");
      return;
    }
  }
  let auth: { userId: string; email: string; profileHash: string };
  if (isDev) {
    auth = { userId: devUserId, email: devUserEmail, profileHash: devProfileHash };
  } else {
    try {
      auth = await authenticate(req);
    } catch (error) {
      return json(res, (error as { status?: number }).status ?? 400, {
        ok: false,
        error: error instanceof Error ? error.message : "Share request failed.",
      });
    }
  }
  try {
    if (req.method === "GET") {
      const projectId = new URL(req.url ?? "", "http://localhost").searchParams.get("projectId") ?? "";
      const shares = rows<{ format: ShareFormat; revision: string; published_at: number }>(
        (
          await execute("SELECT format,revision,published_at FROM project_shares WHERE project_id=? AND user_id=?", [
            projectId,
            auth.userId,
          ])
        ).rows,
      );
      return json(res, 200, {
        ok: true,
        shares: shares.map((share) => ({
          format: share.format,
          revision: share.revision,
          publishedAt: share.published_at,
          url: publicUrl(auth.profileHash, share.format, projectId),
        })),
      });
    }
    if (req.method === "DELETE") {
      const value = JSON.parse(await body(req)) as Record<string, unknown>;
      const projectId = typeof value.projectId === "string" ? value.projectId : "";
      const format = value.format === "png" || value.format === "svg" ? value.format : null;
      if (!projectId || !format) return json(res, 400, { ok: false, error: "Invalid share payload." });
      const owned = (await execute("SELECT id FROM projects WHERE id=? AND user_id=?", [projectId, auth.userId]))
        .rows[0];
      if (!owned) return json(res, 404, { ok: false, error: "Project not found." });
      const result = await execute("DELETE FROM project_shares WHERE project_id=? AND user_id=? AND format=?", [
        projectId,
        auth.userId,
        format,
      ]);
      return json(res, 200, { ok: true, deleted: result.rowsAffected > 0 });
    }
    if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed." });
    const value = JSON.parse(await body(req)) as Record<string, unknown>;
    const projectId = typeof value.projectId === "string" ? value.projectId : "",
      format = value.format === "png" || value.format === "svg" ? value.format : null;
    if (
      !projectId ||
      !format ||
      typeof value.data !== "string" ||
      typeof value.revision !== "string" ||
      typeof value.sourceUpdatedAt !== "number"
    )
      return json(res, 400, { ok: false, error: "Invalid share payload." });
    const owned = (await execute("SELECT id FROM projects WHERE id=? AND user_id=?", [projectId, auth.userId])).rows[0];
    if (!owned) return json(res, 404, { ok: false, error: "Project not found." });
    const artifact = parseArtifact(format, value.data),
      now = Date.now();
    await execute(
      `INSERT INTO project_shares(project_id,user_id,profile_hash,format,artifact,revision,source_updated_at,published_at) VALUES(?,?,?,?,?,?,?,?)
       ON CONFLICT(project_id,user_id,format) DO UPDATE SET profile_hash=excluded.profile_hash,artifact=excluded.artifact,revision=excluded.revision,source_updated_at=excluded.source_updated_at,published_at=excluded.published_at`,
      [projectId, auth.userId, auth.profileHash, format, artifact, value.revision, value.sourceUpdatedAt, now],
    );
    return json(res, 200, {
      ok: true,
      share: {
        format,
        revision: value.revision,
        publishedAt: now,
        url: publicUrl(auth.profileHash, format, projectId),
      },
    });
  } catch (error) {
    return json(res, (error as { status?: number }).status ?? 400, {
      ok: false,
      error: error instanceof Error ? error.message : "Share request failed.",
    });
  }
}
