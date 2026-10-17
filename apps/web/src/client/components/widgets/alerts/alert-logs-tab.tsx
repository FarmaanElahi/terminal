import { History } from "lucide-react";
import type React from "react";
import type { AlertLog } from "../../../../server/alerts/types.js";
import { alertTransport } from "../../../lib/alert-transport.js";
import { cleanAlertName, useSymbolMeta } from "../../../lib/symbol-format.js";
import { useAlertLogsStore } from "../../../stores/alert-logs-store.js";
import { useLayoutStore } from "../../../stores/layout-store.js";
import { Button } from "../../ui/button.js";
import { EmptyState } from "../../ui/empty-state.js";
import { SymbolLogo } from "../symbol-logo.js";

function fmt(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function AlertLogRow({
  log,
  isUnread,
  onSelect,
}: {
  log: AlertLog;
  isUnread: boolean;
  onSelect: (symbol: string) => void;
}): React.ReactElement {
  const { bare, canonicalSymbol } = useSymbolMeta(log.symbol);
  const isPrice =
    log.alertType === "price" ||
    log.timeframe === "1m" ||
    log.message.includes("crossed") ||
    log.message.includes("Crossing") ||
    log.name.includes("Crossing") ||
    log.name.includes("crossed");

  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(canonicalSymbol)}
        className="group flex w-full cursor-pointer items-start gap-2.5 border-b border-border/50 px-2.5 py-2 text-left transition-colors hover:bg-muted/30"
        title={bare ? `Focus ${bare} in Chart` : undefined}
      >
        <span
          className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${
            isUnread ? "bg-primary" : "bg-transparent"
          }`}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 rounded bg-muted/60 px-1.5 py-0.5">
              <SymbolLogo symbol={log.symbol} className="h-3.5 w-3.5" />
              <span className="font-mono text-[11px] font-semibold text-foreground group-hover:text-primary transition-colors">
                {bare}
              </span>
            </div>
            <span className="ml-auto font-mono text-xs font-medium text-foreground">
              {log.price.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
            </span>
            <span className="text-[10px] text-muted-foreground whitespace-nowrap">
              {fmt(log.timestamp)}
            </span>
          </div>

          <span className="truncate text-xs text-foreground/90 font-medium">
            {log.message}
          </span>

          {!isPrice ? (
            <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
              <span className="truncate max-w-[240px]">{cleanAlertName(log.name)}</span>
              {log.timeframe ? (
                <>
                  <span>·</span>
                  <span className="font-mono">{log.timeframe}</span>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      </button>
    </li>
  );
}

export function AlertLogsTab(): React.ReactElement {
  const logs = useAlertLogsStore((s) => s.logs);
  const lastReadTs = useAlertLogsStore((s) => s.lastReadTs);
  const markAllRead = useAlertLogsStore((s) => s.markAllRead);

  const handleSelect = (symbol: string): void => {
    if (symbol) {
      useLayoutStore.getState().updateGlobalContext({ symbol });
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-end gap-1 border-b border-border px-2 py-1">
        <Button size="sm" variant="ghost" onClick={markAllRead}>
          Mark all read
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void alertTransport.clearLogs().catch(() => undefined)}>
          Clear
        </Button>
      </div>
      {logs.length === 0 ? (
        <EmptyState title="No alerts fired yet" icon={<History className="h-5 w-5" />} />
      ) : (
        <ul className="min-h-0 flex-1 overflow-auto">
          {logs.map((l) => (
            <AlertLogRow
              key={l.id}
              log={l}
              isUnread={l.timestamp > lastReadTs}
              onSelect={handleSelect}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
