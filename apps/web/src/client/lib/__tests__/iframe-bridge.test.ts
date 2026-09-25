import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { emitSymbolToParent } from "../iframe-bridge.js";
import { useSymbolStore } from "../../stores/symbol-store.js";

describe("iframe-bridge", () => {
  beforeEach(() => {
    useSymbolStore.getState().setCatalog({
      exchanges: {
        NSE: {
          name: "National Stock Exchange",
          timezone: "Asia/Kolkata",
          currency: "INR",
        },
      },
      symbols: [
        {
          s: "NSE:RELIANCE",
          n: "RELIANCE",
          d: "Reliance Industries",
          type: "stock",
          exch: "NSE",
          external_kite_symbol: "NSE:RELIANCE:738561",
        },
        {
          s: "NASDAQ:AAPL",
          n: "AAPL",
          d: "Apple Inc",
          type: "stock",
          exch: "NASDAQ",
        },
      ],
    });
  });

  afterEach(() => {
    delete (globalThis as any).window;
    vi.restoreAllMocks();
  });

  it("emits symbol and external_kite_symbol to parent window", () => {
    const postMessageMock = vi.fn();
    const mockParent = { postMessage: postMessageMock };
    const mockWindow: any = {
      parent: mockParent,
    };
    (globalThis as any).window = mockWindow;

    emitSymbolToParent("NSE:RELIANCE");

    expect(postMessageMock).toHaveBeenCalledTimes(1);
    expect(postMessageMock).toHaveBeenCalledWith(
      {
        type: "symbolChanged",
        source: "terminal-web",
        destination: "extension",
        payload: {
          symbol: "NSE:RELIANCE",
          external_kite_symbol: "NSE:RELIANCE:738561",
        },
      },
      "*",
    );
  });

  it("emits undefined external_kite_symbol when symbol does not have one", () => {
    const postMessageMock = vi.fn();
    const mockParent = { postMessage: postMessageMock };
    const mockWindow: any = {
      parent: mockParent,
    };
    (globalThis as any).window = mockWindow;

    emitSymbolToParent("NASDAQ:AAPL");

    expect(postMessageMock).toHaveBeenCalledTimes(1);
    expect(postMessageMock).toHaveBeenCalledWith(
      {
        type: "symbolChanged",
        source: "terminal-web",
        destination: "extension",
        payload: {
          symbol: "NASDAQ:AAPL",
          external_kite_symbol: undefined,
        },
      },
      "*",
    );
  });

  it("does not emit when window is undefined or parent is self", () => {
    delete (globalThis as any).window;
    expect(() => emitSymbolToParent("NSE:RELIANCE")).not.toThrow();

    const mockWindow: any = {};
    mockWindow.parent = mockWindow; // parent === window
    (globalThis as any).window = mockWindow;
    expect(() => emitSymbolToParent("NSE:RELIANCE")).not.toThrow();
  });
});
