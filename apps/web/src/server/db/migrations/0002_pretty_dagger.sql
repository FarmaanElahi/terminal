CREATE TABLE `journal_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`journalId` text NOT NULL,
	`label` text NOT NULL,
	`broker` text DEFAULT 'zerodha' NOT NULL,
	`brokerAccountId` text,
	`lastSyncAt` integer,
	`syncStatus` text DEFAULT 'idle' NOT NULL,
	`syncError` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`journalId`) REFERENCES `journals`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `journal_acc_journal_idx` ON `journal_accounts` (`journalId`);--> statement-breakpoint
CREATE TABLE `journal_execution_splits` (
	`id` text PRIMARY KEY NOT NULL,
	`executionId` text NOT NULL,
	`splitIndex` integer NOT NULL,
	`quantity` real NOT NULL,
	`customTradeId` text,
	`notes` text,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`executionId`) REFERENCES `journal_executions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `journal_splits_exec_idx` ON `journal_execution_splits` (`executionId`);--> statement-breakpoint
CREATE TABLE `journal_executions` (
	`id` text PRIMARY KEY NOT NULL,
	`journalAccountId` text NOT NULL,
	`brokerTradeId` text NOT NULL,
	`orderId` text,
	`symbol` text NOT NULL,
	`exchange` text DEFAULT 'NSE' NOT NULL,
	`assetClass` text DEFAULT 'equity' NOT NULL,
	`side` text NOT NULL,
	`quantity` real NOT NULL,
	`price` real NOT NULL,
	`fee` real DEFAULT 0 NOT NULL,
	`executedAt` integer NOT NULL,
	`source` text DEFAULT 'csv_import' NOT NULL,
	`rawPayload` text,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`journalAccountId`) REFERENCES `journal_accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `journal_exec_acc_idx` ON `journal_executions` (`journalAccountId`);--> statement-breakpoint
CREATE INDEX `journal_exec_symbol_idx` ON `journal_executions` (`symbol`);--> statement-breakpoint
CREATE INDEX `journal_exec_time_idx` ON `journal_executions` (`executedAt`);--> statement-breakpoint
CREATE UNIQUE INDEX `journal_exec_trade_id_uidx` ON `journal_executions` (`journalAccountId`,`brokerTradeId`);--> statement-breakpoint
CREATE TABLE `journal_trade_annotations` (
	`id` text PRIMARY KEY NOT NULL,
	`journalId` text NOT NULL,
	`tradeKey` text NOT NULL,
	`customName` text,
	`tags` text,
	`notes` text,
	`stopLoss` real,
	`profitTarget` real,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`journalId`) REFERENCES `journals`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `journal_anno_key_idx` ON `journal_trade_annotations` (`journalId`,`tradeKey`);--> statement-breakpoint
CREATE TABLE `journal_trades` (
	`id` text PRIMARY KEY NOT NULL,
	`journalId` text NOT NULL,
	`journalAccountId` text NOT NULL,
	`symbol` text NOT NULL,
	`exchange` text DEFAULT 'NSE' NOT NULL,
	`direction` text NOT NULL,
	`status` text NOT NULL,
	`quantity` real NOT NULL,
	`openQuantity` real DEFAULT 0 NOT NULL,
	`avgEntryPrice` real NOT NULL,
	`avgExitPrice` real,
	`grossPnl` real DEFAULT 0 NOT NULL,
	`fees` real DEFAULT 0 NOT NULL,
	`netPnl` real DEFAULT 0 NOT NULL,
	`returnPct` real DEFAULT 0 NOT NULL,
	`executionCount` integer NOT NULL,
	`legsJson` text NOT NULL,
	`openedAt` integer NOT NULL,
	`closedAt` integer,
	`durationMs` integer,
	`customName` text,
	`notes` text,
	`tags` text,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`journalId`) REFERENCES `journals`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`journalAccountId`) REFERENCES `journal_accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `journal_trades_journal_idx` ON `journal_trades` (`journalId`);--> statement-breakpoint
CREATE INDEX `journal_trades_acc_idx` ON `journal_trades` (`journalAccountId`);--> statement-breakpoint
CREATE INDEX `journal_trades_status_idx` ON `journal_trades` (`status`);--> statement-breakpoint
CREATE INDEX `journal_trades_time_idx` ON `journal_trades` (`openedAt`);--> statement-breakpoint
CREATE TABLE `journals` (
	`id` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`name` text DEFAULT 'Default Journal' NOT NULL,
	`isDefault` integer DEFAULT true NOT NULL,
	`calcMethod` text DEFAULT 'wavg' NOT NULL,
	`currency` text DEFAULT 'INR' NOT NULL,
	`timeZone` text DEFAULT 'Asia/Kolkata' NOT NULL,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
