/**
 * Sidepanel-side OAuth — runs entirely in the panel page, not the
 * service worker (same rationale as `kite-oauth.ts`).
 *
 * Flow:
 *   1. Build the Upstox dialog URL with the account's `client_id` and the
 *      extension's `chrome.identity.getRedirectURL()` as `redirect_uri`.
 *      The same redirect URL must be registered against the Upstox app.
 *   2. `launchWebAuthFlow` opens a popup, user authenticates, Upstox 302s
 *      back to chromiumapp.org with `?code=…`.
 *   3. We POST to `https://api.upstox.com/v2/login/authorization/token`
 *      with `client_id` + `client_secret` + `code` + `redirect_uri` and
 *      receive `{ access_token, user_id, user_name, ... }`.
 */

import { fetchWithRetry } from "./retry.js";
import { getAccount, updateAccount } from "./upstox-credentials.js";

export interface UpstoxOauthOk {
  ok: true;
  userId?: string;
}
export interface UpstoxOauthErr {
  ok: false;
  error: string;
}
export type UpstoxOauthResult = UpstoxOauthOk | UpstoxOauthErr;

interface RunArgs {
  accountId: string;
  authBase?: string;
  tokenBase?: string;
}

const DEFAULT_AUTH_URL = "https://api.upstox.com/v2/login/authorization/dialog";
const DEFAULT_TOKEN_URL = "https://api.upstox.com/v2/login/authorization/token";

export async function runUpstoxOauth(
  args: RunArgs,
): Promise<UpstoxOauthResult> {
  const account = await getAccount(args.accountId);
  if (account === undefined) {
    return { ok: false, error: `unknown account: ${args.accountId}` };
  }
  if ((account.kind ?? "oauth") !== "oauth") {
    return {
      ok: false,
      error: "OAuth flow is only available for OAuth-kind accounts",
    };
  }
  if (
    account.clientId === undefined ||
    account.clientId === "" ||
    account.clientSecret === undefined ||
    account.clientSecret === ""
  ) {
    return { ok: false, error: "account is missing clientId or clientSecret" };
  }

  const redirectUri = chrome.identity.getRedirectURL();
  const authUrl = buildAuthUrl(
    args.authBase ?? DEFAULT_AUTH_URL,
    account.clientId,
    redirectUri,
  );

  let redirected: string | undefined;
  try {
    redirected = await launchWebAuthFlow(authUrl);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "launchWebAuthFlow failed",
    };
  }
  if (redirected === undefined || redirected === "") {
    return { ok: false, error: "OAuth flow cancelled" };
  }
  const code = extractAuthCode(redirected);
  if (code === null) {
    return {
      ok: false,
      error: `no code in callback URL: ${redirected}`,
    };
  }

  const form = new URLSearchParams();
  form.set("code", code);
  form.set("client_id", account.clientId);
  form.set("client_secret", account.clientSecret);
  form.set("redirect_uri", redirectUri);
  form.set("grant_type", "authorization_code");

  let resp: Response;
  try {
    resp = await fetchWithRetry(
      args.tokenBase ?? DEFAULT_TOKEN_URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: form.toString(),
      },
      {
        // The auth code is single-use and short-lived; allow a couple of
        // retries on 429/5xx but don't burn its life on a sustained outage.
        maxAttempts: 3,
        onRetry: ({ attempt, delayMs, reason }) =>
          console.log(
            `[upstox-oauth] /authorization/token retry ${attempt} after ${delayMs}ms (${reason})`,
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
      isObject(parsed) &&
      isObject((parsed as { errors?: unknown }).errors as unknown)
        ? JSON.stringify((parsed as { errors: unknown }).errors)
        : isObject(parsed) &&
            typeof (parsed as { message?: unknown }).message === "string"
          ? ((parsed as { message: string }).message as string)
          : `exchange HTTP ${resp.status}`;
    return { ok: false, error: message };
  }

  // Upstox returns the token fields at the top level, not under `data`.
  const body = isObject(parsed) ? (parsed as Record<string, unknown>) : {};

  if (typeof body.access_token !== "string") {
    return { ok: false, error: "exchange returned no access_token" };
  }
  await updateAccount(args.accountId, {
    accessToken: body.access_token as string,
    userId: typeof body.user_id === "string" ? body.user_id : undefined,
    userName: typeof body.user_name === "string" ? body.user_name : undefined,
    loginTime: Date.now(),
    lastVerifiedAt: Date.now(),
    expired: false,
  });
  return {
    ok: true,
    userId: typeof body.user_id === "string" ? body.user_id : undefined,
  };
}

function buildAuthUrl(
  base: string,
  clientId: string,
  redirectUri: string,
): string {
  const u = new URL(base);
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("response_type", "code");
  return u.toString();
}

function extractAuthCode(redirectUrl: string): string | null {
  try {
    const u = new URL(redirectUrl);
    return u.searchParams.get("code");
  } catch {
    return null;
  }
}

function launchWebAuthFlow(url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    chrome.identity.launchWebAuthFlow(
      { url, interactive: true },
      (redirected) => {
        const err = chrome.runtime.lastError;
        if (err !== undefined && err.message !== undefined) {
          reject(new Error(err.message));
          return;
        }
        resolve(redirected ?? "");
      },
    );
  });
}

function isObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object";
}
