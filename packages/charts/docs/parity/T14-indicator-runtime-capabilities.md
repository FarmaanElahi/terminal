# T14B — Indicator runtime capability audit

**Status:** research / architecture input, no implementation  
**Date:** 2026-10-25  
**Purpose:** inventory the capability surface that a first-class indicator
runtime needs, using TradingView Pine Script, Deepvue’s authored JavaScript
runtime, and PineTS as references. This is broader than data alignment.

**Companion reviews:**

- [`T14-indicator-runtime-architecture.md`](./T14-indicator-runtime-architecture.md)
- [`T14-script-engine-port.md`](./T14-script-engine-port.md)
- [`T14-pinets-review.md`](./T14-pinets-review.md)

---

## 1. Sources and limits

### Deepvue

Captured application bundle:

- `deepvue-charts.es-BT-BKB9V.js` — 4,814,057 bytes,
  SHA-256 `005fd113941deeac18ba5861b2e7c69f175fce5a16770d130dcadb1742f49b45`
- `deepvue-charts.pretty.js` — 7,133,588 bytes,
  SHA-256 `26cfc75e39334e939e4484bd8127d0f07f3751ab92a6991113342689b6cef68f`

REA parent `ev_aaa100c6108b71c2096f1cdd0f22c6305ebbfba8724a1278bbe0e3764b7dc3c9`,
summary `ev_1eae3edc0fea50a05e9a52b5f681c712578ddc4799632acb11489dbd3868a295`.
The bundle embeds a 58,570-character authoring reference at
`deepvue-charts.pretty.js:170325` (the `JCe` string), plus implementation paths
listed below. This is static/shipped-artifact analysis, not a live behavioral
test.

Key implementation locations:

- metadata extraction and `globalThis.indicator` validation: `:25835-25983`
- `calculate()` rejection: `:26334-26338`
- sandbox bridge and `compute`: `:25843-25910`
- resolver/recompute flow: `:26528-26626`
- requirement normalization/deduplication: `:17943-17965`
- resolved-data attachment and aligned indices: `:23970-24000`
- state/output/table snapshots: `:24095`, `:24160`, `:24199`
- calculation-timeframe handling: `:27482-27517`, `:28902`
- sandbox limits: `:24506-24511` (also captured in `T05-studies.md` §14)

### TradingView

Public Pine Script v6 documentation:

- Other timeframes and data:
  <https://www.tradingview.com/pine-script-docs/concepts/other-timeframes-and-data/>
- Bar states:
  <https://www.tradingview.com/pine-script-docs/concepts/bar-states/>
- Limitations:
  <https://www.tradingview.com/pine-script-docs/writing/limitations/>
- Repainting:
  <https://www.tradingview.com/pine-script-docs/concepts/repainting/>
- Sessions:
  <https://www.tradingview.com/pine-script-docs/concepts/sessions/>

TradingView Pine executes in TradingView’s cloud environment, not in the
browser. The public behavior is documented; the internal server implementation
is not available. Claims below are documentation-level, not internal
reverse-engineering claims.

---

## 2. Capability layers

The runtime is not one API. It is at least six layers:

```text
1. Language / execution
   bar lifecycle, state, limits, errors, sandbox
2. Data / resolution
   requirements, providers, merge, alignment, history, calendars
3. Calculation
   per-bar compute, TA library, computed series, calculation timeframes
4. Inputs / configuration
   schemas, visibility, dependency effects, persistence
5. Outputs / presentation
   plots, colors, tables, drawings, axes, future points
6. Host / product
   catalog, versions, save/apply, replay, alerts, permissions
```

A runtime that gets only layer 2 right will still fail as a product. Deepvue’s
own authoring reference is mostly a layer 1/3/4/5 contract; its data layer is
only one part.

---

## 3. Deepvue authored runtime inventory

### 3.1 Definition and lifecycle

- `globalThis.indicator = { ... }`
- Required: `name`, `panel` (`overlay`/`separate`), `params`, `outputs`,
  synchronous `compute(bar)`.
- Optional: `shortName`, `description`, `category`,
  `showDistanceToPriceInTooltip`.
- Hooks: `requiredHistory`, `resolve`, `computeWhileResolving`,
  `extendTimeScale`.
- `compute` runs oldest-to-newest over loaded bars, including hidden warmup.
- It may be called repeatedly for the newest bar; full recompute on history or
  parameter changes; history prepend restarts from the oldest available bar.
- Return finite numbers or `null`; no `NaN`/`Infinity`/formatted strings.
- Metadata is JSON-serializable; function predicates in metadata are not
  retained.
- Authored source cannot use native definition properties such as custom
  renderers, custom axes, `destroy`, or arbitrary output callbacks.

### 3.2 Inputs

Types: `number`, `boolean`, `select`, `multiselect`, `source`, `color`, `text`,
`symbol`, `timeframe`, `session`, `price`, `font`.

Metadata: `min`, `max`, `step`, `options`, `tooltip`, `group`, `hidden`,
`inline`, `includeInLabel`, `settingsTab`,
`visibleWhen`/`enabledWhen`/`disabledWhen`, `lineStyle`, and `affects`.

`affects` is a first-class execution dependency:

- `style` — repaint only
- `compute` — recompute
- `history` — required-history change
- `resolve` — secondary-data requirements change

This is more precise than “any input change invalidates everything.” It is a
capability we need in the Atlas input contract.

### 3.3 Bar context and state

Current bar: `open`, `high`, `low`, `close`, `volume`, `time`, `index`,
`barCount`, `lastBarIndex`, `isFirst`, `isLast`, `source`, `hlcc4`.

History and intermediates:

- `bar.set(key, valueOrNull)` registers a computed series before a same-bar TA
  call.
- `bar.prev(key, barsBack)` — Pine-style `x[1]`, nullable, fractional offsets
  floored, negative/non-finite rejected.
- `bar.series` — full open/high/low/close/volume/time arrays; must be indexed
  only through `bar.index`.
- `bar.na`, `bar.nz`.
- `bar.state` — mutable per-instance state, reset on full recompute; newest bar
  can be evaluated repeatedly, so updates must be idempotent.
- `bar.barstate` — `isHistory`, `isRealtime`, `isLast`, `isNew`,
  `isconfirmed`.
- `bar.error(message)` — author-facing runtime error.

### 3.4 TA library

Deepvue exposes a large host-managed TA surface on `bar.ta` and on resolved
accessors’ `.ta`:

- moving averages: SMA, EMA, WMA, RMA/SMMA, VWMA, DEMA, TEMA, HMA, ALMA, SWMA
- oscillators: RSI, Stochastic, StochRSI, MACD, CCI, MFI, CMO, COG, WPR, TSI
- volatility: TR, ATR, Bollinger, BBW, Keltner, KCW, StDev, variance, dev
- trend: Supertrend, SAR, DMI/ADX
- crossings and stateful signals: crossover/crossunder/cross, barssince,
  valuewhen, change, fixnan
- extremes/history: highest/lowest, highestbars/lowestbars, max/min, range,
  change, momentum, ROC, rising/falling, sum, cum, linreg
- pivots: pivothigh/low, pivot point families
- statistics: percentrank, median, mode, correlation, RCI, percentiles,
  rescale
- volume: OBV, PVT, AccDist, III, NVI, PVI, WAD, WVAD, VWAP variants
- timeframe change

The TA helpers are stateful and keyed by call-site order unless explicit stable
IDs are supplied. This is a runtime state/identity problem, not just a math
library.

### 3.5 Secondary data

Requirement shape:

```ts
{
  symbol?: string;
  timeframe?: string;
  gaps?: "fill_forward" | "none" | "raw";
  requiredHistory?: number;
  historyGapMultiplier?: number;
  historyAnchor?: "first" | "latest";
}
```

Observed semantics:

- `fill_forward` (default): chart-aligned secondary samples; downsampling picks
  the latest secondary observation in `[main[i].time, main[i+1].time)` or the
  latest available trailing observation. A daily SMA on weekly alignment
  becomes weekly-spaced.
- `none`: exact timestamp matches only; missing stays missing.
- `raw`: current fields use bucket alignment, but `.series`/`.ta` use the
  original secondary bars; `accessor.index` identifies the aligned raw bar.
- `requiredHistory` is a secondary-bar warmup count.
- `historyGapMultiplier` adds calendar slack for sparse markets.
- `historyAnchor` controls whether history warms from the first main bar or
  from the latest secondary boundary.
- Accessor fields: `open/high/low/close/volume/time/index`,
  `series.*`, `.ta.*`.
- No accessor `.prev`, `.set`, `.state`, or `.params`.
- Completion is not guaranteed by alignment; `fill_forward` is not proof of a
  completed higher-timeframe bar. Deepvue explicitly documents this limitation.

Additional data classes:

- fundamentals via reserved symbols (`:dv-eps-line:`, sales, growth, annual
  variants); sparse report-date observations, `volume` encodes estimate/actual.
- native data-point snapshots via `:dv-data-point-<id>:`; current snapshot, not
  a historical as-of series.
- no authored network access; host fetch is required.

### 3.6 Calculation timeframe

Deepvue has an additional layer beyond secondary accessors:

- `calculationTimeframe` / `calculationTimeframes` metadata
- `calculationGaps: "fill_forward" | "none"`
- calculation options with `{ timeframe, waitForClose }`
- the engine can compute on one timeframe and project results back to the chart
  timeframe; `waitForClose` controls whether the current bucket is used.

This is different from “request SPY 1D as a ref.” It is “run the entire
indicator on a calculation timeframe and align its outputs back to the chart.”
That distinction must be in Atlas’s contract.

### 3.7 Outputs

Deepvue’s authored output schema includes:

- numeric: line, stepline, histogram, columns, area, OHLC, candle
- markers, chars, bgcolor, barcolor
- static hline, band, fill
- labels, boxes, line drawings, tables
- per-output colors/palettes, widths, dashes, sizes, offsets, formats,
  precision, price-axis labels/ticks
- source-candle body/wick/border coloring
- table positioning, crosshair-reactive vs latest-only, cell styles, stacking
- drawing limits and collision controls

That is a presentation contract, not a numeric result shape. Atlas currently
supports much of the render side, but the authored output schema and lifecycle
are not yet defined.

### 3.8 Sandbox, limits, versioning

- QuickJS sandbox, no window/document/fetch/XHR/filesystem/process/require/
  imports/timers/network.
- Approx. 1 second per call, 64 MiB heap, 256 KiB stack.
- 256 drawing/cell commands per bar; 200,000 per series; 64 cached symbol/
  timeframe accessors; aggregate host validation/recompute budget.
- Version history, save/save-as-new/apply, source persistence in the host.
- Validation runs synthetic primary/secondary data; it is not proof of formula
  correctness.

---

## 4. TradingView Pine capability inventory

### 4.1 Execution and bar state

- Sequential historical bar execution, realtime updates.
- `barstate.isfirst`, `islast`, `ishistory`, `isrealtime`, `isnew`,
  `isconfirmed`, `islastconfirmedhistory`.
- Historical buffers and `max_bars_back`; history references up to 5,000 bars
  for most series, 10,000 for core OHLC/time.
- Series/simple/const qualifiers, `var`/`varip`, loops, functions, methods,
  UDTs, arrays, matrices, maps, libraries.
- Repainting and lookahead are explicit, documented concerns.

### 4.2 Data requests

`request.security(symbol, timeframe, expression, gaps, lookahead,
ignore_invalid_symbol, currency, calc_bars_count)`

`request.security_lower_tf(...)` returns LTF arrays.

Other request families: currency rate, dividends, splits, earnings, financial,
economic, footprint, seed.

Important controls:

- `gaps=barmerge.gaps_off|gaps_on`
- `lookahead=barmerge.lookahead_off|lookahead_on`
- `ignore_invalid_symbol`
- `currency`
- `calc_bars_count`
- dynamic requests (v6) driven by series arguments, loops, local scopes,
  nested requests
- max 40 unique requests (64 Ultimate), 127 tuple elements, 200K intrabars
  depending on plan; chart bar limits vary by plan.

### 4.3 Bar merge semantics

This is the dimension that was missing from the earlier Atlas design.

TradingView has two independent controls:

- `gaps`:
  - `gaps_off` (default): fill missing requested values with the latest
    confirmed value; on realtime bars can return the most recent developing
    value.
  - `gaps_on`: return `na` where no new confirmed value exists.
- `lookahead`:
  - `lookahead_off` (default): align by close; the requested value becomes
    available only after the bar closes. Prevents historical future leaks.
  - `lookahead_on`: on historical bars, can return values from beyond the
    current bar; used with a `[1]` expression offset to avoid repainting.

Higher timeframe request behavior differs between historical and realtime bars.
`request.security_lower_tf` is a distinct intrabar contract, not just a
alignment mode. `barstate.isconfirmed` is not reliable inside
`request.security`.

Deepvue’s `gaps` tri-state is not identical to Pine’s model:

- `fill_forward` vs `none` roughly covers the gap-fill axis.
- `raw` controls whether TA sees chart-aligned samples or original secondary
  bars.
- completion/partial semantics are a separate concern and are explicitly not
  guaranteed.
- Deepvue does not expose Pine’s full lookahead model.

### 4.4 Inputs

Pine `input.*` types include int, float, bool, string, source, symbol, timeframe,
session, color, price, and time. Inputs support groups, inline rows, tooltips,
display modes, and confirmation. The `indicator()` declaration also controls
overlay/format/precision, timeframe and timeframe gaps, `max_bars_back`, drawing
limits, and alert settings.

### 4.5 Outputs

- plots: line, stepline, histogram, columns, area, circles/crosses, arrows,
  chars, candles/bars, fills, bgcolor/barcolor
- static: hline
- drawings: lines, boxes, polylines, labels, tables (max 500 line/box/label IDs,
  100 polylines, 9 tables; default visible drawings ~50; 64 plot counts)
- alerts: `alertcondition`, `alert()`/dynamic alerts, frequency, webhook
- strategies: orders/backtests (separate product capability, not indicator
  output)
- future drawing coordinates up to 500 bars forward

### 4.6 Sessions, calendars, symbol metadata

Pine exposes:

- `time`, `time_close`, `timeframe.*`, `syminfo.*`
- session states: `session.ismarket`, `ispremarket`, `ispostmarket`,
  `isfirstbar`, `islastbar`, `isfirstbar_regular`, `islastbar_regular`
- exchange timezone, session hours, holidays, corrections, subsessions
- day-of-week/month/year helpers
- currency, mintick, point value, unit

### 4.7 Limits

- 64 plot counts
- 500 line/box/label IDs, 100 polylines, 9 tables; old drawings garbage
  collected
- 40/64 request calls; 127 tuple elements; 200K intrabars depending on plan
- 5,000/10,000 history bars; 500 bars forward
- 100,256 compiled tokens; 5 MB compile request
- 20–40 s total execution; 500 ms loop per bar; compilation limits
- arrays/matrices/maps up to 100,000 elements
- chart bar limits 5,000–40,000 depending on plan

### 4.8 What TradingView does not give you

- no browser execution for Pine
- no arbitrary network/file/DOM access
- no arbitrary JavaScript
- no direct host mutation
- no free-form async compute
- no full request.* equivalent in the Charting Library custom-JS API

---

## 5. Capability matrix

Legend: **Yes** = exposed in the authored/runtime contract; **Partial** =
limited or indirect; **No** = not exposed; **?** = not established by the
evidence.

| Capability | TradingView Pine | Deepvue authored | Atlas current |
|---|---|---|---|
| Per-bar compute | Yes | Yes | No (full-series body) |
| Historical sequential compute | Yes | Yes | Native batch only |
| Realtime repeated latest bar | Yes | Yes | No script state |
| `barstate` history/realtime/last/new/confirmed | Yes | Yes | No |
| Persistent script state | Yes (`var`/`varip`) | Yes (`bar.state`) | No |
| Previous-bar access | Yes (`[]`) | Yes (`bar.prev`) | No |
| Computed intermediate series | Yes | Yes (`bar.set`) | No |
| Checkpoint/resume | runtime-managed | state snapshots | No |
| History prepend/replay semantics | Yes | Yes, restarts | Native tail only |
| Stateful TA helper identity | implicit | call-site/stable IDs | No |
| TA library | very large | large | Native calculators only |
| Source-string TA arguments | n/a | Yes | No |
| Secondary symbol | Yes | Yes | No |
| Secondary timeframe | Yes | Yes | No |
| Dynamic requirements from inputs | Yes | Yes (`resolve`) | No |
| Requirements deduped/shared | host | host map | No |
| Raw secondary history | Yes | `gaps: raw` | No |
| Chart-aligned secondary samples | Yes | `fill_forward` | No |
| Exact-timestamp merge | partial | `gaps: none` | No |
| Gap fill / no-fill | `gaps_on/off` | `fill_forward/none` | No |
| Lookahead control | Yes (`lookahead_on/off`) | not full Pine model | No |
| Completed vs partial HTF | implicit/timeframe | explicit limitation | No |
| History anchor first/latest | no direct | Yes | No |
| History gap multiplier | no direct | Yes | No |
| Calculation timeframe | `indicator(timeframe=...)` | `calculationTimeframe(s)` | No |
| Wait for close | runtime/realtime semantics | `waitForClose` | No |
| Future time points | drawing +500 bars | `extendTimeScale` | No |
| Session state | rich | rich | basic session |
| Exchange calendar/holidays | rich | rich | basic |
| Extended/pre/post sessions | yes | yes | partial |
| DST-aware date math | yes | yes | partial |
| Symbol metadata | rich | rich | basic |
| Currency conversion | `currency` | not exposed in authored API | No |
| Splits/dividends/earnings | request families | fundamentals only | No |
| Economic/financial data | yes | native snapshots/fundamentals | No |
| Data-point snapshots | no direct | yes | No |
| Input number/bool/string | yes | yes | partial |
| Input source/symbol/timeframe/session/color/price/font | yes | yes | partial |
| Input groups/inline/tooltips/visibility | yes | yes | partial |
| Input affects style/compute/history/resolve | implicit | explicit | No |
| Output plots/candles/markers/chars | yes | yes | mostly |
| Background/barcolor source candles | yes | yes | yes |
| Static hline/band/fill | yes | yes | yes |
| Labels/boxes/lines | yes | yes | yes |
| Tables + crosshair snapshots | yes | yes | semantic foundation |
| Per-output palettes/semantic colors | yes | yes | partial |
| Output offsets/price-axis labels/format | yes | yes | partial |
| Per-output `affects`/style dependency | yes | yes | No |
| Drawing/cell limits | yes | yes | no script limits |
| Future points | yes | yes | No |
| Alerts | yes | no authored API observed | native study alerts |
| Strategy orders/backtests | yes | no | out of scope |
| Sandbox/no I/O | cloud | QuickJS | No |
| Resource limits | yes | yes | partial/native |
| Source versioning/save/apply | publishing | yes | No |
| Editor/validation | Pine Editor | Code/Chat + validation | No |
| Persistence of source | scripts/published | host version history | No |

---

## 6. Gap analysis for Atlas

### 6.1 Data contract

The current architecture’s `asof`/`exact` pair is insufficient. It needs at
least these independent dimensions:

- **merge mode**: `fill_forward` / `none` / `raw`
- **completion**: confirmed only / allow partial
- **history anchor**: first / latest
- **history slack**: gap multiplier / calendar slack
- **data view**: chart-aligned values vs original secondary bars for TA
- **calculation timeframe**: chart timeframe vs explicit timeframe
- **wait-for-close** policy for the current bucket
- **requested fields/data class**: OHLCV, scalar/fundamental, snapshot
- **lookahead policy**: Atlas should default to no lookahead; any historical
  lookahead mode must be explicit and offset-safe
- **range**: visible/full/latest
- **required history** per accessor

Alignment must not be represented as a single enum. It is a policy object.

### 6.2 Accessor contract

A resolved ref needs more than `{close}`:

- current `open/high/low/close/volume/time/index`
- aligned and raw series
- `.ta` methods
- status (`ready`, `pending`, `error`, `partial`)
- source metadata
- history window and raw index
- no `fetch`, no setter, no state mutation

### 6.3 Bar contract

A script bar needs:

- current OHLCV/time/index/barCount/isFirst/isLast
- source, session, timeframe, symbol metadata
- `state`, `prev`, `set`
- `barstate`
- `ta`
- drawing/table commands
- error reporting
- no full primary bars array except bounded host history

### 6.4 Calculation model

Two distinct modes:

1. **Chart-timeframe compute** with secondary accessors.
2. **Calculation-timeframe compute** where the whole study runs on another
   timeframe and its outputs are aligned back, with an explicit completion
   policy.

The current architecture only describes mode 1.

### 6.5 Inputs

Current `StudyInputSchema` is not enough for authored indicators. It needs:

- types: source, symbol, timeframe, session, font, price, multiselect
- grouping/tabs/tooltips/visibility
- dependency effects: style/compute/history/resolve
- output-linked styles
- persistence of user values
- validation and migration

### 6.6 Outputs

The render layer is ahead of the script contract, but the authored schema still
needs:

- per-output style and format metadata
- palettes and semantic color entries
- component-level barcolor/candle fields
- output offsets and price-axis presentation
- table crosshair/latest behavior
- drawing/cell limits
- future points
- alert conditions / alert events (if in scope)

### 6.7 State and performance

The runtime cannot be correct with a full-series `calculate` callback plus
“recompute all.” It needs:

- per-instance state
- idempotent latest-bar updates
- checkpoints or replay
- prepend handling
- dirty-tail updates
- bounded TA state
- per-study resource limits
- cancellation and backpressure

### 6.8 Host/product

The runtime is not shippable without:

- source persistence and version history
- compile/validation diagnostics
- catalog/apply/remove
- per-study status/error surface
- catalog versioning
- replay/seek semantics
- permissions and source trust policy

---

## 7. Recommended scope

Do not implement the entire matrix in one slice. Design the contract for the
full surface, then implement in these bands.

### P0 — Required for a credible custom indicator

- requirement graph with merge mode, completion, raw/aligned view, history
  anchor, required history, dedup/cancel
- primary + secondary symbol/timeframe provider
- per-bar compute with state, prev, set, barstate
- shared TA library foundation (SMA/EMA/WMA/RMA/ATR/RSI/MACD/BB/Stoch/VWAP/
  highest/lowest/crossover/change/barssince/valuewhen)
- session/symbol metadata needed by those helpers
- output schema for line/step/hist/columns/area/ohlc/candle/marker/chars/
  bgcolor/barcolor/hline/band/fill/label/box/table
- drawing/table command limits
- worker execution and state checkpoints
- per-study status and error isolation

### P1 — Required for parity and scale

- calculation timeframe / wait-for-close
- input `affects` and re-resolution
- output palettes, price-axis presentation, style dependencies
- history anchors/gap multipliers and completion diagnostics
- future points
- source persistence/versioning
- limits, validation, aggregate budgets

### P2 — Product/adjacent capabilities

- fundamentals/data-point providers
- alert conditions and delivery
- currency/splits/dividends/earnings/economic data
- libraries/imports
- strategy orders/backtests (separate capability)
- full Pine parameter/model compatibility

---

## 8. Architectural consequences

1. **The data requirement type must be redesigned before implementation.**
   The current `asof`/`exact` model is not enough.

2. **Accessors are runtime objects, not plain requirement keys.**
   They expose fields, aligned/raw series, TA, index, and status.

3. **The bar bridge is part of the contract.**
   `state`, `prev`, `set`, `barstate`, `ta`, sessions, and drawings are not
   optional conveniences.

4. **Calculation timeframe is a separate execution mode.**
   Do not model it as just another secondary ref.

5. **Inputs are dependency declarations.**
   `affects` determines recompute, re-resolve, history reload, or repaint.

6. **Outputs need a schema and limits.**
   The renderer can consume them, but the script contract must describe them.

7. **The worker protocol must be session-based, not one-shot full-context.**
   It needs plan, data, compute, update, checkpoint, cancel, and restart
   semantics.

8. **The host owns data, but a typed provider may expose more than OHLCV.**
   Fundamentals, snapshots, and future points are different data classes.

9. **The architecture must be reviewed before Phase 1.**
   The current T14A document is a start, not a complete contract.

---

## 9. Open review decisions

1. Does Atlas need both chart-timeframe compute and calculation-timeframe
   compute in v1, or can the latter follow?
2. Which merge modes are in v1: `fill_forward`/`none`/`raw`, or a reduced set?
3. Is raw secondary TA required in v1, or only aligned accessors?
4. How do we represent completed vs partial higher-timeframe data in the UI and
   computation status?
5. Which TA helpers are P0, and are they shared with native studies?
6. Which input dependency effects are required before the editor?
7. Which output types are P0, and which existing render fields are missing?
8. Do we support future points and alerts in the indicator runtime or defer?
9. Are fundamentals/data-point providers in scope, or only OHLCV series?
10. What are the hard limits (time, memory, output commands, accessors) and how
    are they surfaced to authors?
11. Is source version history part of the chart document or a host library?
12. Do we support Pine `lookahead_on` semantics at all, or only safe
    no-lookahead execution with explicit historical offsets?
