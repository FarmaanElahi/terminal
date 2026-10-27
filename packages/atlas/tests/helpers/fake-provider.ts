import type { MarketDataProvider } from "../../src/core/ports/MarketDataProvider.js";
import type { Bar } from "../../src/core/types.js";

export class FakeProvider implements MarketDataProvider {
  constructor(private readonly bars: readonly Bar[] = []) {}

  async getBars(): Promise<readonly Bar[]> {
    return this.bars;
  }
}
