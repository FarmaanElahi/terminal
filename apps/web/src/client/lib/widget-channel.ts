import { useCallback } from "react";
import { useLayoutStore } from "../stores/layout-store.js";
import type { ChannelColor, LayoutNode } from "../types/layout.js";
import { emitSymbolToParent } from "./iframe-bridge.js";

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
    const ctx = s.channelContexts[channel];
    return ctx?.symbol;
  });

  const setSelectedSymbol = useCallback(
    (symbol: string) => {
      if (channel === null) {
        useLayoutStore.getState().updateGlobalContext({ symbol });
      } else {
        useLayoutStore.getState().updateChannelContext(channel, { symbol });
      }
      emitSymbolToParent(symbol);
    },
    [channel],
  );

  return { channel, selectedSymbol, setSelectedSymbol };
}

export type { ChannelColor } from "../types/layout";
