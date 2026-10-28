import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Atlas } from "../src/Atlas.js";
import type { AtlasEventMap } from "../src/core/util/events.js";
import type { ScriptingEngine } from "../src/core/ports/ScriptingEngine.js";
import type { RendererLayout } from "../src/core/ports/IChartRenderer.js";
import type { Bar } from "../src/core/types.js";
import { computeChartLayout } from "../src/render/native/core/layout.js";
import {
  asElement,
  clearFakeDom,
  installFakeDom,
} from "./helpers/fake-dom.js";
import { MultiProviderFeed } from "../src/data/feed/MultiProviderFeed.js";
import { FakeFeed } from "./helpers/fake-feed.js";
import { FakeProvider } from "./helpers/fake-provider.js";
import { FakeRenderer } from "./helpers/fake-renderer.js";

const BARS: readonly Bar[] = [
  { t: 1_700_000_000_000, o: 100, h: 102, l: 99, c: 101, v: 10 },
  { t: 1_700_000_060_000, o: 101, h: 103, l: 100, c: 102, v: 11 },
  { t: 1_700_000_120_000, o: 102, h: 104, l: 101, c: 103, v: 12 },
];

class LayoutRenderer extends FakeRenderer {
  getLayout(): RendererLayout {
    const base = computeChartLayout(800, 600, [{ id: "study:a", title: "A" }]);
    const main = base.panes[0];
    if (!main) throw new Error("missing main pane");
    return {
      ...base,
      panes: [
        main,
        { ...main, id: "study:a", main: false, studyIds: ["a"] },
      ],
    };
  }
}

function fakeEngine(): ScriptingEngine {
  return {
    language: "test",
    capabilities: { streaming: false, visibleRange: false, inputs: true },
    async prepare(reference) {
      return {
        language: "test",
        reference,
        inputs: [],
        meta: { title: "Test", overlay: false },
        reactsToViewport: false,
        token: null,
      };
    },
    execute(_request, handlers) {
      handlers.onDone?.();
      return {
        stop() {},
        update() {},
        setVisibleRange() {},
        notifyBars() {},
      };
    },
  };
}

let dom: ReturnType<typeof installFakeDom>;

beforeEach(() => {
  dom = installFakeDom();
});

afterEach(() => {
  clearFakeDom();
});

function makeAtlas(): { atlas: Atlas; renderer: FakeRenderer; feed: FakeFeed } {
  const container = asElement(dom.document.createElement("div"));
  const renderer = new FakeRenderer();
  const feed = new FakeFeed(BARS);
  const atlas = new Atlas(
    container,
    { symbol: "BTCUSDT", timeframe: "1h" },
    { renderer, dataFeed: feed },
  );
  return { atlas, renderer, feed };
}

describe("Atlas entry", () => {
  it("mounts the renderer and loads the initial bars through the feed port", async () => {
    const { atlas, renderer, feed } = makeAtlas();
    await atlas.ready();

    expect(renderer.mounts).toBe(1);
    expect(renderer.states.at(-1)?.bars).toHaveLength(3);
    expect(feed.requests).toEqual([
      { symbol: "BTCUSDT", timeframe: "1h" },
    ]);
  });

  it("exposes the controls and routes presentation changes through them", async () => {
    const { atlas, renderer } = makeAtlas();
    const themes: string[] = [];
    atlas.on("theme:changed", ({ theme }) => themes.push(theme));
    await atlas.ready();

    atlas.renderer.setTheme("light");
    expect(atlas.renderer.theme).toBe("light");
    expect(renderer.theme).toBe("light");
    expect(themes).toEqual(["light"]);

    atlas.drawings.setTool("trendline");
    expect(atlas.drawings.tool).toBe("trendline");
    atlas.drawings.cancelTool();
    expect(atlas.drawings.tool).toBe("cursor");
  });

  it("owns pane state in the engine, not in the renderer", async () => {
    const { atlas } = makeAtlas();
    await atlas.ready();

    expect(atlas.panes.list()).toEqual([
      { id: "main", collapsed: false, maximized: false },
    ]);

    const changes: number[] = [];
    atlas.on("panes:changed", ({ panes }) => changes.push(panes.length));
    atlas.panes.collapse();
    atlas.panes.maximize();
    atlas.panes.reset();

    expect(atlas.panes.list()).toEqual([
      { id: "main", collapsed: false, maximized: false },
    ]);
    expect(changes).toEqual([1, 1, 1]);
  });

  it("lists study panes from the renderer layout", async () => {
    const atlas = new Atlas(
      asElement(dom.document.createElement("div")),
      { data: BARS },
      { renderer: new LayoutRenderer(), dataFeed: new FakeFeed(BARS) },
    );
    await atlas.ready();

    expect(atlas.panes.list().map((pane) => pane.id)).toEqual(["main", "study:a"]);
    atlas.panes.collapse("study:a");
    expect(atlas.panes.list().find((pane) => pane.id === "study:a")?.collapsed).toBe(true);
    expect(() => atlas.panes.collapse("missing")).toThrow('Unknown pane "missing"');
    atlas.destroy();
  });

  it("keeps drawings and replay in the engine, not in the renderer", async () => {
    const { atlas } = makeAtlas();
    await atlas.ready();

    const drawing = atlas.drawings.add("trendline");
    expect(atlas.drawings.list()).toEqual([drawing]);
    expect(atlas.drawings.remove(drawing.id)).toBe(true);
    expect(atlas.drawings.list()).toEqual([]);

    atlas.replay.start(0);
    atlas.replay.step();
    expect(atlas.replay.state()).toEqual({ active: true, index: 1 });
    atlas.replay.stop();
    expect(atlas.replay.state().active).toBe(false);
  });

  it("resolves a selector and fails loudly when it is missing", async () => {
    const element = dom.document.createElement("div");
    element.id = "chart";
    const renderer = new FakeRenderer();
    const atlas = new Atlas("#chart", { data: BARS }, { renderer, dataFeed: new FakeFeed(BARS) });
    await atlas.ready();
    expect(renderer.container).toBe(asElement(element));

    expect(
      () => new Atlas("#missing", {}, { renderer: new FakeRenderer(), dataFeed: new FakeFeed() }),
    ).toThrow('container not found for selector "#missing"');
  });

  it("registers scripting engines through the port and disposes once", async () => {
    const { atlas, renderer } = makeAtlas();
    const engine = fakeEngine();
    atlas.registerEngine(engine);
    expect(atlas.engines).toEqual([engine]);

    const events: Array<keyof AtlasEventMap> = [];
    atlas.on("destroy", () => events.push("destroy"));
    atlas.destroy();
    atlas.destroy();

    expect(events).toEqual(["destroy"]);
    expect(renderer.destroys).toBe(1);
  });
});

describe("Atlas data controller", () => {
  it("registers providers on the default provider feed", () => {
    const container = asElement(dom.document.createElement("div"));
    const feed = new MultiProviderFeed();
    const atlas = new Atlas(container, {}, { renderer: new FakeRenderer(), dataFeed: feed });

    atlas.data.registerProvider("test", new FakeProvider(BARS));

    expect(atlas.data.providers()).toEqual(["test"]);
    expect(atlas.data.hasProvider("test")).toBe(true);
    expect(atlas.data.unregisterProvider("test")).toBe(true);
    atlas.destroy();
  });

  it("registers dependency providers before the initial load", async () => {
    const container = asElement(dom.document.createElement("div"));
    const renderer = new FakeRenderer();
    const feed = new MultiProviderFeed();
    const atlas = new Atlas(
      container,
      { symbol: "fake:BTCUSDT", timeframe: "1h" },
      {
        renderer,
        dataFeed: feed,
        providers: { fake: new FakeProvider(BARS) },
      },
    );

    await atlas.ready();

    expect(atlas.data.providers()).toEqual(["fake"]);
    expect(renderer.states.at(-1)?.bars).toHaveLength(BARS.length);
    atlas.destroy();
  });

  it("executes native indicators through the engine registry", async () => {
    const container = asElement(dom.document.createElement("div"));
    const renderer = new FakeRenderer();
    const feed = new FakeFeed(BARS);
    const atlas = new Atlas(container, {}, { renderer, dataFeed: feed });
    await atlas.ready();

    const outputs: unknown[] = [];
    atlas.on("indicator:output", ({ output }) => outputs.push(output));
    const handle = atlas.indicators.add("sma", { length: 2 });
    await Promise.resolve();

    expect(atlas.indicators.list()).toEqual([handle]);
    expect(Object.keys(handle.inputValues()).length).toBeGreaterThan(0);
    expect(outputs).toHaveLength(1);
    expect(handle.visible).toBe(true);

    handle.setVisible(false);
    handle.remove();
    expect(atlas.indicators.list()).toHaveLength(0);
    atlas.destroy();
  });

  it("loads a symbol through the data controller", async () => {
    const container = asElement(dom.document.createElement("div"));
    const renderer = new FakeRenderer();
    const feed = new MultiProviderFeed();
    const atlas = new Atlas(
      container,
      {},
      {
        renderer,
        dataFeed: feed,
        providers: { fake: new FakeProvider(BARS) },
      },
    );

    await atlas.ready();
    expect(renderer.states.at(-1)?.bars).toHaveLength(0);

    await atlas.data.load("fake:BTCUSDT", "1h");
    expect(renderer.states.at(-1)?.bars).toHaveLength(BARS.length);
    atlas.destroy();
  });
});
