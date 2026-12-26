import { Effect, Schema } from "effect";

import type { AssistantViewEntry } from "./assistantTypes";
import { AssistantError, toAssistantError } from "./assistantTypes";

export const ASSISTANT_STORAGE_PREFIX = "archboard-assistant-v1-";
const ENTRIES_STORE = "entries";
const META_STORE = "meta";
const DB_VERSION = 1;

const storedUsageSchema = Schema.Struct({
  inputTokens: Schema.Finite,
  outputTokens: Schema.Finite,
  totalCost: Schema.Finite,
});

export type StoredUsage = typeof storedUsageSchema.Type;

const emptyUsage = (): StoredUsage => ({ inputTokens: 0, outputTokens: 0, totalCost: 0 });

const storedEntrySchema = Schema.Struct({
  id: Schema.Finite,
  message: Schema.Unknown,
});

function isStoredEntry(value: unknown): value is AssistantViewEntry {
  return Schema.decodeUnknownOption(storedEntrySchema)(value)._tag === "Some";
}

function requestDecode<T>(
  request: {
    readonly result: unknown;
    readonly error: DOMException | null;
    addEventListener(type: "success" | "error", listener: () => void, options: AddEventListenerOptions): void;
  },
  schema: Schema.Decoder<T>,
  fallbackMessage: string,
): Promise<T> {
  return new Promise((resolve, reject) => {
    request.addEventListener(
      "success",
      () => {
        try {
          resolve(Schema.decodeUnknownSync(schema)(request.result));
        } catch (error) {
          reject(error);
        }
      },
      { once: true },
    );
    request.addEventListener("error", () => reject(request.error ?? new AssistantError({ message: fallbackMessage })), {
      once: true,
    });
  });
}

function transactionDone(tx: IDBTransaction, fallbackMessage: string): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new AssistantError({ message: fallbackMessage }));
    tx.onerror = () => reject(tx.error ?? new AssistantError({ message: fallbackMessage }));
  });
}

function openDatabase(name: string, onGone: () => void, timeoutMs = 10_000): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () =>
        reject(
          new AssistantError({ message: "Assistant storage did not open. Close other Archboard tabs and try again." }),
        ),
      timeoutMs,
    );
    const request = indexedDB.open(name, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(ENTRIES_STORE)) {
        db.createObjectStore(ENTRIES_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE);
      }
    };
    request.onsuccess = () => {
      clearTimeout(timer);
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        onGone();
      };
      resolve(db);
    };
    request.onerror = () => {
      clearTimeout(timer);
      reject(request.error ?? new AssistantError({ message: "Could not open assistant storage." }));
    };
    request.onblocked = () => {
      clearTimeout(timer);
      reject(new AssistantError({ message: "Assistant storage is busy in another Archboard tab." }));
    };
  });
}

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () =>
      reject(request.error ?? new AssistantError({ message: "Could not delete assistant storage." }));
    request.onblocked = () =>
      reject(new AssistantError({ message: "Close other Archboard tabs using the assistant, then try again." }));
  });
}

export type AssistantStore = {
  load(): Effect.Effect<{ entries: Array<AssistantViewEntry>; usage: StoredUsage }, AssistantError>;
  putEntry(entry: AssistantViewEntry): Effect.Effect<void, AssistantError>;
  putUsage(usage: StoredUsage): Effect.Effect<void, AssistantError>;
  clear(): Effect.Effect<void, AssistantError>;
  close(): void;
  destroy(): Effect.Effect<void, AssistantError>;
};

export function openAssistantStore(
  projectId: string,
  onGone: () => void = () => {},
): Effect.Effect<AssistantStore, AssistantError> {
  const name = `${ASSISTANT_STORAGE_PREFIX}${encodeURIComponent(projectId)}`;
  return Effect.tryPromise({
    try: () => openDatabase(name, onGone),
    catch: (cause) => toAssistantError(cause, "Could not open assistant storage."),
  }).pipe(
    Effect.map((db): AssistantStore => ({
      load: () =>
        Effect.tryPromise({
          try: async () => {
            const tx = db.transaction([ENTRIES_STORE, META_STORE], "readonly");
            const [rawEntries, rawUsage] = await Promise.all([
              requestDecode(
                tx.objectStore(ENTRIES_STORE).getAll(),
                Schema.Array(Schema.Unknown),
                "Could not read assistant messages.",
              ),
              requestDecode(
                tx.objectStore(META_STORE).get("usage"),
                Schema.NullishOr(storedUsageSchema),
                "Could not read assistant usage.",
              ),
            ]);
            const entries = rawEntries.filter(isStoredEntry).sort((a, b) => a.id - b.id);
            const usage = rawUsage ?? emptyUsage();
            return { entries, usage };
          },
          catch: (cause) => toAssistantError(cause, "Could not load assistant history."),
        }).pipe(Effect.withSpan("assistant.store.load")),

      putEntry: (entry) =>
        Effect.tryPromise({
          try: async () => {
            const tx = db.transaction(ENTRIES_STORE, "readwrite");
            tx.objectStore(ENTRIES_STORE).put(entry);
            await transactionDone(tx, "Could not save assistant message.");
          },
          catch: (cause) => toAssistantError(cause, "Could not save assistant message."),
        }).pipe(Effect.withSpan("assistant.store.putEntry")),

      putUsage: (usage) =>
        Effect.tryPromise({
          try: async () => {
            const tx = db.transaction(META_STORE, "readwrite");
            tx.objectStore(META_STORE).put(usage, "usage");
            await transactionDone(tx, "Could not save assistant usage.");
          },
          catch: (cause) => toAssistantError(cause, "Could not save assistant usage."),
        }).pipe(Effect.withSpan("assistant.store.putUsage")),

      clear: () =>
        Effect.tryPromise({
          try: async () => {
            const tx = db.transaction([ENTRIES_STORE, META_STORE], "readwrite");
            tx.objectStore(ENTRIES_STORE).clear();
            tx.objectStore(META_STORE).delete("usage");
            await transactionDone(tx, "Could not clear assistant history.");
          },
          catch: (cause) => toAssistantError(cause, "Could not clear assistant history."),
        }).pipe(Effect.withSpan("assistant.store.clear")),

      close: () => {
        db.close();
      },

      destroy: () =>
        Effect.tryPromise({
          try: async () => {
            db.close();
            await deleteDatabase(name);
          },
          catch: (cause) => toAssistantError(cause, "Could not delete assistant storage."),
        }).pipe(Effect.withSpan("assistant.store.destroy")),
    })),
    Effect.withSpan("assistant.store.open"),
  );
}

export function deleteAllAssistantDatabases(): Effect.Effect<number, AssistantError> {
  return Effect.tryPromise({
    try: async () => {
      if (typeof indexedDB === "undefined" || typeof indexedDB.databases !== "function") {
        throw new AssistantError({
          message: "This browser can't clear assistant storage automatically. Clear this site's data instead.",
        });
      }
      const databases = await indexedDB.databases();
      const names = databases
        .map((database) => database.name)
        .filter((name): name is string => Boolean(name?.startsWith(ASSISTANT_STORAGE_PREFIX)));
      for (const name of names) {
        await deleteDatabase(name);
      }
      return names.length;
    },
    catch: (cause) => toAssistantError(cause, "Could not delete assistant storage."),
  }).pipe(Effect.withSpan("assistant.store.deleteAll"));
}
