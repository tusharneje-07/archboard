import { describe, expect, it, vi } from "vite-plus/test";

import { createLatestProjectSave } from "../../../../src/features/projects/latestProjectSave";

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
  it("serializes uploads and replaces only snapshots that have not started", async () => {
    const firstStarted = deferred();
    const releaseFirst = deferred();
    const lastSaved = deferred();
    const revisions: Array<number> = [];
    const session = createLatestProjectSave<number>(
      async (revision) => {
        revisions.push(revision);
        if (revision === 1) {
          firstStarted.complete();
          await releaseFirst.promise;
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
      releaseFirst.complete();
      await lastSaved.promise;
      expect(revisions).toEqual([1, 3]);
    } finally {
      await session.close();
    }
    expect(session.submit(4)).toBe(false);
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
