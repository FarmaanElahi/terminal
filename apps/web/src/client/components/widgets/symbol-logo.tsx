/**
 * Shared per-symbol logo chip with automatic store lookup and CDN fallback.
 * Zero non-null assertions (!).
 */

import type React from "react";
import { useState } from "react";
import { useSymbolStore } from "../../stores/symbol-store.js";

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
  const [useProxy, setUseProxy] = useState(false);

  // Automatically lookup logoid from symbol-store if not passed explicitly
  const storeLogoid = useSymbolStore((s) => {
    if (!symbol) return undefined;
    const bare = symbol.includes(":") ? symbol.split(":")[1] ?? symbol : symbol;
    return (
      s.getSymbol(symbol)?.logoid ??
      s.getSymbol(bare)?.logoid ??
      s.getSymbol(`NSE:${bare}`)?.logoid ??
      s.getSymbol(`BSE:${bare}`)?.logoid
    );
  });

  const effectiveLogoid = logoid ?? storeLogoid;

  const letter =
    fallbackLetter ??
    (symbol !== undefined
      ? (symbol.includes(":") ? symbol.split(":")[1] : symbol)?.charAt(0) ?? "?"
      : "?");

  if (effectiveLogoid !== undefined && effectiveLogoid.length > 0 && !errored) {
    const slug = effectiveLogoid.endsWith(".svg") ? effectiveLogoid : `${effectiveLogoid}.svg`;
    const src = useProxy
      ? `/proxy/tv/logo/${slug}`
      : `https://s3-symbol-logo.tradingview.com/${slug}`;

    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        className={`${className} shrink-0 rounded-full bg-muted/60 object-cover`}
        onError={() => {
          if (!useProxy) {
            setUseProxy(true);
          } else {
            setErrored(true);
          }
        }}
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
