# Scale verification

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. Purpose

This document defines how the scale contract is verified. The contract in
`01`–`07` stands on its own; this document records how the implementation is
checked against real behavior and what remains unknown.

Verification is not a license to copy an implementation. Observed behavior is
used as evidence for the independently defined contract.

## 2. Test layers

### 2.1 Unit tests

DOM-free, deterministic tests for `PriceScale`:

- projection and inverse for normal/log/percent/indexed100;
- base selection and rebasing;
- flat and empty ranges;
- margins;
- manual range, auto, lock, reset;
- invert;
- source attach/detach and main-source promotion;
- domain rejection;
- overlay geometry;
- persistence round-trip;
- mode transitions.

### 2.2 Integration tests

- main series + price study on one scale;
- two price studies sharing a scale;
- price study on a new-right scale;
- non-price study in a new pane;
- `scaleSeriesOnly`;
- hidden/`display.none` exclusion;
- profile and drawing contributions;
- source move between panes;
- scale/pane cleanup;
- visible-scale limit;
- hidden overlay source;
- mode lease acquire/release.

### 2.3 Visual tests

- normal, log, percent, indexed100 axis labels;
- percent and indexed base at the first visible bar;
- hidden overlay height and bottom anchoring;
- left/right axes;
- multiple scales on one side;
- last-price chip collision;
- manual range and reset appearance;
- DPR 1 and DPR 2.

## 3. Reference observations

The following observations were captured from a live public chart through
REA/CDP on 2026-10-26. They are evidence for reference behavior, not a
prescription that Atlas must copy every implementation detail.

| Observation | Value |
| --- | --- |
| Percent axis | first visible `0.00%`, last visible `+19.60%` |
| Indexed100 axis | first visible `100.00`, last visible `115.80` |
| Main scale mode | one scale object with mode/visibility/range state |
| Hidden overlay scale | distinct scale with only its source; no main autoscale effect |
| Main autoscale | only the main series source |
| Price study `as-series` | attached to main scale |
| Price study `new-right` | second right scale in main pane |
| Non-price study | new pane + new right scale |
| Delete study | its empty scale/pane removed |
| Delete new-right study | second scale removed; main scale retained |

Evidence:

- Live target: `ev_47cd6cc543ebf8fa157362bb45863470cf5508d4f36a811fa1ef8b6ea85de705`
- Normal chart: `ev_57dd9b8f3132fd46ec382269bf94923c27ed5f273ea079f36609510995a810b8`
- Percent chart: `ev_ed9cdd14a980f94e91fcc8afa0607c54c7800f191797049d13233b632aa86203`
- Bundle analysis: `ev_fd4d0c854b1189b7a28f1bb9439597666b009556348616d6372d96f358992986`
- Summary: `ev_6aa8e10819b97747a02abf33ad02ca5efc1c92c310c73d792cd90ee94c87ae55`

## 4. Differential harness

For each fixture, capture from the reference:

- mode;
- base;
- raw range;
- projected range;
- first and last axis labels;
- pane height;
- overlay height;
- visible scale membership;
- source list and main source.

Then compute the same values from `PriceScale` and compare.

### Tolerances

- raw/projected range: `1e-9` relative for deterministic fixtures;
- label text: exact;
- axis y positions: within 1 CSS pixel;
- overlay height: within 1 CSS pixel;
- visible-scale membership: exact.

### Fixture matrix

| Case | Data | View | Expected |
| --- | --- | --- | --- |
| Normal | trending OHLC | full | linear labels |
| Log | positive OHLC | full | log labels |
| Percent | trending OHLC | first visible not data start | base at first bar |
| Percent pan | same data | panned | base changes |
| Indexed100 | same data | panned | first value = 100 |
| Flat | constant close | full | expanded range |
| One bar | single bar | full | expanded range |
| Empty | no data | empty | fallback range |
| Manual | normal | manual set | preserved |
| Lock | normal | data update | range frozen |
| Shared | two price sources | full | one range, main formatting |
| Series-only | main + study | full | study excluded |
| Hidden overlay | main + synthetic overlay | full | no main autoscale effect |
| New right | two price studies | full | two right scales |
| Mode lease | main scale with one owner | full | percent active; restore on release |
| Mode lease multi | main scale with two owners | full | percent remains until last release |

## 5. Verified behavior

Implemented contract checks (2026-10-26):

- `PriceScale` mode/projection tests cover normal, log, percent, and indexed100;
- source attach/detach, domain validation, main-source promotion;
- autoscale range and percent base;
- `scaleSeriesOnly`;
- raw manual range, reset, auto-scale, and lock;
- hidden-overlay geometry and normalization;
- multi-owner mode leases and direct-mode lease clearing;
- snapshot round-trip;
- inversion and formatting.

The chart engine test suite is green: 82 files, 611 tests, including 13 new
`PriceScale` tests and pane/scale integration tests.

Verified in the reference probe:

- per-scale mode state;
- percent and indexed base at the first visible bar;
- a hidden overlay is a distinct scale and does not affect main autoscale;
- `new-right` creates a second scale;
- multiple same-side scales use separate axis columns; two right scales were
  offset `0`/`64`, widths `64`/`68`, container width `132`;
- label alignment is enabled by default and repositions labels around a main
  source anchor using measured total heights;
- panes with fewer scales use stub slots that preserve chart-wide axis widths;
  at a 500 px viewport the 132 px two-slot side remained intact;
- a non-price study creates a new pane/scale;
- deleting a study removes an empty scale/pane.

Verified in the codebase before this redesign:

- existing normal/log/percent projection;
- pane height normalization and manual range persistence;
- study pane placement and cleanup;
- hidden overlay rendering;
- axis drag/wheel/reset mechanics.

Consumer-specific verification is tracked in the
[Indicator](../indicator/README.md) specification.

## 6. Not yet verified

These are known gaps. They must not be presented as verified behavior.

- Explicit `new-left`/`new-right` overflow behavior at the visible-scale limit.
- Exact stub menu/gear presentation at narrow widths.
- Mode transitions with a manual range under all combinations.
- Exact log mode behavior for all invalid/zero/negative cases.
- Lock semantics against live reference behavior.
- Mode leases across source moves and reload.
- Hidden overlay height on different pane sizes and theme settings.
- Crosshair and last-value chip collision with multiple scales.

## 7. Regression policy

- Every bug fix adds an acceptance case here or to the relevant contract
  document.
- A behavior change updates the normative document and the fixture.
- A visual change updates or adds a visual baseline.
- If a reference observation contradicts the contract, the contract is reviewed
  first; the implementation is not silently adjusted to match the reference.

## 8. Exit criteria

- All unit and integration tests pass.
- The visual matrix passes at DPR 1 and 2.
- The reference fixture matrix is recorded.
- Known gaps are either resolved or explicitly accepted.
- The feature status is updated to `Implemented`.
