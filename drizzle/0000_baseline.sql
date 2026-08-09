CREATE TABLE IF NOT EXISTS `connections` (
	`id` text PRIMARY KEY NOT NULL,
	`workflow_id` text NOT NULL,
	`source_node_id` text NOT NULL,
	`source_port` text NOT NULL,
	`target_node_id` text NOT NULL,
	`target_port` text NOT NULL,
	FOREIGN KEY (`workflow_id`) REFERENCES `workflows`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target_node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `connections_workflow_id_idx` ON `connections` (`workflow_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `connections_source_node_id_idx` ON `connections` (`source_node_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `connections_target_node_id_idx` ON `connections` (`target_node_id`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `connections_unique_edge_idx` ON `connections` (`workflow_id`,`source_node_id`,`source_port`,`target_node_id`,`target_port`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `files` (
	`id` text PRIMARY KEY NOT NULL,
	`node_id` text,
	`file_name` text NOT NULL,
	`file_path` text NOT NULL,
	`file_type` text NOT NULL,
	`extracted_text` text,
	`metadata` text,
	FOREIGN KEY (`node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `files_node_id_idx` ON `files` (`node_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `library_items` (
	`id` text PRIMARY KEY NOT NULL,
	`workflow_id` text,
	`source` text NOT NULL,
	`title` text NOT NULL,
	`content` text NOT NULL,
	`tags` text DEFAULT '[]',
	`metadata` text,
	`created_at` integer
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `library_items_source_idx` ON `library_items` (`source`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `library_items_workflow_id_idx` ON `library_items` (`workflow_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `library_items_created_at_idx` ON `library_items` (`created_at`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `nodes` (
	`id` text PRIMARY KEY NOT NULL,
	`workflow_id` text NOT NULL,
	`type` text NOT NULL,
	`position_x` real NOT NULL,
	`position_y` real NOT NULL,
	`config` text,
	`input_data` text,
	`output_data` text,
	`status` text DEFAULT 'idle',
	`error_message` text,
	FOREIGN KEY (`workflow_id`) REFERENCES `workflows`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `nodes_workflow_id_idx` ON `nodes` (`workflow_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `workflows` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text DEFAULT 'Untitled Workflow',
	`created_at` integer,
	`updated_at` integer,
	`canvas_state` text
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `workflows_updated_at_idx` ON `workflows` (`updated_at`);
