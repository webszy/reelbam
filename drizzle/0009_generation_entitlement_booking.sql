ALTER TABLE `video_generations` ADD `entitlement_order_id` text REFERENCES generation_entitlements(order_id)
  CONSTRAINT `video_generations_entitlement_charge_check` CHECK (entitlement_order_id IS NULL OR quoted_credits = 0);
--> statement-breakpoint
CREATE UNIQUE INDEX `video_generations_active_entitlement_unique` ON `video_generations` (`entitlement_order_id`)
  WHERE entitlement_order_id IS NOT NULL AND status != 'failed';
