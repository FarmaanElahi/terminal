import type {
  BarPage,
  MarketDataFeed,
  MarketDataRequest,
} from "../../src/core/ports/MarketDataFeed.js";
import type { Bar } from "../../src/core/types.js";

export class FakeFeed implements MarketDataFeed {
  readonly requests: MarketDataRequest[] = [];

  constructor(private readonly bars: readonly Bar[] = []) {}

  async loadBars(request: MarketDataRequest): Promise<BarPage> {
    this.requests.push(request);
    return {
      bars: this.bars,
      ...(request.requestId ? { requestId: request.requestId } : {}),
    };
  }
}
