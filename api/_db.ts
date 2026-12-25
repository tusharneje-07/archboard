import { resolve } from "node:path";

import { createClient } from "@libsql/client";
import { count, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import type { LibSQLDatabase } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { Data, Effect, Semaphore } from "effect";

import { isDev, devUserEmail, devUserId } from "./_env.js";
import { projects, schema, users } from "./_schema.js";

class DatabaseError extends Data.TaggedError("DatabaseError")<{ message: string; cause?: unknown }> {}

function databaseError(cause: unknown) {
  return new DatabaseError({ message: cause instanceof Error ? cause.message : "Database operation failed.", cause });
}

type Database = LibSQLDatabase<typeof schema>;
const initialization = Semaphore.makeUnsafe(1);
let database: Database | undefined;

function requiredEnv(name: string) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new DatabaseError({ message: `${name} is not configured.` });
  }
  return value;
}

function createDatabaseClient() {
  if (!isDev) {
    return createClient({
      url: requiredEnv("TURSO_DATABASE_URL"),
      authToken: requiredEnv("TURSO_AUTH_TOKEN"),
    });
  }

  const databasePath = process.env.ARCHBOARD_DEV_DB_PATH?.trim() || "dev.db";
  const url = databasePath === ":memory:" ? "file::memory:" : `file:${resolve(process.cwd(), databasePath)}`;
  return createClient({ url });
}

const getDatabase = initialization
  .withPermits(1)(
    Effect.gen(function* () {
      if (database) {
        return database;
      }

      const connection = yield* Effect.try({ try: createDatabaseClient, catch: databaseError }).pipe(
        Effect.withSpan("database.connectClient"),
      );
      const instance = drizzle(connection, { schema });

      if (isDev) {
        yield* Effect.tryPromise({
          try: async () => {
            await migrate(instance, { migrationsFolder: resolve(process.cwd(), "drizzle") });
            await instance
              .insert(users)
              .values({ id: devUserId, email: devUserEmail, createdAt: Date.now(), updatedAt: Date.now() })
              .onConflictDoNothing();
          },
          catch: databaseError,
        }).pipe(Effect.withSpan("database.migrateLocal"));
      }

      database = instance;
      return instance;
    }),
  )
  .pipe(Effect.withSpan("database.get"));

export function query<A>(operation: (db: Database) => Promise<A>, span: string) {
  return Effect.gen(function* () {
    const db = yield* getDatabase;
    return yield* Effect.tryPromise({ try: () => operation(db), catch: databaseError });
  }).pipe(Effect.withSpan(span));
}

export function projectCount(userId: string) {
  return Effect.gen(function* () {
    const result = yield* query(
      (db) => db.select({ count: count() }).from(projects).where(eq(projects.userId, userId)),
      "projects.countQuery",
    );
    return result[0]?.count ?? 0;
  }).pipe(Effect.withSpan("projects.count"));
}
