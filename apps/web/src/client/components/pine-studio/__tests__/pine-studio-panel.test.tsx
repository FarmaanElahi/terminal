import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import { PineStudioPanel } from "../PineStudioPanel.js";
import { pineScriptStore } from "../pine-script-store.js";
import type { WidgetContext, SidePanelHeader } from "@luxalgo/vela/plugin";

const store = new Map<string, string>();
const localStorageMock = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => store.set(key, value),
  removeItem: (key: string) => store.delete(key),
  clear: () => store.clear(),
};

(globalThis as any).localStorage = localStorageMock;
(globalThis as any).window = {
  localStorage: localStorageMock,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
};

function createMockContext(): WidgetContext {
  return {
    chart: {
      indicators: vi.fn(() => []),
      addIndicator: vi.fn(),
    } as any,
    symbol: "NSE:NIFTY",
    timeframe: "1D",
    priceStyle: "bars",
    setSymbol: vi.fn(),
    setTimeframe: vi.fn(),
    setPriceStyle: vi.fn(),
    openSymbolSearch: vi.fn(),
    togglePanel: vi.fn(),
    dockStrip: vi.fn(() => () => {}),
    host: {} as any,
    toast: vi.fn(),
    addIndicator: vi.fn(),
    addNativeIndicator: vi.fn(),
    stateChanged: vi.fn(),
  };
}

function createMockHeader(): SidePanelHeader {
  return {
    slot: {} as any,
    setTitle: vi.fn(),
    maximized: false,
    setMaximized: vi.fn(),
  };
}

describe("PineStudioPanel", () => {
  beforeEach(() => {
    localStorageMock.clear();
  });

  it("renders toolbar buttons and CodeMirror editor", () => {
    const ctx = createMockContext();
    const header = createMockHeader();

    const html = renderToString(<PineStudioPanel ctx={ctx} header={header} />);

    expect(html).toContain("Run");
    expect(html).toContain("Copy");
    expect(html).toContain("Save");
    expect(html).toContain("Revert");
    expect(html).toContain("Console ready");
  });

  it("creates a default script if store is initially empty", () => {
    const ctx = createMockContext();
    const header = createMockHeader();

    renderToString(<PineStudioPanel ctx={ctx} header={header} />);

    const all = pineScriptStore.getAll();
    expect(all.length).toBeGreaterThanOrEqual(1);
    expect(all[0]?.name).toBe("My script");
  });

  it("displays existing script from store in toolbar button", () => {
    const ctx = createMockContext();
    const header = createMockHeader();

    pineScriptStore.create("Custom Indicator", "//@version=6\nindicator('Custom')");

    const html = renderToString(<PineStudioPanel ctx={ctx} header={header} />);

    expect(html).toContain("Custom Indicator");
  });
});
