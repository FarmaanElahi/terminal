import { beforeEach, describe, expect, it } from "vitest";

import { PaneCanvasStack, createPaneTargets } from "../../src/render/pane-canvas.js";
import { canvasesIn, createHost, installFakeDom } from "../helpers/fake-dom.js";

let dom: ReturnType<typeof installFakeDom>;
beforeEach(() => {
  dom = installFakeDom();
});

function stack(): { host: HTMLElement; left: HTMLElement; right: HTMLElement; stack: PaneCanvasStack } {
  const host = createHost();
  const left = createHost();
  const right = createHost();
  return {
    host,
    left,
    right,
    stack: new PaneCanvasStack({
      paneId: "main",
      pane: host,
      axes: { left, right },
    }),
  };
}

describe("stage-B pane canvas stack", () => {
  it("creates pane base/top and per-side axis base/top canvases", () => {
    const { host, left, right, stack: panes } = stack();
    expect(canvasesIn(host)).toHaveLength(2);
    expect(canvasesIn(left)).toHaveLength(2);
    expect(canvasesIn(right)).toHaveLength(2);
    const [base, top] = canvasesIn(host);
    expect(base?.style.pointerEvents).toBe("none");
    expect(top?.style.pointerEvents).toBe("auto");
    expect((base?.style as unknown as { zIndex?: string }).zIndex).toBe("1");
    expect((top?.style as unknown as { zIndex?: string }).zIndex).toBe("2");
    panes.destroy();
    expect(canvasesIn(host)).toHaveLength(0);
    expect(canvasesIn(left)).toHaveLength(0);
    expect(canvasesIn(right)).toHaveLength(0);
  });

  it("uses exact DPR ratios for pane and axis canvases", () => {
    dom.window.devicePixelRatio = 1.25;
    const { stack: panes } = stack();
    panes.resize({
      pane: { width: 970, height: 892 },
      axes: {
        left: { width: 64, height: 892 },
        right: { width: 64, height: 892 },
      },
    });
    expect(panes.base.bitmapWidth).toBe(1213);
    expect(panes.base.bitmapHeight).toBe(1115);
    expect(panes.info("right").bitmapWidth).toBe(80);
    expect(panes.info("right").bitmapHeight).toBe(1115);
    panes.destroy();
  });

  it("exposes pane and axis snapshots for the registry", () => {
    const { stack: panes } = stack();
    panes.resize({
      pane: { width: 800, height: 600 },
      axes: { left: { width: 64, height: 600 }, right: { width: 64, height: 600 } },
    });
    const snapshot = panes.snapshot();
    expect([...snapshot.keys()]).toEqual([
      "pane:main:base",
      "pane:main:top",
      "axis:main:left:base",
      "axis:main:left:top",
      "axis:main:right:base",
      "axis:main:right:top",
    ]);
    expect(snapshot.get("pane:main:base")?.bitmapSize).toEqual({ width: 800, height: 600 });
    panes.destroy();
  });

  it("targets map to pane-local layers and stage-A-style clear levels", () => {
    const targets = createPaneTargets("main", ["right"]);
    expect(targets.map((target) => target.id)).toEqual([
      "pane:main:base",
      "pane:main:drawings",
      "pane:main:top",
      "axis:main:right:base",
      "axis:main:right:top",
    ]);
    const base = targets.find((target) => target.id === "pane:main:base");
    expect(base?.layer).toBe("pane:main:base");
    expect(base?.clearLevel).toBe(2);
    const top = targets.find((target) => target.id === "pane:main:top");
    expect(top?.clearLevel).toBe(1);
    const axis = targets.find((target) => target.id === "axis:main:right:top");
    expect(axis?.layer).toBe("axis:main:right:top");
  });

  it("does not clear or redraw when the same CSS/DPR size is reapplied", () => {
    dom.window.devicePixelRatio = 2;
    const { stack: panes } = stack();
    expect(panes.resize({ pane: { width: 800, height: 600 } })).toBe(true);
    expect(panes.resize({ pane: { width: 800, height: 600 } })).toBe(false);
  });
});
