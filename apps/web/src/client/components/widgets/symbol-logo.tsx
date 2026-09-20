/**
 * Shared per-symbol logo chip.
 * Zero non-null assertions (!).
 */

import type React from "react";
import { useState } from "react";

export function SymbolLogo({
  logoid,
  fallbackLetter,
  symbol,
  className = "h-3.5 w-3.5",
}: {
  logoid?: string;
  fallbackLetter?: string;
  symbol?: string;
  className?: string;
}): React.ReactElement {
  const [errored, setErrored] = useState(false);

  const letter =
    fallbackLetter ??
    (symbol !== undefined
      ? (symbol.includes(":") ? symbol.split(":")[1] : symbol)?.charAt(0) ?? "?"
      : "?");

  if (logoid !== undefined && logoid.length > 0 && !errored) {
    return (
      <img
        src={`https://s3-symbol-logo.tradingview.com/${logoid}.svg`}
        alt=""
        loading="lazy"
        decoding="async"
        className={`${className} shrink-0 rounded-full bg-muted/60 object-cover`}
        onError={() => setErrored(true)}
      />
    );
  }
  return (
    <span
      className={`flex ${className} shrink-0 items-center justify-center rounded-full bg-primary/15 text-[8px] font-semibold uppercase text-primary`}
    >
      {letter}
    </span>
  );
}
