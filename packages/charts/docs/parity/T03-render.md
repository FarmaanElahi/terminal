# T03 — Render source, invalidation, DPR

**Status:** analysis corrected; T03a + T03b implemented; awaiting Gate A/B
**Owner:** T03 research sub-agent
**Verifier:** independent verifier (Gate A review: `docs/parity/reviews/T03-analysis.md`)
**Roadmap:** `docs/18-production-grade-roadmap.md` (F3)
**Execution board:** `docs/19-tradingview-parity-execution.md` (T03)
**Baseline:** `0392189` for evidence line references; T03a starts from `0cdc087`; T03b starts from `da93788`. Re-checks must use committed blobs, not the dirty worktree.
**Evidence window:** 2026-10-24, public TradingView chart + captured bundles
**Correction round:** 2026-10-24, docs/design only; fixes F1–F11 applied
**T03a:** 2026-10-24, render-source/invalidation/DPR foundation; committed `da93788`
**T03b:** 2026-10-24, source migration and item/projection caches; committed `6672757`
**T03c (incremental):** 2026-10-24, `PriceScale`/`TimeScale` revision counters added and wired into `FrameScope`

## 1. Scope and questions

### In scope

- TradingView canvas topology and the render-source / pane-view model.
- Source z-order and the boundaries of each invalidation class.
- The cursor-only paint path: where it stops and why the target sometimes repaints the base redundantly.
- Device-pixel and canvas strategy at DPR 1, 1.25, 2, 3.
- Cache/update identity for series, study, and drawing render items.
- Paint/hit-test consistency mechanisms.
- Atlas gap map and a minimum `RenderSource` + pane-view registry design.

### Out of scope

- Implementing the design, changing source/tests/config, committing.
- Study math and study output correctness (T05).
- Drawing tool inventory and geometry correctness beyond render-source seams (T08).
- Feed/range-request behavior (T01) and chart-type transforms (T04).
- Any claim about live TradingView behavior not supported by the capture, the focused artifacts, or the local controlled replay.

### Questions

| ID | Question |
| --- | --- |
| Q1 | What render sources and z-order levels exist, and where are their invalidation boundaries? |
| Q2 | How does TradingView avoid repainting data when only the crosshair moves? |
| Q3 | What is the device-pixel/canvas strategy at fractional DPR (1, 1.25, 2, 3)? |
| Q4 | What are the cache keys for series/study/drawing render items? |
| Q5 | How are paint and hit-testing kept consistent? |
| Q6 | What is the minimum `RenderSource`/pane-view registry Atlas needs, and how should typed invalidation work? |

### Method and clean-room note

Static analysis used REA `analyze_javascript_application` with `source_paths` limited to one bundle per call; no whole-capture analysis. Runtime observation used an ad-hoc Playwright probe against the public chart. Both are behavior/architecture evidence only: no source, asset, or screenshot is copied into Atlas. The proposed interfaces in §4 are original designs informed by observed behavior, not ports of target code.

### Correction round map (F1–F11)

| Fix | Where applied |
| --- | --- |
| F1 crosshair/gate | §2.3 matrix + pixel diff, §3.0 Q2, §3.4 `Cursor` row, §3.5, §4.6 `hover`, §4.11 |
| F2 item-cache/viewport | §4.7 family policies + event matrix, U4 |
| F3 `RenderTarget`/clear | §4.3, §4.4 (stage A/B, `beginFrame`, target rank), §4.5 band invariant, U2/I1 |
| F4 hit comparator | §3.8, §4.4 rule 3, U2/U8/U9 |
| F5 view/registry contract | §4.3 (`RenderTarget`, `RenderRevisions`, `SourceInvalidation`, `RenderItem`, `AxisScope`, aliases), §4.4 (`registerView`, `FramePlan`, one `beginFrame`) |
| F6 mask attribution | §2.2 rows, §3.4 product vs pinned table, §4.6 note |
| F7 z-order description | §2.2 row, §3.3 (multi-pass, unresolved interleaving) |
| F8 `updateLast` scope | §4.2 row, §4.7 bullet (unused in `src`; `pushBar` uses `upsertLast`) |
| F9 retained probe/pan counts | §2.3, §6 (`.parity-evidence/verify-t03/`; verifier vs analyst counts) |
| F10 DPR budget | §4.8 items 8–9, U10/E1 |
| F11 dirty baseline | front matter, §6 commands/limitations |

Review §7.3 seams are covered by: target/clear (§4.4), multi-target views (§4.3/§4.4), undefined types (§4.3), revision granularity (§4.3/§4.7), hit comparator (§4.4), z-order band invariant (§4.5), cache viewport key (§4.7), error boundary (§4.4 rule 8), DPR budget (§4.8).

## 2. Evidence

### 2.1 Artifact identity

All bundles are from `.parity-evidence/tradingview/2026-10-24/js/` (git-ignored). SHA-256 is over the exact captured bytes.

| Bundle | Bytes | SHA-256 | Role in this track |
| --- | ---: | --- | --- |
| `22240.69a6062e1d9b14715f04.js` | 1,361,192 | `5d998c7add3317cb1426f64f11c12306469eb78b5bdbd5c03f12e1a0f0952318` | Pane widget, canvas creation, source paint order, frame scheduler, mask dispatch |
| `10092.70cacd274cf1bfba0c53.js` | 130,907 | `8c3640b9a7c3505441183a3307e0608d53185daa28f634cb28c57b493ded0019` | `InvalidationLevel` / `InvalidationMask` implementation |
| `61048.b8723c3821cd58e57010.js` | 9,572 | `e564c00c58b6b1300106460cd9d08a3b290e727519daa3c5022d94a42f025621` | Fancy-canvas bitmap binding and media/bitmap rendering scopes |
| `39352.3680b0534170e40db4e9.js` | 172,871 | `ec7ab16cf38f5d3fc9e575c6b7c1c2324a1e4a5ed83132488bc81244c619204a` | Series pane views, item arrays, candle renderer, source sort |
| `59105.a2b87494facb37679f7a.js` | 343,246 | `8c4d2fdcc8338082ee93d9dc61f2f1a77ccc48ce0bae6424c8d7f06a2a38e4e5` | Canvas helper module, `createBoundCanvas`, `getBindingRenderingInfo` |
| `86500.81454376bfc04254a64c.js` | 20,229 | `da4e3e04f6d7f2738a88beea305cdeab4d96a62277339cfba70aacc896cfec56` | `StudyPaneViewInplaceUpdatable` incremental update/cache |
| `59000.b41d687c9d2c6a87c495.js` | 177,990 | `805ff089fc1db4cf1c3b5022a05d8c0f52d436e10cfad2f1e34bbfc5f35b029e` | Study `_createViews` and plot-view z-order assignment |
| `studies.6e4807d695c2b31d2cde.js` | 213,162 | `28667ffbc2872e01593f09ce74d0f1c08abaa00d21d143379a4f0de4de1acd99` | Device-pixel width helpers and renderer base classes |
| `chart-renderer.76c284d6bf44b2659fc0.js` | 52,749 | `86d7944456dbccbd61fb15ec18b932c06efd8224292f9b64448167eb83979725` | App-level chart API; negative result: no canvas/invalidation symbols |
| `main_chart.567b79df292f502504e5.js` | 124,364 | `7f54fb968e55668d78a81428795507dba1ec60ce97c724ed93e5e12c6eb1bf8b` | App bootstrap; negative result: no render loop |

Capture root digest (directory artifact): `ba1ba1cf9492b1678b7fcc72a48811c2e6f30494e3c806d96667024d0a07ae3f`.
`network.json` independently records the same file SHA-256 values and the public `static.tradingview.com/static/bundles/...` URLs.

### 2.2 Evidence ledger

Offsets are character indices in the decoded bundle for the recorded SHA; they are reproducible with a literal `find` on that file.

| Claim | Evidence | Authority | Confidence | Limitations |
| --- | --- | --- | --- | --- |
| Each pane owns a base canvas (`data-name="pane-canvas"`) and a top canvas (`data-qa-id="pane-top-canvas"`), created via `createBoundCanvas` | `page.html` canvas tree; live probe; `22240…@352713` | `shipped-artifact` + `controlled-replay` | observed | Public build only; hidden panes not captured |
| Each price scale owns two canvases (`z-index:1` ticks, `z-index:2` labels) and the time axis owns two plus a corner canvas | `page.html`; live probe inventory | `shipped-artifact` | observed | 21 canvases include watchlist/mini-chart widgets; only 7 belong to the main chart surface |
| Invalidation levels are exactly `None=0, Cursor=1, Light=2, Full=3` | REA `ev_e0fd0129c5236c88c09516f2825f216f020ddd92205518d8fdb03d030aa1e383`; `10092…@565` | `shipped-artifact` | observed | Names minified around the enum but exported names are intact |
| The mask carries a global level, per-pane `{level, legendWidgetInvalidated}`, left/right price-scale levels, a time-scale record `{level, animations, invalidateStubs}`, pane-order and resize-lock flags, and validation actions | `10092…@565` | `shipped-artifact` | observed | Does **not** contain `autoScale` or typed time-scale operations; those are in the pinned open-source reference, not this product class |
| The pinned open-source mask adds `PaneInvalidation.autoScale` and typed time-scale operations (`FitContent`, `ApplyRange`, `ApplyBarSpacing`, `ApplyRightOffset`, `Reset`, `Animation`, `StopAnimation`) | lightweight-charts `b2ce010e…`, `src/model/invalidate-mask.ts` | `historical-reference` | observed | Open-source subset; not proof the product uses the same typed ops |
| The frame scheduler merges masks into one rAF and gates scheduling on the widget's `visible` watched value; `document.hidden`/`screen.isShown()` in the observed handler only feed the timings meter | `22240…@962908`, `@941743`, `@918576` | `shipped-artifact` | observed | Tab-hidden scheduling behavior is not established |
| Pane paint repaints the base only when `level > Cursor`; the top canvas is cleared and repainted whenever the pane has state | `22240…@283540` (guard), `@283797` (base), `@284075` (top) | `shipped-artifact` | observed | Collapsed-pane branch also requires `Full` |
| Axis widgets repaint base ticks only for `> Cursor`; the axis top canvas is always cleared/repainted | `22240…@219379` (pane price-axis widget), `@362452` (time axis widget) | `shipped-artifact` | observed | Exact hover-highlight cost on axis base is small but nonzero (live probe) |
| Base paint order is multiple passes over source groups: grid source, watermark, custom Background, general, custom Foreground, phantom, trading, custom Topmost; label, selection and hover passes are interleaved late. Exact phase interleaving is unresolved | `22240…@304586` (`_drawSources`) | `shipped-artifact` | observed | Do not read this as one linear pipeline; `sourcesByGroup()` internals are in another chunk |
| Sources sort by ascending `zorder()` inside each pass; custom layers are Background/Foreground/Topmost; the multipane comparator special-cases above-series sources and pane index; reserved label/event/line-tool/alert bands start at 10,000,001 | `39352…@38371` (`sortSources`), `22240…@304586` | `shipped-artifact` | observed | Per-study `usePlotsZOrder` mapping observed in code, not visually |
| Study plot and filled-area views receive explicit z-order slots when `usePlotsZOrder` is set | `59000…@119567` (`_createViews`) | `shipped-artifact` | derived | Slot-to-visual mapping not exercised live |
| Crosshair is a data source painted on the pane top canvas, after `topPaneViews`; active line tools paint above it | `22240…@284075`, `@303935` | `shipped-artifact` | observed | Line-tool renderer bundle is not in the capture |
| Sub-bar crosshair movement produced **zero** operations on the pane base canvas; bar-boundary and leave paths produced **1,173 base fillRects + 1 full composite clear** with **0 changed base pixels** | Live probe `2026-10-24`, JSON retained at `.parity-evidence/verify-t03/tv-hover-matrix.json`, `tv-leave-matrix.json`, `tv-pixels.json` | `controlled-replay` | observed | Public chart, AAPL 1D, headless Chromium; header/outside leave varied with prior hover state |
| An 8-step pan drag produced `11,232` base fills, `10` full composite clears and `14` top clears in the verifier run; the analyst run produced `10,085 / 9 / 13` | `.parity-evidence/verify-t03/tv-base-ops.json` | `controlled-replay` | observed | Frame/step-count dependent; not a universal per-step number |
| Bitmap sizing prefers `ResizeObserver` with `{box:"device-pixel-content-box"}`; fallback listens to DPR changes and snaps both element edges to device pixels | REA `ev_d4c600c0ae1cd73cf80e63c069c3a031d455a5b1e8f33ee433641bdda0713532`; `61048…@5477`, `@6312` | `shipped-artifact` | observed | Browser support matrix not tested |
| `hpr`/`vpr` are derived as `bitmapSize / mediaSize`, not from `window.devicePixelRatio`; media scope applies `scale(hpr,vpr)` | `61048…@7950`; `59105…@318512` (`getBindingRenderingInfo`) | `shipped-artifact` | observed | Ratios can be slightly non-uniform at fractional DPR |
| Measured backing stores: DPR 2 → 1940×1782; DPR 1.25 → 1213×1115; DPR 3 → 2910×2676 for a 970×~891 CSS pane; resize round-trips exactly | Live probe (`tv-force-dpr-*.json`, `tv-resize-*.json`) | `controlled-replay` | observed | Headless Chromium with `--force-device-scale-factor`; real-device matrix still open |
| Candle widths are computed in bitmap space with parity matching; wick width is parity-matched to the body; line widths use `floor(pixelRatio)` | REA `ev_4d74417f299cbdf104186a3b9f82ef94c390d96fcbce470e011a2cdc9f4cae03`; `39352…@70129`; `studies…@22088`, `@22446` | `shipped-artifact` | observed | Formula behavior verified against Atlas's existing port, not pixel-diffed against TV |
| Series pane views cache item arrays behind an `_invalidated` flag and rebuild lazily in `renderer()` | `39352…@90472`, `@90932` | `shipped-artifact` | observed | Item rebuild triggers are spread across event wiring |
| Study views ignore `HoverChange`, merge `{firstIndex, clearData}` per data source, patch items from `firstIndex`, and rebuild fully only on shape change/clear | REA `ev_4d74417f299cbdf104186a3b9f82ef94c390d96fcbce470e011a2cdc9f4cae03`; `86500…@11789`, `@12621`, `@12828` | `shipped-artifact` | observed | Base class behavior; individual study overrides not all inspected |
| Renderers own both `draw` and `hitTest` over the same item list; composite hit test walks renderers in reverse and prefers higher `target()` priority | `39352…@70129`; `studies…` composite renderer; live code read | `shipped-artifact` | observed | Hit priority values not fully enumerated |
| Atlas currently uses four chart-global canvases with a fixed painter sequence | `renderer.ts:377`, `:384`, `chart.ts:1817` | `analyst-inference` | observed | Direct source read; no runtime instrumentation in-repo |
| Atlas caps DPR at 2 and uses a uniform `setTransform(dpr)` against a rounded backing store | `chart.ts:1622`, `renderer.ts:409`–`:433` | `analyst-inference` | observed | Direct source read |
| Atlas has no render-source registry, typed mask, or render-item cache | `src/render`, `src/chart.ts` search; `tests/` inventory | `analyst-inference` | observed | Direct source read |
| Pinned open-source reference reproduces the same enum, per-pane mask and base/top paint guard; the product build adds price-scale maps, pane-order and legend-layout fields | lightweight-charts commit `b2ce010e4ad59f6556c9ed60e2b2b30feccdd2d1` (`v5.2.1`), `src/model/invalidate-mask.ts`, `src/gui/pane-widget.ts` | `historical-reference` | observed | Open-source subset; not proof of the proprietary product's full behavior |
| Official docs describe bitmap vs media coordinate spaces, z-order (below/same/above series), and integer bitmap snapping | [Canvas rendering target](https://tradingview.github.io/lightweight-charts/docs/plugins/canvas-rendering-target), [Pixel perfect rendering](https://tradingview.github.io/lightweight-charts/docs/plugins/pixel-perfect-rendering), [Series primitives](https://tradingview.github.io/lightweight-charts/docs/plugins/series-primitives) | `external-service` | observed | Docs are for Lightweight Charts, not the Advanced Charts product |

### 2.3 Live observation method and measurements

Capture baseline: headless Chromium, 1440×1000, DPR 1, en-US, UTC (the committed capture). For T03, two additional local-only probes were run against `https://www.tradingview.com/chart/`:

1. **Layer/paint probe** — wrap every 2D context returned by `HTMLCanvasElement.prototype.getContext`, count `clearRect`, `fillRect`, `strokeRect`, `fill`, `stroke`, `fillText`, `drawImage` and `setTransform` per canvas, then drive pointer moves and a pan drag. Identify full-canvas clears separately from ordinary primitives.
2. **DPR probe** — launch Chromium with `--force-device-scale-factor=N`, read pane canvas `width`/`height`, CSS box, inline style and a `ResizeObserver({box:"device-pixel-content-box"})` reading; repeat after viewport resize and restore.

Both scripts and raw JSON are local-only; no screenshots or target assets are committed. Importantly, Playwright's `deviceScaleFactor` option emulates DPR but in headless Chromium reports `devicePixelContentBoxSize` in CSS pixels; `--force-device-scale-factor` reports true device pixels. That explains the earlier baseline note that "headless DPR emulation did not populate the device-pixel content box" — it populated it with media pixels. TradingView followed the box in both cases, which is itself evidence that the binding trusts the observer, not `window.devicePixelRatio`.

**DPR matrix (main pane, 1440×1000 viewport):**

| Scale flag | `window.devicePixelRatio` observed | Pane CSS | Pane bitmap | Observed device box | Effective hpr / vpr |
| --- | --- | --- | --- | --- | --- |
| 1 | 1 | 970×891 | 970×891 | 970×891 | 1 / 1 |
| 1.25 | 1.0000000149 | 970×892 | 1213×1115 | 1213×1115 | 1.250515 / 1.25 |
| 2 | 1 (headless quirk) | 970×891 | 1940×1782 | 1940×1782 | 2 / 2 |
| 3 | 1 (headless quirk) | 970×892 | 2910×2676 | 2910×2676 | 3 / 3 |

Resize round-trip at DPR 2: `970×891 → 1940×1782`, `710×751 → 1420×1502`, restore `→ 1940×1782`. At DPR 1.25: `970×892 → 1213×1115`, `710×752 → 888×940`, restore `→ 1213×1115`. Inline styles always matched the CSS box exactly (`970px`×`891px`, etc.), so bitmap-to-CSS scaling equals the observed device ratio rather than an arbitrary host stretch.

**Cursor/paint matrix at DPR 1** (pane 970×891, bar slot 8–16 CSS px; retained under `.parity-evidence/verify-t03/`). Counts are deltas over one interaction; "base full" is a full-canvas `globalCompositeOperation="copy"` fill, not `clearRect`.

| Interaction | Base `fillRect` | Base full clear | Base `clearRect` | Top clears | Result |
| --- | ---: | ---: | ---: | ---: | --- |
| +1 px, same bar | 0 | 0 | 0 | 1 | top only |
| +2 / +4 / +8 px, same bar | 0 | 0 | 0 | 1 | top only |
| +16 px, bar boundary | 1,173 | 1 | 0 | 2 | base repaint, identical pixels |
| +32 px, bar boundary | 1,173 | 1 | 0 | 2 | base repaint, identical pixels |
| leave to price axis | 1,173 | 1 | 0 | 1 | base repaint, identical pixels |
| leave to time axis | 1,173 | 1 | 0 | 1 | base repaint, identical pixels |
| re-enter | 1,173 | 1 | 0 | 2 | base repaint, identical pixels |
| leave to header / far outside | 0 or 1,173 | 0 or 1 | 0 | 0 or 1 | prior hover state/frame dependent |
| pan drag, 8 steps | 11,232 | 10 | 0 | 14 | one full clear-and-redraw per data frame |

The pattern is reproducible: sub-bar cursor motion is top-only; bar-boundary and leave paths repaint the full base. A pixel diff across the same move shows **0 changed base pixels** and **1,283 changed top pixels** (`tv-pixels.json`: the base pixel hash is identical before, during and after hover). The base repaint is therefore redundant work with identical output, not a visible data redraw.

The exact mask producer was not instrumented. The base repaint correlates with the hovered-bar/source change, and those frames pass the `> Cursor` guard (at least `Light`). The guard and top-canvas separation are real; "cursor movement is always `Cursor`" is not.

Axis behavior follows the same split (`tv-axis-matrix.json`): sub-bar moves repaint only `price-axis-2` and `time-axis-2`; bar-boundary/leave frames repaint `price-axis-1` (27 labels), `pane-base` (1,173 fills) and, on a leave to the time axis, `time-axis-1` (8 labels).

Pan counts are step/frame dependent: the verifier run produced `11,232 / 10 / 14`; the analyst run produced `10,085 / 9 / 13`. Both are the same behavior, not a stable per-step constant.

**Retained local evidence:** `.parity-evidence/verify-t03/` contains `probe.mjs`, `hover-matrix.mjs`, `axis-matrix.mjs`, `leave-matrix.mjs`, `pixels.mjs`, `dpr.mjs`, `dpr-mode.mjs`, and the matching `tv-*.json` files. The directory is git-ignored; no screenshots or target assets are committed.

### 2.4 Public and pinned references

- Canvas target / media vs bitmap / pixel ratios: <https://tradingview.github.io/lightweight-charts/docs/plugins/canvas-rendering-target>
- Integer bitmap snapping helpers (`positionsLine`, `positionsBox`, default widths): <https://tradingview.github.io/lightweight-charts/docs/plugins/pixel-perfect-rendering>
- Primitive views, renderers and z-order (`below`, `normal`, `top`): <https://tradingview.github.io/lightweight-charts/docs/plugins/series-primitives>
- Pane primitives: <https://tradingview.github.io/lightweight-charts/docs/plugins/pane-primitives>
- Pinned architecture reference: `tradingview/lightweight-charts@b2ce010e4ad59f6556c9ed60e2b2b30feccdd2d1` (`v5.2.1`), files `src/model/invalidate-mask.ts`, `src/gui/pane-widget.ts`, `src/gui/canvas-utils.ts`, `src/renderers/ipane-renderer.ts`, `src/model/pane-hit-test.ts` (all fetched from the pinned commit, not `master`).
- Ordering caveat: the pinned reference's top pass is `clear → crosshair → top views`; the product build is `clear → top views → crosshair → active line tools`. §3.3 uses the product order; the pinned reference is a subset, not an exact ordering match.

## 3. TradingView behavior model

### 3.0 Answers at a glance

| Q | Answer |
| --- | --- |
| Q1 | Per pane: a base canvas plus a top canvas; per axis: a base canvas plus a top canvas. Sources are painted in multiple passes over background/general/foreground/topmost groups; within each pass, ascending `zorder()`. Invalidation is a four-level mask (`None/Cursor/Light/Full`) resolved per pane and per price scale, plus time-scale, pane-order and legend-layout state. |
| Q2 | The crosshair lives on the top canvas and base painting is guarded by `level > Cursor`; axis crosshair labels are on axis top canvases. **Sub-bar** cursor motion is top-only (0 base ops); bar-boundary/leave paths in the target trigger a redundant full base repaint (1,173 fills, identical pixels) because a hover/source change produces at least `Light`. Atlas will keep hover top-only unless a source declares a base-affecting hover change (intentional improvement; see §4.6). |
| Q3 | Bind each canvas with `device-pixel-content-box` (fallback: DPR media query plus edge-snapped rect math), derive exact `hpr`/`vpr` from `bitmap/media`, expose media and bitmap rendering scopes, and snap every primitive in bitmap space. Measured backings were 1×, 1.25×, 2× and 3× with no CSS stretch; a pixel-area budget governs extreme displays. |
| Q4 | Item arrays are rebuilt lazily behind a view `_invalidated` flag. Identity is the tuple of data revision/invalidation (`firstIndex`, `clearData`), viewport window, price scale, style/plot index and item alignment by `timePointIndex`; there is no single serialized key. Main series and studies use different windowing policies (see §4.7). |
| Q5 | A renderer owns both `draw` and `hitTest` over the same item list; composite hit testing walks renderers in reverse and uses a `target()` priority, so hit order is the reverse of paint order. |
| Q6 | Minimum: a `RenderSource` (identity/pane/scale/z/revision) plus a per-pane view/renderer that owns items, a registry with one comparator for paint and hit, and a typed `InvalidationMask` with pane/scale overrides. §4 gives the contract and migration path. |

### 3.1 Canvas topology (observed)

```text
pane
├─ canvas[data-name="pane-canvas"]        base: background, grid, series, studies, drawings
└─ canvas[data-qa-id="pane-top-canvas"]   top: top pane views, crosshair, active line tools

price axis (left and/or right)
├─ canvas z-index:1                       base: ticks and labels
└─ canvas z-index:2                       top: hovered/crosshair price labels

time axis
├─ canvas z-index:1                       base: time labels
└─ canvas z-index:2                       top: crosshair time label
```

The base and top canvases share the same CSS box and have no z-index of their own; document order provides stacking. Axis canvases use explicit `z-index:1`/`2`. All canvases are absolutely positioned; the top pane canvas is the pointer target. The captured page has 21 canvases because watchlist/mini-chart widgets are present; the main chart surface uses 7.

### 3.2 Source and pane-view model (observed)

A source (`DataSource`/`LineDataSource`) has:

- stable `id`, optional `instanceId`, `zorder()`, `preferredZOrder()`, `priceScale()`, `ownerSource()`, `isVisible()`;
- view getters: `paneViews(pane)`, `topPaneViews(pane)`, `labelPaneViews(pane)`, `priceAxisViews(pane, scale)`, `timeAxisViews()`;
- `updateAllViews(event)` for invalidation;
- optional hit-test data consumed by the pane widget.

A pane widget does not paint a source directly. It asks the source for views, asks each view for a renderer, and calls `renderer.draw(target, renderingInfo)` or `renderer.hitTest(point, renderingInfo)`. The renderer owns its item list. This is the seam Atlas lacks: identity, revision, z-order, and hit test belong to the source/view, not to a central `drawData` switch.

### 3.3 Z-order (observed)

- Base pane paint is a **multi-pass** traversal, not one linear pipeline. `_drawSources` calls the groups in several passes with different phase functions (draw-background vs draw, normal vs label), and draws the watermark after the grid. The reliable high-level grouping is: grid, watermark, custom `Background`, general sources, custom `Foreground`, phantom sources, trading sources, custom `Topmost`; label, selection and hovered-source passes are interleaved late in the pass. Exact phase interleaving is unresolved.
- Within each pass, sources sort by ascending `zorder()`. Ties preserve source registration order. `sortSources` has a multipane special case: sources not owned by the pane are placed by above-series/ pane index rather than by a single global order.
- Custom sources have an explicit layer enum (`Background`, `Foreground`, `Topmost`).
- Reserved z-order bands at 10,000,001+ are used for labels, chart events, line-tool/alert labels so they stay above ordinary drawings.
- Study plot/filled-area views can receive explicit slots from `usePlotsZOrder`; otherwise the metadata/plot iteration order applies. Atlas clamps any such override to the study band (10–99) so a study cannot outrank a drawing (see §4.5).
- Axis hit testing walks sources and axis views in reverse and keeps the candidate with the highest `target()` priority. Paint order is forward; hit order is not simply "first non-null" (see §3.8).
- The crosshair is painted on the top canvas after `topPaneViews`, and active line tools are painted after the crosshair. Atlas currently paints the pending drawing preview below the crosshair, which is the opposite order.

### 3.4 Invalidation model (observed)

`InvalidationLevel`: `None=0`, `Cursor=1`, `Light=2`, `Full=3`.

`InvalidationMask` carries two related but distinct field sets:

**Product mask (`10092…`, observed):**

| Field | Meaning |
| --- | --- |
| global level | applies to every pane and the time scale |
| per-pane map | `{ level, legendWidgetInvalidated }` |
| left/right price-scale maps | per-scale override by scale id |
| time-scale record | `{ level, animations, invalidateStubs }`; animation types are `ScrollAnimation` and `StopAnimation` |
| `panesOrderChanged` | pane order/maximize/layout changed |
| `keepVisibleTimeRangeOnResize` | resize should preserve the visible range |
| validation actions | side-effect callbacks to run before paint |
| merge | monotonic `Math.max` per level, union of actions/time-scale state |

**Pinned open-source mask (`invalidate-mask.ts`, observed, separate reference):**

| Field | Meaning |
| --- | --- |
| `PaneInvalidation` | `{ level, autoScale? }` |
| typed time-scale operations | `FitContent`, `ApplyRange`, `ApplyBarSpacing`, `ApplyRightOffset`, `Reset`, `Animation`, `StopAnimation` |
| merge | max per pane, typed ops replayed in order |

The product class does **not** show `autoScale` or the typed time-scale enum. Atlas's design borrows the typed-op/`autoScale` shape from the pinned reference and keeps the product-only fields (pane order, resize lock, legend layout, validation actions) as separate mask state. This is a design synthesis, not a claim that the product build implements it that way.

Dispatch (observed in the chart widget and pane widget):

1. Mask handler merges into a pending mask and schedules exactly one rAF; if another mask arrives while a draw is planned, it merges rather than scheduling again.
2. rAF callback consumes the mask, applies time-scale operations, and calls `_update(mask, now)`.
3. `Full` updates GUI/resize; `> Cursor` updates the time axis and all pane price-axis widgets; then `paint(mask)` dispatches each pane with `mask.invalidationForPane(paneIndex)` and the time-scale invalidations.
4. Pane paint returns immediately for `None`; collapsed panes ignore anything below `Full`; price scale recalculation happens only for `> Cursor`; the base canvas is repainted for `> Cursor`; the top canvas is cleared and repainted whenever the pane has state.
5. Axis widget base layers repaint only for `> Cursor`; top layers clear and repaint for cursor-level changes too.

Observed cost boundary: on any `> Cursor` frame the chart widget calls `updatePriceAxisWidgets()` for **all** panes and updates the shared time axis, even if only one pane changed. Paint is per pane, but the axis update pass is global. Atlas can improve this with pane/scale-keyed axis sources, but the mask must still expose per-scale levels so the global pass can be narrowed.

Boundary summary:

| Level | Typical triggers | Base repaint | Top repaint | Scale recompute | Axis base | Axis top |
| --- | --- | --- | --- | --- | --- | --- |
| `None` | no change | no | no | no | no | no |
| `Cursor` | crosshair move, hover highlight, cursor label | no for sub-bar cursor moves; the target escalates hover/bar changes to at least `Light` | yes | no | no* | yes |
| `Light` | pan/zoom, data append/update, source style, hovered source/bar change | yes | yes | yes, recalculation per pane | yes | yes |
| `Full` | pane or viewport resize, pane order/maximize, layout/theme/chart-type change, bitmap change | yes | yes | yes, plus GUI/layout reflow | yes | yes |

\* Sub-bar cursor movement left the price-axis base untouched. Bar-boundary/leave frames repainted `price-axis-1` (27 labels), `pane-base` (1,173 fills) and sometimes `time-axis-1` (8 labels); see §2.3. "No" means no full repaint in the sub-bar case, not zero ops in every hover case.

### 3.5 Crosshair model: what actually happens (observed)

Four mechanisms matter:

1. The crosshair is a source drawn onto the top canvas, not into the base series canvas.
2. Base painting is guarded by `level > Cursor`, so a pure `Cursor` frame skips the base pane canvas and axis bases.
3. Axis crosshair labels live on the axis top canvases, so axis base ticks are not redrawn for pure cursor frames.
4. Study views explicitly ignore `HoverChange`; only data, global, and non-hover source changes set `_dataInvalidated` or `_viewportInvalidated`.

The measured behavior is conditional:

- **Sub-bar cursor movement** (pointer stays in one bar slot): 0 base operations; top only.
- **Bar-boundary, leave and re-enter**: 1,173 base fills + 1 full composite clear, 2 top clears; the base pixels are unchanged. These frames pass the `> Cursor` guard (at least `Light`), correlated with the hovered bar/source change. The exact producer was not instrumented.
- A pan drag is a genuine data change: one full base clear-and-redraw per data frame.

So the correct statement is: **the target never changes data pixels for crosshair-only movement, but it does not always skip the base operationally.** Atlas will make the stronger guarantee explicitly: hover stays `Cursor` (top-only) unless a source declares a base-affecting hover change (`Light` on its pane). This is a design improvement, not the observed product behavior, and it must be verified in T03 implementation.

### 3.6 Device-pixel strategy (observed)

- A canvas binding creates the element, sets its CSS size explicitly, and observes `{box:"device-pixel-content-box"}`. The transform clamps the suggested bitmap to at least the client size (`max(bitmap, client)`), so the bitmap can never be smaller than the CSS box.
- If `ResizeObserver` cannot report device-pixel boxes, the fallback watches DPR changes with `matchMedia("all and (resolution: Xdppx)")` and computes bitmap dimensions by snapping both element edges:
  `round(left×dpr + width×dpr) − round(left×dpr)` (same for height). This handles fractional DPR without a naive `round(css×dpr)` edge drift.
- `getBindingRenderingInfo` derives `horizontalPixelRatio = max(1, bitmapWidth / clientWidth)` and the vertical analogue from the actual box. It does not read `window.devicePixelRatio` for a bound canvas.
- Two rendering scopes:
  - media space: identity transform then `scale(hpr, vpr)`, exposing CSS-sized `mediaSize`;
  - bitmap space: identity transform, exposing integer `bitmapSize`, `hpr`, `vpr` for snapping.
- Built-in geometry is computed in bitmap space: centers use `round(media×ratio)`, widths use `floor`/parity rules, line widths use `floor(ratio)`, odd-width strokes offset by 0.5 bitmap pixels.
- Candle body/wick constants (observed): one integer device center shared by body and wick; body width is parity-matched to `floor(hpr)`, shrinks toward the full slot as spacing grows, and uses a flat `3×hpr` device width in the 2.5–4 CSS px slot band; wick width is 1/3/5 CSS px by slot band (≤50, ≤180, >180), parity-matched, and clamped between `floor(hpr)` and the body width. Atlas already ports these rules in `bar-width.ts`; the missing input is the true ratio.
- Disconnected canvases (screenshot/export, offscreen labels) use `getCanvasDevicePixelRatio = max(1, window.devicePixelRatio)` and are then blitted. In the DPR probes the mini-chart canvas scaled with the emulated DPR while the bound pane canvas followed the observer, which is consistent with a window-DPR path for disconnected content rather than the bound-pane path.
- Measured: at 1.25 the pane bitmap is 1213×1115 for 970×892 CSS, i.e. `hpr = 1.25052`, `vpr = 1.25`. The intentional consequence is a slightly non-uniform ratio; drawing code must treat `hpr` and `vpr` independently and never assume a single integer DPR.

### 3.7 Cache/update identity for series, study and drawing items

Observed target behavior, in terms of invalidation inputs rather than string keys:

| Render family | Cached object | Rebuild trigger | Identity used by the cache |
| --- | --- | --- | --- |
| Series | per-pane-view item array (`_bars`) + renderer | `view.update()` sets `_invalidated`; `renderer()` rebuilds lazily | visible strict bar range, price-scale revision/coordinates, bar colors, style/plot index; per-bar style memo keyed by bar index with `firstColoredBar` reset |
| Study | per-plot item array + renderer | `update(event)` merges data invalidation or marks viewport invalidation; `_makeSureRendererIsValid()` | `{firstUpdatedTimePointIndex, clearData}` per data source, viewport invalidation, plot index and offset, item array alignment by `timePointIndex`; full rebuild when item count/shape changes |
| Drawing / line tool | pane view(s) per source | source property/viewport invalidation; view recomputes lazily | source id, point/property revision, pane/scale; `zorder()` is part of the source, not the item key |

Two details matter for Atlas:

- The target does not rebuild item arrays on every paint. `renderer()` returns the cached renderer when not invalidated.
- The target's "cache key" is a tuple of revision inputs, not a serialized key. The item array is keyed structurally by `timePointIndex`, allowing append/prepend patching from `firstIndex`.
- The line-tool renderer bundle is not in the capture (drawing bundles are lazily loaded), so drawing-specific item caching is inferred from the `DataSource`/pane-view contract and `zorder()` usage, not directly observed.
- The target's series view is **windowed to the visible strict range**. Atlas deliberately differs for the main series: it keeps a full-series, data-space item cache (bounded by `itemBudget`) and windows studies. The target behavior is evidence for lazy rebuild, not a mandate to copy its windowing policy.

### 3.8 Paint/hit-test consistency (observed)

- A renderer implements both `draw(target, info)` and `hitTest(point, info)`, both consuming the same `_data.items`. Series hit testing binary-searches the item array by `left`/`right`, then checks OHLC tolerance; paint converts the same items to bitmap geometry. Because both share item centers and price coordinates, they cannot disagree about which bar exists at a point.
- A composite renderer iterates children in reverse for `hitTest` and keeps the candidate with the highest `target()` priority, not the first non-null hit. Paint iterates forward. Visual z-order and hit priority are therefore related but not identical: a handle/anchor can deliberately outrank a visually higher item.
- Pane-level hit testing walks axis/pane views in reverse source order and `dataSourceAtPoint` keeps the highest `target()` across sources. The same source registry feeds both paint and hit.
- Atlas adopts one **stack order** `(layerRank, zOrder, seq)` for paint (ascending) and as the base for hit (descending), plus an explicit interactive `priority` override for handles/anchors/markers. That override is the only difference between paint and hit order and is tested separately (see §4.4/§4.9).
- Official docs state the same rule for primitives: the library re-collects views, lets them recompute coordinates, then calls each view's renderer; axis views define labels for the corresponding scale.

### 3.9 Edge behavior

| Situation | Observed/inferred behavior |
| --- | --- |
| Collapsed pane | Paint only responds to `Full`; cursor/light changes are ignored. |
| Hidden tab / widget | Observed scheduler gates on the widget's `visible` watched value; `document.hidden` and `screen.isShown()` only affect timing instrumentation. Merged masks wait for the next scheduled frame. Exact tab-hidden behavior is not established. |
| Resize | Bitmap is re-observed through the device-pixel box; visible time range can be locked via `keepVisibleTimeRangeOnResize`; resize forces full layout/scale update. |
| Reload | All sources/views/renderers are recreated; no render cache survives. Persisted chart state is restored by the app layer before the first frame. |
| DPR change | Binding suggests a new bitmap size; the observed pane/axis configured handlers issue a **light** update (`lightUpdate()`), not a full one. Atlas should treat a bitmap-size change as `Full` because every layer must re-rasterize at the new ratios. |
| Source/bar hover | Product may escalate to `Light` on the owning pane when the hovered bar/source changes; measured base repaint is pixel-identical. Atlas default: `Cursor` (top-only) unless a source declares a base-affecting hover. |
| Painter error | Not established by static analysis. The mask is consumed before paint; there is no observed per-source error isolation. Atlas will isolate per source and reset flags in `finally`. |
| Cancel drawing | Pending preview is cleared and the drawings/overlay target repaints; no data or scale work is required. |
| Stale input | Out of scope for this track. |

### 3.10 Observed vs inferred

| Statement | Status |
| --- | --- |
| Base/top canvases per pane and two canvases per axis | observed (DOM + capture + code) |
| `None/Cursor/Light/Full` mask, per pane and per scale | observed (code) |
| Base paint guarded by `> Cursor` | observed (code) + confirmed by replay |
| Crosshair is on the top canvas | observed (code + replay) |
| Sub-bar cursor movement leaves the base untouched; bar-boundary/leave repaints the base with identical pixels | observed (replay + pixel diff) |
| Atlas will suppress hover-driven base repaint unless a source declares base-affecting hover | design choice, not observed product behavior |
| Paint order and ascending `zorder()` within each pass | observed (code); multi-pass phase interleaving unresolved |
| Exact device-pixel-content-box ratio math | observed (code + measured backing stores) |
| Study invalidation ignores hover and patches from `firstIndex` | observed (code) |
| Drawing item caching | inferred from source/pane-view contract; renderer bundle not captured |
| `Light` vs `Full` caller matrix across every product interaction | partially observed; not exhaustive |
| Whether any product build caps maximum canvas pixels | unknown |

## 4. Atlas gap map

### 4.1 Current Atlas pipeline (T03b)

```text
pointermove → _handlePointerMove → invalidate("overlay")
             → _schedule (one rAF) → _frame
             → mask → registry.beginFrame (clear/skip plan)
             → _renderState → registry.paint(plan)
             → sources: grid/axis/study*/series/compare/drawings/price-lines/crosshair
             → reset mask + dirty flags

pan/zoom → invalidate("data") → viewport/Light → all stage-A targets
pushBar  → invalidate("full") → Full
resize   → BoundCanvas exact bitmap/ratios → synchronous _frame
```

Layers remain chart-global: `grid` → `data` → `drawings` → `overlay`. Only `overlay` receives pointer events. T03b keeps stage A; pane-local canvases are T03c.

### 4.2 Gap table

| File/function | Current behavior | Required change | Test |
| --- | --- | --- | --- |
| `renderer.ts:384 LayerStack` / `:441 createLayer` | Four chart-global canvases; no pane-local base/top; no axis canvases; CSS `width/height:100%`; each painter clears its own shared layer | Pane-local `RenderTarget` (base/top) and axis base/top targets behind the registry; a registry-owned `beginFrame` clears each physical layer once; sources never clear; explicit CSS size from the binding | Layer topology test; resize at DPR 1/1.25/2/3; shared-layer clear count |
| `core/data.ts:643 updateLast` | Mutates the last bar without bumping `revision`; **unused in `src`** (tests only) | If retained, bump `revision` and record `firstUpdatedIndex`; do not treat this as a live streaming bug. `pushBar` already uses `upsertLast`, which bumps | Cache key changes in a unit test; streaming test stays green |
| `chart.ts:1616 resize` / `:1622` | `dpr = Math.min(2, devicePixelRatio)` | Remove the fixed 2× cap; use the binding box plus the pixel-area budget; expose `hpr/vpr` and `degraded` | DPR matrix; 4K/5K budget; no CSS stretch |
| `renderer.ts:409 LayerStack.resize` | Backing `round(css×dpr)`, transform `dpr`; at 1.25 the last 0.5 device px is unpainted and x/y ratios differ from backing; `clearRect` in CSS units with the same transform leaves a sub-pixel stale strip on every layer | Use exact `hpr = bitmapW/cssW`, `vpr = bitmapH/cssH`; clear in bitmap units or with exact ratios; add the pixel-area budget/clamp from §4.8 | Assert every bitmap pixel is addressable and cleared; candle/line parity at 1.25/2/3; 4K/5K budget |
| `chart.ts:1659 invalidate` | Legacy string API maps to typed mask events; `"data"`/`"grid"` are viewport/Light, `"drawings"` is pane Light, `"overlay"` is cursor | Keep legacy mapping; typed `invalidateEvent` is the preferred seam | Mask/legacy mapping tests |
| `chart.ts:1817 _frame` | T03b: `registry.beginFrame` + `registry.paint(plan)`; dirty flags reset in `finally`; per-layer stats | Move scale revisions/style state into `FrameScope`; remove compatibility direct painters | Registry/frame tests |
| `renderer.ts:793 drawData` | T03b split into `drawStudyBackgrounds`/`drawStudyBands`/`drawSeriesPhase`/`drawComparePhase`/`drawStudyEvaluations` sources; geometry still painter-owned | Move paint onto cached projected items; per-source revisions/styles | Paint/cache identity tests |
| `renderer.ts:1323 drawOverlay` | T03b split into `drawOverlayPhase("price")` and `("crosshair")` top sources; static price/alert lines still share the top target | Move static lines to the base target and axis chips to axis-top; cache labels | Cursor frame paints top only; static lines do not repaint |
| `renderer.ts:1152 drawDrawings` | One drawing source with per-drawing items; no layer clear; chart interaction still uses `_drawingAt` | Per-drawing source/geometry identity and cache; pane-aware clipping | 100-drawing drag; paint/hit identity |
| `chart.ts:2916 _drawingAt` + `core/drawings.ts:470 hitTest` | Projection via `screenPoints` is shared with paint, but shape/tolerance logic is a second implementation (`drawDrawingShape` vs `hitTest`; extension and text bounds differ) | One drawing item set; renderer methods own `draw` + `hitTest`; paint and hit consume the same projected geometry | Property test: sample painted stroke, hit returns same drawing |
| `study-renderer.ts:1115 drawStudy` / `:1505 drawStudyEvaluations` | Recomputes values, scales, paths, glyphs, fills and labels for every visible point on every data repaint; no item array | Per-study plot items keyed by data/viewport/scale/style; projection cache shared with hit; incremental tail update | Spy on item rebuild count; pan rebuilds projection only, not items |
| `study-hit-test.ts:95 hitTestStudyPlot` | Reimplements marker positions, column widths, band normalization and plot loop order; only scales/path helpers are shared | Consume the same projected study items and z-order as paint; one comparator | Paint/hit identity tests per plot type |
| `study-renderer.ts:1367 studyBandRect` / `study-hit-test.ts` band branch | Paint and hit both recompute `max` independently | Store band max/normalization in the projected frame | Band hit parity at extreme values |
| `chart.ts:3891 pushBar` | Every streaming bar calls `_prepareSeries`, `_evaluateStudies`, `_updateScales`, `invalidate("full")` | Append/update revision with `firstUpdatedIndex`; invalidate series/study items + light pane repaint; full only when autoscale/layout changes | Tick stream: no drawings/grid full repaint |
| `core/scale.ts:25 PriceScale` / `:159 TimeScale` | No revision counters | Add monotonic revisions on bounds/range/mode/manual and firstBar/barSpacing/size changes | Projection cache invalidates exactly when scale changes |
| `chart.ts:1227 _prepareSeries` | Global string key from chart type, store revision, endpoints, replay cursor, `JSON.stringify(options)` | Per-series revision + option revision; avoid stringify in hot path; include firstUpdatedIndex | Key stability test; profile key cost |
| `renderer.ts:484 drawGrid` | T03b splits into `drawGridPhase("grid")` and `("axes")`; watermark remains in the grid phase | Separate watermark/time-axis/price-axis sources; axis-only invalidation | Axis-only invalidation leaves watermark/separators untouched |
| `renderer.ts:1300 resolvedStudyPriceLabels` | Hides a study price label when the crosshair is within 22 px of the last price; label set is recomputed in overlay paint and again in hit test | Project labels once per frame; publish to both overlay paint and hit test | Label paint/hit parity while crosshair moves |
| `tests/unit/render.test.ts`, `tests/unit/bar-width.test.ts` | Render test covers themes/layout only; bar-width covers `hpr` 1/1.5/2/3 but no canvas binding or transform path | Add mask/registry/projection tests and a browser-level DPR matrix | See §4.9 |

### 4.3 Proposed `RenderSource` contract

The contract is **target-aware**. A `RenderTarget` names a logical surface; `layer` names the physical backing store, which lets stage A reuse the four existing layers.

```ts
export type RenderSourceKind =
  | "grid" | "watermark" | "series" | "study" | "drawing"
  | "alert" | "price-line" | "crosshair" | "axis" | "custom";

export type RenderTargetKind = "base" | "top" | "axis-base" | "axis-top";

export type LayerId =
  | "grid" | "data" | "drawings" | "overlay"
  | `pane:${string}:base` | `pane:${string}:top`
  | `axis:${string}:base` | `axis:${string}:top`;

export interface RenderTarget {
  readonly id: string;                 // e.g. "pane:main:base", "axis:main:right:top"
  readonly kind: RenderTargetKind;
  readonly paneId: string;
  readonly scaleId: string | null;
  readonly side: "left" | "right" | null;
  readonly layer: LayerId;             // physical backing store
  readonly clearLevel: InvalidationLevel; // min level at which beginFrame clears it
}

export interface RenderRevisions {
  readonly data: number;
  readonly style: number;
  readonly theme: number;
  readonly chartType: number;
}

export type SourceInvalidation =
  | { kind: "data"; data: DataInvalidation }
  | { kind: "viewport"; paneId?: string }
  | { kind: "scale"; paneId?: string; scaleId?: string }
  | { kind: "style"; scope?: "data" | "theme" | "chartType" }
  | { kind: "layout" }
  | { kind: "hover"; paneId?: string; sourceId?: string; affectsBase: boolean }
  | { kind: "none" };

export interface RenderItem {
  readonly id: string;
  readonly index: number | null;   // time-point index, null for non-indexed items
  readonly time: number | null;
  readonly value: number | null;
  readonly kind: string;
  readonly styleKey?: string;
  /** Within-source paint order only; never crosses sources. */
  readonly zHint?: number;
}

export interface RenderSource {
  readonly id: string;
  readonly kind: RenderSourceKind;
  readonly paneId: string;
  readonly scaleId: string | null;
  readonly zOrder: number;
  readonly revisions: RenderRevisions;
  /** Aggregate max of revisions; fast-reject convenience only. */
  readonly revision: number;
  invalidate(event: SourceInvalidation): void;
  /** Canonical multi-target surface: one view per target. */
  views(): readonly PaneView[];
  /** Convenience for a single-base-view source; must delegate to the same renderer. */
  paint?(ctx: CanvasRenderingContext2D, scope: RenderScope): void;
  hitTest?(point: Point, scope: RenderScope): RenderHit | null;
  items?(): readonly RenderItem[];
}

export interface RenderScope {
  readonly target: RenderTarget;
  readonly mediaSize: Size;
  readonly bitmapSize: Size;
  readonly hpr: number;
  readonly vpr: number;
  readonly pane: PaneRect;
  readonly viewport: ViewportSnapshot;
  readonly revisions: RenderRevisions;
  readonly layoutRevision: number;
  readonly timezone: string;
}

export interface AxisScope extends RenderScope {
  readonly side: "left" | "right";
  readonly scaleId: string;
  readonly axisLength: number; // CSS px
}

export interface FrameScope {
  readonly viewport: ViewportSnapshot;
  readonly revisions: RenderRevisions;
  readonly timezone: string;
  readonly targets: ReadonlyMap<string, RenderTarget>;
  readonly layers: ReadonlyMap<LayerId, {
    readonly mediaSize: Size;
    readonly bitmapSize: Size;
    readonly hpr: number;
    readonly vpr: number;
    readonly degraded: boolean;
  }>;
}

export interface RenderHit {
  readonly targetId: string;
  readonly sourceId: string;
  readonly itemId?: string;
  readonly zOrder: number;
  readonly priority: number;
  readonly distance: number;
  readonly cursor?: string;
}

export interface PaneView {
  readonly id: string;
  readonly targetId: string;  // exact RenderTarget id
  update(event: SourceInvalidation): void;
  renderer(scope: RenderScope): PaneRenderer | null;
}

export interface PaneRenderer {
  items(): readonly RenderItem[];
  paint(ctx: CanvasRenderingContext2D, scope: RenderScope): void;
  hitTest?(point: Point, scope: RenderScope): RenderHit | null;
  isEmpty?(): boolean;
}
```

Type aliases: `Size = { width: number; height: number }`; `Point = ChartPoint` from `core/types.ts`; `PaneRect` from `core/types.ts`; `ViewportSnapshot` is the same shape as `chart.ts` but must move to `core/types.ts` so `render` does not import the controller.

Key points:

- `revisions` is the cache identity; `revision` is an aggregate for fast rejection only. A single counter cannot feed data/style/theme/chart-type keys.
- `views()` is canonical and may return base, top, axis-base, and axis-top views for the same source. `paint`/`hitTest` on the source exist for the execution-board contract and are valid only for a single-base-view source; they must delegate to the same `PaneRenderer`.
- The view owns derived geometry and exposes the renderer; the renderer owns the immutable item list and both paint/hit.

### 4.4 Pane-view registry, target/clear contract, and hit comparator

```ts
export interface RegisteredView {
  readonly sourceId: string;
  readonly target: RenderTarget;
  readonly view: PaneView;
  readonly seq: number;
}

export interface FramePlan {
  readonly scope: FrameScope;
  readonly clears: readonly RenderTarget[];
  readonly views: readonly RegisteredView[];
  readonly levels: ReadonlyMap<string, PaneInvalidation>;
}

export class PaneViewRegistry {
  registerTarget(target: RenderTarget): void;
  registerSource(source: RenderSource): () => void;
  registerView(sourceId: string, targetId: string, view: PaneView): () => void;
  /** The only place a mask is applied. Clears are computed here. */
  beginFrame(mask: InvalidationMask, scope: FrameScope): FramePlan;
  /** Paints an immutable plan; does not re-read or re-apply the mask. */
  paint(plan: FramePlan): void;
  hitTest(targetId: string, point: Point, scope: RenderScope): RenderHit | null;
}
```

**Registration and ordering**

1. `registerView` assigns a monotonically increasing `seq`; a source may register one view per target (`base`, `top`, `axis-base:left/right`, `axis-top:left/right`).
2. Paint order is `(layerRank, zOrder, seq)` ascending; layer rank is `grid=0`, `data=10`, `drawings=20`, pane `top=30`, `axis-top=40` in stage A.
3. Hit order uses the same stack tuple descending, with a documented `priority` override: default `priority=0`; interactive items set `handle=30`, `anchor=25`, `marker=20`, `body=10`. The highest `priority` wins within the same layer, then z-order/seq, then nearest distance. This matches the observed `target()` behavior where a handle can outrank a visually higher line. Paint does not use `priority`.
4. Mutation flow: the controller calls `source.invalidate(event)`; the registry records the event, maps its kind to a default level (`data`/`style`/`viewport`/`layout` → `Light`; `hover` → `Cursor` unless `affectsBase`; `scale` → per-scale), merges it into the pending `InvalidationMask`, and schedules one rAF. `beginFrame` is the only consumer: it applies the finished mask, dispatches `view.update(event)` for touched views, and computes the clear list. `paint(plan)` never re-applies the mask.
5. Sources **never clear**. `beginFrame` groups targets by `target.layer`; if any target on a layer reaches its `clearLevel`, that layer is cleared once using `bitmapSize` and exact ratios. A `Cursor` frame clears only the top/overlay layer; `Light`/`Full` clears data, drawings, grid and overlay as needed.
6. When several target kinds share one layer, they paint in the layer-rank order above. Stage B gives each target its own canvas and the shared-layer rank disappears.
7. Axis sources are keyed by `(paneId, scaleId, side)` and receive an `AxisScope`; they are not registered in the pane base/top list.
8. Error boundary: each view's `update`/`paint` runs in `try/catch`. A throwing view is logged and marked clean for that frame; remaining views still paint; dirty flags are reset in `finally` and a new invalidation re-arms the failed view.

**Stage A mapping (no pane-canvas refactor):**

| Target | Physical layer (stage A) | Clears at | Stage B |
| --- | --- | --- | --- |
| pane base | `data` | `Light` | pane base canvas |
| pane drawings | `drawings` | `Light` | pane base canvas (or drawing sublayer) |
| pane top | `overlay` | `Cursor` | pane top canvas |
| axis base | `grid` | `Light` | axis base canvas |
| axis top | `overlay` (painted after pane top) | `Cursor` | axis top canvas |

This resolves the earlier tension: "no pane-canvas refactor" means stage A uses the existing four layers behind target descriptors; stage B swaps physical layers without changing sources, views, or the registry API.

Minimum registry content for a single main pane: `grid`, `watermark`, the main series, compare series, one source per study, one per drawing, one per alert/price line, the crosshair, and axis sources per `(paneId, scaleId, side)`. Study/plot sub-views stay inside the study source; they do not become top-level sources.

### 4.5 Z-order policy

Two targets per pane, with independent ordering. Cross-target order is fixed: pane base < pane top; axis base < axis top.

| Band | `zOrder` | Examples |
| --- | ---: | --- |
| background | -1000 | custom background fills |
| grid | -900 | grid lines, pane separators |
| watermark | -850 | symbol watermark |
| study background | -800 | `bgcolor` studies |
| study band | -700 | volume band / main-pane band studies |
| series bottom | -500 | bottom primitives, compare fills |
| series | 0 | price series, compare lines |
| study plot | 10 + plot index | generic study plots; `usePlotsZOrder` may override the slot |
| drawings | 100 + drawing z-order | committed drawings, study drawings |
| drawing preview/handles | 150 + z-order | pending tool, selected anchors |
| alert/price line | 200 + alert z-order | alert lines, last-price line |
| top cursor content | 1000 | crosshair, crosshair chips, hovered axis labels |
| top interaction | 1100 | hover handles, selection highlight |

`zOrder` is only compared within the same target; a top-source can never be ordered below a base-source. The comparator is `(layerRank, zOrder, seq)` ascending for paint; hit uses the same tuple plus the interactive `priority` override. This replaces the current drawing-array order, reverse-array hit, and fixed `drawData` sequence with one rule.

**Band invariant:** a source's `zOrder` is clamped to its band: study plots `[10, 99]`, drawings `[100, 149]`, previews/handles `[150, 199]`, alerts/price lines `[200, 299]`, top cursor content `≥1000`. `usePlotsZOrder` may reorder studies within `[10, 99]` but cannot outrank a drawing. A source that requests an out-of-band value is clamped and logged; the invariant is tested.

**Cross-target order when stages share a layer:** stage A paints `data` (rank 10), `drawings` (20), pane `top` (30), then `axis-top` (40) inside the shared `overlay` layer. Either order is visually equivalent for non-overlapping axis strips; axis-top runs last so text chips cannot be painted over. Stage B gives each target its own canvas and removes the shared-layer rank.

### 4.6 Typed invalidation

`InvalidationEvent` is the controller-facing input; `SourceInvalidation` (§4.3) is the view-facing subset delivered by `beginFrame`. The mask below is a **design synthesis**: the product mask fields are from `10092…`; the typed time-scale operations and `autoScale` are borrowed from the pinned open-source `invalidate-mask.ts` and are not present in the product class.

```ts
export const enum InvalidationLevel { None = 0, Cursor = 1, Light = 2, Full = 3 }

export interface PaneInvalidation { level: InvalidationLevel; autoScale?: boolean }
export interface DataInvalidation { revision: number; firstIndex?: number; clearData?: boolean }

export type InvalidationEvent =
  | { type: "cursor" }
  | { type: "hover"; paneId: string; sourceId?: string; affectsBase: boolean }
  | { type: "viewport"; paneId?: string }
  | { type: "pane"; paneId: string; change: "height" | "order" | "collapse" | "maximize" }
  | { type: "axis"; paneId: string; scaleId: string; autoScale?: boolean }
  | { type: "series"; seriesId: string; data: DataInvalidation }
  | { type: "study"; studyId: string; plotId?: string; data?: DataInvalidation }
  | { type: "drawing"; drawingId?: string; change: "geometry" | "style" | "selection" }
  | { type: "overlay"; change: "alert" | "price-line" | "labels" }
  | { type: "theme" }
  | { type: "layout" }
  | { type: "dpr"; bitmapWidth: number; bitmapHeight: number };

export class InvalidationMask {
  static cursor(): InvalidationMask;
  static light(): InvalidationMask;
  static full(): InvalidationMask;

  invalidate(event: InvalidationEvent): this;
  merge(other: InvalidationMask): this;

  fullInvalidation(): InvalidationLevel;
  forPane(paneId: string): PaneInvalidation;
  forScale(scaleId: string): InvalidationLevel;
  readonly panesOrderChanged: boolean;
  readonly keepVisibleTimeRangeOnResize: boolean;
  readonly legendLayoutInvalidated: ReadonlySet<string>;
  readonly validationActions: readonly (() => void)[];
}
```

Event → mask mapping:

| Event | Global | Pane(s) | Scale(s) | Targets repainted |
| --- | --- | --- | --- | --- |
| `cursor` | `Cursor` | hovered pane | none | top, axis-top |
| `hover` with `affectsBase=false` | `Cursor` | owning pane | none | top, axis-top |
| `hover` with `affectsBase=true` | `Light` | owning pane | none | base + top for that pane |
| drawing `selection` | `Cursor` | owning pane gets `Light` only if selected handles are on the base target | none | drawings base (if selected) + top |
| drawing `geometry` / `style` | `Light` | owning pane | none | drawings base + top (preview) |
| `viewport` pan/zoom | `Light` | all visible panes | optional per-scale when locked/manual | grid, data, drawings, top, axis-base/top; autoscaled panes recalculate |
| `series`/`study` data | `Light` | owning pane, `autoScale` when it participates | optional per-scale `Full` | data, top, axis |
| `axis` manual | `Light` | owning pane | scale id `Full` | data, top, axis |
| `alert`/`price-line` | `Light` | owning pane | none | base line; axis-top chip |
| `pane` resize/order/collapse/maximize | `Full` | affected panes (or all when order changes) | all in affected panes | everything |
| `theme` | `Full` | all | all | everything |
| `layout` | `Full` | all | all | everything |
| `dpr` bitmap change | `Full` | all | all | everything |

Mapping rules:

- `Cursor` never repaints a base target. `hover` defaults to `Cursor`; a source must explicitly request `affectsBase=true` to get `Light`, which is how Atlas suppresses the target's redundant hover-driven base repaint.
- `Light` repaints base + top and axis base + top, and recalculates price scales for panes whose autoscale participates or that received a per-scale invalidation.
- `Full` reflows layout/GUI, resizes canvases when the bitmap changes, and also recalculates scales.
- Per-pane levels are monotonic within a frame; merging two masks takes the max, never the sum.
- A source may raise its own level (for example, a study that participates in autoscale requests a price-scale invalidation) but may not lower the mask.
- Product-only state (`panesOrderChanged`, `keepVisibleTimeRangeOnResize`, legend layout, validation actions) stays in the mask; typed time-scale application and `autoScale` are the open-source-shaped additions.

### 4.7 Cache-key design

There are two item-cache policies because the target's series view is windowed while Atlas wants a viewport-free main series. The policy is explicit per family; "pan keeps the item cache" is not a blanket rule.

| Family | Item policy | Item key inputs | Memory tradeoff |
| --- | --- | --- | --- |
| Main series | **Full-series, data-space** (viewport-free) | `data`, `style`, `chartType` (theme only if colors are baked) | O(n): ~3–5 MB for 50k items; cap at `itemBudget` (default 50k) and fall back to window mode if exceeded |
| Study plots | **Windowed** to `[firstIndex − overscan, lastIndex + overscan]` | `data`, `firstIndex`, `clearData`, `window` (`firstBar`, `visibleCount`, `overscan`), `style`, plot index/offset | Bounded per study (e.g. 2k bars + overscan) instead of 20 × 50k |
| Drawings | **Full-source, data-space** (few anchors) | `pointsRevision`, `style` | Negligible; viewport-free |

| Cache | Key inputs | Invalidated by | Stored value |
| --- | --- | --- | --- |
| Item cache (data space) | per family above | data/style/chartType; study window on pan | immutable `RenderItem[]` with index/time/price/plot identity; no pixel coordinates |
| Projection cache (media/device space) | `itemKey`, `viewportRevision`, `scaleRevision` per scale, `layoutRevision`, `paneRect`, `hpr`, `vpr` | viewport, scale, pane layout, DPR/resize | `ProjectedItem[]` (centers, left/right, y, glyph boxes) + band normalizations; the **same object** is consumed by paint and hit |
| Drawing text cache | `fontKey`, `text`, `textSizeRevision` | style/text change | measured width/height in media units |
| Bitmap/layer cache | `paneId`, `target`, `bitmapWidth`, `bitmapHeight` | resize/DPR only | backing store + exact `hpr`/`vpr` |

| Event | Main-series items | Study items | Drawing items | Projection | Bitmap |
| --- | --- | --- | --- | --- | --- |
| Pan / zoom | keep | rebuild/patch window | keep | rebuild | keep |
| Data append or last-bar update | patch from `firstIndex` | patch from `firstIndex` | keep | rebuild affected range | keep |
| Series/study/drawing style | rebuild affected source | rebuild affected source | rebuild affected source | rebuild affected source | keep |
| Theme change (colors resolved at paint) | keep | keep | keep | keep (repaint only) | keep |
| Price scale change | keep | keep | keep | rebuild | keep |
| Pane height/order | keep | keep | keep | rebuild | keep |
| Resize / DPR change | keep | keep | keep | rebuild | rebuild |

```ts
const windowKey = `${firstBar}:${visibleCount}:${overscan}`;
const themePart = bakesResolvedColors ? `|t${revisions.theme}` : "";

seriesItemKey   = `${sourceId}|d${revisions.data}|s${revisions.style}|c${revisions.chartType}${themePart}`;
studyItemKey    = `${studyId}:${plotId}|d${revisions.data}|f${firstIndex}|clear:${clearData}|w${windowKey}|o${offset}|i${plotIndex}|s${revisions.style}${themePart}`;
drawingItemKey  = `${sourceId}|g${pointsRevision}|s${revisions.style}${themePart}`;
projectionKey   = `${itemKey}|v${viewportRevision}|p${paneRectKey}|x${scaleKey}|b${hpr}x${vpr}`;
```

Important design choices:

- **Main series is viewport-free; studies are windowed.** The main-series item array can survive pan/zoom because it stores data-space items; studies cannot, so their key includes `firstBar`, `visibleCount`, and overscan. This resolves the earlier contradiction.
- **DPR belongs to the projection/bitmap key, not the item key.** Panning or DPR change must not rebuild data-space items; it changes projected pixels.
- **`hpr` and `vpr` are separate key components at fractional DPR.** A single `dpr` bucket would collide at 1.25 where `hpr ≠ vpr`.
- **`firstIndex`/`clearData` is part of the study key** because the target patches item arrays from the first modified bar instead of rebuilding.
- **`themeRevision` is conditional.** It is in the item key only when a source bakes resolved theme colors into items; otherwise theme changes rebuild the projection/paint only.
- **A key alone never triggers a paint.** The mask is the paint trigger; the key is the cache identity and a stale-render assertion.
- **Monotonic counters must exist on `PriceScale`, `TimeScale`, `DataStore`, and each source.** If `DataStore.updateLast` is retained, it must bump `revision` and record `firstIndex`; today it is unused in `src` and `pushBar` uses `upsertLast`, which is correct. The gap is latent, not a live streaming bug.
- **Do not stringify option objects in hot paths.** `_prepareSeries` currently uses `JSON.stringify(chartTypeOptions)`; replace with an option revision owned by the settings/chart-type module.

### 4.8 DPR implementation approach

1. Add a `BoundCanvas` helper that mirrors the observed binding contract:
   - observe `{box:"device-pixel-content-box"}` when available;
   - transform `max(devicePixels, clientSize)` so the bitmap is never smaller than CSS;
   - fallback to `matchMedia("all and (resolution: Xdppx)")` plus edge-snapped rect math;
   - set explicit inline `width`/`height` in CSS px;
   - call `applySuggestedBitmapSize()` only when the suggested size changes.
2. Replace `Math.min(2, devicePixelRatio)` with `getCanvasDevicePixelRatio` for disconnected canvases and the binding box for bound canvases.
3. Expose `hpr`/`vpr` in `RenderScope`; set `ctx.setTransform(hpr, 0, 0, vpr, 0, 0)` for media-space sources. Do not call `setTransform(dpr, ...)` anywhere else.
4. Move candle/bar/column geometry to bitmap-space helpers with `Math.round(media * ratio)` and `Math.floor` widths; keep the existing parity rules. This is already partly done in `bar-width.ts`; it needs the true ratios passed in.
5. For hollow bodies, strokes and grid lines, snap to half-integers in bitmap space for odd widths, as `positionsLine` does. Current code uses `+0.5` in CSS space, which drifts at fractional ratios.
6. Guarantee full-bitmap coverage: clear/paint using `bitmapSize` in bitmap space (or media size with exact ratios), never `round(css × dpr)` while transforming by rounded `dpr`.
7. Add a debug `stats.layerPaints` / `stats.sourcePaints` map behind an option so tests can assert repaint boundaries without pixel diffing.
8. **Pixel-area budget.** Removing the 2× cap is only safe with a budget. Policy: `bitmapAreaBudget` defaults to `64 * 1024 * 1024` device px per target (≈67.1M), with a hard floor of `16 * 1024 * 1024`. If `cssW × cssH × ratio²` exceeds the budget, compute `ratio = min(deviceRatio, sqrt(budget / (cssW × cssH)))`, apply the same ratio to both axes to avoid anisotropy, and record `degraded: true` plus the effective ratios in `RenderScope`. If the CSS area alone exceeds the budget, use ratio 1 and log. This keeps 4K@2× (33.2M) and 5K@2× (59.0M) exact, clamps 4K@3× to ≈2.84× and 5K@3× to ≈2.13× instead of blurring through a fixed 2× cap, and never exceeds the budget. The budget is per physical target (pane/axis), configurable by the host, and tested at 1920×1080, 3840×2160 and 5120×2880 for DPR 1/2/3.
9. Report the selected budget and effective ratios in status/debug telemetry so QA can distinguish "hardware DPR" from "budget-clamped ratio".

### 4.9 Test plan

| ID | Test | Assertion |
| --- | --- | --- |
| T03-U1 | `InvalidationMask` unit tests | max-merge per pane/scale; time-scale ops append; `panesOrderChanged` sticks; `Full` overrides `Cursor`; no mutation leaks across frames |
| T03-U2 | Registry/target ordering | paint order equals `(layerRank, zOrder, seq)`; hit is the same tuple descending; `priority` can lift a handle above a visually higher line; a dummy source added at runtime paints without touching `drawData`; unregister removes it; multi-target views register per target id |
| T03-U3 | Shared item identity | `paint` and `hitTest` receive the same `ProjectedItem[]` object (identity or deep-equal frozen snapshot) for series, study and drawing fixtures |
| T03-U4 | Cache keys | pan keeps the main-series `itemKey` but changes the study `itemKey` (window key) and every `projectionKey`; data/style changes the affected item key; DPR/resize changes projection+bitmap only; 1.25 produces different `hpr`/`vpr` components |
| T03-U5 | DPR geometry | for 1, 1.25, 1.5, 2, 3: candle body/wick share an integer device center; body width parity matches; hollow border lands on a half-integer device position; last bitmap column/row is painted |
| T03-U6 | Fractional edge coverage | backing = box size; `hpr = bitmapW/cssW`, `vpr = bitmapH/cssH`; no coordinate maps outside `[0, bitmapSize]` |
| T03-U7 | Study incremental update | appending one bar patches items from `firstIndex`, preserves earlier item identities, and does not rebuild the full array; `clearData` forces a rebuild |
| T03-U8 | Drawing paint/hit parity | for every drawing type, sample points on the painted stroke/inside the shape; hit returns the same drawing; points outside return null; extension rules agree |
| T03-U9 | Study paint/hit parity | for every plot type and band, paint a deterministic fixture and sample; hit matches the painted geometry; z-order matches last-painted |
| T03-U10 | DPR budget | 1920×1080/4K/5K at DPR 1/2/3: bitmap area never exceeds the budget; the clamp is uniform on both axes; `degraded` and effective ratios are reported; CSS-only oversize falls back to ratio 1 |
| T03-U11 | Hover invalidation | `hover(affectsBase=false)` yields `Cursor` and paints top only; `hover(affectsBase=true)` yields pane `Light`; a study hover does not invalidate study items |
| T03-I1 | Target/clear isolation (fake recorder) | `mask.cursor()` clears only the top/overlay layer and paints 0 base ops; pan clears data+drawings+grid+overlay once each; resize clears once; theme clears all; sources never call clear |
| T03-I2 | 100-drawing drag | only the dragged drawing's item key changes; base drawing repaint is limited to its pane; frame p95 within budget |
| T03-I3 | Streaming tick | `pushBar` updates series/study items and repaints light; drawings and grid do not repaint unless autoscale/time range changed |
| T03-I4 | Error boundary | a throwing view is logged, other views still paint, dirty flags reset in `finally`, and the next invalidation re-arms the failed view |
| T03-E1 | Browser DPR matrix | Playwright demo at DPR 1/1.25/2/3: `canvas.width/height` match the forced device box or the budget clamp; screenshot shows no half-pixel candle edges or stretched text |
| T03-E2 | Crosshair browser test | sub-bar and bar-boundary moves both produce data-layer paints = 0 in Atlas; top-layer paints > 0; the bar-boundary case proves the intentional suppression of the target's redundant base repaint |
| T03-E3 | Resize round-trip | shrink/restore at 1.25/2/3 returns to the same bitmap size and produces no blank frame |

Golden policy: compare geometry assertions and edge positions, not screenshot hashes. Screenshot review is a secondary human check at DPR 1/2/3. This follows the roadmap's "reviewed goldens, not screenshot hashes" rule.

### 4.10 Implementation plan and T03a status

| Step | Deliverable | Status |
| --- | --- | --- |
| 0 | Instrumentation only: per-layer paint counters, frame timing, DPR probe scripts, baseline numbers, retained evidence under `.parity-evidence/verify-t03/` | Done (T03a) |
| 1 | `render/invalidation.ts`: levels, mask, events (including `hover`), merge, typed time-scale ops; unit tests | Done (T03a) |
| 2 | `render/render-source.ts`: `RenderTarget`, revisions, `RenderSource`, `PaneView`, `PaneRenderer`, `SourceInvalidation`, `RenderItem`, `RenderScope`, `RenderHit`, aliases | Done (T03a) |
| 3 | `PaneViewRegistry`: target registration, `beginFrame`/`FramePlan`, registry-owned clears, multi-target views, comparator, error boundary; migrate `grid`, `series`, `study`, `drawing`, `alert/price-line`, `crosshair` sources | Done (T03b): registry paints stage-A sources; geometry remains in legacy painters |
| 4 | Cursor/hover split: static last-price line/alert lines on base; chips/crosshair on top; `hover(affectsBase)` policy; axis chip targets | Partial (T03b): price-lines/crosshair are separate top sources; static lines still share the top target; axis chip split remains T03c |
| 5 | DPR: `BoundCanvas`, exact ratios, bitmap-area budget, bitmap-space snapping, explicit styles | Done (T03a) for ratios/budget/clear; bitmap-space source primitives remain T03c/T08 |
| 6 | Item/projection caches: full-series main items, windowed studies, drawing items; `DataStore`/scale revisions; incremental study tail | Partial (T03b): caches + keys + hit use; painters do not consume projected items yet, chart revision plumbing remains T03c |
| 7 | Optional stage B: pane-local base/top canvases + axis canvases; mask per pane; retire shared-layer ranks | Not started (T03c) |
| 8 | Visual review + perf report | Partial: T03a/T03b visual smoke at DPR 1 passes; DPR matrix/perf remains T03c/T12 |

Sequencing rationale: T03b moved all stage-A paint through `RenderSource`/`PaneView` and removed painter-owned clears. Painters still compute geometry directly; T03c should consume the cached projected items, wire real style/theme/scale revisions, split static top content, and optionally add pane-local canvases.

Rollback: DPR is an isolated `BoundCanvas` swap. The source migration can fall back to the compatibility `drawGrid`/`drawData`/`drawOverlay` wrappers; visual smoke pins the current output.

### 4.11 Gate mapping

| Execution-board requirement | Where satisfied |
| --- | --- |
| `RenderSource` contract with `id, kind, paneId, scaleId, zOrder, revisions/revision, paint, hitTest, invalidate` | §4.3 |
| Pane-view registry with one paint/hit stack comparator and a documented interactive priority override | §4.4, U2 |
| `RenderTarget` descriptors, stage-A mapping, registry-owned clear, multi-target views | §4.4, U2/I1 |
| Typed invalidation: viewport, panes, axes, series, studies, drawings, overlay, cursor, hover | §4.6 |
| Render-item cache keyed by data/viewport/scale/style revision, with viewport-free main series and windowed studies | §4.7 |
| Device-space primitives; exact `hpr`/`vpr`; integer bounds; pixel-area budget | §4.8, U5/U6/U10 |
| DPR 1/2/3 goldens; no CSS/bitmap stretch | §4.9 E1/E3 |
| Shared geometry for study/drawing paint and hit | §4.3, U3/U8/U9 |
| Explicit z-order policy and band invariant (`usePlotsZOrder` clamped) | §4.5 |
| Adding a source does not require editing `drawData` | §4.4, U2 |
| Crosshair gate: sub-bar cursor movement and Atlas's hover path leave the data target untouched; the target's redundant bar-boundary base repaint is documented and Atlas suppresses it unless `affectsBase` | §3.5, §4.6, U11/E2 |

## 5. Implementation log

### 5.1 T03a — foundation (2026-10-24, committed `da93788`)

**Started from:** `0cdc087` (`feat(charts): add single-owner scale runtime`).

**Added**

| File | Purpose |
| --- | --- |
| `src/render/invalidation.ts` | `InvalidationLevel` (`None/Cursor/Light/Full`), `InvalidationMask` with pane/scale overrides, channels, time-scale operations, pane-order/resize/legend flags, merge-max, `forPane`/`forScale`, `validateActions`, hover/base-affecting hover, legacy string mapping |
| `src/render/render-source.ts` | `RenderTarget`, `RenderSource`, `PaneView`, `PaneRenderer`, `RenderItem`, `RenderScope`, `AxisScope`, `FrameScope`, `ScaleRevisions`, `SourceInvalidation`; `PaneViewRegistry` with target registration, `beginFrame`/`FramePlan`, registry-owned clear, multi-target views, paint/hit comparators, error isolation; `createStageATargets()` |
| `src/render/bound-canvas.ts` | `BoundCanvas` with `device-pixel-content-box` observer, DPR media-query/edge-snapped fallback, exact `hpr/vpr`, 64 Mi px uniform budget, explicit CSS size, full-bitmap clear |

**Changed**

| File | Change |
| --- | --- |
| `src/render/renderer.ts` | `LayerStack` now owns four `BoundCanvas` layers, exposes `rendering`/`bitmapWidth`/`bitmapHeight`/`hpr`/`vpr`/`degraded`, `snapshot()`, `onBitmapChange`, and keeps `layers[name].canvas/.ctx` plus `overlayCanvas` compatibility |
| `src/chart.ts` | Typed mask + one rAF; `invalidate()` maps legacy strings to typed events; new `invalidateEvent()`; resize uses bound DPR and key includes DPR/bitmap; registry target clear runs before legacy painters; top-only cursor path; per-layer paint counters and error isolation; `_frame` resets mask/dirty in `finally` |
| `src/chart.ts` (stage A) | Registers `createStageATargets()`; the existing `grid/data/drawings/overlay` painters remain in place, but clear/skip ownership is driven by `RenderTarget` levels |

**Stage A behavior now in place**

- Cursor invalidation repaints/clears only the top/overlay target. Base data is untouched.
- `hover(affectsBase=false)` is cursor-level; `hover(affectsBase=true)` is `Light` on the owning pane.
- Drawing invalidation paints drawings + overlay only; series/study events paint data/grid/overlay; theme/layout/DPR are `Full`.
- `beginFrame` applies the mask once and clears one surface per physical layer; stage-A painters no longer clear their layers (T03b).
- DPR 1/1.25/2/3 use exact `bitmap/media` ratios. Fixed 2× cap is gone; the 64 Mi px budget clamps uniformly and reports `degraded`.
- `chart.resize()` dedupes by CSS size + `devicePixelRatio` + actual bitmap size; repeated identical calls skip without clearing painted pixels.
- Size-budget note: `scripts/check-size.mjs` moved from **576 → 600 KiB** because the foundation adds ~15.1 KiB minified (587.4 KiB actual for the current demo). This is an intentional, reported budget adjustment; it is the only file outside `src/render`, `src/chart.ts`, and targeted tests touched by T03a.

**Verification (2026-10-24)**

| Command | Result |
| --- | --- |
| `pnpm typecheck` | exit 0 |
| `pnpm test` | **58 files, 408 tests passed** (27 new T03a tests across 4 files) |
| `pnpm demo:check` | pass; build/verify clean; demo bundle **587.4 KiB / 600 KiB** |
| `pnpm test:visual:smoke` | **5/5 passed**, zero pixel diff at DPR 1 (initial dark/light, chart-type switch, study overlay, drawing) |

**New tests**

- `tests/unit/invalidation.test.ts` — levels, cursor/light/full, pane vs scale, merge max, time-scale ops, hover affectsBase, validation actions.
- `tests/unit/dpr-binding.test.ts` — DPR 1/1.25/2/3, edge-snapped fallback, no redundant backing resize, 64 Mi budget, 4K/5K.
- `tests/unit/render-source.test.ts` — target clear matrix (cursor/light/drawing), paint/hit comparator, priority override, multi-target views, update-once, error isolation.
- `tests/unit/render-frame.test.ts` — one rAF, cursor leaves base untouched, base-affecting hover, drawing-only invalidation, DPR resize, resize dedupe.

### 5.2 T03b — source migration and caches (2026-10-24, committed `6672757`)

**Started from:** `da93788` (`feat(charts): add typed render invalidation and exact DPR binding`).

**Added**

| File | Purpose |
| --- | --- |
| `src/render/chart-sources.ts` | Stage-A `ChartSource` adapters: `grid`, `axis`, `study-background`, `study-band`, `series`, `compare`, `study-plots`, `drawings`, `price-lines`, `crosshair`; target/z-order registration; cached items/projections; series/study/drawing hit paths |
| `src/render/render-cache.ts` | `KeyedCache`, `itemCacheKey`, `projectionCacheKey`; viewport-free vs windowed item keys, projection keys include viewport/scale/layout/`hpr`/`vpr` |

**Changed**

| File | Change |
| --- | --- |
| `src/render/renderer.ts` | Split `drawGrid` into `drawGridPhase` grid/axes phases, `drawData` into `drawStudy*`/`drawSeriesPhase`/`drawComparePhase`, `drawOverlay` into price/crosshair phases; removed whole-layer `clearRect` from every painter; compatibility wrappers preserve public entry points |
| `src/render/render-source.ts` | `FrameScope`/`RenderScope` carry optional `chartState` for legacy-painter adapters; `_scopeFor` forwards it |
| `src/chart.ts` | Registers all chart sources, calls `registry.beginFrame` + `registry.paint(plan)`, records per-layer paint stats, removed direct painter calls; exports `chartSources`; one rAF/mask path unchanged |

**Source stack (stage A)**

- `grid`/`axis` → `axis:main:right:base` → `grid` layer, z `-900`/`-890`.
- `study-background`/`study-band`/`series`/`compare`/`study-plots` → `pane:main:base` → `data` layer, z `-800/-700/0/1/10`.
- `drawings` → `pane:main:drawings` → `drawings` layer, z `100`.
- `price-lines`/`crosshair` → `pane:main:top` → `overlay` layer, z `200/1100`.
- Registry clears each physical layer once; chart painters contain no layer clears.
- Series items are full-series/data-space and viewport-free; study items are windowed; drawings are full-source. Projection keys include viewport, scales, layout revision, `hpr`, and `vpr`.
- Series/study/drawing hit paths share the source item array; drawing hit still delegates to the existing `core/drawings.hitTest` + `screenPoints` geometry, preserving T08 ownership.

**Verification (2026-10-24, current tree)**

| Command | Result |
| --- | --- |
| `pnpm typecheck` | exit 0 |
| `pnpm test` | **62 files, 452 tests passed** (10 new T03b tests plus T03a suite) |
| `pnpm demo:check` | pass; demo bundle **593.3 KiB / 600 KiB** |
| `pnpm test:visual:smoke` | **5/5 passed**, zero pixel diff at DPR 1 |

**New tests**

- `tests/unit/chart-sources.test.ts` — real source registration/order, series/study/drawing item identity, drawing hit via the item path, zero painter clears, top-only cursor through the real registry.
- `tests/unit/render-cache.test.ts` — viewport-free series items vs windowed study items, data/style/DPR cache invalidation, source invalidation scope, deterministic keys.

### 5.3 Remaining for T03c / downstream

- T03c increment already landed: monotonic `revision` counters on `PriceScale`/`TimeScale` (`src/core/scale.ts`) with `tests/unit/scale.test.ts` coverage, wired into `chart.ts FrameScope.scales`.
  - Verification at the current shared tree: typecheck exit 0; full suite **67 files / 507 tests** (includes concurrent T07/T08 tests).
  - Clean `HEAD` + this patch (isolated from concurrent T08 edits): `demo:check` pass at **595.1 KiB / 600 KiB**, visual smoke **5/5 zero diff**.
  - Shared-tree `demo:check`/visual currently blocked by an unrelated uncommitted T08 `resolveCursor` reference; rerun after T08 lands. T03b's last clean visual run was 5/5 with zero diff.
- Painters still build their own geometry; the new item/projection caches are consumed by the source item/hit API, not yet by every painter. Moving paint onto cached projected items is T03c/T08 work.
- `price-lines` and `crosshair` share the `top` target; static price/alert lines are not yet moved to a separate base target. Axis top chips are not a separate axis target.
- Pane-local base/top canvases, axis canvases, and per-pane masks remain T03c.
- Chart style/theme/chart-type revisions are wired into `FrameScope`; `PriceScale`/`TimeScale` now expose monotonic `revision` counters (with unit coverage) and `FrameScope.scales` reads them.
- T05b study source/display wiring, T07 gestures, and T08 drawing geometry are untouched.
- Public compatibility wrappers (`drawGrid`, `drawData`, `drawOverlay`) now assume the caller owns clearing; browser public API cleanup remains T03c.

**T03c preconditions (captured from the T03 agent):**

1. `createPaneTargets()` currently maps both `pane:<id>:base` and `pane:<id>:drawings` to the same physical `pane:<id>:base` layer. A drawing-only `Light` invalidation would clear that layer while skipping the base target, erasing series/grid without repainting them. Fix before stage B by giving drawings their own physical sublayer, upgrading drawing invalidation to repaint all base-channel sources, or keeping the stage-A drawings layer until T08 owns it.
2. Register pane/axis targets per pane and supply hosts from T02/T06 layout. Cursor frames clear only pane-top/axis-top; Light clears pane-base/axis-base; other panes remain untouched.
3. Move paint onto cached projected items only where T04/T05b/T08 item schemas are settled. Series needs OHLC/body/hollow/color inputs; studies need plot/index/value/style identity.
4. Split static last-price/alert lines onto the base target from hover-reactive labels/chips on the top target; move axis chips to axis-top when T02 owns axis geometry.
5. Route direct `priceScale.min/max` and `timeScale.firstBar/barSpacing` assignments through revision-bumping methods. Emit pane-local mask events with real pane IDs, not only `main`.
6. Add tests for drawing-only invalidation not erasing base, cursor clears only top/axis-top across panes, pane-order/collapse isolation, no duplicate clears when targets share a physical layer, and paint/hit identity.

### 5.4 Earlier analysis round

The F1–F11 correction round changed this dossier only. Its historical 41-file/308-test snapshot and Gate A review remain in §6/§8.

## 6. Acceptance evidence

### 6.1 T03a commands and results (2026-10-24)

- `cd packages/charts && pnpm typecheck` → **exit 0**.
- `cd packages/charts && pnpm test` → **58 files, 408 tests passed**.
- `cd packages/charts && pnpm demo:check` → **pass**; demo bundle **587.4 KiB / 600 KiB** after the intentional 576→600 KiB budget adjustment.
- `cd packages/charts && pnpm test:visual:smoke` → **5/5 passed**, zero-pixel diff against the existing DPR 1 baselines (no golden regeneration).
- New T03a tests: 27 tests in `tests/unit/invalidation.test.ts`, `dpr-binding.test.ts`, `render-source.test.ts`, `render-frame.test.ts`.

### 6.2 T03b commands and results (2026-10-24)

- `cd packages/charts && pnpm typecheck` → **exit 0**.
- `cd packages/charts && pnpm test` → **62 files, 452 tests passed** (10 new T03b tests).
- `cd packages/charts && pnpm demo:check` → **pass**; demo bundle **593.3 KiB / 600 KiB**.
- `cd packages/charts && pnpm test:visual:smoke` → **5/5 passed**, zero-pixel diff at DPR 1 (initial dark/light, chart-type switch, study overlay, drawing).
- New T03b tests: `tests/unit/chart-sources.test.ts` (4), `tests/unit/render-cache.test.ts` (6).

### 6.4 T03c stage-B primitive (2026-10-25)

Landed the pane-local canvas primitive without switching `AtlasChart` off stage A:

- `src/render/pane-canvas.ts`: `PaneCanvasStack` owns pane base/top canvases and
  optional left/right axis base/top canvases; `createPaneTargets` describes the
  stage-B logical targets.
- Fixed the shared-base clear hazard: stage-B maps `pane:<id>:base` data and
  `pane:<id>:drawings` to one physical layer. `PaneViewRegistry.beginFrame` now
  expands a cleared layer to every target/view sharing it, so a drawing-only
  `Light` frame repaints data as well instead of erasing it. Stage-A targets use
  distinct layers, so their behavior is unchanged.
- Added registry coverage for the shared stage-B base and primitive tests for
  canvas topology, exact DPR ratios, snapshots, clear levels, and no-op resize.

Not yet wired: per-pane hosts/masks, projection, static-top split, axis chips,
and painter consumption of projected items. Those remain T03c integration.

### 6.3 Earlier analysis evidence

#### Commands and results

- `cd packages/charts && pnpm test` → **41 files, 308 tests passed** at the time of the original analysis; this is a snapshot. The working tree has since acquired concurrent T00 tests, so Gate B must re-run on the frozen artifact.
- `cd packages/charts && pnpm typecheck` → **exit 0** at the same snapshot.
- `shasum -a 256` over the captured bundles → values in §2.1; independently cross-checked against `network.json`.
- REA focused analyses (each called with `format:"directory"`, a single `source_paths` entry, `detail:"summary"`):
  - `22240…` → `ev_e41e06ba4c6beb927064f10e666cbb3b3261f7b51927d37b7114561653213bd2` (236 modules, 340,669 AST nodes; semantic graph partial)
  - `10092…` → `ev_e0fd0129c5236c88c09516f2825f216f020ddd92205518d8fdb03d030aa1e383`
  - `61048…` → `ev_d4c600c0ae1cd73cf80e63c069c3a031d455a5b1e8f33ee433641bdda0713532`
  - `39352…` → `ev_4d74417f299cbdf104186a3b9f82ef94c390d96fcbce470e011a2cdc9f4cae03`
- Static offset reads: literal `find` at the offsets cited in §2.2. REA semantic coverage is partial on the minified core (31559 omitted dynamic-call occurrences, 43401 ambiguous object-flow occurrences); all cited claims were re-read in the literal bytes, not taken from the semantic graph alone.

### Baseline and line-reference note (F11)

- T03 line references are valid against commit `0392189` (`039218970ff4a959203dd70b1c4edfade78d4904`). The working tree contains concurrent T00/API edits to `chart.ts`; reviewers must use `git show HEAD:packages/charts/src/chart.ts`, not the dirty file.
- The baseline test/typecheck numbers above are a snapshot from the original round, not a claim about the current dirty tree.

### Local-only runtime evidence (F9)

- Capture: `.parity-evidence/tradingview/2026-10-24/` (page.html, page.txt, page.png, network.json, 365 JS).
- Corrected cursor/pixel/axis/pan evidence: `.parity-evidence/verify-t03/`:
  - scripts: `probe.mjs`, `hover-matrix.mjs`, `axis-matrix.mjs`, `leave-matrix.mjs`, `pixels.mjs`, `dpr.mjs`, `dpr-mode.mjs`;
  - JSON: `tv-hover-matrix.json`, `tv-leave-matrix.json`, `tv-pixels.json`, `tv-axis-matrix.json`, `tv-base-ops.json`, `tv-dpr-1.25.json`, `tv-dpr-2.json`, `tv-force3.json`, `tv-emul2.json`.
- These are git-ignored, local-only artifacts; no screenshots or target assets are committed. Gate B should re-run them with `node .parity-evidence/verify-t03/probe.mjs` (and the specific matrix scripts) against the same public build.
- Original analyst probes and JSON are retained under `.parity-evidence/verify-t03/analyst/` (`tv-render-probe.mjs`, `tv-force-dpr.mjs`, `tv-resize.mjs`, `tv-layers.mjs`, matching `tv-*.json`). The reviewer's root-level scripts are the primary reproduction path because they separate sub-bar, bar-boundary, leave and pixel-diff cases.

### Limitations of this evidence

- The session's desktop-browser MCP was disconnected during this round, so live observation used a local Playwright Chromium launch against the same public URL rather than the host browser. REA MCP tools were available and used directly.
- The live chart is the public build on 2026-10-24 (AAPL, 1D, default studies). Only crosshair, leave, pan and resize were exercised; no drawings or indicator additions.
- Headless DPR via Playwright's `deviceScaleFactor` does not produce true device-pixel boxes; `--force-device-scale-factor` does. Real hardware and Safari/Firefox fallbacks remain untested.
- REA analyzed shipped bytes; it does not execute the target. Runtime claims are from the controlled replay, not from REA.
- The drawing/line-tool renderer chunk was not captured; drawing cache specifics are inferred from the `DataSource`/pane-view contract.

## 7. Unknowns and residual risk

| Unknown | Why it matters | Next probe |
| --- | --- | --- |
| Exact line-tool item caching and hit geometry | Atlas drawings are a major T08 dependency; current evidence is contract-level only | Capture a session after opening the drawing toolbar and creating 2–3 tools; then run focused REA on the lazily loaded line-tool chunk |
| Full `Light` vs `Full` caller matrix | Determines whether Atlas's event mapping over- or under-invalidates | Instrument the target's mask handler in a replay and log `(event, level, pane, scale)` for pan, zoom, indicator add, style change, drawing create |
| Exact producer of the bar-boundary hover `Light` frame | Explains why the target repaints the base with identical pixels; Atlas suppresses it, but the product path is still unresolved | Wrap the target's invalidation handler and log mask/level/source for hover and leave |
| Study `usePlotsZOrder` visual order | Affects study-over-study order; the band clamp is a design policy, not an observed product rule | Add two overlapping studies in a replay and sample pixel order |
| Vendor canvas hard cap vs the 64M px budget | 8K/3× or low-memory mobile can still hit a browser/vendor limit below the policy | Test large viewports in Chromium/WebKit; compare `canvas.width×height` to allocation failure |
| Safari/Firefox `device-pixel-content-box` behavior | Fallback path correctness at fractional DPR | Run the DPR probe in WebKit and Firefox |
| Atlas runtime perf baseline | The gap map is structural; no Atlas frame p95 was measured this round | Instrument demo at 50k bars, 20 studies, 100 drawings; record frame p50/p95 |
| Text hinting/blur at 1.25 with exact non-uniform ratios | Visual fidelity risk even when geometry is correct | Screenshot review at 1.25/2/3 with 11 px labels; compare edge contrast |
| Whether alerts/price lines are base or top in the product | Determines cursor repaint budget | Replay with an alert line; count base vs top ops during crosshair movement |
| Collapsed/hidden pane cursor behavior | Affects multi-pane frame cost | Replay with a collapsed study pane and move the crosshair |

Confidence summary:

- **High:** canvas topology; invalidation enum/mask split (product vs pinned); base-vs-top guard; one-rAF merge; sub-bar vs bar-boundary/leave cursor matrix and 0-pixel base diff; DPR binding math and 1/1.25/2/3 backing stores; series/study lazy item rebuild; target/clear design.
- **Medium:** complete z-order caller behavior; drawing cache/update specifics; `Light` vs `Full` event mapping; exact hover mask producer; hit-priority values.
- **Low:** vendor canvas caps, real-device DPR behavior, text rendering fidelity at fractional ratios, performance under Atlas's target workloads.

Resolved during this correction: crosshair-overgeneralization (F1), item-cache/pan contradiction (F2), missing target/clear contract (F3), first-hit vs priority (F4), undefined contract types/revisions (F5), mask misattribution (F6), linear z-order description (F7), `updateLast` impact (F8), probe retention/pan counts (F9), DPR budget policy (F10), dirty baseline note (F11).

## 8. Verifier verdict

**Verdict:** PENDING Gate A re-check (F1–F11 corrections applied). T03a/T03b verification is green: typecheck, 452 tests, demo:check, 5/5 visual smoke with zero diff.
**Checked by:** independent verifier (previous verdict: FAIL as written, `docs/parity/reviews/T03-analysis.md`); T03a self-verified by implementer
**Date:** 2026-10-24 (correction + T03a); re-check date pending
**Discrepancies:** previous R1/R4/R5/R7/R10 corrected; R2/R3/R6/R8/R9 addressed; see §3.5, §3.3, §3.4, §4.3–§4.8
**Repro commands:** see §6; re-run the four focused REA calls with the exact `source_paths`, the retained `.parity-evidence/verify-t03/` probes, and the baseline line check against `git show HEAD:...`
**Accepted residual risks:** the unknowns in §7 remain open until implementation and Gate B.
