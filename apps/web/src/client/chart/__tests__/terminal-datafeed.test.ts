import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  TerminalDatafeed,
  getSharedTerminalDatafeed,
  resetSharedTerminalDatafeed,
  type LibrarySymbolInfo,
} from "../terminal-datafeed.js";
import type { TerminalDataProvider } from "../terminal-provider.js";
import { useSymbolStore } from "../../stores/symbol-store.js";
import type { OHLCV } from "../../../server/chart/providers/types.js";

describe("TerminalDatafeed", () => {
  let mockProvider: TerminalDataProvider;

  beforeEach(() => {
    resetSharedTerminalDatafeed();
    vi.clearAllMocks();

    mockProvider = {
      getBars: vi.fn(),
      subscribe: vi.fn(),
      getSymbolInfo: vi.fn(),
      listSymbols: vi.fn(),
      dispose: vi.fn(),
    } as unknown as TerminalDataProvider;
  });

  it("calls onReady with supported resolutions and exchanges", async () => {
    const datafeed = new TerminalDatafeed(mockProvider);
    const config = await new Promise<any>((resolve) => {
      datafeed.onReady((res) => resolve(res));
    });

    expect(config.supported_resolutions).toContain("1D");
    expect(config.supported_resolutions).toContain("15");
    expect(config.exchanges.some((e: any) => e.value === "NSE")).toBe(true);
  });

  it("searches symbols using symbol store", () => {
    const datafeed = new TerminalDatafeed(mockProvider);
    const mockStore = useSymbolStore.getState();
    vi.spyOn(mockStore, "search").mockReturnValue([
      { s: "NSE:INFY", n: "INFY", d: "Infosys Ltd", exch: "NSE", type: "stock", logoid: "infosys" } as any,
    ]);

    let results: any[] = [];
    datafeed.searchSymbols("INFY", "NSE", "stock", (res) => {
      results = res;
    });

    expect(results.length).toBe(1);
    expect(results[0].symbol).toBe("INFY");
    expect(results[0].ticker).toBe("NSE:INFY");
    expect(results[0].logo_urls).toEqual(["/proxy/tv/logo/infosys.svg"]);
  });

  it("resolves symbol info from symbol store", async () => {
    const datafeed = new TerminalDatafeed(mockProvider);
    const mockStore = useSymbolStore.getState();
    vi.spyOn(mockStore, "getSymbol").mockReturnValue({
      s: "NSE:TCS",
      n: "TCS",
      d: "Tata Consultancy Services",
      exch: "NSE",
      type: "stock",
      session: "0915-1530",
      pricescale: 100,
      minmov: 5,
      logoid: "tcs",
    } as any);

    const info = await new Promise<LibrarySymbolInfo>((resolve) => {
      datafeed.resolveSymbol("NSE:TCS", resolve, vi.fn());
    });

    expect(info.name).toBe("TCS");
    expect(info.ticker).toBe("NSE:TCS");
    expect(info.session).toBe("0915-1530");
    expect(info.timezone).toBe("Asia/Kolkata");
    expect(info.pricescale).toBe(100);
    expect(info.minmov).toBe(5);
    expect(info.logo_urls).toEqual(["/proxy/tv/logo/tcs.svg"]);
  });

  it("fetches bars with firstDataRequest and targetLimit prioritization", async () => {
    const datafeed = new TerminalDatafeed(mockProvider);
    const sampleBars: OHLCV[] = [
      { time: 1700000000000, open: 100, high: 105, low: 99, close: 104, volume: 1000 },
      { time: 1700000060000, open: 104, high: 108, low: 103, close: 107, volume: 1500 },
    ];
    vi.mocked(mockProvider.getBars).mockResolvedValue(sampleBars);

    const symbolInfo = { ticker: "NSE:RELIANCE" } as LibrarySymbolInfo;
    const historyCb = vi.fn();
    const errorCb = vi.fn();

    await datafeed.getBars(
      symbolInfo,
      "15",
      {
        from: 1700000000, // seconds
        to: 1700000100,   // seconds
        countBack: 500,
        firstDataRequest: true,
      },
      historyCb,
      errorCb,
    );

    expect(mockProvider.getBars).toHaveBeenCalledWith("NSE:RELIANCE", "15", {
      from: 1700000000000,
      to: 1700000100000,
      limit: 500,
      firstDataRequest: true,
    });

    expect(historyCb).toHaveBeenCalledWith(
      [
        { time: 1700000000000, open: 100, high: 105, low: 99, close: 104, volume: 1000 },
        { time: 1700000060000, open: 104, high: 108, low: 103, close: 107, volume: 1500 },
      ],
      { noData: false },
    );
  });

  it("reports noData=true when no historical bars are returned", async () => {
    const datafeed = new TerminalDatafeed(mockProvider);
    vi.mocked(mockProvider.getBars).mockResolvedValue([]);

    const symbolInfo = { ticker: "NSE:NIFTY" } as LibrarySymbolInfo;
    const historyCb = vi.fn();
    const errorCb = vi.fn();

    await datafeed.getBars(
      symbolInfo,
      "1D",
      {
        from: 946684800, // Year 2000
        to: 946771200,
        countBack: 300,
        firstDataRequest: false,
      },
      historyCb,
      errorCb,
    );

    expect(historyCb).toHaveBeenCalledWith([], { noData: true });
  });

  it("subscribes and unsubscribes bars via provider", () => {
    const datafeed = new TerminalDatafeed(mockProvider);
    const mockUnsub = vi.fn();
    vi.mocked(mockProvider.subscribe).mockReturnValue(mockUnsub);

    const onRealtime = vi.fn();
    const symbolInfo = { ticker: "NSE:INFY" } as LibrarySymbolInfo;

    datafeed.subscribeBars(symbolInfo, "5m", onRealtime, "sub_1", vi.fn());

    expect(mockProvider.subscribe).toHaveBeenCalledWith("NSE:INFY", "5m", expect.any(Function));

    // Simulate bar callback
    const registeredCb = vi.mocked(mockProvider.subscribe).mock.calls[0]?.[2];
    expect(registeredCb).toBeDefined();
    registeredCb?.({ time: 1700000000000, open: 50, high: 55, low: 49, close: 54, volume: 200 });

    expect(onRealtime).toHaveBeenCalledWith({
      time: 1700000000000,
      open: 50,
      high: 55,
      low: 49,
      close: 54,
      volume: 200,
    });

    datafeed.unsubscribeBars("sub_1");
    expect(mockUnsub).toHaveBeenCalled();
  });

  it("provides singleton via getSharedTerminalDatafeed", () => {
    const feed1 = getSharedTerminalDatafeed();
    const feed2 = getSharedTerminalDatafeed();
    expect(feed1).toBe(feed2);
  });
});
