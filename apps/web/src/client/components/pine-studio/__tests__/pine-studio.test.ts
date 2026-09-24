import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  compilePineScript,
  extractIndicatorName,
  sanitizeIndicatorId,
  parseErrorPosition,
  DEFAULT_PINE_TEMPLATE,
} from "../pine-transpiler-service";
import {
  DynamicIndicatorRegistry,
  STORAGE_KEY,
} from "../indicator-registry";
import { datafeed } from "../datafeed";

describe("Pine Script In-Browser Transpiler Service", () => {
  it("compiles the default Pine Script v6 template successfully", () => {
    const result = compilePineScript(DEFAULT_PINE_TEMPLATE);
    expect(result.success).toBe(true);
    expect(result.name).toBe("Dynamic Trend Ribbon");
    expect(result.id).toBe("dynamic_trend_ribbon");
    expect(typeof result.indicatorFactory).toBe("function");
    expect(result.error).toBeUndefined();

    // Verify indicator structure with mock PineJS runtime
    const mockPineJS = {
      Std: {
        close: () => 100,
        ema: () => 100,
      },
    };
    const indicator = result.indicatorFactory!(mockPineJS);
    expect(indicator.name).toBe("Dynamic Trend Ribbon");
    expect(indicator.metainfo.description).toBe("Dynamic Trend Ribbon");
    expect(indicator.metainfo.is_price_study).toBe(true);
    expect(indicator.metainfo.plots.length).toBe(2);
    expect(indicator.metainfo.inputs.length).toBe(2);
    expect(typeof indicator.constructor).toBe("function");
  });

  it("extracts custom indicator titles and sanitized IDs", () => {
    const source = `//@version=5
indicator("My Custom RSI Volatility", overlay=false)
plot(ta.rsi(close, 14))`;

    const name = extractIndicatorName(source);
    expect(name).toBe("My Custom RSI Volatility");

    const id = sanitizeIndicatorId(name);
    expect(id).toBe("my_custom_rsi_volatility");

    const result = compilePineScript(source);
    expect(result.success).toBe(true);
    expect(result.name).toBe("My Custom RSI Volatility");
    expect(result.id).toBe("my_custom_rsi_volatility");
  });

  it("handles syntax and transpilation errors with line and column numbers", () => {
    const brokenScript = `//@version=6
indicator("Broken Script", overlay=true)
fast = ??? !!!
plot(close)`;

    const result = compilePineScript(brokenScript);
    expect(result.success).toBe(false);
    expect(result.indicatorFactory).toBeUndefined();
    expect(result.error).toBeDefined();
    expect(result.error?.message).toBeTruthy();
    expect(typeof result.error?.line).toBe("number");
    expect(typeof result.error?.column).toBe("number");
  });

  it("handles empty source script gracefully", () => {
    const result = compilePineScript("   ");
    expect(result.success).toBe(false);
    expect(result.error?.message).toContain("empty");
  });

  it("parses error positions accurately across different formats", () => {
    const pos1 = parseErrorPosition("Unexpected character: '!' at 3:15");
    expect(pos1.line).toBe(3);
    expect(pos1.column).toBe(15);

    const pos2 = parseErrorPosition("Error on line 7, column 4");
    expect(pos2.line).toBe(7);
    expect(pos2.column).toBe(4);
  });
});

describe("Dynamic Indicator Registry (In-Memory & LocalStorage)", () => {
  let mockStorage: Record<string, string>;

  beforeEach(() => {
    mockStorage = {};
    const storageMock = {
      getItem: (key: string) => mockStorage[key] || null,
      setItem: (key: string, val: string) => {
        mockStorage[key] = val;
      },
      removeItem: (key: string) => {
        delete mockStorage[key];
      },
      clear: () => {
        mockStorage = {};
      },
    };
    (globalThis as any).window = globalThis;
    (globalThis as any).localStorage = storageMock;
  });

  it("initializes with default template when storage is empty", () => {
    const registry = new DynamicIndicatorRegistry("test_empty_registry");
    const all = registry.getAll();
    expect(all.length).toBe(2);
    expect(all[0]?.name).toBe("Dynamic Trend Ribbon");
    expect(all[0]?.isActive).toBe(true);
    expect(typeof all[0]?.factory).toBe("function");

    expect(all[1]?.name).toBe("Breakout: 5% & >100Cr Turnover");
    expect(all[1]?.isActive).toBe(true);
    expect(typeof all[1]?.factory).toBe("function");
  });

  it("saves, compiles, and persists multiple indicators simultaneously", () => {
    const registry = new DynamicIndicatorRegistry("test_multi_registry");

    const script1 = `//@version=6
indicator("Indicator One", overlay=true)
plot(ta.sma(close, 20))`;

    const script2 = `//@version=6
indicator("Indicator Two", overlay=false)
plot(ta.rsi(close, 14))`;

    registry.save({ source: script1 });
    registry.save({ source: script2 });

    const all = registry.getAll();
    expect(all.length).toBe(4); // 2 Default + 2 new

    const activeFactories = registry.getActiveFactories();
    expect(activeFactories.length).toBe(4);

    // Verify localStorage persistence
    const serialized = JSON.parse(mockStorage["test_multi_registry"] || "[]");
    expect(serialized.length).toBe(4);
    expect(serialized.map((s: any) => s.name)).toContain("Indicator One");
    expect(serialized.map((s: any) => s.name)).toContain("Indicator Two");
  });

  it("rehydrates runtime factories from localStorage on reload", () => {
    const initialRegistry = new DynamicIndicatorRegistry("test_rehydrate");
    initialRegistry.save({
      source: `//@version=6
indicator("Saved EMA", overlay=true)
plot(ta.ema(close, 50))`,
    });

    // Simulate page reload by creating a new registry instance from same storage key
    const rehydratedRegistry = new DynamicIndicatorRegistry("test_rehydrate");
    const all = rehydratedRegistry.getAll();
    expect(all.length).toBe(3); // 2 default + 1 saved

    const savedEma = rehydratedRegistry.getAll().find((r) => r.name === "Saved EMA");
    expect(savedEma).toBeDefined();
    expect(typeof savedEma?.factory).toBe("function");

    // Verify factory executes
    const mockPineJS = { Std: { close: () => 50, ema: () => 50 } };
    const ind = savedEma!.factory!(mockPineJS);
    expect(ind.name).toBe("Saved EMA");
  });

  it("supports toggling active status and removing indicators", () => {
    const registry = new DynamicIndicatorRegistry("test_toggle_remove");
    const { record } = registry.save({
      source: `//@version=6
indicator("Toggle Test", overlay=true)
plot(close)`,
    });

    expect(registry.getActive().length).toBe(3);

    registry.setActive(record.id, false);
    expect(registry.get(record.id)?.isActive).toBe(false);
    expect(registry.getActive().length).toBe(2);

    registry.remove(record.id);
    expect(registry.get(record.id)).toBeUndefined();
  });
});

describe("Datafeed Integration", () => {
  it("provides valid IBasicDataFeed implementation", () => {
    expect(datafeed).toBeDefined();
    expect(typeof datafeed.onReady).toBe("function");
    expect(typeof datafeed.resolveSymbol).toBe("function");
    expect(typeof datafeed.getBars).toBe("function");
    expect(typeof datafeed.subscribeBars).toBe("function");
    expect(typeof datafeed.unsubscribeBars).toBe("function");
  });
});

describe("State-Preserving Re-initialization Lifecycle Pattern", () => {
  it("simulates the full 7-step hot-reload lifecycle", async () => {
    // Mock TradingView widget and chart
    const savedChartSnapshot = {
      drawings: [{ id: "line_1", type: "trend_line" }],
      studies: [{ id: "RSI@tv-basicstudies-1" }],
      interval: "15",
      symbol: "NSE:NIFTY",
    };

    let saveCalled = false;
    let removeCalled = false;
    let createStudyCalledWith: string | null = null;
    let instantiatedWithSavedData: any = null;
    let customIndicatorsGetterReturned: any[] = [];

    const mockChart = {
      createStudy: vi.fn((name: string, forceOverlay: boolean, lock: boolean) => {
        createStudyCalledWith = name;
      }),
      symbol: () => "NSE:NIFTY",
      onSymbolChanged: () => ({ subscribe: vi.fn() }),
      onIntervalChanged: () => ({ subscribe: vi.fn() }),
    };

    const mockWidgetInstance = {
      save: (callback: (state: any) => void) => {
        saveCalled = true;
        callback(savedChartSnapshot);
      },
      remove: () => {
        removeCalled = true;
      },
      activeChart: () => mockChart,
      onChartReady: (cb: () => void) => {
        cb();
      },
    };

    const mockTVConstructor = vi.fn((options: any) => {
      instantiatedWithSavedData = options.saved_data;
      if (typeof options.custom_indicators_getter === "function") {
        options.custom_indicators_getter({ Std: {} }).then((indicators: any[]) => {
          customIndicatorsGetterReturned = indicators;
        });
      }
      return mockWidgetInstance;
    });

    (globalThis as any).TradingView = {
      widget: mockTVConstructor,
    };

    // 1. Compile script
    const script = `//@version=6
indicator("Dynamic Ribbon Auto", overlay=true)
fast = ta.ema(close, 10)
plot(fast, "Fast")`;

    const comp = compilePineScript(script);
    expect(comp.success).toBe(true);

    // 2. Insert into registry
    const registry = new DynamicIndicatorRegistry("test_lifecycle");
    registry.save({
      id: comp.id,
      name: comp.name,
      source: script,
      isActive: true,
    });

    // 3. Call widget.save((savedState) => ...)
    let capturedState: any = null;
    mockWidgetInstance.save((state) => {
      capturedState = state;
    });
    expect(saveCalled).toBe(true);
    expect(capturedState).toEqual(savedChartSnapshot);

    // 4. Call widget.remove()
    mockWidgetInstance.remove();
    expect(removeCalled).toBe(true);

    // 5 & 6. Re-instantiate new TradingView.widget with custom_indicators_getter and saved_data
    const newWidget = new (globalThis as any).TradingView.widget({
      container: "dummy_container",
      datafeed,
      saved_data: capturedState,
      custom_indicators_getter: (PineJS: any) => {
        const factories = registry.getActiveFactories();
        return Promise.resolve(factories.map((f) => f(PineJS)));
      },
    });

    expect(instantiatedWithSavedData).toEqual(savedChartSnapshot);

    // 7. In widget.onChartReady(), call widget.activeChart().createStudy(indicatorName, false, false)
    newWidget.onChartReady(() => {
      newWidget.activeChart().createStudy(comp.name, false, false);
    });

    expect(mockChart.createStudy).toHaveBeenCalledWith("Dynamic Ribbon Auto", false, false);
    expect(createStudyCalledWith).toBe("Dynamic Ribbon Auto");
  });
});

describe("Pine Script Bar Color & Label Bridging", () => {
  it("bridges barcolor(color.blue) to native bar_colorer plot with #2962FF palette index", () => {
    const script = `//@version=6
indicator("Blue Bar Breakout", overlay=true)
isSignal = close > open
barcolor(isSignal ? color.blue : na)
`;
    const result = compilePineScript(script);
    expect(result.success).toBe(true);

    const mockPineJS = {
      Std: new Proxy(
        {
          plot: () => ({}),
          period: () => "15",
          open: () => 100,
          close: () => 110,
          high: () => 115,
          low: () => 95,
          volume: () => 1000,
          time: () => 1700000000000,
        },
        {
          get: (target: any, prop: any) =>
            prop in target ? target[prop] : () => 0,
        }
      ),
    };

    const ind = result.indicatorFactory!(mockPineJS);
    const colorerPlot = ind.metainfo.plots.find((p: any) => p.type === "bar_colorer");
    expect(colorerPlot).toBeDefined();

    // Verify palette has blue at index 0 (#2962FF)
    const palette = ind.metainfo.defaults.palettes[colorerPlot.palette];
    expect(palette.colors[0].color).toBe("#2962FF");

    const inst = new ind.constructor();
    const ctx = {
      symbol: { timezone: "Etc/UTC" },
      data_time: 1700000000000,
      bar_index: 0,
      new_var: (v: any) => ({ get: () => v, set: () => {} }),
    };

    const out = inst.main(ctx, () => 0);
    expect(out[0]).toBe(0); // Slot 0 = #2962FF (Blue)
  });

  it("bridges label.new to native TradingView shapes plot with text and textcolor", () => {
    const script = `//@version=6
indicator("Label Test", overlay=true)
if close > open
    label.new(bar_index, low, text="🔥 5% >100Cr", yloc=yloc.belowbar, color=color.blue, textcolor=color.black, style=label.style_label_up)
`;
    const result = compilePineScript(script);
    expect(result.success).toBe(true);

    const mockPineJS = {
      Std: new Proxy(
        {},
        {
          get: () => () => 0,
        }
      ),
    };

    const ind = result.indicatorFactory!(mockPineJS);
    const labelPlot = ind.metainfo.plots.find((p: any) => p.id === "__pine_label__");
    expect(labelPlot).toBeDefined();
    expect(labelPlot.type).toBe("shapes");
    expect(labelPlot.plottype).toBe("shape_label_up");
    expect(labelPlot.location).toBe("BelowBar");

    const style = ind.metainfo.styles["__pine_label__"];
    expect(style.text).toBe("🔥 5% >100Cr");
    expect(style.textColor).toBe("#000000");

    const defaultStyle = ind.metainfo.defaults.styles["__pine_label__"];
    expect(defaultStyle.color).toBe("#2962FF");
    expect(defaultStyle.text).toBe("🔥 5% >100Cr");
    expect(defaultStyle.textColor).toBe("#000000");
  });
});

