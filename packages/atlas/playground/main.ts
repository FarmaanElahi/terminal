import {
  AtlasWorkspace,
  BinanceProvider,
  PineEngine,
  PineSourceLibrary,
} from "../src/index.ts";

const pineSources = new PineSourceLibrary().set(
  "demo-sma",
  `//@version=6
indicator("Pine SMA", overlay=true)
len = input.int(20, "Length")
fast = plot(ta.sma(close, 8), "Fast", color=color.orange)
slow = plot(ta.sma(close, len), "Slow", color=color.blue)
fill(fast, slow, color.new(color.blue, 85))
`,
);

const pine = new PineEngine({ sourceResolver: pineSources.resolve });

const workspace = new AtlasWorkspace(
  "#workspace",
  {
    symbol: "binance:BTCUSDT",
    timeframe: "1m",
    theme: "dark",
  },
  {
    providers: {
      binance: new BinanceProvider(),
    },
    engines: [pine],
  },
);

workspace.atlas.on("error", ({ error }) => {
  console.error("[atlas]", error);
});

void workspace.ready().then(async () => {
  if (!new URLSearchParams(globalThis.location?.search ?? "").has("pine")) return;
  await workspace.atlas.indicators.addScript(
    "pine",
    { engine: "pine", scriptId: "demo-sma" },
    { len: 20 },
  );
});

// Debug handle for the console while the workspace is being built.
(globalThis as { atlasWorkspace?: AtlasWorkspace }).atlasWorkspace = workspace;
const atlasPine = {
  engine: pine,
  sources: pineSources,
  async add(
    source: string,
    id = `console-pine-${Date.now()}`,
    inputs?: Record<string, number | string | boolean>,
  ) {
    const revision = String(Date.now());
    pineSources.set(id, source, { revision });
    return workspace.atlas.indicators.addScript(
      "pine",
      { engine: "pine", scriptId: id, revision },
      inputs,
    );
  },
  remove(id: string) {
    const handle = workspace.atlas.indicators.list().find((item) => item.id === id);
    handle?.remove();
    return handle !== undefined;
  },
};
(globalThis as { atlasPine?: typeof atlasPine }).atlasPine = atlasPine;

if (import.meta.hot) {
  import.meta.hot.dispose(() => workspace.destroy());
}
