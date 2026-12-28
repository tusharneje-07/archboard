import { Effect, Schema } from "effect";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { projectRequest } from "../../../../src/features/projects/projectRequest";

function authenticatedProjectRequest<T>(
  schema: Schema.Decoder<T>,
  token: Parameters<typeof projectRequest>[1],
  path: string,
  options: RequestInit & { timeoutMs?: number } = {},
) {
  const { signal, timeoutMs, ...init } = options;
  return Effect.runPromise(projectRequest(schema, token, path, init, timeoutMs), signal ? { signal } : undefined);
}

const responseSchema = Schema.Struct({ ok: Schema.Literal(true) });
const getToken = async () => "test-token";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("project request lifecycle", () => {
  it("forwards the keepalive option to fetch", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockResolvedValue(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetch);
    await authenticatedProjectRequest(responseSchema, getToken, "/api/projects", { method: "POST", keepalive: true });
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ keepalive: true, method: "POST" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not start a fetch when the caller is already cancelled", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const controller = new AbortController();
    controller.abort();
    await expect(
      authenticatedProjectRequest(responseSchema, getToken, "/api/projects", { signal: controller.signal }),
    ).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("stops after the single refresh when the server stays unauthorized", async () => {
    const fetch = vi
      .fn()
      .mockImplementation(() => Promise.resolve(Response.json({ error: "Denied" }, { status: 401 })));
    const token = vi.fn(getToken);
    vi.stubGlobal("fetch", fetch);
    await expect(authenticatedProjectRequest(responseSchema, token, "/api/projects")).rejects.toMatchObject({
      status: 401,
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(token).toHaveBeenCalledTimes(2);
  });

  it("refreshes on an unauthorized response even when the error body is not JSON", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response("Unauthorized", { status: 401 }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetch);
    expect(await authenticatedProjectRequest(responseSchema, getToken, "/api/projects")).toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("preserves HTTP status when the error response is not JSON", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("Unavailable", { status: 503 })));
    await expect(authenticatedProjectRequest(responseSchema, getToken, "/api/projects")).rejects.toMatchObject({
      _tag: "ProjectRequestError",
      status: 503,
    });
  });

  it("bounds token lookup with the same deadline as the request", async () => {
    vi.useFakeTimers();
    const pendingToken = new Promise<string>(() => {});
    const token = () => pendingToken;
    const request = authenticatedProjectRequest(responseSchema, token, "/api/projects", { timeoutMs: 50 });
    const rejected = expect(request).rejects.toMatchObject({ _tag: "TimeoutError" });
    await vi.advanceTimersByTimeAsync(50);
    await rejected;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("refreshes once on 401 and preserves caller headers", async () => {
    const token = vi.fn().mockResolvedValueOnce("old-token").mockResolvedValueOnce("new-token");
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ error: "expired" }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetch);
    await authenticatedProjectRequest(responseSchema, token, "/api/projects", { headers: { "X-Test": "kept" } });
    expect(token.mock.calls).toEqual([[undefined], [{ forceRefresh: true }]]);
    const headers = new Headers(fetch.mock.calls[1]?.[1]?.headers);
    expect(headers.get("Authorization")).toBe("Bearer new-token");
    expect(headers.get("X-Test")).toBe("kept");
  });

  it("recovers a failed initial token lookup with one forced refresh", async () => {
    const token = vi.fn().mockRejectedValueOnce(new Error("expired")).mockResolvedValueOnce("fresh");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ok: true })));
    expect(await authenticatedProjectRequest(responseSchema, token, "/api/projects")).toEqual({ ok: true });
    expect(token).toHaveBeenCalledTimes(2);
  });

  it("preserves project-limit status and details without retrying mutations", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(Response.json({ error: "Project limit", limit: 25, count: 25 }, { status: 403 }));
    vi.stubGlobal("fetch", fetch);
    await expect(
      authenticatedProjectRequest(responseSchema, getToken, "/api/projects", { method: "POST" }),
    ).rejects.toMatchObject({ _tag: "ProjectRequestError", status: 403, limit: 25, count: 25 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("rejects malformed success data with a typed boundary error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ok: "yes" })));
    await expect(authenticatedProjectRequest(responseSchema, getToken, "/api/projects")).rejects.toMatchObject({
      _tag: "ProjectRequestError",
    });
  });

  it("aborts the underlying request at the deadline and clears its timer", async () => {
    vi.useFakeTimers();
    let aborted = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_path: string, init: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener(
              "abort",
              () => {
                aborted = true;
                reject(new Error("aborted"));
              },
              { once: true },
            );
          }),
      ),
    );
    const request = authenticatedProjectRequest(responseSchema, getToken, "/api/projects", { timeoutMs: 50 });
    const rejected = expect(request).rejects.toMatchObject({ _tag: "TimeoutError" });
    await vi.advanceTimersByTimeAsync(50);
    await rejected;
    expect(aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels in-flight fetch when the session ends", async () => {
    const controller = new AbortController();
    let requestSignal: AbortSignal | null | undefined;
    let startRequest: (() => void) | undefined;
    const ready = new Promise<void>((resolve) => {
      startRequest = resolve;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_path: string, init: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            requestSignal = init.signal;
            init.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
            startRequest?.();
          }),
      ),
    );
    const request = authenticatedProjectRequest(responseSchema, getToken, "/api/projects", {
      signal: controller.signal,
    });
    const rejected = expect(request).rejects.toThrow();
    await ready;
    controller.abort();
    await rejected;
    expect(requestSignal?.aborted).toBe(true);
  });
});
