import { describe, expect, it } from "vitest";

import {
  AtlasWorkspace,
  createMemoryStorage,
  registerDockPanel,
  registerWidgetAction,
  WorkspaceManager,
  WorkspacePicker,
} from "../../src/workspace/index.js";
import { resolveWorkspaceOptions } from "../../src/workspace/options.js";
import type { ChartFeed } from "../../src/core/feed.js";
import type { ThemeName } from "../../src/workspace/theme.js";

const feed: ChartFeed = {
  loadBars: async () => ({ bars: [] }),
};

describe("workspace public exports", () => {
  it("exposes the documented package symbols", () => {
    expect(typeof AtlasWorkspace).toBe("function");
    expect(typeof WorkspaceManager).toBe("function");
    expect(typeof WorkspacePicker).toBe("function");
    expect(typeof createMemoryStorage).toBe("function");
    expect(typeof registerWidgetAction).toBe("function");
    expect(typeof registerDockPanel).toBe("function");
  });

  it("creates a working memory storage adapter", () => {
    const storage = createMemoryStorage();
    expect(storage.get("missing")).toBeNull();
    storage.set("key", "value");
    expect(storage.get("key")).toBe("value");
    storage.remove?.("key");
    expect(storage.get("key")).toBeNull();
  });
});

describe("workspace option defaults", () => {
  it("applies the documented defaults", () => {
    const resolved = resolveWorkspaceOptions();
    expect(resolved.persist).toBe(true);
    expect(resolved.persistKey).toBeNull();
    expect(resolved.theme).toBe("dark");
    expect(resolved.header).toBe(true);
    expect(resolved.layout).toEqual({ rows: 1, cols: 1 });
    expect(resolved.chartType).toBe("candle");
    expect(resolved.providers).toEqual({});
    expect(resolved.cells).toEqual([]);
    expect(resolved.feed).toBeUndefined();
    expect(resolved.symbol).toBe("NVDA");
    expect(resolved.timeframe).toBe("1D");
    expect(resolved.autofocus).toBe(true);
    expect(resolved.workspaceId).toBeNull();
  });

  it("keeps explicit construction options", () => {
    const resolved = resolveWorkspaceOptions({
      workspaceId: "ws-1",
      persist: "custom.workspace.key",
      theme: "light",
      header: false,
      layout: { rows: 2, cols: 3 },
      symbol: "MSFT",
      timeframe: "15m",
      chartType: "line",
      providers: { demo: () => ({ getBars: async () => [] }) },
      feed,
      cells: [{ id: "cell-1", symbol: "MSFT" }],
      autofocus: true,
    });
    expect(resolved.workspaceId).toBe("ws-1");
    expect(resolved.persist).toBe(true);
    expect(resolved.persistKey).toBe("custom.workspace.key");
    expect(resolved.theme).toBe("light");
    expect(resolved.header).toBe(false);
    expect(resolved.layout).toEqual({ rows: 2, cols: 3 });
    expect(resolved.symbol).toBe("MSFT");
    expect(resolved.timeframe).toBe("15m");
    expect(resolved.chartType).toBe("line");
    expect(Object.keys(resolved.providers)).toEqual(["demo"]);
    expect(resolved.feed).toBe(feed);
    expect(resolved.cells).toHaveLength(1);
    expect(resolved.autofocus).toBe(true);
  });

  it("preserves single-chart mode", () => {
    expect(resolveWorkspaceOptions({ layout: false }).layout).toBe(false);
  });

  it("defaults chart type to candle and accepts explicit chart types", () => {
    expect(resolveWorkspaceOptions({}).chartType).toBe("candle");
    expect(resolveWorkspaceOptions({ chartType: "candle" }).chartType).toBe("candle");
    expect(resolveWorkspaceOptions({ chartType: "area" }).chartType).toBe("area");
  });

  it("rejects unsupported theme, layout, and chart type values", () => {
    expect(() => resolveWorkspaceOptions({ theme: "high-contrast" as ThemeName })).toThrow(
      /theme/i,
    );
    expect(() => resolveWorkspaceOptions({ layout: { rows: 5, cols: 1 } })).toThrow(/layout/i);
    expect(() =>
      resolveWorkspaceOptions({ chartType: "unknown" as never }),
    ).toThrow(/chart type/i);
  });
});
