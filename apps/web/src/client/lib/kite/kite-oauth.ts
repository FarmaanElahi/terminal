/**
 * Kite OAuth lifecycle manager for web app.
 * Enables 100% seamless, automated login without copy-pasting request_token:
 * 1. Opens Zerodha login in a popup window.
 * 2. When Zerodha redirects back to the terminal with ?request_token=...,
 *    the popup automatically transmits the token to the parent window via
 *    BroadcastChannel and postMessage, then immediately closes itself.
 * 3. The parent window exchanges the request_token for an access_token via
 *    /api/kite/session, persists it to localStorage, and updates UI state.
 * Zero non-null assertions (!).
 */

import { isAccountConnected, listAccounts, updateAccount, type KiteAccount } from "./kite-accounts.js";
import { kiteClient, type SessionResult } from "./kite-client.js";
import { useKiteStore } from "../../stores/kite-store.js";

const OAUTH_CHANNEL_NAME = "terminal:kite-oauth";
const PENDING_ACCOUNT_KEY = "terminal:kite_oauth_pending_id";

export interface OAuthMessage {
  type: "TERMINAL_KITE_OAUTH_TOKEN";
  requestToken: string;
}

/**
 * Checks if the current window loaded with a Kite OAuth redirect (e.g. ?request_token=...&status=success).
 * If running inside an OAuth popup, communicates the token to the opener and closes.
 * If running in the main tab, exchanges the token automatically.
 * Returns true if this window was an OAuth popup that was handled.
 */
export function handleOAuthRedirect(): boolean {
  if (typeof window === "undefined") return false;

  const params = new URLSearchParams(window.location.search);
  const requestToken = params.get("request_token");
  if (!requestToken) return false;

  const isPopup = Boolean(window.opener) || window.name === "kite_oauth_popup";

  if (isPopup) {
    let bc: BroadcastChannel | null = null;
    // 1. Broadcast via BroadcastChannel
    try {
      bc = new BroadcastChannel(OAUTH_CHANNEL_NAME);
      bc.postMessage({ type: "TERMINAL_KITE_OAUTH_TOKEN", requestToken } as OAuthMessage);
    } catch {
      // BroadcastChannel fallback
    }

    // 2. Post to window.opener
    if (window.opener) {
      try {
        window.opener.postMessage(
          { type: "TERMINAL_KITE_OAUTH_TOKEN", requestToken },
          "*",
        );
      } catch {
        // window.opener postMessage fallback
      }
    }

    // 3. Render brief closing indicator and close window
    try {
      document.body.innerHTML = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; background: #090d16; color: #f8fafc; text-align: center;">
          <div style="font-size: 14px; font-weight: 600; margin-bottom: 6px; color: #10b981;">Authentication Successful</div>
          <div style="font-size: 12px; color: #94a3b8;">Connecting to Terminal...</div>
        </div>
      `;
    } catch {
      // document modification fallback
    }

    setTimeout(() => {
      try {
        bc?.close();
      } catch {
        // ignore
      }
      window.close();
    }, 300);

    return true;
  }

  // Same-window redirect handling
  const pendingId = sessionStorage.getItem(PENDING_ACCOUNT_KEY);
  sessionStorage.removeItem(PENDING_ACCOUNT_KEY);

  // Clean the URL bar
  window.history.replaceState({}, document.title, window.location.pathname);

  const accounts = listAccounts();
  const target = pendingId
    ? (accounts.find((a) => a.id === pendingId) ?? null)
    : (accounts.find((a) => !isAccountConnected(a)) ?? accounts[0] ?? null);

  if (target) {
    kiteClient
      .exchangeSessionToken(target.id, requestToken)
      .then((res) => {
        if (res.ok && res.data) {
          useKiteStore.getState().updateAccount(target.id, {
            userId: res.data.user_id,
            userName: res.data.user_name,
            loginTime: res.data.login_time,
            lastVerifiedAt: Date.now(),
            expired: false,
          });
        }
      })
      .catch((err) => {
        console.error("[kite-oauth] same-window exchange failed:", err);
      });
  }

  return false;
}

/**
 * Initiates the seamless popup Kite OAuth flow.
 * Opens Zerodha Kite login popup, awaits automatic token callback, and exchanges session.
 */
export async function startKiteLogin(
  account: KiteAccount,
): Promise<{ ok: boolean; error?: string; data?: SessionResult }> {
  let loginUrl = "";
  try {
    const urlResp = await fetch(`/api/kite/login-url?accountId=${encodeURIComponent(account.id)}`);
    if (urlResp.ok) {
      const urlJson = await urlResp.json() as { ok: boolean; loginUrl?: string };
      if (urlJson.ok && urlJson.loginUrl) {
        loginUrl = urlJson.loginUrl;
      }
    }
  } catch {
    // fallback
  }

  if (!loginUrl) {
    if (account.apiKey) {
      loginUrl = `https://kite.zerodha.com/connect/login?api_key=${encodeURIComponent(account.apiKey)}&v=3`;
    } else {
      return { ok: false, error: "Unable to generate login URL for account. Please verify account settings." };
    }
  }

  try {
    sessionStorage.setItem(PENDING_ACCOUNT_KEY, account.id);
  } catch {
    // sessionStorage fallback
  }

  const width = 580;
  const height = 720;
  const left = Math.max(0, Math.floor((window.screen?.width ?? 1024) / 2 - width / 2));
  const top = Math.max(0, Math.floor((window.screen?.height ?? 768) / 2 - height / 2));

  const popup = window.open(
    loginUrl,
    "kite_oauth_popup",
    `width=${width},height=${height},left=${left},top=${top},status=no,toolbar=no,menubar=no`,
  );

  if (!popup) {
    return {
      ok: false,
      error: "Popup was blocked by your browser. Please allow popups for this site.",
    };
  }

  return new Promise((resolve) => {
    let resolved = false;
    let channel: BroadcastChannel | null = null;

    const cleanup = () => {
      if (channel) {
        channel.close();
        channel = null;
      }
      window.removeEventListener("message", onWindowMessage);
      window.clearInterval(pollClosedTimer);
      window.clearTimeout(timeoutTimer);
      try {
        sessionStorage.removeItem(PENDING_ACCOUNT_KEY);
      } catch {
        // cleanup fallback
      }
    };

    const handleReceivedToken = async (token: string) => {
      if (resolved) return;
      resolved = true;
      cleanup();

      try {
        const res = await kiteClient.exchangeSessionToken(
          account.id,
          token.trim(),
        );

        if (res.ok && res.data) {
          useKiteStore.getState().updateAccount(account.id, {
            userId: res.data.user_id,
            userName: res.data.user_name,
            loginTime: res.data.login_time,
            lastVerifiedAt: Date.now(),
            expired: false,
          });
          resolve({ ok: true, data: res.data });
        } else {
          resolve({ ok: false, error: res.error ?? "Failed to exchange session token with Kite." });
        }
      } catch (err) {
        resolve({
          ok: false,
          error: err instanceof Error ? err.message : "Token exchange error",
        });
      }
    };

    // 1. Listen via BroadcastChannel
    try {
      channel = new BroadcastChannel(OAUTH_CHANNEL_NAME);
      channel.onmessage = (event) => {
        const data = event.data as Partial<OAuthMessage> | undefined;
        if (data?.type === "TERMINAL_KITE_OAUTH_TOKEN" && typeof data.requestToken === "string") {
          void handleReceivedToken(data.requestToken);
        }
      };
    } catch {
      // BroadcastChannel unavailable
    }

    // 2. Listen via postMessage
    const onWindowMessage = (event: MessageEvent) => {
      const data = event.data as Partial<OAuthMessage> | undefined;
      if (data?.type === "TERMINAL_KITE_OAUTH_TOKEN" && typeof data.requestToken === "string") {
        void handleReceivedToken(data.requestToken);
      }
    };
    window.addEventListener("message", onWindowMessage);

    // 3. Monitor popup closed by user
    let popupClosedAt: number | null = null;
    const pollClosedTimer = window.setInterval(() => {
      if (popup.closed && !resolved) {
        if (!popupClosedAt) {
          popupClosedAt = Date.now();
        } else if (Date.now() - popupClosedAt > 2000) {
          // Allow 2s grace period for redirect postMessage to arrive
          resolved = true;
          cleanup();
          resolve({ ok: false, error: "Login window was closed before completing authentication." });
        }
      }
    }, 500);

    // 4. Timeout after 5 minutes
    const timeoutTimer = window.setTimeout(() => {
      if (!resolved) {
        resolved = true;
        cleanup();
        resolve({ ok: false, error: "Login timed out after 5 minutes." });
      }
    }, 300_000);
  });
}
