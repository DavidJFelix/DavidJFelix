CREATE TABLE `review_runs` (
	`run_id` text PRIMARY KEY NOT NULL,
	`pull_request_key` text NOT NULL,
	`head_sha` text NOT NULL,
	`check_run_id` integer NOT NULL,
	`status` text NOT NULL,
	`reported_finding_count` integer NOT NULL,
	`highest_reported_severity` text,
	`started_at` integer NOT NULL,
	`finished_at` integer
);
--> statement-breakpoint
CREATE INDEX `review_runs_pull_request_key_started_at_idx` ON `review_runs` (`pull_request_key`,`started_at`);