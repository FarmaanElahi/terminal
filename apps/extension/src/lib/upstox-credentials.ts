/**
 * Per-account Upstox credentials live in `chrome.storage.local`, NOT in
 * `prefs.json`.
 *
 * Mirrors `kite-credentials.ts` — same rationale: prefs.json is FSA-backed
 * and may be synced/copied/shared, so API secrets shouldn't land there.
 *
 * Upstox V2 access tokens expire daily at 03:30 IST.
 */

const STORAGE_KEY = "terminal:upstox-accounts";

export interface UpstoxAccount {
  id: string;
  label: string;
  /** Upstox developer-console "API Key" — used as `client_id`. */
  clientId: string;
  /** Never sent over the wire except on the token-exchange POST. */
  clientSecret: string;
  /** Populated after a successful OAuth exchange. */
  accessToken?: string;
  userId?: string;
  userName?: string;
  /** Epoch ms of the OAuth exchange that minted the current token. */
  loginTime?: number;
  /** Epoch ms of the last successful `/user/profile` probe. */
  lastVerifiedAt?: number;
  /** True after a 401/403 from Upstox; cleared on next successful login. */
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
    typeof o.clientId === "string" &&
    typeof o.clientSecret === "string"
  );
}

/**
 * "Today's 03:30 IST" as a Unix epoch (ms). Upstox V2 access tokens are
 * invalidated at 03:30 IST every morning; if `lastVerifiedAt` is before
 * this cutoff, the panel should re-probe `/user/profile`.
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

export function isTokenStale(
  account: Pick<UpstoxAccount, "lastVerifiedAt" | "expired">,
  now: number = Date.now(),
): boolean {
  if (account.expired === true) return true;
  if (typeof account.lastVerifiedAt !== "number") return true;
  return account.lastVerifiedAt < todaysIstHalfPastThreeAmEpochMs(now);
}
