/**
 * Sidepanel-side OAuth — runs entirely in the panel page, not the
 * service worker. We tried calling `chrome.identity.launchWebAuthFlow`
 * from the SW first; under MV3 the SW can be killed mid-flow and the
 * call returns "Authorization page could not be loaded." The sidepanel
 * is a regular extension page that stays alive while the panel is
 * open, so launchWebAuthFlow behaves reliably from there.
 *
 * Flow:
 *   1. Build the Kite login URL with the account's `api_key`. Kite must
 *      have the redirect URL registered as
 *      `https://<extension-id>.chromiumapp.org/` (use
 *      `chrome.identity.getRedirectURL()` to get the exact value).
 *   2. `launchWebAuthFlow` opens a popup, the user authenticates, Kite
 *      302s back to chromiumapp.org with `?request_token=…`.
 *   3. Chrome resolves the launchWebAuthFlow promise with that URL.
 *   4. We compute the SHA-256 checksum locally
 *      (api_key + request_token + api_secret), POST to
 *      `https://api.kite.trade/session/token`, and persist the
 *      resulting access_token on the account record.
 *
 * The api_secret never leaves `chrome.storage.local` except on that
 * single direct POST to Kite — which is what Kite requires anyway.
 */

import { getAccount, updateAccount } from "./kite-credentials.js";
import { fetchWithRetry } from "./retry.js";

export interface KiteOauthOk {
  ok: true;
  userId?: string;
  loginTime?: string;
}
export interface KiteOauthErr {
  ok: false;
  error: string;
}
export type KiteOauthResult = KiteOauthOk | KiteOauthErr;

interface RunArgs {
  accountId: string;
  loginBase?: string;
  apiBase?: string;
  apiVersion?: string;
}

const DEFAULT_LOGIN_BASE = "https://kite.zerodha.com/connect/login";
const DEFAULT_API_BASE = "https://api.kite.trade";
const DEFAULT_API_VERSION = "3";

export async function runKiteOauth(args: RunArgs): Promise<KiteOauthResult> {
  const account = await getAccount(args.accountId);
  if (account === undefined) {
    return { ok: false, error: `unknown account: ${args.accountId}` };
  }
  if (account.apiKey === "" || account.apiSecret === "") {
    return { ok: false, error: "account is missing apiKey or apiSecret" };
  }

  const loginUrl = buildLoginUrl(
    args.loginBase ?? DEFAULT_LOGIN_BASE,
    args.apiVersion ?? DEFAULT_API_VERSION,
    account.apiKey,
  );

  let redirected: string | undefined;
  try {
    redirected = await launchWebAuthFlow(loginUrl);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "launchWebAuthFlow failed",
    };
  }
  if (redirected === undefined || redirected === "") {
    return { ok: false, error: "OAuth flow cancelled" };
  }
  const requestToken = extractRequestToken(redirected);
  if (requestToken === null) {
    return {
      ok: false,
      error: `no request_token in callback URL: ${redirected}`,
    };
  }

  // Compute the Kite session checksum locally and POST directly to
  // /session/token. host_permissions on api.kite.trade make this a
  // CORS-free fetch from the SW.
  const checksum = await computeChecksum(
    account.apiKey,
    requestToken,
    account.apiSecret,
  );
  const form = new URLSearchParams();
  form.set("api_key", account.apiKey);
  form.set("request_token", requestToken);
  form.set("checksum", checksum);

  const apiBase = args.apiBase ?? DEFAULT_API_BASE;
  const apiVersion = args.apiVersion ?? DEFAULT_API_VERSION;

  let resp: Response;
  try {
    resp = await fetchWithRetry(
      `${apiBase}/session/token`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "X-Kite-Version": apiVersion,
          Accept: "application/json",
        },
        body: form.toString(),
      },
      {
        // request_token is single-use and expires in minutes — give the
        // exchange a couple of attempts on 429/5xx but don't burn its
        // life on a sustained outage.
        maxAttempts: 3,
        onRetry: ({ attempt, delayMs, reason }) =>
          console.log(
            `[kite-oauth] /session/token retry ${attempt} after ${delayMs}ms (${reason})`,
          ),
      },
    );
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "exchange request failed",
    };
  }

  const text = await resp.text();
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { error: text };
  }
  if (!resp.ok) {
    const message =
      isObject(parsed) && typeof (parsed as { message?: unknown }).message === "string"
        ? ((parsed as { message: string }).message as string)
        : `exchange HTTP ${resp.status}`;
    return { ok: false, error: message };
  }

  // Kite wraps successful responses in `{ status: "success", data: { ... } }`.
  const body =
    isObject(parsed) &&
    (parsed as { status?: string }).status === "success" &&
    isObject((parsed as { data?: unknown }).data)
      ? ((parsed as { data: unknown }).data as Record<string, unknown>)
      : isObject(parsed)
        ? (parsed as Record<string, unknown>)
        : {};

  if (typeof body.access_token !== "string") {
    return { ok: false, error: "exchange returned no access_token" };
  }
  await updateAccount(args.accountId, {
    accessToken: body.access_token as string,
    publicToken:
      typeof body.public_token === "string" ? (body.public_token as string) : undefined,
    userId:
      typeof body.user_id === "string" ? (body.user_id as string) : undefined,
    userName:
      typeof body.user_name === "string" ? (body.user_name as string) : undefined,
    loginTime:
      typeof body.login_time === "string"
        ? (body.login_time as string)
        : undefined,
    lastVerifiedAt: Date.now(),
    expired: false,
  });
  return {
    ok: true,
    userId: typeof body.user_id === "string" ? (body.user_id as string) : undefined,
    loginTime:
      typeof body.login_time === "string" ? (body.login_time as string) : undefined,
  };
}

function buildLoginUrl(base: string, v: string, apiKey: string): string {
  const u = new URL(base);
  u.searchParams.set("v", v);
  u.searchParams.set("api_key", apiKey);
  // No `redirect_params` needed: Kite redirects to whatever URL is
  // registered against the app, which is now chromiumapp.org directly.
  return u.toString();
}

function extractRequestToken(redirectUrl: string): string | null {
  try {
    const u = new URL(redirectUrl);
    return u.searchParams.get("request_token");
  } catch {
    return null;
  }
}

async function computeChecksum(
  apiKey: string,
  requestToken: string,
  apiSecret: string,
): Promise<string> {
  const data = new TextEncoder().encode(apiKey + requestToken + apiSecret);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(buf)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Drive the OAuth round-trip in a regular browser tab instead of
 * `chrome.identity.launchWebAuthFlow`. The latter is finicky in MV3 —
 * Chrome occasionally rejects the start URL with "Authorization page
 * could not be loaded." even when the URL is fine. A normal tab + a
 * `chrome.tabs.onUpdated` listener is more robust:
 *
 *   1. Open Kite's login URL in a new tab.
 *   2. Listen for navigations on that tab.
 *   3. The moment the URL matches the chromiumapp.org redirect we
 *      registered with Kite, capture it and close the tab.
 *
 * The chromiumapp.org URL doesn't resolve via DNS, but we close the tab
 * the instant we see the navigation starting — the user briefly sees a
 * blank page at most.
 */
function launchWebAuthFlow(url: string): Promise<string> {
  const expectedPrefix = chrome.identity.getRedirectURL();
  return new Promise((resolve, reject) => {
    chrome.tabs.create({ url, active: true }, (tab) => {
      const lastError = chrome.runtime.lastError;
      if (lastError !== undefined && lastError.message !== undefined) {
        reject(new Error(lastError.message));
        return;
      }
      const tabId = tab?.id;
      if (tabId === undefined) {
        reject(new Error("could not create OAuth tab"));
        return;
      }

      let settled = false;
      const cleanup = (closeTab: boolean) => {
        chrome.tabs.onUpdated.removeListener(onUpdated);
        chrome.tabs.onRemoved.removeListener(onRemoved);
        if (closeTab) {
          chrome.tabs.remove(tabId).catch(() => {
            // Tab might already be gone; ignore.
          });
        }
      };

      const onUpdated = (
        id: number,
        info: chrome.tabs.TabChangeInfo,
        updatedTab: chrome.tabs.Tab,
      ): void => {
        if (id !== tabId || settled) return;
        const u = info.url ?? updatedTab.url;
        if (typeof u !== "string") return;
        if (u.startsWith(expectedPrefix)) {
          settled = true;
          cleanup(true);
          resolve(u);
        }
      };

      const onRemoved = (id: number): void => {
        if (id !== tabId || settled) return;
        settled = true;
        cleanup(false);
        reject(new Error("OAuth tab closed before completion"));
      };

      chrome.tabs.onUpdated.addListener(onUpdated);
      chrome.tabs.onRemoved.addListener(onRemoved);
    });
  });
}

function isObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object";
}
