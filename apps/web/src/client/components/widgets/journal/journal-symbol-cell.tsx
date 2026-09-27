/**
 * Consistent symbol cell renderer for Journal widgets.
 * Mirrors the Screener widget: SymbolLogo + bare ticker (font-mono) + company name (muted).
 * Zero non-null assertions (!).
 */

import type React from "react";
import { memo } from "react";
import { ExternalLink } from "lucide-react";
import { SymbolLogo } from "../symbol-logo";
import { useSymbolStore } from "../../../stores/symbol-store.js";

interface JournalSymbolCellProps {
  symbol: string;
  onClick?: () => void;
  showName?: boolean;
  customBadge?: string;
  className?: string;
}

export const JournalSymbolCell = memo(function JournalSymbolCell({
  symbol,
  onClick,
  showName = true,
  customBadge,
  className = "",
}: JournalSymbolCellProps): React.ReactElement {
  const getSymbol = useSymbolStore((s) => s.getSymbol);
  const bare = symbol.includes(":") ? (symbol.split(":")[1] ?? symbol) : symbol;
  const meta = getSymbol(symbol) ?? getSymbol(bare);
  const companyName = meta?.d;
  const logoid = meta?.logoid;

  return (
    <div className={`flex items-center gap-1.5 whitespace-nowrap ${className}`}>
      {onClick ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClick();
          }}
          className="flex items-center gap-1.5 hover:text-primary transition-colors cursor-pointer group text-left"
          title={`Focus ${bare}${companyName ? ` · ${companyName}` : ""} in Chart`}
        >
          <SymbolLogo
            logoid={logoid}
            symbol={symbol}
            fallbackLetter={bare.charAt(0)}
            className="h-3.5 w-3.5"
          />
          <span className="font-mono font-medium text-foreground tracking-tight group-hover:text-primary">
            {bare}
          </span>
          <ExternalLink className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground shrink-0" />
        </button>
      ) : (
        <div className="flex items-center gap-1.5">
          <SymbolLogo
            logoid={logoid}
            symbol={symbol}
            fallbackLetter={bare.charAt(0)}
            className="h-3.5 w-3.5"
          />
          <span className="font-mono font-medium text-foreground tracking-tight">
            {bare}
          </span>
        </div>
      )}

      {customBadge && (
        <span className="text-[10px] font-normal text-muted-foreground bg-muted px-1.5 py-0.2 rounded truncate max-w-[120px]">
          {customBadge}
        </span>
      )}
    </div>
  );
});
