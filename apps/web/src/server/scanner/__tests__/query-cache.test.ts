import { describe, expect, it } from "vitest";
import { QueryCache } from "../query-cache.js";

describe("query-cache", () => {
  it("stores and retrieves scan results matching version", () => {
    const cache = new QueryCache(5);
    const mockRows = [{ symbol: "NSE:TCS", values: [25] }];

    cache.set(1, "query-a", { total: 1, rows: mockRows });

    const hit = cache.get(1, "query-a");
    expect(hit).not.toBeNull();
    expect(hit?.total).toBe(1);
    expect(hit?.rows[0]?.symbol).toBe("NSE:TCS");

    // Version mismatch returns null (automatic invalidation)
    const missOldVersion = cache.get(2, "query-a");
    expect(missOldVersion).toBeNull();
  });

  it("evicts least recently used entry when reaching capacity", () => {
    const cache = new QueryCache(2);

    cache.set(1, "q1", { total: 1, rows: [] });
    cache.set(1, "q2", { total: 2, rows: [] });

    // Touch q1
    cache.get(1, "q1");

    // Add q3, should evict q2 because q1 was recently touched
    cache.set(1, "q3", { total: 3, rows: [] });

    expect(cache.get(1, "q1")).not.toBeNull();
    expect(cache.get(1, "q3")).not.toBeNull();
    expect(cache.get(1, "q2")).toBeNull();
  });
});
