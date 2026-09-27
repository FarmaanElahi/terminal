/**
 * Per-account broker metadata and credential management.
 * Credentials are encrypted at rest on the server via AES-256-GCM.
 * No plaintext access tokens or secrets are stored in localStorage.
 * Zero non-null assertions (!).
 */

export const KITE_ACCOUNTS_STORAGE_KEY = "terminal:kite-accounts";
export const KITE_SETTINGS_STORAGE_KEY = "terminal:kite-settings";

export interface KiteAccount {
  /** Stable uuid. */
  id: string;
  /** Human label shown in the account picker and settings. */
  label: string;
  broker?: "kite" | "upstox";
  /** Masked key for safe UI display (e.g. "kit****123"). */
  maskedApiKey?: string;
  /** Ephemeral raw apiKey (only during initial creation/login before cloud encryption). */
  apiKey?: string;
  /** Ephemeral raw apiSecret (only during initial creation/login before cloud encryption). */
  apiSecret?: string;
  accessToken?: string;
  publicToken?: string;
  userId?: string;
  userName?: string;
  brokerUserId?: string;
  brokerUserName?: string;
  /** Kite returns this as a string in IST: "YYYY-MM-DD HH:mm:ss". */
  loginTime?: string;
  /** Epoch ms of the last successful token verification. */
  lastVerifiedAt?: number;
  /** True after a 403 TokenException; cleared on next successful login. */
  expired?: boolean;
  isDefault?: boolean;
}

export interface KiteSettings {
  defaultAccountId?: string | null;
}

function notifyAccountsChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("terminal:kite-accounts-changed"));
  }
}

function notifySettingsChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("terminal:kite-settings-changed"));
  }
}

/**
 * Fetches sanitized accounts from the encrypted server vault.
 */
export async function fetchAccountsFromServer(): Promise<KiteAccount[]> {
  try {
    const res = await fetch("/api/broker/accounts");
    if (!res.ok) return [];
    const json = (await res.json()) as { ok: boolean; accounts?: KiteAccount[] };
    if (!json.ok || !Array.isArray(json.accounts)) return [];
    return json.accounts.map((a) => ({
      ...a,
      userId: a.userId ?? a.brokerUserId,
      userName: a.userName ?? a.brokerUserName,
    }));
  } catch (err) {
    console.warn("[kite-accounts] fetchAccountsFromServer error:", err);
    return [];
  }
}

/**
 * Creates an encrypted broker account on the server.
 */
export async function createAccountOnServer(account: {
  label: string;
  apiKey: string;
  apiSecret: string;
  broker?: string;
  isDefault?: boolean;
}): Promise<KiteAccount> {
  const res = await fetch("/api/broker/accounts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(account),
  });

  const json = (await res.json()) as { ok: boolean; account?: KiteAccount; error?: string };
  if (!res.ok || !json.ok || !json.account) {
    throw new Error(json.error || "Failed to create broker account");
  }

  notifyAccountsChanged();
  return json.account;
}

/**
 * Updates an encrypted broker account on the server.
 */
export async function updateAccountOnServer(
  id: string,
  patch: {
    label?: string;
    apiKey?: string;
    apiSecret?: string;
    isDefault?: boolean;
  },
): Promise<KiteAccount> {
  const res = await fetch(`/api/broker/accounts/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });

  const json = (await res.json()) as { ok: boolean; account?: KiteAccount; error?: string };
  if (!res.ok || !json.ok || !json.account) {
    throw new Error(json.error || "Failed to update broker account");
  }

  notifyAccountsChanged();
  return json.account;
}

/**
 * Deletes an encrypted broker account from the server.
 */
export async function deleteAccountOnServer(id: string): Promise<void> {
  const res = await fetch(`/api/broker/accounts/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    throw new Error("Failed to delete broker account");
  }
  notifyAccountsChanged();
}

/**
 * Reads local cached accounts (fallback / legacy migration source).
 */
export function listAccounts(): KiteAccount[] {
  if (typeof window === "undefined" || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(KITE_ACCOUNTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isKiteAccount);
  } catch {
    return [];
  }
}

export function setAccounts(accounts: KiteAccount[]): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem(KITE_ACCOUNTS_STORAGE_KEY, JSON.stringify(accounts));
    notifyAccountsChanged();
  } catch (err) {
    console.error("[kite-accounts] failed to persist accounts:", err);
  }
}

export function getAccount(id: string): KiteAccount | undefined {
  const all = listAccounts();
  return all.find((a) => a.id === id);
}

export function addAccount(account: Omit<KiteAccount, "id">): KiteAccount {
  const id = typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `kite_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const created: KiteAccount = { id, ...account };
  const all = listAccounts();
  all.push(created);
  setAccounts(all);
  return created;
}

export function updateAccount(
  id: string,
  patch: Partial<Omit<KiteAccount, "id">>,
): KiteAccount | undefined {
  const all = listAccounts();
  const i = all.findIndex((a) => a.id === id);
  if (i === -1) return undefined;
  const current = all[i];
  if (!current) return undefined;
  const next: KiteAccount = { ...current, ...patch, id };
  all[i] = next;
  setAccounts(all);
  return next;
}

export function removeAccount(id: string): void {
  const all = listAccounts();
  setAccounts(all.filter((a) => a.id !== id));
}

export function getKiteSettings(): KiteSettings {
  if (typeof window === "undefined" || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(KITE_SETTINGS_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as KiteSettings;
  } catch {
    return {};
  }
}

export function setKiteSettings(settings: KiteSettings): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem(KITE_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    notifySettingsChanged();
  } catch (err) {
    console.error("[kite-accounts] failed to persist settings:", err);
  }
}

function isKiteAccount(v: unknown): v is KiteAccount {
  if (v === null || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return typeof o.id === "string" && typeof o.label === "string";
}

/**
 * "Today's 06:00 IST" as a Unix epoch (ms). Kite invalidates tokens at 06:00 IST
 * every morning.
 * IST is UTC+5:30.
 */
export function todaysIstSixAmEpochMs(referenceMs: number = Date.now()): number {
  const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
  const istNow = new Date(referenceMs + IST_OFFSET_MS);
  const istY = istNow.getUTCFullYear();
  const istM = istNow.getUTCMonth();
  const istD = istNow.getUTCDate();
  return Date.UTC(istY, istM, istD, 6, 0, 0) - IST_OFFSET_MS;
}

/**
 * Returns true if lastVerifiedAt or loginTime predates today's 06:00 IST cutoff or is missing.
 */
export function isTokenStale(
  account: Pick<KiteAccount, "lastVerifiedAt" | "expired" | "loginTime">,
  now: number = Date.now(),
): boolean {
  if (account.expired === true) return true;
  if (typeof account.lastVerifiedAt === "number") {
    return account.lastVerifiedAt < todaysIstSixAmEpochMs(now);
  }
  if (account.loginTime) {
    const timeStr = account.loginTime.includes("T")
      ? account.loginTime
      : account.loginTime.replace(" ", "T") + "+05:30";
    const parsed = Date.parse(timeStr);
    if (!Number.isNaN(parsed)) {
      return parsed < todaysIstSixAmEpochMs(now);
    }
  }
  return true;
}

/**
 * Returns true if an account has a valid, active broker session today.
 */
export function isAccountConnected(
  account: Pick<KiteAccount, "lastVerifiedAt" | "expired" | "loginTime" | "accessToken"> | null | undefined,
  now: number = Date.now(),
): boolean {
  if (!account || account.expired) return false;
  const hasSession = Boolean(account.lastVerifiedAt || account.loginTime || account.accessToken);
  if (!hasSession) return false;
  return !isTokenStale(account, now);
}

