CREATE TABLE `generation_purchase_refunds` (
	`order_id` text PRIMARY KEY NOT NULL,
	`charge_id` text NOT NULL,
	`refunded_amount` integer NOT NULL,
	`charge_amount` integer NOT NULL,
	`currency` text NOT NULL,
	`used_generation_id` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `billing_orders`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "generation_refund_amount_check" CHECK("generation_purchase_refunds"."refunded_amount" > 0 and "generation_purchase_refunds"."refunded_amount" <= "generation_purchase_refunds"."charge_amount")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `generation_purchase_refunds_charge_id_unique` ON `generation_purchase_refunds` (`charge_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `generation_purchase_refunds_used_generation_id_unique` ON `generation_purchase_refunds` (`used_generation_id`);--> statement-breakpoint
ALTER TABLE `billing_orders` ADD `checkout_completed_at` integer;