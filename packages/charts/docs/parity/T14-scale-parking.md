# T14F — Scale parking lot (parked)

**Status:** PARKED. Do not make further price-scale changes until the
indicator work is complete. The ownership/model design is now captured in
`T02a-scale-redesign.md`; implementation remains deferred. Relative/absolute marker gating, display-surface
gating, histogram baselines, and visible study drawings are implemented;
force-overlay routing, trade-marker headroom, and a full scale redesign remain
out of scope for this phase.  
**Date:** 2026-10-25

This note answers one question: which Pine outputs should expand an indicator
pane's price range, and where Atlas differs from reference platform/reference model.

## 1. Short answer

"Only plot values contribute" is close, but not a complete rule.

The real rule is: **price-bearing visuals contribute, and only when they are
visible in the pane or on the price scale.** That is not the same as "everything
returned by a plot* function" and not the same as "plot type == series".

Examples:

- `plot(close)`: contributes.
- `plotcandle()` / `plotbar()`: their OHLC values contribute.
- `plot.style_columns` / `plot.style_histogram`: values and `histbase`
  contribute.
- `plot(close, display = display.none)`: does not contribute.
- `plotshape` / `plotchar` at relative locations: the 1/0 trigger value does
  **not** contribute.
- `plotshape` / `plotchar` at `location.absolute`: the numeric value is a price
  coordinate and does contribute.
- `plotarrow`: arrow direction/height are relative; it does not distort the
  chart scale.
- `hline`: the fixed level contributes in reference model and in observed reference platform
  behavior, even though it has no status-line/Data Window value.
- `bgcolor` / `barcolor` / fills: do not contribute by themselves.
- Drawings: reference model folds visible price-bearing drawings into the pane range.
- Tables: do not contribute.
- Marker series and trade markers: no data-range contribution; trade markers
  use pixel headroom only.

## 2. Reference platform evidence

### Plots

From reference platform's Plots documentation:

- "Only the plotted values serve in the calculation of the y range of the
  script's visual space."
  <#reference-documentation>
- `plot.style_columns` and `plot.style_histogram` "Always include the value of
  histbase in the y scale."
- `display.none`: "the hidden plot does not affect the scale of the script's
  visual space."
- Plot display surfaces include the script pane, status line, price scale, and
  Data Window.
- `force_overlay` moves a plot to the main pane, which also moves its scale
  participation to that pane.

Implication: a plot's **values** are the primary scale input, but visibility
and the target pane/scale matter. A data-window-only plot is not a pane/scale
input.

### Shapes and characters

From reference platform's Visuals Overview:

- `plotshape()` / `plotchar()` can use relative or absolute chart positions.
- Relative positions are `abovebar`, `belowbar`, `top`, and `bottom`.
- Absolute position uses the `series` value as the **price coordinate**.
- Reference platform explicitly says relative positioning "can plot series values at a
  different scale than the chart bars without interfering with the chart
  scale"; using absolute positioning with a 0/1 debug series "would distort the
  main price scale".
  <#reference-documentation>

Implication:

- `plotshape(condition, ..., location.abovebar)`: trigger values 0/1 are not
  scale values.
- `plotshape(price, ..., location.absolute)`: the price value can contribute.
- `plotchar` follows the same location model.
- `plotarrow` is explicitly useful because its series can be at a different
  scale without distorting the main chart scale.

### Hlines and fills

reference platform says a horizontal level's only output is the drawn line and it has
no status-line/price-scale/Data Window value. It does not explicitly document
its y-range participation. In practice, a far-away `hline()` can resize the
chart, and reference model models hlines as `priceLines` that are folded into autoscale.

Fills have no value of their own; they connect plots/hlines. Their visual
extent follows the anchors, not a separate series.

### Drawings

reference platform says drawings do not display numeric results in the status line,
price scale, Data Window, or hover readouts. That is a **readout/export**
statement, not an autoscale statement. Reference model's renderer supplies the concrete
autoscale behavior below.

## 3. Reference model implementation

### Marker series are excluded

`reference-source/src/renderers/native/core/autoscale.ts`:

- `computePaneScale()` considers candles/bars, non-overlay series, price lines,
  and a supplied drawings range.
- `considerSeries()` returns early unless `seriesInScale(series)`.
- It handles candle/bar and line-like series only.
- `MarkerSeries` is not line-like, so markers never contribute numeric values.

`reference-source/src/core/model/series.ts`:

- `SeriesKind` has `markers` as a distinct kind.
- `considerSeries` is only called for line-like or candle/bar kinds.
- `seriesInScale()` is `seriesShownOn(..., 'pane') || seriesShownOn(..., 'priceScale')`.

### Relative vs absolute markers

reference model maps Pine `plotshape` / `plotchar` to **labels**, not marker series
(`toScene.ts` → `markersToLabels`).

`DrawingSceneRenderer.priceRange()` then decides:

- `yloc === 'price'` (absolute): fold the label's price `y`.
- `yloc === 'top' | 'bottom'`: no price contribution.
- `yloc === 'abovebar' | 'belowbar'`: fold that bar's `high`/`low`, plus a
  pixel margin for the label size. It does **not** fold the trigger value.

So a shape above a bar can keep its label in view, but a `1` trigger never
becomes a price-scale value.

### Drawings

`DrawingSceneRenderer.priceRange()` folds visible anchors for:

- lines (`y1`, `y2` when the painted segment/extension crosses the window)
- boxes (`top`, `bottom`)
- linefills (both lines' prices)
- polylines (all visible points)
- labels (as described above)

Tables are not in `DrawingSet`; they do not contribute.

### Other reference model rules

- `priceLines` (including hlines and `trackprice`) contribute their fixed price.
- Histogram/column series include `style.base` (default 0).
- `force_overlay` series are excluded from the owning pane's scale and folded
  into the price pane via `overlaySeriesRange()`.
- Trade markers use `expandScaleByPixels()`, not their order/price values, to
  reserve pixel headroom.
- A hidden series, or one shown only in legend/Data Window, does not scale
  (`seriesInScale`).

## 4. Correct taxonomy for Atlas

| Output | Price-scale contribution? | Condition |
|---|---|---|
| `plot` line/step/area/circles/cross | yes | visible on pane or price scale; not `display.none` |
| `plot` histogram/columns | yes | values plus `histbase` |
| `plotbar` / `plotcandle` | yes | OHLC values |
| `plotshape` / `plotchar`, relative | **no** | trigger value is not a price |
| `plotshape` / `plotchar`, absolute | yes | the series value is a price |
| `plotarrow` | **no** | relative direction/size |
| `hline` / price line | yes | fixed level |
| `bgcolor` | no | color only |
| `barcolor` | no | color only |
| `fill` | no direct value | follows its anchors |
| `label` | yes, conditionally | absolute y price; above/below uses bar high/low; top/bottom no |
| `line` / `box` / `polyline` / `linefill` | yes | visible price-bearing anchors |
| `table` | no | pane-fixed |
| marker series / trade markers | **no** | no scalar range; trade markers use pixel margin |
| hidden/display-none output | no | not present on pane or price scale |
| data-window/legend-only plot | no | not present on pane or price scale |

## 4.1 Implemented Atlas changes

- `StudyPlotSchema.scaleContribution` now supports `auto`, `none`, and `price`.
- Relative `marker`/`chars` plots are excluded from scale by default.
- Absolute-price Pine markers opt into scale with `scaleContribution: "price"`.
- Display masks are mapped from Pine and scale requires the pane or price-scale
  surface; data-window/status-only outputs do not contribute.
- Histogram/columns include their baseline (default zero) in scale sampling.
- Visible study line/box/label drawings contribute their price anchors;
  tables do not.
- Tests: `study-scale-contribution.test.ts`, updated `study-taxonomy.test.ts`,
  and `PineOutputs.test.ts`.

## 5. Atlas gaps

### Confirmed bug — fixed

Atlas previously did this:

- Pine `plotshape` / `plotchar` are mapped to `marker`/`chars` plots in
  `packages/charts-pinets/src/pine/scene.ts`.
- Relative markers receive synthetic `values` of `1`.
- `studyPlotContributesToScale()` does not exclude `marker` / `chars`.
- `collectStudyScaleValues()` therefore inserts `1` into the main price range.

Reproduction in Meridian:

- Base: `min ≈ 34.58`, `max ≈ 77.14`
- Add a Pine indicator with one relative `plotshape`: `min ≈ -6.01`, `max ≈ 81.65`
- Add a barcolor-only indicator: range unchanged

This was not reference platform/reference model behavior; the mapping bug is fixed and the
marker-only browser probe now leaves the scale unchanged.

### Other gaps

1. Histogram/column `histbase` is not added to the scale range.
2. Pine `display` is not mapped into Atlas `StudyPlotDisplayTarget`.
3. Absolute marker/label placement is not distinguished from relative markers.
4. Visible Pine drawing ranges are not folded into autoscale.
5. `force_overlay` is not modeled; Atlas has no per-output target pane.
6. Trade markers have no pixel-headroom path.
7. Hidden/data-window-only outputs can still contribute if their schema plot
   has no display metadata.

## 6. Recommended future work (parked)

Do not make the rule "ignore all markers" blindly.

1. Separate **trigger/render data** from **scale data** in the plot model.
2. For Pine markers/chars:
   - relative locations: no scale value;
   - absolute location: contribute the price coordinate;
   - above/below: optionally use bar high/low plus pixel margin for label
     visibility, matching reference model.
3. Exclude marker/chars from scalar scale by default, with an explicit
   absolute-price opt-in.
4. Add `histbase` to histogram/column scale values.
5. Map `display`/`force_overlay` into scale target selection.
6. Add visible drawing ranges for labels/lines/boxes/polylines/linefills.
7. Add regression tests:
   - relative marker does not change the main range;
   - absolute marker does;
   - barcolor/bgcolor/fill do not;
   - hline does;
   - histogram includes its base;
   - hidden/data-window-only plot does not.


## 7. Parked edge-case checklist

The next scale pass must explicitly decide these, with tests:

- Relative markers vs absolute markers vs pane top/bottom.
- Marker values that are `na`, zero, boolean, or numeric price coordinates.
- Native marker plots and legacy `StudyResult.markers` with/without `price`.
- `plotshape`, `plotchar`, and `plotarrow` show_last/offset/display interactions.
- Hlines: fixed level, `display.none`, fills between hlines and plots.
- Labels: absolute price, above/below bar, pane top/bottom; label size and pixel
  margin; tooltip/collision effects.
- Lines/boxes/polylines/linefills: visible intersection, extension, invisible
  anchors, fill-only linefills, curved/closed polylines.
- Tables: never scale; pane-anchored.
- Histogram/columns baseline, negative values, area baseline, `histbase`.
- Display masks: pane, price scale, data window, status line, none, additions
  and subtractions.
- `force_overlay` outputs and per-output pane routing.
- Hidden indicator/plot, legend-only, data-window-only.
- Strategy trade markers: pixel headroom, never trade prices in the data range.
- Separate panes, bounded/percent/log/volume scales, manual ranges, scale
  ownership, and pane-scale isolation.
- `show_last`, offset, warm-up/null holes, and visible-range overscan.
- Native vs script studies and the same output type under different engines.
- Worker transport: schema/display flags must survive structured clone.
- Regression: adding a relative marker must not change the scale; adding an
  absolute-price marker or hline may.

No scale work should continue until these are designed together.
