import type { Connection } from "@tursodatabase/serverless";

const schemaStatements = [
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
    workspace_id TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  )`,
  "CREATE INDEX IF NOT EXISTS idx_projects_user_updated ON projects(user_id, updated_at DESC)",
  `CREATE TABLE IF NOT EXISTS user_auth_tokens (
    user_id TEXT PRIMARY KEY,
    token TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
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
    PRIMARY KEY(project_id, user_id, format),
    FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  )`,
  "CREATE INDEX IF NOT EXISTS idx_project_shares_public ON project_shares(profile_hash, format)",
  `CREATE TABLE IF NOT EXISTS project_live_shares (
    project_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    share_id TEXT NOT NULL UNIQUE,
    enabled INTEGER NOT NULL DEFAULT 0,
    tools INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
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
    PRIMARY KEY(skill_id, version),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  )`,
  "CREATE INDEX IF NOT EXISTS idx_user_skills_owner ON user_skills(user_id, updated_at DESC)",
  "CREATE INDEX IF NOT EXISTS idx_user_skills_published ON user_skills(published_at DESC) WHERE published_at IS NOT NULL",
];

export async function ensureSchema(client: Connection) {
  await client.batch(schemaStatements, { mode: "write" });
}
