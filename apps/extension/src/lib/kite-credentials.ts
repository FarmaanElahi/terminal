/**
 * Per-account Kite credentials live in `chrome.storage.local`, NOT in
 * `prefs.json`.
 *
 * Why: prefs.json is FSA-backed, written to a folder the user picks (and
 * potentially syncs / copies / shares). API secrets shouldn't land there.
 * `chrome.storage.local` is per-profile, per-extension and never leaves
 * the browser.
 *
 * The storage shape is a flat array of `KiteAccount`. Helpers debounce-free
 * (callers should batch their own writes).
 */

const STORAGE_KEY = "terminal:kite-accounts";

export interface KiteAccount {
  /** Stable uuid; the Kite user_id is not used because the user may add
   *  the account before completing OAuth. */
  id: string;
  /** Human label shown in the account picker. */
  label: string;
  apiKey: string;
  /** Never sent over the wire except on `/oauth/exchange`. */
  apiSecret: string;
  /** Populated after a successful OAuth exchange. */
  accessToken?: string;
  publicToken?: string;
  userId?: string;
  userName?: string;
  /** Kite returns this as a string in IST: "YYYY-MM-DD HH:mm:ss". */
  loginTime?: string;
  /** Epoch ms — the SW's last successful `/user/profile` probe. Used to
   *  detect daily 06:00 IST expiry without immediately hammering Kite. */
  lastVerifiedAt?: number;
  /** True after a 403 TokenException; cleared on next successful login. */
  expired?: boolean;
}

export async function listAccounts(): Promise<KiteAccount[]> {
  try {
    const out = await chrome.storage.local.get(STORAGE_KEY);
    const v = out[STORAGE_KEY];
    if (!Array.isArray(v)) return [];
    return v.filter(isKiteAccount);
  } catch {
    return [];
  }
}

export async function setAccounts(accounts: KiteAccount[]): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: accounts });
}

export async function getAccount(id: string): Promise<KiteAccount | undefined> {
  const all = await listAccounts();
  return all.find((a) => a.id === id);
}

export async function addAccount(
  account: Omit<KiteAccount, "id">,
): Promise<KiteAccount> {
  const id = crypto.randomUUID();
  const created: KiteAccount = { id, ...account };
  const all = await listAccounts();
  all.push(created);
  await setAccounts(all);
  return created;
}

export async function updateAccount(
  id: string,
  patch: Partial<Omit<KiteAccount, "id">>,
): Promise<KiteAccount | undefined> {
  const all = await listAccounts();
  const i = all.findIndex((a) => a.id === id);
  if (i === -1) return undefined;
  const next = { ...all[i], ...patch, id };
  all[i] = next as KiteAccount;
  await setAccounts(all);
  return next as KiteAccount;
}

export async function removeAccount(id: string): Promise<void> {
  const all = await listAccounts();
  await setAccounts(all.filter((a) => a.id !== id));
}

export const KITE_ACCOUNTS_STORAGE_KEY = STORAGE_KEY;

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
 * "Today's 06:00 IST" as a Unix epoch (ms). Kite kills tokens at 06:00 IST
 * every morning; if `lastVerifiedAt` is before this cutoff, the SW should
 * re-probe `/user/profile` (or just clear the token to force re-login).
 *
 * IST is UTC+5:30. We compute the wall-clock 06:00 IST then convert to UTC
 * by subtracting 5h30m. `referenceMs` lets tests inject a clock.
 */
export function todaysIstSixAmEpochMs(referenceMs: number = Date.now()): number {
  const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
  // Compute the IST wall-clock midnight from the reference instant.
  const istNow = new Date(referenceMs + IST_OFFSET_MS);
  const istY = istNow.getUTCFullYear();
  const istM = istNow.getUTCMonth();
  const istD = istNow.getUTCDate();
  // 06:00 IST on the same IST day, expressed in UTC ms.
  const istSixAmAsUtc = Date.UTC(istY, istM, istD, 6, 0, 0) - IST_OFFSET_MS;
  return istSixAmAsUtc;
}

/**
 * True if `lastVerifiedAt` predates today's 06:00 IST cutoff (or is
 * undefined). Used by both the SW (boot probe) and the UI (account row
 * status badge).
 */
export function isTokenStale(
  account: Pick<KiteAccount, "lastVerifiedAt" | "expired">,
  now: number = Date.now(),
): boolean {
  if (account.expired === true) return true;
  if (typeof account.lastVerifiedAt !== "number") return true;
  return account.lastVerifiedAt < todaysIstSixAmEpochMs(now);
}
