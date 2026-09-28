import { describe, it, expect, vi, beforeEach } from "vitest";
import { ChartHostRegistry } from "../registry.js";
import { parseKiteSymbol, zerodhaKiteHost } from "../zerodha-kite.js";
import { tradingViewHost } from "../tradingview.js";
import type { ChartHost, SymbolChangePayload } from "../types.js";

describe("ChartHost: parseKiteSymbol", () => {
  it("correctly parses valid exchange:symbol:token strings", () => {
    const res = parseKiteSymbol("NSE:CARTRADE:1384193");
    expect(res).toEqual({
      segment: "NSE",
      tradingsymbol: "CARTRADE",
      token: "1384193",
    });
  });

  it("handles symbols containing colons in between", () => {
    const res = parseKiteSymbol("BSE:TATA:MOTORS:500570");
    expect(res).toEqual({
      segment: "BSE",
      tradingsymbol: "TATA:MOTORS",
      token: "500570",
    });
  });

  it("returns null for malformed or missing parts", () => {
    expect(parseKiteSymbol("")).toBeNull();
    expect(parseKiteSymbol("NSE:CARTRADE")).toBeNull();
    expect(parseKiteSymbol("CARTRADE")).toBeNull();
    expect(parseKiteSymbol(null as any)).toBeNull();
  });
});

describe("ChartHost implementations", () => {
  it("zerodhaKiteHost canHandle checks", () => {
    expect(zerodhaKiteHost.canHandle({ symbol: "CARTRADE" })).toBe(false);
    expect(
      zerodhaKiteHost.canHandle({
        symbol: "CARTRADE",
        external_kite_symbol: "NSE:CARTRADE:1384193",
      }),
    ).toBe(true);
    expect(
      zerodhaKiteHost.canHandle({
        symbol: "INVALID",
        external_kite_symbol: "INVALID",
      }),
    ).toBe(false);
  });

  it("tradingViewHost canHandle checks", () => {
    expect(tradingViewHost.canHandle({ symbol: "NSE:RELIANCE" })).toBe(true);
    expect(tradingViewHost.canHandle({ symbol: "" })).toBe(false);
    expect(tradingViewHost.canHandle({ symbol: "   " })).toBe(false);
  });
});

describe("ChartHostRegistry", () => {
  let registry: ChartHostRegistry;

  beforeEach(() => {
    registry = new ChartHostRegistry();
  });

  it("registers and retrieves hosts", () => {
    registry.register(tradingViewHost);
    registry.register(zerodhaKiteHost);

    expect(registry.get("tradingview")).toBe(tradingViewHost);
    expect(registry.get("zerodha-kite")).toBe(zerodhaKiteHost);
    expect(registry.getAll()).toHaveLength(2);

    expect(registry.unregister("tradingview")).toBe(true);
    expect(registry.get("tradingview")).toBeUndefined();
    expect(registry.getAll()).toHaveLength(1);
  });

  it("dispatches symbol change to matching tabs via chrome.tabs.query", async () => {
    const mockChangeSymbol = vi.fn().mockResolvedValue(undefined);
    const mockHost: ChartHost = {
      id: "mock-broker",
      name: "Mock Broker",
      urlPatterns: ["*://mock.broker.com/*"],
      canHandle: (payload: SymbolChangePayload) => Boolean(payload.symbol),
      changeSymbol: mockChangeSymbol,
    };

    registry.register(mockHost);

    // Mock chrome global
    (globalThis as any).chrome = {
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 101 }, { id: 102 }]),
      },
    };

    await registry.dispatchSymbolChange({ symbol: "TEST_SYM" });

    expect(chrome.tabs.query).toHaveBeenCalledWith({ url: ["*://mock.broker.com/*"] });
    expect(mockChangeSymbol).toHaveBeenCalledTimes(2);
    expect(mockChangeSymbol).toHaveBeenCalledWith(101, { symbol: "TEST_SYM" });
    expect(mockChangeSymbol).toHaveBeenCalledWith(102, { symbol: "TEST_SYM" });
  });

  it("skips hosts that cannot handle the payload", async () => {
    const mockChangeSymbol = vi.fn().mockResolvedValue(undefined);
    const mockHost: ChartHost = {
      id: "mock-broker",
      name: "Mock Broker",
      urlPatterns: ["*://mock.broker.com/*"],
      canHandle: () => false,
      changeSymbol: mockChangeSymbol,
    };

    registry.register(mockHost);

    (globalThis as any).chrome = {
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 101 }]),
      },
    };

    await registry.dispatchSymbolChange({ symbol: "TEST_SYM" });

    expect(chrome.tabs.query).not.toHaveBeenCalled();
    expect(mockChangeSymbol).not.toHaveBeenCalled();
  });

  it("deduplicates rapid identical symbol dispatches to the same host within 300ms", async () => {
    const mockChangeSymbol = vi.fn().mockResolvedValue(undefined);
    const mockHost: ChartHost = {
      id: "mock-broker",
      name: "Mock Broker",
      urlPatterns: ["*://mock.broker.com/*"],
      canHandle: (payload: SymbolChangePayload) => Boolean(payload.symbol),
      changeSymbol: mockChangeSymbol,
    };

    registry.register(mockHost);

    (globalThis as any).chrome = {
      tabs: {
        query: vi.fn().mockResolvedValue([{ id: 101 }]),
      },
    };

    // First dispatch executes
    await registry.dispatchSymbolChange({ symbol: "TEST_DEDUPE" });
    expect(mockChangeSymbol).toHaveBeenCalledTimes(1);

    // Second rapid dispatch of the same symbol within 300ms is deduplicated
    await registry.dispatchSymbolChange({ symbol: "TEST_DEDUPE" });
    expect(mockChangeSymbol).toHaveBeenCalledTimes(1);

    // A dispatch with a different symbol executes immediately
    await registry.dispatchSymbolChange({ symbol: "ANOTHER_SYM" });
    expect(mockChangeSymbol).toHaveBeenCalledTimes(2);
  });
});
