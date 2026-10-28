import type { Bar } from "../types.js";
import type { MarketDataFeed, MarketDataRequest } from "../ports/MarketDataFeed.js";

/** Owns the optional live bar subscription for the engine's current market. */
export class LiveSession {
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly feed: MarketDataFeed,
    private request: MarketDataRequest,
    private readonly onBar: (bar: Bar) => void,
  ) {}

  get active(): boolean {
    return this.unsubscribe !== null;
  }

  update(request: MarketDataRequest): void {
    const running = this.active;
    this.stop();
    this.request = request;
    if (running) this.start();
  }

  start(): void {
    if (this.unsubscribe || !this.feed.subscribe) return;
    this.unsubscribe = this.feed.subscribe(this.request, this.onBar);
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }
}
