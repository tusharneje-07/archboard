import { Data, Effect } from "effect";
import type { z } from "zod";

import { metadataSchema } from "@/lib/validation";

export const PROJECT_REQUEST_TIMEOUT_MS = 12_000;
export type GetAccessToken = (options?: { forceRefresh?: boolean }) => Promise<string | null>;
export type ProjectRequestOptions = RequestInit & { timeoutMs?: number };

export class ProjectRequestError extends Data.TaggedError("ProjectRequestError")<{
  message: string;
  status?: number;
  limit?: number | undefined;
  count?: number | undefined;
  cause?: unknown;
  kind?: "network";
}> {}

function accessToken(getAccessToken: GetAccessToken, forceRefresh = false) {
  return Effect.tryPromise({
    try: () => getAccessToken(forceRefresh ? { forceRefresh: true } : undefined),
    catch: (cause) => new ProjectRequestError({ message: "Could not obtain an access token.", status: 401, cause }),
  });
}

function requestPayload(path: string, init: RequestInit, token: string) {
  return Effect.gen(function* () {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    if (init.body) {
      headers.set("Content-Type", "application/json");
    }
    return yield* Effect.tryPromise({
      try: async (signal) => {
        const response = await fetch(path, { ...init, headers, signal }).catch((error: unknown) => {
          throw new ProjectRequestError({ message: "Project network request failed.", kind: "network", cause: error });
        });
        const payload = metadataSchema.safeParse(await response.json().catch(() => null));
        if (!payload.success && response.ok) {
          throw new ProjectRequestError({ message: "Project server returned invalid data.", cause: payload.error });
        }
        return {
          response,
          payload: payload.success ? payload.data : { error: "Project server returned invalid data." },
        };
      },
      catch: (cause) =>
        cause instanceof ProjectRequestError
          ? cause
          : new ProjectRequestError({ message: "Project request failed or returned invalid data.", cause }),
    });
  });
}

/** Describe one authenticated request, with a single refresh on unauthorized responses. */
export function projectRequest<T>(
  schema: z.ZodType<T>,
  getAccessToken: GetAccessToken,
  path: string,
  init: RequestInit = {},
) {
  return Effect.gen(function* () {
    const initialToken = yield* accessToken(getAccessToken).pipe(Effect.catch(() => Effect.succeed(null)));
    const token = initialToken || (yield* accessToken(getAccessToken, true));
    if (!token) {
      return yield* new ProjectRequestError({ message: "Authentication required: no access token.", status: 401 });
    }
    let result = yield* requestPayload(path, init, token);
    if (result.response.status === 401) {
      const refreshed = yield* accessToken(getAccessToken, true);
      if (refreshed) {
        result = yield* requestPayload(path, init, refreshed);
      }
    }
    const { response, payload } = result;
    if (!response.ok) {
      return yield* new ProjectRequestError({
        message:
          typeof payload.error === "string" && payload.error.trim()
            ? payload.error
            : `Project server rejected ${path} (HTTP ${response.status}).`,
        status: response.status,
        limit: typeof payload.limit === "number" ? payload.limit : undefined,
        count: typeof payload.count === "number" ? payload.count : undefined,
      });
    }
    return yield* Effect.try({
      try: () => schema.parse(payload),
      catch: (cause) => new ProjectRequestError({ message: "Project server returned invalid data.", cause }),
    });
  }).pipe(Effect.withSpan("project.request", { attributes: { path, method: init.method ?? "GET" } }));
}

/** Keep Promise callers compatible while preserving typed errors and aborting timed-out fetches. */
export async function authenticatedProjectRequest<T>(
  schema: z.ZodType<T>,
  getAccessToken: GetAccessToken,
  path: string,
  options: ProjectRequestOptions = {},
): Promise<T> {
  const { timeoutMs = PROJECT_REQUEST_TIMEOUT_MS, signal, ...init } = options;
  const result = await Effect.runPromise(
    projectRequest(schema, getAccessToken, path, init).pipe(
      Effect.timeout(timeoutMs),
      Effect.match({
        onSuccess: (value) => ({ ok: true, value }) as const,
        onFailure: (error) => ({ ok: false, error }) as const,
      }),
    ),
    signal ? { signal } : undefined,
  );
  if (!result.ok) {
    throw result.error;
  }
  return result.value;
}
