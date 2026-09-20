import { describe, it, expect, vi } from "vitest";
import { SYNC_PRESETS, type SyncProgress } from "../bars-sync.js";
import { TvWsClient } from "../tv-ws-client.js";

describe("bars-sync & TvWsClient", () => {
  it("defines standard SYNC_PRESETS with expected markets and exchanges", () => {
    expect(SYNC_PRESETS.length).toBe(4);
    const nse = SYNC_PRESETS.find((p) => p.id === "india-nse");
    expect(nse).toBeDefined();
    expect(nse?.market).toBe("india");
    expect(nse?.exchanges).toEqual(["NSE"]);

    const bse = SYNC_PRESETS.find((p) => p.id === "india-bse");
    expect(bse).toBeDefined();
    expect(bse?.market).toBe("india");
    expect(bse?.exchanges).toEqual(["BSE"]);

    const nasdaq = SYNC_PRESETS.find((p) => p.id === "america-nasdaq");
    expect(nasdaq).toBeDefined();
    expect(nasdaq?.market).toBe("america");
    expect(nasdaq?.exchanges).toEqual(["NASDAQ"]);

    const nyse = SYNC_PRESETS.find((p) => p.id === "america-nyse");
    expect(nyse).toBeDefined();
    expect(nyse?.market).toBe("america");
    expect(nyse?.exchanges).toEqual(["NYSE"]);
  });

  it("handles TvWsClient singleton instance", () => {
    const client1 = TvWsClient.getInstance();
    const client2 = TvWsClient.getInstance();
    expect(client1).toBe(client2);
  });

  it("tracks progress states in SyncProgress shape", () => {
    const progress: SyncProgress = {
      phase: "fetching",
      totalSymbols: 100,
      done: 45,
      failed: 2,
      currentSymbol: "NSE:RELIANCE",
    };

    expect(progress.phase).toBe("fetching");
    expect(progress.done).toBe(45);
    expect(progress.totalSymbols).toBe(100);
    expect(progress.currentSymbol).toBe("NSE:RELIANCE");
  });
});
