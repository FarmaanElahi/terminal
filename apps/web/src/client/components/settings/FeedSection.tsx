/**
 * FeedSection — Real-time data feed connection details inside Settings Dialog.
 * Zero non-null assertions (!).
 */

import React from "react";
import { Activity, Radio, RefreshCw } from "lucide-react";
import { useFeedStatus } from "../../lib/use-feed-status.js";

export function FeedSection(): React.ReactElement {
  const { status, dotColorClass, tooltip } = useFeedStatus();

  return (
    <div className="flex flex-col gap-4">
      {/* Header */}
      <div className="border-b border-border pb-3">
        <h3 className="text-sm font-semibold text-foreground">Market Data Feed</h3>
        <p className="text-xs text-muted-foreground">
          Real-time Upstox WebSocket market depth (DOM) and quote ticker status.
        </p>
      </div>

      <div className="flex flex-col gap-3">
        {/* Connection status card */}
        <div className="rounded-md border border-border bg-card/60 p-3.5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-foreground flex items-center gap-2">
              <span className={`h-2.5 w-2.5 rounded-full ${dotColorClass}`} />
              Connection State
            </span>
            <span className="text-xs font-mono font-medium capitalize text-foreground">
              {status}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {tooltip}
          </p>
        </div>

        {/* Feed Details */}
        <div className="rounded-md border border-border bg-card/60 p-3 text-xs flex flex-col gap-2">
          <div className="flex items-center justify-between py-1 border-b border-border/40">
            <span className="text-muted-foreground">WebSocket Endpoint</span>
            <code className="text-[11px] font-mono text-foreground">/feed (Cloudflare FeedDO)</code>
          </div>
          <div className="flex items-center justify-between py-1 border-b border-border/40">
            <span className="text-muted-foreground">Protocol Version</span>
            <code className="text-[11px] font-mono text-foreground">v2 (Protobuf binary feed)</code>
          </div>
          <div className="flex items-center justify-between py-1">
            <span className="text-muted-foreground">Keepalive Protocol</span>
            <span className="text-[11px] text-foreground">Automatic WebSocket Ping/Pong</span>
          </div>
        </div>
      </div>
    </div>
  );
}
