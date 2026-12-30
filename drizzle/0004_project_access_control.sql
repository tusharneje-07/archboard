ALTER TABLE `projects` ADD COLUMN `acl_version` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `project_collab_links` ADD COLUMN `role` text DEFAULT 'viewer' NOT NULL;
