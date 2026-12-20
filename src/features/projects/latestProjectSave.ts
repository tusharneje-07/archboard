import { Effect, Fiber, Queue } from "effect";

/** Own one upload at a time and retain only the newest snapshot waiting behind it. */
export function createLatestProjectSave<T>(
  save: (snapshot: T, signal: AbortSignal) => Promise<void>,
  onError: (error: unknown) => void,
) {
  const queue = Effect.runSync(Queue.sliding<T>(1));
  const worker = Effect.runFork(
    Effect.gen(function* () {
      const snapshot = yield* Queue.take(queue);
      yield* Effect.tryPromise({ try: (signal) => save(snapshot, signal), catch: (error) => error }).pipe(
        Effect.catch((error) => Effect.sync(() => onError(error))),
      );
    }).pipe(Effect.forever, Effect.withSpan("project.autosave")),
  );
  return {
    submit(snapshot: T) {
      return Queue.offerUnsafe(queue, snapshot);
    },
    async close() {
      Queue.shutdownUnsafe(queue);
      await Effect.runPromise(Fiber.interrupt(worker));
    },
  };
}
