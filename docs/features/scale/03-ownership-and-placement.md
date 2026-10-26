# Ownership and placement

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. Purpose

This document defines where scales live, how sources bind to them, how moves and
deletions clean up, and how placement intents are resolved.

It answers one question:

> Given a source and a requested placement, which pane and which scale own it?

## 2. Ownership

### 2.1 Pane owns scales

```text
Pane
  id
  main
  height
  collapsed
  scales: PriceScale[]
  sources: Source[]
```

A scale belongs to exactly one pane. A scale has a side (`left` or `right`) but
the pane owns the scale collection.

The main pane always exists and always contains exactly one reserved main
scale:

```text
pane: main
scale: scale-main-price
side: right
mode: normal
format: price
domain: price
```

### 2.2 Scale owns source membership

At runtime, `PriceScale.sources` is the authoritative membership list. A source
also stores its binding so it can be reconstructed after reload:

```ts
type ScaleBinding =
  | { kind: "scale"; paneId: string; scaleId: string }
  | { kind: "none"; paneId: string };
```

The scale's source list and the source's binding must agree. All changes go
through attach/detach/move operations.

### 2.3 Source authority

A source is produced by an adapter:

| Source | Produces | Domain |
| --- | --- | --- |
| Main series | OHLC or close values | `price` |
| Price study | visible price-bearing outputs | `price` |
| Ratio study | oscillator/ratio values | `ratio` or `bounded` |
| Volume-domain source | volume values | `volume` |
| Feature price source | secondary/primary values | `price` |

Adapters are responsible for selecting only values that belong on a scale:
visible outputs, `display.none` exclusions, `force_overlay` filtering, and
profile/drawing values where appropriate. The scale does not inspect study
schemas.

## 3. Placement intents

Placement is a source-level instruction. It is not a scale mode.

| Intent | Meaning |
| --- | --- |
| `as-series` | Attach to the main series scale. Only valid in the main pane. |
| `new-left` | Create a new visible scale on the left side of the destination pane. |
| `new-right` | Create a new visible scale on the right side of the destination pane. |
| `existing` | Attach to a specific existing scale in the destination pane. |
| `no-scale` | No scale. The source draws relative to the pane. |
| `hidden-overlay` | Create or use a hidden overlay scale in the destination pane. |
| `new-pane` | Create a new pane and a new visible scale for the source. |

`hidden-overlay` is used by feature sources that need a normalized
pane-relative scale. It is not a general user choice until the UI exposes it.

## 4. Resolution algorithm

```text
resolve(source, intent, destinationPane):
  1. validate destination pane exists (or create it for new-pane)
  2. validate intent is allowed for the source type
  3. resolve the target scale:
       as-series      -> destinationPane.mainScale
       existing       -> destinationPane.scales[scaleId]
       new-left       -> createScale(destinationPane, left)
       new-right      -> createScale(destinationPane, right)
       hidden-overlay -> createOrFindOverlayScale(destinationPane)
       new-pane       -> createPane(); createScale(newPane, pane-chosen side)
       no-scale       -> null
  4. enforce domain compatibility
  5. enforce visible-scale limit
  6. detach source from old scale
  7. attach source to target scale (or clear binding)
  8. recalculate old and new scales
  9. clean up empty old scale/pane
```

### 4.1 Default placement

When no intent is supplied:

| Source | Default |
| --- | --- |
| Main series | Main pane, main scale |
| Price study | Main pane, first suitable price scale |
| Price study with `pane: separate` | New pane, new visible scale |
| Non-price study | New pane, new visible scale, or overlay at the limit |

These defaults are source-type policy. They do not live inside `PriceScale`.
Feature sources define their own defaults in their feature documents. The pane
owns the final scale-selection strategy; see the
[Pane specification](../pane/README.md).

When a new visible scale is created without an explicit side, the pane chooses
the side with fewer visible scales. This is a pane policy, not a property of the
source or of `PriceScale`.

### 4.2 Domain compatibility

A scale accepts a source only when:

```text
source.domain == scale.domain
```

No silent conversion. A price source cannot attach to a volume scale; a ratio
source cannot attach to a price scale. If the requested scale is incompatible,
placement fails with a typed error or falls back to a compatible scale according
to the caller's policy.

`as-series` is only valid when the destination pane contains the main series. If
it does not, the placement fails rather than silently creating a new scale.

### 4.3 Visible-scale limit

A pane may have at most **eight visible scales**. The main scale counts.

- hidden overlay scales do not count;
- the default new-scale strategy falls back to an overlay scale when the limit
  is reached;
- explicit `new-left` or `new-right` requests that would exceed the limit fall
  back to `no-scale`;
- `existing` requests beyond the limit are rejected;
- the limit applies per pane, not per chart.

The fallback is deliberate: the source remains represented in the pane without
creating an inaccessible ninth visible scale. The pane owns this policy; see
[Pane §3](../pane/README.md#3-scale-slots-and-limits).

## 5. Move

Moving a source is detach + resolve + attach.

```text
move(source, destinationPaneId, intent):
  old = source.binding
  detach(source) from old scale
  resolve destination and target scale
  attach(source) to target scale
  recalculate old scale
  recalculate target scale
  cleanup(old)
```

### 5.1 Cleanup rules

After detach:

1. if the old scale is not the main scale and has no sources, delete the old
   scale;
2. if the old pane is not the main pane and has no sources and no scales, delete
   the old pane;
3. if the old pane is not the main pane but still has sources, leave it.

A shared scale with another source is never deleted.

### 5.2 Moving within a pane

Moving from one scale to another within the same pane does not change the pane.
The old scale is cleaned if empty.

### 5.3 Moving across panes

Moving to another pane changes the source's `paneId`. A scale does not move
implicitly. The source detaches from the old scale and attaches to a scale in the
destination pane.

A scale itself may be moved within a pane only as an explicit scale operation.
Moving a whole scale across panes is out of scope for the first implementation.

## 6. Delete

### 6.1 Delete a source

Deleting a source:

1. detach the source from its scale;
2. if it owned a mode lease or forced mode, release it;
3. recalculate the scale;
4. delete an empty non-main scale;
5. delete an empty non-main pane.

### 6.2 Delete a pane

Deleting a non-main pane:

1. delete every source in the pane;
2. delete every scale in the pane;
3. remove the pane from the layout.

The main pane cannot be deleted.

### 6.3 Delete a scale

A scale can be deleted only when:

- it is not the main scale;
- it has no sources;
- it has no pending placement transaction.

Deleting a scale removes its axis view and frees its visible-scale slot.

## 7. No Scale

`no-scale` is a binding with `scaleId: null`.

It means:

- the source draws relative to the pane rectangle;
- it has no axis;
- it contributes to no autoscale;
- it has no percent/indexed base;
- it is not counted as a visible scale.

No Scale is not a `PriceScale` with hidden visibility. It is the absence of a
scale binding.

## 8. Hidden overlay

A hidden overlay is a real scale:

```ts
axisVisible = false
overlay = { heightFraction: 0.25, normalization: "visible-max" }
```

It is created for a source that needs a normalized pane-relative scale. It:

- owns its source membership;
- has a range and pixel mapping;
- has no axis view;
- does not consume a visible-scale slot;
- never contributes to another scale's autoscale.

Moving its source to a separate pane replaces the hidden overlay with a visible
scale. Moving it back removes the visible scale and creates/restores the hidden
overlay.

## 9. Failure modes

| Failure | Behavior |
| --- | --- |
| Destination pane missing | Create it for `new-pane`; otherwise fail. |
| `as-series` outside main pane | Fail; do not silently create a scale. |
| Domain mismatch | Fail; do not silently attach. |
| Visible-scale limit exceeded | `new-*` falls back to No Scale; `existing` fails. |
| Source already attached | Detach first; attach is not additive. |
| Scale is main | Refuse deletion or re-parenting. |
| Pane is main and last source removed | Keep the pane; keep the main scale. |
| Empty non-main scale | Delete after detach. |
| Empty non-main pane | Delete after detach. |
| Duplicate source id | Reject. |

## 10. Invariants

1. A scale belongs to one pane.
2. A source belongs to one pane and one binding.
3. The main series is bound to the main scale.
4. The main scale is never deleted or re-parented.
5. All sources on a scale are in the same pane as the scale.
6. A source cannot cross panes without detach/attach.
7. A shared scale survives while any source remains.
8. An empty non-main scale is deleted.
9. An empty non-main pane is deleted.
10. A pane never has more than eight visible scales.
11. A hidden overlay never consumes a visible scale slot.
12. No Scale never contributes to autoscale.

## 11. Acceptance cases

- Add a price study to the main scale; the main scale source list grows.
- Add a price study with `new-right`; a second visible right scale appears.
- Add a non-price study to a new pane; new pane and scale are created.
- Remove that study; pane and scale are removed together.
- Move a study from the main scale to a new right scale; old scale is cleaned
  only if empty.
- Move a study from pane A to pane B; old pane is removed if empty.
- Pin two studies to one scale; removing one keeps the scale.
- Delete the last source of a shared scale; the other source keeps it alive.
- Request a ninth visible scale; it falls back to No Scale.
- Move a hidden-overlay source to a separate pane; the overlay is replaced by a
  visible scale.
- Move it back; the visible scale and pane are removed and the hidden overlay is
  restored.
