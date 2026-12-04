CREATE TABLE `generation_entitlements` (
	`order_id` text PRIMARY KEY NOT NULL,
	`template_id` text NOT NULL,
	`consumed_generation_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `billing_orders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `generation_entitlements_consumed_generation_id_unique` ON `generation_entitlements` (`consumed_generation_id`);--> statement-breakpoint
PRAGMA defer_foreign_keys=ON;--> statement-breakpoint
CREATE TABLE `copy_billing_orders` AS SELECT * FROM `billing_orders`;--> statement-breakpoint
DROP TABLE `billing_orders`;--> statement-breakpoint
CREATE TABLE `billing_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`product_id` text NOT NULL,
	`price_id` text NOT NULL,
	`customer_id` text,
	`subscription_id` text,
	`status` text NOT NULL,
	`amount` integer NOT NULL,
	`currency` text NOT NULL,
	`provider_paid_amount` integer,
	`refund_version` integer DEFAULT 0 NOT NULL,
	`product_name_snapshot` text NOT NULL,
	`product_snapshot` text,
	`price_code_snapshot` text NOT NULL,
	`entitlement_snapshot` text NOT NULL,
	`provider` text NOT NULL,
	`provider_checkout_id` text,
	`fulfilled_at` integer,
	`checkout_expires_at` integer,
	`provider_checkout_url` text,
	`provider_order_id` text,
	`checkout_idempotency_key` text,
	`failure_code` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`paid_at` integer,
	`failed_at` integer,
	`expired_at` integer,
	`refunded_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE cascade ON DELETE restrict,
	FOREIGN KEY (`product_id`) REFERENCES `billing_products`(`id`) ON UPDATE cascade ON DELETE restrict,
	FOREIGN KEY (`price_id`) REFERENCES `billing_prices`(`id`) ON UPDATE cascade ON DELETE restrict,
	FOREIGN KEY (`customer_id`) REFERENCES `billing_customers`(`id`) ON UPDATE cascade ON DELETE restrict,
	FOREIGN KEY (`subscription_id`) REFERENCES `billing_subscriptions`(`id`) ON UPDATE cascade ON DELETE restrict,
	CONSTRAINT "billing_orders_status_check" CHECK("billing_orders"."status" in ('pending', 'paid', 'failed', 'expired', 'refunded', 'partially_refunded')),
	CONSTRAINT "billing_orders_amount_check" CHECK("billing_orders"."amount" > 0),
	CONSTRAINT "billing_orders_provider_paid_amount_check" CHECK("billing_orders"."provider_paid_amount" is null or "billing_orders"."provider_paid_amount" > 0),
	CONSTRAINT "billing_orders_refund_version_check" CHECK("billing_orders"."refund_version" >= 0),
	CONSTRAINT "billing_orders_currency_check" CHECK(length("billing_orders"."currency") = 3 and "billing_orders"."currency" = upper("billing_orders"."currency")),
	CONSTRAINT "billing_orders_provider_check" CHECK("billing_orders"."provider" in ('creem', 'stripe'))
);
--> statement-breakpoint
INSERT INTO `billing_orders`("id", "user_id", "product_id", "price_id", "customer_id", "subscription_id", "status", "amount", "currency", "provider_paid_amount", "refund_version", "product_name_snapshot", "product_snapshot", "price_code_snapshot", "entitlement_snapshot", "provider", "provider_checkout_id", "provider_checkout_url", "provider_order_id", "checkout_idempotency_key", "failure_code", "created_at", "updated_at", "paid_at", "failed_at", "expired_at", "refunded_at") SELECT "id", "user_id", "product_id", "price_id", "customer_id", "subscription_id", "status", "amount", "currency", "provider_paid_amount", "refund_version", "product_name_snapshot", "product_snapshot", "price_code_snapshot", "entitlement_snapshot", "provider", "provider_checkout_id", "provider_checkout_url", "provider_order_id", "checkout_idempotency_key", "failure_code", "created_at", "updated_at", "paid_at", "failed_at", "expired_at", "refunded_at" FROM `copy_billing_orders`;--> statement-breakpoint
DROP TABLE `copy_billing_orders`;--> statement-breakpoint
CREATE UNIQUE INDEX `billing_orders_provider_checkout_id_unique` ON `billing_orders` (`provider`,`provider_checkout_id`) WHERE "billing_orders"."provider_checkout_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `billing_orders_provider_order_id_unique` ON `billing_orders` (`provider`,`provider_order_id`) WHERE "billing_orders"."provider_order_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `billing_orders_user_checkout_idempotency_key_unique` ON `billing_orders` (`user_id`,`checkout_idempotency_key`) WHERE "billing_orders"."checkout_idempotency_key" is not null;--> statement-breakpoint
CREATE INDEX `billing_orders_user_id_idx` ON `billing_orders` (`user_id`);--> statement-breakpoint
CREATE INDEX `billing_orders_product_id_idx` ON `billing_orders` (`product_id`);--> statement-breakpoint
CREATE INDEX `billing_orders_price_id_idx` ON `billing_orders` (`price_id`);--> statement-breakpoint
CREATE INDEX `billing_orders_customer_id_idx` ON `billing_orders` (`customer_id`);--> statement-breakpoint
CREATE INDEX `billing_orders_subscription_id_idx` ON `billing_orders` (`subscription_id`);--> statement-breakpoint
CREATE INDEX `billing_orders_status_idx` ON `billing_orders` (`status`);--> statement-breakpoint
CREATE TABLE `copy_billing_prices` AS SELECT * FROM `billing_prices`;--> statement-breakpoint
DROP TABLE `billing_prices`;--> statement-breakpoint
CREATE TABLE `billing_prices` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`code` text NOT NULL,
	`billing_type` text NOT NULL,
	`billing_interval` text,
	`interval_count` integer,
	`amount` integer NOT NULL,
	`currency` text NOT NULL,
	`provider` text NOT NULL,
	`provider_product_id` text,
	`provider_price_id` text,
	`active` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `billing_products`(`id`) ON UPDATE cascade ON DELETE restrict,
	CONSTRAINT "billing_prices_billing_type_check" CHECK("billing_prices"."billing_type" in ('one_time', 'recurring')),
	CONSTRAINT "billing_prices_interval_check" CHECK((
        ("billing_prices"."billing_type" = 'one_time'
          and "billing_prices"."billing_interval" is null
          and "billing_prices"."interval_count" is null)
        or ("billing_prices"."billing_type" = 'recurring'
          and "billing_prices"."billing_interval" in ('month', 'year')
          and "billing_prices"."interval_count" >= 1)
      )),
	CONSTRAINT "billing_prices_amount_check" CHECK("billing_prices"."amount" > 0),
	CONSTRAINT "billing_prices_currency_check" CHECK(length("billing_prices"."currency") = 3 and "billing_prices"."currency" = upper("billing_prices"."currency")),
	CONSTRAINT "billing_prices_provider_check" CHECK("billing_prices"."provider" in ('creem', 'stripe'))
);
--> statement-breakpoint
INSERT INTO `billing_prices`("id", "product_id", "code", "billing_type", "billing_interval", "interval_count", "amount", "currency", "provider", "provider_product_id", "provider_price_id", "active", "created_at", "updated_at") SELECT "id", "product_id", "code", "billing_type", "billing_interval", "interval_count", "amount", "currency", "provider", "provider_product_id", "provider_price_id", "active", "created_at", "updated_at" FROM `copy_billing_prices`;--> statement-breakpoint
DROP TABLE `copy_billing_prices`;--> statement-breakpoint
CREATE UNIQUE INDEX `billing_prices_code_unique` ON `billing_prices` (`code`);--> statement-breakpoint
CREATE UNIQUE INDEX `billing_prices_provider_price_id_unique` ON `billing_prices` (`provider`,`provider_price_id`) WHERE "billing_prices"."provider_price_id" is not null;--> statement-breakpoint
CREATE INDEX `billing_prices_product_id_idx` ON `billing_prices` (`product_id`);--> statement-breakpoint
CREATE TABLE `copy_billing_webhook_events` AS SELECT * FROM `billing_webhook_events`;--> statement-breakpoint
DROP TABLE `billing_webhook_events`;--> statement-breakpoint
CREATE TABLE `billing_webhook_events` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`provider_event_id` text NOT NULL,
	`event_type` text NOT NULL,
	`status` text NOT NULL,
	`payload_hash` text NOT NULL,
	`attempt_count` integer DEFAULT 0 NOT NULL,
	`error_code` text,
	`created_at` integer NOT NULL,
	`processed_at` integer,
	`updated_at` integer NOT NULL,
	CONSTRAINT "billing_webhook_events_provider_check" CHECK("billing_webhook_events"."provider" in ('creem', 'stripe')),
	CONSTRAINT "billing_webhook_events_status_check" CHECK("billing_webhook_events"."status" in ('received', 'processing', 'processed', 'failed')),
	CONSTRAINT "billing_webhook_events_attempt_count_check" CHECK("billing_webhook_events"."attempt_count" >= 0)
);
--> statement-breakpoint
INSERT INTO `billing_webhook_events`("id", "provider", "provider_event_id", "event_type", "status", "payload_hash", "attempt_count", "error_code", "created_at", "processed_at", "updated_at") SELECT "id", "provider", "provider_event_id", "event_type", "status", "payload_hash", "attempt_count", "error_code", "created_at", "processed_at", "updated_at" FROM `copy_billing_webhook_events`;--> statement-breakpoint
DROP TABLE `copy_billing_webhook_events`;--> statement-breakpoint
CREATE UNIQUE INDEX `billing_webhook_events_provider_event_id_unique` ON `billing_webhook_events` (`provider`,`provider_event_id`);--> statement-breakpoint
CREATE INDEX `billing_webhook_events_status_idx` ON `billing_webhook_events` (`status`);
