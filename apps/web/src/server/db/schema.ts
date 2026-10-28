import { sqliteTable, text, integer, real, index, uniqueIndex } from "drizzle-orm/sqlite-core";

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("emailVerified", { mode: "boolean" }).notNull().default(false),
  image: text("image"),
  createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updatedAt", { mode: "timestamp" }).notNull(),
  role: text("role").default("user"),
  banned: integer("banned", { mode: "boolean" }).default(false),
  banReason: text("banReason"),
  banExpires: integer("banExpires", { mode: "timestamp" }),
});

export const session = sqliteTable("session", {
  id: text("id").primaryKey(),
  expiresAt: integer("expiresAt", { mode: "timestamp" }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updatedAt", { mode: "timestamp" }).notNull(),
  ipAddress: text("ipAddress"),
  userAgent: text("userAgent"),
  userId: text("userId").notNull().references(() => user.id, { onDelete: "cascade" }),
  impersonatedBy: text("impersonatedBy"),
});

export const account = sqliteTable("account", {
  id: text("id").primaryKey(),
  accountId: text("accountId").notNull(),
  providerId: text("providerId").notNull(),
  userId: text("userId").notNull().references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("accessToken"),
  refreshToken: text("refreshToken"),
  idToken: text("idToken"),
  accessTokenExpiresAt: integer("accessTokenExpiresAt", { mode: "timestamp" }),
  refreshTokenExpiresAt: integer("refreshTokenExpiresAt", { mode: "timestamp" }),
  scope: text("scope"),
  password: text("password"),
  createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updatedAt", { mode: "timestamp" }).notNull(),
});

export const verification = sqliteTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: integer("expiresAt", { mode: "timestamp" }).notNull(),
  createdAt: integer("createdAt", { mode: "timestamp" }),
  updatedAt: integer("updatedAt", { mode: "timestamp" }),
});

export const passkey = sqliteTable("passkey", {
  id: text("id").primaryKey(),
  name: text("name"),
  publicKey: text("publicKey").notNull(),
  userId: text("userId").notNull().references(() => user.id, { onDelete: "cascade" }),
  credentialID: text("credentialID").notNull().unique(),
  counter: integer("counter").notNull().default(0),
  deviceType: text("deviceType").notNull().default("singleDevice"),
  backedUp: integer("backedUp", { mode: "boolean" }).notNull().default(false),
  transports: text("transports"),
  createdAt: integer("createdAt", { mode: "timestamp" }),
  aaguid: text("aaguid"),
});

export const invitations = sqliteTable("invitations", {
  id: text("id").primaryKey(),
  email: text("email"),
  token: text("token").notNull().unique(),
  role: text("role").notNull().default("user"),
  expiresAt: integer("expiresAt", { mode: "timestamp" }).notNull(),
  usedAt: integer("usedAt", { mode: "timestamp" }),
  createdBy: text("createdBy").references(() => user.id),
  createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
});

export const systemSettings = sqliteTable("system_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: integer("updatedAt", { mode: "timestamp" }).notNull(),
});

export const BROKER_ENUM = ["kite", "upstox"] as const;
export type BrokerType = (typeof BROKER_ENUM)[number];

export const userPreferences = sqliteTable("user_preferences", {
  userId: text("userId").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  data: text("data").notNull(),
  version: integer("version").notNull().default(1),
  revision: integer("revision").notNull().default(1),
  updatedAt: integer("updatedAt", { mode: "timestamp" }).notNull(),
  createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
});

export const userLayouts = sqliteTable("user_layouts", {
  userId: text("userId").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  data: text("data").notNull(),
  revision: integer("revision").notNull().default(1),
  updatedAt: integer("updatedAt", { mode: "timestamp" }).notNull(),
  createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
});

export const brokerAccounts = sqliteTable("broker_accounts", {
  id: text("id").primaryKey(),
  userId: text("userId").notNull().references(() => user.id, { onDelete: "cascade" }),
  broker: text("broker", { enum: ["kite", "upstox"] }).notNull(),
  label: text("label").notNull(),
  brokerUserId: text("brokerUserId"),
  brokerUserName: text("brokerUserName"),
  isDefault: integer("isDefault", { mode: "boolean" }).notNull().default(false),
  expired: integer("expired", { mode: "boolean" }).notNull().default(false),
  loginTime: text("loginTime"),
  lastVerifiedAt: integer("lastVerifiedAt"),
  keyId: text("keyId").notNull().default("v1"),
  salt: text("salt").notNull(),
  iv: text("iv").notNull(),
  authTag: text("authTag").notNull(),
  encryptedCredentials: text("encryptedCredentials").notNull(),
  updatedAt: integer("updatedAt", { mode: "timestamp" }).notNull(),
  createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
}, (table) => [
  index("broker_acc_user_broker_idx").on(table.userId, table.broker),
]);

export const journals = sqliteTable("journals", {
  id: text("id").primaryKey(),
  userId: text("userId").notNull().references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull().default("Default Journal"),
  isDefault: integer("isDefault", { mode: "boolean" }).notNull().default(true),
  calcMethod: text("calcMethod", { enum: ["fifo", "lifo", "wavg"] }).notNull().default("wavg"),
  currency: text("currency").notNull().default("INR"),
  timeZone: text("timeZone").notNull().default("Asia/Kolkata"),
  createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updatedAt", { mode: "timestamp" }).notNull(),
});

export const journalAccounts = sqliteTable("journal_accounts", {
  id: text("id").primaryKey(),
  journalId: text("journalId").notNull().references(() => journals.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  broker: text("broker").notNull().default("zerodha"),
  brokerAccountId: text("brokerAccountId"),
  lastSyncAt: integer("lastSyncAt", { mode: "timestamp" }),
  syncStatus: text("syncStatus", { enum: ["idle", "syncing", "success", "error"] }).notNull().default("idle"),
  syncError: text("syncError"),
  createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updatedAt", { mode: "timestamp" }).notNull(),
}, (table) => [
  index("journal_acc_journal_idx").on(table.journalId),
]);

export const journalExecutions = sqliteTable("journal_executions", {
  id: text("id").primaryKey(),
  journalAccountId: text("journalAccountId").notNull().references(() => journalAccounts.id, { onDelete: "cascade" }),
  brokerTradeId: text("brokerTradeId").notNull(),
  orderId: text("orderId"),
  symbol: text("symbol").notNull(),
  exchange: text("exchange").notNull().default("NSE"),
  assetClass: text("assetClass", { enum: ["equity", "option", "futures", "forex", "crypto", "cfd", "other"] }).notNull().default("equity"),
  side: text("side", { enum: ["buy", "sell"] }).notNull(),
  quantity: real("quantity").notNull(),
  price: real("price").notNull(),
  fee: real("fee").notNull().default(0),
  executedAt: integer("executedAt", { mode: "timestamp" }).notNull(),
  source: text("source", { enum: ["broker_sync", "csv_import", "manual"] }).notNull().default("csv_import"),
  rawPayload: text("rawPayload"),
  createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
}, (table) => [
  index("journal_exec_acc_idx").on(table.journalAccountId),
  index("journal_exec_symbol_idx").on(table.symbol),
  index("journal_exec_time_idx").on(table.executedAt),
  uniqueIndex("journal_exec_trade_id_uidx").on(table.journalAccountId, table.brokerTradeId),
]);

export const journalExecutionSplits = sqliteTable("journal_execution_splits", {
  id: text("id").primaryKey(),
  executionId: text("executionId").notNull().references(() => journalExecutions.id, { onDelete: "cascade" }),
  splitIndex: integer("splitIndex").notNull(),
  quantity: real("quantity").notNull(),
  customTradeId: text("customTradeId"),
  notes: text("notes"),
  createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
}, (table) => [
  index("journal_splits_exec_idx").on(table.executionId),
]);

export const journalTradeAnnotations = sqliteTable("journal_trade_annotations", {
  id: text("id").primaryKey(),
  journalId: text("journalId").notNull().references(() => journals.id, { onDelete: "cascade" }),
  tradeKey: text("tradeKey").notNull(),
  customName: text("customName"),
  tags: text("tags"),
  notes: text("notes"),
  stopLoss: real("stopLoss"),
  profitTarget: real("profitTarget"),
  createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updatedAt", { mode: "timestamp" }).notNull(),
}, (table) => [
  index("journal_anno_key_idx").on(table.journalId, table.tradeKey),
]);

export const journalTrades = sqliteTable("journal_trades", {
  id: text("id").primaryKey(),
  journalId: text("journalId").notNull().references(() => journals.id, { onDelete: "cascade" }),
  journalAccountId: text("journalAccountId").notNull().references(() => journalAccounts.id, { onDelete: "cascade" }),
  symbol: text("symbol").notNull(),
  exchange: text("exchange").notNull().default("NSE"),
  direction: text("direction", { enum: ["long", "short"] }).notNull(),
  status: text("status", { enum: ["open", "closed_win", "closed_loss", "closed_breakeven"] }).notNull(),
  quantity: real("quantity").notNull(),
  openQuantity: real("openQuantity").notNull().default(0),
  avgEntryPrice: real("avgEntryPrice").notNull(),
  avgExitPrice: real("avgExitPrice"),
  grossPnl: real("grossPnl").notNull().default(0),
  fees: real("fees").notNull().default(0),
  netPnl: real("netPnl").notNull().default(0),
  returnPct: real("returnPct").notNull().default(0),
  executionCount: integer("executionCount").notNull(),
  legsJson: text("legsJson").notNull(),
  openedAt: integer("openedAt", { mode: "timestamp" }).notNull(),
  closedAt: integer("closedAt", { mode: "timestamp" }),
  durationMs: integer("durationMs"),
  customName: text("customName"),
  notes: text("notes"),
  tags: text("tags"),
  updatedAt: integer("updatedAt", { mode: "timestamp" }).notNull(),
}, (table) => [
  index("journal_trades_journal_idx").on(table.journalId),
  index("journal_trades_acc_idx").on(table.journalAccountId),
  index("journal_trades_status_idx").on(table.status),
  index("journal_trades_time_idx").on(table.openedAt),
]);

export const journalCapitalLedger = sqliteTable("journal_capital_ledger", {
  id: text("id").primaryKey(),
  journalId: text("journalId").notNull().references(() => journals.id, { onDelete: "cascade" }),
  journalAccountId: text("journalAccountId").references(() => journalAccounts.id, { onDelete: "set null" }),
  eventType: text("eventType", { enum: ["initial_balance", "deposit", "withdrawal", "charges"] }).notNull(),
  amount: real("amount").notNull(),
  timestamp: integer("timestamp", { mode: "timestamp" }).notNull(),
  notes: text("notes"),
  createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updatedAt", { mode: "timestamp" }).notNull(),
}, (table) => [
  index("journal_capital_journal_idx").on(table.journalId),
  index("journal_capital_acc_idx").on(table.journalAccountId),
  index("journal_capital_time_idx").on(table.timestamp),
]);

export const userAlerts = sqliteTable(
  "user_alerts",
  {
    id: text("id").primaryKey(),
    userId: text("userId").notNull().references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    status: text("status").notNull().default("active"),
    target: text("target").notNull().default("symbol"),
    symbol: text("symbol"),
    listId: text("listId"),
    timeframe: text("timeframe").notNull().default("1D"),
    formula: text("formula").notNull(),
    alertType: text("alertType").notNull().default("script"),
    priceConfig: text("priceConfig"),
    plotConfig: text("plotConfig"),
    guardConditions: text("guardConditions"),
    frequency: text("frequency").notNull().default("once_per_minute"),
    sound: text("sound").notNull().default("glass"),
    notifyInApp: integer("notifyInApp", { mode: "boolean" }).notNull().default(true),
    notifyPush: integer("notifyPush", { mode: "boolean" }).notNull().default(true),
    messageTemplate: text("messageTemplate"),
    expiresAt: integer("expiresAt", { mode: "timestamp" }),
    lastTriggeredAt: integer("lastTriggeredAt", { mode: "timestamp" }),
    lastTriggerValue: real("lastTriggerValue"),
    lastSessionDate: text("lastSessionDate"),
    errorReason: text("errorReason"),
    triggerCount: integer("triggerCount").notNull().default(0),
    createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
    updatedAt: integer("updatedAt", { mode: "timestamp" }).notNull(),
  },
  (table) => [
    index("idx_user_alerts_user_id").on(table.userId),
    index("idx_user_alerts_status").on(table.status),
    index("idx_user_alerts_symbol").on(table.symbol),
  ],
);

export const alertLogs = sqliteTable(
  "alert_logs",
  {
    id: text("id").primaryKey(),
    alertId: text("alertId").notNull().references(() => userAlerts.id, { onDelete: "cascade" }),
    userId: text("userId").notNull().references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    symbol: text("symbol").notNull(),
    price: real("price").notNull(),
    message: text("message").notNull(),
    sound: text("sound").notNull(),
    timeframe: text("timeframe").notNull(),
    timestamp: integer("timestamp", { mode: "timestamp" }).notNull(),
  },
  (table) => [
    index("idx_alert_logs_user_ts").on(table.userId, table.timestamp),
    index("idx_alert_logs_alert_id").on(table.alertId),
  ],
);

export const pushSubscriptions = sqliteTable(
  "push_subscriptions",
  {
    id: text("id").primaryKey(),
    userId: text("userId").notNull().references(() => user.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("userAgent"),
    deviceName: text("deviceName"),
    createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
    updatedAt: integer("updatedAt", { mode: "timestamp" }).notNull(),
  },
  (table) => [
    index("idx_push_sub_user_id").on(table.userId),
    index("idx_push_sub_endpoint").on(table.endpoint),
  ],
);

export const scripts = sqliteTable(
  "scripts",
  {
    id: text("id").primaryKey(),
    userId: text("userId").notNull().references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    nameKey: text("nameKey").notNull(),
    source: text("source").notNull(),
    language: text("language").notNull().default("pine"),
    version: integer("version").notNull().default(1),
    isFavorite: integer("isFavorite", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
    updatedAt: integer("updatedAt", { mode: "timestamp" }).notNull(),
  },
  (table) => [
    index("scripts_user_updated_idx").on(table.userId, table.updatedAt),
    uniqueIndex("scripts_user_name_uidx").on(table.userId, table.nameKey),
  ],
);

export const scriptVersions = sqliteTable(
  "script_versions",
  {
    id: text("id").primaryKey(),
    scriptId: text("scriptId").notNull().references(() => scripts.id, { onDelete: "cascade" }),
    userId: text("userId").notNull().references(() => user.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    name: text("name").notNull(),
    source: text("source").notNull(),
    language: text("language").notNull().default("pine"),
    createdAt: integer("createdAt", { mode: "timestamp" }).notNull(),
  },
  (table) => [
    uniqueIndex("script_versions_script_version_uidx").on(table.scriptId, table.version),
    index("script_versions_user_script_idx").on(table.userId, table.scriptId),
  ],
);



