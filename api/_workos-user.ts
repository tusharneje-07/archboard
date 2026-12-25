import { createHash } from "node:crypto";

import { Effect, Schema } from "effect";
import { createRemoteJWKSet, jwtVerify } from "jose";

import { query } from "./_db.js";
import { workosApiBaseUrl, workosApiKey, workosClientId } from "./_env.js";
import { header, RequestError } from "./_request-stream.js";
import type { ApiRequest } from "./_request-stream.js";
import { users } from "./_schema.js";

function authError(cause: unknown) {
  return new RequestError({
    status: 401,
    message: `Authentication failed: ${cause instanceof Error ? cause.message : "invalid token"}`,
    cause,
  });
}

function workosJson<T>(url: string, schema: Schema.Decoder<T>, headers?: Record<string, string>) {
  return Effect.gen(function* () {
    const response = yield* Effect.tryPromise({
      try: (signal) => fetch(url, headers ? { signal, headers } : { signal }),
      catch: authError,
    }).pipe(Effect.withSpan("workos.fetch"));
    if (!response.ok) {
      return null;
    }
    const payload: unknown = yield* Effect.tryPromise({ try: () => response.json(), catch: authError }).pipe(
      Effect.withSpan("workos.readResponse"),
    );
    return yield* Schema.decodeUnknownEffect(schema)(payload).pipe(Effect.mapError(authError));
  })
    .pipe(Effect.withSpan("workos.request"))
    .pipe(Effect.catch(() => Effect.succeed(null)));
}

export function resolveWorkOSUserEmail(baseUrl: string, userId: string) {
  return Effect.gen(function* () {
    if (!workosApiKey) {
      return null;
    }
    const info = yield* workosJson(
      `${baseUrl}/user_management/users/${encodeURIComponent(userId)}`,
      Schema.Struct({ email: Schema.String }),
      { Authorization: `Bearer ${workosApiKey}` },
    );
    const email = info?.email.trim().toLowerCase() ?? "";
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
  }).pipe(Effect.withSpan("workos.email"));
}

let keys: ReturnType<typeof createRemoteJWKSet> | undefined;
export function verifyUser(req: ApiRequest) {
  return Effect.gen(function* () {
    if (!workosClientId) {
      return yield* new RequestError({ status: 500, message: "WorkOS client is not configured." });
    }
    const token = (header(req, "authorization") ?? "").match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) {
      return yield* new RequestError({ status: 401, message: "Authentication required." });
    }
    if (!keys) {
      const config = yield* workosJson(
        `${workosApiBaseUrl}/user_management/${workosClientId}/.well-known/openid-configuration`,
        Schema.Struct({ jwks_uri: Schema.optional(Schema.String) }),
      );
      const url = config?.jwks_uri || `${workosApiBaseUrl}/sso/jwks/${workosClientId}`;
      keys = yield* Effect.try({ try: () => createRemoteJWKSet(new URL(url)), catch: authError });
    }
    const jwks = keys;
    const { payload } = yield* Effect.tryPromise({ try: () => jwtVerify(token, jwks), catch: authError }).pipe(
      Effect.withSpan("workos.verifyToken"),
    );
    const audience = Array.isArray(payload.aud) ? payload.aud.find((value) => typeof value === "string") : payload.aud;
    const client =
      typeof payload.client_id === "string"
        ? payload.client_id
        : typeof payload.azp === "string"
          ? payload.azp
          : audience;
    if (client && client !== workosClientId) {
      return yield* new RequestError({
        status: 401,
        message: "Access token was issued for a different WorkOS application.",
      });
    }
    if (typeof payload.sub !== "string" || !payload.sub) {
      return yield* new RequestError({ status: 401, message: "Access token has no subject." });
    }
    return { userId: payload.sub, email: typeof payload.email === "string" ? payload.email : null };
  }).pipe(Effect.withSpan("workos.verifyUser"));
}

export function authenticate(req: ApiRequest) {
  return Effect.gen(function* () {
    const user = yield* verifyUser(req);
    const email = user.email?.trim().toLowerCase() || (yield* resolveWorkOSUserEmail(workosApiBaseUrl, user.userId));
    const now = Date.now();
    yield* query(
      (db) =>
        db
          .insert(users)
          .values({ id: user.userId, email, createdAt: now, updatedAt: now })
          .onConflictDoUpdate({
            target: users.id,
            set: email === null ? { updatedAt: now } : { email, updatedAt: now },
          }),
      "auth.saveUser",
    );
    return {
      userId: user.userId,
      email,
      profileHash: createHash("md5")
        .update(email ?? "")
        .digest("hex"),
    };
  }).pipe(Effect.withSpan("workos.authenticate"));
}
