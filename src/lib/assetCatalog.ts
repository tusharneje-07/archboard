import { Data, Effect, Schema, Semaphore } from "effect";

export class CatalogError extends Data.TaggedError("CatalogError")<{ cause: unknown }> {}
const browserCachePrefix = "archboard:asset-catalog:v1:";
const browserCacheTtlMs = 5 * 60 * 1000;
type BrowserCacheEntry = { expiresAt: number; value: unknown };
type BrowserStorage = {
  getItem: (key: string) => string | null;
  removeItem: (key: string) => void;
  setItem: (key: string, value: string) => void;
};

function browserStorage(): BrowserStorage | undefined {
  return (globalThis as typeof globalThis & { window?: { localStorage?: BrowserStorage } }).window?.localStorage;
}

function unavailable(cause: unknown) {
  return new CatalogError({ cause });
}

function readBrowserCache(key: string): BrowserCacheEntry | undefined {
  try {
    const stored = browserStorage()?.getItem(key);
    if (!stored) {
      return undefined;
    }
    const entry: unknown = JSON.parse(stored);
    if (typeof entry !== "object" || entry === null || !("expiresAt" in entry) || !("value" in entry)) {
      browserStorage()?.removeItem(key);
      return undefined;
    }
    if (typeof entry.expiresAt !== "number" || entry.expiresAt <= Date.now()) {
      browserStorage()?.removeItem(key);
      return undefined;
    }
    return { expiresAt: entry.expiresAt, value: entry.value };
  } catch {
    return undefined;
  }
}

function writeBrowserCache(key: string, value: unknown) {
  try {
    browserStorage()?.setItem(key, JSON.stringify({ expiresAt: Date.now() + browserCacheTtlMs, value }));
  } catch {
    // Storage can be unavailable or full. Catalog requests still work without the cache.
  }
}

function decodeBrowserCache<T>(schema: Schema.Decoder<T>, value: unknown): T | undefined {
  try {
    return Schema.decodeUnknownSync(schema)(value);
  } catch {
    return undefined;
  }
}

export function fetchCatalogJson<T>(url: string | URL, schema: Schema.Decoder<T>) {
  const cacheKey = `${browserCachePrefix}${String(url)}`;
  return Effect.gen(function* () {
    const storage = browserStorage();
    const cached = storage ? readBrowserCache(cacheKey) : undefined;
    if (cached !== undefined) {
      const decodedCache = decodeBrowserCache(schema, cached.value);
      if (decodedCache !== undefined) {
        return decodedCache;
      }
      if (storage) {
        try {
          storage.removeItem(cacheKey);
        } catch {
          // Ignore browser storage errors and fetch a fresh response.
        }
      }
    }
    const response = yield* Effect.tryPromise({ try: (signal) => fetch(url, { signal }), catch: unavailable }).pipe(
      Effect.withSpan("catalog.fetch"),
    );
    if (!response.ok) {
      return yield* unavailable(response.status);
    }
    const json: unknown = yield* Effect.tryPromise({ try: () => response.json(), catch: unavailable }).pipe(
      Effect.withSpan("catalog.readResponse"),
    );
    const decoded = yield* Schema.decodeUnknownEffect(schema)(json).pipe(Effect.mapError(unavailable));
    if (storage) {
      writeBrowserCache(cacheKey, json);
    }
    return decoded;
  }).pipe(Effect.withSpan("catalog.request"));
}

// Share a successful catalog for the session. A failed load must allow another attempt.
export function cacheCatalog<T, E>(load: Effect.Effect<T, E>) {
  const lock = Semaphore.makeUnsafe(1);
  let value: T | undefined;
  return lock
    .withPermits(1)(
      Effect.gen(function* () {
        value ??= yield* load;
        return value;
      }),
    )
    .pipe(Effect.withSpan("catalog.load"));
}
