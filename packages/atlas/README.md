# @terminal/atlas

One package, one public entry: `@terminal/atlas`.

`Atlas` is the embeddable chart widget. `AtlasWorkspace` is the workspace product
that composes one or more `Atlas` widgets. Consumers mostly use
`AtlasWorkspace`; `Atlas` is for a single chart.

The public entry exports both. Internal folders are organization, not public
subpaths:

- `core/ports` — the external seams: `MarketDataFeed`, `ScriptingEngine`, `IChartRenderer`
- `core/engine` — `EngineOrchestrator`, the only coordinator
- `core/*Control` — `RendererControl`, `DataControl`, `PenControl`, `DrawingsControl`, `ReplayControl`
- `renderers/native` — the default canvas renderer behind `IChartRenderer`
- `data` — feed adapters behind `MarketDataFeed`

See [docs/rendering-layers.md](docs/rendering-layers.md) for the ownership and
repaint contract of each native render layer.

The current slice includes the entry, ports, controls, lifecycle, the Canvas
renderer, market-data providers, native indicators, and PineTS script support.

## PineTS

PineTS is part of `@terminal/atlas`; there is no separate Pine addon package.
Register a `PineEngine` or `PineWorkerEngine`, then add a script indicator
through the same `indicators` controller used by native indicators:

```ts
import { AtlasWorkspace, PineEngine, PineSourceLibrary } from "@terminal/atlas";

const sources = new PineSourceLibrary().set("sma", `
//@version=6
indicator("Pine SMA", overlay=true)
len = input.int(20, "Length")
plot(ta.sma(close, len), "SMA")
`);

const workspace = new AtlasWorkspace("#chart", { symbol: "binance:BTCUSDT", timeframe: "1h" }, {
  engines: [new PineEngine({ sourceResolver: sources.resolve })],
});

await workspace.ready();
await workspace.atlas.indicators.addScript(
  "pine",
  { engine: "pine", scriptId: "sma" },
  { len: 20 },
);
```

`PineWorkerEngine` is available from the main entry, with the worker runtime at
`@terminal/atlas/worker/entry`. Script output (series, fills, levels, markers,
drawings, and bar colors) goes through the same renderer as native indicators.
