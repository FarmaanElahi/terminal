/**
 * SW-side OAuth orchestration. Driven by `kite-oauth` ClientMsg from the
 * sidepanel.
 *
 * Flow (exec):
 *   1. Build the Kite login URL with `redirect_params=ext_id=<chromeId>`.
 *   2. `chrome.identity.launchWebAuthFlow` opens a window; user logs in;
 *      Kite 302s to the worker; the worker 302s to
 *      `https://<extId>.chromiumapp.org/?request_token=…`.
 *   3. Chrome resolves the launchWebAuthFlow promise with that URL — we
 *      parse out `request_token` and POST it (with the api_key + api_secret
 *      from the account record) to the worker's `/oauth/exchange`.
 *   4. The exchange returns `{ access_token, user_id, login_time, … }` —
 *      we persist it on the account and clear the `expired` flag.
 */

import { getAccount, updateAccount } from "../lib/kite-credentials.js";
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
  workerUrl: string;
  loginBase?: string;
  apiVersion?: string;
}

const DEFAULT_LOGIN_BASE = "https://kite.zerodha.com/connect/login";

export async function runKiteOauth(args: RunArgs): Promise<KiteOauthResult> {
  const account = await getAccount(args.accountId);
  if (account === undefined) {
    return { ok: false, error: `unknown account: ${args.accountId}` };
  }
  if (account.apiKey === "" || account.apiSecret === "") {
    return { ok: false, error: "account is missing apiKey or apiSecret" };
  }
  const extId = chrome.runtime.id;
  const loginUrl = buildLoginUrl(
    args.loginBase ?? DEFAULT_LOGIN_BASE,
    args.apiVersion ?? "3",
    account.apiKey,
    extId,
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

  let resp: Response;
  try {
    resp = await fetchWithRetry(
      `${args.workerUrl.replace(/\/$/, "")}/oauth/exchange`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: account.apiKey,
          api_secret: account.apiSecret,
          request_token: requestToken,
        }),
      },
      {
        // request_token is single-use and expires in minutes — give the
        // exchange a couple of attempts on 429/5xx but don't burn the
        // whole token's life if the upstream is sustained-down.
        maxAttempts: 3,
        onRetry: ({ attempt, delayMs, reason }) =>
          console.log(
            `[kite-oauth] exchange retry ${attempt} after ${delayMs}ms (${reason})`,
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
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = { error: text };
  }
  if (!resp.ok) {
    const message =
      isObject(body) && typeof (body as { message?: unknown }).message === "string"
        ? ((body as { message: string }).message as string)
        : isObject(body) && typeof (body as { error?: unknown }).error === "string"
          ? ((body as { error: string }).error as string)
          : `exchange HTTP ${resp.status}`;
    return { ok: false, error: message };
  }
  if (!isObject(body) || typeof (body as { access_token?: unknown }).access_token !== "string") {
    return { ok: false, error: "exchange returned no access_token" };
  }
  const data = body as {
    access_token: string;
    public_token?: string;
    user_id?: string;
    user_name?: string;
    login_time?: string;
  };
  await updateAccount(args.accountId, {
    accessToken: data.access_token,
    publicToken: data.public_token,
    userId: data.user_id,
    userName: data.user_name,
    loginTime: data.login_time,
    lastVerifiedAt: Date.now(),
    expired: false,
  });
  return {
    ok: true,
    userId: data.user_id,
    loginTime: data.login_time,
  };
}

function buildLoginUrl(
  base: string,
  v: string,
  apiKey: string,
  extId: string,
): string {
  const u = new URL(base);
  u.searchParams.set("v", v);
  u.searchParams.set("api_key", apiKey);
  u.searchParams.set("redirect_params", `ext_id=${extId}`);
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
