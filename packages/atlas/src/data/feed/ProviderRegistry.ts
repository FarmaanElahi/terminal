import type { MarketDataProvider } from "../../core/ports/MarketDataProvider.js";

export interface ResolvedSymbol {
  provider: string;
  ticker: string;
}

export interface ParsedSymbol {
  provider: string | null;
  ticker: string;
}

/** Split `provider:TICKER` into its parts. */
export function parseSymbol(raw: string): ParsedSymbol {
  const value = raw.trim();
  const separator = value.indexOf(":");
  if (separator <= 0) return { provider: null, ticker: value };
  return {
    provider: value.slice(0, separator).trim().toLowerCase(),
    ticker: value.slice(separator + 1),
  };
}

/**
 * Named provider registry. It owns registration and symbol routing; it does not
 * fetch bars. Registration order is preserved for bare-symbol routing.
 */
export class ProviderRegistry {
  private readonly entries = new Map<string, MarketDataProvider>();

  register(name: string, provider: MarketDataProvider): void {
    const key = normalizeName(name);
    if (!key) throw new Error("Provider name is required");
    this.entries.set(key, provider);
  }

  unregister(name: string): boolean {
    return this.entries.delete(normalizeName(name));
  }

  has(name: string): boolean {
    return this.entries.has(normalizeName(name));
  }

  get(name: string): MarketDataProvider | undefined {
    return this.entries.get(normalizeName(name));
  }

  names(): readonly string[] {
    return [...this.entries.keys()];
  }

  resolve(raw: string, options: { default?: string | null } = {}): ResolvedSymbol | null {
    const { provider, ticker } = parseSymbol(raw);
    if (provider) {
      if (!this.entries.has(provider)) return null;
      return { provider, ticker };
    }
    if (options.default) {
      const fallback = normalizeName(options.default);
      if (this.entries.has(fallback)) return { provider: fallback, ticker };
    }
    const first = this.entries.keys().next();
    return first.done ? null : { provider: first.value, ticker };
  }
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}
