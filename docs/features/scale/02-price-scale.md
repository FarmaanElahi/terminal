# PriceScale

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. Purpose

`PriceScale` is the standard scale object. It owns source membership, projection,
formatting, range, visibility, and axis tick generation.

It is not a renderer. It is not a pane. It is not a study property. It is a
DOM-free value model that can be tested without a chart.

## 2. Class contract

```ts
type PriceScaleMode = "normal" | "log" | "percent" | "indexed100";
type PriceScaleFormat = "price" | "percent" | "volume" | "number";
type ScaleDomain = "price" | "ratio" | "volume" | "bounded" | "flag";
type ScaleSide = "left" | "right";

interface RawRange {
  min: number;
  max: number;
}

interface OverlaySpec {
  /** Fraction of pane height, 0.05–0.5. */
  heightFraction: number;
  /** visible-max: 0..max(visible); fixed: fixedRange. */
  normalization: "visible-max" | "fixed";
  fixedRange?: RawRange;
}

interface ScaleSource {
  id: string;
  domain: ScaleDomain;
  visible: boolean;

  /** Raw values for the current visible range. */
  rawRange(visible: VisibleRange): RawRange | null;

  /** First finite visible raw value, used for percent/indexed base. */
  firstVisibleValue(visible: VisibleRange): number | null;
}

class PriceScale {
  readonly id: string;
  side: ScaleSide;

  mode: PriceScaleMode;
  format: PriceScaleFormat;
  domain: ScaleDomain;

  /** False for hidden overlay scales. */
  axisVisible: boolean;
  overlay?: OverlaySpec;

  /** Runtime source membership. Persisted bindings rebuild this. */
  sources: ScaleSource[];
  mainSourceId: string | null;
  alignLabels: boolean;

  autoScale: boolean;
  lockScale: boolean;
  scaleSeriesOnly: boolean;
  invert: boolean;

  margins: { top: number; bottom: number };
  manualRange: RawRange | null;

  /** Pane geometry. */
  top: number;
  height: number;

  /** Projected range. Derived; never persisted. */
  min: number;
  max: number;

  /** Percent/indexed reference. Derived for the current frame. */
  base: number | null;

  revision: number;

  attach(source: ScaleSource): void;
  detach(sourceId: string): void;
  setMainSource(sourceId: string | null): void;

  setMode(mode: PriceScaleMode): void;
  leaseMode(ownerId: string, mode: PriceScaleMode, format: PriceScaleFormat): void;
  releaseMode(ownerId: string): boolean;
  setAutoScale(enabled: boolean): void;
  setLockScale(enabled: boolean): void;
  setManualRange(min: number, max: number): void;
  resetRange(): void;
  setScaleSeriesOnly(enabled: boolean): void;
  setInvert(enabled: boolean): void;
  setAlignLabels(enabled: boolean): void;
  setMargins(top: number, bottom: number): void;

  setPaneGeometry(top: number, height: number): void;
  recalculate(visible: VisibleRange): void;

  project(value: number): number;
  unproject(projected: number): number;
  toY(value: number): number;
  fromY(y: number): number;
  ticks(count: number): PriceScaleTick[];
  label(value: number): string;
}
```

## 3. Source membership

### 3.1 Attach

`attach(source)`:

- rejects a duplicate source id;
- rejects a source whose domain is incompatible with `scale.domain`;
- appends the source;
- sets `mainSourceId` if the scale has no main source yet;
- bumps `revision`.

The caller is responsible for ensuring the source and scale belong to the same
pane. A scale does not own a pane id; the pane owns the scale.

### 3.2 Detach

`detach(sourceId)`:

- removes the source;
- if it was the main source, chooses the first remaining source as main, or
  `null` if none remain;
- bumps `revision`.

Detaching does not delete the scale. Scale deletion is a pane/lifecycle
operation.

### 3.3 Main source

The main source supplies:

- the percent/indexed base;
- the default label formatting context;
- the reference range when a scale has multiple sources and needs a main value.

For the main scale, the main source is the main series. For a standalone
indicator scale, it is the first attached source unless explicitly changed.

`mainSourceId` is persisted but validated on load against the attached sources.
If invalid, the first source becomes main.

### 3.4 Mode leases

A scale can temporarily lend its mode and format to one or more owners. Feature
sources use this for temporary scale modes, such as a shared percentage view.

```ts
interface ModeLeaseState {
  owners: Set<string>;
  restoreMode: PriceScaleMode;
  restoreFormat: PriceScaleFormat;
}

leaseMode(ownerId, mode, format): void
releaseMode(ownerId): boolean
```

Rules:

- The first lease stores the current mode and format as the restore snapshot.
- Additional owners join without replacing the snapshot.
- Releasing an owner removes it.
- Releasing the last owner restores the snapshot.
- A direct user `setMode` clears all leases and leaves the user's mode in place.
- Leases are runtime state. On load, sources that require a lease reacquire it.
- A lease never changes source membership.

## 4. Projection

The scale projects raw values into a numeric space. The pixel mapping is then
linear over the projected range.

| Mode | Projection | Inverse |
| --- | --- | --- |
| `normal` | `value` | `projected` |
| `log` | `ln(max(value, ε))` | `exp(projected)` |
| `percent` | `(value / base - 1) * 100` | `(projected / 100 + 1) * base` |
| `indexed100` | `(value / base) * 100` | `(projected / 100) * base` |

Rules:

- `base` is computed from `mainSource.firstVisibleValue(visible)`.
- `base` must be finite and non-zero.
- A percent or indexed scale with no valid base remains in its requested mode
  but uses a documented normal fallback for that frame. It must not silently
  substitute `1`.
- Log projection ignores non-positive and non-finite values. If no valid values
  remain, the scale uses an empty-range fallback.
- A mode is a single value. Setting `percent` clears any previous log/indexed
  behavior. Mode flags are not simultaneous.

## 5. Range

### 5.1 Autoscale

When `autoScale` is true, `recalculate` derives the raw range from eligible
sources:

1. default: all visible, domain-compatible sources;
2. if `scaleSeriesOnly` is true: only the main source;
3. if no eligible source has a finite range: use the empty-range fallback.

Raw range → projected range:

```text
projected.min = min(project(source.min), project(source.max))
projected.max = max(project(source.min), project(source.max))
```

### 5.2 Flat range

If projected `max - min` is below the epsilon:

```text
delta = max(0.5, abs(value) * 0.02)
min -= delta
max += delta
```

This prevents a flat line from becoming an unrenderable zero-height axis.

### 5.3 Empty range

If there is no finite range:

```text
raw fallback      = { min: 0, max: 1 }
projected fallback = project(0) .. project(1)
```

The fallback is a frame value, not persisted.

### 5.4 Manual range

`manualRange` is stored in raw units.

- `setManualRange(min, max)` requires finite values with `max > min`;
- sets `autoScale = false`;
- clears `lockScale`;
- persists only the raw range.

`recalculate` projects the manual range and does not query source ranges.

`resetRange()` clears `manualRange`, sets `autoScale = true`, and clears
`lockScale`.

### 5.5 Lock

`lockScale` freezes the current projected range. While locked:

- `recalculate` may update pane geometry;
- it does not change `min`, `max`, or `base`;
- source additions/removals are allowed but do not change the displayed range.

Unlocking does not immediately autoscale. The next `recalculate` applies the
current `autoScale`/`manualRange` state.

### 5.6 Margins

Margins are fractions of pane height. The data range occupies the space between
them:

```text
visible = 1 - top - bottom
projectedMin -= range * bottom / visible
projectedMax += range * top / visible
```

Defaults are `top = 0.1`, `bottom = 0.08` unless the scale declares otherwise.
Margins must be clamped to `[0, 0.3]` each and must leave at least 5% visible.

### 5.7 Invert

Inversion flips the pixel mapping, not the stored range:

```text
normal:  y = top + (1 - t) * height
invert:  y = top + t * height
```

`t = (projected - min) / (max - min)`.

## 6. Overlay scales

An overlay is a standard scale with a hidden axis.

```ts
axisVisible = false
overlay = { heightFraction: 0.25, normalization: "visible-max" }
```

Rules:

- `heightFraction` is clamped to `[0.05, 0.5]`.
- The overlay is anchored to the bottom of its pane:
  `height = pane.height * heightFraction`;
  `top = pane.bottom - height`.
- It uses a zero-based range:
  `raw min = 0`, `raw max = max(visible source values)`.
- It does not apply price margins.
- It does not contribute to any other scale's autoscale.
- It produces ticks for last-value chips but has no axis view.

A visible scale uses the same class with:

```ts
axisVisible = true
overlay = undefined
height = pane.height
```

The consumer feature defines whether it uses the hidden overlay or a visible
scale. For a concrete consumer, see the
[Indicator specification](../indicator/README.md).

## 7. Formatting

`format` is independent of `mode`:

| Format | Output |
| --- | --- |
| `price` | price precision derived from range |
| `percent` | fixed percentage with sign when appropriate |
| `volume` | compact volume: `1.2K`, `3.4M` |
| `number` | fixed or compact numeric format |

`format` does not change the projection. A `normal` scale may format as percent
if its domain is already percentage-like; a `percent` mode usually formats as
percent. The scale must not infer formatting from the pane or from the source
type at paint time.

`label(value)` expects a projected value. It unprojects for formats that need
the raw value, except `percent`, where the projected value is the label.

## 8. Ticks

`ticks(count)`:

1. computes nice tick values in projected space;
2. filters ticks outside the visible pane;
3. maps each tick to `y = toY(unproject(tick))`;
4. attaches `{ value, price: unproject(value), y, label }`.

The renderer may choose fewer ticks based on label collision and pane height.
The scale's tick values are the source of truth; the renderer only filters for
display.

## 9. Persistence

Persist only reconstructable state. `PriceScaleSnapshot` below is a serialization
projection of `PriceScale`, not a second runtime model:

```ts
interface PriceScaleSnapshot {
  id: string;
  side: ScaleSide;
  mode: PriceScaleMode;
  format: PriceScaleFormat;
  domain: ScaleDomain;
  axisVisible: boolean;
  overlay?: OverlaySpec;
  mainSourceId: string | null;
  alignLabels: boolean;
  autoScale: boolean;
  lockScale: boolean;
  scaleSeriesOnly: boolean;
  invert: boolean;
  margins: { top: number; bottom: number };
  manualRange: RawRange | null;
}
```

Do not persist:

- `top`, `height`;
- projected `min`, `max`;
- `base`;
- tick lists;
- source eligibility caches;
- axis views;
- mode leases. Sources that need a lease reacquire it after load.

On load:

1. construct scales from `PriceScaleSnapshot`;
2. attach sources from their persisted `scaleId`;
3. validate `mainSourceId`; fall back to the first source;
4. validate manual range and mode compatibility;
5. recalculate on the first frame.

## 10. Edge cases

- **One bar:** range expands around the single value.
- **Flat series:** range expands around the flat value.
- **No data:** empty-range fallback.
- **NaN/Infinity:** ignored by source adapters and by range collection.
- **Log with zero/negative:** ignored; if all invalid, empty-range fallback.
- **Percent with zero base:** normal fallback for the frame; no silent 1.
- **Manual range inverted:** rejected and cleared with a warning.
- **Manual range outside log domain:** cleared when the mode cannot represent it.
- **Zero-height pane:** scale keeps a minimum height for hit-testing; axis
  views are not emitted.
- **Hidden overlay with no sources:** remains until lifecycle cleanup; range is
  empty fallback.
- **Source removed while main:** first remaining source becomes main.
- **Mode changed with manual range:** preserve the raw range if the new mode can
  represent it; otherwise clear to autoscale.

## 11. Acceptance cases

- Projection and inverse are exact for all four modes.
- Percent first visible value is 0%; indexed first visible value is 100%.
- Base follows the first visible bar when the viewport is panned.
- A flat range is expanded and remains renderable.
- A manual range survives redraw and is stored in raw units.
- Reset returns to autoscale at the next recalculation.
- Lock freezes min/max until unlocked.
- A hidden overlay uses `heightFraction`, anchors to the bottom, and does not
  affect the main scale.
- A source cannot attach with an incompatible domain.
- Detaching the main source promotes the first remaining source.
- Persisting and reloading reconstructs the same mode, format, range policy, and
  source membership.
