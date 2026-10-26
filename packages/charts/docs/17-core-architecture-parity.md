# 17. Core architecture parity and remediation

**Status:** independent architecture review for the core charting library  
**Scope:** `packages/charts` core, render, chart controller, demo shell, and the `@terminal/alerts-core` boundary  
**Reference:** captured public reference platform bundles and runtime probes in `REPORT.md` + `evidence/`  
**Atlas baseline:** `61e506b` plus the current uncommitted working tree  
**Review date:** 2026-10-24

---

## 0. Verdict and reading guide

Atlas is at **mechanism parity** for a single-pane candle chart and at **partial behavior parity**. It is not at inventory or architecture parity, and several chart types currently make claims the renderer does not honor.

Status vocabulary: **Aligned** = mechanism and user-visible behavior match at the reviewed scope with a contract test; **Partial** = mechanism exists but a material behavior/edge/ownership rule is missing; **Divergent** = user-visible difference; **Missing** = no implementation or only a schema placeholder.

Severity: **Blocker** = wrong values/broken flow/release claim that cannot be made; **High** = major parity gap or architecture blocker for the next phase; **Medium** = important gap with a workaround; **Low** = polish.

This review inspected the source and tests, ran `pnpm test` (41 files, 308 tests pass) and `pnpm typecheck` (pass), and used two pure probes for the percent-format and left-gutter tick issues. It did **not** re-run the 5,984-line browser matrix; the recorded `verify-final.log` was reviewed. Reference platform claims come from the captured bundles, not from a fresh live session.

---

## 1. Executive verdict

### 1.1 What is genuinely at parity

- **One frame, not one paint per event.** `invalidate()` sets dirty bits; `_schedule()` guards a single `requestAnimationFrame`; `_frame()` paints synchronously after scales update (`src/chart.ts:1659`, `:1675`, `:1817`). Handlers mutate state; they do not paint.
- **Layer stack and frame atomicity.** `LayerStack` creates `grid`, `data`, `drawings`, `overlay` (`src/render/renderer.ts:384`); only overlay receives pointers. Each frame is synchronous; there is no stale-wick class of bug.
- **Horizontal candle parity.** `deviceCandlePixels()` computes one integer device center, parity-matches body/wick widths, and returns CSS equivalents (`src/render/bar-width.ts:98`). Candle, Renko, line-break, and columns use it (`src/render/price-series.ts:104`, `:176`, `:189`); geometry tests assert shared centers (`tests/unit/candle-geometry.test.ts`). Vertical/DPR parity is **not** complete.
- **Real pane/scale and prepared-series seams.** Panes are DOM-free ordered state with stable ids and left/right scales (`src/core/pane-layout.ts:231`; `src/render/renderer.ts:293`). `PreparedSeries` supplies display/source/time mappings (`src/core/chart-types.ts:115`); `ChartTypeRenderer` separates `prepare`/`paint` (`src/render/price-series.ts:716`).
- **Pure studies with a rich output contract.** 41 definitions (`src/core/study-definitions.ts`); results carry scalar/OHLC series, per-bar colors/dashes/text, synthetic candles, source-color overrides, levels/bands/fills, profiles, and transient drawings (`src/core/study-types.ts:140`–`360`).
- **Data-space drawings, undo, versioned storage.** Anchors are `(time, price, optional paneId)` (`src/core/types.ts:90`), projected per frame (`src/core/drawings.ts:353`), with a command stack (`:725`) and document schema.
- **DOM-free core.** `src/core/*` has no DOM/Canvas/chart/shell imports. Preserve this.

### 1.2 What is not at parity

- **Chart types are approximations, not semantics.** Candle-volume paints no volume. Renko/Kagi/P&F are close-only absolute-unit transforms with no ATR/percent sizing, wicks, reversal count, or source options. Heikin Ashi studies and legend read raw bars. Drawdown autoscale mixes raw-price studies/compare and flattens the percent axis. Line/step/area have no gap policy.
- **Study runtime is structurally rich but operationally primitive.** `_evaluateStudies()` always passes source bars (`src/chart.ts:1493`), ignoring `PreparedSeries.studySource`; sequence chart studies are numerically wrong. `StudyGraph`/`StudyWorkerClient` exist but are unused. Every evaluation is a full main-thread recompute.
- **Drawings are a 14-tool slice with dead ownership metadata.** `zOrder`, `groupId`, `owner`, `paneId` are serialized but not used in paint/hit. Paint is array order, hit is reverse array order. No multi-select/group/object tree/inline text/drawing alerts/study-pane drawings.
- **The UI is not part of the library.** Legend, pane chrome, toolbar, settings, alerts, and workspace are 8,187 lines of demo code (`demo/ui/*.js`). A host importing `@terminal/charts` gets no parity UI. The demo imports `../../src/...`, so it does not prove the public boundary.
- **DPR is half-solved.** Horizontal candle centers are device-aligned; vertical edges are CSS-rounded, hollow bodies use `strokeRect`, and `LayerStack` caps DPR at 2 with CSS `width:100%` (`renderer.ts:409`–`457`). Fractional DPR/host width introduces a non-uniform bitmap stretch.
- **Scale state is split.** `PriceScale.mode="percent"` is a transform; `StudyScale="percent"`/`labelMode` is formatting. Pane percent scales are projected linearly and only relabeled. `_manualRange` and pane `min/max` are two representations; loads clear one but not the other.
- **Data/visual boundaries are unfinished.** `ChartFeed` is `load()` + optional `snapshot()`: no subscribe, range, backfill, or symbol metadata. `BarRangeCache`/`FeedRequestManager` are unused by `AtlasChart`. The browser gate writes screenshot hashes but has no baseline pixel comparison.

### 1.3 The five biggest architectural risks

| Rank | Risk | Why it is architectural | Consequence |
| --- | --- | --- | --- |
| **1** | **One 4k-line controller owns every subsystem; no render-source/pane-view registry.** | Data, scales, input, drawings, studies, alerts, replay, persistence, and paint order meet in `AtlasChart`. Painters are free functions without identity, revision, z-order, or hit test. | Z-order, source invalidation, plugins, and scripting become special cases; every fidelity fix edits the controller and central painters. |
| **2** | **Drawing source model is incomplete.** | `Drawing` advertises owner/group/pane/z-order, but paint (`renderer.ts:1152`), hit (`chart.ts:2916`), and selection ignore them. | The ~97-tool target, multi-select, grouping, object tree, and collaboration cannot be added cleanly. |
| **3** | **Studies are full-recompute, main-thread, and source/display-incorrect.** | `_evaluateStudies` passes `_sourceBars()` unconditionally (`chart.ts:1493`); `StudyEngine.evaluate` maps instances (`study-engine.ts:38`); graph/worker are test-only. | 100 studies/scripting is impossible; Renko/Kagi/P&F studies are numerically wrong; type switches leave stale arrays. |
| **4** | **Scale model has dual manual state and an ambiguous percent mode.** | Pane `min/max` are projected values; `_manualRange` is sometimes raw, sometimes projected; percent means transform in one type and format in another. | Stale ranges survive symbol changes; study-pane percent axes mislead; axis drag/log/reload cannot share one invariant. |
| **5** | **UI is outside the package and visual parity is untested.** | Only the demo implements legend/chrome/toolbars/settings; the browser gate has no goldens. | “Parity” is true only for the demo host; typography/chip/gutter/DPR regressions ship green. |

A sixth production risk is the **data boundary** (single `load`, no ranges/subscription), covered in §8.9.

---

## 2. Evidence and confidence

| Source | Establishes | Limits |
| --- | --- | --- |
| reference bundles `22240…`, `39352…`, `98550…`, `61048…`, `59105…` (hashes in `evidence/README.md`) | Canvas topology, invalidation levels, candle geometry, wheel/zoom/thresholds, time-scale limits, price-scale modes, chart-style inventory, style-study options, source/pane-view classes | One public A/B build captured 2026-10-24; pretty copies are reading aids, not original source. |
| `REPORT.md` §§1–5 | One rAF per burst, full base repaint, 8,768/8,768 aligned candle pairs, DPR code path, 5 px drag, desktop inertia off | Headless DPR emulation did not populate device-pixel content box; DPR conclusions rest on shipped code. |
| `evidence/*.json` | Atlas candle call geometry, scheduling, drag/wheel, hidden-plot scale, compare autoscale, 17-study/100-drawing costs | Selected demo sizes, not the full 50k/100-study envelope. |
| Atlas source/tests | Current implementation and contracts | Working tree is uncommitted; line numbers are current at review time. |
| Independent probes | `pnpm test` 308 pass; `pnpm typecheck` pass; reproduced left-gutter tick truncation and percent-format/transform mismatch | Browser matrix not re-run; recorded log reviewed. |

**Confidence:** high for Atlas behavior and captured reference candle/scheduling/gesture/scale facts; medium for reference study dependency/caching internals, exact drawing inventory mapping, and time-axis drag; low for HA study evaluation on reference (downloaded chunks show `haStyle`/`showRealLastPrice`, but not the full study data path) and all ~97 drawing hit geometries.

The captured reference engine uses an opaque base + transparent top canvas per pane, axis canvases, `none/cursor/light/full` invalidation masks, one rAF, full base repaint, bitmap-space `hpr/vpr`, one integer candle center with parity widths, price modes Regular/Percentage/Indexed-to-100/Log, time scale min 0.5/max width÷2/rounded index/`rightBarStaysOnScroll`, chart styles including VolCandle/Range/SVP/TPO/VolFootprint, and style studies with `boxSize`/`atrLength`/`percentageLTP`/`wicks`/`sources`/`reversalAmount`/`oneStepBackBuilding`/`lb`. Drawings and studies are `DataSource`/`LineDataSource` objects with pane views/renderers, not flat records painted by one switch (`22240…:21117`, `:21200`, `:21857`; `39352…:1826`, `:2366`).

---

## 3. Subsystem-by-subsystem matrix

### 3.1 Surface, frame, geometry

| Subsystem | Current Atlas architecture | Reference platform | Parity | Gaps / behaviors | Severity | Required change |
| --- | --- | --- | --- | --- | --- | --- |
| Layer stack | Four chart-wide canvases (`grid`, `data`, `drawings`, `overlay`), overlay is pointer target (`renderer.ts:384`). | Base+top per pane, axis canvases, corner (`REPORT.md` §1.1). | Partial | No pane-local base/top; axis overlays and pane-level invalidation impossible without repainting more. | High | Add pane-local layer ownership or per-pane paint targets behind the source registry. |
| DPR/bitmap | Backing `round(css*dpr)`, transform `dpr`, CSS `100%`, DPR capped 2 (`renderer.ts:409`; `chart.ts:1596`). | Exact bitmap/media ratios, device-pixel-content-box, bitmap-space drawing (`61048…:163`). | Partial | No exact `hpr/vpr`; CSS/backing stretch; vertical edges CSS-rounded; DPR 3 unsupported. | High | Track exact CSS/bitmap sizes; set explicit style sizes; device snap all primitives; raise cap after goldens. |
| Pane layout/clipping | DOM-free normalized pane stack, shared left/right gutters, per-painter clips (`renderer.ts:293`; `pane-layout.ts:500`). | Pane widgets own canvases, scales, axes, splitters. | Partial | Shared gutters crowd multiple same-side scales; drawing layer main-only (`renderer.ts:1168`). | Medium | Per-pane axis widgets, independent gutter widths, pane-local drawing layers, layout-owned splitters. |
| Z-order | Fixed category order; drawings array order; hit reverse array (`renderer.ts:793`, `:1152`; `chart.ts:2916`). | Ordered sources with explicit z-order. | Divergent | `Drawing.zOrder` ignored; study order array order; only study drawings z-sorted (`study-renderer.ts:1027`). | High | One comparator for paint/hit; z-order on every source; define alert/crosshair layer policy. |
| Scheduling | Dirty booleans; one rAF; synchronous `_frame`; resize paints same task (`chart.ts:1659`, `:1817`, `:1616`). | Mask + one rAF; model mutations sync in handlers. | Aligned | No painter error boundary: a throw leaves dirty flags and no next frame. | Medium | `try/finally` per painter; isolate source failures; reschedule after failure. |
| Invalidation | Four booleans; `"data"` dirties all four (`chart.ts:1659`). | `none/cursor/light/full` + pane/source/axis bits (`22240…:1570`, `:15375`). | Partial | Pan/zoom repaints all; study change repaints all; no source/pane revision. | High | Typed mask with `viewport/panes/axes/series/studies/drawings/overlay/cursor` and pane/source ids. |
| Caches | Prepared series, compare overlay, label reservation; no study/render/text cache (`chart.ts:1227`, `:818`). | Per-paint bar-border cache; source-level updates. | Partial | No study/render-item cache; `DataStore.updateLast()` misses revision bump (`data.ts:643`). | High | Cache study results and render items by revision; invalidate through typed mask. |
| Crosshair/overlay | Overlay paints last price, study labels, alerts, crosshair (`renderer.ts:1323`). | Top canvas per pane; cursor invalidation. | Partial | Payload always uses main price scale (`chart.ts:1991`); horizontal line only main (`renderer.ts:1504`); no per-pane data window. | High | Add pane/scale/value to payload; horizontal line in hovered pane; data-window row. |
| Theme/text | Resolved theme snapshot, four fixed themes, fixed font stack; no metrics cache (`renderer.ts:61`). | Theme/settings system; measured text. | Partial | No custom themes; fixed 72 px time-label gap (`renderer.ts:660`). | Medium | Host theme tokens; text-metrics cache; measured collision. |

### 3.2 Data, chart types, scales, interaction

| Subsystem | Current Atlas architecture | Reference platform | Parity | Gaps / behaviors | Severity | Required change |
| --- | --- | --- | --- | --- | --- | --- |
| Bar/store | `Bar{t,o,h,l,c,v}`; one array capped 50k; `setBars` slices tail; `append` shifts (`data.ts:577`). | Plot rows/data layer, range requests, leases, per-series model. | Partial | No turnover/trades/extra/corporate actions/symbol metadata; O(n) append at cap; no per-symbol store. | High | Chunked store, per-bar revision, range leases, optional fields. |
| Normalization/streaming | `normalizeBars` repairs envelope/dedupes (`data.ts:144`); `pushBar` upserts and re-evaluates (`chart.ts:3891`). | Streaming last-bar updates/finalization, coalesced frames. | Partial | No interval finalization, out-of-order merge, stale/reconnect; full study re-eval per push. | High | Feed session with request tokens, finalization, gap policy, stale status, incremental tail. |
| Resampling | Pure session-anchored `resampleBars`/`buildTradeBars` (`resample.ts:159`, `:222`). | Feed/resolution may supply bars; chart can aggregate. | Aligned | Algorithm good; only wired through MockFeed; no holidays; no “load older.” | Medium | Keep pure; add calendars and range adapter. |
| Prepared series | `prepareChartSeries` yields display/source/study/time maps (`chart-types.ts:553`); cached by type/options/revision (`chart.ts:1227`). | Chart-style study owns transformed series; studies/legend read it. | Partial | `studySource` ignored; type/option changes do not re-evaluate (`chart.ts:3673`–`3722`); legend raw. | Blocker | Pass display bars when `studySource==="display"`; include chart type/prepared revision in study key; re-evaluate on type change. |
| Price scale | Linear/log/percent projection; label modes price/percent/volume (`scale.ts:25`). | Regular/Percentage/Indexed-to-100/Log, autoScale, lock, invert, alignLabels, margins, left/right. | Partial | No indexed-to-100/invert/lock/price-to-bar; percent transform vs format ambiguous; log clamps non-positive to `1e-9`. | High | One value-space API; explicit transform/format split; warning for invalid log; add modes. |
| Autoscale/manual | Visible high/low + studies + compare; `_manualRange` + pane `min/max` (`chart.ts:1738`; `scale.ts:66`). | autoScale/lockScale/per-pane state/manual restore. | Partial | Drawdown includes raw-price studies/compare; symbol/timeframe clears one range only; projected/raw mixing. | Blocker | Reset/restore all ranges explicitly; one representation; exclude incompatible values from drawdown. |
| Time scale | Min 0.5, max width÷2, nearest-bar zoom, calendar ticks (`scale.ts:159`, `:223`, `:537`). | Same limits, `rightBarStaysOnScroll`, `1+scale/10`, rounded index (`22240…:11381`, `:11705`). | Partial | `timeTicks` tests `x > plotWidth` instead of `plotRight` (`scale.ts:505`); `zoom()` misses `plotLeft` (`chart.ts:3929`); time-axis drag zooms. | High | Fix bounds; center public zoom; validate time-axis drag; add left-gutter tests. |
| Pane scale ownership | Per-pane `scales[]`, primary right A/L, pin/reject incompatible (`pane-layout.ts:89`; `chart.ts:1432`, `:3040`). | Left/right scales, existing/new/no scale, per-pane state. | Partial | A/L primary-only; same-side crowd; percent format-only; no indexed/invert; drawings main-only. | High | Per-scale controls/gutters; explicit scale API; pane/scale drawing ownership. |
| Pan | 5 px Manhattan; total delta; ±500-bar clamp; price pan manual range (`chart.ts:2320`, `:2712`). | 5 px Manhattan, sync model, full repaint, no desktop inertia. | Aligned | Price pan writes pane + `_manualRange`; no axis lock/lock-all. | Medium | Consolidate range; add axis lock. |
| Zoom/wheel | 32/120 normalization, 3:1 lock, 10% cap, nearest anchor, axis wheel (`gestures.ts:30`; `chart.ts:2486`). | Same normalization/10% cap/cursor anchor/right-bar rule. | Aligned | Time-axis wheel ignored; time-axis drag zooms; no trackpad distinction beyond ctrl/meta. | Medium | Define time-axis policy; verify drag; expose settings. |
| Touch/inertia | Inertia removed; pointer pinch and splitter implemented (`chart.ts`; `interaction/`). | Desktop and mobile; reference mobile kinetic constants differ. | Missing inertia | No long-press/tap crosshair; no touch hit slop; no kinetic scroll. | Medium | Add long-press/slop; decide whether kinetic is in scope. |

### 3.3 Studies, drawings, UI, boundaries

| Subsystem | Current Atlas architecture | Reference platform | Parity | Gaps / behaviors | Severity | Required change |
| --- | --- | --- | --- | --- | --- | --- |
| Study definition/runtime | Inputs/plots/fills/pane/scale/warmup/calculate (`study-types.ts:300`); engine maps instances (`study-engine.ts:38`); sync native. | Study as source with plot list/pane view/legend values/visible-range recalculation (`22240…:12506`, `:23497`). | Partial | Graph unused, no incremental/worker/future projection/compile lifecycle; full main-thread recompute. | High | Revision cache, dependency graph, incremental tail, worker, debounced visible pass. |
| Study outputs | Scalar/OHLC, colors/dashes/text, synthetic OHLC, source colors, bg/barcolor, markers/chars, levels/bands/fills, profile, transient drawings (`study-types.ts:140`). | Plot list/display targets/styles/pane. | Partial | No custom renderer; closed plot union; no-op fields (`priceLine`, `fillToIntersection`, `crosshairReactive`, band `source`/`fillWhen`). | Medium | Implement or reject reserved fields; renderer plugins; output/unit validation. |
| Study panes/scales | Config resolution, reconcile, bounded/volume/percent, hidden-plot exclusion (`study-types.ts:520`; `pane-layout.ts:231`; `study-scale.ts:29`). | Per-study pane/price scale, overlay/separate/no-scale. | Partial | Percent format-only; only primary A/L; crowded gutters; no indexed/invert. | High | Clarify/implement scale semantics; per-scale controls; unit tests per mode. |
| Study alerts | Provider-owned; scalar descriptors/operands; inputs hash (`study-alert.ts:36`; `chart.ts:1028`). | Alert product surface on plot values; host delivery. | Partial | No drawing alerts, OHLC alerts, stale renderer-switch handling. | Medium | Drawing alerts, typed operands, stale tests; keep evaluation out of chart. |
| Drawing model | Flat records + anchors/style/optional pane/z/group/owner (`types.ts:128`); tool defs (`drawings.ts:40`). | `LineDataSource` with properties/groups/owner/pane/z-order/undo/renderer. | Partial | Metadata unused; no multi-select/group/object tree/templates/alerts/inline editor. | High | Promote to source; z-order; groups; command transactions. |
| Projection/hit/edit | `screenPoints`; core hit test (`drawings.ts:353`, `:470`); renderer duplicates geometry (`renderer.ts:846`); anchor-only handles. | Pane-view owns geometry/hit; edge/midpoint handles; inline editor (`22240…:21212`). | Partial | Duplicate channel/ray/arc; arc is quadratic not circular (`renderer.ts:929`; `drawings.ts:439`); no rotation/midpoint; host prompt for text. | High | Shared geometry paint/hit; true arc; full handles; inline editor. |
| Undo/persistence | Drawing command stack (`drawings.ts:725`); v2 drawing doc (`:594`). | Global chart undo across sources/settings; versioned layout. | Partial | Study/pane/scale/chart changes not undoable; shallow drawing validation in chart doc (`document.ts:52`); no viewport; dual storage. | High | One command system; deep validation/migration; persist viewport/replay; one storage authority. |
| UI chrome | Demo legend/toolbar/pane chrome/settings/alerts (`demo/ui/*`); core emits payloads. | Built-in legend/status/pane headers/toolbars/settings/alerts/data window. | Missing as library | No UI for package consumers; demo imports internals. | High | Extract `@terminal/chart-ui` or publish/test a host contract. |
| Public API/boundaries | `browser.ts` exports `LayerStack`, `drawGrid`, `RenderState`, `paintPriceSeries`; one giant facade/controller. | Small public API + extension points. | Partial | Internals leak; one class owns all; legacy `computeLayout` duplicate (`renderer.ts:239`). | High | Freeze facade; explicit extension interfaces; delete legacy path. |
| Scripting readiness | Sync `StudyRuntime`; worker fallback only; plugin registry validates but does not execute; context has bars/symbol/timeframe/session/visible only. | Script runtime with series/requests/outputs/alerts/logs/limits/worker isolation. | Missing | No compile/validate/dispose, worker, multi-timeframe requests, previous input, custom outputs, limits. | High | Implement the `docs/07` seam; worker + per-study cache before a language. |

---

## 4. Chart-type inventory

All 20 IDs resolve through `CHART_TYPE_RENDERERS` (`price-series.ts:728`). Captured reference styles include the Atlas set plus Range, SVP, TPO, VolFootprint (`22240…:24397`).

| Chart type | Current Atlas | Reference platform | Parity | User-visible gap / required behavior | Severity |
| --- | --- | --- | --- | --- | --- |
| Candle | Device center/parity; wick/body `fillRect`; border `strokeRect` (`price-series.ts:104`–`176`). | One center, parity widths, `fillRect`, inner-border fills (`REPORT.md` §1.6). | Partial | Horizontal good; vertical edges CSS-rounded; hollow `strokeRect`; no density fallback. | High |
| CandleVolume | Same painter as candle (`price-series.ts:695`); volume only if a study is added. | `ChartStyle.VolCandle` with volume. | Divergent | Shows no volume; must paint it automatically or be removed from picker. | Blocker |
| Hollow | `paintCandles(true)`; rising `strokeRect`, falling fill (`price-series.ts:150`). | Hollow pane view; inner border. | Partial | Stroke border eats body; no device inner-border strips. | Medium |
| OHLC | 30% slot filled range + open/close ticks (`price-series.ts:237`). | `ChartStyle.Bar`/bars pane view. | Partial | Geometry matches 30% convention; vertical/tick parity not audited at fractional DPR. | Medium |
| HLC | Close tick only; direction from previous close (`price-series.ts:290`). | HLC Bars pane view. | Partial | First-bar direction fallback; no prior-close setting. | Low |
| Classic HLC | Close tick + muted prior-close dash (`price-series.ts:294`). | HLC Bars/HiLo; classic is an Atlas extension. | Partial | No dense-overlap rule or hide option. | Low |
| High-low | Filled range at candle body width (`price-series.ts:298`). | HiLo pane view; optional shading. | Partial | No shading; body-width range can look like columns. | Medium |
| Line | Close polyline (`price-series.ts:324`–`443`). | Single-line pane view; gaps. | Partial | No gap/connectGaps policy; theme-only style. | Medium |
| Line with markers | Circle at every close above spacing (`price-series.ts:477`). | LineWithMarkers; event shapes/collision. | Partial | No signal input/shapes/per-marker colors. | Medium |
| Step | Horizontal then vertical, after-step (`price-series.ts:335`, `:498`). | Stepline before/after. | Partial | No `stepMode`, no extend-right. | Medium |
| Area | Close + gradient to pane bottom (`price-series.ts:509`). | Area pane view; baseline/gradient. | Partial | No baseline/gradient stops/percent mode/gap breaks. | Medium |
| HLC area | Close-to-low fill + faint high/low envelope (`price-series.ts:542`). | HLCArea pane view. | Partial | No direction color/configurable envelope. | Medium |
| Columns | Full slot minus 1 device gap + high-low wick (`price-series.ts:189`). | Columns pane view. | Partial | No color series beyond barcolor; theme-only width/opacity. | Medium |
| Baseline | Two-tone fill around first visible/user baseline (`price-series.ts:378`). | Baseline pane view + waterline. | Partial | Absolute scale; no percent mode/UI baseline marker; fill ignores gutter inside painter. | Medium |
| Drawdowns | Running-peak percent, linear axis, percent labels, zero line (`chart-types.ts:528`; `renderer.ts:608`). | Atlas-specific percent series; no captured ChartStyle equivalent. | Divergent | Raw-price studies/compare flatten autoscale; no anchor option. | High |
| Renko | Close bricks, absolute/1% unit, volume split, source map, no wicks (`chart-types.ts:231`). | Style study with box/ATR/percent/wicks/sources (`22240…:25740`). | Divergent | Wrong across volatility; no ATR/percent/wicks/source/reversal. | High |
| Line break | N-line close break, source map (`chart-types.ts:281`). | Style study with `lb`. | Partial | Close-only; no intrabar/high-low; no projection bars. | Medium |
| Kagi | Close reversal, absolute unit, yang/yin weights (`chart-types.ts:346`; `price-series.ts:611`). | Style study with reversal/style/ATR/percent (`22240…:25742`). | Divergent | Closes not high/low; no ATR/percent; no shoulders/waist; absolute unit not comparable. | High |
| Point & figure | Close box/reversal, absolute unit, X/O strokes, box count in `v`, volume suppressed (`chart-types.ts:431`; `price-series.ts:639`). | Style study with box/reversal/sources/style/ATR/one-step-back (`22240…:25744`). | Divergent | Close-only; no high/low/ATR/percent/one-step-back; stroke weights approximate. | High |
| Heikin Ashi | Recursive transform; candles; studies/source raw; legend raw (`chart-types.ts:88`; `chart.ts:1493`, `:1910`). | HA style with `haStyle` + `showRealLastPrice` (`22240…:23827`, `:24030`). | Divergent | Studies not HA-consistent; legend raw; no real-last-price option. | High |

**Missing chart capabilities:** Range, SVP, TPO, volume footprint as chart styles; footprint data model; session profile presentation. VPVR/VPFR/SVP exist as studies but not chart-style panes.

---

## 5. Drawing inventory

Implemented: 14 tools (`src/core/drawings.ts:40`). Atlas target: ~97 across 12 categories (`docs/08`). The gap is a source/geometry model, not 83 more branches.

| Tool | Current behavior | Gap / required behavior | Severity |
| --- | --- | --- | --- |
| Trend line | Two anchors; optional extend; halo; anchor handles; body drag (`drawings.ts:470`; `renderer.ts:846`). | No angle constraints; no midpoint handle; no alert. | Medium |
| Ray | Two anchors; infinite forward, optional reverse (`renderer.ts:870`; `drawings.ts:512`). | No constraint/label; hit uses 1e6 ray not clip rect. | Medium |
| Horizontal line | One anchor; full width; hit across width (`drawings.ts:487`). | No axis chip/inline price edit/alert. | Medium |
| Vertical line | One anchor; full height. | No time chip/session semantics/alert. | Low |
| Cross | One anchor; both axes. | No axis chips/alert. | Low |
| Parallel channel | Three anchors; normal offset; fill + two lines (`renderer.ts:888`, `:970`). | No inner/median lines, extend, ratio levels; hit checks boundaries not fill. | High |
| Rectangle | Two anchors; fill; inside hit (`drawings.ts:545`). | No 8 handles, rounded corners, label, alert. | Medium |
| Ellipse | Bounding box; fill; normalized hit (`drawings.ts:553`). | No rotation/8 handles. | Medium |
| Triangle | Three anchors; fill; point/edge hit (`drawings.ts:560`). | No edge/midpoint handles, validation, label. | Medium |
| Arc | Three anchors as quadratic Bézier (`renderer.ts:929`); hit samples Bézier (`drawings.ts:439`). | Reference is a three-point circular arc; current curve is not circular. | High |
| Polyline | Variable anchors; Enter/double-click; stroke only. | No smoothing/closure/per-segment style/midpoint edit. | Medium |
| Arrow | Two anchors + arrowhead (`renderer.ts:1038`). | No curved arrow; endpoints capability not painted. | Medium |
| Text | One anchor; fixed box; host prompt (`chart.ts:2947`; `renderer.ts:1116`). | No inline editor/wrap/rich text/rotation. | High |
| Callout | Two anchors; leader + text; host prompt. | No bubble/tail/inline editor/wrap. | High |

**Missing families:** Fibonacci (retracement/extension/fan/arcs/time zones/channel), Gann (fan/box/square/angles), pitchforks (standard/Schiff/modified/inside), patterns (Elliott/XABCD/H&S/triangles/three drives/harmonics), position/forecast/projection/risk-reward, date/price range/measure, highlighter/brush/freehand, notes/markers, price alert line/drawing alert, drawing templates/defaults, multi-select/group/object tree, lock-all/hide-all, clone, per-tool defaults, study-pane drawings, keyboard move/resize, accessible object list.

**Structural drawing gaps:**

- `zOrder` is dead in user paint/hit. `moveDrawingOrder` reorders the array (`chart.ts:3349`), paint uses array order, hit reverses it; serialized `zOrder` can disagree after reload.
- `groupId`/`owner` are serialized but unused for selection/transform/filtering.
- `paneId` is stored but paint clips to main (`renderer.ts:1168`) and projection always uses main scale (`chart.ts:1842`).
- Paint geometry (`renderer.ts:846`), hit geometry (`drawings.ts:470`), and selection (`chart.ts:2656`) are separate implementations; channel/ray/arc/text bounds duplicate.
- Handles are anchors only; no edges/midpoints, rotation, lock-angle, or resize constraints.
- Text/callout use host `onTextRequest`, not an in-canvas editor; text entry is unverifiable without a host.
- Style sliders can emit multiple undo commands; no transaction/coalescing for multi-field or group edits.
- Drawing-only storage deep-validates; chart templates use shallow `isDrawing` (`document.ts:52`) and can carry malformed drawings.

---

## 6. Studies, outputs, panes, alerts

### 6.1 Runtime

`StudyDefinition` is a good declarative contract (inputs/plots/fills/pane/scale/warmup/calculate, `study-types.ts:300`). `StudyEngine.evaluate` runs instances in order and isolates errors (`study-engine.ts:38`). The runtime gaps:

- **`studySource` ignored:** `_evaluateStudies` always passes `_sourceBars()` (`chart.ts:1493`). Renko/Kagi/P&F/line-break evaluate source OHLCV while the renderer samples display indices; HA evaluates raw OHLC. This is the top study correctness bug.
- **Type changes do not re-evaluate:** `setChartType`/`setChartTypeOptions` call `_prepareSeries` only (`chart.ts:3673`–`3722`), leaving previous arrays.
- **Graph unused:** `StudyGraph.order` exists (`study-engine.ts:153`) but `evaluate` never calls it; dependencies are hints, not output bindings.
- **Worker unused:** `StudyWorkerClient` falls back to `evaluateOne` (`:233`); no bundled worker, cancellation, or transferables.
- **Full recompute:** `calculate` runs over all bars; `pushBar` re-evaluates; add/update forces; no per-study revision/tail.
- **No future projection:** `normalizeResult` slices to context length (`:140`); Ichimoku cannot extend past the last bar; no `maxOffset` contract.
- **Ad-hoc visible-range policy:** profiles re-evaluate from `_updateScales` (`chart.ts:1744`); others only on explicit calls; no debounced pass like reference `recalcVisibleRangeStudies` (`22240…:13632`).
- **Dead schema:** `priceLine`, `fillToIntersection`, `crosshairReactive`, band `source`/`fillWhen` accepted but no-op; a script author will assume they work.
- **Unit metadata wrong:** MACD declares `scale:"percent"` (`study-definitions.ts:780`), so axis/legend formats price differences with `%`; CMF/BASE also use percent.

### 6.2 Output contract

| Output | Atlas | Gap / required behavior |
| --- | --- | --- |
| Scalar | line/stepline/line-breaks/step-breaks/histogram/columns/area/area-breaks/cross/circles/step-diamonds | Closed union; no custom renderer; legacy aliases. |
| OHLC/candle | `ohlc`/`candle` with synthetic OHLC; main series beneath source (`study-renderer.ts:782`) | Separate pane uses `drawSyntheticOhlc`; no footprint/volume variant; border style limited to colors. |
| Per-bar channels | colors/dashes/texts/body/wick/border colors (`study-types.ts:140`–`190`) | `dashes` not honored everywhere; no unit/format validation. |
| bgcolor | flags or colors, painted before source (`study-renderer.ts:742`) | Width uses 0.66/cap-13 slot, not full slot; no per-bar alpha. |
| barcolor | whole/body/wick/border resolved (`study-renderer.ts:114`) | Main/non-band only; painters must consult overrides (candle/columns/OHLC/HLC/high-low do). |
| Markers/chars | shapes/locations/sizes/text/background (`study-renderer.ts:461`, `:587`, `:620`) | Hit test duplicates render; collision fields partly unused; no cross-study z-order. |
| Levels/bands/fills | levels, bands, above/below fills (`study-renderer.ts:245`, `:336`) | `fillToIntersection`/`source`/`fillWhen` no-op; fills classify per bar, not exact crossing. |
| Profile | VPVR/VPFR/SVP bins/POC/value area (`study-renderer.ts:306`) | One style; no row labels/anchored range UI; 50k performance unproven. |
| Drawings | line/label/box/table with id/z/pane/owner (`study-types.ts:230`; `study-renderer.ts:1019`) | No hit test/persistence/crosshair; table `crosshairReactive` no-op. |
| Alerts | scalar plot descriptors/operands (`study-alert.ts`) | No OHLC/drawing alerts; no runtime alert output in `StudyResult`. |

### 6.3 Panes, compare, alerts

- `effectiveStudyConfig` resolves placement and warns on incompatible main-pane scales (`study-types.ts:520`); `reconcilePaneLayout` repairs/prunes (`pane-layout.ts:231`). Good foundation.
- Pane `percent` mode is projected as linear and only changes `labelMode` (`chart.ts:1712`–`1717`). If percent-change scaling is intended, it is missing; if formatting is intended, the name belongs outside `PriceScaleMode`.
- `_updatePaneScales` overwrites mode every frame from `log` + mode and ignores manual `min/max` for the main scale id; `createStudyScale`, `applyStudyScaleRange`, `_updatePaneScales`, and `_updateScales` each implement a scale-range variant.
- A/L targets only the primary right scale (`chart.ts:1411`); second left/right scales have no control pair. Shared gutters crowd same-side scales.
- Compare maps OHLCV into the primary domain at the first visible bar (`compare.ts:71`–`130`) and is cached (`chart.ts:818`). It is timestamp-only, has no legend rows, and is wrong on sequence/drawdown charts (source bars vs display bars/percent).
- Alerts keep the provider as source of truth (`chart.ts:928`), paint lines/chips/markers (`renderer.ts:1388`), and expose scalar descriptors (`study-alert.ts`). Missing drawing alerts, OHLC/compare alerts, canvas edit, z-order policy; persisted renderer-switch edge remains (F1 in `docs/reviews/phase-4c-indicator-outputs.md`).

---

## 7. Requirement → implementation → evidence → remaining gap

Each row states the user-visible behavior that must be true. “Evidence” is current proof, not a promise.

| ID | Required user-visible behavior | Implementation | Evidence | Remaining gap |
| --- | --- | --- | --- | --- |
| R1 | Pan/zoom/crosshair produce one coherent frame; no stale x/y. | `invalidate`+one rAF+sync `_frame` (`chart.ts:1659`, `:1817`) | `REPORT.md` §2.4; render tests; frame logs | Aligned mechanism; add painter error boundary/timing tests. |
| R2 | Body and wick share one center at every zoom/DPR; no shimmer. | `deviceCandlePixels` (`bar-width.ts:98`); painters use it (`price-series.ts:104`) | Candle/bar-width tests; `REPORT.md` §1.6 | Partial: vertical edges CSS; hollow `strokeRect`; DPR>2. |
| R3 | DPR 1/1.25/1.5/2/3 and fractional widths have no non-uniform scaling or blank resize. | `LayerStack.resize`, DPR cap 2 (`renderer.ts:409`); sync resize paint (`chart.ts:1616`) | `REPORT.md` §2.2; no DPR goldens | Partial: no exact `hpr/vpr`; CSS stretch; no DPR3. |
| R4 | Each pane clips series/studies/labels/drawings; no gutter bleed. | Per-painter pane clips (`renderer.ts:793`, `:1152`); per-pane gutter clip (`:560`) | pane-clip test; docs/15 | Partial: drawing main-only; alert line starts x=0; label collisions. |
| R5 | Z-order is stable/user-controllable and persists. | Fixed category order; array drawings; study `zOrder` only | Drawing reorder test | Divergent: `Drawing.zOrder` ignored; hit/paint can diverge; no group z. |
| R6 | Study/pane changes repaint only affected sources; crosshair never repaints data. | Booleans (`chart.ts:1659`) | Render/browser probes | Partial: no source/pane mask; study change repaints all. |
| R7 | Malformed bars are rejected/sorted/deduped; streaming finalizes correctly. | `normalizeBars` (`data.ts:144`); `pushBar` (`chart.ts:3891`) | data/stress tests | Partial: no interval finalization/stale/reconnect/gap policy/per-bar revision. |
| R8 | 50k+ bars pan/append without O(n) per tick or stale caches. | Array cap 50k; `append` shifts (`data.ts:595`) | data tests; no 50k pan benchmark | Partial: O(n) cap; no paging/leases. |
| R9 | Resampling is session/DST-aware and deterministic for time/tick/volume/range. | `resampleBars`/`buildTradeBars` (`resample.ts:159`, `:222`) | resample/integration tests | Aligned algorithm; not wired beyond MockFeed; no holidays. |
| R10 | Every chart type transforms correctly; studies/legend read display or explicit source. | `prepareChartSeries` (`chart-types.ts:553`); `_evaluateStudies` ignores `studySource` (`chart.ts:1493`) | chart-type tests; browser no-error matrix | **Blocker:** sequence/HA studies wrong; legend raw. |
| R11 | Renko/Kagi/P&F/line-break expose reference inputs (ATR/percent/absolute, wicks/reversal/source) and rebuild. | Only absolute size/count options (`chart-types.ts:15`) | chart-type tests; Renko size check | Divergent: close-only/absolute/no wicks/source/one-step-back. |
| R12 | HA legend/studies use HA OHLC; optional real last price. | `toHeikinAshi`; legend/studies raw (`chart.ts:1910`) | Transform test only | Divergent: no HA-consistent values/option. |
| R13 | CandleVolume shows volume automatically. | Same painter as candle (`price-series.ts:695`) | Browser no-error | **Blocker:** no volume. |
| R14 | Drawdown keeps percent axis; raw-price studies/compare do not flatten it. | `toDrawdown`; autoscale includes studies/compare (`chart.ts:1764`–`1794`) | Drawdown label check | High: flattening; no anchor; no integration test. |
| R15 | Price/pane scales agree on linear/log/percent/manual and reset policy. | `PriceScale`; `_updatePaneScales`; `_manualRange` | scale/axis-drag tests | **Blocker/High:** dual state; percent ambiguity; no indexed/invert; silent log clamp. |
| R16 | Autoscale fits visible data, honors hidden plots, resets on symbol/timeframe unless locked. | Visible high/low+studies/compare; load clears one range (`chart.ts:1575`) | hidden-plot/scale tests | High: stale pane range survives load; compare domain mapping. |
| R17 | Time ticks cover the plot, avoid overlap, align to calendar/session. | `timeTicks`; fixed 72 px gap; `x > plotWidth` bound (`scale.ts:505`) | time-axis tests | High: left-gutter truncation; fixed gap; no session breaks. |
| R18 | Wheel/pinch zoom anchors under cursor, 10% cap, axis lock. | `classifyWheel`/`zoomAt` | gesture tests; `REPORT.md` §1.2 | Aligned core; time-axis drag/scroll needs validation. |
| R19 | Drawings anchor to data, survive reload, hit accurately, edit with handles. | `screenPoints`, `hitTest`, edit session, command stack | drawing tests; browser all tools; reload | Partial: 14 tools; handles anchor-only; arc wrong; duplicate geometry; host text prompt. |
| R20 | Drawing z/group/pane/owner are real persistent behaviors. | Fields serialized; paint/hit ignore (`renderer.ts:1170`; `chart.ts:2916`) | serialization test | High: dead metadata; no multi/group/study-pane. |
| R21 | One undo per gesture; all chart mutations undoable. | Drawing command stack (`drawings.ts:725`) | 10k fuzz; browser undo | Partial: study/pane/scale/type not undoable; style spam. |
| R22 | Documents validate/migrate deeply and restore drawings/studies/panes/settings/viewport. | `ChartDocumentV1`; shallow drawing parse (`document.ts:52`); no viewport | persistence/round-trip tests | High: malformed templates pass; viewport/replay missing; dual storage. |
| R23 | 41 studies evaluate correctly, isolate errors, show legend/axis values, support scalar/OHLC. | Definitions/registry/engine/renderer | 41-study tests; browser matrix | Partial: full recompute; graph/worker unused; future projection absent; unit metadata. |
| R24 | Study panes have correct bounded/percent/volume/price scales and per-scale controls. | `createStudyScale`/`studyScaleFor`; pane layout | study-config/pane tests | High: percent ambiguity; primary-only A/L; gutters. |
| R25 | Studies emit bars/colors/markers/chars/levels/bands/fills/drawings/alerts with validation. | Rich result contract; renderer; descriptors | output/plot tests | Partial: no custom renderer/alert output/no-op fields. |
| R26 | Compare shows normalized OHLC/line/columns, legend row, correct autoscale. | `buildCompareOverlay`; renderer; autoscale | compare tests/screenshot | Partial: no legend; sequence/drawdown mismatch; timestamp-only. |
| R27 | Crosshair works in every pane and reports that pane’s values. | Overlay main-only; payload main scale (`chart.ts:1991`) | main crosshair only | High: wrong study-pane price; no data window. |
| R28 | Legend/status shows symbol/timeframe/OHLCV/change, hover/last, study/compare/chart-type values. | Demo legend OHLC/change/volume/derived; study rows in pane chrome | browser legend checks | Partial: demo-only; raw OHLC always; no compare/HA; no hover indicator. |
| R29 | Pane chrome resizes/collapses/maximizes/deletes, A/L per scale, indicator rows/settings, no input blocking. | Demo pane chrome + core APIs | pane browser matrix; docs/15 | Partial: demo-only; primary scale only; shared gutters; no canvas titles. |
| R30 | Library embeds via public API; core/render/UI/alerts boundaries enforced. | One package; `browser.ts` leaks internals; demo imports `../../src` | platform tests/exports | High: no UI package; broad surface; no import-boundary lint. |
| R31 | Future script/TS/Pine runtime plugs into studies without renderer changes. | Sync `StudyRuntime`; worker fallback; validation-only plugins | docs/07; study tests | **Missing:** no compile/validate/worker/limits/requests/custom outputs. |
| R32 | Visual regression protects chart types/tools/themes/DPR/pane chrome. | Screenshot hashes only (`verify.mjs:5973`) | visual-manifest.json | **Missing:** no baseline pixel comparison/DPR goldens/vertical-edge audit. |

---

## 8. Architecture findings

### 8.1 Architecture flaws vs missing features

**Architecture flaws:** monolith controller; no render-source registry; coarse invalidation; duplicated painting/hit geometry; dual scale state; ignored `studySource`; unused graph/worker; dead drawing metadata; UI outside package; data feed bypass; public internals.

**Missing features:** 83 drawing tools; Range/SVP/TPO/footprint chart styles; ATR/percent/wick/reversal chart-type options; session breaks/holidays; data window; compare legend; drawing alerts; multi-select/group/object tree; inline text editor; custom themes; plugin execution; worker; localization/RTL; pixel goldens.

### F1. The controller and painter order are the root coupling

`AtlasChart` owns feed, data, prepared series, scales, panes, studies, compare, drawings, selection, pointer state, pan/pinch, axis drag, alerts, replay, persistence, keyboard, a11y, and frame orchestration. `renderer.ts` paints fixed categories. Reference platform’s `DataSource`/`LineDataSource` + pane views give every source identity, revision, pane, z-order, renderer, and hit test (`22240…:21117`, `:21200`; `39352…:1826`, `:2366`). Atlas needs that seam before more inventory: `RenderSource {id, kind, paneId, scaleId, zOrder, revision, paint, hitTest, invalidate}`. The controller becomes a coordinator, not the place where every feature edits.

### F2. Invalidation must be source-aware

Four booleans force full repaints. reference masks distinguish cursor/light/full plus pane/source/axis bits (`22240…:1570`, `:15375`). Define `InvalidationMask {level, panes, sources, axes, layout}` and a reason→mask table. Crosshair = cursor; study style = light + source + pane; tick = light + series + dependent studies; symbol = full. This is prerequisite for render caches and scripting.

### F3. DPR needs exact ratios and device-space primitives

Horizontal candle centers are correct; vertical edges, hollow borders, and text chips are CSS-space. `LayerStack` must store CSS+bitmap sizes, set explicit style dimensions, expose `hpr/vpr`, and use device snap helpers for all price primitives. Test DPR 1/1.25/1.5/2/3 and fractional widths. Until then “pixel parity” is only a horizontal candle claim.

### F4. Scale state needs one representation

Pane `min/max` are projected; `_manualRange` is raw or projected depending on path; `_updateScales` prefers the stale pane value (`chart.ts:1801`). Make raw price the only persisted manual range; project on demand; one `applyPaneScaleState` for main/study; reset explicitly on symbol/timeframe/type. Separate transform (`linear/log/percent/indexed100`) from format (`price/percent/volume`) in the type system.

### F5. Study evaluation must follow the prepared series

`studySource` is documented but ignored (`chart.ts:1493`). Pass display bars when set; include chart type/prepared revision in the cache key; re-evaluate on type/option change. Add integration tests: Renko SMA uses brick closes; HA SMA uses HA closes; switching type updates immediately. This is a wrong-value blocker, not a future optimization.

### F6. Drawing needs a source/geometry model

Flat records cannot scale to 97 tools. Introduce a `DrawingGeometry` produced once and consumed by paint, hit test, handles, stats, and persistence; renderer-owned hit test; edge/midpoint handles; constraints; groups/multi-select; z-order; pane/scale ownership; inline text editor; drawing alerts. `zOrder/groupId/owner/paneId` must become behavior or be removed.

### F7. Study renderer and hit test must share render items

`drawStudy` (`study-renderer.ts:1115`) and `hitTestStudyPlot` (`study-hit-test.ts:95`) duplicate marker/column/area geometry. Produce `StudyRenderItem[]` once per frame and consume it in both; cache by `(study revision, viewport, scale)`. This also gives scripting and accessibility a stable output surface.

### F8. UI must be a package or an explicit contract

The demo is 8,187 lines of UI code and imports internals. Either extract `@terminal/chart-ui` that consumes only `@terminal/charts` exports, or declare a host contract and delete parity claims. Recommended: extract legend, pane chrome, toolbars, settings, alerts, and workspace; keep React out of the canvas; test against package exports only.

### F9. Data boundary is a fixture boundary

`ChartFeed` needs `resolveSymbol`, ranged `loadBars`, `subscribeBars`, `unsubscribe`, and timeframe config. Wire `BarRangeCache`/`FeedRequestManager`; add chunked store/per-bar revision/stale-while-revalidate; keep MockFeed as adapter. Without this, production backfill/streaming cannot be claimed.

### F10. Chart transforms are approximations with misleading options

Renko/Kagi/P&F use closes and absolute units; no wicks/ATR/percent/source/one-step-back. Candle-volume has no volume. Add per-type config schemas (`boxSize/atrLength/percentage/source/wicks/reversal`), validate/clamp, persist, and test hand-computed sequences. Remove the picker entry if a type cannot honor its name.

### F11. Visual evidence is not a gate

`verify.mjs` writes hashes, not comparisons. Add pixelmatch baselines for 20 types × 2 themes, 14 tools, DPRs, multi-pane, chips/gutters/crosshair. Cover vertical edges, hollow bodies, and fractional widths. Keep the hash manifest as an index only.

---

## 9. Staged remediation

### 9.1 Now — correctness/release blockers (1–3 weeks)

| # | Work | Files/functions | Acceptance | Why now |
| --- | --- | --- | --- | --- |
| N1 | Honor `studySource`; re-evaluate on type change. | `chart.ts:_evaluateStudies`, `_prepareSeries`, `setChartType`, `setChartTypeOptions`; `chart-types.ts:prepareChartSeries` | Renko/Kagi/P&F/HA studies follow display; type switch updates now. | Wrong values. |
| N2 | Fix drawdown autoscale. | `chart.ts:_updateScales`; `studyContributesToMainAutoscale`; compare mapping | Percent axis stays −X..0; studies/compare do not flatten. | Unreadable chart. |
| N3 | Unify/reset manual range. | `chart.ts:_manualRange`, `_persistPaneScale`, `_updateScales`, `loadData`, `setSymbol`, `setTimeframe`, `setChartType` | Symbol/timeframe/type reset autoscale unless locked; axis/A/reload agree. | Stale ranges. |
| N4 | Per-pane crosshair. | `_emitCrosshairIfChanged`, `_handlePointerMove`; `drawOverlay`; payload | Study pane shows its price/value; horizontal only there; data window. | Wrong factual value. |
| N5 | Tick bounds + zoom center. | `scale.ts:ticksForCandidate`; `chart.ts:zoom` | Labels cover full plot with left gutter; keyboard zoom centered. | Visible missing labels. |
| N6 | Real candle-volume or remove. | `price-series.ts:PRICE_SERIES_PAINTERS`; `drawStudyBands` | Selecting it paints volume; no duplicate study histogram. | Type lies. |
| N7 | Z-order consistency. | `drawDrawings`, `_drawingAt`, `moveDrawingOrder` | Bring/send changes paint+hit; reload persists. | Wrong selection. |
| N8 | Correct percent unit metadata. | `study-definitions.ts` MACD/CMF/BASE; `formatStudyValue` | MACD axis/legend shows price difference, not `%`. | Wrong units. |
| N9 | Reset pane ranges on load; fix projected fallback. | `chart.ts:loadData`, `_persistPaneScale`, `_updatePaneScales` | No stale range after reload/symbol; log toggle cannot reinterpret. | Same scale family. |
| N10 | Regression tests + visual gate. | unit/integration/browser; pixelmatch | Tests fail before/pass after; 1 px candle/chip regression fails CI. | Prevents re-breakage. |

**Release rule:** no “20/20 chart types” or “pixel parity” claim until N1–N4, N6, N7, N10 close.

### 9.2 Next — architecture hardening (4–8 weeks)

| # | Work | Design | Exit criterion |
| --- | --- | --- | --- |
| A1 | Split controller. | Model, viewport, input, scheduler, drawing/study/alert controllers, persistence; `AtlasChart` facade. | No >1k-line core file; input handlers do not own models. |
| A2 | `RenderSource`/pane-view registry. | Series/compare/studies/drawings/alerts/crosshair as sources with pane/scale/z/revision. | One paint/hit comparator; adding a source does not edit `drawData`. |
| A3 | Typed invalidation. | Mask + reason table + per-source revisions. | Crosshair test shows no data repaint; frame logs show minimal layers. |
| A4 | Device-space rendering. | Exact CSS/bitmap ratios; snap helpers; convert all primitives/hollow borders. | DPR 1–3 goldens; integer vertical edges. |
| A5 | Study engine v2. | Per-study cache, dependency outputs, incremental tail, future offset, debounced visible pass, worker cancellation/transfer. | 50k/50 studies pan budget; sequence/HA correct; deterministic fallback. |
| A6 | Drawing source model. | Shared geometry, renderer hit test, 8/midpoint handles, constraints, groups, z-order, inline editor, alerts, pane/scale. | Wave 2 tools add definitions/geometry only. |
| A7 | Scale v2. | Raw manual range; transform/format split; modes/indexed100/invert/lock; independent gutters/per-scale controls. | Axis/A/L/reload agree; no stale range. |
| A8 | Data pipeline. | Ranged/subscribed feed, symbol metadata, chunked store/per-bar revision, wired caches. | Backfill/append/prepend/reconnect/stale tests pass. |
| A9 | UI package. | Extract legend/chrome/toolbars/settings/alerts/workspace; package-only imports. | Demo is thin; host contract test passes. |
| A10 | Visual/perf CI. | Goldens, tool matrix, 50k benchmark, memory/listener soak, axe. | CI catches pixel/perf/a11y regressions. |

### 9.3 Later — scripting and 100-tool scale (8–16 weeks)

| # | Work | Design | Exit criterion |
| --- | --- | --- | --- |
| L1 | Script runtime. | Compile/validate/execute/dispose; worker sandbox; deterministic inputs; output validation; limits. | 5 reference scripts responsive; errors isolated. |
| L2 | Source graph/study-on-study. | `DataSource` graph/revisions; output bindings; multi-timeframe `request`; lookahead policy. | Script consumes another series; tail-only re-eval. |
| L3 | Runtime drawings/alerts. | Owner/pane/z/identity; transient/persist option; hit test/data window. | Script drawings crosshair/hit without user drawing persistence. |
| L4 | 100-tool scale. | Spatial index, geometry cache, virtualized object tree, groups, templates, keyboard transforms, migrations. | 100+ drawings under budget; object tree responsive. |
| L5 | Sessions/exchange. | Holidays, session breaks, extended hours, settlement, per-symbol timezone/DST. | Fixtures match calendars; separators render. |
| L6 | Replay/alerts/collab hardening. | Replay clock/no look-ahead, alert at cursor, autosave/undo transactions, conflict policy. | Replay+alerts+studies agree at every cursor. |

**Sequencing rules:** no Wave 2 drawings/chart styles before A2/A6; no worker before A5 cache; no DPR claim before A4/A10; no scripting before L1/L2; no duplicate UI; preserve DOM-free core.

---

## 10. Test and evidence plan

| Area | Required tests |
| --- | --- |
| Geometry | Spacing 0.5–400 × DPR 1/1.25/1.5/2/3 × 1,000 phases: body/wick center, integer device edges, vertical top/bottom, hollow inner border. |
| Layout | 0/1/10 panes, left/right/both gutters, collapse/maximize, scroll; clip/label bounds. |
| Scales | Percent/log/manual round-trip; raw/projected persistence; reset on symbol/type; indexed100/invert; log warning; axis drag at DPR. |
| Time | Left/right gutters, fractional widths, DST/month/year, one-bucket fallback, measured label collisions. |
| Prepared series | Renko/Kagi/P&F/line-break maps; HA study source; type-switch re-evaluation. |
| Studies | 41 warmup/gap fixtures; hidden plot scale; future projection; profile visible range; worker vs native. |
| Drawings | 14 tools create/hit/handles/constraints; true arc; z-order paint/hit; group transform; inline text; malformed doc rejection. |
| Scheduling | Crosshair no data dirty; study style only source+pane; 20 synchronous wheels → 1 frame; resize synchronous paint. |
| Visual | 20 types × dark/light × DPR 1/1.5/2; 14 tools; multi-pane; compare/alerts; chips/gutters/crosshair; pixelmatch diffs. |
| Performance/a11y | 50k bars, 10 studies, 500 drawings, p95 frames, long tasks, memory soak; axe/focus/live-region/contrast. |

Preserve bundle hashes/line refs, before/after probes, goldens/diffs, dirty-layer logs, and a capability manifest that separates implemented/tested/visually verified/migrated. A menu item is not coverage.

---

## 11. Appendix

### A. Core map

| Concern | Files/functions |
| --- | --- |
| Facade/controller | `src/chart.ts` (`_frame`, `_updateScales`, `_updatePaneScales`, `_evaluateStudies`, `_handlePointerDown`, `_handleWheel`, `_renderState`) |
| Layers/layout | `src/render/renderer.ts` (`LayerStack`, `computePaneLayout`, `drawGrid`, `drawData`, `drawDrawings`, `drawOverlay`) |
| Transforms | `src/core/chart-types.ts` (`prepareChartSeries`, `buildRenko`, `buildLineBreak`, `buildKagi`, `buildPointFigure`, `toHeikinAshi`, `toDrawdown`) |
| Painters | `src/render/price-series.ts` (`PRICE_SERIES_PAINTERS`, `paintCandleGlyphs`, `paintColumns`, `paintBarGlyph`, `paintKagi`, `paintPointFigure`) |
| Geometry | `src/render/bar-width.ts` (`alignedCandlestickWidth`, `alignedWickWidth`, `deviceCandlePixels`, `deviceBarPixels`, `deviceSlotPixels`) |
| Scales | `src/core/scale.ts` (`PriceScale`, `TimeScale`, `CoordinateSpace`, `timeTicks`) |
| Data | `src/core/data.ts` (`normalizeBars`, `DataStore`, `BarRangeCache`, `FeedRequestManager`, `MockFeed`); `resample.ts` |
| Panes | `src/core/pane-layout.ts` (`reconcilePaneLayout`, `setPaneScaleRange`, `parsePaneLayout`) |
| Studies | `src/core/study-*.ts`; `src/render/study-*.ts` |
| Drawings | `src/core/drawings.ts` (`DRAWING_TOOLS`, `screenPoints`, `serializeDrawingDocument`); `src/core/drawing-geometry.ts` (`DrawingGeometry` paint/hit/handles); `src/core/drawing-source.ts`; history in `src/core/history.ts` |
| Alerts | `packages/alerts-core/src/*`; `src/core/alert-line.ts`; `src/core/study-alert.ts` |
| UI | `demo/ui/*`, `demo/styles/*`, `scripts/verify.mjs` |

### B. Reference platform evidence index

| Claim | Evidence |
| --- | --- |
| Invalidation levels/masks | `22240…:1570`, `:4062`, `:4572`, `:5728`; `REPORT.md` §1.3 |
| Two canvases/pane, axis canvases, full base repaint | `REPORT.md` §1.1, §1.4 |
| Bitmap `hpr/vpr` | `61048…:163`–`179`; `59105…:7352` |
| Candle center/parity | `39352…:2010`–`2020`, `:2053`–`2096`; `98550…:178`–`197` |
| Wheel/zoom/threshold | `REPORT.md` §1.2; `22240…:11703` |
| Time scale limits/rounding | `22240…:11381`, `:11705`, `:11720` |
| Price scale modes/properties | `22240…:9267`, `:9306`, `:9364` |
| Chart style inventory | `22240…:24397`, `:25702` |
| Renko/Kagi/PnF/LineBreak options | `22240…:25740`–`25744` |
| HA real-last-price | `22240…:23827`, `:24030` |
| DataSource/LineDataSource/pane views | `22240…:21117`, `:21200`, `:21857`; `39352…:1826`, `:2366` |
| Study legend/display targets | `22240…:12506`, `:23497`, `:23509` |
| Visible-range recalc reasons | `22240…:13632` |

### C. Inventory

| Category | Atlas | Target | Note |
| --- | --- | --- | --- |
| Chart types | 20 | 20+ (Range/SVP/TPO/VolFootprint) | Several transforms approximate. |
| Studies | 41 native | 41 + custom/runtime | Rich output, full recompute. |
| Drawings | 14 | ~97 | Source model incomplete. |
| Themes | 4 fixed | Theme/settings | No custom registration. |
| Panes | Main + study + volume band | Arbitrary stack, per-pane scales/axes | No per-pane canvas/axis. |
| Workspace | 8 presets + flexible | Multi-chart | Demo-only. |
| Alerts | Price line + scalar plot marker | Broader conditions/delivery | Drawing alerts missing. |

### D. Open validation questions

1. Does reference evaluate HA studies on HA OHLC or raw OHLC? `haStyle` proves a dual display, not the study data path.
2. Does dragging the reference time axis scroll or zoom? Atlas zooms; captured probes cover plot drag/wheel, not the axis strip.
3. Exact hit tolerance/handle set for each drawing tool; Atlas uses 6 px and anchors only.
4. Does pane percent scale mean percent change, indexed-to-100, or formatting of percent-valued outputs? Atlas conflates them.
5. Exact vertical body/hollow-border device rules at DPR 1.25/1.5; the capture proves device-space drawing but did not audit vertical edges.

**Bottom line:** the bones are right — DOM-free core, prepared series, pane/scale model, one-rAF atomicity, device candle centers, data-space drawings, rich study outputs. Ownership is wrong: render sources, drawing sources, study runtime, scale state, data ranges, and UI meet in the wrong places. Fix wrong values now; then make source/invalidation/drawing/study boundaries explicit. Adding 83 drawings, four chart styles, or scripting before that multiplies coupling rather than extending the architecture.
