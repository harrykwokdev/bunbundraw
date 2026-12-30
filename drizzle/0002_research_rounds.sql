CREATE TABLE `research_rounds` (
	`id` text PRIMARY KEY NOT NULL,
	`workflow_id` text NOT NULL,
	`original_id` text NOT NULL,
	`answer_id` text,
	`created_at` integer NOT NULL,
	`ended_at` integer,
	`state` text NOT NULL,
	`journal` text NOT NULL,
	FOREIGN KEY (`workflow_id`) REFERENCES `workflows`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `research_rounds_workflow_idx` ON `research_rounds` (`workflow_id`,`original_id`,`created_at`);