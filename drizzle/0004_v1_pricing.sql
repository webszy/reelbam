PRAGMA defer_foreign_keys=ON;--> statement-breakpoint
CREATE TABLE `v1_billing_products_copy` AS SELECT * FROM `billing_products`;--> statement-breakpoint
DROP TABLE `billing_products`;--> statement-breakpoint
CREATE TABLE `billing_products` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`product_kind` text NOT NULL,
	`active` integer DEFAULT false NOT NULL,
	`metadata` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "billing_products_product_kind_check" CHECK("billing_products"."product_kind" in ('credit_pack', 'single_generation', 'subscription'))
);
--> statement-breakpoint
INSERT INTO `billing_products` ("id", "code", "name", "description", "product_kind", "active", "metadata", "created_at", "updated_at")
SELECT "id", "code", "name", "description", "product_kind", "active", "metadata", "created_at", "updated_at" FROM `v1_billing_products_copy`;--> statement-breakpoint
DROP TABLE `v1_billing_products_copy`;--> statement-breakpoint
CREATE UNIQUE INDEX `billing_products_code_unique` ON `billing_products` (`code`);--> statement-breakpoint
ALTER TABLE `billing_orders` ADD `product_snapshot` text;
