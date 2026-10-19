/**
 * Unit tests for the feed demand policy (pure).
 */

import { describe, expect, it } from "vitest";
import { DEFAULT_IDLE_GRACE_MS, decideFeedAction } from "../feed-demand.js";

describe("decideFeedAction", () => {
  it("disposes the feed whenever the market is closed, even with listeners", () => {
    expect(
      decideFeedAction({
        isMarketOpen: false,
        subscriberCount: 5,
        idleSince: null,
        now: 1_000,
      }),
    ).toBe("dispose");
  });

  it("keeps the feed active while at least one listener exists", () => {
    expect(
      decideFeedAction({
        isMarketOpen: true,
        subscriberCount: 1,
        idleSince: 900,
        now: 1_000,
      }),
    ).toBe("active");
  });

  it("disposes immediately when demand was never observed", () => {
    expect(
      decideFeedAction({
        isMarketOpen: true,
        subscriberCount: 0,
        idleSince: null,
        now: 1_000,
      }),
    ).toBe("dispose");
  });

  it("stays idle inside the grace window", () => {
    expect(
      decideFeedAction({
        isMarketOpen: true,
        subscriberCount: 0,
        idleSince: 1_000,
        now: 1_000 + DEFAULT_IDLE_GRACE_MS - 1,
      }),
    ).toBe("idle");
  });

  it("disposes once the grace window is reached", () => {
    expect(
      decideFeedAction({
        isMarketOpen: true,
        subscriberCount: 0,
        idleSince: 1_000,
        now: 1_000 + DEFAULT_IDLE_GRACE_MS,
      }),
    ).toBe("dispose");
  });

  it("honours a custom grace window", () => {
    // 3s elapsed: idle under the 30s default, disposed under a 2s override.
    expect(
      decideFeedAction({
        isMarketOpen: true,
        subscriberCount: 0,
        idleSince: 1_000,
        now: 4_000,
        idleGraceMs: 2_000,
      }),
    ).toBe("dispose");
  });
});
