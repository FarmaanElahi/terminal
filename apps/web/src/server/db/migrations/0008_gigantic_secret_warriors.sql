CREATE TABLE `script_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`scriptId` text NOT NULL,
	`userId` text NOT NULL,
	`version` integer NOT NULL,
	`name` text NOT NULL,
	`source` text NOT NULL,
	`language` text DEFAULT 'pine' NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`scriptId`) REFERENCES `scripts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `script_versions_script_version_uidx` ON `script_versions` (`scriptId`,`version`);--> statement-breakpoint
CREATE INDEX `script_versions_user_script_idx` ON `script_versions` (`userId`,`scriptId`);--> statement-breakpoint
CREATE TABLE `scripts` (
	`id` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`name` text NOT NULL,
	`nameKey` text NOT NULL,
	`source` text NOT NULL,
	`language` text DEFAULT 'pine' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`isFavorite` integer DEFAULT false NOT NULL,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `scripts_user_updated_idx` ON `scripts` (`userId`,`updatedAt`);--> statement-breakpoint
CREATE UNIQUE INDEX `scripts_user_name_uidx` ON `scripts` (`userId`,`nameKey`);