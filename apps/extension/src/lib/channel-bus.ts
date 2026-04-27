/**
 * Pub/sub event bus for cross-widget channel linking.
 *
 * Panes are assigned a color channel; events broadcast to all panes on the
 * same channel. Used in M4 for "click a symbol in the watchlist, the chart
 * widget on the same channel updates".
 *
 * Port of terminal-data/src/web/src/lib/channel-bus.ts
 */

import type { ChannelColor, ChannelEvent } from "../types/layout.js";

type ChannelHandler = (event: ChannelEvent) => void;

class ChannelBus {
  private readonly listeners = new Map<ChannelColor, Set<ChannelHandler>>();

  subscribe(channel: ChannelColor, handler: ChannelHandler): () => void {
    let set = this.listeners.get(channel);
    if (set === undefined) {
      set = new Set();
      this.listeners.set(channel, set);
    }
    set.add(handler);
    return () => {
      this.listeners.get(channel)?.delete(handler);
    };
  }

  broadcast(event: ChannelEvent): void {
    const handlers = this.listeners.get(event.channel);
    if (handlers === undefined) return;
    for (const h of handlers) {
      try {
        h(event);
      } catch (err) {
        console.error("[terminal:channel-bus] handler threw:", err);
      }
    }
  }
}

export const channelBus = new ChannelBus();
