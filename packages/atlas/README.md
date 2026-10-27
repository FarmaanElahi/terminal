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

The current slice is the skeleton: the entry, ports, controls, lifecycle, and a
static feed. Rendering, data providers, studies, drawings geometry, replay, and
the workspace chrome are added one capability at a time with their tests.
