-- D1 runs the migration in one transaction. Reinsert into the original parent name
-- after recreating its composite unique index so existing generation references resolve.
PRAGMA defer_foreign_keys=ON;--> statement-breakpoint
CREATE TABLE video_assets_0005_copy AS SELECT id, user_id, kind, object_key, content_type, byte_size, content_hash, hash_algorithm, status, created_at, expires_at FROM video_assets;--> statement-breakpoint
DROP TABLE video_assets;--> statement-breakpoint
CREATE TABLE `video_assets` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`template_id` text,
	`kind` text NOT NULL,
	`object_key` text NOT NULL,
	`content_type` text NOT NULL,
	`byte_size` integer NOT NULL,
	`width` integer,
	`height` integer,
	`duration_ms` integer,
	`content_hash` text NOT NULL,
	`hash_algorithm` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE cascade ON DELETE restrict,
	CONSTRAINT "video_assets_kind_check" CHECK("video_assets"."kind" in ('image', 'reference_video', 'input_audio', 'output_video', 'mock_fixture',
        'template_reference_image', 'template_reference_video', 'preview_image')),
	CONSTRAINT "video_assets_owner_check" CHECK(case when "video_assets"."kind" in ('template_reference_image','template_reference_video','preview_image')
      then "video_assets"."user_id" is null and "video_assets"."template_id" is not null and length("video_assets"."template_id") > 0
      else "video_assets"."user_id" is not null and "video_assets"."template_id" is null end),
	CONSTRAINT "video_assets_dimensions_check" CHECK(("video_assets"."width" is null and "video_assets"."height" is null) or
      (typeof("video_assets"."width") = 'integer' and "video_assets"."width" > 0 and typeof("video_assets"."height") = 'integer' and "video_assets"."height" > 0)),
	CONSTRAINT "video_assets_duration_check" CHECK("video_assets"."duration_ms" is null or (typeof("video_assets"."duration_ms") = 'integer' and "video_assets"."duration_ms" > 0)),
	CONSTRAINT "video_assets_status_check" CHECK("video_assets"."status" in ('pending', 'available', 'expired', 'deleted')),
	CONSTRAINT "video_assets_byte_size_check" CHECK("video_assets"."byte_size" >= 0),
	CONSTRAINT "video_assets_hash_algorithm_check" CHECK("video_assets"."hash_algorithm" in ('sha256')),
	CONSTRAINT "video_assets_content_hash_check" CHECK(length("video_assets"."content_hash") = 64),
	CONSTRAINT "video_assets_object_key_check" CHECK(length("video_assets"."object_key") > 0),
	CONSTRAINT "video_assets_content_type_check" CHECK(length("video_assets"."content_type") > 0)
);--> statement-breakpoint
CREATE UNIQUE INDEX `video_assets_object_key_unique` ON `video_assets` (`object_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `video_assets_id_user_id_unique` ON `video_assets` (`id`,`user_id`);--> statement-breakpoint
CREATE INDEX `video_assets_user_created_idx` ON `video_assets` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `video_assets_user_status_idx` ON `video_assets` (`user_id`,`status`);--> statement-breakpoint
CREATE INDEX `video_assets_input_expiry_idx` ON `video_assets` (`status`,`expires_at`) WHERE "video_assets"."kind" = 'image';--> statement-breakpoint
CREATE INDEX `video_generations_image_status_idx` ON `video_generations` (`image_asset_id`,`status`) WHERE "video_generations"."image_asset_id" is not null;--> statement-breakpoint
INSERT INTO video_assets (id, user_id, kind, object_key, content_type, byte_size, content_hash, hash_algorithm, status, created_at, expires_at)
SELECT id, user_id, kind, object_key, content_type, byte_size, content_hash, hash_algorithm, status, created_at, expires_at FROM video_assets_0005_copy;--> statement-breakpoint
DROP TABLE video_assets_0005_copy;
