CREATE TABLE `research_proposals` (
	`id` text PRIMARY KEY NOT NULL,
	`workflow_id` text NOT NULL,
	`status` text NOT NULL,
	`manifest` text NOT NULL,
	`created_at` integer NOT NULL,
	`consumed_at` integer,
	`run_id` text,
	FOREIGN KEY (`workflow_id`) REFERENCES `workflows`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `research_proposals_workflow_idx` ON `research_proposals` (`workflow_id`);--> statement-breakpoint
ALTER TABLE `workflows` ADD `revision` integer DEFAULT 0 NOT NULL;