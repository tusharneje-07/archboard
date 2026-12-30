import { sql } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email"),
  workspaceState: text("workspace_state"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const projects = sqliteTable(
  "projects",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    presentation: integer("presentation", { mode: "boolean" }).notNull().default(false),
    nodeCount: integer("node_count").notNull(),
    compressionCodec: text("compression_codec").notNull(),
    compressionData: text("compression_data").notNull(),
    compressionOriginalSize: integer("compression_original_size").notNull(),
    workspaceId: text("workspace_id"),
    aclVersion: integer("acl_version").notNull().default(0),
  },
  (table) => [index("idx_projects_user_updated").on(table.userId, table.updatedAt)],
);

export const userAuthTokens = sqliteTable(
  "user_auth_tokens",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [unique("user_auth_tokens_token_unique").on(table.token)],
);

export const projectShares = sqliteTable(
  "project_shares",
  {
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    profileHash: text("profile_hash").notNull(),
    format: text("format", { enum: ["png", "svg"] }).notNull(),
    artifact: text("artifact").notNull(),
    revision: text("revision").notNull(),
    sourceUpdatedAt: integer("source_updated_at").notNull(),
    publishedAt: integer("published_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.userId, table.format] }),
    index("idx_project_shares_public").on(table.profileHash, table.format),
  ],
);

export const projectLiveShares = sqliteTable(
  "project_live_shares",
  {
    projectId: text("project_id")
      .primaryKey()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    shareId: text("share_id").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
    tools: integer("tools", { mode: "boolean" }).notNull().default(false),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [unique("project_live_shares_share_id_unique").on(table.shareId)],
);

export const userSkills = sqliteTable(
  "user_skills",
  {
    skillId: text("skill_id").notNull(),
    version: text("version").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    content: text("content").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    publishedAt: integer("published_at"),
  },
  (table) => [
    primaryKey({ columns: [table.skillId, table.version] }),
    index("idx_user_skills_owner").on(table.userId, table.updatedAt),
    index("idx_user_skills_published")
      .on(table.publishedAt)
      .where(sql`${table.publishedAt} IS NOT NULL`),
  ],
);

export const projectCollaborators = sqliteTable(
  "project_collaborators",
  {
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    role: text("role", { enum: ["viewer", "editor"] })
      .notNull()
      .default("editor"),
    invitedBy: text("invited_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.email] }),
    index("idx_project_collaborators_email").on(table.email),
    index("idx_project_collaborators_user").on(table.userId),
  ],
);

export const projectCollabLinks = sqliteTable(
  "project_collab_links",
  {
    projectId: text("project_id")
      .primaryKey()
      .references(() => projects.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
    role: text("role", { enum: ["viewer", "editor"] })
      .notNull()
      .default("viewer"),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [unique("project_collab_links_token_unique").on(table.token)],
);

export const schema = {
  users,
  projects,
  userAuthTokens,
  projectShares,
  projectLiveShares,
  userSkills,
  projectCollaborators,
  projectCollabLinks,
};
