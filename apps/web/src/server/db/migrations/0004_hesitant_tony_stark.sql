CREATE TABLE `alert_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`alertId` text NOT NULL,
	`userId` text NOT NULL,
	`name` text NOT NULL,
	`symbol` text NOT NULL,
	`price` real NOT NULL,
	`message` text NOT NULL,
	`sound` text NOT NULL,
	`timeframe` text NOT NULL,
	`timestamp` integer NOT NULL,
	FOREIGN KEY (`alertId`) REFERENCES `user_alerts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_alert_logs_user_ts` ON `alert_logs` (`userId`,`timestamp`);--> statement-breakpoint
CREATE INDEX `idx_alert_logs_alert_id` ON `alert_logs` (`alertId`);--> statement-breakpoint
CREATE TABLE `push_subscriptions` (
	`id` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`endpoint` text NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`userAgent` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `push_subscriptions_endpoint_unique` ON `push_subscriptions` (`endpoint`);--> statement-breakpoint
CREATE INDEX `idx_push_sub_user_id` ON `push_subscriptions` (`userId`);--> statement-breakpoint
CREATE INDEX `idx_push_sub_endpoint` ON `push_subscriptions` (`endpoint`);--> statement-breakpoint
CREATE TABLE `user_alerts` (
	`id` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`status` text DEFAULT 'active' NOT NULL,
	`target` text DEFAULT 'symbol' NOT NULL,
	`symbol` text,
	`listId` text,
	`timeframe` text DEFAULT '1D' NOT NULL,
	`formula` text NOT NULL,
	`guardConditions` text,
	`frequency` text DEFAULT 'once_per_minute' NOT NULL,
	`sound` text DEFAULT 'glass' NOT NULL,
	`notifyInApp` integer DEFAULT true NOT NULL,
	`notifyPush` integer DEFAULT true NOT NULL,
	`messageTemplate` text,
	`expiresAt` integer,
	`lastTriggeredAt` integer,
	`lastTriggerValue` real,
	`lastSessionDate` text,
	`errorReason` text,
	`triggerCount` integer DEFAULT 0 NOT NULL,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_user_alerts_user_id` ON `user_alerts` (`userId`);--> statement-breakpoint
CREATE INDEX `idx_user_alerts_status` ON `user_alerts` (`status`);--> statement-breakpoint
CREATE INDEX `idx_user_alerts_symbol` ON `user_alerts` (`symbol`);