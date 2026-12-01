ALTER TABLE `video_generations` ADD `template_id` text;--> statement-breakpoint
ALTER TABLE `video_generations` ADD `template_slug` text;--> statement-breakpoint
ALTER TABLE `video_generations` ADD `template_title` text;--> statement-breakpoint
ALTER TABLE `video_generations` ADD `template_version` integer;--> statement-breakpoint
ALTER TABLE `video_generations` ADD `estimated_cost_micros` integer;--> statement-breakpoint
ALTER TABLE `video_generations` ADD `single_price_cents` integer;--> statement-breakpoint
ALTER TABLE `video_generations` ADD `retail_currency` text;--> statement-breakpoint
ALTER TABLE `video_generations` ADD `provider_phase` text;--> statement-breakpoint
ALTER TABLE `video_generations` ADD `started_at` integer;--> statement-breakpoint
CREATE INDEX `video_generations_cost_day_idx` ON `video_generations` (`created_at`) WHERE "video_generations"."estimated_cost_micros" is not null;