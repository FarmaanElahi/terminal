/**
 * Per-account Upstox credentials live in `chrome.storage.local`, NOT in
 * `prefs.json`.
 *
 * Two account kinds:
 *
 *   - `oauth`     — full OAuth flow (client_id / client_secret), V2
 *                   access token expires daily at 03:30 IST. Required
 *                   for trading scope APIs (we don't use those today
 *                   from the chart, but the kind exists for parity).
 *   - `analytics` — long-lived Analytics Token (1-year validity)
 *                   pasted directly from the Upstox developer console.
 *                   Read-only scope, but covers everything the chart
 *                   needs: Historical Candle V3, Market Data Feed V3,
 *                   and the Market Data Feed Authorize V3 endpoint.
 *                   See https://upstox.com/developer/api-documentation/analytics-token/
 *
 * Both kinds expose a single `accessToken`; the chart's realtime feed
 * doesn't care which kind minted it. The kind only affects token-staleness
 * semantics and the UI flow used to obtain / replace the token.
 */

const STORAGE_KEY = "terminal:upstox-accounts";

export type UpstoxAccountKind = "oauth" | "analytics";

export interface UpstoxAccount {
  id: string;
  label: string;
  /** Default `"oauth"` for backward compatibility with pre-analytics records. */
  kind?: UpstoxAccountKind;
  /** Upstox developer-console "API Key" — used as `client_id`. OAuth-only. */
  clientId?: string;
  /** Never sent over the wire except on the token-exchange POST. OAuth-only. */
  clientSecret?: string;
  /**
   * Populated after a successful OAuth exchange (oauth) or pasted by the
   * user (analytics). Both kinds are JWTs — see `jwtExpMs` for parsing.
   */
  accessToken?: string;
  userId?: string;
  userName?: string;
  /** Epoch ms of the OAuth exchange (oauth) or paste (analytics). */
  loginTime?: number;
  /** Epoch ms of the last successful `/user/profile` probe. */
  lastVerifiedAt?: number;
  /** True after a 401/403 from Upstox; cleared on next successful login. */
  expired?: boolean;
}

/** Normalise the optional `kind` field; legacy records default to oauth. */
export function accountKind(account: Pick<UpstoxAccount, "kind">): UpstoxAccountKind {
  return account.kind ?? "oauth";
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
  if (typeof o.id !== "string" || typeof o.label !== "string") return false;
  const kind = o.kind === undefined ? "oauth" : o.kind;
  if (kind !== "oauth" && kind !== "analytics") return false;
  if (kind === "oauth") {
    return typeof o.clientId === "string" && typeof o.clientSecret === "string";
  }
  // analytics: requires the access token (label is shown to the user).
  return typeof o.accessToken === "string" && o.accessToken.length > 0;
}

/**
 * "Today's 03:30 IST" as a Unix epoch (ms). Upstox V2 OAuth tokens are
 * invalidated at 03:30 IST every morning regardless of the JWT's stated
 * exp; analytics tokens are unaffected (1-year direct issue).
 */
export function todaysIstHalfPastThreeAmEpochMs(
  referenceMs: number = Date.now(),
): number {
  const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
  const istNow = new Date(referenceMs + IST_OFFSET_MS);
  const istY = istNow.getUTCFullYear();
  const istM = istNow.getUTCMonth();
  const istD = istNow.getUTCDate();
  return Date.UTC(istY, istM, istD, 3, 30, 0) - IST_OFFSET_MS;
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
    // atob requires standard base64 padding; pad if needed.
    const padded =
      payloadB64 + "=".repeat((4 - (payloadB64.length % 4)) % 4);
    const json = JSON.parse(atob(padded)) as { exp?: unknown };
    return typeof json.exp === "number" ? json.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function isTokenStale(
  account: Pick<
    UpstoxAccount,
    "kind" | "accessToken" | "lastVerifiedAt" | "expired"
  >,
  now: number = Date.now(),
): boolean {
  if (account.expired === true) return true;
  if (account.accessToken === undefined || account.accessToken === "") {
    return true;
  }
  // Authoritative: the JWT's own exp claim. Both OAuth and analytics
  // tokens are JWTs.
  const exp = jwtExpMs(account.accessToken);
  if (exp !== null && exp <= now) return true;
  // OAuth tokens additionally die at the daily 03:30 IST cutoff
  // server-side, often before the JWT's stated exp. Analytics tokens
  // are not session-bound, so this check is OAuth-only.
  if (accountKind(account) === "oauth") {
    if (typeof account.lastVerifiedAt !== "number") return true;
    if (account.lastVerifiedAt < todaysIstHalfPastThreeAmEpochMs(now)) {
      return true;
    }
  }
  return false;
}
