import type {
  BackendSymbolItem,
  MarketDataProvider,
} from "./market-data-provider";
import { UpstoxProvider } from "./upstox-provider";

export class ProviderRouter {
  private readonly providers: MarketDataProvider[] = [];

  constructor() {
    // Register default providers
    this.registerProvider(new UpstoxProvider());
  }

  registerProvider(provider: MarketDataProvider): void {
    this.providers.push(provider);
  }

  /** Find the provider that supports the exchange of the given symbol. */
  getProviderForSymbol(symbol: BackendSymbolItem): MarketDataProvider | null {
    const exch = symbol.exch;
    for (const provider of this.providers) {
      if (provider.supportsExchange(exch)) {
        return provider;
      }
    }
    return null;
  }

  /** Find provider directly by exchange string (e.g. "NSE", "BSE", "NASDAQ"). */
  getProviderForExchange(exchange: string): MarketDataProvider | null {
    for (const provider of this.providers) {
      if (provider.supportsExchange(exchange)) {
        return provider;
      }
    }
    return null;
  }
}
