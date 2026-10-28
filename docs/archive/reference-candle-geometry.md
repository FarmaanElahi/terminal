# Gesture and candle-render parity with reference platform

Status: implemented parity hotfix and scheduling/gesture alignment.

## Evidence source

A separate reverse-engineering pass captured the public reference platform chart
runtime and compared it with Atlas:

- Reference platform chart widget/model and lightweight-charts renderers (374 JS
  bundles; relevant bundles `22240…`, `39352…`, `98550…`, `61048…`, `59105…`).
- Live probes: one pan frame, fast wheel bursts, drag threshold, and
  rAF/paint counts.
- Crop comparisons of reference platform and Atlas candle wick/body centers.
- Full evidence bundle in the scratch investigation; key findings are recorded
  below.

## Reference platform behavior observed

### Scheduling

- Input handlers mutate viewport state synchronously and merge an invalidation
  mask; drawing happens in one `requestAnimationFrame`.
- 20 synchronous wheel events produced 20 `preventDefault()` calls but exactly
  one rAF and one base-canvas paint.
- Layers: opaque base (grid/studies/candles), transparent top (crosshair/tools),
  plus axis canvases. Full base repaint; no dirty rectangles and no separate
  wick layer.
- The base canvas is cleared with a full background fill before repaint.

### Gestures

- Drag starts after a 5 px Manhattan threshold.
- Desktop kinetic scroll is off by default; mobile uses a decaying kinetic
  animation.
- Wheel deltas are normalized to line/page notches, axis-locked when one axis
  dominates by 3:1, and each event zooms at most 10%.
- Zoom pins the nearest bar center under the cursor.

### Candle geometry

reference platform computes one integer device-space center per candle:

```js
const candleWidth = alignedCandlestickWidth(slot * scaleCoeff, hpr);
const half        = Math.floor(0.5 * candleWidth);
const center      = Math.round(bar.center * hpr);
const left        = center - half;
const right       = left + candleWidth - 1;
```

- Width parity is forced to `floor(hpr)` so a 1-device-pixel wick shares the
  body center.
- Wicks are two `fillRect` segments, not strokes.
- Bodies/borders use `fillRect`; hollow bodies use inner-border fills.
- The candle cache is rebuilt from the current spacing/offset during paint, so
  wick and body cannot see different x values.

## Atlas root cause

The visible flicker was not stale frames or a separate wick layer. It was
deterministic geometry:

```ts
wickCenter = Math.round(x) + 0.5;
bodyLeft   = Math.round(x - width / 2);
bodyWidth  = Math.round(width);
```

`round(x - W/2) + round(W)/2` does not equal `round(x) + 0.5` for fractional
`W`. Body and wick quantized on different subpixel grids; as `x` moved the
body jumped relative to its wick. At DPR 2 the error was a full device pixel.

## Implemented changes

- `bar-width.ts`: added `candlePixels()` and `deviceCandlePixels()`. The device
  helper parity-matches body and wick widths using the canvas horizontal pixel
  ratio, reference platform's key alignment rule.
- `price-series.ts`: candle and column painters use integer device width/left
  geometry converted back to CSS space for the scaled canvas transform; wicks
  are crisp `fillRect` segments; body top/bottom are integer.
- `study-renderer.ts`: synthetic indicator candles/OHLC use the same geometry.
- `gestures.ts`: 5 px Manhattan threshold, 32/120 line/page normalization, 3:1
  axis dominance, 10% maximum per-event zoom.
- `scale.ts`: zoom anchors on the nearest bar center.
- Inertia/kinetic scrolling is intentionally not implemented; wheel-mode pan covers the host scroll setting.
- Tests: `candle-geometry.test.ts`, expanded `bar-width` center assertions,
  gesture normalization/zoom tests, nearest-anchor zoom test.

## Chart-type width parity

reference platform computes candle body width from the **full bar slot**, not a fixed
0.66 ratio and not a 13 px cap:

```js
alignedCandlestickWidth(t, hpr):
  if (t >= 2.5 && t <= 4) width = floor(3 * hpr)
  else width = max(floor(hpr),
    min(floor(t * k * hpr), floor(t * hpr)))
  k = 1 - 0.2 * atan(max(4, t) - 4) / (0.5 * PI)
  if (width >= 2 && floor(hpr) % 2 !== width % 2) width--
```

`t` is the full slot (`barSpacing * scaleCoeff`) in CSS px; output is device
px. There is no maximum candle width. The wick uses a second parity-matched
formula and shares the body center.

Atlas now uses these aligned widths. Chart-type rules:

| Chart type | Width / geometry |
| --- | --- |
| Candle, hollow, candle-volume, Heikin Ashi | aligned candle body + aligned wick |
| Renko | full slot width; no 0.66 cap |
| Line break | 0.9 × slot |
| Columns | full slot minus one device-pixel gap |
| OHLC / HLC / classic HLC | 30% slot device width; ticks to 1.5× width |
| High-low | candle body width, no open/close ticks |
| Kagi | max(1, 0.3 × slot) device stroke |
| Point & figure | full slot; down columns 0.86 × width |
| Line with markers | marker radius lineWidth + 2, only when 2r < spacing |

Zoom limits now match the captured runtime: minimum spacing 0.5 px and maximum
`plotWidth / 2` (or plot width with a future low-density-bars setting). The
old `2..42` spacing clamp and `MAX_BAR_WIDTH = 13` no longer apply to chart
candles; both remain only for the separate study-column width contract.

## Known differences / follow-ups

- Horizontal body/wick geometry now maps to integer device widths and a shared
  device center. Vertical candle/body edges are still rounded in CSS space;
  reference platform also rounds them to device pixels. This does not affect the
  wick/body horizontal desync.
- Pointer capture is used instead of reference platform's document mouse listeners.
  This is a modern equivalent and does not affect the candle geometry.
- Kinetic-scroll constants remain an opt-in host setting; desktop defaults to
  off to match reference platform.
- Point & figure X/O stroke weights are still approximate; slot width, down
  column ratio, and box geometry are matched.
- Vertical OHLC/HLC ticks are integer-device aligned but not yet audited at
  every fractional DPR.
