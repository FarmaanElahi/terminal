# Rendering deep dive

**Scope:** how Atlas turns a viewport + data + studies + drawings into pixels. This document is the contract for the renderer and the source of the golden-image test plan.

The reference spike already implements the core of this design: four stacked canvases, DPR-aware resize, dirty-channel coalescing, a `ChartTypeRenderer` registry with a prepared-series contract (candle, CandleVolume, hollow, OHLC/HLC, classic HLC, high-low, line, line with markers, step, area, HLC area, columns, baseline, Renko, line break, Kagi, point & figure, Heikin Ashi), per-chart-type options, volume/SMA/Bollinger/RSI painting, axes, crosshair chips, drawing previews, selection handles, themes, and a watermark. Production extends the same model; it does not replace it with a scene graph or per-bar DOM.

---

## 1. Why Canvas 2D, layered

- **Canvas 2D** is available everywhere, has predictable text metrics, and easily handles 10k–50k candles at the observed density. The reference engine uses it, so matching its interaction envelope is realistic.
- **Layering** isolates repaint costs:
  - Crosshair movement repaints only the overlay.
  - Drawing edits repaint only drawings + overlay.
  - Study changes repaint data + their pane.
  - Pan/zoom repaint grid + data + drawings + overlay, but not UI chrome.
- **No React inside the plot.** A React render for every bar or pointer move would dominate the frame budget and make pixel tests flaky.
- **Offscreen caches** are used for expensive static content (e.g. large volume profiles, heatmaps, background grids) inside a layer, not as another public canvas.

WebGL is deliberately out of scope for the first cutover. The painter interface is backend-neutral enough to add a GPU renderer later behind the same scene description.

---

## 2. Layer model

### 2.1 Spike layers (4)

```text
+------------------------------------------------------+
| overlay   crosshair, chips, selection handles, hint |  top
+------------------------------------------------------+
| drawings  trend lines, shapes, previews              |
+------------------------------------------------------+
| data      candles, volume, studies, watermark        |
+------------------------------------------------------+
| grid      background, grid, axes, time labels        |  bottom
+------------------------------------------------------+
```

All canvases are absolutely positioned, same CSS size, and have `aria-hidden="true"` (the chart host carries the accessible summary). The overlay canvas receives pointer events; the others are `pointer-events: none`.

### 2.2 Production layers (6)

```text
+-----------------------------------------------------------+
| ui        HTML controls: legend? (or canvas legend),       |
|           study title buttons, replay badge, alerts         |
+-----------------------------------------------------------+
| interaction  crosshair, hover markers, drag previews,       |  pointer target
|              selection handles, magnetic snap indicator     |
+-----------------------------------------------------------+
| drawings     committed drawings, alerts-as-drawings         |
+-----------------------------------------------------------+
| series       candles/line/area/columns, study plots,        |
|              volume, compare overlays, annotations          |
+-----------------------------------------------------------+
| panes        pane separators, scale gutters, watermark       |
+-----------------------------------------------------------+
| base         grid, axes, session separators, time labels    |
+-----------------------------------------------------------+
```

The spike combines `panes` into `grid` and uses HTML for the legend. The production split keeps pane layout changes (e.g. dragging a splitter) from repainting the entire data layer and keeps the DOM UI from blocking pointer events on the canvas.

### 2.3 Rules

- Each layer has a `dirty` bit and a `revision`.
- Draw order is fixed. A painter cannot draw into a higher layer than assigned.
- A layer is cleared with `clearRect` only when it is dirty; a full repaint clears all dirty layers.
- The base grid must remain visible under translucent study fills; pane bodies are transparent over the single chart canvas background and have no per-pane fill.
- Axis text is painted in the base layer; crosshair axis chips are painted in the overlay layer so the base never repaints on hover.
- Canvas contexts are created with `{ alpha: true }` unless a layer is guaranteed opaque. The base layer can be opaque for a small performance win.
- Never read back from the canvas during interaction. Hit-testing uses the model.

---

## 3. Frame pipeline

```ts
function frame(now: number) {
  if (!layout || !bars.length) return;

  beginFrame();

  if (dirty.viewport || dirty.layout) recomputeViewportAndScales();
  if (dirty.studies) ensureStudyResults();
  if (dirty.data) rebuildVisibleSlice();

  if (dirty.base) {
    clear(base);
    paintPaneBackgrounds();
    paintWatermark();
    paintPriceGrid();
    paintTimeGrid();
    paintAxes();
  }

  if (dirty.series) {
    clear(series);
    ctx.save();
    clipPaneRects();
    paintVolume();
    paintMainSeries();
    paintCompareSeries();
    paintStudySeries();
    paintStudyFills();
    paintLastPriceMarkers();
    ctx.restore();
  }

  if (dirty.drawings) {
    clear(drawings);
    paintCommittedDrawings();
  }

  if (dirty.interaction) {
    clear(interaction);
    paintCrosshair();
    paintHoverChips();
    paintSelectionHandles();
    paintDrawingPreview();
    paintMagnet();
  }

  if (dirty.ui) syncDomChrome(); // throttled, not every frame

  stats.frameMs = performance.now() - start;
  dirty = 0;
  requestAnimationFrame only if needed;
}
```

### Scheduling

- Mutations call `invalidate(channel)`; `requestAnimationFrame` coalesces all invalidations into one frame.
- Never call `requestAnimationFrame` from a painter.
- If a pointer move produces multiple invalidations in one frame, only one repaint occurs.
- During a drag, don’t emit React state on every move. Emit at most once per frame for the legend/status; use direct canvas paint for the preview.
- After the frame, if a follow-live/chase mode is active and data changed, schedule another frame only when the next bar arrives.

### Budgets

| Scenario | Target |
| --- | --- |
| Static chart, first meaningful paint | < 100 ms after data is available |
| Pan/zoom frame at 10k bars | < 8 ms p95 on a mid-range laptop |
| Pan/zoom frame at 50k bars | < 16.7 ms p95; no long tasks > 50 ms |
| Crosshair move | < 2 ms (overlay only) |
| Study recalc, 50k bars, 5 studies | < 50 ms off-thread, < 10 ms synchronous tail |
| Drawing move with 500 drawings | < 8 ms |
| Memory at 50k bars + 10 studies | < 150 MB |
| Initial parse/worker startup | < 250 ms |

Measure with `performance.now()` around draw phases and Chrome DevTools Performance. CI enforces generous ceilings and records trends; local profiling enforces the real budget.

---

## 4. Coordinate systems and pixel snapping

```text
screen px (CSS)  ──DPR──►  device px  ──ctx.setTransform──►  chart px
chart px         ──TimeScale/PriceScale──►  data (index, price)
```

- CSS size is measured from the container (`ResizeObserver`).
- Backing store: `canvas.width = round(cssWidth * dpr)`, `canvas.height = round(cssHeight * dpr)`.
- Context transform: `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)`; all painter coordinates are CSS pixels.
- DPR is capped at 2 for the first release (matches the spike); test 1, 1.5, 2, and 3 to ensure no clipping.
- Snap 1px strokes to half-pixels (`Math.round(x) + 0.5`) for crisp horizontal/vertical lines. Do not snap fills or text to half-pixels.
- Wicks and bodies: center the wick on a half-pixel; use integer body edges where possible. When `barSpacing < 3`, switch to a line/column representation to avoid moiré.
- Text: use `textBaseline = "middle"` for axis labels; measure with the resolved font. Never rely on approximate character widths.
- Clip each pane to its rectangle, including halves; the clipping rectangle must include anti-aliased edges by 1px.

---

## 5. Viewport and culling

```ts
interface Visible {
  from: number; // max(0, floor(firstBar) - overscan)
  to: number;   // min(length - 1, ceil(firstBar + visibleCount) + overscan)
}
```

- `visibleCount = plotWidth / barSpacing`.
- Overscan is 1–3 bars so partially visible edges render correctly; do not overscan whole screens.
- For each series, skip bars with `x < -barWidth` or `x > plotWidth + barWidth`.
- For line/area series, include one point before/after the viewport to avoid a visible gap at the edges.
- For study lines with warm-up, start from the first non-null within the visible window and connect only across contiguous non-null runs unless the study defines gap behavior.
- For volume profiles, aggregate only the visible window; cache by `(first, last, tickSize, valueArea)`.

---

## 6. Paint order inside the series layer

Within a pane, use a fixed order so overlapping studies are predictable:

1. Chart canvas background (shared by every pane).
2. Volume histogram / volume profile background.
3. Area fills and band fills.
4. Columns/bars.
5. Candles or line/step series.
6. Study lines and markers.
7. Compare overlays.
8. Last-price line and chip anchor (chip itself in overlay, line in series).
9. Signals/markers (buy/sell, alerts) above series.
10. Pane borders/separators.

Drawings are always above series. Interaction is always above drawings. This means a drawing cannot be hidden behind a study fill, and a crosshair is never hidden by a drawing.

---

## 7. Base chart types (20)

The chart type transforms a source bar series into drawable primitives. All are calculated in data space first; the renderer only maps to pixels.

### 7.1 Candle

- Wick: 1px vertical line from high to low.
- Body: rectangle from open to close; if `open === close`, draw a 1px horizontal line.
- Rising/falling colors from the theme; `hollow` variants draw a hollow body with a colored border.
- Body width: `clamp(barSpacing * 0.66, 1, 13)`; gap between bars at least 1px.
- At very high density (`barSpacing < 2.5`), bodies collapse to 1px columns; optionally switch to a line series (user setting).

### 7.2 CandleVolume

- Candle geometry plus a volume histogram anchored at the pane bottom.
- Color the volume by candle direction; cap height to the overlay region.
- If a generic volume study is enabled, avoid duplicate histograms.
- **Current implementation:** CandleVolume uses the normal candle painter plus the generic main-pane volume-band study. There is no separate forced overlay path; if no volume study exists, no histogram is invented.

### 7.3 Hollow candles

- Rising: transparent body with up-color border; falling: filled down body.
- Doji: 1px line. Border width 1px.

### 7.4 OHLC bars

- Vertical high-low line; left tick at open; right tick at close.
- Tick length = `min(barSpacing * 0.35, 6)`; 1px strokes.
- Rising/falling based on close vs open.

### 7.5 HLC

- High-low line; right tick at close only.
- Useful for compact views; no open tick.

### 7.6 Classic HLC

- High-low line with a close tick on the right; a small horizontal dash for the prior close (if provided).
- Ensure the prior-close marker does not overlap the current bar at high density.
- **Current spike:** the prior-close dash is drawn in the muted theme color; direction is derived from the previous close, with the bar body as the fallback for the first bar.

### 7.7 Line

- Polyline through closes; optional `lineWidth`, `lineStyle`, `priceLine`.
- Break the path on null/gap bars based on the series gap policy.
- Use `lineJoin="round"` for smooth turns and `lineCap="round"`.

### 7.8 Line with markers

- Line plus a marker at each bar or at selected events (signals, alerts).
- Marker shapes: circle, square, diamond, arrow up/down. Size in screen px, not data units.
- Collision rule: skip markers when spacing is below a threshold unless `alwaysShow` is set.
- **Current spike:** a filled circle is drawn at every close when `barSpacing >= 6`; the signal/event input and alternate marker shapes remain production targets.

### 7.9 Step line

- Horizontal segment at each close, vertical connector at the next bar. The last segment extends to the plot edge only if `extendRight` is set.
- Support `stepMode: "before" | "after"`.

### 7.10 Area

- Filled path from the close line to a baseline (pane bottom or a configurable price).
- Gradient fill optional; stop at the baseline, not the axis.
- Clip to pane; anti-alias the top edge.

### 7.11 HLC area

- Area from the close line to the low line, with the high-low envelope rendered as a thin line.
- Avoid double-filling the baseline.
- **Current spike:** close-to-low fill plus separate faint high and low paths; the close line is painted last. The fill is clipped to the pane.

### 7.12 Columns

- Vertical column from open to close, with high-low wicks optionally hidden.
- Column width uses the same body-width rule as candles.
- Color by direction or by a supplied color series (e.g. volume delta).
- **Current spike:** filled body plus a 1px high-low wick, colored by `close >= open`; full high/low drives autoscaling.

### 7.13 High-low

- A vertical range line per bar, colored by direction; no body.
- Optionally shade the range between high and low with a low-alpha fill.

### 7.14 Heikin Ashi

Transformation:

```text
HA.close = (open + high + low + close) / 4
HA.open  = (prevHA.open + prevHA.close) / 2  (first bar: (open + close) / 2)
HA.high  = max(high, HA.open, HA.close)
HA.low   = min(low, HA.open, HA.close)
```

- Render as candles using transformed OHLC.
- The data store keeps raw bars; the transform is a derived series cached by source revision.
- Legend shows raw OHLC or HA OHLC explicitly; do not silently mix them.
- Warm-up: first bar uses the documented seed; test consistency across reloads.

### 7.15 Baseline

- Normalize price around a baseline (first visible close, session open, or user value).
- Fill above the baseline with up color and below with down color.
- The price scale remains absolute by default; a percent scale can be enabled.
- Handle equal-to-baseline with a 1px neutral line.
- **Current spike:** close line + clipped two-tone fill; baseline defaults to the first visible close and can be overridden through `chartTypeOptions.baselinePrice`. The scale is absolute, and baseline normalization/percent mode remains a production target.

### 7.16 Drawdowns

- Compute the running peak from the first visible bar (or all history) and draw the percentage drawdown below a zero line, or overlay shaded drawdown regions on price.
- The scale is percent; labels show negative values.
- Define the anchor (visible window vs all loaded history) in the study inputs; tests must pin it.

### 7.17 Renko

- **Current spike:** close-based bricks with a one-brick reversal. The first close is the initial anchor; each confirmed move of `renkoBrickSize` emits a brick. The default is 1% of the first close, capped at 50,000 bricks. Volume is split evenly when one source bar confirms several bricks.
- `renkoBrickSize` is an absolute price amount supplied through `chartTypeOptions`; ATR/percent sizing, configurable reversal counts, and intrabar high/low brick construction remain production targets.
- Bricks are index-spaced, not time-spaced; each brick carries the timestamp of the source bar that confirmed it. A display-to-source index mapping is retained for hover, legends, drawings, and time labels.
- Partial bricks are not drawn until confirmed.
- Renko studies evaluate on brick closes (`studySource: "display"`); the legend continues to report the raw source OHLC because the current legend contract is source-based.

### 7.18 Line break

- Three-line break by default: a new line only when the close breaks the previous N lines’ extremes.
- Each line is a vertical box/line at the next index; color by direction.
- Define the reversal rule and “new line” price explicitly; tests cover continuations and reversals.
- **Current spike:** `lineBreakLines` defaults to 3 (clamped to 1–100). The first bar seeds a close-to-close line; later closes add a line only above the highest high or below the lowest low of the previous N display lines. The new line opens at the prior line’s close, carries the confirming source index/time, and is capped at 50,000 lines. Studies evaluate on line closes (`studySource: "display"`), and volume is copied from the confirming source bar.

### 7.19 Kagi

- Yang/yin lines with a reversal amount (percent or ATR). Build a sequence of alternating shoulders/waists.
- Line thickness changes at reversals; optional color change.
- The time axis uses source times for the vertices; the x-spacing is index-based unless time mode is enabled.
- Handle the initial line and insufficient data without dividing by zero.
- **Current spike:** `kagiReversal` is an absolute price amount (default 1% of the first close). A line extends to new close extremes; a reversal finalizes it at the prior extreme and opens the next line there. Yang lines use a heavier stroke than yin lines, the confirming source index/time is retained, and studies evaluate on line closes. Percent/ATR sizing and shoulder/waist labels remain production targets.

### 7.20 Point & Figure

- Box size and reversal count (1/2/3) in price or percent.
- Columns are X (rising) and O (falling); a new column starts on a reversal.
- X/O glyphs are drawn with strokes, not fonts, to keep pixel scaling crisp.
- Time labels at column starts; crosshair maps a column to its source time range.
- Large price ranges require culling glyphs outside the pane.
- **Current spike:** `pointFigureBoxSize` is an absolute price amount (default 1% of the first close) and `pointFigureReversal` defaults to 3 boxes. Closes are mapped to floor box levels; columns are index-spaced and mapped back to the bar that last extended or reversed them. `v` stores the box count so the painter can draw X/O strokes without a second column type. The volume overlay is suppressed because `v` is not volume and volume plays no role in the P&F transform. Studies evaluate on the column series.

### Shared chart-type contract

```ts
interface ChartTypeOptions {
  renkoBrickSize?: number;       // absolute price units; default 1% of first close
  baselinePrice?: number;        // default first visible close
  lineBreakLines?: number;       // default 3
  kagiReversal?: number;         // absolute price units; default 1% of first close
  pointFigureBoxSize?: number;   // absolute price units; default 1% of first close
  pointFigureReversal?: number;  // boxes; default 3
}

interface PreparedSeries {
  bars: readonly Bar[];                 // display order
  barAligned: boolean;                  // display index === source index
  sourceIndex: readonly number[] | null; // display -> source
  studySource: "source" | "display";    // raw bars or prepared display bars
  sourceIndexAt(displayIndex: number): number;
  studyIndexAt(displayIndex: number): number;
  displayIndexForTime(time: UnixMs): number;
  timeAt(displayIndex: number): UnixMs;
}

interface ChartTypeRenderer {
  id: ChartType;
  label: string;
  closeOnly: boolean;
  prepare(source: readonly Bar[], options?: ChartTypeOptions): PreparedSeries;
  paint(context: PriceSeriesPaintContext): void;
}
```

`prepare` is pure and cacheable; `paint` must not mutate data. `createPreparedSeries` builds the identity mapping used by bar-aligned types, while sequence types pass one source index per display bar. The chart controller uses `preparedSeries.bars.length` for the time scale and visible range, `sourceIndexAt` for raw legend lookup, `studyIndexAt` for study arrays, and `displayIndexForTime` for drawing anchors and hit tests. This is why Renko, Kagi, P&F, and line break do not require a separate rendering path.

`ChartTypeOptions` is part of the `AtlasChartOptions` surface and can be replaced at runtime with `setChartTypeOptions(patch)`. The controller recomputes the prepared series and resets the legend key; changing the display length rebases the viewport only when the chart was pinned to the right edge.

The current wave labels the chart type in the legend and keeps the legend on raw OHLC. `LegendPayload.index` is the source index; `displayIndex` identifies the prepared display bar. That keeps raw and transformed values explicit. Bar-aligned types evaluate studies on source OHLCV and map them through `studyIndexAt`; Renko sets `studySource: "display"` so SMA/BB/RSI evaluate on brick closes. A later study contract can replace this boolean with explicit input declarations (source, display, compare, or transformed series).

---

## 8. Volume

### 8.1 Overlay mode (default)

- Region height: 14–20% of the main pane (spike: 14%, 26–84px).
- Baseline at the pane bottom; bars grow upward.
- Max volume computed from the visible window; use a stable percentile (e.g. 99th) to prevent one spike from flattening everything, with a full-max option.
- Bar width matches candles but is capped at 11px.
- Colors: up/down soft; use a separate “volume” color for neutral/unknown direction.
- A subtle separator line marks the top of the volume region; it must not look like a price grid line.
- If the price scale is tight, volume bars may overlap wicks; that is accepted in band mode.
- **Plot renderers:** studies choose an explicit renderer per plot: line, line with breaks, step, step with breaks, step with diamonds, histogram, cross, area, area with breaks, columns, or circles. Break variants stop at nulls; step variants use true horizontal/vertical geometry; cross/circles are point glyphs. Indicator-level price labels are drawn as distinct axis chips.
- **Clarified contract:** the generic `volume` study renders in this main-pane lower band by default. It shares the time axis and chart width but keeps a private 0..max volume normalization; volume never enters the price scale or its autoscale. Per-instance color/width/opacity/visibility live on the study. An explicit separate-pane placement remains available for other studies and as an opt-in for volume. The old `show.volume` overlay and dedicated volume-pane layout are removed.

### 8.2 Pane mode

- Independent scale 0..max; its own axis labels (abbreviated).
- Height resizable, default 18–22% of the chart.
- Pane title “Volume” with current value and up/down color.

### 8.3 Volume profile family (VPVR, VPFR, SVP)

- Bin price into rows using `rowSize` or a target row count.
- Accumulate volume at each row over the chosen range (visible, fixed range, session, anchor).
- Draw horizontal bars from the left/right edge; value area (70% default) highlighted; POC line.
- Cache the profile and invalidate only when the visible range, bin size, or data revision changes.
- Performance: use typed arrays and a single path per row group; cap rows to avoid thousands of tiny draw calls.

---

## 9. Overlay studies and fills

### 9.1 Line plots

- Stroke with 1.5–2px for primary overlays, 1px for bands; round joins.
- Gaps: break the path at null/NaN values, unless `connectGaps` is set.
- Avoid drawing a segment between two points separated by more than the visible window; clip first.

### 9.2 Bands

- Build the upper path, then the lower path in reverse, close, fill.
- Stroke the boundary with a low-alpha line.
- Do not fill across null gaps; split into multiple polygons.
- Bollinger/BBW/KC/Donchian share the band painter.

### 9.3 Histograms and columns

- Anchor at zero or the pane’s baseline; draw positive/negative colors distinctly.
- Hide bars narrower than 1px; group adjacent bars when density is high.
- MACD histogram, OBV delta, and volume delta use this painter.

### 9.4 Markers and signals

- Draw after lines so they remain visible.
- Marker size in CSS px; use a collision grid to skip overlapping markers.
- Hover/click hit-testing uses a small radius independent of the visual size.

### 9.5 Tables/heatmaps

- Volume profiles and option-like heatmaps use cached offscreen canvases or `ImageData` when the cell count is high.
- Build a color ramp from the theme; avoid per-cell `fillRect` when the grid is dense (batch rows).

### 9.6 Pane-specific scales

- RSI/Stochastic/StochRSI: 0–100, guide bands at 30/70 or 20/80; optional shading.
- MACD: symmetric around zero; include both signal and histogram.
- ATR/volume: 0..max with padding.
- Custom studies declare `scale: "bounded" | "price" | "percent" | "auto"`.

---

## 10. Axes and labels

### 10.1 Price axis

- Compute ticks inside the pane, with a target density of one per ~48px (spike) / configurable 36–64px.
- Hide labels that collide with the last-price chip or pane separators.
- Format based on symbol precision and visible span; e.g. 2 decimals for equities above $1, 4 for FX, dynamic for crypto.
- Last-price chip: fill with the accent color (or up/down), rounded rectangle, text in the contrast color; clamp vertically so it never leaves the pane.
- Axis interactions: drag to scale, double-click to autoscale, hover shows the price under the cursor.
- Optional countdown to bar close for intraday timeframes; respect exchange time.

### 10.2 Time axis

- Collect candidate ticks at calendar-aware steps: 1/5/15/30 min, 1/3/6/12 h, 1 day, 1 week, 1 month, 3 months, 1 year.
- Measure label width; increase the step until labels do not overlap.
- Align labels to boundaries (midnight/session open/Monday/month start), not arbitrary bar indices.
- Include the year when it changes or when the visible range spans years.
- Draw session separators and weekend shading only if session mode requires it; do not draw every weekend at intraday zoom.
- Crosshair time chip: same formatting as the axis, clamped to the plot; a second format (full date + time) appears in the legend or tooltip.

### 10.3 Pane titles/legends

- Study title rows are UI controls, not canvas text, when they need buttons (visibility, settings, remove). This improves accessibility.
- Values in the legend update on crosshair hover or the latest bar; throttle to one update per frame.
- Legends must not obscure critical data for long; allow collapsing and positioning.

---

## 11. Crosshair and overlay

- Vertical line across all panes at the nearest bar center; horizontal line only in the hovered pane.
- Dashed 1px line with a subtle shadow/contrast stroke for light themes.
- Price chip on the price axis at the hovered price; time chip on the time axis at the hovered time.
- Follow the mouse when between bars? Observed behavior: snap to the nearest bar’s x for the vertical line; the horizontal line follows the actual y.
- Legend switches from “last bar” to “hovered bar” values; show a “last” indicator when leaving.
- When the crosshair leaves the plot, restore the latest values and hide the lines.
- Magnetic snap indicator only when the magnet is on and a candidate is within radius.
- Selection handles are above the crosshair; the crosshair is above drawings.
- On touch, a crosshair appears on long-press/tap; a second tap or outside tap dismisses it. Do not leave a stuck crosshair after `pointercancel`.

---

## 12. Drawing rendering

- All anchors resolve through the current time/price scales every frame; drawings never cache screen coordinates across a viewport change.
- Style resolution: drawing override → tool default → theme default.
- Line styles: solid, dashed, dotted; widths 1/2/3; arrows use filled paths.
- Handles: 6–8px squares/circles, white/accent fill with a dark outline for contrast; only when selected and not locked.
- Previews use the same painter as committed drawings with reduced alpha and no handles. The anchor under creation gets a small ring.
- Text boxes: measure and wrap within a maximum width; keep inside the pane; scale font with UI density, not chart zoom (unless the tool specifies anchored text).
- Patterns (XABCD, Elliott): label each anchor; validate the sequence before committing; show invalid anchors in an error color.
- Hit-testing is delegated to the tool, not the painter. The renderer exposes anchor geometry and line segments for tests.
- Drawings with anchors outside the visible data: clip paths but keep labels readable; do not drop the drawing from the model.
- Locked/hidden drawings are excluded from hit-testing and (if hidden) painting.

---

## 13. Text and typography on canvas

- Use a single font stack per theme, resolved once. Measure label widths with the same font string used to paint.
- Default sizes: axis 11px, legend title 12px, legend values 11–12px, watermark 42–92px. Use integer px in tests.
- Numbers use tabular figures where the font supports it (`font-variant-numeric: tabular-nums` in DOM; canvas depends on the font).
- Truncate long symbol names with an ellipsis; do not let the legend overflow the plot.
- Avoid `ctx.measureText` in tight loops; cache metrics by `(font, text)` with an LRU keyed by theme/density.
- Contrast: axis text must meet 4.5:1 against the axis background; grid lines may be lower contrast but must remain visible.
- Do not use emoji for chart glyphs; draw shapes.

---

## 14. Themes and color

```ts
interface ChartTheme {
  bg: string; axis: string; grid: string; separator: string;
  text: string; muted: string; faint: string;
  up: string; down: string; upSoft: string; downSoft: string;
  accent: string; accentSoft: string; accentText: string;
  crosshair: string; crosshairBg: string;
  sma20: string; sma50: string; bbLine: string; bbFill: string;
  rsi: string; rsiFill: string;
  selection: string; drawing: string; drawingAlt: string;
  chip: string; chipText: string;
  rsiBand?: string;
}
```

- Semantic roles, not brand colors, are consumed by painters.
- Light theme is not a simple inversion: grid/axon contrasts are tuned independently; volume and band alphas are lower.
- Provide a high-contrast variant and a color-blind-safe palette (up/down distinguished by blue/orange in addition to shape/hollow style).
- Validate contrast in unit tests for text roles and in visual snapshots for lines/fills.
- Theme switching swaps the resolved theme and invalidates all layers. CSS variables update separately for DOM chrome.

---

## 15. DPI, resize, and lifecycle details

- Use `ResizeObserver` on the container; coalesce observer bursts into one rAF and dedupe integer CSS size + DPR before doing work.
- `LayerStack.resize` only assigns `canvas.width`/`height` when the backing dimensions actually change, then reapplies the DPR transform. Reassigning dimensions clears pixels, so redundant resizes must be no-ops.
- On a real resize: recompute layout, resize canvases, reapply context transforms, rebase viewport if pinned to right, preserve pane proportions, and repaint synchronously in the same cycle. Never defer the repaint after clearing a backing store or the browser can present a blank frame.
- Detect DPR changes (window moved between monitors): compare `devicePixelRatio` each resize/paint; rebuild backing stores once when it changes.
- Avoid resetting `ctx` state per painter: each painter saves/restores only what it changes; the layer pipeline resets transform at the start of a frame.
- Clear with `ctx.clearRect(0,0,cssWidth,cssHeight)` after setting transform to identity? In the spike, clear with `setTransform(1,0,0,1,0,0)` and device dimensions, then restore the DPR transform. Document this to avoid half-cleared edges.
- On `visibilitychange`, pause expensive timers/workers; resume and repaint on return.
- On `destroy`, remove observers/listeners and release references to canvases; browsers reclaim backing stores, but explicitly set width/height to 0 can help in long-lived SPAs.

---

## 16. Caching

| Cache | Key | Invalidate |
| --- | --- | --- |
| Prepared chart type | `(seriesRevision, type, options)` | data/type/options change |
| Study results | `(seriesRevision, studyConfig, session)` | data/settings change |
| Volume max | `(visible.from, visible.to, revision)` | viewport/data change |
| Profile rows | `(range, rowSize, revision)` | range/data change |
| Text metrics | `(font, text)` | theme/font/density change |
| Rendered static layers | `(baseRevision, theme, viewport)` | any of those change |
| Last price label | trivial | data/viewport change |

Caches are bounded (LRU or explicit) to prevent memory growth when the user pans across years. Do not cache pixel positions that depend on a viewport that has changed; store normalized geometry or data-space values.

---

## 17. Performance techniques

1. **Cull early:** skip bars outside the visible index range and x-range.
2. **Batch paths:** create one path per series (or per contiguous segment), not one `beginPath` per bar.
3. **Avoid shadows/blur in hot loops.** Shadows are per-frame killers; use a low-alpha stroke instead.
4. **Minimize state changes:** group fills/strokes by color where possible; set `fillStyle` once per group.
5. **Pixel snapping only where needed:** strokes, not text/fills.
6. **Use typed arrays** for study results and volume maxima; avoid allocating per bar in the frame.
7. **Incremental updates:** append/update the last bar without recomputing the entire study; recompute only the tail.
8. **Offload:** resampling, profiles, and heavy studies to a worker; transfer arrays.
9. **Throttle UI state:** legend text updates once per frame, status every 250ms.
10. **Do not measure text per bar.** Cache the font and axis labels.
11. **Skip layers:** crosshair-only frames repaint overlay; drawings-only frames repaint drawings+overlay.
12. **Avoid layout thrash:** read container size once per resize, never inside paint.
13. **Warm up:** compile shaders (future) / precompute path strings? Not applicable; keep first paint synchronous and small.
14. **Test under CPU throttling** (4×) and with a 50k fixture.

### Density fallbacks

- `barSpacing < 2.5`: draw bodies as 1px columns; skip wicks if they are sub-pixel.
- `barSpacing < 1.2`: switch to line/area if the chart type permits, or draw min/max columns per device pixel.
- Many studies (>10 overlays): offer visibility toggles; dim non-focused studies; avoid repainting hidden series.

---

## 18. Visual regression specifics

- Deterministic fixtures: fixed bar array, fixed viewport, fixed theme, fixed DPR, fixed fonts (use the system stack available in CI or bundle a test-only font).
- Disable animations and crosshair blinking.
- Screenshot at 1280×800, 1440×900, 390×844 (mobile), DPR 1 and 2.
- One golden per chart type, per theme for the base candle chart, per study family, and per drawing category.
- Ignore anti-aliasing noise with a small per-pixel threshold and a max-diff ratio; never ignore layout shifts.
- Inspect diffs as artifacts on failure; store a compact manifest with viewport/data hashes.

---

## 19. Current spike coverage vs. production

| Capability | Spike | Production target |
| --- | --- | --- |
| Layers | 4 canvases | 6 canvases / cached sublayers |
| Chart types | All 20 + volume | All 20 |
| Studies | 41 native definitions + generic panes | All 41 + custom/runtime |
| Drawings | 14 Wave-1 tools | ~97 |
| Pan/zoom | Wheel + drag, cursor anchor, pinch, keyboard, price-axis drag | Wheel, trackpad, pinch, keyboard, axis zoom |
| Crosshair | Lines + chips + legend + keyboard/aria-live | Multi-pane, locked, touch |
| Panes | Volume + RSI + generic study panes | Arbitrary resizable panes, splitters, profiles |
| DPI | 1/2 cap | 1–3, runtime changes |
| Themes | Dark, light, high contrast, color-blind | + custom tokens |
| Workers | Protocol + in-process fallback | Bundled worker scheduler |
| Replay | Cursor/hide-future/step/speed | Full product replay |
| Accessibility | Focus, keyboard crosshair, live OHLC values | Full semantic mirror + screen reader |
| Tests | 133 unit + 7 integration + browser matrix + stress/fuzz | Full pyramid + pixel goldens + perf |

The renderer’s public painter contract is stable enough that adding chart types and studies does not require touching the layer pipeline.

---

## 20. Renderer acceptance gates

- All chart types render from the same fixture without exceptions, including empty, one-bar, doji, gap, and 50k-bar cases.
- Every study produces finite values where defined and explicit gaps where not.
- Pan/zoom is pixel-accurate and stable across DPRs.
- No canvas exceeds its pane; no label overlaps its neighbor or the last-price chip.
- Crosshair movement does not repaint data layers (verify via instrumentation).
- A 50k-bar candle chart pans at p95 < 16.7ms on the reference laptop; 10k bars < 8ms.
- Theme snapshots pass contrast checks.
- Golden images match within the documented threshold; diffs are explainable, not accepted casually.
