import { and, eq } from "drizzle-orm";
import { Effect } from "effect";

import { query } from "./_db.js";
import { devProfileHash, devUserEmail, devUserId, isDev } from "./_env.js";
import type { ApiRequest, ApiResponse } from "./_request-stream.js";
import { RequestError, readBody, runHandler, sendJson as json, decodeMetadata } from "./_request-stream.js";
import { projectShares, projects } from "./_schema.js";
import { authenticate } from "./_workos-user.js";
type ShareFormat = "png" | "svg";
function normalizeSvgArtifact(value: string) {
  let svg = value;
  const dataUri = value.match(/^data:([^,]*),([\s\S]*)$/i);
  if (dataUri) {
    const [, header, payload] = dataUri;
    if (header === undefined || payload === undefined) {
      throw new RequestError({ status: 400, message: "Invalid SVG artifact." });
    }
    const metadata = header.split(";").map((part) => part.trim().toLowerCase());
    if (metadata[0] !== "image/svg+xml") {
      throw new RequestError({ status: 400, message: "Invalid SVG artifact." });
    }
    if (metadata.includes("base64")) {
      const encodedPayload = decodeURIComponent(payload);
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(encodedPayload) || encodedPayload.length % 4 === 1) {
        throw new RequestError({ status: 400, message: "Invalid SVG artifact." });
      }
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
  if (svgRoot < 0) {
    throw new RequestError({ status: 400, message: "Invalid SVG artifact." });
  }
  const xmlDeclaration = withoutBom.search(/<\?xml\b/i);
  const start = xmlDeclaration >= 0 && xmlDeclaration < svgRoot ? xmlDeclaration : svgRoot;
  const normalized = withoutBom.slice(start);
  if (!/^<(?:(?:\?xml)\b|svg(?:\s|>))/i.test(normalized) || !/<svg(?:\s|>)/i.test(normalized)) {
    throw new RequestError({ status: 400, message: "Invalid SVG artifact." });
  }
  if (Buffer.byteLength(normalized, "utf8") > 10 * 1024 * 1024) {
    throw new RequestError({ status: 400, message: "Shared artifact exceeds 10 MB." });
  }
  return normalized;
}
function parseArtifact(format: ShareFormat, data: string) {
  if (format === "png") {
    const match = data.match(/^data:([^,]*),([\s\S]*)$/i);
    const [, header, payload] = match ?? [];
    if (header === undefined || payload === undefined) {
      throw new RequestError({ status: 400, message: "Invalid PNG artifact." });
    }
    const metadata = header.toLowerCase();
    if (metadata !== "image/png;base64" || !/^[A-Za-z0-9+/=]+$/.test(payload)) {
      throw new RequestError({ status: 400, message: "Invalid PNG artifact." });
    }
    if (Buffer.byteLength(payload, "utf8") > 10 * 1024 * 1024) {
      throw new RequestError({ status: 400, message: "Shared artifact exceeds 10 MB." });
    }
    return payload;
  }
  const normalized = normalizeSvgArtifact(data);
  return normalized;
}
function publicUrl(hash: string, format: ShareFormat, projectId: string) {
  return `/${hash}/live/img/${format}/${encodeURIComponent(projectId)}.${format}`;
}
export default function handler(req: ApiRequest, res: ApiResponse) {
  return runHandler(
    res,
    Effect.gen(function* () {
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
      const originalShareFormat: ShareFormat | null =
        originalFormat === "png" ? "png" : originalFormat === "svg" ? "svg" : null;
      const rewrittenPublicMatch: { hash: string; format: ShareFormat; filename: string } | null =
        rewrittenHash &&
        rewrittenName &&
        (rewrittenFormat === "png" || rewrittenFormat === "svg") &&
        rewrittenFormat === rewrittenExtension &&
        /^[a-f0-9]{32}$/.test(rewrittenHash)
          ? { hash: rewrittenHash, format: rewrittenFormat, filename: rewrittenName }
          : null;
      const publicMatch: { hash: string; format: ShareFormat; filename: string } | null =
        originalHash && originalFilename && originalShareFormat
          ? { hash: originalHash, format: originalShareFormat, filename: originalFilename }
          : rewrittenPublicMatch;
      if (publicMatch && req.method === "GET") {
        return yield* Effect.gen(function* () {
          const projectId = decodeURIComponent(publicMatch.filename);
          const share = (yield* query(
            (db) =>
              db
                .select({ artifact: projectShares.artifact, format: projectShares.format })
                .from(projectShares)
                .where(
                  and(
                    eq(projectShares.profileHash, publicMatch.hash),
                    eq(projectShares.projectId, projectId),
                    eq(projectShares.format, publicMatch.format),
                  ),
                )
                .limit(1),
            "shares.findPublic",
          ))[0];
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
        }).pipe(
          Effect.catchCause(() =>
            Effect.sync(() => {
              res.statusCode = 404;
              res.setHeader("Content-Type", "text/plain; charset=utf-8");
              res.end("Shared image not found.");
              return;
            }),
          ),
        );
      }
      const auth = isDev
        ? { userId: devUserId, email: devUserEmail, profileHash: devProfileHash }
        : yield* authenticate(req);
      if (req.method === "GET") {
        const projectId = new URL(req.url ?? "", "http://localhost").searchParams.get("projectId") ?? "";
        const shares = yield* query(
          (db) =>
            db
              .select({
                format: projectShares.format,
                revision: projectShares.revision,
                publishedAt: projectShares.publishedAt,
              })
              .from(projectShares)
              .where(and(eq(projectShares.projectId, projectId), eq(projectShares.userId, auth.userId))),
          "shares.list",
        );
        return json(res, 200, {
          ok: true,
          shares: shares.map((share) => ({
            format: share.format,
            revision: share.revision,
            publishedAt: share.publishedAt,
            url: publicUrl(auth.profileHash, share.format, projectId),
          })),
        });
      }
      if (req.method === "DELETE") {
        const value = decodeMetadata(JSON.parse((yield* readBody(req)).toString("utf8")));
        const projectId = typeof value.projectId === "string" ? value.projectId : "";
        const format = value.format === "png" || value.format === "svg" ? value.format : null;
        if (!projectId || !format) {
          return json(res, 400, { ok: false, error: "Invalid share payload." });
        }
        const owned = (yield* query(
          (db) =>
            db
              .select({ id: projects.id })
              .from(projects)
              .where(and(eq(projects.id, projectId), eq(projects.userId, auth.userId)))
              .limit(1),
          "shares.checkOwner",
        ))[0];
        if (!owned) {
          return json(res, 404, { ok: false, error: "Project not found." });
        }
        const deleted = yield* query(
          (db) =>
            db
              .delete(projectShares)
              .where(
                and(
                  eq(projectShares.projectId, projectId),
                  eq(projectShares.userId, auth.userId),
                  eq(projectShares.format, format),
                ),
              )
              .returning({ projectId: projectShares.projectId }),
          "shares.delete",
        );
        return json(res, 200, { ok: true, deleted: deleted.length > 0 });
      }
      if (req.method !== "POST") {
        return json(res, 405, { ok: false, error: "Method not allowed." });
      }
      const value = decodeMetadata(JSON.parse((yield* readBody(req)).toString("utf8")));
      const projectId = typeof value.projectId === "string" ? value.projectId : "",
        format = value.format === "png" || value.format === "svg" ? value.format : null;
      if (
        !projectId ||
        !format ||
        typeof value.data !== "string" ||
        typeof value.revision !== "string" ||
        typeof value.sourceUpdatedAt !== "number"
      ) {
        return json(res, 400, { ok: false, error: "Invalid share payload." });
      }
      const revision = value.revision;
      const sourceUpdatedAt = value.sourceUpdatedAt;
      const owned = (yield* query(
        (db) =>
          db
            .select({ id: projects.id })
            .from(projects)
            .where(and(eq(projects.id, projectId), eq(projects.userId, auth.userId)))
            .limit(1),
        "shares.checkOwner",
      ))[0];
      if (!owned) {
        return json(res, 404, { ok: false, error: "Project not found." });
      }
      const artifact = parseArtifact(format, value.data),
        now = Date.now();
      yield* query(
        (db) =>
          db
            .insert(projectShares)
            .values({
              projectId,
              userId: auth.userId,
              profileHash: auth.profileHash,
              format,
              artifact,
              revision,
              sourceUpdatedAt,
              publishedAt: now,
            })
            .onConflictDoUpdate({
              target: [projectShares.projectId, projectShares.userId, projectShares.format],
              set: {
                profileHash: auth.profileHash,
                artifact,
                revision,
                sourceUpdatedAt,
                publishedAt: now,
              },
            }),
        "shares.publish",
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
    }).pipe(Effect.withSpan("share.handle")),
    400,
  );
}
