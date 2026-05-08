/**
 * Per-account Upstox credentials live in `chrome.storage.local`, NOT in
 * `prefs.json`.
 *
 * Only one flavour today: long-lived Analytics Tokens generated from
 * the Upstox developer console (1-year validity, read-only scope —
 * Historical Candle V3, Market Data Feed V3, and the Market Data Feed
 * Authorize V3 endpoint, which is everything the chart needs). The
 * OAuth flow that previously coexisted here was removed because the
 * daily 03:30 IST re-login cycle made it the wrong default for chart
 * realtime — the Analytics Token doesn't need refreshing for a year.
 *
 * See https://upstox.com/developer/api-documentation/analytics-token/
 */

const STORAGE_KEY = "terminal:upstox-accounts";

export interface UpstoxAccount {
  id: string;
  label: string;
  /** The pasted Analytics Token (a JWT). Required. */
  accessToken: string;
  userId?: string;
  userName?: string;
  /** Epoch ms when the token was first stored. */
  loginTime?: number;
  /** Epoch ms of the last successful `/user/profile` probe. */
  lastVerifiedAt?: number;
  /** True after a 401/403 from Upstox; cleared on next successful save. */
  expired?: boolean;
}

export async function listAccounts(): Promise<UpstoxAccount[]> {
  try {
    const out = await chrome.storage.local.get(STORAGE_KEY);
    const v = out[STORAGE_KEY];
    if (!Array.isArray(v)) return [];
    return v.filter(isUpstoxAccount);
  } catch {
    return [];
  }
}

export async function setAccounts(accounts: UpstoxAccount[]): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: accounts });
}

export async function getAccount(
  id: string,
): Promise<UpstoxAccount | undefined> {
  const all = await listAccounts();
  return all.find((a) => a.id === id);
}

export async function addAccount(
  account: Omit<UpstoxAccount, "id">,
): Promise<UpstoxAccount> {
  const id = crypto.randomUUID();
  const created: UpstoxAccount = { id, ...account };
  const all = await listAccounts();
  all.push(created);
  await setAccounts(all);
  return created;
}

export async function updateAccount(
  id: string,
  patch: Partial<Omit<UpstoxAccount, "id">>,
): Promise<UpstoxAccount | undefined> {
  const all = await listAccounts();
  const i = all.findIndex((a) => a.id === id);
  if (i === -1) return undefined;
  const next = { ...all[i], ...patch, id };
  all[i] = next as UpstoxAccount;
  await setAccounts(all);
  return next as UpstoxAccount;
}

export async function removeAccount(id: string): Promise<void> {
  const all = await listAccounts();
  await setAccounts(all.filter((a) => a.id !== id));
}

export const UPSTOX_ACCOUNTS_STORAGE_KEY = STORAGE_KEY;

function isUpstoxAccount(v: unknown): v is UpstoxAccount {
  if (v === null || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.id === "string" &&
    typeof o.label === "string" &&
    typeof o.accessToken === "string" &&
    o.accessToken.length > 0
  );
}

/**
 * Extract `exp` (epoch ms) from an Upstox JWT without verifying the
 * signature. Returns null when the token is opaque or malformed —
 * caller should treat that as "expiry unknown".
 */
export function jwtExpMs(token: string): number | null {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[1] === undefined) return null;
  try {
    const payloadB64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded =
      payloadB64 + "=".repeat((4 - (payloadB64.length % 4)) % 4);
    const json = JSON.parse(atob(padded)) as { exp?: unknown };
    return typeof json.exp === "number" ? json.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function isTokenStale(
  account: Pick<UpstoxAccount, "accessToken" | "expired">,
  now: number = Date.now(),
): boolean {
  if (account.expired === true) return true;
  if (account.accessToken === undefined || account.accessToken === "") {
    return true;
  }
  const exp = jwtExpMs(account.accessToken);
  return exp !== null && exp <= now;
}
