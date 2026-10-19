/**
 * FeedDemandPolicy — Pure decision logic for the lifespan of the outbound
 * market data feed, based on live client demand and the market session.
 * No timers, no I/O, deterministic.
 */

export const DEFAULT_IDLE_GRACE_MS = 30_000;

export type FeedDemandAction = "active" | "idle" | "dispose";

export interface FeedDemandInput {
  /** Is the market session currently open for this market? */
  readonly isMarketOpen: boolean;
  /** Active screener subscriptions plus live tick subscriptions. */
  readonly subscriberCount: number;
  /** Timestamp of the last moment demand dropped to zero, or null. */
  readonly idleSince: number | null;
  readonly now: number;
  readonly idleGraceMs?: number;
}

/**
 * Decides what the ScannerDO alarm should do with the feed:
 * - "dispose": market closed, or demand has been idle past the grace period.
 * - "idle": demand is zero but still inside the grace window (reschedule).
 * - "active": at least one listener exists (keep streaming).
 */
export function decideFeedAction(input: FeedDemandInput): FeedDemandAction {
  if (!input.isMarketOpen) return "dispose";
  if (input.subscriberCount > 0) return "active";
  if (input.idleSince === null) return "dispose";

  const graceMs = input.idleGraceMs ?? DEFAULT_IDLE_GRACE_MS;
  if (input.now - input.idleSince >= graceMs) return "dispose";
  return "idle";
}
