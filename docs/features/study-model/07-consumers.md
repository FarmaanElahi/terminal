# Consumers

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. Consumer contract

Every consumer reads the same validated `StudyOutput` (and, where relevant, the
`StudyRun` sidecars). No consumer has a private data path, a special cache, or a
result-injection API.

```text
StudyOutput
  ├─ Renderer          paints scene elements
  ├─ Legend            last values, titles, colors
  ├─ Data window       per-bar values, OHLC, null placeholders
  ├─ Scale             source contribution, ranges, formatting
  ├─ Pane              placement and ownership
  ├─ Inspector         family/id/count oracle
  └─ Persistence       configuration only (not output)

StudyRun sidecars
  ├─ Alert host        alert events, delivery, dedupe
  ├─ Strategy panel    account state, round trips
  ├─ Diagnostics       warnings, validation, data trace
  └─ Inspector         run identity, engine metadata
```

## 2. Output family matrix

| Family | Renderer | Legend | Data window | Scale | Alerts | Persisted | Acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Value series | Yes | Yes | Yes | Per policy | Yes | Style/visibility only | B01 |
| Candle/bar series | Yes | Yes (close) | Yes (OHLC) | High/low | Yes (close default) | Style/visibility only | B02 |
| Marker output | Yes | Yes | Yes | Absolute only / explicit | No | Style/visibility only | B03 |
| Fill | Yes | No | No | No | No | No | B07 |
| Background | Yes | No | No | No | No | No | B07 |
| Price line | Yes | No (default) | No | Explicit only | No | No | B07 |
| Band | Yes | No | No | Explicit only | No | No | A19/B14 |
| Drawing line/box/label/polyline/linefill | Yes | No | No | No | No | No | B09 |
| Table | Yes | No | No | No | No | No | B09 |
| Bar colors | Yes (main candles) | No | No | No | No | No | B13 |
| Trade | Yes (price pane) | No | No | No | No | No | B10 |
| Profile | Yes | No | No | Bins | No | No | B08 |

“Persisted” means the instance may persist a style/visibility override keyed by
element id. It never persists values.

## 3. Renderer

### 3.1 Input

The renderer receives a validated output, not an engine context:

```ts
interface StudyRenderInput {
  instanceId: string;
  output: StudyOutput;
  /** Host-resolved pane binding, not authored by the engine. */
  placement: {
    paneId: string;
    scaleId: string | null;
    pricePaneId: string;
    priceScaleId: string | null;
  };
}
```

The renderer reads:

- `series` (value and candle) in declared order, then `markers`, `overlays`,
  `drawings`, `barColors`, `trades`, `profiles`;
- `display` surfaces;
- `pane` intent;
- `zOrder` and array order;
- style fields.

### 3.2 Mount and patch

- **Mount:** create the elements for one output.
- **Value patch:** update points by id/time when the family and shape are
  unchanged.
- **Structural remount:** when an element is added/removed or its family,
  render type, or pane intent changes.
- **Drawings and trades:** replace the full set per run. Do not diff by array
  position.
- **Bar colors:** replace the full layer per run.
- **Tables:** replace the table set per run.

The renderer never:

- infers a candle from four scalar plots;
- infers a product from a title;
- uses `values.length` to choose a shape;
- fills a missing value with zero/close;
- mutates the output;
- paints an engine token or context snapshot;
- chooses a pane or scale object.

### 3.3 Draw order

The renderer owns final z-order. The output declares intent:

1. backgrounds;
2. fills and bands;
3. series (value/candle) by `zOrder`, then array order;
4. markers;
5. price lines;
6. drawings;
7. bar colors applied to the main candles according to their own layer order;
8. trades (price pane, above candles);
9. tables (pane overlay, topmost within the study);
10. profiles (pane layer, declared order).

A renderer may adjust for hit testing and selection, but not for data meaning.
Consumers paint in the projected `scene.layers` order. `layer.zOrder` is
per-family intent, not a global sort key; do not re-sort the whole scene by raw
`zOrder`.

### 3.4 Hit testing

Hit testing uses the same projected items as paint. It reads element ids and
families; it never reconstructs a data shape from pixels. Drawings and tables
are hit-testable if the renderer supports it; indicators’ drawings are not user
drawings and are not persisted or edited.

## 4. Legend

- One block per study instance, unless `meta.legend === false`.
- Entries for `series` and `markers` whose `display.legend` is not false.
- No entries for fills, backgrounds, price lines, bands, drawings, tables, bar
  colors, trades, or profiles.
- The entry title is `legendLabel ?? element.title`; the block uses
  `meta.shortTitle ?? meta.title`.
- Format/precision come from the element override, then the study meta, then the
  owning scale through the consumer formatting hook.
- The entry value is the last point at or before the chart's last bar:
  - value series: its value;
  - candle series: the close;
  - marker output: its value/price if it has one, otherwise a state label.
- A `null` value renders as an empty placeholder, never zero.
- A marker with no text or price uses the state glyph `•`.
- The last-bar lookup uses `StudyTimeline.chartLastBarTime`, which may be later
  than a run window's last bar. `barTimes` is the primary bar history; future
  projected slots are not part of it and do not contribute to visible scale
  ranges unless the host explicitly includes them.
- The swatch uses the last point's color when present, else the style color.
- `display.legend: false` hides one entry; `meta.legend: false` hides the block.
- Hiding from the pane does not imply hiding from the legend.
- A legend entry never reads a context snapshot or an engine cache.

## 5. Data window

- Rows for every series and marker with `display.dataWindow` not false.
- Value series: one row per value at the hovered bar; `null` = empty.
- Candle series: an OHLC group, with the close as the compact value.
- Marker output: the marker text/value at the bar, or empty.
- No rows for overlays/drawings/trades/profiles.
- Input values may be shown by the instance/settings UI, but they are not data
  window rows derived from the output.
- Values are formatted by the owning scale; a value with no scale uses the
  element's format/precision. The host supplies the scale formatter through the
  consumer formatting hook.
- The host snaps the hovered crosshair to a timeline bar before calling the
  projection. An off-grid time resolves to no rows, not fabricated values.

## 6. Scale contribution

The scale remains owned by the pane and the `PriceScale` contract. The study
output is adapted into one or more scale sources. The host supplies both the
study domain and the price-pane domain; the output's presentation `format` is
not a scale domain. A price-pane element uses the price domain even inside a
percent, ratio, or bounded study.

### 6.1 Contribution rules

| Element | Contribution | Notes |
| --- | --- | --- |
| Value series | Values | Unless `scale: "none"` or hidden from both pane and price scale. |
| Candle series rendered as candle/OHLC | High and low | Per bar. |
| Candle series rendered otherwise | Close or declared primary | The target model has only candle/OHLC; a future line render would use close. |
| Marker, relative position | None | Unless `scale: "price"`. |
| Marker, absolute position | Price | Unless `scale: "none"`. |
| Fill / background / bar color | None | Never contributes. |
| Price line | Explicit only | `axisLabel` or a declared scale policy. |
| Band | Explicit only | Upper/lower when opted in. |
| Drawing / table / trade | None | Never contributes. |
| Profile | Bins | Price extent of the distribution. |

### 6.2 Visibility interaction

- `display.pane: false` and `display.priceScale: false` → no contribution.
- `display.pane: false` but `display.priceScale: true` → contributes and backs
  an axis label.
- `scale: "none"` → no contribution even if visible.
- `scale: "price"` → contributes even for a marker style that normally would
  not.
- A hidden element may still anchor a fill, but it does not contribute to the
  scale unless it explicitly opts in.

### 6.3 Multiple sources

Each contributing element is its own source with exactly one pane binding. A
study with ten plots contributes ten sources; a study with two candle series
contributes both high/low ranges. The study instance's persisted placement is
not a second binding: a `pane: "price"` element is a derived source bound to the
price pane, while the instance remains bound to its study pane. The pane's
autoscale union is the same as for any other source.

`meta.paneAxis` is a presentation hint for a study whose pane content is not
value-mapped. The pane honors `"none"` (no ticks/grid/crosshair value) or a band
label list only while the study is the pane's sole content; adding a real value
source restores the derived scale. It never changes values or scale ownership.

The study does not set scale mode, format, range, margins, or projection. Those
belong to the scale/pane and instance placement.

## 7. Pane placement

- A study instance has one persisted pane binding.
- `meta.overlay` is the declaration default; each element has an explicit
  `pane` intent.
- `pane: "study"` paints in the instance's pane.
- `pane: "price"` paints on the price pane without changing the instance's
  persisted binding.
- A study cannot create a pane or a scale.
- A study cannot paint on an arbitrary second study pane. Use one instance per
  study pane.
- Moving the instance moves all `study` elements. `price` elements stay on the
  price pane.
- Deleting the instance detaches every element source, then removes an empty
  non-main scale/pane through the scale/pane lifecycle.

## 8. Alerts

### 8.1 Declarations

An optional definition-level declaration describes what can fire:

```ts
interface AlertDeclaration {
  id: string;
  title: string;
  message?: string;
  /** Logical output key, resolved to a series id after a run. */
  sourceKey?: string;
  condition?: "cross" | "greater" | "less" | "equal" | "any";
  operand?: number;
  freq?: string;
}
```

A declaration is configuration. An event is runtime.

### 8.2 Events

- Only value series and candle series (close default) are alert operands.
- Markers, drawings, tables, fills, backgrounds, price lines, bands, bar colors,
  trades, and profiles are never operands. A script that wants a marker-shaped
  alert should alert on the value series that drives the marker.
- A `null` value does not fire.
- The event carries `seriesId` when applicable, a bar time, and a value.
- The host owns delivery, permissions, rate limits, and dedupe.
- Historical/replay events are suppressed unless the host explicitly enables
  replay alerts.

### 8.3 No duplicate event

- Event id is deterministic.
- A re-evaluated forming bar does not re-deliver.
- `onAlert` and `StudyRun.alerts` must not both deliver the same id.

## 9. Strategy and trades

- `StudyOutput.trades` paints fills on the price pane.
- `StudyRun.strategy` feeds an account/status panel.
- `StudyRun.roundedTrades` feeds a ledger/export; it is selected explicitly.
- No strategy panel reads `StudyOutput` prices to reconstruct account state.
- No renderer invents entries/exits from a series.
- A strategy script uses the same output families as an indicator; there is no
  separate strategy scene.

## 10. Persistence

### 10.1 Persisted instance

```ts
interface OutputStyleOverride {
  render?: string;
  color?: string;
  width?: number;
  lineStyle?: "solid" | "dashed" | "dotted";
  display?: DisplaySurfaces;
  zOrder?: number;
}

interface PersistedStudyInstance {
  id: string;
  definitionId: string;
  definitionVersion: string;
  contractVersion: string;
  language: string;
  /** Optional source/library revision. */
  sourceHash?: string;

  inputs: Record<string, InputValue>;
  props?: Record<string, InputValue>;

  visible: boolean;
  paneId: string;
  scaleId: string | null;

  /** Presentation overrides keyed by stable output element id. */
  styleOverrides?: Record<string, OutputStyleOverride>;
  outputVisibility?: Record<string, boolean>;
}
```

`outputVisibility` is the canonical per-element hide flag. It is not duplicated
inside the style override.

### 10.2 Do not persist

- `StudyOutput` values or arrays;
- input/props schemas;
- `StudyRun` alerts/warnings/strategy/trades;
- data caches or resolved secondary series;
- context snapshots;
- checkpoints;
- shape snapshots;
- pane/scale projected geometry;
- Compare mode leases or restore state;
- any engine token.

### 10.3 Reload

1. Restore the definition reference/source.
2. Validate `contractVersion` and `definitionVersion`.
3. Restore inputs/props and placement.
4. Recreate the session.
5. Re-resolve data and re-run.
6. Apply persisted style/visibility overrides to matching ids.
7. Report unknown ids and ignore them.

A missing source leaves the instance in an error state; it is not silently
deleted or replaced.

### 10.4 Legacy rejection

A document containing any of the following is rejected with
`schema-unsupported`:

- per-plot `open/high/low/close`;
- `valueShape` or shape inference fields;
- `StudyResult.markers` / `StudyResult.profile` / `StudyResult.levels` /
  `StudyResult.bands` / `StudyResult.drawings`;
- `StudyPlotResult.colors` / `.texts` / `.dashes` / `.bodyColors` /
  `.wickColors` / `.borderColors` as parallel result arrays;
- chart-owned Compare series/cache/`compareRestoreMode`;
- `_injectCompareResults` state;
- input schemas or input values embedded in a stored output.

There is no compatibility reader and no migration that maps old fields onto new
families. The old fields are deleted with the public schema change.

## 11. Validation

Validation runs after the engine emits an output and before any consumer sees
it. It is pure and engine-independent.

### 11.1 Checks

1. `contractVersion` is supported.
2. The host-stamped `instanceId`, `revision.runId`, `revision.sequence`, and
   `revision.dataRevision` match the session/run record.
3. Every element id is non-empty and unique across the whole output, except the
   embedded line ids inside a `DrawingLinefill`, which are local to that linefill.
4. Every value series point has a finite `time`, a finite value or `null`, and
   strictly ascending unique times.
5. Every candle point has finite OHLC, `high >= max(open, close)`,
   `low <= min(open, close)`, and `high >= low`.
6. Every marker has a valid position; `absolute` has a finite `price`.
7. Every bar-aligned point is on the primary timeline, earlier than the run but
   within the chart's history, or within `maxFutureBars` after the last chart
   bar. Anything else is rejected. Without `ValidateOutputOptions.barTimes`, the
   validator requires nominal interval-grid alignment; with `barTimes`, it
   requires exact membership and checks that `barSpace.startTime`/`endTime`
   agree with the stamped indices. Hosts with session gaps must supply
   `barTimes`. Future times must always be integral interval slots.
8. Every fill anchor resolves; both anchors share a pane.
9. Every drawing has the coordinates its family requires; `bar_index` values
   resolve through `barSpace.startIndex`; a linefill's two lines share its pane.
10. Every table has consistent dimensions, cells, and merge regions.
11. Every profile has ascending bins and consistent POC/VAH/VAL.
12. Every trade has a finite time/price and a valid side/kind.
13. Every alert has a finite time and references an existing series or a
    declaration. When the host supplies `declaredAlertIds`, the declaration id
    is resolved; when it does not, a declaration-only alert is accepted on its
    non-empty id. No alert references a non-alertable family.
14. `display` flags and `scale` values are in their allowed sets.
15. No forbidden field is present (input schema, token, pane object, function).
16. Limits are respected.
17. Background runs are ascending, non-overlapping, and half-open; a
    linefill's embedded lines share its pane.

### 11.2 Reject versus normalize

- Missing optional style → use the documented default, not an error.
- Missing required coordinate/id/time → reject the element/run.
- Non-finite number → reject the run; do not coerce to zero.
- `null` value → valid gap.
- Duplicate plot time → reject the run.
- Invalid candle ordering → reject the run; the engine should have omitted it
  with a diagnostic.
- Short optional array → reject; no suffix invention.

The validator may quarantine a single invalid element and keep the rest only if
the host is in a lenient mode. The default contract rejects the run, records a
diagnostic, and keeps the last valid output only with a stale marker.

### 11.3 Deep clone

The validator returns a deep-cloned, structured-cloneable value. No consumer
holds a reference into the engine's context.

## 12. Limits

```ts
interface StudyLimits {
  maxValueSeries?: number;
  maxCandleSeries?: number;
  maxMarkerOutputs?: number;
  maxMarkerPoints?: number;
  maxFills?: number;
  maxBands?: number;
  maxBackgroundRuns?: number;
  maxPriceLines?: number;
  maxDrawings?: number;
  maxLines?: number;
  maxBoxes?: number;
  maxLabels?: number;
  maxLinefills?: number;
  maxPolylines?: number;
  maxTables?: number;
  maxTableCells?: number;
  maxTrades?: number;
  maxProfiles?: number;
  maxAlertsPerRun?: number;
  maxDataRequestsPerRun?: number;
  maxOutputBytes?: number;
  maxComputeMs?: number;
}
```

These are defaults; the host may configure lower limits. Over-limit behavior is
an error/diagnostic, never silent truncation.

| Limit | Default |
| --- | --- |
| Value series per study | 64 |
| Candle/bar series per study | 16 |
| Marker outputs per study | 64 |
| Marker points total | 20,000 |
| Fills per study | 64 |
| Bands per study | 64 |
| Background runs | 4,096 |
| Price lines per study | 64 |
| Lines / boxes / labels / linefills | 500 each |
| Polylines | 100 |
| Tables | 9 |
| Table cells total | 10,000 |
| Drawings total | 3,000 |
| Trades | 20,000 |
| Profiles | 8 |
| Alerts per run | 1,000 |
| Data requests per run | 64 |
| Output payload | 32 MiB |
| Compute time per run | 20 s (host-configurable) |

The host may reject earlier for memory or transport reasons. The error names the
family and the exceeded limit.

## 13. Versioning

### 13.1 Contract version

- `contractVersion` is `atlas.study-output/1`.
- A major version is a breaking boundary.
- A minor version may add optional fields/families; it may not change the
  meaning of an existing field.
- A consumer or worker with a different major version rejects the payload with
  `unsupported-contract`.
- A minor version is forward-compatible only for unknown *optional* fields; a
  consumer must not ignore a required family it does not implement.

### 13.2 Other versions

- **Definition version:** changes inputs, requirements, output shape, or
  calculation semantics.
- **Source hash/revision:** identifies the exact source/library revision.
- **Engine version / runtime version:** diagnostic; stored on the run.
- **Persisted instance contract version:** the version used at write time.

A persisted instance stores the definition version and contract version. A
loader may read a previous major only through an explicit, tested migration; the
default is reject. Output is never persisted, so there is no output migration.

### 13.3 Worker handshake

Before a session starts, the main thread and worker exchange:

- contract version;
- engine language/version;
- limits;
- gateway availability (`series`, `lowerTimeframe`, `footprint`);
- whether the prepared token is serializable (`tokenSerializable`).

A mismatch fails the session; it does not fall back to the main thread with a
different contract.

## 14. Inspection

Inspection is a deterministic, renderer-independent oracle. It has two
explicit inputs because the scene and the run sidecars are different values:

```ts
interface StudyOutputInspection {
  instanceId: string;
  familyCounts: {
    valueSeries: number;
    candleSeries: number;
    markers: number;
    fills: number;
    backgrounds: number;
    priceLines: number;
    bands: number;
    lines: number;
    boxes: number;
    labels: number;
    polylines: number;
    linefills: number;
    tables: number;
    barColors: number;
    trades: number;
    profiles: number;
  };
  ids: string[];
  paneIntents: Record<"study" | "price", number>;
  scaleContributors: number;
}

interface StudyRunInspection extends StudyOutputInspection {
  alerts: number;
  warnings: number;
  diagnostics: number;
  logs: number;
  dataRequests: number;
}

function inspectOutput(output: StudyOutput): StudyOutputInspection;
function inspectRun(run: StudyRun): StudyRunInspection;
```

Inspection does not prove pixels. It proves the core produced the elements. A
separate visual test proves the renderer painted them. `inspectRun` is the only
inspection that sees alert/warning/diagnostic/log sidecars.

`scaleContributors` counts non-empty, visible elements whose declared policy can
contribute: value/candle series with points and a non-`none` scale, absolute or
explicit-price markers with points, axis-labelled price lines, opted-in bands,
and visible profiles with bins.

## 15. Compare as a normal study

Compare is not a chart feature. It is a study instance with a secondary
requirement.

```text
instance: Compare
  definition: secondary symbol input, timeframe = chart
  session:
    prefetch or lazy fetchSeries(symbol, chartTimeframe, range)
    engine aligns to the primary timeline
    engine emits ValueSeriesOutput or CandleSeriesOutput
  host:
    resolves placement (same pane/new scale/new pane)
    applies a scale mode lease for Same %
  consumers:
    same renderer, legend, data window, scale, persistence
```

Rules:

- The engine returns raw prices (or the declared field values). It does not
  normalize them by mutating the output.
- Same % is a **scale projection policy** on the main scale. The scale owns the
  base; the study values remain raw.
- New price scale and new pane are **instance placement** decisions. The output
  does not create a scale or pane.
- Compare does not own `_compareSeries`, a chart cache, or
  `_injectCompareResults()`. The chart resolves its declared data requirement
  through the shared study-data gateway and evaluates the normal native
  calculator.
- Compare does not special-case timeframe alignment in the chart.
- Compare does not synthesize candles from closes.
- Compare's persisted record contains the symbol input and placement only; no
  mode lease or cached values.

Acceptance cases:

- [ ] Compare same-pane renders through the normal value/candle series path.
- [ ] Compare new-scale/new-pane changes placement only; the output is unchanged.
- [ ] Same % changes scale mode only; output values are raw.
- [ ] Removing Compare removes its sources, scale/pane if empty, and no cache.
- [ ] A document with a Compare cache is rejected.

## 16. Invariants

1. Every consumer reads the same validated output; no private path.
2. No consumer infers a family or shape from a value pattern.
3. No consumer reads an engine token or context snapshot for rendering.
4. The renderer owns pixels; the model owns data-space.
5. Legend/data window values are last-point values, not re-computed.
6. Scale contribution is declared and visibility-aware.
7. Pane placement is host-owned; the engine declares intent only.
8. Alerts reference series, not drawings.
9. Persistence stores configuration only.
10. Validation rejects rather than invents.
11. Limits are enforced, not silently truncated.
12. Version mismatch is rejected, not guessed.
13. Compare is a normal study.

## 17. Acceptance cases

- [ ] Ten value plots produce ten legend entries and ten scale sources.
- [ ] Two candle series both contribute high/low; the legend shows both closes.
- [ ] A marker with `display.legend: false` paints but has no legend row.
- [ ] A `null` value shows an empty data-window cell, not zero.
- [ ] A drawing never contributes to autoscale.
- [ ] A band contributes only with an explicit price-scale opt-in.
- [ ] A profile's bins expand the pane's scale range.
- [ ] A `barcolor` recolors main candles but does not create a legend entry.
- [ ] A trade paints on the price pane while the study is on a separate pane.
- [ ] An alert on a drawing is rejected; an alert on a value series fires.
- [ ] Persistence round-trips inputs/placement/styles; output is recomputed.
- [ ] A legacy OHLC document is rejected with `schema-unsupported`.
- [ ] `inspectOutput()` counts every family in a mixed output; `inspectRun()` adds sidecar counts.
- [ ] A contract major mismatch fails the worker handshake.

## 18. Open questions

| Question | Why it matters | Current position |
| --- | --- | --- |
| Should `priceLine` contribute to scale by default? | reference platform hlines often appear on the axis. | Only with `axisLabel` or explicit opt-in. |
| Should markers be alertable? | Some studies use a marker condition as an alert. | No; alert the value series that drives the marker. |
| Should profiles be in the legend? | They are often hidden. | No. |
| Should style overrides be per family or per element? | Element ids are stable; family defaults are simpler. | Per element, with family defaults. |
| Should the validator quarantine an element or reject the run? | Availability vs correctness. | Reject by default; lenient mode is host-specific. |
