import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { z } from "zod";

import type { Metadata } from "../src/lib/validation.js";
import { metadataSchema } from "../src/lib/validation.js";
import { isDev } from "./env.js";
import { ensureSchema } from "./schema.js";

type Row = Metadata;
type InArgs = Array<unknown>;

interface DbResult {
  rows: Array<Row>;
  columns: Array<string>;
  columnTypes: Array<string>;
  rowsAffected: number;
  rowsRead: number;
  rowsWritten: number;
  queryDurationMs: number;
}

let tursoClient: Connection | undefined;
let sqliteDb: DatabaseSync | undefined;
let schemaPromise: Promise<void> | undefined;
let localEnvLoaded = false;

function loadLocalEnvFallback() {
  if (localEnvLoaded) {
    return;
  }
  localEnvLoaded = true;

  try {
    const envFile = readFileSync(resolve(process.cwd(), ".env"), "utf8");
    for (const line of envFile.split(/\r?\n/)) {
      const match = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      const key = match?.[1];
      let value = match?.[2];
      if (!key || value === undefined || process.env[key]) {
        continue;
      }
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      process.env[key] = value;
    }
  } catch {
    // Local dotenv files are optional; hosting platforms provide process.env.
  }
}

function requiredEnv(name: string) {
  loadLocalEnvFallback();
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is not configured.`);
  }
  return value;
}

// ---- Turso (production) ----
import type { Connection } from "@tursodatabase/serverless";
import { connect } from "@tursodatabase/serverless";

async function getTursoDb() {
  if (!tursoClient) {
    tursoClient = connect({
      url: requiredEnv("TURSO_DATABASE_URL"),
      authToken: requiredEnv("TURSO_AUTH_TOKEN"),
    });
  }
  schemaPromise ??= ensureSchema(tursoClient).catch((error: unknown) => {
    schemaPromise = undefined;
    throw error;
  });
  await schemaPromise;
  return tursoClient;
}

// ---- SQLite (development) ----
async function getSqliteDb() {
  if (!sqliteDb) {
    const sqlite = await import("node:sqlite");
    const databasePath = process.env.ARCHBOARD_DEV_DB_PATH?.trim() || "dev.db";
    const db = new sqlite.DatabaseSync(resolve(process.cwd(), databasePath));
    await ensureSqliteSchema(db);
    sqliteDb = db;
  }
  return sqliteDb;
}

async function ensureSqliteSchema(db: DatabaseSync) {
  const statements = [
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      presentation INTEGER NOT NULL DEFAULT 0,
      node_count INTEGER NOT NULL,
      compression_codec TEXT NOT NULL,
      compression_data TEXT NOT NULL,
      compression_original_size INTEGER NOT NULL,
      workspace_id TEXT
    )`,
    "CREATE INDEX IF NOT EXISTS idx_projects_user_updated ON projects(user_id, updated_at DESC)",
    `CREATE TABLE IF NOT EXISTS user_auth_tokens (
      user_id TEXT PRIMARY KEY,
      token TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL
    )`,
    "CREATE INDEX IF NOT EXISTS idx_user_auth_tokens_token ON user_auth_tokens(token)",
    `CREATE TABLE IF NOT EXISTS project_shares (
      project_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      profile_hash TEXT NOT NULL,
      format TEXT NOT NULL,
      artifact TEXT NOT NULL,
      revision TEXT NOT NULL,
      source_updated_at INTEGER NOT NULL,
      published_at INTEGER NOT NULL,
      PRIMARY KEY(project_id, user_id, format)
    )`,
    "CREATE INDEX IF NOT EXISTS idx_project_shares_public ON project_shares(profile_hash, format)",
    `CREATE TABLE IF NOT EXISTS project_live_shares (
      project_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      share_id TEXT NOT NULL UNIQUE,
      enabled INTEGER NOT NULL DEFAULT 0,
      tools INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    )`,
    "CREATE INDEX IF NOT EXISTS idx_project_live_shares_share ON project_live_shares(share_id, enabled)",
    `CREATE TABLE IF NOT EXISTS user_skills (
      skill_id TEXT NOT NULL,
      version TEXT NOT NULL,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      published_at INTEGER,
      PRIMARY KEY(skill_id, version)
    )`,
    "CREATE INDEX IF NOT EXISTS idx_user_skills_owner ON user_skills(user_id, updated_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_user_skills_published ON user_skills(published_at DESC) WHERE published_at IS NOT NULL",
  ];
  for (const stmt of statements) {
    db.exec(stmt);
  }
}

export async function getDb() {
  if (isDev) {
    return getSqliteDb();
  }
  return getTursoDb();
}

export async function execute(sql: string, args: InArgs = []): Promise<DbResult> {
  if (isDev) {
    const db = await getSqliteDb();
    const stmt = db.prepare(sql);
    const normalizedArgs = z
      .array(z.union([z.string(), z.number(), z.bigint(), z.instanceof(Uint8Array), z.null()]))
      .parse(args);
    const isWrite = /^(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER)/i.test(sql.trim());
    const writeResult = isWrite ? stmt.run(...normalizedArgs) : undefined;
    const rows = isWrite ? [] : stmt.all(...normalizedArgs);
    return {
      rows,
      columns: [],
      columnTypes: [],
      rowsAffected: Number(writeResult?.changes ?? rows.length),
      rowsRead: rows.length,
      rowsWritten: 0,
      queryDurationMs: 0,
    };
  }
  const results: unknown = await (await getTursoDb()).batch([{ sql, args }]);
  return (
    z
      .array(
        z.object({
          rows: z.array(metadataSchema),
          columns: z.array(z.string()),
          columnTypes: z.array(z.string()),
          rowsAffected: z.number(),
          rowsRead: z.number().optional().default(0),
          rowsWritten: z.number().optional().default(0),
          queryDurationMs: z.number().optional().default(0),
        }),
      )
      .min(1)
      .parse(results)[0] ??
    (() => {
      throw new Error("Database returned no result.");
    })()
  );
}

export function row<T>(schema: z.ZodType<T>, value: Row | undefined): T | undefined {
  return value === undefined ? undefined : schema.parse(value);
}

export function rows<T>(schema: z.ZodType<T>, values: Array<Row>): Array<T> {
  return values.map((value) => schema.parse(value));
}
