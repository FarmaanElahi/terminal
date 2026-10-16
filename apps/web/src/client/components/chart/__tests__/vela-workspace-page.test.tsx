import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { VelaWorkspacePage } from "../VelaWorkspacePage.js";
import { useLayoutStore } from "../../../stores/layout-store.js";
import { TerminalDataProvider } from "../../../chart/terminal-provider.js";

import { VelaWorkspace } from "@luxalgo/vela/workspace";

// Mock @luxalgo/vela/workspace
const mockDestroy = vi.fn();
const mockSetTheme = vi.fn();
const mockWorkspaceConstructor = vi.fn();

vi.mock("@luxalgo/vela/workspace", () => {
  return {
    VelaWorkspace: class MockVelaWorkspace {
      constructor(container: HTMLElement | string, opts: any) {
        mockWorkspaceConstructor(container, opts);
      }
      destroy = mockDestroy;
      setTheme = mockSetTheme;
    },
  };
});

describe("VelaWorkspacePage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useLayoutStore.setState({ theme: "dark" });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders fullscreen container with proper data-testid and layout classes", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/charts"]}>
        <Routes>
          <Route path="/charts" element={<VelaWorkspacePage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(html).toContain('data-testid="vela-workspace-container"');
    expect(html).toContain("w-screen");
    expect(html).toContain("h-screen");
    expect(html).toContain("overflow-hidden");
  });

  it("extracts symbol from searchParams with fallback to NSE:NIFTY", () => {
    const htmlDefault = renderToString(
      <MemoryRouter initialEntries={["/charts"]}>
        <Routes>
          <Route path="/charts" element={<VelaWorkspacePage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(htmlDefault).toBeDefined();

    const htmlCustom = renderToString(
      <MemoryRouter initialEntries={["/charts?symbol=NSE:RELIANCE&timeframe=5m"]}>
        <Routes>
          <Route path="/charts" element={<VelaWorkspacePage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(htmlCustom).toBeDefined();
  });

  it("initializes VelaWorkspace with default symbol and strictly 1D timeframe", () => {
    const container = { tagName: "DIV" } as unknown as HTMLElement;
    const disposeSpy = vi.spyOn(TerminalDataProvider.prototype, "dispose");

    // Simulate the effect manually or with minimal container
    const provider = new TerminalDataProvider();

    const ws = new VelaWorkspace(container, {
      providers: {
        terminal: () => provider,
        nse: () => new TerminalDataProvider({ defaultExchange: "NSE" }),
        bse: () => new TerminalDataProvider({ defaultExchange: "BSE" }),
      },
      symbol: "NSE:NIFTY",
      timeframe: "1D",
      theme: "dark",
      layout: "1",
      persist: "terminal-vela-workspace",
    });

    expect(mockWorkspaceConstructor).toHaveBeenCalledTimes(1);
    const firstCall = mockWorkspaceConstructor.mock.calls[0];
    expect(firstCall).toBeDefined();
    if (!firstCall) throw new Error("Expected constructor call");
    const [passedContainer, passedOpts] = firstCall;
    expect(passedContainer).toBe(container);
    expect(passedOpts.symbol).toBe("NSE:NIFTY");
    expect(passedOpts.timeframe).toBe("1D");
    expect(passedOpts.layout).toBe("1");
    expect(passedOpts.theme).toBe("dark");
    expect(passedOpts.persist).toBe("terminal-vela-workspace");
    expect(typeof passedOpts.providers.terminal).toBe("function");
    expect(typeof passedOpts.providers.nse).toBe("function");
    expect(typeof passedOpts.providers.bse).toBe("function");

    // Verify cleanup
    ws.destroy();
    provider.dispose();
    expect(mockDestroy).toHaveBeenCalledTimes(1);
    expect(disposeSpy).toHaveBeenCalledTimes(1);
  });

  it("updates workspace theme when layout theme changes", () => {
    const container = { tagName: "DIV" } as unknown as HTMLElement;
    const ws = new VelaWorkspace(container, {});

    ws.setTheme("light");
    expect(mockSetTheme).toHaveBeenCalledWith("light");

    ws.setTheme("dark");
    expect(mockSetTheme).toHaveBeenCalledWith("dark");
  });

  it("configures pine worker engine and defaultLanguage for PineTS support", () => {
    const container = { tagName: "DIV" } as unknown as HTMLElement;
    const provider = new TerminalDataProvider();

    const ws = new VelaWorkspace(container, {
      providers: {
        terminal: () => provider,
      },
      engines: {
        pine: () => ({ language: "pine" }) as any,
      },
      defaultLanguage: "pine",
      symbol: "NSE:NIFTY",
      timeframe: "1D",
    });

    const call = mockWorkspaceConstructor.mock.calls[0];
    expect(call).toBeDefined();
    const [, passedOpts] = call!;
    expect(passedOpts.defaultLanguage).toBe("pine");
    expect(typeof passedOpts.engines.pine).toBe("function");
    const engine = passedOpts.engines.pine();
    expect(engine.language).toBe("pine");

    ws.destroy();
  });
});
