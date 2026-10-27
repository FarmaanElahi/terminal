import type { MarketDataFeed } from "../ports/MarketDataFeed.js";
import type { MarketDataProvider } from "../ports/MarketDataProvider.js";
import type { Timeframe } from "../types.js";
import { isProviderFeed } from "../../data/feed/MultiProviderFeed.js";
import type { ProviderFeed } from "../../data/feed/MultiProviderFeed.js";

/** The engine-side load operation the data surface drives. */
export interface MarketDataLoader {
  load(symbol: string, timeframe?: Timeframe): Promise<void>;
}

/**
 * Data surface. It operates on the MarketDataFeed port only; when that feed is a
 * provider registry, the provider methods are active. A custom feed is left
 * alone, matching the renderer-control degradation model.
 */
export class DataController {
  private readonly registry: ProviderFeed | null;

  constructor(
    private readonly feed: MarketDataFeed,
    private readonly loader: MarketDataLoader,
  ) {
    this.registry = isProviderFeed(feed) ? feed : null;
  }

  /** Load a symbol through the active feed and push the bars into the engine. */
  load(symbol: string, timeframe?: Timeframe): Promise<void> {
    return this.loader.load(symbol, timeframe);
  }

  get marketDataFeed(): MarketDataFeed {
    return this.feed;
  }

  registerProvider(name: string, provider: MarketDataProvider): this {
    if (!this.registry) {
      console.warn(
        `[atlas] chart.data.registerProvider("${name}") ignored — the active feed is custom.`,
      );
      return this;
    }
    this.registry.registerProvider(name, provider);
    return this;
  }

  unregisterProvider(name: string): boolean {
    return this.registry?.unregisterProvider(name) ?? false;
  }

  hasProvider(name: string): boolean {
    return this.registry?.hasProvider(name) ?? false;
  }

  providers(): readonly string[] {
    return this.registry?.providers() ?? [];
  }
}
