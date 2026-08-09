/**
 * Shared per-symbol logo chip.
 *
 * Extracted from the screener table so every widget that lists symbols
 * renders them identically — same size, same fallback, same CDN. Import
 * this rather than re-implementing; a second copy is how the two drift.
 */

import type React from "react";
import { useState } from "react";

/**
 * 14×14 symbol logo. TradingView serves SVGs at
 * `https://s3-symbol-logo.tradingview.com/{logoid}.svg`; if no `logoid` is
 * available (simple/combo lists, pre-sync system lists, or symbols TV has
 * no logo for), we render a circular initials avatar so the column stays
 * aligned. `onError` swaps the broken `<img>` for the fallback at runtime
 * — TV's catalog isn't 100 % populated and we don't want a missing logo to
 * leave a broken-image glyph in the row.
 */
export function SymbolLogo({
  logoid,
  fallbackLetter,
}: {
  logoid: string | undefined;
  fallbackLetter: string;
}): React.ReactElement {
  const [errored, setErrored] = useState(false);

  if (logoid !== undefined && logoid.length > 0 && !errored) {
    return (
      <img
        src={`https://s3-symbol-logo.tradingview.com/${logoid}.svg`}
        alt=""
        loading="lazy"
        decoding="async"
        className="h-3.5 w-3.5 shrink-0 rounded-full bg-muted/60 object-cover"
        onError={() => setErrored(true)}
      />
    );
  }
  return (
    <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[8px] font-semibold uppercase text-primary">
      {fallbackLetter}
    </span>
  );
}
