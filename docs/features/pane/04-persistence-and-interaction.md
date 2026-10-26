# Pane persistence and interaction

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. Purpose

This document defines what a pane persists, how it is restored, and how users
interact with panes.

## 2. Persistence model

A pane document is a list of pane records in top-to-bottom order.

```ts
interface PaneDocument {
  version: 2;
  panes: PaneRecord[];
}

interface PaneRecord {
  id: string;
  main: boolean;
  heightHint: number;
  collapsed: boolean;

  mainSourceId: string | null;
  sources: SourceBinding[];

  leftScales: PriceScaleSnapshot[];
  rightScales: PriceScaleSnapshot[];
  overlayScales: Record<string, PriceScaleSnapshot | null>;

  priceScaleRatio?: number | null;
  mode?: "regular" | "widget";
}
```

`SourceBinding` stores the source id, pane id, and scale id or `null` for No
Scale. The source's own document record stores its inputs and outputs.

### 2.1 Authoritative fields

- pane order;
- pane ids and main flag;
- height hints;
- collapsed state;
- source bindings;
- main source id;
- visible and overlay scale snapshots.

### 2.2 Derived fields

Do not persist as authoritative:

- pane top/height/width in pixels;
- axis column rects and widths;
- label measurements;
- scroll offset;
- hover/active scale;
- maximized pane id;
- source hit-test caches;
- projected scale ranges and bases.

`maximizedPaneId` may be stored as transient UI state, but it is not part of the
restored chart layout contract.

## 3. Restore

```text
1. parse pane document
2. validate main pane exists; create if missing
3. validate unique pane ids and source bindings
4. construct scales from snapshots
5. attach sources by persisted scale id
6. validate main source
7. normalize heights against the chart cell
8. build axis slots
9. recalculate scales
10. emit the first layout
```

Invalid source bindings are repaired deterministically:

- missing pane: remove binding or attach to main? Choose one policy and apply
  consistently. The default is to fail the binding and remove it from the pane.
- missing scale: attach to the pane's default scale or No Scale according to
  source type.
- missing main source: promote the first price-bearing source.
- duplicate source id: keep the first occurrence, drop later duplicates.
- invalid overlay key: remove the overlay entry.

Repairs are recorded in a migration report; they are not silent.

## 4. Migration

Version 1 pane documents:

- `scales` mode uses `price | percent | bounded | volume`;
- `log` is a separate flag;
- volume band may use `scaleId: null`;
- no explicit overlay scale map;
- no source binding list beyond study `paneId`/`scaleId`.

Migration to version 2:

- map `price` to `domain: price`, `mode: normal`, `format: price`;
- map `percent` to `domain: price`, `mode: percent`, `format: percent`;
- map `bounded` to `domain: bounded`, `mode: normal`, `format: number`;
- map `volume` to `domain: volume`, `mode: normal`, `format: volume`;
- map `log: true` to `mode: log` when valid;
- create overlay scale entries for main-pane volume sources;
- preserve raw manual ranges;
- preserve side and source order;
- preserve pane order, height hints, and collapsed state.

Migration must be idempotent and must not require the old runtime classes.

## 5. Interaction model

### 5.1 Pane header

The header is pane chrome, not source content.

- Header controls are scoped to that pane.
- Character controls do not leak from one pane to another.
- A pane may expose maximize/restore, collapse/expand, and delete.
- The main pane cannot expose delete.
- Header visibility is hover/focus driven.

### 5.2 Splitter

- Drag a boundary to resize adjacent panes.
- Double-click the boundary to equalize adjacent panes.
- Keyboard resize uses the same command path.
- Resizing never changes source/scale ownership.
- Resizing rebuilds scale bounds and axis columns.

### 5.3 Move source

Users can move a source:

- to an existing pane above/below;
- to a new pane above/below;
- to another scale in the same pane;
- to No Scale.

The pane resolves the destination scale using the pane scale-selection strategy.
Moving the last source out of a pane removes the old pane.

### 5.4 Pane delete

- Delete removes all sources in the pane.
- Sources are detached from scales first.
- The pane and its scales are removed atomically.
- The main pane ignores delete.

### 5.5 Pane reorder

- Reorder changes pane order only.
- Source/scale ownership is unchanged.
- The layout and axis slots are rebuilt.
- Pane order is persisted.

### 5.6 Axis interaction

Axis interaction belongs to the scale/pane boundary:

- hit-test resolves pane → side → scale column → scale id;
- drag/wheel/reset applies to one scale;
- hidden overlays have no axis target;
- an axis column never targets another pane's scale.

### 5.7 Double-click priorities

When multiple targets overlap:

1. drawing handle/hit;
2. study plot/price label;
3. scale axis column;
4. pane header/body.

This prevents a pane maximize from stealing an axis reset or source selection.

## 6. Commands and atomicity

All pane mutations are commands:

- create pane;
- remove pane;
- move source;
- resize splitter;
- set collapse;
- set maximize;
- reorder pane;
- attach scale;
- detach scale.

A command either completes fully or leaves the original pane/source/scale graph
intact. Undo/redo operates on commands, not on partial field mutations.

## 7. Invariants

1. The persisted document has exactly one main pane.
2. Pane ids are unique.
3. Source bindings are unique and point to existing panes.
4. Scale snapshots have unique ids within the pane.
5. Main source is a valid source in the same pane.
6. Overlay scale keys are valid source ids.
7. Pane order is deterministic.
8. Restore is idempotent.
9. Migration is explicit and reported.
10. Interaction commands do not partially mutate ownership.

## 8. Acceptance cases

- Persist two panes with a shared scale and restore both.
- Persist a hidden overlay scale and restore it without an axis.
- Persist a collapsed pane and restore its height/state.
- Persist a non-main pane with two scales and restore separate columns.
- Delete a pane and verify its sources/scales are removed.
- Move a source between panes and verify cleanup.
- Resize a splitter and verify heights round-trip.
- Reorder panes and verify order round-trips.
- Corrupt a source binding and verify deterministic repair plus a report.
- Migrate a version-1 pane with log/manual volume and verify behavior.
