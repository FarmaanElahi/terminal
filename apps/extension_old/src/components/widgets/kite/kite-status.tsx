import { AlertTriangle, CloudAlert, KeyRound } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";

import { getBusClient } from "../../../lib/bus-client.js";
import { isTokenStale } from "../../../lib/kite-credentials.js";
import { runKiteOauth } from "../../../lib/kite-oauth.js";
import type { WsStatus } from "../../../lib/protocol.js";
import { useKiteStore } from "../../../stores/kite-store.js";

interface Props {
  accountId: string | null;
}

/**
 * Banner shown above each Kite widget when:
 *   - no account is selected
 *   - the active account's token is stale or expired (re-login required)
 *   - the SW's WS to Kite is disconnected for the selected account
 */
export function KiteStatusBanner({ accountId }: Props): React.ReactElement | null {
  const account = useKiteStore((s) =>
    accountId === null ? null : (s.accounts.find((a) => a.id === accountId) ?? null),
  );
  const [streamStatus, setStreamStatus] = useState<WsStatus>("disconnected");
  const [loggingIn, setLoggingIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (accountId === null) return;
    return getBusClient().onKiteStreamStatus(accountId, (_id, status) =>
      setStreamStatus(status),
    );
  }, [accountId]);

  if (accountId === null || account === null) {
    return (
      <Banner kind="warn">
        <KeyRound className="h-3.5 w-3.5" />
        <span>No Kite account selected.</span>
      </Banner>
    );
  }

  const noToken = account.accessToken === undefined || account.accessToken === "";
  const stale = !noToken && isTokenStale(account);

  const reLogin = async () => {
    setError(null);
    setLoggingIn(true);
    try {
      const r = await runKiteOauth({ accountId });
      if (!r.ok) throw new Error(r.error);
    } catch (err) {
      setError(err instanceof Error ? err.message : "login failed");
    } finally {
      setLoggingIn(false);
    }
  };

  if (noToken) {
    return (
      <Banner kind="warn">
        <KeyRound className="h-3.5 w-3.5" />
        <span>
          {account.label} is not logged in.
        </span>
        <button
          type="button"
          onClick={reLogin}
          disabled={loggingIn}
          className="ml-auto rounded-sm bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
        >
          {loggingIn ? "Opening…" : "Log in"}
        </button>
        {error !== null ? (
          <span className="ml-2 text-[10px] text-destructive">{error}</span>
        ) : null}
      </Banner>
    );
  }

  if (stale) {
    return (
      <Banner kind="warn">
        <AlertTriangle className="h-3.5 w-3.5" />
        <span>
          Token expired. Kite kills tokens daily at 06:00 IST.
        </span>
        <button
          type="button"
          onClick={reLogin}
          disabled={loggingIn}
          className="ml-auto rounded-sm bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
        >
          {loggingIn ? "Opening…" : "Re-login"}
        </button>
      </Banner>
    );
  }

  if (streamStatus === "disconnected") {
    return (
      <Banner kind="muted">
        <CloudAlert className="h-3.5 w-3.5" />
        <span>Order poll failing — retrying…</span>
      </Banner>
    );
  }

  return null;
}

function Banner({
  kind,
  children,
}: {
  kind: "warn" | "muted";
  children: React.ReactNode;
}): React.ReactElement {
  const bg =
    kind === "warn" ? "bg-warning/15 text-warning" : "bg-muted text-muted-foreground";
  return (
    <div
      className={`flex items-center gap-2 border-b border-border px-2 py-1 text-[11px] ${bg}`}
    >
      {children}
    </div>
  );
}
