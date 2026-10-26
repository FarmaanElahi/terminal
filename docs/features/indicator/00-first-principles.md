# Indicator first principles

**Status:** Superseded boundary  
**Implementation:** Historical contract; use [Study model](../study-model/README.md)  
**Owner:** Chart platform  
**Last updated:** 2026-10-26  
**Depends on:** [Scale](../scale/README.md), [Pane](../pane/README.md)  
**Supersedes and removes:** the optional `StudyPlotResult.open/high/low/close` path and the chart-owned Compare result injection. Neither is migrated.

> **Superseded:** This document established the need for a larger output model,
> but its runtime/return boundary conflates the scripting engine with its return
> value. The canonical engine-independent return model, vocabulary, data
> resolution, streaming contract, and consumer matrix are in
> [Study model](../study-model/README.md). Use this document only as evidence of
> requirements and output families; do not implement its `StudyResult` /
> `StudyPlotResult` shape as the target.

## 1. Purpose

This document defines the runtime contract for every indicator output before
another output family is added.

The contract is deliberately larger than the current implementation. It covers:

- scalar series;
- one or more OHLC products in one study;
- markers, characters, labels, and arrows;
- bar colors and pane backgrounds;
- fills, levels, and bands;
- lines, boxes, polylines, linefills, and tables;
- profiles and strategy trades;
- alert conditions and alert events;
- data requirements, secondary symbols, timeframes, and alignment;
- legend, style, scale, pane, persistence, worker, and failure behavior.

The rule is simple:

> If an indicator can produce it, the runtime contract must describe it,
> validate it, and name its consumer. A renderer must never invent it from
> values or names.

This is the third implementation of indicators. The previous two failed at the
same boundary: the plot was treated as the whole output model, then OHLC,
secondary data, and Compare were added outside that model. This document fixes
the boundary first. Compare is a consumer and a proof case, not the definition
of the contract.

---

## 2. First principles

### 2.1 The runtime is a pure evaluator

The runtime receives inputs and resolved data. It returns declarative outputs.
It does not read chart state, call a datafeed, mutate a pane, create a scale,
subscribe to a symbol, or write pixels.

Data acquisition is a host responsibility. The host plans requirements,
resolves data, and passes a snapshot to the runtime.

### 2.2 The primary chart timeline is the only bar timeline

Every bar-aligned output is aligned to the primary chart bars. A secondary
series is projected onto that timeline by the host with an explicit alignment
policy. A study never returns a differently indexed time series for a
bar-aligned output.

Non-bar-aligned outputs use explicit coordinates:

- drawings use `bar_index` or `bar_time`;
- tables are pane-anchored;
- profiles use price bins;
- trades use a bar time and an execution price.

### 2.3 A channel is scalar

A channel is one finite number or `null` per primary bar.

```
channel value[i] ∈ finite number | null
```

There is no multi-value channel. There is no channel whose values are an OHLC
tuple. Open, high, low, and close are four channels.

Boolean script conditions used by markers, colorers, and alerts are normalized
to numeric `0`/`1` channel values. A boolean is not a second channel value type.

### 2.4 A product groups channels for a consumer

A product is the unit of rendering, legend, style, scale contribution, alerting,
and persistence.

- A scalar product references one channel.
- An OHLC product references four channels by role.
- A colorer product references one channel that carries a per-bar color trigger.
- Multiple products may exist in one study.
- Multiple candle/OHLC products are required because Pine allows multiple
  `plotcandle` and `plotbar` calls.

A product is declared, not inferred. Product IDs are stable and are never
derived from titles, array positions, or the first four values.

### 2.5 Data shape and render type are different

`ohlc` is a data shape. `candle`, `ohlc` (OHLC bars), `line`, and `area` are
render types.

`candle` is not a synonym for OHLC data, and `line` is not a synonym for scalar
data. An OHLC product can be rendered as a candle, OHLC bar, or line. A scalar
product cannot be rendered as a candle.

The existing renderer ID for OHLC bars is `ohlc`; "bar" is a colloquial name,
not a new renderer.

### 2.6 Presentation is declarative and product-level

Colors, widths, dashes, marker shapes, display surfaces, offsets, and z-order
belong to the product schema and the instance's product overrides.

Per-bar colors and text belong to channel or product results. They do not
change the data shape and do not create a new renderer.

### 2.7 Every output family has identity and ownership

Every visible object has:

- an `id` stable within its owning study;
- an owner (study instance);
- a lifecycle (computed each evaluation or persisted configuration);
- a consumer (renderer, legend, scale, alert host, or document store);
- validation rules and limits.

### 2.8 Consumers must not have private exceptions

The renderer, legend, scale, alerts, persistence, and worker all read the same
product and channel model. A special indicator may have special placement or
data requirements, but it may not bypass output validation or inject results
into the chart.

### 2.9 Missing data is explicit

- Missing required channel: definition/output error.
- Missing per-bar value: `null`; the renderer skips that bar.
- Missing secondary data: governed by the requirement's `strict`, `na`, or
  `hold` policy.
- No zero fill.
- No close fallback.
- No first-four inference.
- No implicit interpolation.
- No stale result from a previous evaluation.

### 2.10 Persist configuration, not computed state

Persistence stores the definition identity, inputs, placement, product
visibility/style, and schema version. It does not store channel arrays,
evaluated product results, data caches, or mode leases.

### 2.11 Locked decisions

| Decision | Choice |
| --- | --- |
| Channel value shape | Scalar only; one finite number or null per bar |
| OHLC representation | Four scalar channels plus an explicit OHLC product |
| Product cardinality | Repeatable; one product per renderable candle/line/bar group |
| Product identity | Stable explicit IDs; never inferred from titles or positions |
| Data shape vs renderer | Separate fields and validation |
| Data acquisition | Host broker; runtime is pure |
| Primary timeline | Every bar-aligned output is aligned to primary bars |
| Missing data | Error, null, or explicit hold; never zero/close/first-four fallback |
| Multiple plotcandle calls | Multiple OHLC products |
| Compare | Normal study with secondary requirement; no chart injection |
| Scale/pane | Study instance placement; product overlay only |
| Alerts | Product primary channel; no drawings/colorers |
| Persistence | Configuration only |
| Legacy OHLC arrays | Removed outright; no read/write compatibility |
| Legacy Compare cache/injection | Removed outright; no fallback |
| Backward compatibility | Not provided |

---

## 3. Vocabulary

| Term | Meaning |
| --- | --- |
| **Study definition** | Static, versioned metadata, input schema, data requirements, channel declarations, product declarations, and alert declarations. |
| **Study instance** | A configured study on a chart: definition identity/version, input values, placement, product overrides, visibility. |
| **Requirement** | A declarative request for a primary or secondary data series. |
| **Resolved series** | Host-provided secondary data aligned to the primary timeline, with status and revision. |
| **Channel** | A named scalar series aligned to primary bars. Today this is represented by `StudyPlotResult`. |
| **Product** | A declared grouping of channels plus data shape, render type, style, display, and scale policy. |
| **Product result** | Per-bar presentation data owned by a product, such as candle body/wick/border colors. Values stay in channels. |
| **Overlay** | A fill, level, or band that paints without owning a bar-aligned product series. A background is a colorer product, not a separate overlay family. |
| **Drawing** | A geometric event with coordinates: line, label, box, polyline, or linefill. |
| **Table** | A pane-anchored grid. It is a drawing-family output but is laid out by the renderer, not the time scale. |
| **Profile** | A price-bin distribution with point of control and value area. |
| **Trade** | A strategy execution marker anchored to a price-pane bar. |
| **Alert condition** | A declared condition over a channel or product. |
| **Alert event** | A runtime event emitted when an alert condition fires. |
| **Plan** | The normalized requirements produced for one instance/inputs/chart context. |
| **Data broker** | The host service that owns loading, caching, sharing, alignment, cancellation, and subscriptions for requirements. |
| **Context** | The immutable primary bars and chart metadata for one evaluation. |
| **Display surface** | `pane`, `priceScale`, `legend`, `dataWindow`, or `statusLine`. |
| **Placement** | The study instance's pane/scale binding. |
| **Overlay placement** | A product painting on the main price pane while its study instance lives elsewhere. |

---

## 4. Architecture

```text
Study definition
  + Study instance
        │
        ▼
  Requirement planner          (pure; inputs + chart capabilities)
        │
        ▼
  Data broker / resolver       (host-owned; async, cached, cancellable)
        │
        ▼
  Runtime input snapshot       (immutable, serializable)
        │
        ▼
  Study runtime                (pure; no I/O)
        │
        ▼
  Validator / normalizer       (lengths, finiteness, channels, limits)
        │
        ▼
  Product projector            (schema + channels + product results)
        │
        ├── renderer
        ├── legend / data window
        ├── scale contribution
        ├── alert host
        ├── persistence (configuration only)
        └── worker transport
```

The runtime does not own the product projector. The projector is a pure
projection of the validated result for a consumer. A renderer may choose pixels;
it may not choose data shape, channels, or product identity.

### 4.1 Ownership

| State | Owner |
| --- | --- |
| Definition metadata, input schema, channel/product declarations, alert declarations | Definition registry |
| Instance inputs, placement, product overrides, visibility | Chart / study instance |
| Requirements, data cache, secondary subscriptions, alignment | Host data broker |
| Evaluation output | Study runtime |
| Output validation and normalization | Study engine |
| Product rendering and hit testing | Renderer |
| Legend values and display surfaces | Legend/data-window consumer |
| Scale membership, mode, format, range | Scale / pane contract |
| Alert delivery | Host alert service |
| Persisted study configuration | Document/workspace store |
| Worker lifecycle and limits | Host worker pool |

No table row may be owned by two layers.

---

## 5. Study definition

```ts
interface StudyDefinition {
  id: string;
  version: string;
  contractVersion: string;

  name: string;
  shortName: string;
  category: StudyCategory;

  inputs: readonly StudyInputSchema[];

  requirements: readonly StudyRequirementTemplate[];
  plots: readonly StudyChannelSchema[];
  products: readonly StudyProductSchema[];

  alerts?: readonly StudyAlertSchema[];

  pane: StudyPaneHint;
  scale: StudyScaleHint;
  valueDomain?: StudyValueDomain;
  unit?: string;
  precision?: number | null;

  warmup: number;
  plotWarmup?: Readonly<Record<string, number>>;
  viewportDependency?: StudyViewportDependency;

  /** Present only when suffix recomputation is semantically safe. */
  tailLookback?: (inputs: StudyInputs) => number;

  calculate: StudyCalculator; // native only
}
```

A definition without `tailLookback` is full-window only. A definition with it
may reuse a checkpoint for append/replace, but the incremental result must
equal a full evaluation. Script definitions compile to the same channel/product
schema; `calculate` is native-only.

`plots` is retained as the study-scoped channel declaration list because the
existing engine and script adapters already use that name. Conceptually these
are channels, not renderer instructions. New definitions must not put shape
information or OHLC arrays on a channel declaration.

### 5.1 Channel declaration

```ts
interface StudyChannelSchema {
  id: string;
  title?: string;
  valueDomain?: StudyValueDomain;
  format?: StudyValueFormat;
  precision?: number | null;
  warmup?: number;
}
```

The channel declaration owns data identity and value semantics only. Style,
render type, display surfaces, and alert policy belong to a product.

### 5.2 Product declaration

```ts
type StudyProductShape = "scalar" | "ohlc" | "colorer";

type StudyChannelMap =
  | { value: string }
  | { open: string; high: string; low: string; close: string };

interface StudyProductSchema {
  id: string;
  title: string;
  shape: StudyProductShape;
  channels: StudyChannelMap;

  /** Role used by the legend and default alert operand. */
  primary: string;

  /** Default renderer. Must be legal for `shape`. */
  render: StudyRenderType;
  allowedRenders?: readonly StudyRenderType[];

  style?: StudyProductStyle;
  display?: StudyDisplay;
  overlay?: boolean;

  scaleContribution?: "auto" | "none" | "price";
  valueDomain?: StudyValueDomain;
  format?: StudyValueFormat;
  precision?: number | null;
  unit?: string;

  offset?: number;
  zOrder?: number;
  alertable?: boolean;
  structural?: boolean;

  /** Only for shape `colorer`. */
  colorerTarget?: "main-bars" | "pane-background";

  warmup?: number;
}

type StudyRenderType =
  | "line"
  | "stepline"
  | "histogram"
  | "columns"
  | "area"
  | "ohlc"
  | "candle"
  | "marker"
  | "chars"
  | "bgcolor"
  | "barcolor"
  | "line-breaks"
  | "step-breaks"
  | "step-diamonds"
  | "area-breaks"
  | "cross"
  | "circles";

interface StudyDisplay {
  pane?: boolean;
  priceScale?: boolean;
  legend?: boolean;
  dataWindow?: boolean;
  statusLine?: boolean;
}

interface StudyProductStyle {
  color?: string;
  colorUp?: string;
  colorDown?: string;
  wickUp?: string;
  wickDown?: string;
  borderUp?: string;
  borderDown?: string;
  width?: number;
  dash?: "solid" | "dashed" | "dotted";
  opacity?: number;
  baseline?: number;
  markerShape?: StudyMarkerShape;
  markerLocation?: StudyMarkerLocation;
  size?: number;
  text?: string;
  textColor?: string;
  backgroundColor?: string;
  fillColor?: string;
  fillOpacity?: number;
}

/** Persisted override; omitted fields fall back to the product style. */
type StudyProductStyleOverride = Partial<StudyProductStyle> & {
  render?: StudyRenderType;
  display?: StudyDisplay;
  offset?: number;
};
```

Product rules:

- `id` is unique within the definition and stable across releases.
- `title` is presentation only.
- `primary` must name a channel in `channels`.
- `render` must be legal for `shape`.
- `allowedRenders` narrows instance switching. It never adds a renderer that is
  illegal for the shape.
- `overlay` means "paint on the main price pane." It does not change the
  study instance's persisted placement.
- `display.legend: false` removes the product from the legend without changing
  its render or scale contribution. `display.dataWindow: false` does the same
  for the data window.
- If `display` is absent, scalar/OHLC products default to all surfaces on;
  colorers default to pane-only and no legend/data-window entry; structural
  products default to no pane, scale, or legend extent.
- `structural: true` excludes the product from autoscale and alerts.
- `scaleContribution` defaults to `auto`.
- `alertable` defaults to true only for scalar series products that are visible
  and non-structural. OHLC products default to their primary (close) channel.
  Colorers, `marker`/`chars` renders, and structural products are not alertable
  by default.
- `offset` is presentation, not data. Fills anchored to the product follow the
  same offset. Autoscale uses the shifted visible points.

### 5.3 Product identity and multiple products

A study may declare any number of products subject to host limits. This is
required for:

- multiple `plot` calls (one scalar product each);
- multiple `plotcandle` calls (one OHLC product each);
- multiple `plotbar` calls;
- a candle product plus a line product;
- price plots plus an oscillator in the same study where the script uses
  `force_overlay` or separate pane behavior.

Example:

```ts
plots: [
  { id: "candleA.o" },
  { id: "candleA.h" },
  { id: "candleA.l" },
  { id: "candleA.c" },
  { id: "candleB.o" },
  { id: "candleB.h" },
  { id: "candleB.l" },
  { id: "candleB.c" },
  { id: "signal" },
],
products: [
  {
    id: "candleA",
    title: "Candle A",
    shape: "ohlc",
    channels: { open: "candleA.o", high: "candleA.h", low: "candleA.l", close: "candleA.c" },
    primary: "candleA.c",
    render: "candle",
  },
  {
    id: "candleB",
    title: "Candle B",
    shape: "ohlc",
    channels: { open: "candleB.o", high: "candleB.h", low: "candleB.l", close: "candleB.c" },
    primary: "candleB.c",
    render: "ohlc",
  },
  {
    id: "signal",
    title: "Signal",
    shape: "scalar",
    channels: { value: "signal" },
    primary: "signal",
    render: "line",
  },
]
```

No consumer may infer `candleA` from the first four channels or from the
title. The channels are explicit.

### 5.4 Products are not channels

A channel can be referenced by more than one product, but that is a deliberate
declaration. It is not a way to duplicate data accidentally.

Channel-level presentation arrays (`colors`, `texts`, `shapes`, `sizes`,
`dashes`) are shared by every visible product that references the channel. If
two visible products need different per-bar presentation, they must use
separate channels. Hidden, structural, fill-anchor, and alert references are
unrestricted. OHLC per-bar candle colors are product-level and can differ.

A product can be hidden without hiding its channels, because another product or
an overlay may still reference them.

A channel that is not referenced by any product is data-only. It is never
rendered merely because it exists. A definition warning is appropriate unless
the channel is intentionally retained for a declared alert or future contract.

---

## 6. Runtime input

The runtime input is immutable and serializable.

```ts
interface StudyRuntimeInput {
  bars: readonly Bar[];
  symbol: SymbolInfo;
  timeframe: Timeframe;
  session: SessionInfo;
  visible: VisibleRange;
  inputs: StudyInputs;

  /** Resolved secondary series, keyed by requirement key. */
  series: Readonly<Record<string, ResolvedSeries>>;

  dataRevision: string;

  /** Hint for checkpoint selection; never a substitute for correctness. */
  dataMutation?: "none" | "append" | "replace" | "reset";
}
```

`ResolvedSeries` is aligned to the primary bars. It is never a differently
indexed chart timeline.

```ts
interface ResolvedSeries {
  key: string;
  status: "pending" | "ready" | "partial" | "error";
  symbol: string;
  timeframe: string;

  /** Each present field is exactly `bars.length` long. */
  aligned: Partial<Record<SeriesField, readonly (number | null)[]>>;

  /** Primary index -> secondary bar index; null for a gap. */
  alignedIndices?: readonly (number | null)[];

  /** Optional raw foreign bars for calculations that need their own timeframe. */
  raw?: readonly Bar[];

  revision: string;
}
```

Rules:

- `aligned` values are finite numbers or `null`.
- When present, `alignedIndices` is exactly `bars.length` long and contains a
  secondary index or `null`.
- When present, `raw` is sorted ascending and uses the secondary series'
  timestamps.
- Missing fields are absent, not empty arrays.
- A `pending` series has no usable values.
- An `error` series has no usable values.
- A `partial` series has values but at least one gap caused by resolution.
- `raw` is optional; a runtime that only needs aligned values must not require it.
- The runtime does not call `resolveSymbol`, `getBars`, or `subscribeBars`.
- The runtime does not observe wall-clock updates or subscriptions.
- The runtime does not receive callback functions in worker mode.

### 6.1 Data requirements

```ts
interface StudyRequirementTemplate {
  key: string;
  symbol: string;
  timeframe: Timeframe | "chart";
  fields: readonly SeriesField[];
  lookback: number;

  alignment: {
    mode: "exact" | "asof";
    time: "open" | "close";
    completedOnly: boolean;
    gap: "none" | "forward";
  };

  missing: "strict" | "na" | "hold";

  adjustments?: "raw" | "split" | "dividend";
  session?: "regular" | "extended";
}
```

The requirement planner is a pure function of inputs and chart capabilities.
It runs before compute and may change when the symbol, timeframe, placement, or
an input that controls a requirement changes.

- `exact` requires the secondary bar's selected time to equal the primary bar's
  selected time.
- `asof` selects the latest eligible secondary bar at or before the primary
  bar's selected time.
- `completedOnly` excludes a secondary bar whose close is after the primary
  bar's close. This is the no-look-ahead rule.
- `gap: "forward"` carries the latest resolved value across a gap; `none`
  leaves `null`.
- `missing: "strict"` makes an unresolved required value a study error.
- `missing: "na"` leaves `null`.
- `missing: "hold"` uses the latest previously resolved value.
- There is no `zero` policy.
- The plan requests the union of fields needed by every product render that is
  currently legal. If a render switch needs new fields, the study replans before
  it renders; it does not render an OHLC product with only close available.

### 6.2 Primary data

The primary chart bars are the timeline. A requirement with
`timeframe: "chart"` still resolves through the same contract. The broker may
use the primary snapshot directly; it must not refetch the primary series for
every study.

### 6.3 Historical window and warmup

The broker loads enough history for:

- the primary bars being evaluated;
- the study's warmup;
- the maximum requirement lookback;
- the visible range when the study is viewport-dependent.

A runtime may receive more history than its current output needs. It must not
emit output for bars outside the supplied primary range.

### 6.4 Replanning

Replan when:

- the chart symbol changes;
- the chart timeframe changes;
- an input that controls a requirement changes;
- a product's required fields change because the render type changed;
- the placement changes a data capability;
- the provider resets or invalidates its cache.

Replanning produces a new plan and a new data revision. The old evaluation is
not displayed as if it were current.

---

## 7. Runtime output

```ts
interface StudyResult {
  /** Scalar channels, keyed by channel id. */
  plots: Record<string, StudyPlotResult>;

  /** Product-level per-bar presentation, keyed by product id. */
  products?: Record<string, StudyProductResult>;

  fills?: readonly StudyFillResult[];
  levels?: readonly StudyLevel[];
  bands?: readonly StudyBand[];

  profiles?: readonly StudyProfile[];
  drawings?: readonly StudyDrawing[];
  trades?: readonly StudyTrade[];

  alerts?: readonly StudyAlertEvent[];
  diagnostics?: readonly StudyDiagnostic[];
  logs?: readonly StudyLogEntry[];
}
```

### 7.1 Scalar channel result

```ts
interface StudyPlotResult {
  /** Exactly `bars.length` entries; finite number or null. */
  values: (number | null)[];

  /** Optional per-bar color override for scalar/marker/colorer products. */
  colors?: (string | null)[];

  /** Optional per-bar text for chars and text-bearing markers. */
  texts?: (string | null)[];

  /** Optional per-bar marker shape override (e.g. plotarrow direction). */
  shapes?: (StudyMarkerShape | null)[];

  /** Optional per-bar marker size override (e.g. plotarrow height). */
  sizes?: (number | null)[];

  /** Optional per-bar dash override. */
  dashes?: (readonly number[] | null)[];
}
```

There is no `open`, `high`, `low`, or `close` on `StudyPlotResult`.

For presentation arrays, `null` means "use the product/style default". A
`values[i] = null` means there is no point/segment at that bar. For a colorer,
a null color means "no opinion", as defined in §8.5.

### 7.2 Product result

```ts
interface StudyProductResult {
  /** Synthetic candle body color. */
  bodyColors?: (string | null)[];
  /** Synthetic candle wick color. */
  wickColors?: (string | null)[];
  /** Synthetic candle border color. */
  borderColors?: (string | null)[];
}
```

The product result is presentation only. It never carries prices. If an OHLC
product has no product result, its style defaults apply.

Product result arrays, when present, are exactly `bars.length` long. A `null`
entry means "use the product default for this bar."

### 7.3 Result normalization

Before any consumer sees a result:

1. every channel array is truncated to `bars.length`; a shorter required array
   is rejected rather than padded;
2. `NaN`, `Infinity`, `undefined`, and non-numeric values become `null`;
3. every declared product's required channel is present;
4. every referenced channel is scalar;
5. every product result array has the correct length;
6. every overlay anchor exists and every level/band value is finite;
7. every drawing/table/trade has valid coordinates;
8. every profile has a unique id, finite bins, and a valid pane/overlay;
9. every product-result key names a declared product;
10. limits are enforced;
11. the result is deep-cloned into a stable, serializable value.

Optional presentation arrays are all-or-nothing: absent, or exactly
`bars.length` long. A short optional array is an output error, not a reason to
invent a default for the missing suffix.

Normalization is not a place to invent data. If a required channel is missing,
the product is invalid. If a per-bar value is missing, it remains `null`.

---

## 8. Product shapes and renderers

### 8.1 Shape/render matrix

| Shape | Channels | Legal render types |
| --- | --- | --- |
| `scalar` | `value` | `line`, `stepline`, `area`, `histogram`, `columns`, `cross`, `circles`, `marker`, `chars`, `line-breaks`, `step-breaks`, `step-diamonds`, `area-breaks` |
| `ohlc` | `open`, `high`, `low`, `close` | `candle`, `ohlc`, `line`, `stepline`, `area`, `columns`, `line-breaks`, `area-breaks` |
| `colorer` | `value` | `barcolor`, `bgcolor` |

`render` is a renderer ID, not a data shape. The same OHLC product can be
switched between candle, OHLC bars, and line without changing its channels.

A render type that is not in the legal set is an output error. The system does
not silently fall back to `line`.

### 8.2 OHLC products

An OHLC product is valid when:

- all four channel IDs exist;
- all four channels resolve to scalar arrays;
- every channel array is `bars.length` long;
- each per-bar tuple is finite or skipped.

Per bar:

```text
if any of open/high/low/close is null:
    skip this bar
else:
    require high >= max(open, close)
    require low  <= min(open, close)
    require high >= low
    draw the bar
```

An inconsistent bar is skipped and produces a diagnostic. In strict mode it is
a product error. The renderer never repairs a bar with `max`, `min`, `close`, or
zero.

Multiple OHLC products are independent. Each has its own channels, render,
style, legend entry, and scale contribution.

### 8.3 Scalar products

A scalar product has one channel. Its primary value is the channel value.
Per-bar colors, text, and dashes are optional presentation overrides.

A scalar product is also the basis for:

- `plot` line/area/histogram/columns;
- `plotshape`/`plotchar`/`plotarrow` marker and character rendering;
- `plot` with `trackprice`, which additionally emits a level overlay.

### 8.4 Markers and characters

Markers are bar-aligned scalar products with a marker/char render type.

Marker metadata belongs to the product:

- `markerShape`;
- `markerLocation`: `above_bar`, `below_bar`, `top`, `bottom`, `absolute`;
- `size`;
- `textColor`;
- `backgroundColor`.

Per-bar text is `StudyPlotResult.texts`. Per-bar color is
`StudyPlotResult.colors`. Per-bar shape and size overrides are
`StudyPlotResult.shapes` and `StudyPlotResult.sizes`.

`plotarrow` emits a per-bar arrow shape (up/down) and a per-bar size; it is not
forced into a static marker shape. A `null` shape/size uses the product default.

A marker with `location: "absolute"` uses its channel value as a price and
contributes to the price scale. A relative marker does not contribute to the
scale unless explicitly marked `scaleContribution: "price"`.

`label.new` is not a marker. It is a drawing.

### 8.5 Colorers

A colorer product is a bar-aligned scalar trigger plus per-bar colors.

- `colorerTarget: "main-bars"` recolors the main chart candles. This is Pine
  `barcolor`.
- `colorerTarget: "pane-background"` paints per-bar pane backgrounds. This is
  Pine `bgcolor`.

Colorers do not contribute to autoscale and are never alert operands.

A colorer paints at bar `i` when `colors[i]` is non-null. If `colors` is absent,
a non-null, non-zero `values[i]` activates the product's style color. A `null`
color means "no opinion"; it does not erase a lower colorer. For a
pane-background colorer, null means "no background on this bar."

When multiple main-bar colorers overlap, the renderer applies product `zOrder`
and then definition order. This precedence rule must be tested.

### 8.6 Offsets and show-last

`offset` shifts a product's rendered position by a number of bars.

- It is presentation, not data.
- It applies to the product's primary channel and to any channel rendered by
  that product.
- Fills anchored to a product's channels follow the same offset.
- Scale contribution uses the shifted visible values.
- Alert values use the unshifted channel values; the alert UI may report the
  shifted bar position separately.
- `show_last` is expressed as `null` values outside the window, not by
  changing the array length.

---

## 9. Output families

Every family has an owner, an alignment model, a lifecycle, and a consumer.

| Family | Data model | Bar-aligned | Contributes to scale | Persisted form |
| --- | --- | --- | --- | --- |
| Scalar product | One channel | Yes | Product policy | Product config |
| OHLC product | Four channels | Yes | Product policy | Product config |
| Colorer product | One trigger channel + colors | Yes | No | Product config |
| Fill | Two product/channel/level anchors + per-bar color/gradient | Yes | No | Declaration only |
| Level | Constant price | No | Optional price contribution | Declaration only |
| Band | Constant upper/lower | No | Optional price contribution | Declaration only |
| Drawing | Coordinates (`bar_index`/`bar_time`) | No | No | None |
| Table | Pane-anchored cells | No | No | None |
| Profile | Price bins, POC, value area | No | Price bins | None |
| Trade | Bar time + price | No | No | None |
| Alert condition | Channel/product reference | Yes | No | Alert config |
| Alert event | Trigger + bar + message | Yes | No | Event log |
| Log | Message + optional bar | No | No | Event log |
| Diagnostic | Scope + code + message | No | No | None |

```ts
interface StudySeriesAnchor {
  productId: string;
  channelId: string;
}

type StudyFillAnchor = StudySeriesAnchor | { levelId: string };

interface StudyFillResult {
  id: string;
  from: StudyFillAnchor;
  to: StudyFillAnchor;
  color?: string;
  opacity?: number;
  aboveColor?: string;
  belowColor?: string;
  colors?: (string | null)[];
  gradient?: (StudyFillGradient | null)[];
  fillgaps?: boolean;
  overlay?: boolean;
  zOrder?: number;
  showLast?: number;
  fillToIntersection?: boolean;
}
```

### 9.1 Fills

Rules:

- `from` and `to` identify a product/channel or a declared level explicitly.
  No plot-index or array-position inference is allowed.
- The anchor product owns the offset and visibility used by the fill. A hidden
  or structural product can still exist as a fill anchor.
- A level anchor uses the level's declared value; it has no product offset.
  Dynamic horizontal levels are scalar products, not levels.
- Per-bar colors and gradients are exactly `bars.length` long.
- A `null` anchor means no fill for that bar unless `fillgaps` is true.
- All anchors of a fill must resolve to the same paint pane. Mixing an
  overlaid anchor with a study-pane anchor is an output error; the renderer
  does not guess.
- A fill does not create a legend row or an alert operand.
- A fill does not contribute to autoscale.

### 9.2 Levels and bands

```ts
interface StudyLevel {
  id: string;
  value: number;
  label?: string;
  color?: string;
  dash?: "solid" | "dashed" | "dotted";
  width?: number;
  priceAxisLabel?: boolean;
  overlay?: boolean;
  zOrder?: number;
  scaleContribution?: "none" | "price";
}

interface StudyBand {
  id: string;
  upper: number;
  lower: number;
  fillColor?: string;
  lineColor?: string;
  width?: number;
  opacity?: number;
  label?: string;
  source?: StudySeriesAnchor;
  fillWhen?: "above" | "below";
  overlay?: boolean;
  zOrder?: number;
  scaleContribution?: "none" | "price";
}
```

Levels and bands are static overlays with stable IDs. A level may opt into the
price scale; a band may contribute its upper/lower values when it represents a
price range.

They are not series and never produce per-bar values. A dynamic horizontal line
is a scalar product, not a level. A band's optional `source` clipping reference
is an explicit product/channel anchor, not a title or plot-index inference.

### 9.3 Drawings

```ts
type StudyXLoc = "bar_index" | "bar_time";

interface StudyDrawingBase {
  id: string;
  zOrder?: number;
  paneId?: string;
  overlay?: boolean;
  xloc?: StudyXLoc; // required when the drawing has x coordinates
}
```

Every horizontal coordinate in a drawing must carry or inherit an explicit
`xloc`.

- `line`: x1/y1, x2/y2, extend, style, width, arrows.
- `label`: x, y, yloc, text, style, colors, font, tooltip.
- `box`: left/top/right/bottom, fill/border, text, alignment, extension.
- `polyline`: points with `{ xloc, x, price }`, closed/curved, fill/stroke.
- `linefill`: two line drawings plus fill color/opacity.
- `table`: pane position, rows, columns, cells, merges, frame/border, text.

Rules:

- Drawings are recomputed every evaluation. They are not persisted as user
  drawings.
- Drawings do not contribute to autoscale or alerts.
- Drawings use stable IDs within one evaluation for reconciliation and hit
  testing.
- A drawing limit is enforced per study.
- A missing optional field uses the renderer's documented default. A missing
  required coordinate is an output error.

### 9.4 Tables

Tables are pane-anchored, cell-based outputs. They are not time-series data.

- The table's `id` is stable within the evaluation.
- Cells are addressed by row/column.
- Merged cells are explicit.
- Text and colors are explicit.
- A table does not contribute to the scale.
- A table does not create an alert.
- Table layout is a renderer concern; the runtime supplies cells and anchors.

### 9.5 Profiles

A profile is a price-bin distribution.

```ts
interface StudyProfile {
  id: string;
  paneId?: string;
  overlay?: boolean;
  side?: "left" | "right";
  width?: number;
  visible?: boolean;
  zOrder?: number;
  bins: readonly { price: number; volume: number }[];
  pointOfControl: number | null;
  valueAreaHigh: number | null;
  valueAreaLow: number | null;
}
```

A study may return multiple profiles. Each profile owns its bins and value
area. It is not a scalar product and does not use a synthetic OHLC channel. The
profile renderer owns bin layout, horizontal scaling, and pane placement. Each
profile's bins contribute price extent to its scale.

### 9.6 Trades

```ts
interface StudyTrade {
  time: number;
  price: number;
  side: "buy" | "sell";
  kind: "entry" | "exit";
  label?: string;
  qty?: number;
  tradeId?: string;
}
```

Trades are strategy execution annotations. They always paint on the price pane,
whatever pane the study uses. They do not create a product, legend row, scale
contribution, or alert operand.

### 9.7 Alerts

Alert declarations are study-scoped. Runtime alert events reference a product
and its primary channel.

```ts
interface StudyAlertSchema {
  id: string;
  title: string;
  productId: string;
  channelId?: string;
  condition: "cross" | "greater" | "less" | "equal" | "any";
  operand?: number;
  message?: string;
}

interface StudyAlertEvent {
  alertId: string;
  barIndex: number;
  time: number;
  value: number | null;
  message?: string;
}
```

Rules:

- The default alert channel is the product's `primary` channel.
- OHLC products alert on `close` unless `channelId` explicitly names another
  scalar channel.
- Colorers, fills, levels, bands, drawings, tables, profiles, and trades are
  never alert operands.
- A `null` value does not fire an alert.
- The runtime emits alert events; the host owns delivery, deduplication, and
  permissions.
- Alert evaluation uses unshifted channel values.

### 9.8 Logs

```ts
interface StudyLogEntry {
  level: "info" | "warning" | "error";
  message: string;
  barIndex?: number;
  time?: number;
}
```

Logs are user-visible study messages. They are not plots, alerts, diagnostics,
or drawings. The host owns the log surface and retention. Logs do not affect
the chart, scale, legend, or persistence.

### 9.9 Diagnostics and status

```ts
type StudyDiagnosticScope =
  | "study"
  | "product"
  | "channel"
  | "requirement"
  | "overlay"
  | "drawing"
  | "table"
  | "profile"
  | "trade";

interface StudyDiagnostic {
  scope: StudyDiagnosticScope;
  id?: string;
  severity: "info" | "warning" | "error";
  code: string;
  message: string;
}

type StudyStatus = "pending" | "ready" | "partial" | "error";
```

A study evaluation has one status:

- `pending`: requirements are unresolved; no current result is shown;
- `ready`: all required data and outputs are valid;
- `partial`: some optional requirement/output is missing, with a diagnostic;
- `error`: the study or a required product is invalid; the last result is not
  presented as current.

Errors never leave the chart with a silently stale or fabricated output.

---

## 10. Data lifecycle and Compare

### 10.1 Standard lifecycle

```text
configure
  → plan requirements
  → resolve/align
  → compute
  → validate/normalize
  → publish
  → update (append/replace/replan)
  → dispose
```

### 10.2 Real-time updates

The host owns subscriptions.

- A primary append produces a new primary snapshot.
- A secondary append updates the resolved series and the data revision.
- The runtime is re-evaluated with a complete snapshot or with a checkpoint
  whose contract guarantees the same result as a full evaluation.
- A correction/replacement invalidates from the dirty bar.
- The runtime never owns a subscription or a cache.

Execution cadence:

- **Historical:** one evaluation over the supplied window.
- **Append:** compute the new bar, reusing a checkpoint only when the definition
  declares `tailLookback` and the runtime declares checkpoint safety.
- **Correction:** recompute the dirty bar and its dependent suffix, or run a
  full evaluation. Never keep a suffix derived from replaced data.
- **Replay:** evaluate with the snapshot visible at the replay cursor. Future
  bars and future secondary values are absent, not hidden.
- **Alerts:** evaluate at the same cursor as the chart; no look-ahead and no
  duplicate event from a re-evaluated historical bar unless the host explicitly
  requests replay alerts.

### 10.3 Timeframe changes

A timeframe change invalidates:

- the requirement plan;
- the resolved secondary values;
- alignment indices;
- the runtime checkpoint;
- the evaluation cache entry.

The study is re-planned and re-evaluated. Old Compare data is not reused with a
new timeframe. The chart does not preserve a stale line while the new data
loads; it shows a pending state.

### 10.4 Compare as a normal study

Compare is a study with a secondary requirement.

```ts
requirements: [
  {
    key: "compare",
    symbol: "<symbol input>",
    timeframe: "chart",
    fields: ["open", "high", "low", "close"],
    lookback: 0,
    alignment: {
      mode: "asof",
      time: "close",
      completedOnly: true,
      gap: "forward",
    },
    missing: "na",
  },
]
```

Compare declares one of:

- a scalar product using the resolved `close` channel, rendered as `line`;
- an OHLC product using all four channels, rendered as `line`, `candle`, or
  `ohlc` (OHLC bars).

Compare does not request or require a volume channel. OHLC is sufficient. A
scalar-only Compare line may request only `close`; the example requests all four
because the product can switch between line, candle, and OHLC bars.

The product is explicit; the chart never injects or rewrites its values.

The three Compare placements remain placement policies:

- **Same %** — main pane/main scale, percent mode lease;
- **New price scale** — main pane, new visible scale;
- **New pane** — new pane and scale.

Same-% normalization is a scale projection policy over raw product values. It
is not a chart-side result mutation and not a second data path. The scale source
adapter owns the projection base; the runtime values remain raw prices.

Compare must not:

- own `_compareSeries` or a chart cache;
- inject results with `_injectCompareResults()`;
- special-case timeframe alignment in the chart;
- use a private second datafeed path;
- synthesize candle data from closes.

### 10.5 Secondary data sharing

The data broker deduplicates canonical requests across studies:

- provider/source;
- normalized symbol;
- canonical timeframe;
- fields;
- adjustments/session;
- alignment metadata.

Two studies requesting the same SPY/1D/close share loading and subscription.
Reference counting releases the request when no study needs it.

### 10.6 Missing secondary data

- `strict`: `pending` while the request is in flight; `error` if resolution
  fails. There is no synthetic output and no stale result presented as current.
- `na`: the aligned value is `null`; products skip those bars.
- `hold`: the last resolved value is carried forward only where the requirement
  explicitly permits it.
- No zero.
- No close fallback.
- No "last known" fallback unless `hold` was declared.

---

## 11. Consumers

### 11.1 Validation

Validation runs after compute and before projection.

Checks:

1. definition/product IDs are unique;
2. every product channel exists and is scalar;
3. every channel array length matches `bars.length`;
4. every value is finite or `null`;
5. OHLC bars are ordered and complete;
6. every fill anchor names an existing product/channel or level;
7. every overlay/drawing coordinate is finite;
8. every product result array length matches `bars.length`;
9. every render is legal for its shape;
10. limits are respected.

A missing required channel is a hard error. A missing per-bar value is not an
error.

### 11.2 Renderer

The renderer reads:

- product schema (shape, channels, render, style, display, overlay, offset);
- channel results (values, colors, texts, dashes);
- product result (candle colors);
- overlays/drawings/tables/profiles/trades.

The renderer never:

- infers OHLC from values;
- infers a product from a title;
- uses `open/high/low/close` fields on a plot;
- selects a renderer from a channel title;
- falls back to zero/close for missing values;
- mutates the result.

### 11.3 Legend and data window

- A study has one legend block.
- Each product with `display.legend` contributes an entry.
- The entry's primary value is the product's primary channel.
- An OHLC entry shows the close in the compact legend; full OHLC values are
  available in the data window.
- `null` displays as an empty/placeholder value, never as zero.
- Per-bar color at the latest bar is the legend swatch when available.
- Hiding a product from the pane does not necessarily hide its legend value;
  display surfaces are independent.

### 11.4 Style

- Style defaults are declared on the product.
- Instance overrides are keyed by product ID.
- A style override may include render type, colors, width, dash, opacity,
  display, marker shape/location, size, text/background, and offset.
- A render override must be legal for the product's shape.
- Unknown product IDs in persisted overrides are reported and ignored.
- Style overrides never alter data or channel identity.
- Color values may be theme tokens or resolved colors. Token resolution is a
  presentation concern; it never selects a product or data shape.
- Study-level output settings (`precision`, `labelsOnPriceScale`,
  `valuesInStatusLine`, `inputsInStatusLine`) are instance configuration. They
  affect presentation only and never change channels or products.

### 11.5 Scale contribution

Scale contribution is product-aware and follows the rendered geometry:

| Product state | Contribution |
| --- | --- |
| Scalar line/area/histogram/columns | Channel values |
| Scalar marker, relative location | None |
| Scalar marker, absolute location | Channel value |
| OHLC rendered as candle/OHLC bar | High and low |
| OHLC rendered as line/area/columns | Close (or the named primary channel) |
| Colorer | None |
| Structural | None |
| Hidden from pane and priceScale | None |
| Overlay product | Main pane/main scale contribution |
| Level/band | Only when explicitly opted in |
| Drawing/table/trade/profile | None, except profile bins |

The scale owns mode, format, range, and projection. A product may declare
`valueDomain` for validation, but it does not set scale mode.

### 11.6 Pane and placement

- A study instance has one default `{ paneId, scaleId | null }` binding.
- A product paints in the study pane by default.
- `overlay: true` gives the product a derived binding to the main pane's main
  scale. It is an additional scale source, not a new scale. The study
  instance's persisted binding is unchanged.
- Effective binding is:
  `product.overlay ? main pane/main scale : instance binding`.
- A product cannot create a pane or a scale.
- Compare's new-scale/new-pane modes are study-instance placement changes, not
  product-level pane creation.
- Volume's hidden-overlay and visible-pane variants are placement/scale
  policies; its values are still products and channels under this contract.
- Moving a study follows the pane/scale lifecycle and cleanup rules.

### 11.7 Alerts

- Only products marked alertable, or channels explicitly opted into an alert
  declaration, can fire.
- The default operand is the primary channel.
- OHLC defaults to close.
- Drawings, tables, colorers, fills, levels, bands, profiles, and trades are
  excluded.
- Alert events are emitted after validation.
- The host owns delivery and rate limits.

### 11.8 Persistence

Persist:

```ts
interface PersistedStudyInstance {
  id: string;
  type: string;
  definitionVersion: string;
  contractVersion: string;
  inputs: StudyInputs;
  visible: boolean;
  paneId: string;
  scaleId: string | null;
  productStyles: Record<string, StudyProductStyleOverride>;
  productVisibility: Record<string, boolean>;
}
```

`productVisibility` is the canonical per-product hide flag. It is not duplicated
inside the style override.

Do not persist:

- channel arrays;
- product results;
- resolved secondary data;
- alignment indices;
- mode leases;
- evaluated legends;
- worker checkpoints as authoritative state;
- chart-owned Compare caches.

Removal policy:

- there is no legacy reader, converter, synthesizer, or compatibility shim;
- a document containing legacy optional OHLC arrays, `valueShape`, chart-owned
  Compare state, or per-plot `StudyPlotResult` OHLC fields is rejected with a
  typed `schema-unsupported` error;
- no old field is mapped onto a product or channel;
- no migrated document is written back because no legacy document is accepted;
- the old definition fields are deleted from the public schema at the same time
  the new product schema lands.

Deletion map (implementation checklist, not compatibility):

| Legacy field/path | Action |
| --- | --- |
| `StudyPlotResult.open/high/low/close` | Delete from the type and runtime |
| `StudyPlotResult.bodyColors/wickColors/borderColors` | Move to `StudyProductResult`; delete from channel result |
| `StudyPlotSchema.valueShape` | Delete; use product `shape` |
| `StudyPlotSchema.type` for OHLC/candle | Delete from channel schema; use product `render` |
| `StudyPlotSchema.open/high/low/close` | Delete; create four channels and a product |
| `StudyPlotSchema.switchable` | Delete; use `product.allowedRenders` |
| `StudyPlotSchema.fillTo` / `fillColor` | Delete; use fill overlay anchor |
| `StudyPlotSchema.overlay` | Delete; use `product.overlay` |
| `StudyPlotSchema.markerShape/location/size` | Delete from channel schema; use product style |
| `StudyPlotSchema.display` | Delete from channel schema; use product display |
| `StudyPlotSchema.alertable` | Delete; use product alertable |
| `StudyPlotSchema.scaleContribution` | Delete; use product scale contribution |
| `StudyPlotSchema.structural` / `outputKind` | Delete; use product structural/alertable |
| `StudyPlotSchema.aligned` | Delete; use profile/drawing output |
| `StudyResult.markers` | Delete; use marker products |
| `StudyResult.profile` | Delete; use `profiles[]` |
| `StudyFillSchema.from/to` strings | Delete; use anchors |
| `StudyEvaluation.trades` | Delete; use `StudyResult.trades` |
| `StudyInstance.compareRestoreMode` | Delete; mode lease is runtime-only |
| `_compareSeries` / `_injectCompareResults()` | Delete from chart |
| `toOhlcBars` zero-fill path | Delete from Pine adapter |

### 11.9 Worker

The worker receives a serializable request:

```ts
interface StudyWorkerRequest {
  contractVersion: string;
  definitionId: string;
  definitionVersion: string;
  definitionHash: string;
  inputs: StudyInputs;
  context: StudyRuntimeInput;
  limits: StudyRuntimeLimits;
}
```

The worker returns:

```ts
interface StudyWorkerResponse {
  contractVersion: string;
  result: StudyResult;
  diagnostics: StudyDiagnostic[];
  meta: {
    runtime: string;
    version: string;
    durationMs: number;
    peakMemory?: number;
  };
}
```

Rules:

- no functions, DOM, storage, network, or chart objects cross the boundary;
- the worker has no subscriptions and owns no cache;
- cancellation and timeout are explicit;
- output limits are enforced in both worker and host;
- a checkpoint is opaque, versioned, serializable, and optional;
- a checkpoint must reproduce the full-evaluation result;
- the host validates the response again before rendering.

### 11.10 Versioning

- `contractVersion` is independent of a study's `version`.
- A major contract version is a breaking boundary; a worker or document with a
  different major version is rejected with a typed compatibility error.
- A minor contract version may add optional fields, output families, or
  diagnostics, but may not change the meaning of existing fields.
- A definition version identifies a change to inputs, requirements, channels,
  products, or calculation semantics.
- Persisted instances store both the definition version and the contract
  version they were created against.
- Migration is explicit and versioned. A loader may read the previous major
  schema, but new writes use the current schema.
- Golden fixtures and worker fixtures are kept per contract version.

---

## 12. Reference systems and research evidence

| System | Core model | What we take | What we reject |
| --- | --- | --- | --- |
| reference platform | Plot metadata plus grouped OHLC records, host datafeed, built-in studies | Explicit OHLC grouping, host symbol resolution, Compare as a study | Plot-index/first-four inference, chart-side injection, unobservable server internals |
| reference model | Renderer-neutral `SeriesSpec` union plus overlays/drawings/trades | Multiple candle series, drawing families, worker request/response | Zero-filled OHLC, native path without a general secondary resolver, bundling data and presentation |
| legacy platform | Output map plus separate Compare plugin and aligned/raw data | Raw/aligned data split, multiple display types, output family inventory | Plugin-owned chart data/scales, key-only schema |
| Atlas current | Scalar plots plus optional OHLC arrays plus chart Compare cache | Existing renderers and scale/pane contracts | Optional OHLC arrays, shape inference, `_injectCompareResults()` |

### 12.1 reference platform / Charting Library

Observed from the public Advanced Charts API, the local Charting Library
runtime, and captured shipped bundles:

- plot styles include `line`, `histogram`, `cross`, `area`, `columns`,
  `circles`, `line_with_breaks`, `area_with_breaks`, `step_line`,
  `step_line_with_breaks`, and `step_line_with_diamonds`;
- study placement supports `new-left`, `new-right`, `no-scale`, and
  `as-series`;
- OHLC outputs are a group of four plot records with explicit roles, not a
  single multi-value plot;
- Compare is a built-in study/source, not a chart-side value rewrite;
- a live runtime probe after Compare insertion and timeframe changes observed
  `resolveSymbol`, `getBars`, and `subscribeBars` going through the configured
  host datafeed;
- the live server-side study/data path is not directly inspectable. Claims about
  its internal storage are therefore not evidence.

Adopted:

- explicit OHLC role grouping;
- separate data shape and render style;
- host-resolved symbol/timeframe requirements;
- Compare as a normal study;
- full output families including drawings, tables, trades, and alerts.

Rejected:

- plot-index and first-four-value inference;
- a single global OHLC channel set;
- hidden chart-side data injection;
- any reliance on unobservable server internals.

### 12.2 reference model

Observed from the local reference model source:

- `IndicatorModel` is a renderer-neutral aggregate of `series`, `fills`,
  `backgrounds`, `priceLines`, drawing families, `barColors`, and `trades`;
- `SeriesSpec` is a union of line-like series, candle/bar series, and marker
  series;
- `CandleSeries.bars` is an OHLCV array and multiple candle series are allowed;
- `barColors` is a separate per-bar recolor channel, not a candle series;
- script secondary data uses `fetchSeries` and worker request/response;
- native indicators do not have a general secondary-data resolver;
- `toOhlcBars` uses zero fallbacks for missing tuple components. That behavior
  must not be copied.

Adopted:

- first-class multiple candle products;
- explicit marker/colorer/drawing families;
- per-bar presentation arrays;
- worker transport as a request/response protocol.

Rejected:

- zero-filling missing OHLC values;
- a native indicator model without a general secondary-data resolver;
- bundling data and presentation into one series object without a separate
  resolved-data contract.

### 12.3 legacy platform

Observed from the captured bundle:

- outputs are keyed by output ID and carry a `type`, colors, width, display
  metadata, and offsets;
- renderer switches include `line`, `stepline`, `histogram`, `columns`, `fill`,
  `area`, `ohlc`, `marker`, `hline`, `band`, `bgcolor`, `barcolor`, `candle`,
  `box`, `chars`, `table`, and `label`;
- OHLC/candle outputs use per-result component keys such as `${id}_open` and
  `${id}_close`;
- resolved data distinguishes raw and aligned values and carries aligned
  indices;
- Compare is a separate plugin that owns its entries, alignment, scales,
  realtime updates, display types, and OHLC/HLC variants;
- Compare supports line, candle, bar, HLC, and related display modes.

Adopted:

- aligned/raw data distinction;
- explicit result rows with component roles;
- multiple display types over the same data family;
- compare as a data lifecycle problem, not a rendering trick.

Rejected:

- a separate Compare plugin owning chart data and scales;
- output IDs/keys as the only schema;
- hidden per-plugin scale and cache ownership.

### 12.4 “Equella”

No relevant charting library or indicator runtime artifact was found for the
name “Equella.” The public EQUELLA project is a learning-content repository, not
a charting runtime. It is not used as evidence. If this referred to a specific
product or a different spelling, it needs a concrete artifact before it can
influence the contract.

### 12.5 Other systems

Lightweight charting libraries and generic chart libraries consistently
separate:

- data series;
- markers/annotations;
- price lines/levels;
- drawings;
- panes/scales.

This confirms the family split above. Their APIs are not a substitute for a
study runtime contract because they do not model multi-output indicators,
secondary data requirements, or study persistence.

### 12.6 Evidence inventory

- Reference model source: `src/core/model/indicator.ts`, `series.ts`, `scene.ts`,
  `drawings.ts`, `trades.ts`.
- Reference model Pine bridge: `reference-pine/src/pinets/toScene.ts`.
- Reference model worker/data path: `reference-pine/src/pinets-worker/protocol.ts`,
  `reference-pine/src/pinets/runtime.ts`.
- Legacy platform captured bundle: `legacy-platform_js/legacy-platform-charts.pretty.js`.
- Reference platform public Advanced Charts documentation:
  <#reference-documentation>.
- Reference platform Pine reference (plot, plotcandle, plotbar, plotshape, plotchar,
  plotarrow, bgcolor, barcolor, fill, hline, drawings, tables, alerts):
  <#reference-documentation>.
- Reference platform captured live bundles under
  `.parity-evidence/reference-platform/2026-10-24-live/js/`.
- Reference platform Charting Library runtime probe: Compare insertion, timeframe
  change, `resolveSymbol`, `getBars`, `subscribeBars`.
- No charting-runtime artifact was available for “Equella.”

---

## 13. Invariants

These are test names, not aspirations.

1. A channel has exactly one finite number or `null` per primary bar.
2. `StudyPlotResult` has no OHLC fields.
3. Every product has a stable ID and an explicit shape.
4. Every OHLC product names four explicit channel IDs.
5. Multiple OHLC products in one study are independent.
6. Missing channels are errors; missing per-bar values are skips.
7. No zero, close, first-four, title, or name fallback exists.
8. Data shape and render type are validated separately.
9. Secondary data is host-resolved and primary-timeline aligned.
10. Runtime evaluation is pure and deterministic.
11. The runtime never fetches, subscribes, or mutates the chart.
12. A product's scale contribution follows its rendered geometry.
13. Colorers, drawings, tables, profiles, and trades do not contribute to
    autoscale.
14. A product cannot create or own a pane or scale.
15. Compare uses the same requirement, output, placement, and scale contracts as
    any other study.
16. A study instance persists configuration, not computed output.
17. Worker requests and responses are serializable.
18. Every output family has a consumer and an acceptance case.
19. Invalid output is visible as an error, never as fabricated data.
20. There is no legacy output path, converter, or compatibility shim. Old
    documents are rejected with a typed error; they are not migrated.

---

## 14. Acceptance matrix

Implementation is not complete until every row has a test.

### 14.1 Channels and scalar products

| ID | Case | Expected |
| --- | --- | --- |
| C1 | Scalar line values | One value per bar; null gaps preserved |
| C2 | Non-finite input | Normalized to null; no NaN/Infinity reaches renderer |
| C3 | Array shorter/longer than bars | Normalized or rejected by contract; never silently misindexed |
| C4 | Per-bar color and dash | Applied to the scalar product |
| C5 | Scalar product hidden from pane | Removed from render and autoscale; legend policy still applies |

### 14.2 OHLC products

| ID | Case | Expected |
| --- | --- | --- |
| P1 | One OHLC product | Candle renders from four explicit channels |
| P2 | One OHLC product as OHLC bars | Same channels, `ohlc` renderer |
| P3 | One OHLC product as line | Close channel renders; no candle inference |
| P4 | Multiple OHLC products | Both render independently with separate IDs |
| P5 | Missing `high` channel | Product error; no candle drawn |
| P6 | Null `high` on one bar | That candle skipped; other bars render |
| P7 | Inconsistent OHLC bar | Skipped with diagnostic; no repair |
| P8 | OHLC product plus scalar signal | Both products render; channels do not collide |
| P9 | Product result body/wick/border colors | Applied per bar; null uses product default |
| P10 | Render switch to illegal type | Output error; no line fallback |
| P11 | Product ID persisted | Style/visibility restore against same product |

### 14.3 Markers, colorers, overlays, drawings

| ID | Case | Expected |
| --- | --- | --- |
| M1 | Relative marker | Bar-relative placement; no scale contribution |
| M2 | Absolute marker | Price placement; price-scale contribution |
| M3 | Character text and marker shape/size | Per-bar text rendered; per-bar shape/size override; null uses product default |
| M4 | `barcolor` | Main bars recolored per bar; null means no opinion |
| M5 | `bgcolor` | Pane background per bar; no scale contribution |
| M6 | Overlapping colorers | z-order/definition order deterministic |
| M7 | Fill between channel/level anchors | Per-bar fill; null gap policy explicit; missing anchor is an error |
| M8 | Level/band | Static overlay; optional scale contribution |
| M9 | Line/label/box drawing | Coordinates and z-order honored |
| M10 | Polyline/linefill | Points/anchors explicit; fill/stroke correct |
| M11 | Table | Cells/merges/anchors correct; no scale contribution |
| M12 | Drawing with missing coordinate | Output error, not a default coordinate |
| M13 | Timeframe change | Bar-index drawings shift according to contract; time drawings stay anchored |
| O1 | Multiple profiles | Each profile has an id, bins, POC/VA, and independent pane placement |
| O2 | Strategy trades | Entries/exits paint on the price pane; no scale contribution |
| O3 | Logs and diagnostics | Logs reach the host log surface; diagnostics drive study error state |
| O4 | Level/band scale opt-in | Only opted-in price levels/bands affect autoscale |

### 14.4 Data and lifecycle

| ID | Case | Expected |
| --- | --- | --- |
| D1 | Secondary same timeframe | Exact alignment |
| D2 | Secondary higher timeframe | As-of alignment; no look-ahead |
| D3 | `completedOnly` | Unclosed secondary bar excluded |
| D4 | Missing secondary + `na` | Null values; no zero fill |
| D5 | Missing secondary + `strict` | Study error/pending; no stale result |
| D6 | Missing secondary + `hold` | Explicit carry only |
| D7 | Secondary gap + forward | Carry only where declared |
| D8 | Timeframe change | Replan, resolve, re-evaluate; no old cache |
| D9 | Symbol change | Replan; no old symbol data |
| D10 | Realtime append | New bar evaluated; secondary updated |
| D11 | Correction/replace | Dirty bar and suffix recomputed or full re-evaluation |
| D12 | Worker parity | Worker result equals main-thread result |
| D13 | Worker cancellation/timeout | Isolated error; chart responsive |
| D14 | Persistence round-trip | Inputs/placement/product styles restored; no computed data |
| D15 | Legacy document with OHLC arrays or Compare cache | Rejected with `schema-unsupported`; no conversion, no partial load |

### 14.5 Consumers

| ID | Case | Expected |
| --- | --- | --- |
| L1 | OHLC legend | One product entry; close value; no four independent rows |
| L2 | Null latest value | Placeholder, not zero |
| L3 | Multiple products | Deterministic entries and order |
| S1 | Candle scale | High/low contribute |
| S2 | OHLC line scale | Close contributes |
| S3 | Relative marker scale | No contribution |
| S4 | Absolute marker scale | Value contributes |
| S5 | Colorer scale | No contribution |
| S6 | Hidden product scale | No contribution |
| S7 | Overlay product scale | Main scale contribution |
| S8 | Study hidden/removed | Source detached; empty scale/pane cleanup |
| A1 | OHLC alert default | Close operand |
| A2 | Drawing/table/colorer alert | Not available |
| A3 | Null alert value | No event |
| A4 | Alert after timeframe change | New plan; no duplicate stale alert |
| W1 | Worker payload | No functions/DOM/chart objects |
| W2 | Output limit | Typed error; no partial render masquerading as success |

### 14.6 Compare

| ID | Case | Expected |
| --- | --- | --- |
| X1 | Same % | Main scale percent lease; raw compare product; both rebase correctly |
| X2 | Same % multi | One lease; last release restores mode |
| X3 | New price scale | Main scale untouched; new scale hosts compare product |
| X4 | New pane | New pane/scale; cleanup on delete |
| X5 | Missing compare bars | Skipped/null; no zero |
| X6 | Timeframe change | Re-resolve via broker; no chart cache |
| X7 | Realtime compare | Host update; same lifecycle as any secondary requirement |
| X8 | Compare OHLC | One OHLC product, four channels, no volume |
| X9 | Compare line | Scalar close product; no candle inference |
| X10 | Delete Compare | No chart-owned series/cache remains |

---

## 15. Implementation sequence and gates

This is a cross-cutting breaking refactor, not a Compare patch.

### Gate 0 — Contract lock

- This document reviewed and accepted.
- Product descriptor shape locked.
- Removal policy accepted: no legacy reader, writer, shim, or conversion.
- No output family left without a consumer and test.

### Gate 1 — Types and validator

- Introduce product/channel types.
- Remove OHLC fields from the public channel result.
- Add normalized output validation.
- Add fixtures for all families.

### Gate 2 — Product projection

- Scalar, OHLC, and colorer products.
- Multiple products.
- Product-aware legend, style, display, and scale contribution.
- Existing renderers reused; no new candle renderer.

### Gate 3 — Data broker

- Requirement planning.
- Resolve/align/cache/share/cancel.
- Primary and secondary revisions.
- Replan on timeframe/symbol/input changes.
- Worker serialization.

### Gate 4 — Script adapter

- Pine `plot` -> scalar product.
- Pine `plotcandle`/`plotbar` -> OHLC products with four channels.
- Pine markers/characters -> scalar marker/char products.
- Pine `barcolor`/`bgcolor` -> colorer products.
- Pine fills/levels/drawings/tables/trades/alerts -> their families.
- Remove zero-fill behavior.

### Gate 5 — Compare

- Compare definition uses an OHLC requirement.
- Compare product is line or OHLC by display type.
- Same %/new scale/new pane use placement/scale contracts.
- Remove chart-owned Compare data and injection.
- Remove chart-side alignment.

### Gate 6 — Legacy deletion

- Delete the optional OHLC reader/writer and shape inference.
- Delete chart-owned Compare data and injection.
- Delete the zero-fill Pine adapter.
- Delete legacy persistence fields and compatibility code.
- Tests prove new documents round-trip; old documents fail with
  `schema-unsupported`.
- Telemetry reports schema-unsupported rejections.

### Gate 7 — Verification

- All acceptance rows pass.
- No renderer path infers OHLC.
- No study path injects results.
- No compatibility shim or legacy result field remains.
- Typecheck and full chart suite pass.
- Demo verification includes multiple OHLC products, Compare placements, and
  timeframe changes.

---

## 16. Deliberate exclusions

The following are not part of this contract version and cannot be used as
implicit behavior:

- per-product pane creation;
- a candle/OHLC volume channel inside the OHLC product;
- lower-timeframe array aggregation (`request.security_lower_tf`) without a
  separate requirement/aggregation contract;
- footprint/order-flow rasters, which need their own data and render family;
- third-party renderer plugins;
- server-side compute;
- user drawing persistence through the study runtime;
- chart-side study result injection;
- a second Compare data cache;
- zero/close fallbacks for missing values;
- converting a scalar channel to OHLC by grouping adjacent plots.

These may become explicit future contracts. They may not be added as exceptions
to this one.

---

## 17. Definition of done

An indicator implementation is complete only when:

1. its definition declares channels and products;
2. its data requirements resolve through the broker;
3. its result validates without fallbacks;
4. its renderer consumes product metadata;
5. its legend, style, scale, and alerts use the product model;
6. its persistence round-trips configuration only;
7. its worker path is serializable and deterministic;
8. its acceptance rows are covered by tests;
9. no chart-level special case is required for it;
10. no legacy compatibility shim remains for it.

Compare is the first proof. It is not the exception.
