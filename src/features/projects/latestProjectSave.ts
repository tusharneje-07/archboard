import { Effect, Fiber, Queue } from "effect";

import {
  isRetryableProjectError,
  PROJECT_SYNC_RETRIES,
  projectFailureStatus,
  projectSyncRetrySchedule,
} from "./projectSyncRetry";
import type { ProjectSyncStatus } from "./projectSyncRetry";

export type ProjectSaveOptions = { keepalive?: boolean };
type WorkerOptions = {
  onStatusChange?: (status: ProjectSyncStatus) => void;
  isOnline?: () => boolean;
};

/** Preempt obsolete uploads and retain only the newest snapshot, including during retry. */
export function createLatestProjectSave<T>(
  save: (snapshot: T, signal: AbortSignal, options: ProjectSaveOptions) => Promise<void>,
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
    const publish = (next: ProjectSyncStatus) => {
      if (current === revision) {
        setStatus(next);
      }
    };
    const attempt = Effect.gen(function* () {
      yield* Effect.sync(() => publish("saving"));
      yield* Effect.tryPromise({
        try: (signal) => save(snapshot, signal, { keepalive }),
        catch: (error) => error,
      });
      yield* Effect.sync(() => {
        if (current === revision) {
          saved = snapshot;
        }
        publish(dirty ? "saving" : "saved");
      });
    });
    return attempt.pipe(
      Effect.retry({
        times: keepalive ? 0 : PROJECT_SYNC_RETRIES,
        schedule: projectSyncRetrySchedule,
        while: (error) => {
          const retry = isRetryableProjectError(error);
          if (retry) {
            publish(projectFailureStatus(error) === "offline" ? "offline" : "retrying");
          }
          return retry;
        },
      }),
      Effect.catch((error) =>
        Effect.sync(() => {
          if (current !== revision || closed) {
            return;
          }
          publish(
            isRetryableProjectError(error) && projectFailureStatus(error) !== "offline"
              ? "retrying"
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
    }).pipe(Effect.forever, Effect.withSpan("project.autosave")),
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
    retryNow() {
      if (latest !== undefined && (status === "offline" || status === "retrying")) {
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
    async close() {
      closed = true;
      Queue.shutdownUnsafe(queue);
      await Effect.runPromise(Fiber.interrupt(worker));
    },
  };
}
