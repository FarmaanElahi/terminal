import { MockFeed } from "@terminal/charts/core";
import type { Bar, Timeframe } from "@terminal/charts/core";

export class DemoFeed extends MockFeed {
  constructor(options?: ConstructorParameters<typeof MockFeed>[0]);
  subscribeBars(subscription: {
    symbol: string;
    timeframe: Timeframe;
    onBar: (bar: Bar) => void;
    onResetCacheNeeded?: () => void;
  }): () => void;
}
