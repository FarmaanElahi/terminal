/**
 * Cross-widget symbol-selection plumbing.
 *
 * Each widget instance lives inside a pane that may have a `channelColor`
 * (one of blue/red/green/yellow). Widgets on the same channel share a
 * `ChannelContext` whose `symbol` field is the *currently-selected symbol*
 * for that group; widgets in panes with `channelColor: null` share the
 * `globalContext`.
 *
 * Three things happen when a widget changes the selected symbol:
 *
 *   1. `layout-store` is updated so the new symbol is persisted alongside
 *      the rest of the layout (page reloads keep their selection).
 *   2. `channelBus` is broadcast so live subscribers (sibling widgets, the
 *      mini-chart, the alerts widget …) react in the same frame without
 *      round-tripping through React state.
 *   3. The TradingView bridge (see `bg-relay-tv` / `tv_content.ts`) is
 *      poked via the bus client so the actual chart on tradingview.com
 *      changes its symbol — exactly what the user asked for.
 *
 * Callers should use the `useWidgetChannel(instanceId)` hook; everything
 * else here is glue.
 */

import { useCallback } from "react";

import { getBusClient } from "./bus-client.js";
import { channelBus } from "./channel-bus.js";
import { useLayoutStore } from "../stores/layout-store.js";
import type { ChannelColor, LayoutNode } from "../types/layout.js";

/**
 * Walk the layout tree once looking for the widget instance with id
 * `tabId`. Returns either the widget's `channelColor` (null = global)
 * wrapped in `{ found: true, … }`, or `{ found: false }` so callers can
 * distinguish "found on the global channel" from "tab is not in this
 * layout".
 *
 * Channel ownership lives on the **widget instance** (per-tab), not the
 * pane — so dragging a tab between panes keeps its channel binding.
 */
function findOwningPaneChannel(
  node: LayoutNode,
  tabId: string,
):
  | { found: true; channel: ChannelColor | null }
  | { found: false } {
  if (node.type === "pane") {
    const tab = node.tabs.find((t) => t.id === tabId);
    if (tab !== undefined) {
      return { found: true, channel: tab.channelColor };
    }
    return { found: false };
  }
  for (const child of node.children) {
    const r = findOwningPaneChannel(child, tabId);
    if (r.found) return r;
  }
  return { found: false };
}

/**
 * Hook the screener (or any widget) uses to learn its channel and follow
 * + drive the selected symbol on it.
 *
 * Returns `{ channel, selectedSymbol, setSelectedSymbol }` where:
 *   - `channel`        — the resolved channel color (null = global, or the
 *                        pane is no longer in any layout).
 *   - `selectedSymbol` — the symbol currently active on this channel.
 *   - `setSelectedSymbol(symbol)` — publishes a new selection. Updates the
 *     layout-store (persistence + React subscribers), broadcasts on the
 *     channel bus (synchronous fan-out for non-React listeners), and tells
 *     the bus-client to forward to the TradingView content script so the
 *     actual chart on tradingview.com follows.
 */
export function useWidgetChannel(instanceId: string): {
  channel: ChannelColor | null;
  selectedSymbol: string | undefined;
  setSelectedSymbol: (symbol: string) => void;
} {
  const channel = useLayoutStore((s) => {
    const layout = s.layouts.find((l) => l.id === s.activeLayoutId);
    if (layout === undefined) return null;
    const r = findOwningPaneChannel(layout.root, instanceId);
    return r.found ? r.channel : null;
  });

  const selectedSymbol = useLayoutStore((s) => {
    if (channel === null) return s.globalContext.symbol;
    return s.channelContexts[channel]?.symbol;
  });

  const setSelectedSymbol = useCallback(
    (symbol: string) => {
      // 1. Persist + notify React subscribers via the layout store.
      if (channel === null) {
        useLayoutStore.getState().updateGlobalContext({ symbol });
      } else {
        useLayoutStore.getState().updateChannelContext(channel, { symbol });
      }

      // 2. Synchronous fan-out for non-React listeners.
      // ChannelBus only knows about the four colour channels, not "global".
      // For ungrouped widgets we still synthesise a broadcast under "blue"
      // so anything explicitly listening on blue from a global pane works
      // — most callers should subscribe via `useLayoutStore` instead.
      channelBus.broadcast({
        type: "symbol",
        payload: { symbol },
        sourceId: instanceId,
        channel: channel ?? "blue",
      });

      // 3. Forward to tradingview.com content script via the SW bridge.
      try {
        getBusClient().publishTvSymbol(symbol);
      } catch (err) {
        console.warn("[widget-channel] TV publish failed:", err);
      }
    },
    [channel, instanceId],
  );

  return { channel, selectedSymbol, setSelectedSymbol };
}

export type { ChannelColor } from "../types/layout.js";
