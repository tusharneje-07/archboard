import { Cause, Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { createLatestProjectSave as startWorker } from "../../../../src/features/projects/latestProjectSave";
import { ProjectRequestError } from "../../../../src/features/projects/projectRequest";
import type { ProjectSyncStatus } from "../../../../src/features/projects/projectSyncRetry";

afterEach(() => vi.useRealTimers());

function createLatestProjectSave<T>(
  save: (value: T, signal: AbortSignal, options: { keepalive?: boolean }) => Promise<void>,
  onError: (error: unknown) => void,
  options?: Parameters<typeof startWorker<T>>[2],
) {
  return startWorker<T>(
    (value, settings) =>
      Effect.tryPromise({
        try: (signal) => save(value, signal, settings),
        catch: (error) => (error instanceof Error ? error : new Error(String(error))),
      }),
    onError,
    options,
  );
}

function deferred() {
  let resolvePromise: (() => void) | undefined;
  const promise = new Promise<void>((resolve) => {
    resolvePromise = resolve;
  });
  return {
    promise,
    complete() {
      resolvePromise?.();
    },
  };
}

describe("latest project save", () => {
  it("does not let a stale queued publication abort the keepalive flush", async () => {
    vi.useFakeTimers();
    const finish = deferred();
    let keepaliveSignal: AbortSignal | undefined;
    const session = createLatestProjectSave<number>(async (_revision, signal, options) => {
      if (options.keepalive) {
        keepaliveSignal = signal;
      }
      await finish.promise;
    }, vi.fn());
    try {
      session.submit(1);
      session.flushKeepalive(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(keepaliveSignal?.aborted).toBe(false);
    } finally {
      await session.close();
      finish.complete();
    }
  });

  it("rechecks the revision after interrupting an upload", async () => {
    const firstStarted = deferred();
    const finish = deferred();
    const revisions: Array<number> = [];
    const session = createLatestProjectSave<number>(async (revision, signal, options) => {
      revisions.push(revision);
      if (revision === 1) {
        firstStarted.complete();
        await new Promise<void>((_resolve, reject) => {
          signal.addEventListener(
            "abort",
            () => {
              session.flushKeepalive(3);
              reject(new Error("interrupted"));
            },
            { once: true },
          );
        });
      }
      if (options.keepalive) {
        await finish.promise;
      }
    }, vi.fn());
    try {
      session.submit(1);
      await firstStarted.promise;
      session.submit(2);
      await vi.waitFor(() => expect(revisions).toContain(3));
      await Promise.resolve();
      expect(revisions).not.toContain(2);
    } finally {
      await session.close();
      finish.complete();
    }
  });

  it("lets a best-effort keepalive flush finish after the session closes", async () => {
    const started = deferred();
    const finish = deferred();
    let signal: AbortSignal | undefined;
    let keepalive = false;
    const session = createLatestProjectSave<number>(async (_revision, uploadSignal, options) => {
      signal = uploadSignal;
      keepalive = options.keepalive === true;
      started.complete();
      await finish.promise;
    }, vi.fn());
    session.flushKeepalive(1);
    await started.promise;
    await session.close();
    expect(keepalive).toBe(true);
    expect(signal?.aborted).toBe(false);
    finish.complete();
  });

  it("interrupts the active upload before saving only the newest pending snapshot", async () => {
    const firstStarted = deferred();
    const lastSaved = deferred();
    const revisions: Array<number> = [];
    const session = createLatestProjectSave<number>(
      async (revision, signal) => {
        revisions.push(revision);
        if (revision === 1) {
          firstStarted.complete();
          await new Promise<void>((_resolve, reject) => {
            signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
          });
        }
        if (revision === 3) {
          lastSaved.complete();
        }
      },
      (error) => {
        throw error;
      },
    );
    try {
      session.submit(1);
      await firstStarted.promise;
      session.submit(2);
      session.submit(3);
      await lastSaved.promise;
      expect(revisions).toEqual([1, 3]);
    } finally {
      await session.close();
    }
    expect(session.submit(4)).toBe(false);
  });

  it.each([400, 401, 409])("never retries HTTP %i", async (status) => {
    vi.useFakeTimers();
    const failed = deferred();
    const statuses: Array<ProjectSyncStatus> = [];
    const save = vi.fn().mockRejectedValue(new ProjectRequestError({ message: "Rejected", status }));
    const session = createLatestProjectSave(save, () => failed.complete(), {
      onStatusChange: (next) => statuses.push(next),
    });
    try {
      session.submit(1);
      await vi.advanceTimersByTimeAsync(1);
      await failed.promise;
      await vi.advanceTimersByTimeAsync(20_000);
      session.retryNow();
      await vi.advanceTimersByTimeAsync(1);
      expect(save).toHaveBeenCalledTimes(1);
      expect(statuses.at(-1)).toBe(status === 409 ? "conflict" : "idle");
    } finally {
      await session.close();
    }
  });

  it.each([false, true])("stops indicating retries when exhausted (keepalive %s)", async (keepalive) => {
    vi.useFakeTimers();
    const statuses: Array<ProjectSyncStatus> = [];
    const save = vi.fn().mockRejectedValue(new ProjectRequestError({ message: "busy", status: 503 }));
    const session = createLatestProjectSave(save, vi.fn(), { onStatusChange: (next) => statuses.push(next) });
    try {
      if (keepalive) {
        session.flushKeepalive(1);
      } else {
        session.submit(1);
      }
      await vi.advanceTimersByTimeAsync(20_000);
      expect(statuses.at(-1)).toBe("paused");
      save.mockResolvedValue(undefined);
      session.retryNow();
      await vi.advanceTimersByTimeAsync(1);
      expect(statuses.at(-1)).toBe("saved");
    } finally {
      await session.close();
    }
  });
  it("invalidates a retry when a newer edit cannot be stored", async () => {
    vi.useFakeTimers();
    const statuses: Array<ProjectSyncStatus> = [];
    const save = vi
      .fn()
      .mockRejectedValueOnce(new ProjectRequestError({ message: "busy", status: 503 }))
      .mockResolvedValue(undefined);
    const session = createLatestProjectSave(save, vi.fn(), { onStatusChange: (next) => statuses.push(next) });
    try {
      session.submit(1);
      await vi.advanceTimersByTimeAsync(1);
      session.storageFailed();
      session.retryNow();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(save).toHaveBeenCalledTimes(1);
      expect(statuses.at(-1)).toBe("unsaved");
      session.submit(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(statuses.at(-1)).toBe("saved");
    } finally {
      await session.close();
    }
  });
  it("bounds exponential retries and increases each jittered delay", async () => {
    vi.useFakeTimers();
    const attempts: Array<number> = [];
    const session = createLatestProjectSave<number>(async () => {
      attempts.push(Date.now());
      throw new ProjectRequestError({ message: "Unavailable", status: 503 });
    }, vi.fn());
    try {
      session.submit(1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(attempts).toHaveLength(5);
      for (let index = 1; index < attempts.length; index += 1) {
        const gap = (attempts[index] ?? 0) - (attempts[index - 1] ?? 0);
        const base = 500 * 2 ** (index - 1);
        expect(gap).toBeGreaterThanOrEqual(base * 0.8 - 1);
        expect(gap).toBeLessThanOrEqual(base * 1.2 + 1);
      }
    } finally {
      await session.close();
    }
  });

  it("bypasses retry backoff on retryNow", async () => {
    vi.useFakeTimers();
    const save = vi
      .fn()
      .mockRejectedValueOnce(new ProjectRequestError({ message: "Unavailable", status: 503 }))
      .mockResolvedValue(undefined);
    const session = createLatestProjectSave(save, vi.fn());
    try {
      session.submit(1);
      await vi.advanceTimersByTimeAsync(1);
      session.retryNow();
      await vi.advanceTimersByTimeAsync(1);
      expect(save).toHaveBeenCalledTimes(2);
    } finally {
      await session.close();
    }
  });

  it.each([
    new ProjectRequestError({ message: "Offline", kind: "network" }),
    new Cause.TimeoutError(),
    new ProjectRequestError({ message: "Rate limited", status: 429 }),
  ])("retries transient failures with a delayed schedule", async (error) => {
    vi.useFakeTimers();
    const statuses: Array<ProjectSyncStatus> = [];
    const save = vi.fn().mockRejectedValueOnce(error).mockResolvedValue(undefined);
    const session = createLatestProjectSave(save, vi.fn(), { onStatusChange: (next) => statuses.push(next) });
    try {
      session.submit(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(save).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(398);
      expect(save).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(202);
      expect(save).toHaveBeenCalledTimes(2);
      expect(statuses.at(-1)).toBe("saved");
    } finally {
      await session.close();
    }
  });

  it("restarts the newest snapshot immediately when connectivity returns", async () => {
    vi.useFakeTimers();
    let online = false;
    const save = vi.fn().mockResolvedValue(undefined);
    const session = createLatestProjectSave(save, vi.fn(), { isOnline: () => online });
    try {
      session.submit(1);
      session.submit(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(save).not.toHaveBeenCalled();
      online = true;
      session.retryNow();
      await vi.advanceTimersByTimeAsync(1);
      expect(save).toHaveBeenCalledTimes(1);
      expect(save.mock.calls[0]?.[0]).toBe(2);
    } finally {
      await session.close();
    }
  });

  it("does not let a superseded completion publish saved", async () => {
    const first = deferred();
    const second = deferred();
    const statuses: Array<ProjectSyncStatus> = [];
    const session = createLatestProjectSave<number>(
      async (revision) => {
        if (revision === 1) {
          await first.promise;
        } else {
          second.complete();
          await new Promise<void>(() => {});
        }
      },
      vi.fn(),
      { onStatusChange: (next) => statuses.push(next) },
    );
    try {
      session.submit(1);
      await vi.waitFor(() => expect(statuses).toEqual(["saving"]));
      session.submit(2);
      await second.promise;
      first.complete();
      await Promise.resolve();
      expect(statuses).not.toContain("saved");
    } finally {
      await session.close();
    }
  });

  it("aborts an active upload and discards pending work on close", async () => {
    const started = deferred();
    let aborted = false;
    const save = vi.fn(
      (_revision: number, signal: AbortSignal) =>
        new Promise<void>((_resolve, reject) => {
          signal.addEventListener(
            "abort",
            () => {
              aborted = true;
              reject(new Error("closed"));
            },
            { once: true },
          );
          started.complete();
        }),
    );
    const onError = vi.fn();
    const session = createLatestProjectSave(save, onError);
    session.submit(1);
    await started.promise;
    session.submit(2);
    await session.close();
    expect(aborted).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it("reports failure and still saves the next snapshot", async () => {
    const failed = deferred();
    const saved = deferred();
    const error = new Error("offline");
    const onError = vi.fn(() => failed.complete());
    const session = createLatestProjectSave<number>(async (revision) => {
      if (revision === 1) {
        throw error;
      }
      saved.complete();
    }, onError);
    try {
      session.submit(1);
      await failed.promise;
      session.submit(2);
      await saved.promise;
      expect(onError).toHaveBeenCalledWith(error);
    } finally {
      await session.close();
    }
  });
});
