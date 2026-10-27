import type { BarPage, MarketDataFeed, MarketDataRequest } from "../../core/ports/MarketDataFeed.js";
import type { Bar } from "../../core/types.js";
import { BarStore, seriesKey, sharedBarStore } from "./BarStore.js";
import { parseSymbol } from "./ProviderRegistry.js";

/**
 * A MarketDataFeed decorator that caches bars in a shared BarStore. An initial
 * history request is served from cache when the series is already warm; ranged
 * requests are fetched and merged into the store. Live subscriptions pass
 * through.
 */
export class CachingDataFeed implements MarketDataFeed {
  constructor(
    private readonly inner: MarketDataFeed,
    private readonly store: BarStore = sharedBarStore,
  ) {}

  async loadBars(request: MarketDataRequest): Promise<BarPage> {
    const parsed = parseSymbol(request.symbol);
    const key = seriesKey(parsed.provider ?? "", parsed.ticker, request.timeframe);
    this.store.retainSymbol(parsed.ticker);

    const cached = this.store.get(key);
    const isHistory = request.from === undefined && request.to === undefined;
    if (cached && cached.length > 0 && isHistory) {
      const bars =
        request.count !== undefined ? cached.slice(-request.count) : cached;
      return {
        bars,
        ...(request.requestId ? { requestId: request.requestId } : {}),
      };
    }

    const page = await this.inner.loadBars(request);
    this.store.merge(key, page.bars);
    return page;
  }

  subscribe(request: MarketDataRequest, onBar: (bar: Bar) => void): () => void {
    return this.inner.subscribe?.(request, onBar) ?? (() => undefined);
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }
}
