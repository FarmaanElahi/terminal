import { describe, expect, it, vi } from "vitest";
import { UpstoxAliasProvider } from "../alias-provider.js";
import type { NativeProvider } from "../provider.js";

function nativeStub() {
  const info = {
    name: "native",
    displayName: "Upstox (local)",
    requiresApiKey: false,
    supportedTimeframes: ["1D"],
    capabilities: { enumerate: true, stream: true, symbolInfo: true },
  };
  const getBars = vi.fn(async () => [
    { time: 1, open: 1, high: 2, low: 1, close: 2, volume: 3 },
  ]);
  const getSymbolInfo = vi.fn(async () => ({ ticker: "RELIANCE" }));
  const unsubscribe = vi.fn();
  const subscribe = vi.fn(() => unsubscribe);
  const configure = vi.fn();
  const setToken = vi.fn();
  return {
    provider: {
      info: () => info,
      getBars,
      getSymbolInfo,
      subscribe,
      configure,
      setToken,
    } as unknown as NativeProvider,
    getBars,
    getSymbolInfo,
    subscribe,
    configure,
    setToken,
    unsubscribe,
  };
}

describe("UpstoxAliasProvider", () => {
  it("has no symbol index and delegates bars/info to native", async () => {
    const stub = nativeStub();
    const alias = new UpstoxAliasProvider(stub.provider);
    expect("listSymbols" in alias).toBe(false);
    expect(alias.info()).toMatchObject({
      name: "upstox",
      capabilities: { enumerate: false, stream: true, symbolInfo: true },
    });

    const bars = await alias.getBars("RELIANCE", "1D", {});
    expect(bars).toHaveLength(1);
    expect(stub.getBars).toHaveBeenCalledWith("RELIANCE", "1D", {});
    await alias.getSymbolInfo("RELIANCE");
    expect(stub.getSymbolInfo).toHaveBeenCalledWith("RELIANCE");
  });

  it("delegates subscribe and configuration", () => {
    const stub = nativeStub();
    const alias = new UpstoxAliasProvider(stub.provider);
    const onBar = vi.fn();
    const unsubscribe = alias.subscribe("RELIANCE", "1D", onBar);
    expect(stub.subscribe).toHaveBeenCalledWith("RELIANCE", "1D", onBar, undefined);
    expect(unsubscribe).toBe(stub.unsubscribe);

    alias.configure({ accessToken: "token" });
    alias.setToken("token");
    expect(stub.configure).toHaveBeenCalledWith({ accessToken: "token" });
    expect(stub.setToken).toHaveBeenCalledWith("token");
  });
});
