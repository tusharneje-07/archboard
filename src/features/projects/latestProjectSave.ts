import { Effect, Fiber, Queue } from "effect";

import {
  isRetryableProjectError,
  PROJECT_SYNC_RETRIES,
  projectFailureStatus,
  projectSyncRetrySchedule,
} from "./projectSyncRetry";
import type { ProjectSyncStatus } from "./projectSyncRetry";

export type ProjectSave<T> = (snapshot: T, options: ProjectSaveOptions) => Effect.Effect<void, Error>;

export type ProjectSaveOptions = { keepalive?: boolean; aclVersion?: number };
type WorkerOptions = {
  onStatusChange?: (status: ProjectSyncStatus) => void;
  isOnline?: () => boolean;
};

/** Preempt obsolete uploads and retain only the newest snapshot, including during retry. */
export function createLatestProjectSave<T>(
  save: ProjectSave<T>,
  onError: (error: unknown) => void,
  options: WorkerOptions = {},
) {
  const queue = Effect.runSync(Queue.sliding<{ snapshot: T; revision: number }>(1));
  let latest: T | undefined;
  let saved: T | undefined;
  let revision = 0;
  let closed = false;
  let dirty = false;
  let status: ProjectSyncStatus = "idle";
  let active: Fiber.Fiber<void, never> | undefined;
  const setStatus = (next: ProjectSyncStatus) => {
    if (closed || status === next) {
      return;
    }
    status = next;
    options.onStatusChange?.(next);
  };
  const upload = (snapshot: T, current: number, keepalive = false) => {
    const reportStatus = (next: ProjectSyncStatus) => {
      if (current === revision) {
        setStatus(next);
      }
    };
    const attempt = Effect.gen(function* () {
      reportStatus("saving");
      yield* save(snapshot, { keepalive });
      if (current === revision) {
        saved = snapshot;
      }
      reportStatus(dirty ? "saving" : "saved");
    }).pipe(Effect.withSpan("project.save"));
    const retried = attempt.pipe(
      Effect.retry({
        times: keepalive ? 0 : PROJECT_SYNC_RETRIES,
        schedule: projectSyncRetrySchedule,
        while: (error) => {
          const retry = isRetryableProjectError(error);
          if (retry) {
            reportStatus(projectFailureStatus(error) === "offline" ? "offline" : "retrying");
          }
          return retry;
        },
      }),
    );
    return retried.pipe(
      Effect.catch((error) =>
        Effect.sync(() => {
          if (current !== revision || closed) {
            return;
          }
          reportStatus(
            isRetryableProjectError(error) && projectFailureStatus(error) !== "offline"
              ? "paused"
              : projectFailureStatus(error),
          );
          onError(error);
        }),
      ),
    );
  };
  const worker = Effect.runFork(
    Effect.gen(function* () {
      const job = yield* Queue.take(queue);
      if (job.revision !== revision) {
        return;
      }
      if (active) {
        yield* Fiber.interrupt(active);
      }
      if (job.revision !== revision) {
        return;
      }
      if (options.isOnline?.() === false) {
        setStatus("offline");
        return;
      }
      active = yield* Effect.forkChild(upload(job.snapshot, job.revision));
    })
      .pipe(Effect.forever)
      .pipe(Effect.withSpan("project.autosave")),
  );
  const submit = (snapshot: T) => {
    if (closed) {
      return false;
    }
    latest = snapshot;
    dirty = false;
    revision += 1;
    return Queue.offerUnsafe(queue, { snapshot, revision });
  };
  return {
    submit,
    markDirty() {
      dirty = true;
      if (status === "saved") {
        setStatus("saving");
      }
    },
    storageFailed() {
      if (closed) {
        return;
      }
      revision += 1;
      latest = undefined;
      dirty = true;
      if (active) {
        Effect.runFork(Fiber.interrupt(active));
      }
      setStatus("unsaved");
    },
    retryNow() {
      if (latest !== undefined && (status === "offline" || status === "retrying" || status === "paused")) {
        submit(latest);
      }
    },
    flushKeepalive(snapshot: T) {
      if (closed || (snapshot === saved && !dirty) || (snapshot === latest && status === "conflict")) {
        return;
      }
      latest = snapshot;
      dirty = false;
      revision += 1;
      if (active) {
        Effect.runFork(Fiber.interrupt(active));
      }
      // Page teardown must not cancel the best-effort keepalive request. Its request deadline still applies.
      active = Effect.runFork(upload(snapshot, revision, true));
    },
    close() {
      closed = true;
      Queue.shutdownUnsafe(queue);
      return Effect.runPromise(Fiber.interrupt(worker));
    },
  };
}
