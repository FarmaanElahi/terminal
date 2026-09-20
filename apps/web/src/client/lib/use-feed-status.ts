/**
 * Realtime hook for Feed connection status.
 * Reflects live connection state between FeedDO, Upstox upstream feed, and client data.
 * Zero non-null assertions (!).
 */
import { useEffect, useState } from "react";
import {
  WsChartTransport,
  type FeedStatusState,
} from "../chart/ws-chart-transport";

export interface UseFeedStatusResult extends FeedStatusState {
  dotColorClass: string;
  tooltip: string;
}

export function useFeedStatus(): UseFeedStatusResult {
  const [state, setState] = useState<FeedStatusState>(() =>
    WsChartTransport.getInstance().getFeedStatus(),
  );

  useEffect(() => {
    const transport = WsChartTransport.getInstance();
    // Ensure transport connection is initiated
    void transport.connect().catch(() => {});

    return transport.subscribeFeedStatus((next) => {
      setState(next);
    });
  }, []);

  // UI status rules requested:
  // "green meaning connected and recieved update, red mean error, oragn mean s connectiong"
  let dotColorClass = "bg-amber-500 animate-pulse";
  let tooltip = "Connecting to market feed…";

  if (state.status === "error" || state.status === "disconnected") {
    dotColorClass = "bg-destructive";
    tooltip = state.message
      ? `Feed error: ${state.message}`
      : "Data feed disconnected";
  } else if (state.status === "connecting") {
    dotColorClass = "bg-amber-500 animate-pulse";
    tooltip = state.message || "Connecting to Upstox feed…";
  } else if (state.status === "connected") {
    if (state.hasReceivedUpdate) {
      dotColorClass = "bg-emerald-500";
      tooltip = "Data feed connected (realtime market data active)";
    } else {
      dotColorClass = "bg-amber-500";
      tooltip = "Connected to Upstox feed (waiting for market updates…)";
    }
  }

  return {
    ...state,
    dotColorClass,
    tooltip,
  };
}
