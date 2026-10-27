import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChartFeed } from "../../src/core/feed.js";
import type { Bar } from "../../src/core/types.js";
import { AtlasWorkspace } from "../../src/workspace/index.js";
import type { ThemeName } from "../../src/workspace/theme.js";
import { createHost, FakeElement, installFakeDom } from "../helpers/fake-dom.js";

const bars: Bar[] = Array.from({ length: 10 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 101 + index,
  l: 99 + index,
  c: 100.5 + index,
  v: 1_000 + index,
}));

function fakeFeed(): ChartFeed {
  return {
    loadBars: async (request) => ({ bars, requestId: request.requestId }),
    timeframeConfig: { supportedTimeframes: ["1D"], defaultTimeframe: "1D" },
  };
}

function find(element: FakeElement, attribute: string): FakeElement | null {
  if (element.hasAttribute(attribute)) return element;
  for (const child of element.children) {
    const match = find(child, attribute);
    if (match) return match;
  }
  return null;
}

beforeEach(() => {
  installFakeDom();
});

describe("workspace theme", () => {
  it("defaults to dark and propagates explicit themes to every surface", async () => {
    const host = createHost() as unknown as FakeElement;
    const workspace = new AtlasWorkspace(host as unknown as HTMLElement, {
      feed: fakeFeed(),
      layout: { rows: 1, cols: 2 },
      theme: "light",
    });
    await workspace.whenReady();
    const root = host.children[0];
    if (!root) throw new Error("Missing workspace root.");
    expect(root.getAttribute("data-atlas-theme")).toBe("light");
    expect(workspace.getTheme()).toBe("light");
    expect(workspace.cells().every((cell) => cell.chart?.themeName === "light")).toBe(true);
    const header = find(root, "data-atlas-workspace-header");
    expect(header?.getAttribute("data-atlas-theme")).toBe("light");

    const changes: ThemeName[] = [];
    workspace.on("theme:changed", ({ theme }) => changes.push(theme));
    workspace.setTheme("dark");
    expect(workspace.getTheme()).toBe("dark");
    expect(changes).toEqual(["dark"]);
    expect(root.getAttribute("data-atlas-theme")).toBe("dark");
    expect(workspace.cells().every((cell) => cell.chart?.themeName === "dark")).toBe(true);
    expect(header?.getAttribute("data-atlas-theme")).toBe("dark");
    workspace.destroy();
  });

  it("does not store theme in workspace state and has no header theme control", async () => {
    const host = createHost() as unknown as FakeElement;
    const workspace = new AtlasWorkspace(host as unknown as HTMLElement, { feed: fakeFeed() });
    await workspace.whenReady();
    const root = host.children[0];
    if (!root) throw new Error("Missing workspace root.");
    workspace.setTheme("light");
    const state = workspace.getState();
    expect("theme" in state).toBe(false);
    expect(JSON.stringify(state)).not.toMatch(/"theme"/);
    const header = find(root, "data-atlas-workspace-header");
    expect(header).toBeTruthy();
    const themeControl = find(root, "data-atlas-header-theme");
    expect(themeControl).toBeNull();
    workspace.destroy();
  });

  it("rejects themes outside dark and light", async () => {
    const workspace = new AtlasWorkspace(createHost(), { feed: fakeFeed() });
    await workspace.whenReady();
    expect(() => workspace.setTheme("high-contrast" as ThemeName)).toThrow(/theme/i);
    expect(() => workspace.setTheme("colorblind" as ThemeName)).toThrow(/theme/i);
    expect(workspace.getTheme()).toBe("dark");
    workspace.destroy();
  });

  it("does not emit theme:changed when the theme is unchanged", async () => {
    const workspace = new AtlasWorkspace(createHost(), { feed: fakeFeed() });
    await workspace.whenReady();
    const listener = vi.fn();
    workspace.on("theme:changed", listener);
    workspace.setTheme("dark");
    expect(listener).not.toHaveBeenCalled();
    workspace.destroy();
  });
});
