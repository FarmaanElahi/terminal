import type { BarPage, MarketDataFeed, MarketDataRequest } from "../../core/ports/MarketDataFeed.js";
import type { MarketDataProvider, ProviderBarRange } from "../../core/ports/MarketDataProvider.js";
import type { Bar } from "../../core/types.js";
import type { ProviderRegistry } from "./ProviderRegistry.js";

/** Adapts a ProviderRegistry to the MarketDataFeed port. */
export class RegistryFetchFeed implements MarketDataFeed {
  constructor(private readonly registry: ProviderRegistry) {}

  async loadBars(request: MarketDataRequest): Promise<BarPage> {
    const target = this.target(request.symbol);
    if (!target) return { bars: [] };
    const bars = await target.provider.getBars(
      target.ticker,
      request.timeframe,
      providerRange(request),
    );
    return {
      bars,
      ...(request.requestId ? { requestId: request.requestId } : {}),
    };
  }

  subscribe(request: MarketDataRequest, onBar: (bar: Bar) => void): () => void {
    const target = this.target(request.symbol);
    return target?.provider.subscribe?.(
      target.ticker,
      request.timeframe,
      onBar,
    ) ?? (() => undefined);
  }

  private target(symbol: string): { provider: MarketDataProvider; ticker: string } | null {
    const resolved = this.registry.resolve(symbol);
    if (!resolved) return null;
    const provider = this.registry.get(resolved.provider);
    return provider ? { provider, ticker: resolved.ticker } : null;
  }
}

export function providerRange(request: MarketDataRequest): ProviderBarRange {
  return {
    ...(request.from !== undefined ? { from: request.from } : {}),
    ...(request.to !== undefined ? { to: request.to } : {}),
    ...(request.count !== undefined ? { limit: request.count } : {}),
  };
}
