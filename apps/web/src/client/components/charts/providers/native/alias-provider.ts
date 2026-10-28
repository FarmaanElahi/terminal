/**
 * Compatibility alias for persisted `upstox:SYMBOL` workspaces.
 *
 * It has no symbol index (no `listSymbols`) so it adds no duplicate 6,960-row
 * catalog. Explicit `upstox:RELIANCE` strings resolve to this provider and are
 * delegated to the local native implementation.
 */

import type {
  BarRange,
  DataProvider,
  OHLCV,
  ProviderInfo,
  SymbolInfo,
} from "@luxalgo/vela/plugin";
import type { NativeProvider } from "./provider.js";

export class UpstoxAliasProvider implements DataProvider {
  constructor(private readonly native: NativeProvider) {}

  info(): ProviderInfo {
    const info = this.native.info();
    return {
      ...info,
      name: "upstox",
      displayName: "Upstox (native alias)",
      capabilities: {
        ...info.capabilities,
        enumerate: false,
      },
    };
  }

  getBars(
    ticker: string,
    timeframe: string,
    range: BarRange,
  ): Promise<OHLCV[]> {
    return this.native.getBars(ticker, timeframe, range);
  }

  getSymbolInfo(ticker: string): Promise<SymbolInfo | undefined> {
    return this.native.getSymbolInfo(ticker);
  }

  subscribe(
    ticker: string,
    timeframe: string,
    onBar: (bar: OHLCV) => void,
    options?: { session?: string },
  ): () => void {
    return this.native.subscribe(ticker, timeframe, onBar, options);
  }

  configure(config: unknown): void {
    this.native.configure(config);
  }

  setToken(token: string | null): void {
    this.native.setToken(token);
  }
}
