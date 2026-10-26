# Autoscale and modes

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. Purpose

This document defines how a `PriceScale` turns source values into a visible
range, how each mode behaves, and how mode changes interact with manual ranges,
locking, and formatting.

## 2. The update pipeline

Every frame that can change a scale runs the same pipeline:

```text
1. Update pane geometry (top, height)
2. If hidden overlay: update overlay top/height
3. If lockScale: keep projected range and base; stop
4. If manualRange: project the raw manual range; stop
5. If !autoScale: keep projected range; stop
6. Select eligible sources
7. Compute raw range
8. Compute base for percent/indexed100
9. Project raw range
10. Expand flat range
11. Apply margins
12. Publish min/max/base and bump revision
```

Only `PriceScale.recalculate()` writes `min`, `max`, and `base`. The chart must
not push computed ranges into the scale.

## 3. Source eligibility

A source contributes to autoscale when all are true:

- it is attached to this scale;
- `source.visible` is true;
- its domain is compatible with the scale domain;
- it has at least one finite value in the visible range;
- it is not excluded by `display.none`;
- it is not hidden by the source adapter;
- if `scaleSeriesOnly` is true, it is the main source.

`scaleSeriesOnly` means “scale the series only.” It excludes studies and
overlays from the range but does not detach them. They still paint; they simply
do not influence the range.

## 4. Raw range

Each source returns a raw range for the visible range:

```ts
rawRange(visible: VisibleRange): { min: number; max: number } | null
```

Source-specific rules:

- **Main series:** use high/low for candle/bar/HL C chart types; close only for
  close-only chart types; include chart-type-specific values such as drawdown
  zero where applicable.
- **Price study:** only visible price-bearing plots, levels, bands, profile
  prices, and drawings that are enabled for scale contribution.
- **Feature price source:** visible secondary/primary values. Missing values are
  skipped, not treated as zero.
- **Volume-domain source:** visible volume values, zero-based.
- **Bounded oscillator:** fixed domain, not source-derived.

A source adapter must not emit `NaN`, `Infinity`, or values that the scale’s mode
cannot represent.

## 5. Combined raw range

When multiple sources contribute:

```text
rawMin = min(all source rawMin)
rawMax = max(all source rawMax)
```

There is one shared range on the scale. Sources do not get independent ranges on
the same scale.

If `scaleSeriesOnly` is true, only the main source contributes. If no source
contributes, use the empty fallback:

```text
rawMin = 0
rawMax = 1
```

The empty fallback is not persisted.

## 6. Base selection

Percent and indexed-to-100 modes need a reference value.

```text
base = mainSource.firstVisibleValue(visible)
```

Rules:

- The base is the **first finite value at or after the first visible bar**.
  Missing values are skipped until a finite value is found.
- If the main source has no finite value, the scale may use the first finite
  value from any eligible source.
- If no finite value exists, `base = null`.
- A `base` of zero is invalid.
- The base is per scale, not per source.
- The base is recomputed when the visible range changes.
- The base is not persisted.

When multiple price sources share a percent scale, the scale’s main source
supplies the base. All sources are projected using that one base.

## 7. Mode semantics

| Mode | Raw range | Projection | Label behavior |
| --- | --- | --- | --- |
| `normal` | raw values | identity | format controls |
| `log` | positive raw values only | `ln(value)` | format controls |
| `percent` | raw values | `(value / base - 1) * 100` | percent |
| `indexed100` | raw values | `(value / base) * 100` | number |

The mode is a single value. There are no simultaneous mode flags in the model.

### 7.1 Normal

- Raw range maps linearly.
- Supports negative values.
- Default for price, volume, and bounded scales.

### 7.2 Logarithmic

- Only positive finite values are valid.
- Non-positive values are ignored by the range; if no positive values remain,
  use the empty fallback.
- A manual range with non-positive values is cleared when entering log mode.
- Log is invalid for domains that cannot represent it. The model rejects it by
  domain policy.

### 7.3 Percent

- Requires a valid `base`.
- First visible value maps to `0%`.
- For the main scale, `format` becomes `percent` unless explicitly overridden.
- A percent scale can be shared by multiple price sources; all use the same
  base. A consumer that needs a source-specific percent presentation must map
  values into the scale's raw domain in its own adapter before creating the
  source. `PriceScale` itself is unchanged.

### 7.4 Indexed to 100

- Requires a valid `base`.
- First visible value maps to `100`.
- `format` is usually `number`; it may be set to `percent` only by explicit
  configuration.
- Shares base rules with percent mode.

## 8. Projected range and margins

```text
pMin = min(project(rawMin), project(rawMax))
pMax = max(project(rawMin), project(rawMax))
```

Then apply flat-range expansion and margins as specified in
[PriceScale §5](./02-price-scale.md#5-range).

Margins are fractions of pane height:

```text
visible = 1 - top - bottom
min -= range * bottom / visible
max += range * top / visible
```

The scale clamps margins and ensures at least 5% of the pane remains for data.

## 9. Manual range

A manual range:

- is stored in raw units;
- sets `autoScale = false`;
- is projected for display;
- is not overwritten by autoscale;
- survives pane resize and redraw;
- is cleared by `resetRange()`.

A manual range that becomes invalid under the current mode is cleared:

- log with non-positive endpoints;
- percent/indexed with no valid base;
- inverted or non-finite endpoints;
- a range that cannot produce a positive pixel span.

Clearing is a state transition, not a silent correction. It bumps revision and
emits a telemetry/event signal.

## 10. Lock

Locking freezes the current projected range and base. It is useful for
comparing frames while data updates.

While locked:

- `min`, `max`, and `base` do not change;
- source attach/detach may occur;
- pane resize updates `top` and `height`, not `min`/`max`;
- unlocking resumes the current auto/manual policy on the next recalculation.

Lock is not the same as manual:

- manual stores a raw range;
- lock holds a computed raw/projected range until unlocked.

## 11. Auto-scale state machine

```text
                 setManualRange
   AUTO ───────────────────────────────► MANUAL
    ▲                                     │
    │ resetRange                          │ resetRange
    └─────────────────────────────────────┘

   AUTO/MANUAL ── setLockScale(true) ──► LOCKED
   LOCKED ────── setLockScale(false) ──► AUTO/MANUAL
```

`setManualRange` sets `autoScale = false` and clears lock.
`setAutoScale(true)` clears manual range.
`resetRange` returns to auto.

## 12. Mode changes

When the mode changes:

1. validate the new mode against the scale domain;
2. compute a candidate projection of the raw manual range, if present;
3. if the candidate is valid, keep the raw manual range;
4. otherwise clear the manual range and set `autoScale = true`;
5. recompute base and range on the next frame.

No mode change may leave a projected range from the old mode in place.

## 13. Formatting

Formatting is independent of projection:

| Format | Use |
| --- | --- |
| `price` | price axes and last-price labels |
| `percent` | percent/indexed comparison axes, percent studies |
| `volume` | volume axes and volume chips |
| `number` | bounded oscillators, indexed100, generic ratios |

The scale may switch its default format when its mode changes:

- entering percent defaults format to `percent`;
- entering indexed100 defaults format to `number`;
- leaving these modes restores the previous explicit format if it is still
  compatible.

A user override always wins over the default.

## 14. Multiple sources and shared scales

- One scale has one raw range.
- All sources contribute to that range unless excluded by `scaleSeriesOnly` or
  source visibility.
- The main source supplies base and formatting.
- A source cannot contribute to a scale in another pane.
- Removing the main source promotes the first remaining source; the range/base
  is recomputed.

## 15. Acceptance cases

- Main series high/low produce the expected normal range.
- Percent base updates after panning to a different first visible bar.
- Indexed100 first visible value is 100.
- Log ignores non-positive values.
- A flat series produces a visible, non-zero range.
- An empty scale uses the empty fallback.
- `scaleSeriesOnly` excludes study values from the main range.
- A shared scale combines two price sources into one range.
- A manual range survives redraw and is stored in raw units.
- Reset returns to auto at the next frame.
- Lock freezes the range and base.
- Mode change preserves a valid raw manual range and clears an invalid one.
- A hidden overlay never contributes to the main scale.
