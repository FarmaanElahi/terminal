import { describe, expect, it } from "vitest";

import { ProviderRegistry } from "../src/data/feed/ProviderRegistry.js";
import { FakeProvider } from "./helpers/fake-provider.js";

describe("ProviderRegistry", () => {
  it("normalizes names and resolves qualified and bare symbols", () => {
    const registry = new ProviderRegistry();
    registry.register("Binance", new FakeProvider());

    expect(registry.has("binance")).toBe(true);
    expect(registry.names()).toEqual(["binance"]);
    expect(registry.resolve("binance:BTCUSDT")).toEqual({
      provider: "binance",
      ticker: "BTCUSDT",
    });
    expect(registry.resolve("BTCUSDT")).toEqual({
      provider: "binance",
      ticker: "BTCUSDT",
    });
  });

  it("returns null when nothing is registered", () => {
    expect(new ProviderRegistry().resolve("BTCUSDT")).toBeNull();
  });
});
