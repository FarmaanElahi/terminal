CREATE TABLE `journal_capital_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`journalId` text NOT NULL,
	`journalAccountId` text,
	`eventType` text NOT NULL,
	`amount` real NOT NULL,
	`timestamp` integer NOT NULL,
	`notes` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`journalId`) REFERENCES `journals`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`journalAccountId`) REFERENCES `journal_accounts`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `journal_capital_journal_idx` ON `journal_capital_ledger` (`journalId`);--> statement-breakpoint
CREATE INDEX `journal_capital_acc_idx` ON `journal_capital_ledger` (`journalAccountId`);--> statement-breakpoint
CREATE INDEX `journal_capital_time_idx` ON `journal_capital_ledger` (`timestamp`);