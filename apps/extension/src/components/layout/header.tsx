import {
  CandlestickChart,
  Database,
  ExternalLink,
  KeyRound,
  RefreshCw,
  Settings,
} from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import { getBusClient } from "../../lib/bus-client.js";
import type { WsStatus } from "../../lib/protocol.js";
import { isFullTab } from "../../lib/runtime-context.js";
import { LayoutTabsList } from "../dashboard/layout-tabs-bar.js";
import { KiteAccountsDialog } from "../KiteAccountsDialog.js";
import { SettingsSheet } from "../SettingsSheet.js";
import { SyncDialog } from "../SyncDialog.js";
import { UpstoxAccountsDialog } from "../UpstoxAccountsDialog.js";

/**
 * Terminal app header — hosts the layout-tab list plus connectivity/storage
 * status pills and a "change folder" shortcut. Kept flat (no menus) since
 * settings is a simple surface in v1.
 */
export function AppHeader(): React.ReactElement {
  const bus = useMemo(() => getBusClient(), []);
  const [status, setStatus] = useState<WsStatus>(bus.getStatus());
  const [syncOpen, setSyncOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [kiteOpen, setKiteOpen] = useState(false);
  const [upstoxOpen, setUpstoxOpen] = useState(false);
  const inFullTab = isFullTab();
  useEffect(() => bus.onStatus(setStatus), [bus]);

  const openInFullTab = (): void => {
    chrome.tabs.create({
      url: chrome.runtime.getURL("src/tab/index.html"),
    });
  };

  return (
    <>
      <header className="flex h-8 shrink-0 items-center gap-3 border-b border-border bg-topbar px-2">
        <div className="flex items-center gap-1.5">
          <span className="font-sans text-xs font-semibold tracking-tight">
            Terminal
          </span>
          <WsStatusPill status={status} />
        </div>

        <div className="min-w-0 flex-1 overflow-x-auto">
          <LayoutTabsList />
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {inFullTab ? null : (
            <button
              type="button"
              onClick={openInFullTab}
              className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              title="Open Terminal in a full browser tab"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setSyncOpen(true)}
            className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            title="Sync market data — download daily candles for all selected markets"
          >
            <Database className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setKiteOpen(true)}
            className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            title="Kite accounts — add credentials, log in, manage tokens"
          >
            <KeyRound className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setUpstoxOpen(true)}
            className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            title="Upstox accounts — login to enable realtime market-data feed on charts"
          >
            <CandlestickChart className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            title="Settings — export / import preferences, clear cache"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      <SyncDialog open={syncOpen} onClose={() => setSyncOpen(false)} />
      <KiteAccountsDialog open={kiteOpen} onClose={() => setKiteOpen(false)} />
      <UpstoxAccountsDialog
        open={upstoxOpen}
        onClose={() => setUpstoxOpen(false)}
      />
      <SettingsSheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />
    </>
  );
}

/**
 * Compact status pill that grows when the connection is anything other
 * than `connected` — surfaces the failure mode visually instead of
 * relying on the user to spot a 6-px dot. When disconnected for >2 s
 * the pill becomes a clickable "Reconnect" button (the bus client
 * already auto-reconnects on a backoff schedule, but the manual nudge
 * is reassuring on flaky networks).
 */
function WsStatusPill({ status }: { status: WsStatus }): React.ReactElement {
  const bus = useMemo(() => getBusClient(), []);
  // Debounce the "show reconnect" affordance so transient disconnects
  // (a few hundred ms during the proxy's backoff) don't flash a button
  // the user wasn't going to click anyway.
  const [showReconnect, setShowReconnect] = useState(false);
  const timerRef = useRef<number | null>(null);
  useEffect(() => {
    if (status === "disconnected") {
      timerRef.current = window.setTimeout(() => setShowReconnect(true), 2000);
    } else {
      setShowReconnect(false);
    }
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, [status]);

  const dotColor =
    status === "connected"
      ? "bg-success"
      : status === "connecting"
        ? "bg-warning"
        : "bg-destructive";

  if (status === "connected") {
    // Stay compact when everything's fine — a tiny green dot, no label.
    return (
      <span
        className="flex items-center gap-1 text-[10px] text-muted-foreground"
        title="Data feed connected"
      >
        <span className={`inline-block h-1.5 w-1.5 rounded-full ${dotColor}`} />
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={() => bus.connect()}
      // Disconnected → solid destructive-tinted pill with a refresh icon
      // when the debounce expires. Connecting → quieter amber.
      className={`flex items-center gap-1.5 rounded-sm px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
        status === "disconnected"
          ? "bg-destructive/15 text-destructive hover:bg-destructive/25"
          : "bg-warning/15 text-warning"
      }`}
      title={
        status === "disconnected"
          ? "Data feed disconnected — click to retry"
          : "Connecting to data feed…"
      }
    >
      <span className={`inline-block h-1.5 w-1.5 rounded-full ${dotColor}`} />
      <span>{status === "connecting" ? "Connecting" : "Disconnected"}</span>
      {showReconnect && status === "disconnected" ? (
        <RefreshCw className="h-2.5 w-2.5" />
      ) : null}
    </button>
  );
}
