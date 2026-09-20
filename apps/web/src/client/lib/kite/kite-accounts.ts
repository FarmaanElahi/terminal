/**
 * Per-account Kite credentials live in localStorage under "terminal:kite-accounts".
 * Stored locally in the user's browser, synced across tabs via storage events.
 * Zero non-null assertions (!).
 */

export const KITE_ACCOUNTS_STORAGE_KEY = "terminal:kite-accounts";
export const KITE_SETTINGS_STORAGE_KEY = "terminal:kite-settings";

export interface KiteAccount {
  /** Stable uuid. */
  id: string;
  /** Human label shown in the account picker and settings. */
  label: string;
  apiKey: string;
  /** API secret for OAuth session token exchange. */
  apiSecret: string;
  /** Populated after successful token exchange. */
  accessToken?: string;
  publicToken?: string;
  userId?: string;
  userName?: string;
  /** Kite returns this as a string in IST: "YYYY-MM-DD HH:mm:ss". */
  loginTime?: string;
  /** Epoch ms of the last successful token verification. */
  lastVerifiedAt?: number;
  /** True after a 403 TokenException; cleared on next successful login. */
  expired?: boolean;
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
  return (
    typeof o.id === "string" &&
    typeof o.label === "string" &&
    typeof o.apiKey === "string" &&
    typeof o.apiSecret === "string"
  );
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
 * Returns true if lastVerifiedAt predates today's 06:00 IST cutoff or is missing.
 */
export function isTokenStale(
  account: Pick<KiteAccount, "lastVerifiedAt" | "expired">,
  now: number = Date.now(),
): boolean {
  if (account.expired === true) return true;
  if (typeof account.lastVerifiedAt !== "number") return true;
  return account.lastVerifiedAt < todaysIstSixAmEpochMs(now);
}
