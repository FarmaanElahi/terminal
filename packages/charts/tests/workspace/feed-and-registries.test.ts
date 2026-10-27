import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChartFeed } from "../../src/core/feed.js";
import { MarketDataFeed } from "../../src/core/market-data-feed.js";
import {
  AtlasWorkspace,
  registerDockPanel,
  registerWidgetAction,
} from "../../src/workspace/index.js";
import {
  registeredDockPanels,
  registeredWidgetActions,
} from "../../src/workspace/registry.js";
import type { DockPanelDescriptor } from "../../src/workspace/dock.js";
import type { WidgetActionDescriptor } from "../../src/workspace/widget-action.js";
import { createHost, installFakeDom } from "../helpers/fake-dom.js";

beforeEach(() => {
  installFakeDom();
});

afterEach(() => {
  vi.restoreAllMocks();
});

function createSuppliedFeed(): ChartFeed & { destroy: () => void } {
  return {
    loadBars: async () => ({ bars: [] }),
    destroy: vi.fn(),
  };
}

describe("shared feed ownership", () => {
  it("uses a host-supplied feed as-is and never destroys it", async () => {
    const supplied = createSuppliedFeed();
    const host = createHost();
    const workspace = new AtlasWorkspace(host, { feed: supplied });

    await workspace.whenReady();
    workspace.destroy();

    expect(supplied.destroy).not.toHaveBeenCalled();
  });

  it("does not instantiate provider factories for a host-supplied feed", async () => {
    const supplied = createSuppliedFeed();
    const factory = vi.fn(() => ({ getBars: async () => [] }));
    const host = createHost();
    const workspace = new AtlasWorkspace(host, {
      feed: supplied,
      providers: { demo: factory },
    });

    expect(factory).not.toHaveBeenCalled();
    await workspace.whenReady();
    workspace.destroy();
  });

  it("creates and destroys an owned feed", async () => {
    const destroy = vi.spyOn(MarketDataFeed.prototype, "destroy");
    const host = createHost();
    const workspace = new AtlasWorkspace(host);

    await workspace.whenReady();
    expect(workspace.ready).toBe(true);
    workspace.destroy();

    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("instantiates each provider factory exactly once", async () => {
    const factory = vi.fn(() => ({ getBars: async () => [] }));
    const host = createHost();
    const workspace = new AtlasWorkspace(host, { providers: { demo: factory } });

    expect(factory).toHaveBeenCalledTimes(1);
    await workspace.whenReady();
    expect(factory).toHaveBeenCalledTimes(1);
    workspace.destroy();
  });
});

describe("global contribution registries", () => {
  it("accepts and replaces widget actions by id", () => {
    const id = "phase0.test.widget-action";
    registerWidgetAction({
      id,
      label: "First",
      icon: "search",
      order: 10,
      run: () => {},
    } satisfies WidgetActionDescriptor);
    registerWidgetAction({
      id,
      label: "Second",
      icon: "search",
      order: 20,
      run: () => {},
    } satisfies WidgetActionDescriptor);

    const matches = registeredWidgetActions().filter((descriptor) => descriptor.id === id);
    expect(matches).toHaveLength(1);
    expect(matches[0]?.label).toBe("Second");
    expect(matches[0]?.order).toBe(20);
  });

  it("accepts and replaces dock panels by id", () => {
    const id = "phase0.test.dock-panel";
    const descriptor = (title: string): DockPanelDescriptor => ({
      id,
      placement: "right",
      title,
      icon: "journal",
      mount: () => ({}),
    });

    registerDockPanel(descriptor("First"));
    registerDockPanel(descriptor("Second"));

    const matches = registeredDockPanels().filter((panel) => panel.id === id);
    expect(matches).toHaveLength(1);
    expect(matches[0]?.title).toBe("Second");
  });

  it("rejects descriptors without a stable id", () => {
    expect(() =>
      registerWidgetAction({
        id: "",
        label: "Invalid",
        icon: "search",
        run: () => {},
      }),
    ).toThrow(/id/i);
  });
});
