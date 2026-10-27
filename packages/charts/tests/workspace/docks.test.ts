import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChartFeed } from "../../src/core/feed.js";
import type { Bar } from "../../src/core/types.js";
import { AtlasWorkspace, registerDockPanel } from "../../src/workspace/index.js";
import { clearContributionRegistries } from "../../src/workspace/registry.js";
import type { DockContext, DockPanelLifecycle } from "../../src/workspace/dock.js";
import { createHost, FakeElement, flushAnimationFrames, installFakeDom } from "../helpers/fake-dom.js";
import type { FakeDom, FakeEvent } from "../helpers/fake-dom.js";

const bars: Bar[] = Array.from({ length: 12 }, (_, index) => ({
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

function find(
  element: FakeElement,
  predicate: (candidate: FakeElement) => boolean,
): FakeElement | null {
  if (predicate(element)) return element;
  for (const child of element.children) {
    const match = find(child, predicate);
    if (match) return match;
  }
  return null;
}

function byAttribute(root: FakeElement, attribute: string, value?: string): FakeElement {
  const element = find(root, (candidate) =>
    value === undefined
      ? candidate.hasAttribute(attribute)
      : candidate.getAttribute(attribute) === value,
  );
  if (!element) throw new Error(`Missing ${attribute}=${value ?? ""}`);
  return element;
}

function click(element: FakeElement): void {
  element.dispatchEvent({
    type: "click",
    preventDefault: () => {},
    stopPropagation: () => {},
  });
}

function lifecycle(): DockPanelLifecycle & {
  onOpen: ReturnType<typeof vi.fn>;
  onActiveCell: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
} {
  return {
    onOpen: vi.fn(),
    onActiveCell: vi.fn(),
    destroy: vi.fn(),
  };
}

let dom: FakeDom;

beforeEach(() => {
  clearContributionRegistries();
  dom = installFakeDom();
});

describe("workspace docks", () => {
  it("opens left, right, and bottom panels together and enforces one per placement", async () => {
    const leftA = lifecycle();
    const leftB = lifecycle();
    const right = lifecycle();
    const bottom = lifecycle();
    const bottomB = lifecycle();
    const contexts: DockContext[] = [];
    const mount = (lifecycleValue: DockPanelLifecycle) =>
      (ctx: DockContext, body: HTMLElement) => {
        contexts.push(ctx);
        body.textContent = ctx.activeCell.id;
        return lifecycleValue;
      };
    registerDockPanel({
      id: "phase5.left.a",
      placement: "left",
      title: "Left A",
      icon: "list",
      order: 1,
      resizable: true,
      minSize: 160,
      size: 260,
      mount: mount(leftA),
    });
    registerDockPanel({
      id: "phase5.left.b",
      placement: "left",
      title: "Left B",
      icon: "list",
      order: 2,
      mount: mount(leftB),
    });
    registerDockPanel({
      id: "phase5.right",
      placement: "right",
      title: "Right",
      icon: "list",
      mount: mount(right),
    });
    registerDockPanel({
      id: "phase5.bottom.a",
      placement: "bottom",
      title: "Bottom A",
      icon: "list",
      mount: mount(bottom),
    });
    registerDockPanel({
      id: "phase5.bottom.b",
      placement: "bottom",
      title: "Bottom B",
      icon: "list",
      mount: mount(bottomB),
    });

    const host = createHost() as unknown as FakeElement;
    const workspace = new AtlasWorkspace(host as unknown as HTMLElement, {
      feed: fakeFeed(),
      layout: { rows: 1, cols: 2 },
    });
    await workspace.whenReady();

    expect(workspace.docks.state()).toEqual({ left: null, right: null, bottom: null });
    expect(byAttribute(host, "data-atlas-workspace-dock", "left")).toBeTruthy();
    expect(byAttribute(host, "data-atlas-workspace-dock", "right")).toBeTruthy();
    expect(byAttribute(host, "data-atlas-workspace-dock", "bottom")).toBeTruthy();

    workspace.docks.open("phase5.left.a");
    workspace.docks.open("phase5.right");
    workspace.docks.open("phase5.bottom.a");
    expect(workspace.docks.state().left?.openId).toBe("phase5.left.a");
    expect(workspace.docks.state().right?.openId).toBe("phase5.right");
    expect(workspace.docks.state().bottom?.openId).toBe("phase5.bottom.a");
    expect(leftA.onOpen).toHaveBeenCalledTimes(1);
    expect(right.onOpen).toHaveBeenCalledTimes(1);
    expect(bottom.onOpen).toHaveBeenCalledTimes(1);
    expect(contexts.some((context) => context.activeCell.id === "cell-1")).toBe(true);

    workspace.docks.open("phase5.left.b");
    expect(leftA.destroy).toHaveBeenCalledTimes(1);
    expect(leftB.onOpen).toHaveBeenCalledTimes(1);
    expect(workspace.docks.state().left?.openId).toBe("phase5.left.b");
    expect(workspace.docks.state().right?.openId).toBe("phase5.right");

    workspace.docks.open("phase5.bottom.b");
    expect(bottom.destroy).toHaveBeenCalledTimes(1);
    expect(bottomB.onOpen).toHaveBeenCalledTimes(1);
    expect(workspace.docks.state().bottom?.openId).toBe("phase5.bottom.b");

    workspace.setActiveCell("cell-2");
    expect(leftB.onActiveCell).toHaveBeenCalled();
    expect(leftB.onActiveCell.mock.calls[0]?.[0]?.id).toBe("cell-2");

    workspace.docks.close("left");
    expect(workspace.docks.state().left?.openId).toBeNull();
    expect(leftB.destroy).toHaveBeenCalledTimes(1);
    expect(workspace.docks.state().right?.openId).toBe("phase5.right");

    workspace.destroy();
    expect(right.destroy).toHaveBeenCalledTimes(1);
    expect(bottom.destroy).toHaveBeenCalledTimes(1);
    expect(bottomB.destroy).toHaveBeenCalledTimes(1);
  });

  it("shows a bottom rail only after bottom panels are registered", async () => {
    const host = createHost() as unknown as FakeElement;
    const workspace = new AtlasWorkspace(host as unknown as HTMLElement, {
      feed: fakeFeed(),
      layout: { rows: 1, cols: 1 },
    });
    await workspace.whenReady();
    const bottomHost = byAttribute(host, "data-atlas-workspace-dock", "bottom");
    expect(bottomHost.style.display).toBe("none");

    registerDockPanel({
      id: "phase5.late.bottom",
      placement: "bottom",
      title: "Late bottom",
      icon: "list",
      mount: () => lifecycle(),
    });
    workspace.refreshContributions();
    expect(bottomHost.style.display).toBe("flex");
    expect(byAttribute(bottomHost, "data-atlas-dock-panel", "phase5.late.bottom")).toBeTruthy();

    workspace.docks.open("phase5.late.bottom");
    expect(workspace.docks.state().bottom?.openId).toBe("phase5.late.bottom");
    workspace.destroy();
  });

  it("isolates panel mount failures and reports them", async () => {
    registerDockPanel({
      id: "phase5.broken",
      placement: "right",
      title: "Broken",
      icon: "list",
      mount: () => {
        throw new Error("panel boom");
      },
    });
    const host = createHost() as unknown as FakeElement;
    const workspace = new AtlasWorkspace(host as unknown as HTMLElement, { feed: fakeFeed() });
    await workspace.whenReady();
    const errors: string[] = [];
    workspace.on("error", ({ error }) => errors.push(error.message));

    workspace.docks.open("phase5.broken");
    expect(errors.some((message) => /panel boom/.test(message))).toBe(true);
    const body = byAttribute(host, "data-atlas-dock-body", "phase5.broken");
    expect(body.textContent).toBe("Panel failed to load.");
    expect(workspace.docks.state().right?.openId).toBe("phase5.broken");
    workspace.destroy();
  });

  it("pins overlay panels and keeps maximize transient", async () => {
    registerDockPanel({
      id: "phase5.overlay",
      placement: "right",
      title: "Overlay",
      icon: "list",
      overlay: true,
      pinnable: true,
      maximizable: true,
      resizable: true,
      mount: () => lifecycle(),
    });
    const host = createHost() as unknown as FakeElement;
    const workspace = new AtlasWorkspace(host as unknown as HTMLElement, { feed: fakeFeed() });
    await workspace.whenReady();
    workspace.docks.open("phase5.overlay");
    const rightHost = byAttribute(host, "data-atlas-workspace-dock", "right");
    expect(rightHost.getAttribute("data-atlas-dock-overlay")).toBe("true");
    expect(workspace.getState().docks.right?.pinned).toBe(false);

    click(byAttribute(rightHost, "data-atlas-dock-pin"));
    expect(workspace.getState().docks.right?.pinned).toBe(true);
    expect(rightHost.hasAttribute("data-atlas-dock-overlay")).toBe(false);

    click(byAttribute(rightHost, "data-atlas-dock-maximize"));
    const panel = byAttribute(rightHost, "data-atlas-dock-host", "phase5.overlay");
    expect(panel.getAttribute("data-atlas-dock-maximized")).toBe("true");
    expect(workspace.getState().docks.right?.openId).toBe("phase5.overlay");
    click(byAttribute(rightHost, "data-atlas-dock-maximize"));
    expect(panel.hasAttribute("data-atlas-dock-maximized")).toBe(false);
    workspace.destroy();
  });

  it("resizes a panel with clamping and saves the new size", async () => {
    registerDockPanel({
      id: "phase5.resizable",
      placement: "left",
      title: "Resizable",
      icon: "list",
      size: 280,
      minSize: 180,
      maxSize: 500,
      resizable: true,
      mount: () => lifecycle(),
    });
    const host = createHost() as unknown as FakeElement;
    const workspace = new AtlasWorkspace(host as unknown as HTMLElement, { feed: fakeFeed() });
    await workspace.whenReady();
    workspace.docks.open("phase5.resizable");
    const handle = byAttribute(host, "data-atlas-dock-resize", "left");
    handle.dispatchEvent({
      type: "pointerdown",
      clientX: 300,
      clientY: 100,
      preventDefault: () => {},
    } as unknown as FakeEvent);
    const moveListeners = dom.window.listeners.get("pointermove") ?? new Set();
    for (const listener of moveListeners) {
      listener({ type: "pointermove", clientX: 340, clientY: 100, preventDefault: () => {} } as unknown as FakeEvent);
    }
    const upListeners = dom.window.listeners.get("pointerup") ?? new Set();
    for (const listener of upListeners) listener({ type: "pointerup", preventDefault: () => {} } as unknown as FakeEvent);
    expect(workspace.getState().docks.left?.size).toBe(320);
    workspace.destroy();
  });

  it("emits dock events only for actual placement transitions", async () => {
    registerDockPanel({
      id: "phase5.events.left.a",
      placement: "left",
      title: "Events left A",
      icon: "list",
      mount: () => lifecycle(),
    });
    registerDockPanel({
      id: "phase5.events.left.b",
      placement: "left",
      title: "Events left B",
      icon: "list",
      mount: () => lifecycle(),
    });
    registerDockPanel({
      id: "phase5.events.right",
      placement: "right",
      title: "Events right",
      icon: "list",
      mount: () => lifecycle(),
    });
    registerDockPanel({
      id: "phase5.events.bottom",
      placement: "bottom",
      title: "Events bottom",
      icon: "list",
      mount: () => lifecycle(),
    });
    const host = createHost() as unknown as FakeElement;
    const workspace = new AtlasWorkspace(host as unknown as HTMLElement, { feed: fakeFeed() });
    await workspace.whenReady();
    const events: { type: string; id?: string; placement: string }[] = [];
    workspace.on("dock:opened", ({ id, placement }) => events.push({ type: "opened", id, placement }));
    workspace.on("dock:closed", ({ placement }) => events.push({ type: "closed", placement }));

    workspace.docks.open("phase5.events.left.a");
    expect(events).toEqual([{ type: "opened", id: "phase5.events.left.a", placement: "left" }]);
    workspace.docks.open("phase5.events.left.a");
    expect(events).toHaveLength(1);

    workspace.docks.open("phase5.events.left.b");
    expect(events).toEqual([
      { type: "opened", id: "phase5.events.left.a", placement: "left" },
      { type: "closed", placement: "left" },
      { type: "opened", id: "phase5.events.left.b", placement: "left" },
    ]);

    workspace.docks.toggle("phase5.events.left.b");
    expect(events.at(-1)).toEqual({ type: "closed", placement: "left" });
    workspace.docks.toggle("phase5.events.left.b");
    expect(events.at(-1)).toEqual({ type: "opened", id: "phase5.events.left.b", placement: "left" });

    workspace.docks.open("phase5.events.right");
    workspace.docks.open("phase5.events.bottom");
    const leftCloseCount = events.filter((event) => event.type === "closed" && event.placement === "left").length;
    workspace.docks.close("left");
    expect(events.filter((event) => event.type === "closed" && event.placement === "left")).toHaveLength(leftCloseCount + 1);
    expect(events.filter((event) => event.placement === "bottom" && event.type === "closed")).toHaveLength(0);
    expect(events.filter((event) => event.placement === "right" && event.type === "closed")).toHaveLength(0);

    workspace.docks.close("right");
    expect(events.at(-1)).toEqual({ type: "closed", placement: "right" });
    const afterRightClose = events.length;
    workspace.docks.close("right");
    expect(events).toHaveLength(afterRightClose);
    const beforeDestroy = events.length;
    workspace.destroy();
    expect(events).toHaveLength(beforeDestroy);
  });

  it("coalesces pointermove resizing into one animation frame", async () => {
    registerDockPanel({
      id: "phase5.resize.coalesce",
      placement: "left",
      title: "Coalesced",
      icon: "list",
      size: 280,
      minSize: 180,
      maxSize: 500,
      resizable: true,
      mount: () => lifecycle(),
    });
    const host = createHost() as unknown as FakeElement;
    const workspace = new AtlasWorkspace(host as unknown as HTMLElement, { feed: fakeFeed() });
    await workspace.whenReady();
    workspace.docks.open("phase5.resize.coalesce");
    const update = vi.spyOn(workspace, "updateDockPlacement");
    const handle = byAttribute(host, "data-atlas-dock-resize", "left");
    handle.dispatchEvent({
      type: "pointerdown",
      clientX: 300,
      clientY: 100,
      preventDefault: () => {},
    } as unknown as FakeEvent);
    const moveListeners = dom.window.listeners.get("pointermove") ?? new Set();
    for (const listener of moveListeners) {
      listener({ type: "pointermove", clientX: 320, clientY: 100, preventDefault: () => {} } as unknown as FakeEvent);
      listener({ type: "pointermove", clientX: 360, clientY: 100, preventDefault: () => {} } as unknown as FakeEvent);
    }
    expect(update).not.toHaveBeenCalled();
    flushAnimationFrames();
    expect(update).toHaveBeenCalledTimes(1);
    expect(workspace.getState().docks.left?.size).toBe(340);
    const upListeners = dom.window.listeners.get("pointerup") ?? new Set();
    for (const listener of upListeners) listener({ type: "pointerup", preventDefault: () => {} } as unknown as FakeEvent);
    expect(update).toHaveBeenCalledTimes(1);
    workspace.destroy();
  });

  it("persists geometry and open ids in the workspace document", async () => {
    registerDockPanel({
      id: "phase5.geometry",
      placement: "left",
      title: "Geometry",
      icon: "list",
      size: 280,
      resizable: true,
      mount: () => lifecycle(),
    });
    const host = createHost() as unknown as FakeElement;
    const workspace = new AtlasWorkspace(host as unknown as HTMLElement, { feed: fakeFeed() });
    await workspace.whenReady();
    workspace.docks.open("phase5.geometry");
    workspace.updateDockPlacement("left", { openId: "phase5.geometry", size: 360, pinned: true });

    const state = workspace.getState();
    expect(state.docks.left).toEqual({ openId: "phase5.geometry", size: 360, pinned: true });
    workspace.docks.close("left");
    expect(workspace.getState().docks.left).toEqual({ openId: null, size: 360, pinned: true });
    workspace.destroy();
  });
});
