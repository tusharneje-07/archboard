import { eq } from "drizzle-orm";
import { Effect, Schema } from "effect";

import type { WorkspaceState } from "../src/features/projects/types.js";
import { query } from "./_db.js";
import { isDev, devUserEmail, devUserId } from "./_env.js";
import type { ApiRequest, ApiResponse } from "./_request-stream.js";
import { RequestError, readBody, runHandler, sendJson, badRequest } from "./_request-stream.js";
import { users } from "./_schema.js";
import { authenticate } from "./_workos-user.js";

const workspaceStateSchema = Schema.Struct({
  workspaces: Schema.mutable(
    Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String, createdAt: Schema.Finite })),
  ),
  membership: Schema.Record(Schema.String, Schema.String),
});
const decodeWorkspaceState = Schema.decodeUnknownSync(workspaceStateSchema);
const emptyState: WorkspaceState = { workspaces: [], membership: {} };

export default function handler(req: ApiRequest, res: ApiResponse) {
  return runHandler(
    res,
    Effect.gen(function* () {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
      res.setHeader("Access-Control-Allow-Methods", "GET, PUT, OPTIONS");
      if (req.method === "OPTIONS") {
        res.statusCode = 204;
        res.end();
        return;
      }
      const auth = isDev ? { userId: devUserId, email: devUserEmail } : yield* authenticate(req);
      if (req.method === "GET") {
        const row = (yield* query(
          (db) =>
            db.select({ workspaceState: users.workspaceState }).from(users).where(eq(users.id, auth.userId)).limit(1),
          "workspaces.read",
        ))[0];
        let state = emptyState;
        const storedState = row?.workspaceState;
        if (storedState) {
          state = yield* Effect.try({ try: () => decodeWorkspaceState(JSON.parse(storedState)), catch: badRequest });
        }
        return sendJson(res, 200, { ok: true, state });
      }
      if (req.method === "PUT") {
        const raw = yield* readBody(req);
        if (raw.length > 256 * 1024) {
          return yield* new RequestError({ status: 413, message: "Workspace state is too large." });
        }
        const state = yield* Effect.try({
          try: () => decodeWorkspaceState(JSON.parse(raw.toString("utf8"))),
          catch: badRequest,
        });
        const now = Date.now();
        yield* query(
          (db) =>
            db
              .insert(users)
              .values({
                id: auth.userId,
                email: auth.email ?? null,
                createdAt: now,
                updatedAt: now,
                workspaceState: JSON.stringify(state),
              })
              .onConflictDoUpdate({ target: users.id, set: { workspaceState: JSON.stringify(state), updatedAt: now } }),
          "workspaces.write",
        );
        return sendJson(res, 200, { ok: true, state });
      }
      return sendJson(res, 405, { ok: false, error: "Method not allowed." });
    }),
  );
}
