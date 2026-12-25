import { createHash } from "node:crypto";

import { eq } from "drizzle-orm";
import { Data, Effect, Schedule } from "effect";

import { query } from "./_db.js";
import { userAuthTokens } from "./_schema.js";

class TokenError extends Data.TaggedError("TokenError")<{ message: string }> {}

function readToken(userId: string) {
  return Effect.map(
    query(
      (db) =>
        db
          .select({ token: userAuthTokens.token })
          .from(userAuthTokens)
          .where(eq(userAuthTokens.userId, userId))
          .limit(1),
      "auth.findToken",
    ),
    ([stored]) => stored?.token,
  ).pipe(Effect.withSpan("auth.readToken"));
}

export function getOrCreateAuthToken(userId: string, email: string) {
  return Effect.gen(function* () {
    const existing = yield* readToken(userId);
    if (existing) {
      return existing;
    }
    let attempt = 0;
    const create = Effect.gen(function* () {
      const timestamp = Date.now() + attempt++;
      const digest = createHash("md5").update(`${email}${timestamp}`).digest("hex");
      yield* query(
        (db) =>
          db
            .insert(userAuthTokens)
            .values({ userId, token: `sk_${digest}`, createdAt: timestamp })
            .onConflictDoNothing(),
        "auth.insertToken",
      );
      const token = yield* readToken(userId);
      if (!token) {
        return yield* new TokenError({ message: "Could not create an authentication token." });
      }
      return token;
    }).pipe(Effect.withSpan("auth.createToken"));
    return yield* create.pipe(Effect.retry(Schedule.recurs(4)));
  }).pipe(Effect.withSpan("auth.getOrCreateToken"));
}

export function isValidAuthToken(token: string) {
  return Effect.map(
    query(
      (db) =>
        db
          .select({ token: userAuthTokens.token })
          .from(userAuthTokens)
          .where(eq(userAuthTokens.token, token.trim()))
          .limit(1),
      "auth.findTokenByValue",
    ),
    (result) => result.length > 0,
  ).pipe(Effect.withSpan("auth.validateToken"));
}
