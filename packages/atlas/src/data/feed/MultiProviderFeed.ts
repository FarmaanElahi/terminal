import type { MarketDataFeed, MarketDataRequest } from "../../core/ports/MarketDataFeed.js";
import type { MarketDataProvider } from "../../core/ports/MarketDataProvider.js";
import type { Bar } from "../../core/types.js";
import { CachingDataFeed } from "./CachingDataFeed.js";
import { ProviderRegistry } from "./ProviderRegistry.js";
import { RegistryFetchFeed } from "./RegistryFetchFeed.js";

/** The registry capability a feed may also expose. */
export type ProviderFeed = MarketDataFeed & {
  registerProvider(name: string, provider: MarketDataProvider): void;
  unregisterProvider(name: string): boolean;
  hasProvider(name: string): boolean;
  providers(): readonly string[];
  providerInstance(name: string): MarketDataProvider | undefined;
};

export function isProviderFeed(feed: MarketDataFeed): feed is ProviderFeed {
  return typeof (feed as Partial<ProviderFeed>).registerProvider === "function";
}

/**
 * Default data adapter. It implements the MarketDataFeed port, owns a
 * ProviderRegistry, and routes fetch work through RegistryFetchFeed and a
 * CachingDataFeed.
 */
export class MultiProviderFeed implements MarketDataFeed {
  private readonly registry = new ProviderRegistry();
  private readonly cache = new CachingDataFeed(new RegistryFetchFeed(this.registry));

  registerProvider(name: string, provider: MarketDataProvider): void {
    this.registry.register(name, provider);
    this.cache.clear();
  }

  unregisterProvider(name: string): boolean {
    const removed = this.registry.unregister(name);
    if (removed) this.cache.clear();
    return removed;
  }

  hasProvider(name: string): boolean {
    return this.registry.has(name);
  }

  providers(): readonly string[] {
    return this.registry.names();
  }

  providerInstance(name: string): MarketDataProvider | undefined {
    return this.registry.get(name);
  }

  loadBars(request: MarketDataRequest) {
    return this.cache.loadBars(request);
  }

  subscribe(request: MarketDataRequest, onBar: (bar: Bar) => void): () => void {
    return this.cache.subscribe(request, onBar);
  }
}
