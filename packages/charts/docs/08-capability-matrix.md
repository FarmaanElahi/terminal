# Capability and parity matrix

This is the working parity checklist. It distinguishes **observed inventory** (scope), **spike coverage** (already exercised in the reference implementation), and **production status** (planned, in progress, done). A checked box requires a behavior spec and a test, not just a menu item.

Legend: `●` implemented in spike · `○` planned · `—` not applicable / deferred · `?` unknown detail requiring validation.

---

## 1. Chart types (20 observed)

Current spike coverage: **20 of 20** chart types. Drawdowns uses a percent-valued display series and percent-labelled axis; the legend still reports raw OHLC. The implementation uses a shared `ChartTypeRenderer` registry with a prepared-series contract: bar-aligned types use an identity source mapping, and sequence types return display bars with an explicit display-to-source index map. Heikin Ashi proves the transformed-series path; Renko, line break, Kagi, and point & figure prove the sequence path, including display-based studies (`studySource: "display"`). `ChartTypeOptions` currently exposes `renkoBrickSize`, `baselinePrice`, `lineBreakLines`, `kagiReversal`, `pointFigureBoxSize`, and `pointFigureReversal`. Footprint and session profile remain separate overlay/study families, not chart types.

| # | Chart type | Spike | Production | Notes / test focus |
| --- | --- | --- | --- | --- |
| 1 | Candle | ● | ○ | Body/wick geometry, hollow/doji, density fallback |
| 2 | CandleVolume | ● | ○ | Candle painter + generic main-pane volume-band study; no separate overlay path |
| 3 | Hollow candles | ● | ○ | Hollow rising, filled falling, 1px border |
| 4 | OHLC bars | ● | ○ | Open/close ticks, high-low range |
| 5 | HLC | ● | ○ | Close tick only; direction derived from previous close |
| 6 | Classic HLC | ● | ○ | Close tick + muted prior-close dash; dense-overlap rule pending |
| 7 | Line | ● | ○ | Close path, gaps, width, last point |
| 8 | Line with markers | ● | ○ | Circle at every close above the spacing threshold; signals/shapes pending |
| 9 | Step line | ● | ○ | After-step path, extension |
| 10 | Area | ● | ○ | Close baseline, gradient, clipping |
| 11 | HLC area | ● | ○ | Close-to-low clipped fill + faint high/low envelope |
| 12 | Columns | ● | ○ | Filled body + high-low wick; full-range scaling |
| 13 | High-low | ● | ○ | Range line; direction from previous close, no shade yet |
| 14 | Heikin Ashi | ● | ○ | Transform seed/recurrence; raw OHLC legend |
| 15 | Baseline | ● | ○ | First-visible/user baseline, clipped two-tone fill; absolute scale |
| 16 | Drawdowns | ● | ○ | Running-peak percent display, zero line, percent axis, raw legend, price-study suppression |
| 17 | Renko | ● | ○ | Close-based bricks, absolute/1% size, source map, display-based studies; ATR and reversal count pending |
| 18 | Line break | ● | ○ | N-line close-break, source map, display studies; intrabar rule pending |
| 19 | Kagi | ● | ○ | Absolute reversal, yang/yin stroke weight, source map; percent/ATR pending |
| 20 | Point & figure | ● | ○ | Box/reversal, stroked X/O, box count in `v`, volume suppressed |

**Gate:** all 20 have transform tests, edge fixtures, legend semantics, and goldens at three densities.

---

## 2. Built-in studies (41 observed)

### 2.1 Trend / averages (9)

| Study | Spike | Production | Key semantics |
| --- | --- | --- | --- |
| SMA | ● | ○ | Warm-up, gaps, source input |
| EMA | ● (function) | ○ | Seed, smoothing, gaps |
| WMA | ● | ○ | Linear weights |
| VWMA | ● | ○ | Volume weighting, zero volume |
| DEMA | ● | ○ | Double smoothing, warm-up |
| TEMA | ● | ○ | Triple smoothing, warm-up |
| HMA | ● | ○ | WMA composition, rounding |
| ALMA | ● | ○ | Offset/sigma, window |
| GMMA | ● | ○ | 12/24 EMAs group, colors |

### 2.2 Bands / volatility / trend (6)

| Study | Spike | Production | Key semantics |
| --- | --- | --- | --- |
| Bollinger Bands | ● | ○ | Period, std dev, basis, fill |
| BBW | ● | ○ | Width formula, zero basis |
| BBP | ● | ○ | Band position/percent, zero-width band |
| Keltner Channels | ● | ○ | ATR/EMA, multiplier |
| SuperTrend | ● | ○ | ATR period/multiplier, flip state |
| Parabolic SAR | ● | ○ | Step/max, initialization |

### 2.3 Volume / price (6)

| Study | Spike | Production | Key semantics |
| --- | --- | --- | --- |
| Volume | ● | ○ | Overlay/pane, max/percentile |
| VWAP | ● | ○ | Session reset, typical price, volume source |
| AVWAP | ● | ○ | Anchor resolution, reset policy |
| VPVR | ● | ○ | Visible range, row size, value area, POC |
| VPFR | ● | ○ | Fixed range/profile boundary |
| SVP | ● | ○ | Session profile, split sessions |

### 2.4 Price structure / breadth (5)

| Study | Spike | Production | Key semantics |
| --- | --- | --- | --- |
| HighLow52 | ● | ○ | 52-week window, session calendar |
| Levels | ● | ○ | Pivot/round levels, axis style |
| OBV | ● | ○ | Direction, equal close, cumulative |
| CMF | ● | ○ | Money flow volume, zero range |
| CHO | ● | ○ | EMA fast/slow, accumulation/distribution |

### 2.5 Ichimoku / sessions (4)

| Study | Spike | Production | Key semantics |
| --- | --- | --- | --- |
| Ichimoku | ● | ○ | Tenkan/Kijun/Senkou spans, displacement, future |
| Pivots | ● | ○ | Classic/Fibonacci/Camarilla, session boundary |
| ORB | ● | ○ | Opening range duration, session, breakouts |
| BASES | ● | ○ | Base detection rules (?) |

### 2.6 Momentum / oscillators (11)

| Study | Spike | Production | Key semantics |
| --- | --- | --- | --- |
| RSI | ● | ○ | Wilder smoothing, warm-up, flat series |
| MACD | ● | ○ | Fast/slow/signal, histogram |
| Stochastic | ● | ○ | %K/%D smoothing, range zero |
| StochRSI | ● | ○ | RSI of RSI, bounded 0–1/0–100 |
| CCI | ● | ○ | Typical price, mean deviation, zero dev |
| ATR | ● | ○ | True range, Wilder smoothing |
| DMI | ● | ○ | +DI/-DI/ADX, warm-up |
| TSI | ● | ○ | Double EMA of momentum, normalization |
| ROC | ● | ○ | Lookback, percent/absolute |
| CRSI | ● | ○ | Composite RSI/streak/percent-rank |
| WPR | ● | ○ | Williams %R, inverted scale |

**Total: 41.** All 41 native definitions are registered. The reference shell seeds only the removable main-pane volume band by default; SMA, BB, RSI and every other indicator are added as generic instances from the study library. The legacy `StudiesFlags`/`computeStudies`/`setStudy`/`setVolumePane` and built-in RSI/overlay painters are removed, so the generic study library is the only indicator path.

**Gate:** each study gets:
- a formula spec with inputs/defaults;
- a warm-up and gap policy;
- hand-computed/reference fixtures with documented tolerance;
- a pane/scale and legend definition;
- one golden for the study family;
- incremental-tail equivalence on append/update.

---

## 3. Drawing tools (~97 observed across 12 categories)

The exact tool names come from the observed toolbar/export inventory. The production matrix must contain one row per tool. This table is the working category map and delivery wave.

| Category | Approx. count | Representative tools | Wave | Test focus |
| --- | --- | --- | --- | --- |
| Lines | 8–10 | Trend, ray, extended, horizontal, vertical, cross, parallel channel | 1 | Anchor count, extension semantics, hit tolerance |
| Shapes | 10–14 | Rectangle, ellipse, triangle, polyline, arc, arrow, marker | 1 | Geometry, fill/stroke, handles |
| Text/annotation | 5–7 | Text, callout, note, price note, comment | 1 | Wrapping, clamping, editing |
| Fibonacci | 8–10 | Retracement, extension, fan, arcs, time zones, channel | 2 | Ratio levels, labels, inversion |
| Gann | 5–7 | Fan, box, square, angles | 2 | Scale/ratio semantics, geometry |
| Pitchfork | 5–7 | Standard, Schiff, modified Schiff, inside | 3 | Anchor order, parallel lines, extensions |
| Patterns | 12–15 | XABCD, Elliott waves, head & shoulders, triangles, three drives | 3 | Sequence validation, labels, completion |
| Position/forecast | 6–8 | Long/short position, forecast, projection, risk/reward | 3 | Reward/risk math, account size |
| Measurement | 5–7 | Date/price range, measure, projected range | 3 | Units, percent, time span |
| Brushes | 4–6 | Highlighter, freehand, arrow marker | 4 | Simplification, smoothing, hit stroke |
| Alerts | 2–4 | Price alert line, drawing alert | 4 | Trigger semantics, persistence |
| Long tail | remainder | Observed tools not in the above families | 4 | One spec/test each; no stubs |

**Working total:** ~97. The exact taxonomy is a P0 deliverable; do not ship a guessed tool name or a visual-only stub.

**Phase 3 spike:** Wave 1 is implemented end-to-end: trend line, ray, horizontal, vertical, cross, parallel channel, rectangle, ellipse, triangle, arc, polyline, arrow, text, and callout. Each tool has a creation state machine, generic hit testing, handles, command integration, versioned serialization, and browser coverage. Waves 2–4 remain.

### Drawing requirements (every tool)

- Create state machine (clicks/anchors, preview, cancel).
- Edit/move/resize with constraints.
- Selection handles and hit-testing.
- Style defaults and overrides.
- Undo/redo as one command per drag.
- Serialize/deserialize with schema version.
- Keyboard path and accessible name.
- Visual snapshot in at least one theme.
- Behavior test for degenerate data (zero range, anchors off-screen, huge coordinates).

---

## 4. Plugin classes (45 observed)

The observed bundle exports roughly 45 plugin classes. Atlas defines an independent SDK rather than recreating those classes.

| Plugin family | Observed count (approx.) | Atlas SDK |
| --- | --- | --- |
| Custom series/chart renderers | tbd | `ChartTypeRenderer` with prepared-series mapping; plugin wrapper later |
| Study definitions | tbd | `StudyPlugin` with inputs/plots/calculate |
| Drawing tools | tbd | `DrawingToolPlugin` with anchors/hit/geometry |
| Data transforms | tbd | `DataTransformPlugin` |
| Renderers/overlays | tbd | `OverlayPlugin` with pane/scale hooks |
| Alerts/annotations | tbd | `AlertPlugin` (capability-gated) |

**Gate:**
- [ ] Exact export inventory mapped and classified.
- [ ] Manifest with ID/version/capabilities.
- [ ] Worker isolation for untrusted plugins; no network/storage unless declared.
- [ ] Timeout/size limits.
- [ ] Registration/unregistration without leaks.
- [ ] Compatibility test with a sample plugin.
- [ ] Docs and examples.

---

## 5. Product capabilities

| Capability | Spike | Production | Gate |
| --- | --- | --- | --- |
| Symbol search/switch | ● basic dropdown | ○ full | Recent/favorites, keyboard, metadata |
| Timeframes | ● 1D/1W/1M | ○ full | Intraday/custom, tokenized requests |
| Price scales | ● linear/log/percent + manual | ○ production | Axis drag, autoscale, precision |
| Pan/zoom | ● mouse/wheel/pinch/axis drag | ○ full | Trackpad, touch, keyboard |
| Crosshair | ● + keyboard | ○ multi-pane | Snap, labels, touch, accessibility |
| Legend | ● | ○ full | Hover values, studies, compare, collapse |
| Studies | ● 41 native definitions + panes; line/stepline/histogram/columns/area/OHLC/candle/marker/chars/bgcolor/barcolor plus break/glyph extensions; per-bar colors/text/OHLC; indicator drawings; three-tab definition-driven settings; scalar/OHLC capability gating; alerts limited to scalar plots | ○ custom/runtime studies | Reorder, external runtime, incremental tail |
| Multi-pane | ● volume band + RSI + generic study panes | ○ arbitrary/resizable | Splitters, keyboard |
| Drawings | ● 14 Wave 1 + persistence | ○ ~97 | Waves 2–4, style editor |
| Undo/redo | ● + fuzz | ○ full | Coalescing, multi-select |
| Themes | ● dark/light/high-contrast/color-blind | ○ custom tokens | Token injection, formal contrast sign-off |
| Compare | ● percent/price/difference overlay; line/columns/OHLC/candle from aligned OHLCV | ○ | Axis/legend controls, missing bars |
| Sessions/timezones | ● DST-safe helpers + pivots/ORB | ○ | Holidays, resampling separators, extended hours |
| Replay | ● cursor/hide-future/step/speed | ○ | Session boundaries, alert replay |
| Alerts | ● levels/crosses/history/shell | ○ | Conditions, delivery, snooze |
| Templates/layouts | ● versioned chart document | ○ | Sharing, layout presets |
| Persistence | ● drawings/state save/load + v0 migration | ○ | Autosave, cross-device |
| Import/export | ● drawings/chart JSON | ○ | CSV/vendor, dry-run reports |
| Watchlists/workspaces | — | ○ | Host integration |
| Plugins | ● capability-gated registry | ○ | Execution sandbox |
| Scripting runtime | — | — | Deferred; seam only |
| Keyboard | ● tools/crosshair/placement/undo | ○ full | Shortcut customization |
| Accessibility | ● focus/live values/reduced motion | ○ full | Semantic mirror, screen reader |
| Responsive/mobile | ● 768/390/320 checks + pinch | ○ | Touch-first sheets, safe areas |
| Localization | ● number/date/price/percent helpers | ○ | RTL, full shell strings |
| Telemetry | ● opt-in hook | ○ | Performance/error dashboards, privacy review |
| Documentation | partial | ○ | API, migration, ops |

---

## 6. Observed behavior checklist

Use this during parity review. Each item should become a spec/test, not a vague “looks right.”

### Data and scales

- [ ] Bar timestamp units and timezone.
- [ ] Adjustment/split/dividend policy.
- [ ] Session handling and extended hours.
- [ ] 50k cap behavior at the left edge.
- [ ] “Load older” behavior and gaps.
- [ ] Streaming last-bar updates and finalization.
- [ ] Price precision/rounding per symbol.
- [ ] Linear/log/percent scale behavior.
- [ ] Autoscale padding and manual scale.
- [ ] Time-axis label cadence and year changes.
- [ ] Compare normalization.

### Chart rendering

- [ ] Body/wick width and color rules.
- [ ] Hollow/doji edge cases.
- [ ] Gap policy for line/area/studies.
- [ ] Volume overlay height/scale.
- [ ] Study fills and z-order.
- [ ] Last-price line/chip placement.
- [ ] Watermark.
- [ ] Panes/separators.
- [ ] Theme contrast and alerts.

### Interaction

- [ ] Pan direction and clamping.
- [ ] Wheel vs trackpad behavior.
- [ ] Zoom anchor and min/max spacing.
- [ ] Crosshair snap and leave behavior.
- [ ] Magnet candidates/radius/toggle.
- [ ] Selection handles and z-order.
- [ ] Undo/redo grouping.
- [ ] Keyboard shortcuts/guards.
- [ ] Touch gestures.
- [ ] Route/destroy cleanup.

### Studies/drawings

- [ ] Study warm-up and displayed values.
- [ ] Legend hover vs last.
- [ ] Pane assignment and scale.
- [ ] Study config persistence.
- [ ] Drawing creation sequences.
- [ ] Constraint/extension behavior.
- [ ] Hit tolerance and handles.
- [ ] Lock/hide/delete/undo.
- [ ] Serialization round trip.
- [ ] Unknown tool/study migration.

### Product

- [ ] Replay time/speed/look-ahead.
- [ ] Alert trigger/dedupe/delivery.
- [ ] Template save/load/share.
- [ ] Import/export error reporting.
- [ ] Plugin capabilities.
- [ ] Accessibility announcements.
- [ ] Mobile layout/touch targets.
- [ ] Telemetry and privacy.

---

## 7. Coverage accounting

Track coverage as data, not prose:

```json
{
  "chartTypes": { "observed": 20, "specified": 20, "spikeImplemented": 20, "spikeTested": 20, "implemented": 0, "tested": 0 },
  "studies": { "observed": 41, "specified": 41, "implemented": 41, "numericallyVerified": 41 },
  "drawings": { "observed": 97, "specified": 14, "implemented": 14, "tested": 14 },
  "plugins": { "observed": 45, "mapped": 0, "sdkVerified": 0 },
  "product": { "observed": 30, "implemented": 0, "tested": 0 }
}
```

`spikeImplemented` is the reference-shell subset; `implemented` and `tested` remain production counts. Update this manifest per PR; the phase gate reads it. A percentage without a test ID is not coverage.

---

## 8. Definition of parity

For each capability:

- **Specified:** observed behavior + inputs/defaults + edge cases + confidence.
- **Implemented:** production code path, no stubs.
- **Tested:** unit/behavior + integration + visual/accessibility where applicable.
- **Migrated:** legacy state imports without loss, with a report.
- **Observable:** telemetry shows it is working in canary.

Only then is the capability checked in this matrix. “The toolbar has a button” does not count.
