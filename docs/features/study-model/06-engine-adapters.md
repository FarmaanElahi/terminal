# Engine adapters

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. Principle

An adapter is a **pure mapper** plus a thin lifecycle bridge. It does not change
the engine's internals, and it does not teach consumers about the engine.

```text
engine internals                 adapter                     neutral output
─────────────────                ───────                     ──────────────
source · AST · context    ──▶   normalize / map        ──▶   StudyOutput
per-bar state · stream    ◀──   session bridge         ◀──   inputs/bars/data
```

The adapter may:

- normalize the engine's context shape;
- map engine output records to neutral families;
- mint stable ids;
- dedupe plot points;
- resolve presentation transforms (offset, show_last, display);
- map alerts, warnings, and strategy state;
- bridge worker messages.

The adapter must not:

- re-implement the engine's language semantics;
- read chart pixels or produce screen coordinates;
- open its own data connection;
- mutate the engine's internal model to fit Atlas;
- invent values for missing data;
- put engine-specific fields into the scene.

## 2. Adapter shape

Every adapter supplies the same four pieces:

| Piece | Responsibility |
| --- | --- |
| **Preparer** | Source → `PreparedStudy` (inputs, props, meta, token, optional requirements). |
| **Runner** | `PreparedStudy` + request → engine-specific context/run. |
| **Mapper** | Engine context → `StudyOutputDraft` (families, ids, coordinates, style). |
| **Session bridge** | `stop`, `update`, `setVisibleRange`, `notifyBars`, `getContext`, data gateway. |

The mapper is the part that must be exhaustively tested. The session bridge can
usually be shared between in-process and worker forms.

## 3. Pine / PineTS adapter

### 3.1 What the runtime already provides

The Pine/PineTS runtime provides:

- a transpiler and per-bar execution;
- Pine series history, `var`, `na`, loops, functions, objects;
- `request.security` and `request.security_lower_tf`;
- footprint requests;
- drawing helpers (`line`, `box`, `label`, `polyline`, `linefill`, `table`);
- plot helpers (`plot`, `plotcandle`, `plotbar`, `plotshape`, `plotchar`,
  `plotarrow`, `bgcolor`, `barcolor`, `hline`, `fill`);
- strategy broker state and a trade ledger;
- a streaming context with rollback and plot-tail dedupe;
- an input/props schema and a declaration scan.

The adapter does not replace any of that. It maps the resulting context.

### 3.2 Prepare

Reuse the engine's parse/scan:

- inputs and declaration props → the neutral schemas;
- `indicator()` / `strategy()` title, shorttitle, overlay, precision, format;
- static viewport dependence;
- imported library sources on the token;
- optional static requirements derived from inputs.

The token stays plain and serializable for the worker form.

### 3.3 Context normalization

PineTS has outer-shape drift: streaming pages may expose the current page while
the full history lives on a parent context; plots may accumulate duplicate
timestamps; strategy declarations live on `strategy.config` rather than
`indicator`.

The adapter must:

1. Read the full context when present.
2. Merge `indicator` and `strategy.config` declaration fields.
3. Detect whether the declaration actually executed; a zero-bar run must not
   fabricate a default title/overlay.
4. Deduplicate plot data by time, keeping the last evaluation.
5. Read drawing containers from their live-object location.
6. Drop deleted drawing objects.

This logic already exists in the Pine adapter's normalization layer and is
reusable. It does not change PineTS.

### 3.4 Plot mapping

| Pine construct | Neutral family | Mapping notes |
| --- | --- | --- |
| `plot` line | `ValueSeriesOutput` (`render: "line"`) | Color, width, line style, per-point color, `display`, `force_overlay`. |
| `plot` step line | `ValueSeriesOutput` (`"step"`) | `style_stepline`. |
| `plot` step diamond | `ValueSeriesOutput` (`"stepDiamonds"`) | Step + diamond glyphs. |
| `plot` area | `ValueSeriesOutput` (`"area"`) | `histbase`/baseline, fill opacity. |
| `plot` area breaks | `ValueSeriesOutput` (`"areaBreaks"`) | No connection across gaps. |
| `plot` histogram | `ValueSeriesOutput` (`"histogram"`) | Baseline. |
| `plot` columns | `ValueSeriesOutput` (`"columns"`) | Baseline, slot width policy is renderer/instance. |
| `plot` circles | `ValueSeriesOutput` (`"circles"`) | Point glyph. |
| `plot` cross | `ValueSeriesOutput` (`"cross"`) | Point glyph. |
| `plot` line breaks | `ValueSeriesOutput` (`"lineBreaks"`) | No connection across gaps. |
| `plot` step breaks | `ValueSeriesOutput` (`"stepBreaks"`) | No connection across gaps. |
| `plotcandle` | `CandleSeriesOutput` (`render: "candle"`) | One series per call; per-bar body/wick/border colors. |
| `plotbar` | `CandleSeriesOutput` (`render: "ohlcBar"`) | One series per call. |
| `plotshape` | `MarkerOutput` | Shape, location, color, size, text. |
| `plotchar` | `MarkerOutput` | Character text; text color. |
| `plotarrow` | `MarkerOutput` | Up/down shape, proportional `pixelHeight`, colorup/colordown. |
| `barcolor` | `BarColorOutput` | Main-chart recolor only. |
| `bgcolor` | `BackgroundOutput` | Compact consecutive equal colors into runs. |
| `hline` | `PriceLineOutput` | Dashed default; width/style; optional axis label. |
| `plot(trackprice = true)` | `PriceLineOutput` | Last finite value; dotted. |
| `fill(plot1, plot2)` | `FillOutput` | Anchors by series id; per-bar color/gradient. |
| `fill(hline1, hline2)` | `FillOutput` | Anchors by price-line id. |

Multiple calls produce multiple elements. There is no “one plot per study”
assumption.

**Deliberate delta:** the existing reference model Pine adapter maps
`plotshape`/`plotchar`/`plotarrow` to `DrawingLabel` output. This model maps
those plot constructs to `MarkerOutput` and reserves `DrawingLabel` for
`label.new`. That matches the language distinction (plot vs drawing) and gives
markers their own scale/anchor/legend policy. The adapter needs visual tests to
confirm bubble/text parity.

### 3.5 Mapping presentation correctly

| Pine option | Neutral handling |
| --- | --- |
| `display.pane` | `display.pane` |
| `display.data_window` | `display.dataWindow` |
| `display.status_line` | `display.legend` |
| `display.price_scale` | `display.priceScale` |
| `display.all` / `none` | All / none |
| `force_overlay` | `pane: "price"` |
| `offset` | Retime points to target slots using the bar interval; future target slots are allowed inside `barSpace.maxFutureBars`; do not shift array positions. |
| `show_last` | Excluded points become `value: null` or `paint: false`; do not shorten the array. |
| `histbase` | `baseline` |
| `linewidth` | `style.width` |
| `linestyle` | `style.lineStyle` |
| `trackprice` | Extra `PriceLineOutput` |
| `na` color | `paint: false` on that point; keep the value for fills/legend. |
| `barcolor` display | Only emit a bar-color point when the pane surface is on. |
| `plotcandle` invalid OHLC | Omit the point; add a diagnostic; never repair. |

### 3.6 Drawing mapping

| Pine construct | Neutral family |
| --- | --- |
| `line.new` | `DrawingLine` |
| `box.new` | `DrawingBox` |
| `label.new` | `DrawingLabel` |
| `polyline.new` | `DrawingPolyline` |
| `linefill.new` | `DrawingLinefill` |
| `table.new` | `DrawingTable` |

The adapter must normalize:

- `xloc` (`bar_index` / `bar_time`);
- `extend`;
- line/label/box/table styles;
- text, font, alignment, tooltip;
- merged table cells;
- `color = na` (invisible line / no-fill label);
- deleted objects;
- table merge deduplication.

`bar_index` coordinates are run-local; the host stamps `barSpace.startIndex`.
The Pine adapter emits run-local `bar_index` coordinates for drawings so
before-run anchors survive suffix runs; absolute `bar_time` remains valid for
engines that already know the chart time.

### 3.7 Strategy and alerts

- `strategy.entry` / `exit` / `close` fills → `TradeOutput` (one per fill).
- Account state at the last bar → `StudyRun.strategy`.
- Round trips → `StudyRun.roundedTrades`.
- `alertcondition` / `alert()` → `AlertEvent` with a deterministic id.
- A strategy run does not get a second output schema. It uses the same
  `series`, `markers`, `overlays`, `drawings`, `trades` families.

### 3.8 Streaming

Reuse the PineTS streaming context:

- restore the pre-bar variable/strategy snapshot;
- roll back drawings created at or after the re-executed bar;
- re-execute the forming bar;
- dedupe plot points by time;
- map the new context to a complete `StudyOutputDraft` scene; the host stamps
  identity.

Do not change PineTS's `PineTS.class.ts`, `Context.class.ts`, transpiler, or
series engine for Atlas. The adapter consumes their behavior.

### 3.9 What is reusable from the existing Pine adapter

| Existing piece | Disposition |
| --- | --- |
| `normalizeContext` / declaration detection | Reuse with neutral type names. |
| Drawing container parsing | Reuse, emit new drawing types. |
| Plot/line-style mapping | Reuse, emit `ValueSeriesOutput`. |
| `PineEngine` / `PineWorkerEngine` session wrappers | Reuse; change only the model payload. |
| `toScene` | Rewrite against `StudyOutputDraft`; do not carry optional OHLC arrays or index-aligned assumptions. |
| `ChartPane` / renderer hooks | Not part of the adapter. |

## 4. reference-platform-style adapter

### 4.1 What “reference-platform-style” means

It means an engine whose study model is already **data-space**, not pixels:

- study plots are per-bar rows;
- non-series graphics are data-space primitives;
- the client projects time/index and price to pixels.

The captured client contract supports this: a native study `data_update`
carries `plots` plus a `nonseries` graphics payload; the client applies the
graphics update, builds pane views, and projects time/price before painting.
This is an observed client contract, not a claim about reference platform's server
internals.

The minified bundle was debugged with REA, not read as source. The analysis
selected `js/97858.de0dbfc0a641fb184c9f.js` from the captured bundle
(captured directory SHA-256
`ea72fc7792a0e978c8eb4cc1778ddb25d9057857b1a9895da3d619b831e0fba4`; selected
file SHA-256 `a85a6422e208211639d7bba7eff3ba3833b4d3f0c92338a232884f23fdb50baa`)
and returned 32 webpack modules. The selected artifact contains the study state
shape `{ data, nonseriesindexes, graphics }`, which is the data-space client
contract. REA coverage is partial: unselected bundle files remain unknown, and
static syntax is not runtime proof. REA evidence:
`ev_e2e2c550160cc1947e33a3b4d12a9a14b77465d6590a868f8cf81f4da18eef81`
(summary view `ev_93a80c361fe1012dca1c5c14447074f2f6b07ec2d6a6d9e1cff628bd0e9113c6`).

### 4.2 Adapter

A reference-platform-style adapter:

1. Reads the study's input/metainfo schema into `PreparedStudy`.
2. Runs the study over the supplied bars (or asks the host to run a
   server-compatible study).
3. Maps plot rows to `ValueSeriesOutput` / `CandleSeriesOutput`.
4. Maps non-series graphics to `overlays`, `drawings`, and `profiles`.
5. Maps alerts to `AlertEvent`.
6. Rejects any payload that contains final screen geometry.

It must not:

- copy a proprietary study object into the output;
- assume the runtime's internal plot ids are stable across versions without a
  mapping;
- claim Pine `gaps`/`lookahead` semantics unless the runtime exposes them.

### 4.3 Observed versus inferred

| Claim | Status |
| --- | --- |
| Study results arrive as data-space plots + non-series graphics; the client projects them. | **Observed** in captured client bundles; the minified bundle was analyzed with REA (client contract). |
| The server computes native studies and does not send pixels. | **Inferred** from the client contract and the absence of a native evaluator identified in the analyzed client bundles; unselected bundles remain unknown. |
| Exact server merge/lookahead semantics. | **Not available.** Public Pine docs describe behavior; server internals are not accessed. |
| A custom JS study uses the same server study service. | **False / do not assume.** Charting Library custom studies are client/host-executed; do not conflate them with the server study service. |

### 4.4 Mapping table

| Data-space payload | Neutral family |
| --- | --- |
| Plot row (scalar) | `ValueSeriesOutput` |
| Plot row (OHLC) | `CandleSeriesOutput` |
| Marker/glyph row | `MarkerOutput` |
| Background/colorer | `BarColorOutput` or `BackgroundOutput` |
| Horizontal line | `PriceLineOutput` |
| Fill/band | `FillOutput` / `BandOutput` |
| Line/box/label/polyline/linefill/table graphics | `Drawing*` |
| Profile/graphics distribution | `ProfileOutput` |
| Alert condition/event | `AlertEvent` |

## 5. Native adapter

### 5.1 Native is not a second output model

A native study computes in the host language and returns the same
`StudyOutputDraft` scene. The host stamps identity. It may implement the engine
port with a synthetic prepare step, or the host may wrap a native calculator
directly.

```ts
interface NativeStudyAdapter {
  definition: StudyDefinition;
  calculate(
    context: NativeStudyContext,
    inputs: Record<string, InputValue>,
  ): StudyOutputDraft;
}
```

`NativeStudyContext` contains bars, symbol/timeframe/session, visible range, and
optional resolved data. It never contains a renderer, pane, or scale object.

### 5.2 Native capabilities

- Full-series calculation is allowed.
- Incremental tail calculation is allowed when the definition declares a safe
  `tailLookback`.
- Native requirements use the same host gateway and missing policies.
- Native input schemas use the same types.
- Native alerts/trades/strategy state use the same run sidecars.

### 5.3 Bespoke native layers

A native indicator may have a bespoke renderer layer (for example a custom
volume profile canvas). That layer is **not** study output and must not be
smuggled into `StudyOutput` or `extensions`.

Two valid choices:

1. Express the visual with standard families (columns, profile, drawings).
2. Register a renderer layer separately, driven by its own host-owned data
   channel.

The study contract covers what a study returns to consumers. A renderer layer is
a renderer feature, not a study return.

## 6. Existing Pine/PineTS adapter

The existing implementation is the Pine/PineTS adapter described in §3. It is
the first real engine adapter and must remain intact. This contract does not
introduce a second language runtime, a process adapter, or a replacement for
PineTS.

If a future external engine is added, it supplies the same four pieces:
preparer, runner, mapper, and session bridge. It is host-fed or uses the same
request/response data gateway as the worker. Its internal API is not assumed
here.

Searches for `RSP` and `5DS` found no study runtime, engine, or model in the
repository. Their external interfaces are unknown. Do not invent a runtime for
these names; if they refer to external systems, they are adapter constraints to
be documented when their actual interface is available.

## 7. Adapter conformance checklist

- [ ] `prepare` is async and data-free.
- [ ] `execute` returns a session synchronously.
- [ ] The engine never fetches the primary series.
- [ ] Secondary data goes through the gateway.
- [ ] Every output is a complete `StudyOutputDraft` scene; the host stamps
      identity before consumers see it.
- [ ] Every element has a stable id.
- [ ] Every bar-aligned point has a time.
- [ ] Multiple plots and multiple candle/bar series are supported.
- [ ] Markers and drawings are mapped to different families.
- [ ] `na`/`NaN` becomes null or omission, never zero/close.
- [ ] Drawings are full live sets and roll back on re-execution.
- [ ] Plot points are deduped by time.
- [ ] `offset`, `show_last`, `display`, and `force_overlay` are resolved.
- [ ] Alerts and warnings use stable ids and source bar times.
- [ ] Strategy state and fills are separate.
- [ ] Worker payloads are serializable.
- [ ] The adapter has a hand-built fixture that produces the same output without
      the engine.

## 8. Acceptance cases

- [ ] The Pine adapter maps a script with ten plots, two `plotcandle` calls, a
      `plotshape`, a `label.new`, a table, and a strategy fill into one output.
- [ ] A Pine `plot` with `display.none` keeps its fill anchor but paints no
      point.
- [ ] A Pine `plot` with `offset = 2` lands on the target slot time, not two
      array positions later.
- [ ] A Pine `show_last = 1` line draws the entering segment, not a shifted
      point.
- [ ] A Pine `barcolor` only recolors the main chart; a `plotcandle` color does
      not.
- [ ] A Pine `table.merge_cells` region renders once.
- [ ] A Pine streaming tick does not duplicate a plot point or a drawing.
- [ ] A reference-platform-style data-space payload with final screen coordinates is
      rejected.
- [ ] A native study returns the same output shape as a script study.
- [ ] A native bespoke layer is not present in `StudyOutput`.
- [ ] The existing Pine/PineTS adapter keeps its internal runtime; its
      `PreparedStudy` payload and output mapping change, not the engine.
- [ ] An engine that fetches its own data is marked non-conformant, not silently
      accepted.
