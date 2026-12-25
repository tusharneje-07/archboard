import { createHash } from "node:crypto";

import { eq } from "drizzle-orm";
import { Effect } from "effect";

import { getOrCreateAuthToken } from "./_auth-tokens.js";
import { projectCount, query } from "./_db.js";
import { devProfileHash, devUserEmail, devUserId, isDev, workosApiBaseUrl } from "./_env.js";
import type { ApiRequest, ApiResponse } from "./_request-stream.js";
import { runHandler, sendJson, header } from "./_request-stream.js";
import { userAuthTokens, users } from "./_schema.js";
import { verifyUser, resolveWorkOSUserEmail } from "./_workos-user.js";
const FREE_PROJECT_LIMIT = 25;
const projectLimit = isDev ? Number.POSITIVE_INFINITY : FREE_PROJECT_LIMIT;
function normalizedEmail(value: unknown) {
  if (typeof value !== "string") {
    return "";
  }
  const email = value.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "";
}

function profileHashFor(email: string) {
  return createHash("md5").update(email).digest("hex");
}

export default function handler(req: ApiRequest, res: ApiResponse) {
  return runHandler(
    res,
    Effect.gen(function* () {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Archboard-Email");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
      if (req.method === "OPTIONS") {
        res.statusCode = 204;
        res.end();
        return;
      }
      if (req.method !== "GET" && req.method !== "POST" && req.method !== "DELETE") {
        return sendJson(res, 405, { ok: false, error: "Method not allowed." });
      }

      if (isDev) {
        const authToken = yield* getOrCreateAuthToken(devUserId, devUserEmail);
        const count = yield* projectCount(devUserId);

        if (req.method === "POST") {
          return sendJson(res, 200, { ok: true, authToken });
        }
        if (req.method === "DELETE") {
          const deleted = yield* query(
            (db) =>
              db
                .delete(userAuthTokens)
                .where(eq(userAuthTokens.userId, devUserId))
                .returning({ userId: userAuthTokens.userId }),
            "profile.deleteDevToken",
          );
          return sendJson(res, 200, { ok: true, deleted: deleted.length > 0 });
        }
        return sendJson(res, 200, {
          ok: true,
          profile: {
            id: devUserId,
            name: "dev",
            email: devUserEmail,
            authToken,
            projectCount: count,
            projectLimit,
            profileUrl: `/${devProfileHash}`,
            profileApiUrl: `/${devProfileHash}/profile`,
          },
        });
      }

      const baseUrl = workosApiBaseUrl;
      const { userId } = yield* verifyUser(req);
      const [pathname = ""] = (req.url ?? "").split("?");
      const requestUrl = new URL(req.url ?? "", "http://localhost");
      const routeHash =
        requestUrl.searchParams.get("profileHash") ?? pathname.match(/^\/([a-f0-9]{32})\/profile\/?$/)?.[1];
      if (!routeHash || !/^[a-f0-9]{32}$/.test(routeHash)) {
        return sendJson(res, 403, { ok: false, error: "A valid profile hash is required." });
      }

      const existingToken = (yield* query(
        (db) =>
          db
            .select({ token: userAuthTokens.token })
            .from(userAuthTokens)
            .where(eq(userAuthTokens.userId, userId))
            .limit(1),
        "profile.findToken",
      ))[0];
      const authToken = existingToken?.token || null;

      const storedRow = (yield* query(
        (db) => db.select({ email: users.email }).from(users).where(eq(users.id, userId)).limit(1),
        "profile.findUser",
      ))[0];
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
          workosEmail = (yield* resolveWorkOSUserEmail(baseUrl, userId)) ?? "";
          if (workosEmail && profileHashFor(workosEmail) === routeHash) {
            email = workosEmail;
          }
        }
        if (!email) {
          return sendJson(res, 422, {
            ok: false,
            error: "Could not determine a valid email for this profile. Sign in again.",
          });
        }
        if (!storedEmail && workosEmail === email) {
          const now = Date.now();
          yield* query(
            (db) =>
              db
                .insert(users)
                .values({ id: userId, email, createdAt: now, updatedAt: now })
                .onConflictDoUpdate({ target: users.id, set: { email, updatedAt: now } }),
            "profile.saveUserEmail",
          );
        }
        const createdToken = yield* getOrCreateAuthToken(userId, email);
        return sendJson(res, 200, { ok: true, authToken: createdToken });
      }

      if (req.method === "DELETE") {
        const deleted = yield* query(
          (db) =>
            db
              .delete(userAuthTokens)
              .where(eq(userAuthTokens.userId, userId))
              .returning({ userId: userAuthTokens.userId }),
          "profile.deleteToken",
        );
        return sendJson(res, 200, { ok: true, deleted: deleted.length > 0 });
      }

      const count = yield* projectCount(userId);
      let workosEmail = "";
      if (!storedEmail) {
        workosEmail = (yield* resolveWorkOSUserEmail(baseUrl, userId)) ?? "";
        if (workosEmail && profileHashFor(workosEmail) !== routeHash) {
          return sendJson(res, 403, { ok: false, error: "Profile hash does not belong to the authenticated user." });
        }
      }
      const profileEmail = workosEmail || storedEmail;
      if (workosEmail) {
        const now = Date.now();
        yield* query(
          (db) =>
            db
              .insert(users)
              .values({ id: userId, email: profileEmail, createdAt: now, updatedAt: now })
              .onConflictDoUpdate({ target: users.id, set: { email: profileEmail, updatedAt: now } }),
          "profile.saveUserEmail",
        );
      }
      return sendJson(res, 200, {
        ok: true,
        profile: {
          id: userId,
          name: profileEmail ? profileEmail.split("@")[0] : "",
          email: profileEmail,
          authToken,
          projectCount: count,
          projectLimit,
          profileUrl: `/${routeHash}`,
          profileApiUrl: `/${routeHash}/profile`,
        },
      });
    }).pipe(Effect.withSpan("profile.handle")),
  );
}
