CREATE TABLE `broker_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`broker` text NOT NULL,
	`label` text NOT NULL,
	`brokerUserId` text,
	`brokerUserName` text,
	`isDefault` integer DEFAULT false NOT NULL,
	`expired` integer DEFAULT false NOT NULL,
	`loginTime` text,
	`lastVerifiedAt` integer,
	`keyId` text DEFAULT 'v1' NOT NULL,
	`salt` text NOT NULL,
	`iv` text NOT NULL,
	`authTag` text NOT NULL,
	`encryptedCredentials` text NOT NULL,
	`updatedAt` integer NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `broker_acc_user_broker_idx` ON `broker_accounts` (`userId`,`broker`);--> statement-breakpoint
CREATE TABLE `user_layouts` (
	`userId` text PRIMARY KEY NOT NULL,
	`data` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`updatedAt` integer NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `user_preferences` (
	`userId` text PRIMARY KEY NOT NULL,
	`data` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`updatedAt` integer NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
