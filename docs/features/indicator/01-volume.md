# Volume indicator

**Status:** Implemented  
**Implementation:** Main-pane hidden overlay and separate-pane visible scale implemented  
**Owner:** Chart platform  
**Last updated:** 2026-10-26  
**Parent:** [Indicator](./README.md)  
**Type:** Special indicator  
**Depends on:** [Scale](../scale/README.md)

## 1. Purpose

Volume is a special indicator with two scale configurations:

1. **Main-pane Volume** — a hidden overlay scale anchored to the bottom of the
   main pane.
2. **Separate-pane Volume** — a visible volume scale occupying its own pane.

Both are the same `PriceScale` class. The difference is configuration and pane
ownership, not a separate volume-scale type.

This document owns Volume-specific behavior: the source, the two placement
configurations, movement between them, and Volume's relationship to price data.
The generic hidden-overlay capability and scale lifecycle belong to the
[scale specification](../scale/README.md).

## 2. Source

```ts
interface VolumeSource extends ScaleSource {
  id: string;
  domain: "volume";
  visible: boolean;
  rawRange(visible): { min: 0; max: number } | null;
  firstVisibleValue(visible): number | null;
}
```

Rules:

- Range is zero-based: `0 .. max(visible volume)`.
- Zero is included even when all visible bars have volume.
- Missing or non-finite volume values are skipped.
- Volume values are never treated as price values.
- Volume never contributes to a price scale's autoscale.
- Volume is not affected by price margins.
- Volume does not use log mode by default. The UI should not offer log for a
  volume scale unless the domain policy explicitly allows it.

## 3. Main-pane mode

Main-pane Volume attaches to a hidden overlay scale in the main pane.

```ts
axisVisible = false
domain = "volume"
mode = "normal"
format = "volume"
overlay = {
  heightFraction: 0.25,
  normalization: "visible-max"
}
```

Behavior:

- The scale occupies a bottom-anchored band:
  `height = pane.height * heightFraction`;
  `top = pane.bottom - height`.
- The height fraction is configurable; default is `0.25`, clamped to
  `[0.05, 0.5]`.
- The band does not contribute to the main price autoscale.
- The scale has no axis view.
- The scale may produce a last-value chip without a visible axis.
- The main scale's source list does not include Volume.
- The main scale's autoscale result must be identical whether Volume is present
  or absent.

The observed reference chart used `76 / 304 = 25%` for the default built-in
volume band. That value is a default, not a universal constant.

## 4. Separate-pane mode

When Volume is moved to its own pane:

```ts
axisVisible = true
domain = "volume"
mode = "normal"
format = "volume"
overlay = undefined
```

Behavior:

- The scale fills the volume pane.
- The pane's right axis is visible.
- The scale uses zero-based volume range.
- The axis uses compact volume labels.
- Auto-scale, manual range, lock, invert, wheel, drag, and reset work through the
  standard `PriceScale` contract.
- The pane is created when Volume moves out of the main pane.
- The pane is removed when Volume leaves and no other source remains.

## 5. Moving Volume

Volume movement is a source move plus a scale replacement.

### 5.1 Main pane → separate pane

```text
detach Volume from hidden overlay scale
create volume pane
create visible volume scale in that pane
attach Volume
recalculate volume scale
delete empty hidden overlay scale
```

The old hidden scale is removed when it has no sources. The main pane no longer
has a volume band.

### 5.2 Separate pane → main pane

```text
detach Volume from visible volume scale
create/find hidden overlay scale in main pane
attach Volume
recalculate overlay
remove empty volume pane
```

The visible volume scale and pane are removed. The hidden overlay scale is
restored.

### 5.3 Pane → another pane

The same detach/resolve/attach/cleanup sequence applies. Volume always gets a
visible scale in a non-main pane.

## 6. Height and layout

- Hidden overlay height is not a pane height hint; it is a scale-owned band
  fraction.
- Resizing the main pane changes the overlay's pixel height proportionally.
- The volume band does not move the price scale's plot geometry; price data
  continues to use the full main pane, with the band drawn over the bottom.
- In a separate pane, the scale uses the full pane height; the pane splitter
  controls its height.
- The main pane may have a volume band and a visible price axis simultaneously.

## 7. Interaction

### Main-pane hidden overlay

- No axis to drag.
- No visible auto/lock controls.
- A last-value chip may be shown.
- The band height is a setting, not an axis interaction.

### Separate-pane visible scale

- Axis drag/wheel/reset apply to the volume scale.
- Auto/lock/invert controls apply to the volume scale.
- Panning the time scale does not change the volume scale's zero baseline.
- The volume scale's range can be manual, but zero remains the baseline in the
  default behavior.

## 8. Relationship to price data

Volume and price are separate scales. The main price scale must not include
Volume in:

- `sourcesForAutoscale`;
- price range calculation;
- price axis labels;
- last-price chip collision except for its own overlay chip.

The main series must not be included in the volume scale's source list.

## 9. Persistence

Persist:

- volume source binding (`paneId`, `scaleId`);
- scale mode, format, domain;
- `axisVisible`;
- overlay height fraction and normalization;
- auto/lock/invert/margins if applicable.

Do not persist:

- volume pixel height;
- overlay top;
- computed max;
- axis views.

On load:

1. attach Volume to its persisted scale;
2. if the scale is hidden overlay, recompute band geometry;
3. if the scale is visible, rebuild the pane axis;
4. recalculate.

## 10. Invariants

1. Volume is a source; its scale is a `PriceScale`.
2. Main-pane Volume uses a hidden overlay scale.
3. Separate-pane Volume uses a visible volume scale.
4. Main-pane Volume never affects price autoscale.
5. Volume scale is zero-based.
6. Volume scale format is `volume`.
7. Moving Volume replaces its scale configuration.
8. An empty hidden overlay or volume pane is cleaned up.
9. The volume band fraction is persisted with the scale, not the pane height.
10. The main scale and volume scale have disjoint source lists.

## 11. Acceptance cases

- Main-pane Volume renders in a bottom band at the configured fraction.
- Main price autoscale is identical with and without Volume.
- Volume has no axis in main-pane mode.
- Moving Volume to a new pane creates a visible volume axis and a new pane.
- Moving Volume back removes the pane and restores the hidden overlay.
- Resizing the main pane scales the band proportionally.
- Volume range is `0..max(visible)` in both modes.
- Volume scale persists across reload with the correct mode.
- A second source cannot attach to a volume scale with a price domain.
- Deleting Volume removes its scale and empty pane.

## 12. Verification

Reference observations from the live public chart on 2026-10-26:

| Observation | Value |
| --- | --- |
| Volume scale | distinct hidden scale; only Volume source |
| Pane height | `304` |
| Volume internal height | `76` |
| Volume height fraction | `76 / 304 = 25%` |
| Volume top pixel margin | `228` |
| Volume bottom margin | `0` |
| Main autoscale sources | main series only |

These values verify the hidden overlay behavior, not a requirement to copy the
exact default. Volume-specific tests:

- [ ] main price autoscale identical with and without Volume;
- [ ] band height follows pane resize;
- [ ] band is bottom-anchored;
- [ ] no volume axis in main-pane mode;
- [ ] move to a pane creates a visible volume scale and pane;
- [ ] move back restores the hidden overlay and removes the pane;
- [ ] deleting Volume removes its scale/pane;
- [ ] separate-pane axis uses volume formatting.

Not yet verified:

- height defaults across chart sizes/themes;
- visible volume axis interaction under multiple same-side scales;
- multiple volume sources in one pane.
