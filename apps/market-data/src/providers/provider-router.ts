import type {
  BackendSymbolItem,
  MarketDataProvider,
} from "./market-data-provider";
import { UpstoxProvider } from "./upstox/upstox-provider";

export class ProviderRouter {
  private readonly specialistProviders: MarketDataProvider[] = [];
  private fallbackProvider: MarketDataProvider | null = null;

  constructor(opts?: { fallbackProvider?: MarketDataProvider }) {
    // Register default specialist broker providers
    this.registerSpecialistProvider(new UpstoxProvider());
    if (opts?.fallbackProvider) {
      this.setFallbackProvider(opts.fallbackProvider);
    }
  }

  registerSpecialistProvider(provider: MarketDataProvider): void {
    this.specialistProviders.push(provider);
  }

  setFallbackProvider(provider: MarketDataProvider): void {
    this.fallbackProvider = provider;
  }

  getFallbackProvider(): MarketDataProvider | null {
    return this.fallbackProvider;
  }

  /**
   * Find the specialist provider that supports the exchange of the given symbol.
   * If no specialist provider matches, falls back to the universal fallback provider.
   */
  getProviderForSymbol(symbol: BackendSymbolItem): MarketDataProvider | null {
    const exch = symbol.exch;
    for (const provider of this.specialistProviders) {
      if (provider.supportsExchange(exch)) {
        return provider;
      }
    }
    return this.fallbackProvider;
  }

  /** Find specialist provider directly by exchange string (e.g. "NSE", "BSE"). */
  getSpecialistForExchange(exchange: string): MarketDataProvider | null {
    for (const provider of this.specialistProviders) {
      if (provider.supportsExchange(exchange)) {
        return provider;
      }
    }
    return null;
  }

  /** Alias for getSpecialistForExchange */
  getProviderForExchange(exchange: string): MarketDataProvider | null {
    return this.getSpecialistForExchange(exchange);
  }
}
