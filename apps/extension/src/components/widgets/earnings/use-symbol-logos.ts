/**
 * Maps `NSE:TICKER` → TradingView logo slug, read from the screener's
 * existing IDB symbol-universe cache.
 *
 * The NSE calendar carries no logo information, so this joins against the
 * cache the screener already maintains rather than paying for a `/scan`.
 * A cache miss is not an error — `SymbolLogo` falls back to a letter
 * avatar, so an unsynced market simply shows initials.
 */

import { useEffect, useState } from "react";

import {
  cacheKeyForSymbol,
  readSymbolCache,
} from "../../../lib/symbols-cache.js";

/**
 * One entry per distinct exchange cache file touched. In practice the
 * earnings calendar is entirely `NSE:`, so this is a single read.
 */
export function useSymbolLogos(symbols: ReadonlyArray<string>): Map<string, string> {
  const [logos, setLogos] = useState<Map<string, string>>(() => new Map());

  // Keyed on the set of cache files rather than the symbol list: the list
  // changes on every refresh, but the files it maps to essentially never
  // do, so this reloads once instead of on each poll.
  const keys = Array.from(
    new Set(
      symbols
        .map((s) => cacheKeyForSymbol(s))
        .filter((k): k is string => k !== null),
    ),
  )
    .sort()
    .join(",");

  useEffect(() => {
    if (keys === "") return;
    let alive = true;
    void Promise.all(keys.split(",").map((k) => readSymbolCache(k)))
      .then((files) => {
        if (!alive) return;
        const next = new Map<string, string>();
        for (const file of files) {
          if (file === null) continue;
          for (const meta of file.symbols) {
            if (typeof meta.logo === "string" && meta.logo !== "") {
              next.set(meta.s, meta.logo);
            }
          }
        }
        setLogos(next);
      })
      .catch(() => {
        // Cache unreadable — letter avatars are a fine degraded state.
      });
    return () => {
      alive = false;
    };
  }, [keys]);

  return logos;
}
