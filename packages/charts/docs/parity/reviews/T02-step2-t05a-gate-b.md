# T02 Step 2 + T05a — Gate B independent verification

**Verdict:** **PASS** — round-1 blocker B1 is fixed and independently re-verified.
T02 Step 2 is correct and **may be committed with the refreshed goldens**.
T05a was committed separately at `cb2292c` and remains correct. The refreshed
goldens are intentional and unchanged from the round-1 refresh.

**Prior verdict:** **FAIL** (round 1; superseded by §0 and retained as the
negative control in §2.1)

**Tracks:** T02 — Scales, axes, viewport, Step 2 (runtime autoscale and raw
range ownership); T05 — Studies, T05a (static study model).

**Reviewer:** independent verifier, fresh context. Neither slice was implemented
by this reviewer.

**Baseline:** `cb2292c` (`feat(charts): correct static study taxonomy and units`,
T05a committed) plus the uncommitted T02 Step 2 slice (B1 fix) and the refreshed
T12 goldens.

**Review mode:** read-only. No source, test, config, demo, `apps/web`, docs, or
golden edits. Temporary probes live under git-ignored
`.parity-evidence/t02-step2-t05a/` (see §0, §2.1, and §5.2). This review
document is the only durable repository write.

**Files under review (SHA-256, working tree):**

| File | SHA-256 |
| --- | --- |
| `src/chart.ts` | `55b569328d61c454873bf68d2c159003db1b6768cd252b89b6cb7dca6e30e55d` |
| `src/core/pane-layout.ts` | `a6138474797efc86b3f5bb20c24b7a75ca8068c1e1cde971d1d2a4dbc3b871c8` |
| `src/core/scale.ts` | `a3474d5ab783c2b21a3d8fdd5dcf1e9fdfca185410ccca8cdbd6007762d469c0` |
| `docs/parity/T02-scales.md` | `3b831d44ed8d0e6f53b9113146a0b648668d745a65f4cd6b9fabba26966d1f2d` |
| `src/core/study-types.ts` | `202eda54ab99092cdefd9a389fd2082f7213743980eddadac393566378ab47b4` |
| `src/core/study-definitions.ts` | `53b97db11eedde4446c0a9bb11122ca6603d4b5db066a7900b0e39c2811be50f` |
| `src/core/study-math.ts` | `d4f11feee8b29a0ec3b7e6218583fb82cc33d8144a0a259831482a82b4eed875` |
| `src/core/study-alert.ts` | `c96515898d39c1998cfb832b22335b76fd33a63d5b8d5a165d8972ab202f87a1` |
| `tests/unit/scale-runtime.test.ts` | `20f830b528bac1e1901dc4b26f96dd3f4dca52ab28d0cf0fa5614501fa4acd94` |
| `tests/unit/scale-ownership.test.ts` | `e4a6687fd1249b252600b81b354e9bb79ee5a34414ddf4b7316d0cca44793162` |
| `tests/unit/scale.test.ts` | `f048789972a5dd304b554f8990d912b7649e650239070b647fa278ea4bb66e02` |
| `tests/unit/study-warmup.test.ts` | `c7b75ee7796ede8ee2dea3e25ac07c0496c45450aa549738dcfa75933eef8dfc` |
| `tests/unit/study-adx.test.ts` | `cc8cd2c7be1fcb2b4820423c3a4cae11a6b2bdba2e45c08aab8bacbec73ae19d` |
| `tests/unit/study-units.test.ts` | `680d24e89f70b773d73edf4e24c93ee590154290a5c04e8244a0d56e31f0642d` |
| `tests/unit/study-taxonomy.test.ts` | `aa47735e9046c42b45cd593e8ec6b005e7c558605a3376d8073345d474d14226` |
| `tests/unit/study-revision.test.ts` | `374970890f4545721e760ebc11f25b2d8896f91e7af7b406228634d83284574f` |
| `tests/unit/study-alert-policy.test.ts` | `b6a8493472ec0f015c16260d07a19f1dd15ddf731dcdbb768d362dc208118ed1` |
| `tests/unit/study-config.test.ts` | `695d3485fe871c0ae939611b8fd37e68da6ebfb77f9b8e54ec02f1c6f4882fde` |

The T05a files listed above are committed at `cb2292c`; their blobs are
unchanged from round 1. The working tree contains only the T02 slice, its docs,
and the goldens.

---

## 0. Final re-check (round 2)

Round-1 blocker B1 is resolved:

| Round-1 blocker | Resolution | Evidence |
| --- | --- | --- |
| `_updateScales` ignored the raw pane manual range when the strict visible range was empty, projected `-0.5..0.5`, left `getPaneScaleControls().auto` disagreeing with `priceScale.manual`, and let the next gesture overwrite the stored range. | **Fixed.** The manual branch now runs before the empty-viewport fallback (`chart.ts:2190-2201`); the fallback runs only when no manual range exists. `scale-runtime.test.ts` adds "keeps a manual range when the strict viewport is empty and persists it on a gesture" (9 tests total). | `probe6-r2.ts`, `probe6b-r2.ts`, `probe7.ts`; test output below. |

**Re-check probe (fixed tree):**

```text
1 empty:           projected [100,200], manual true, pane [100,200]
2 after gesture:   persisted [101.77304964539007,201.77304964539007],
                   projected [101.77304964539007,201.77304964539007], manual true
3 forced frame:    projected [101.77304964539007,201.77304964539007], manual true
4 pane unchanged:  equal true
5 cleared manual:  projected [-0.5975609756097561,0.6219512195121951], manual false
controls after empty pan: auto false (manual), consistent
```

The round-1 negative control in §2.1 was
`min/max = -0.5975/0.6220`, `manual=false`, `pane=100/200`, `auto=false`.
Step 3 is the stronger check the round-1 test lacked: after forcing a fresh
`_updateScales` pass with `invalidate("full")`, the projected range still equals
the persisted raw range. Step 5 confirms the autoscale fallback still applies
when no manual range exists.

**Round-2 commands:**

| Command | Result |
| --- | --- |
| `pnpm --filter @terminal/charts typecheck` | **Pass**, exit 0 |
| `pnpm --filter @terminal/charts test` | **Pass**, **54 files / 381 tests** |
| `pnpm --filter @terminal/charts demo:check` | **Pass**, **572.3 KiB**, all `"errors": []` |
| `pnpm --filter @terminal/charts test:visual:smoke` | **Pass**, **5/5** |
| `npx playwright test --project=chromium --repeat-each=5` | **Pass**, **25/25** |
| `vitest run tests/unit/scale-runtime.test.ts` | **Pass**, **9/9** |

**Round-2 scope:** `git status` shows only the T02 files (`chart.ts`,
`pane-layout.ts`, `scale.ts`, `scale.test.ts`, `scale-runtime.test.ts`,
`scale-ownership.test.ts`), the T02 doc/README row, and the five goldens. T05a
is committed at `cb2292c`; no T05a file is modified. No T03/T07/T09/T10
implementation and no `apps/web`. The untracked `T10-persistence.md` is not part
of this slice and must be excluded from the T02 commit.

The slice is disjoint from `apps/web`, `src/render/*`, `src/core/document.ts`,
`src/core/chart-settings.ts`, and T03/T07/T09/T10 implementation files.

---

## 1. Commands and results

All commands were run in the working tree exactly as delivered.

| Command | Result |
| --- | --- |
| `pnpm --filter @terminal/charts typecheck` | **Pass**, exit 0, no diagnostics |
| `pnpm --filter @terminal/charts test` | **Pass**, **54 files / 381 tests**, 4.55 s |
| `pnpm --filter @terminal/charts demo:check` | **Pass**, exit 0; all four report blocks `"errors": []`; demo bundle **572.3 KiB** / 576 KiB |
| `pnpm --filter @terminal/charts test:visual:smoke` | **Pass**, 5/5 tests, 6.3 s |
| `npx playwright test --project=chromium --repeat-each=5` | **Pass**, **25/25**, 29.3 s |
| `vitest run scale-runtime scale-ownership scale pane-layout` | **Pass**, 4 files / **36 tests** |
| `vitest run study-warmup study-adx study-units study-taxonomy study-revision study-alert-policy study-config` | **Pass**, 7 files / **33 tests** (21 of them the new T05a tests) |

Counts reconcile with the slice documentation:

- Pre-slice HEAD `4666de5` (Step 1 + T12.0) is 46 files / 349 tests.
- T05a added 6 files / 21 tests (committed at `cb2292c`).
- T02 Step 2 added 2 files / 9 tests, 1 test in `scale.test.ts`, and the B1 regression test = 11.
- Combined: 54 files / 381 tests.

The T02 §7.2 claim of "54 files / 381 tests (Step 2 added 10 tests plus the B1
regression)" is correct. The T05a §5.0 claim of "379 tests at the time of the
run" was true for its commit; the final combined tree is 381 (see the counts
above).

---

## 2. T02 Step 2 checklist

Legend: **PASS** = verified by code, test, and/or probe; **PARTIAL** = the
implemented part is correct but a documented sub-item is deferred or a
non-blocking gap remains; **FAIL** = blocking correctness defect.

| # | Check | Result | Evidence |
| --- | --- | --- | --- |
| 1 | `_manualRange` removed | **PASS** | `grep -R _manualRange src tests` finds only the architecture-test negative assertion in `scale-ownership.test.ts`; no field exists in `chart.ts`. |
| 2 | `PaneScaleState` is the single raw manual-range owner; `PriceScale.min/max` projected only | **PASS (B1 fixed)** | True in `_updatePaneScales`, `_updateScales`, `_persistPaneScale`, and `setScaleMode`. The round-1 empty-viewport gap is closed: the manual branch now runs before the empty fallback (`chart.ts:2190-2201`), and `probe7.ts` confirms the projected range survives a forced `_updateScales` pass after the gesture. See §2.1. |
| 3 | Axis drag writes raw unprojected values | **PASS (code)** | `_updateAxisDrag` (`chart.ts:3159-3170`) sets the projected gesture range, then `_persistPaneScale(..., paneId, scaleId)`; `_persistPaneScale` unprojects via `_rawRange`. Probe `probe4.ts` confirms log and percent raw writes (90/150 and 90.45/110.55). No browser gesture test exists. |
| 4 | Axis wheel writes raw | **PASS (code)** | `_handleWheel` (`chart.ts:2890-2909`) sets the projected range, then `_persistPaneScale(..., paneId, scaleId)`. |
| 5 | Price pan writes raw | **PASS (code + probe)** | `_panPriceByPixels` (`chart.ts:3114-3124`) calls `_persistPaneScale(this.priceScale)` with no ids, which resolves the main pane/scale and unprojects. |
| 6 | A/L writes raw | **PASS (probe)** | `togglePaneAutoScale` (`chart.ts:1660-1678`) captures `_rawRange(live)` on auto→manual and `resetPaneScaleRange` on manual→auto. Probe `probe5.ts`: auto→manual stores 93.05/167.44 raw, `auto:false`, `manual:true`; manual→auto stores null/null, `auto:true`, `manual:false`. |
| 7 | Persistence writes raw | **PASS (code + probe)** | `_persistPaneScale` (`chart.ts:2515-2526`) writes `raw.min/raw.max`; probe `probe4.ts` shows log raw 90/149.99999999999997 and percent raw 90.45/110.55, not projected units. |
| 8 | 10/8 height margins by default | **PASS** | `_scaleMargins` maps the legacy default 20/20 to `{top:0.1,bottom:0.08}`; `PriceScale.setPriceRangeWithHeightMargins` (`scale.ts:70-95`) implements the height formula. `scale.test.ts` asserts 10%/92%; `scale-runtime.test.ts` asserts data high at 10% and data low at 92%. |
| 9 | 0..30 clamp | **PARTIAL** | The chart normalizes `settings.margins` to 0..30 (`chart.ts:1417-1426`) and `setPriceRangeWithHeightMargins` clamps the fractions to 0..0.3. But the public `mergeChartSettings`/`normalizeChartSettings` in `core/chart-settings.ts:729-739` still clamp to **0..100**. The runtime is correct; the exported settings helper contradicts the documented 0..30 contract until the chart re-normalizes. |
| 10 | Explicit non-default legacy margin behavior documented | **PASS** | `chart.ts:143-150` and `_scaleMargins` (`chart.ts:1989-2002`) document that non-default legacy values keep range-percentage meaning: `top = topRange/(1+topRange+bottomRange)`. `scale-runtime.test.ts` asserts 30/30 → 18.75%/18.75% height. `demo:check`'s 30/10 probe (`scripts/verify.mjs:5670-5713`) still sees 0.3/0.1 range padding, so the legacy bridge is exact. The remaining ambiguity is explicit 20/20 (indistinguishable from the default), listed in §8. |
| 11 | Finite zero included in log autoscale | **PARTIAL (inclusion PASS; transform still legacy)** | `_updateScales` includes `bar.l`/`bar.h` with no zero filter, and `scale-runtime.test.ts` proves `toY(0)` is inside the pane. But `PriceScale.project` (`scale.ts:47-54`) still maps every non-positive price to `ln(1e-9)`, not the Step 1 sign-preserving `toLog(0)=0`. A zero outlier with otherwise-high prices compresses the axis; negative prices are still clamped. Pre-existing, T02 §4.1 required change, unassigned in §7.2. Does not introduce a Step 2 regression. |
| 12 | Percent base resolved rightward | **PASS** | `_resolveMainBase` (`chart.ts:2034-2037`) calls `resolveBaseValue(bars.map(b=>b.c), strict.from)`, which scans right for the first finite non-zero value and returns null when none. `scale-runtime.test.ts` uses a zero first bar and proves the percent range is not the base-1 collapse. |
| 13 | `scaleSeriesOnly` | **PASS** | `PaneScaleState.scaleSeriesOnly` persisted/parsed (`pane-layout.ts:27, 609`), setter (`:476-495`), consumed in `_updateScales` (`chart.ts:2154-2180`). `scale-runtime.test.ts` proves compare is included by default (`max > 500`) and excluded when enabled (`max < 200`). |
| 14 | Drawdown/compare/study filtering | **PASS for autoscale** | Drawdown excludes compare and all studies (`chart.ts:2156`); `scale-runtime.test.ts` proves the drawdown axis stays below 10 despite a 1000-price compare and an SMA. `scaleSeriesOnly` excludes both. The compare base still uses `_visibleBounds().from` (overscan), not the strict first visible bar (`_buildCompareOverlays`, `chart.ts:1045-1073`); that is the separate T02 §4.2 `buildCompareOverlay` gap, unassigned. |
| 15 | Percent mode conversion | **PASS** | `_applyModeRangePolicy` (`chart.ts:2044-2061`) uses `modeChangeEffect`; entering percent forces autoscale and discards the raw range. `scale-runtime.test.ts` tests `setScaleMode` and `setSettings({scales:{mode}})`, both directions, and asserts the range is not restored. |
| 16 | Indexed mode conversion | **DEFERRED (documented)** | Not wired; legacy `PriceScaleMode` has no `indexed100` and `setScaleMode` rejects it. T02 §7.2 "Remaining Step 2b/T10 work" explicitly lists indexed runtime/public wiring. This is not falsely claimed. |
| 17 | Log conversion | **PASS** | Normal↔log keeps the raw range and projects it; `priceToLogical` validates the log conversion and clears only on non-finite. `scale-runtime.test.ts` asserts raw 100/200 survives and the projected scale is `ln(100)/ln(200)`. Percent→log clears (manual cannot exist in percent); consistent with the policy. |
| 18 | Reset on symbol/timeframe/chart-type | **PASS** | `setSymbol` (`chart.ts:4396`), `setTimeframe` (`:4416`), `setChartType` (`:4087`), `setChartTypeOptions` (`:4113`), `resetSettings` (`:4364`), `resetView`/`fitContent` (`:4438`, `:4452`) call `_clearMainManualRange`. `scale-runtime.test.ts` covers symbol, timeframe, and chart type. Chart-type-option clearing is code-only. |
| 19 | No stale pane range | **PASS (B1 resolved; T10 validation remains)** | The required events clear it, and the pane range is cleared on entering percent/indexed. The B1 empty-viewport divergence is fixed. Invalid legacy/imported ranges are still not validated (`importState` has only a `TODO(T10)` comment); T10 owns that. |
| 20 | No duplicate manual state | **PASS** | No second field or projected persistence path. `PriceScale.manual` is a derived flag, and `PaneScaleState.min/max` is the only stored range. |
| 21 | Step 2b/T10 not falsely claimed | **PASS** | §7.2 "Remaining Step 2b/T10 work" correctly lists indexed runtime, study-pane height margins, T10 migration/validation, and the completed T12 golden update. The unassigned §4.1 log transform and §4.2 compare base are **not** claimed as done; they should be added to the remaining list (§7 R2). |
| 22 | B1 regression coverage | **PASS** | `scale-runtime.test.ts` "keeps a manual range when the strict viewport is empty and persists it on a gesture" covers the empty viewport (manual true, projected 100/200, A/L auto false) and the gesture/persistence path (persisted range shifted, not `-0.5..0.5`). `probe7.ts` additionally forces a fresh frame after the gesture. |

### 2.1 Round-1 finding B1 — empty visible range ignored the raw manual range (resolved in round 2)

> **Status:** **RESOLVED** in round 2. The original finding and negative-control
> output are retained below. The fix and re-check are in §2.1.1.

**Where:** `_updateScales`, `chart.ts:2121-2208`. The empty-range early return is
at `:2190-2193`; the manual-range branch runs only at `:2199-2201`:

```ts
if (!Number.isFinite(low) || !Number.isFinite(high)) {
  this.priceScale.setPriceRangeWithHeightMargins(-0.5, 0.5, margins.top, margins.bottom);
  return;                                   // <-- manual range never applied
}
...
if (mainScaleState?.min != null && mainScaleState.max != null && mainScaleState.max > mainScaleState.min) {
  this.priceScale.setManualRange(mainScaleState.min, mainScaleState.max);
}
```

**Why it is reachable:** `TimeScale.limitRight = 500` (`scale.ts:204`) lets the
viewport pan fully past the last bar. `_strictVisibleRange` then returns
`from > to`, so `low/high` stay `Infinity/-Infinity`. The chart supports this
today; T02 Step 5 will later replace the 500-bar allowance with a
viewport-relative clamp, but Step 2 must still honor its own owner.

**Reproduction** (`probe6.ts`, 20 bars, `panByBars(10_000)`):

```text
manual before pan: {"min":100,"max":200,"manual":true}
manual after empty pan: {"min":-0.5975609756097561,"max":0.6219512195121951,
                         "manual":false,"paneMin":100,"paneMax":200}
controls after empty pan: [{"paneId":"main","scaleId":"scale-main-price","auto":false,...}]
```

The pane still stores raw `100/200` and the A/L control says **manual**
(`auto:false`), while the projected scale is the `-0.5..0.5` fallback and
`priceScale.manual` is **false**. A subsequent axis wheel/drag/pan persists the
fallback through `_persistPaneScale` and overwrites the stored `100/200`, so
the user's manual range is silently lost.

**Why it is a regression:** the pre-slice code returned early
(`if (!Number.isFinite(low) || !Number.isFinite(high)) return;`) *before*
touching the scale, so the previous manual range remained projected. The new
branch actively replaces it. It also contradicts:

- T02 §5.1 invariant 1 ("`manualRange` is the only manual price state") and
  §5.2 invariant 2 ("`logicalRange` is recomputed from state + visible
  sources + margins");
- T02 §3.3 step 6 ("If the merged range is empty, keep an existing range if one
  exists; otherwise use `−0.5..0.5`");
- §7.2's own claim that `PriceScale.min/max` are "derived from the raw pane
  range each update."

**Required fix:** apply the manual branch before the empty-range fallback, for
example:

```ts
if (mainScaleState?.min != null && mainScaleState.max != null && mainScaleState.max > mainScaleState.min) {
  this.priceScale.setManualRange(mainScaleState.min, mainScaleState.max);
  return;
}
if (!Number.isFinite(low) || !Number.isFinite(high)) {
  this.priceScale.setPriceRangeWithHeightMargins(-0.5, 0.5, margins.top, margins.bottom);
  return;
}
```

Add a regression test: manual raw range + empty strict viewport → projected
`min/max` equal `project(raw)` and `manual === true`; `getPaneScaleControls()`
stays `auto:false`; a subsequent axis write does not replace the raw range.
Optionally also keep the last autoscale range when the *viewport* is empty
(distinct from empty data), matching §3.3 step 6.

#### 2.1.1 Round-2 re-check — resolved

The fixed code applies the manual branch before the empty fallback:

```ts
// chart.ts:2190-2201
// The raw pane range is the only manual owner. Apply it before any empty
// viewport fallback so panning past the last bar cannot replace a stored
// manual range with the autoscale placeholder.
if (mainScaleState?.min != null && mainScaleState.max != null && mainScaleState.max > mainScaleState.min) {
  this.priceScale.setManualRange(mainScaleState.min, mainScaleState.max);
  return;
}

if (!Number.isFinite(low) || !Number.isFinite(high)) {
  this.priceScale.setPriceRangeWithHeightMargins(-0.5, 0.5, margins.top, margins.bottom);
  return;
}
```

`probe6-r2.ts` / `probe6b-r2.ts` reproduce the round-1 scenario against the fixed
tree:

```text
manual before pan: {"min":100,"max":200,"manual":true}
manual after empty pan: {"min":100,"max":200,"manual":true,"paneMin":100,"paneMax":200}
controls after empty pan: [{"paneId":"main","scaleId":"scale-main-price","auto":false,...}]
```

`probe7.ts` adds the gesture and a forced fresh frame:

```text
1 empty:          projected [100,200], manual true, pane [100,200]
2 after gesture:  persisted [101.77304964539007,201.77304964539007],
                  projected [101.77304964539007,201.77304964539007], manual true
3 forced frame:   projected [101.77304964539007,201.77304964539007], manual true
4 pane unchanged: equal true
5 cleared manual: projected [-0.5975609756097561,0.6219512195121951], manual false
```

The regression test is
`scale-runtime.test.ts > keeps a manual range when the strict viewport is empty and persists it on a gesture`.
It asserts the empty-viewport projection (`manual=true`, `100/200`, A/L
`auto:false`), the gesture persistence (shifted range, not `-0.5..0.5`), and the
post-gesture pane/projection equality. The round-1 negative control is the
pre-fix output in §2.1 (`-0.5975/0.6220`, `manual=false`), so the test would
fail under the old order.

**No other early return bypasses the manual range:**

- `_updateScales` has only three exits: `!this.layout` (no chart), the manual
  branch (applies), and the empty autoscale fallback (after the manual branch).
- `_updatePaneScales` skips the main scale (`if (mainScale && scaleState.id === mainScale.id) continue;`)
  and checks `scaleState.min/max` before collecting values.
- `pushBar` calls the same `_updateScales` (`chart.ts:4432`), so it inherits the
  manual-first order.
- `setScaleMode` applies `_mainManualRange()` after setting the mode; the
  explicit clears (`autoScale`, `resetView`, `fitContent`, symbol/timeframe/
  chart-type changes) are intentional.
- The autoscale fallback still applies when no manual range exists
  (`probe7.ts` step 5), so the fix does not disable the empty-data behavior.

**Resolved.** The normal path (visible bars present) and the empty-viewport path
now both project the raw range correctly in normal, log, and percent modes
(probes `probe4.ts`/`probe5.ts`/`probe7.ts`).

---

## 3. T05a checklist

| # | Check | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Taxonomy/display bitmask | **PASS (latent bit gap)** | `StudyPlotDisplayTarget` (`study-types.ts:29-37`), `StudyOutputKind`, `StudyViewportDependency`, per-plot `outputKind/display/alertable/structural/valueDomain/unit/warmup`, per-study `version/valueDomain/unit/plotWarmup/alertable/viewportDependency`. `studyPlotDisplay`, `studyPlotOutputKind`, `studyPlotIsNonVisual`, `studyPlotIsStructural` are pure. **Latent:** `studyPlotContributesToScale` only rejects `display === None`, so a future `DataWindow`-only plot would still contribute to the scale. No current definition sets such a mask. |
| 2 | Hidden/structural classes | **PASS** | Colorers default non-visual; SuperTrend `direction` and Bases `base` are `outputKind:"structural"`, `structural:true`, `display:None`, `alertable:false` (`study-definitions.ts:436-455, 818-833`). `study-taxonomy.test.ts` proves both are non-visual, non-scale, non-alertable. |
| 3 | Alertability | **PASS at policy; PARTIAL end-to-end** | `studyPlotIsAlertable` rejects non-scalar, non-visual, structural, and `display:None`; explicit `alertable:true` is honored after the scalar gate. `studyPlotIsAlertableForInstance` rejects hidden instances/plots and `display:None` unless explicitly alertable. Profiles/levels/pivots are `alertable:false`; the production resolver rejects them at the definition level (`study-alert.ts:111-118`). **Not wired:** `createStudyPlotOperand`, `getStudyAlertDescriptor`, and `createStudyPlotResolver` still call the plot-level predicate, not the instance-aware helper. Probe `probe2.ts`/`probe3.ts`: an AVWAP `visible-start` operand and a hidden-plot operand are both `ALLOWED`; the helpers return `false`. The committed T05a doc now states this production-path limitation explicitly; T05b owns the wiring. |
| 4 | Units | **PASS (one test weakness)** | WPR/TSI/CCI: `scale:"price"`, `format:"number"`, `valueDomain:"oscillator"`, precision 1; OBV/CHO: `scale:"price"`, `format:"volume"`, `valueDomain:"volume"`; MACD: `scale:"price"`, `format:"number"`, `unit:"price"`, precision 2; CMF: `scale:"price"`, `format:"number"`, `unit:"ratio"`, precision 3; BBP/BBW: `scale:"percent"`, `format:"percent"`, `unit:"%"`, precision 2; Bases: `scale:"price"`, `format:"number"`, `valueDomain:"flag"`, precision 0. Legend formatting via `study-legend.ts:78-95` and price labels via `study-renderer.ts:1315` uses plot `format` first and the study scale second, so MACD/CMF/Bases print without `%` and BBP/BBW print with `%`. |
| 5 | Per-plot warm-up | **PASS** | HMA 22 (`plotWarmup.hma`); Ichimoku `warmup:77`, `plotWarmup {tenkan:8,kijun:25,spanA:51,spanB:77}`; StochRSI `warmup:29`, `plotWarmup {k:27,d:29}`; MACD 25/33/33; ADX/DMI 27. `studyPlotWarmup` resolves plot → definition. |
| 6 | HMA 22 / Ichimoku 77 / StochRSI 27/29 / ADX seed 27 | **PASS** | `study-warmup.test.ts` evaluates the 400-bar fixture and asserts the **first finite index** for each plot, not just metadata. `study-adx.test.ts` asserts ADX null through 26, seed at 27 = mean(DX[14..27]), and the Wilder recurrence at 28. |
| 7 | Signed units for WPR/TSI/CCI/OBV/CHO | **PASS** | Definitions moved from `bounded`/`volume` to `price`; `study-units.test.ts` asserts `scale.min < 0` for all five, WPR `max < 10`, CCI `min < -100`, and OBV/CHO `labelMode:"price"`. |
| 8 | MACD/CMF price; BBP/BBW percent; Bases flag | **PASS** | `study-units.test.ts` asserts MACD/CMF `scale:"price"`, `studyValueDomain` price/ratio, and legend format without `%`; BBP/BBW `scale:"percent"` and `labelMode:"percent"`; Bases `scale:"price"`, `valueDomain:"flag"`, `formatStudyValue(0/1,"price",0)` → `0`/`1`, and `formatStudyValue(0,"percent",0)` → `0%` as a control. |
| 9 | AVWAP first-bar stable anchor | **PASS** | Default `anchor:"first-bar"`; `anchorTime` selects the last bar at/before the time; `study-alert-policy.test.ts` proves the last value is identical for visible ranges 100..250 and 0..299; `studyAlertAnchorId` returns `mode:first-bar` / `time:<ms>`. |
| 10 | AVWAP `visible-start` rejected | **PARTIAL (policy PASS; production path not wired)** | `studyInstancePlotIsAlertable` returns false and `studyAlertAnchorId` returns null for `visible-start`; `study-alert-policy.test.ts` covers it. The production resolver/operand path still allows it and evaluates it with the full-history visible range, so an alert on `visible-start` silently gets first-bar values. See §3 item 3 and required fix R5. |
| 11 | Profiles non-alertable | **PASS** | `vpvr`/`vpfr`/`svp` are `alertable:false`, have `plots: []`, and `studyInstancePlotIsAlertable(..., "profile")` is false. The production resolver rejects the definition before evaluating it (`study-alert-policy.test.ts`). |
| 12 | Revision metadata not wired to chart | **PASS** | `StudyRevisionMetadata`/`StudyRevisionContext`/`studyRevisionMetadata` exist only in `study-types.ts`; `grep` finds no `calcRevision`/`renderRevision`/`descriptorVersion` use in `src/` outside `study-types.ts`. `preparedRevision` is untouched. `study-revision.test.ts` proves style/display changes only move `renderRevision`, inputs/data move `calcRevision`, AVWAP ignores viewport revision, and VPVR uses it. **Latent:** `visible-start` AVWAP is keyed as an anchor with an empty anchor ID, so a future cache would treat an unstable output as stable (required T05b precondition, R6). |
| 13 | SuperTrend/Bases structural outputs excluded from autoscale/alerts | **PASS** | `studyPlotContributesToScale` returns false for structural/non-visual; `collectStudyScaleValues` (`render/study-scale.ts:45`) filters with it, so the main autoscale and study-pane scale exclude them; `studyPlotIsAlertable` returns false. `study-taxonomy.test.ts` asserts `studyPlotContributesToScale(direction/base) === false` and `studyPlotIsAlertable(...) === false`. |
| 14 | T05a visual changes reported, not silent | **PASS** | AVWAP default anchor, StochRSI 27/29, ADX 27, signed panes, MACD/CMF/Bases no `%`, BBP/BBW `%`, structural exclusion are all listed in T05 §5.0 "Visual changes to report". None of the five T12 goldens uses these studies except SMA (unchanged), so the refreshed goldens do not encode them. |

**T05a status:** committed at `cb2292c`. The committed doc now records
`demo:check` PASS at 572.3 KiB, visual smoke 5/5, repeat 25/25, and explicitly
states that the instance/`visible-start` alert rejection is not yet the live
chart path. The T05a code and docs therefore satisfy the round-1 T05a gate; the
remaining alert/revision items are T05b preconditions, not T05a blockers.

### 3.1 T05a test-quality note

- `study-warmup.test.ts`, `study-adx.test.ts`, `study-revision.test.ts`, and
  `study-alert-policy.test.ts` are behavioral and non-tautological.
- `study-taxonomy.test.ts`'s first test ("exposes the display-target bitmask")
  asserts the constants against their own literal values; it is a tautology.
  It should assert a behavior instead, e.g. that a series plot's resolved
  display includes `Pane|DataWindow|PriceScale|StatusLine` and a structural
  plot's is `None`.
- `study-units.test.ts`'s WPR (`max < 10`), CCI (`min < -100`), and
  OBV/CHO (`labelMode:"price"` vs `"volume"`) assertions distinguish the old
  scales. The **TSI** assertions (`min < 0`, `max > 0`) would also pass under
  the old `bounded` 0..100 scale (padded to −4..104) with `labelMode:"price"`,
  so a TSI regression is not caught. Add
  `expect(studyRegistry.get("tsi")?.scale).toBe("price")` and a range check
  that excludes the 0..100 bounded result.

---

## 4. Interaction and scope assessment

| Question | Result | Evidence |
| --- | --- | --- |
| Did T05a introduce the asymmetric margins? | **No** | All margin code is in T02 files: `chart.ts:143-150, 1417-1426, 1989-2002` and `scale.ts:70-95`. No `study-*` file mentions margins, height, or `setPriceRangeWithHeightMargins`. |
| Do study files change scale ownership? | **No duplicate owner** | `study-types.ts` changes the **contribution predicate** (`studyPlotContributesToScale`) and adds metadata. The single collector remains `render/study-scale.ts`, consumed by `chart.ts` and `study-renderer.ts`. No study file stores a range or a second scale state. |
| Do T02 files change study formulas? | **No** | `chart.ts` changes sampling/filtering (`strict` visible range, `scaleSeriesOnly`, drawdown exclusion) but not `study-math.ts` or any definition. `study-math.ts`/`study-definitions.ts` changes are T05a-only. The T02 chart imports the T05 predicates by existing public functions. |
| Does T05a change study rendering? | **No render-file edit; predicate-driven labels only** | `src/render/study-*` is untouched. The predicate change affects which plots contribute to the scale/price labels, which is the intended static policy; render wiring is T05b. |
| Is the slice self-contained? | **Yes** | T02 Step 2 imports the committed `scale-model.ts` (Step 1, `5e086f9`) and touches only `chart.ts`, `pane-layout.ts`, `scale.ts`. T05a touches only `study-*` core files. The two file sets are disjoint. |
| Any scope creep? | **No implementation creep** | Round 2: `git status` shows 11 tracked modified files (T02 source/tests/docs plus the 5 goldens) and 4 untracked files (`T10-persistence.md`, this review, `scale-ownership.test.ts`, `scale-runtime.test.ts`). T05a is committed at `cb2292c`; no T05a file is modified. No `apps/web`, `src/render/*`, `document.ts`, `chart-settings.ts`, T03/T07/T09/T10 implementation. The untracked `T10-persistence.md` is an other-track artifact and must be excluded from the T02 commit. |

**Cross-track ownership note.** `study-types.ts` is a core file consumed by
`chart.ts`; T05a's predicate change is visible to T02's autoscale. That is the
intended integration point (one collector, one predicate), not a boundary
violation. The T02 doc §5.4 and T05 doc §5.2 both assign the study descriptor to
T05 and the scale to T02.

---

## 5. Golden assessment

### 5.1 What changed

All five chromium goldens are modified; no golden was added or deleted. The
Playwright config and smoke spec are **unmodified**, so the comparison remains
byte-exact:

- `maxDiffPixels: 0`, `threshold: 0` in `playwright.config.ts` and again in
  `tests/visual/smoke.spec.ts`;
- no masks: the generated manifest has `"masks": []` for all five;
- `test:visual:smoke` 5/5 and `--repeat-each=5` 25/25 both pass.

| Golden | Old SHA-256 (HEAD) | New SHA-256 (working tree) |
| --- | --- | --- |
| `initial-dark.png` | `b7d151de…3cfad94fd` | `a8147a58559be110b38f022db845cbf789a0e849a2402886da5ae8483d0f85d9` |
| `initial-light.png` | `033825ac…520e683d` | `c434c9430e5b77e2206c1555a7ee4e2c53e38527a31be638697aa4b9fb560b94` |
| `chart-type-switch.png` | `579789cc…0ad8bf5` | `b23747a7690db91497499129219cc3a28c560752d9b4fe048675d11fe2eb167d` |
| `study-overlay.png` | `0c58f048…6a0aa0` | `7b015caae1442e94e76ddcc8a786b8e7360d4c2f7f9a64fd034ff3f572b7edb9` |
| `drawing.png` | `db7e7702…e413bf6` | `b035000055844def0580146a7835795141f5660c849ae436aa2d116de8c9f24c` |

Old values match the T12.0 gate review's table, so the refresh is a clean
five-file replacement, not a mixed/partial update.

**Round-2 note:** the five working-tree SHAs are identical to the round-1
refresh. B1 does not touch a golden path (no golden uses a manual range), so no
re-refresh was needed; 5/5 and 25/25 confirm the refreshed goldens remain
stable after the fix.

### 5.2 Is the initial-dark change exactly the 10/8 margin change?

**Yes, confirmed arithmetically.** The smoke fixture's strict visible bars are
`low=45.92`, `high=66.29` (probe `golden-probe.mjs`, 2000-bar NVDA 1D, same
1440×960/DPR 1 clock and viewport). The new projected range is:

```text
height 10/8: 45.92 − 0.08·20.37/0.82 = 43.9327
             66.29 + 0.10·20.37/0.82 = 68.7741
legacy 20/20: 45.92 − 0.20·20.37 = 41.846
              66.29 + 0.20·20.37 = 70.364
```

The new runtime scale is exactly `43.93268292682927 … 68.77414634146342`
(probe output). With the renderer's step-2 ticks, the old range labels are
`70.00 … 44.00` and the new range labels are `68.00 … 46.00` — precisely the
observed golden change. (The adjacent edge ticks at 42/44 sit inside the 18 px
label clip and are not drawn, which is why the first visible label is 44 old /
46 new rather than 42 both times.) Pixel inspection of the right axis confirms
both themes:

- `initial-dark.png` old: 70, 68, …, 46, 44; new: 68, 66, …, 48, 46.
- `initial-light.png` old: 70..44; new: 68..46.
- Last-price chip remains `53.42` in both.

The changed-pixel bbox is confined to the plot/price-axis region (initial-dark
y 13..765; the time-axis strip below y=766 is pixel-identical, and the
layout/gutter code is untouched). The horizontal gridlines move vertically
while the pane geometry does not. `chart-type-switch`, `study-overlay`, and
`drawing` show the same vertical remap; `drawing` has the largest diff because
the whole trendline moves with the price transform, not because of a geometry
change. `study-overlay` uses SMA 20 only, which T05a did not alter.

**Conclusion: the refreshed goldens are intentional, correct, and caused only
by the T02 10/8 default margin change.** The T12.0 gate review's SHA table is
now historical; T12 should record the new SHAs (§7 R9).

---

## 6. Test-quality assessment

### 6.1 T02 Step 2

**Real, non-tautological coverage:**

- `scale-runtime.test.ts` (9 tests) covers the documented gate: 10/8 pixel
  positions, explicit 0/0, 30/30 legacy conversion, zero-log inclusion,
  `scaleSeriesOnly`, drawdown exclusion, percent base rightward, percent
  discard/restore, normal↔log conversion, symbol/timeframe/chart-type resets,
  and the B1 empty-viewport/persistence regression. The margin and scale-mode
  assertions are absolute (pixel offsets, `ln(100)`, raw pane values), not
  restatements of the implementation.
- `scale.test.ts` adds an exact 10%/92% mapping and `manual === false`.
- `scale-ownership.test.ts` is a real grep guard: it fails if `_manualRange`
  returns or if the old `this.priceScale.min = mainScaleState…` projection
  returns. It is shallow (a differently named duplicate would pass) but it is
  the requested architecture test, not a tautology.

**Gaps:**

- **B1 coverage added:** the new regression test covers the empty viewport and
  the gesture/persistence path. One refinement: `_panPriceByPixels` does not
  call `invalidate`, so the test's final `flushAnimationFrames()` does not force
  a fresh `_updateScales`; `probe7.ts` does that with `invalidate("full")`.
  Adding that call to the test would pin the "not overwritten by the next frame"
  half directly. Non-blocking: the empty-viewport assertions already fail under
  the old order, and `probe7` verifies the forced-frame case.
- No test that a drag/wheel/pan/A-L gesture leaves **raw** values in
  `PaneScaleState`; the gate's "grep + symbol/timeframe + mode conversion" is
  met, and probes `probe4.ts`/`probe5.ts` confirm the behavior, but the
  persistence path is not pinned by the suite.
- No test for `setChartTypeOptions` clearing the range (code-only).
- No test for invalid/stale pane ranges (`max <= min`, non-finite) and
  `getPaneScaleControls().auto` consistency.

### 6.2 T05a

**Real coverage:** warm-up first-finite indices, ADX seed/recurrence, signed
scale ranges, price/percent/flag formatting, structural/scale/alert exclusion,
AVWAP visible-range invariance, revision key separation, profile rejection.
These are mutation-sensitive for the changes that matter.

**Weak/tautological coverage:**

- The display-bitmask constant test is tautological (§3.1).
- TSI's assertions do not distinguish `bounded` from `price` (§3.1).
- `study-alert-policy.test.ts` tests the **unwired** instance helper; the
  production resolver/operand path is not covered for `visible-start` or
  hidden plots. The profile rejection is end-to-end.
- `study-adx.test.ts` derives the seed's DX values from the implementation's
  own `plusDi`/`minusDi`. It still pins the index, seed formula, and Wilder
  recurrence, so it kills the old single-DX behavior; it is not fully
  independent of the DI math.

---

## 7. Required fixes

Round-1 blockers (all resolved in round 2):

1. **R1 — B1: apply the raw manual range before the empty-range fallback.**
   **RESOLVED.** `chart.ts:2190-2201` applies the manual branch first; the
   regression test covers the empty viewport and the gesture/persistence path;
   `probe7.ts` confirms a forced frame re-projects the persisted range. Round-2
   gates: typecheck pass, 54/381, demo 572.3 KiB, visual 5/5, repeat 25/25.
2. **R2 — T02 documentation status/verification.** **RESOLVED.** T02 §7.2/§8.1
   now record 54/381, demo 572.3 KiB, visual 5/5, repeat 25/25, the intentional
   golden refresh, and B1. The remaining status-line edit is to flip §3
   "Gate B final pending", §6.0 Step 2, and §10 to **PASS** after this review;
   that is a status-only edit, not a code blocker. §7.2's "Autoscale" bullet
   would also read better with "unless a raw manual range exists" after the
   empty-range sentence.
3. **R3 — T05a documentation verification lines.** **RESOLVED** in `cb2292c`.
   The committed T05 doc records `demo:check` PASS at 572.3 KiB, visual 5/5,
   repeat 25/25, and explicitly states that the instance/`visible-start` alert
   rejection is not yet the live chart path.

Remaining non-blocking cleanups/handoffs:

4. **R4 — `core/chart-settings.ts` margin clamp.** Change the public
   `mergeChartSettings`/`normalizeChartSettings` clamp from 0..100 to 0..30
   (`chart-settings.ts:729-739`), or explicitly document that only the chart
   normalizes. The runtime is 0..30; the helper is not.
5. **R5 — T05b alert wiring.** Either call `studyInstancePlotIsAlertable` from
   `createStudyPlotOperand`/`getStudyAlertDescriptor` and reject
   `visible-start` in `createStudyPlotResolver`, or keep the committed T05 doc's
   explicit statement that only the policy helper rejects them today. The
   `visible-start` alert value currently differs from the chart line; this is a
   T05b integration item, not a T05a blocker.
6. **R6 — T05b revision precondition.** For AVWAP `visible-start`, include the
   viewport revision (or the resolved anchor) in `calcRevision`; the current
   anchor dependency with an empty anchor ID would cache an unstable output.
7. **R7 — test cleanup.** Replace the display-bitmask tautology and strengthen the
   TSI assertion (§6.2).
8. **R8 — commit hygiene.** T05a is already committed at `cb2292c` (it included
   the README T05/T10 status rows and `T05-analysis.md`; that is historical and
   not a T02 blocker). The T02 commit must **exclude** the untracked
   `T10-persistence.md` and include only the T02 source/tests/docs, the five
   goldens, the README T02 row, and this review.
9. **R9 — T12 handoff.** Record the five new golden SHAs and the 10/8 rationale in
   T12, or add a superseding note to `T12.0-gate-b.md` (its SHA table is now
   historical).
10. **R10 — stale cross-doc references (optional).** `docs/17-core-architecture-parity.md`
    still calls `_manualRange` a second representation, and `T07-gestures.md`
    G20 says `_panPriceByPixels` writes `_manualRange`. Update when those tracks
    next touch their docs; Step 2 removed it.

---

## 8. Residual risks

1. **Legacy log transform.** `PriceScale.project` still clamps non-positive
   prices to `1e-9` (`scale.ts:48`); the Step 1 sign-preserving `toLog` is not
   wired into the runtime. Zero is included in autoscale, but a zero outlier
   compresses a high-priced range, and negative prices remain clamped. T02
   §4.1 lists this required change but §7.2 does not assign it to a step.
2. **Compare base.** `_buildCompareOverlays` still passes
   `_visibleBounds().from` (overscan) to `buildCompareOverlay`, not the strict
   first visible bar. T02 §4.2 lists the strict-base change; Step 2 did not
   close it.
3. **Empty autoscale range.** The manual case is fixed; the autoscale path still
   resets to `-0.5..0.5` instead of keeping the previous range when the
   *viewport* is empty. T02 §3.3 step 6 prefers keeping an existing range. This
   is the remaining cosmetic difference, not a state bug.
4. **`loadData()` direct call.** It no longer clears the manual range on a
   successful reload (the removed `loadData` lines); `setSymbol`/`setTimeframe`
   still clear. A host that calls `chart.loadData()` directly now keeps the
   range. This is a behavior change not documented in §7.2; decide whether it
   is the intended "refresh keeps the user's range" policy.
5. **Legacy 20/20 ambiguity.** A user-set 20/20 is indistinguishable from the
   default and receives the 10/8 height mapping, while every other non-default
   value keeps range-percentage meaning. T09/T10 should add explicit height
   fields.
6. **Study-pane margins.** Study panes still use 0.08 range padding, not 10/8
   height margins (Step 2b).
7. **Indexed runtime.** Not wired (Step 2b).
8. **AVWAP `visible-start`.** Policy helper rejects it; production alert
   operand/resolver and the revision metadata do not. T05b precondition.
9. **Hidden plot operands.** The instance-aware policy rejects hidden plots,
   but `createStudyPlotOperand`/`getStudyAlertDescriptor` still allow them.
   T05b.
10. **Display bitmask partial semantics.** `studyPlotContributesToScale` only
    excludes `None`; a `DataWindow`-only plot would still contribute. No
    current definition exercises it.
11. **TSI test weakness.** A revert to `bounded` would pass the current TSI
    assertions (§6.2).
12. **No browser gesture test** for drag/wheel/pan raw persistence; the new unit
    test exercises `_panPriceByPixels` directly and probes confirm the raw
    writes, but the public gesture matrix is Step 3. The test's final
    `flushAnimationFrames()` does not force a fresh `_updateScales`; `probe7.ts`
    covers that forced-frame case.
13. **`getPaneScaleControls().auto` validation.** It treats any non-null
    min/max as manual, even `max <= min` or non-finite; an invalid imported
    range can show "manual" while the chart autoscales. T10 validation.
14. **Perf.** `_resolveMainBase` allocates `bars.map(b=>b.c)` on every
    `_updateScales`; at 50k bars this is a per-frame allocation. T12 perf owns
    the measurement.
15. **DPR.** Goldens are DPR 1 only; T12.4's DPR matrix remains.
16. **Legacy manual range on direct `loadData()`.** A direct public
    `chart.loadData()` no longer clears the manual range (symbol/timeframe
    setters still do). Decide/document whether that is the intended refresh
    policy; it is a behavior change from the pre-slice code.

---

## 9. Commit decision

**T02 Step 2 — may be committed with the refreshed goldens.** B1 is resolved,
the regression test covers the empty viewport and the gesture/persistence path,
and all five round-2 gates pass. The five refreshed goldens belong in the
**T02** commit (they are caused by the 10/8 margin change).

**T02 Step 2 commit set:**

- `src/chart.ts` (B1 fixed)
- `src/core/pane-layout.ts`
- `src/core/scale.ts`
- `tests/unit/scale-runtime.test.ts` (9 tests, including the B1 regression)
- `tests/unit/scale-ownership.test.ts`
- `tests/unit/scale.test.ts`
- `tests/visual/baselines/chromium/{chart-type-switch,drawing,initial-dark,initial-light,study-overlay}.png`
- `docs/parity/T02-scales.md` (with the status line flipped to Gate B PASS)
- `docs/parity/reviews/T02-step2-t05a-gate-b.md` (this review)
- the README T02 row (flip "Step 2 B1 re-check" to "Step 2 Gate B PASS")

**Do not include** the untracked `T10-persistence.md`, `apps/web`, or any T05a
file. T05a is already committed at `cb2292c`; no T05a commit action remains.

**T05a — already committed at `cb2292c`.** The T05a files are disjoint from
T02 and passed independently; the commit includes the study core files, the six
new study tests, `study-config.test.ts`, `T05-studies.md`, `T05-analysis.md`,
and the README T05/T10 status rows. No further T05a commit is required.

A combined commit is unnecessary; the T02 commit is self-contained and the T05a
commit is already in history.

---

## 10. Final report

**Verdict:** **PASS**. T02 Step 2 is correct after the B1 fix; T05a is correct
and committed at `cb2292c`.

**Blockers:** **none.**

- **B1 (round 1, resolved):** the empty-visible-range branch now applies the raw
  manual range before the autoscale fallback (`chart.ts:2190-2201`). Probe
  `probe7.ts`: empty viewport keeps projected `100/200` with `manual=true` and
  A/L `auto:false`; a gesture persists `101.77/201.77`; a forced frame
  re-projects the persisted range; clearing manual restores the `-0.5..0.5`
  autoscale fallback. The regression test covers the empty viewport and the
  gesture/persistence path.

**May T02 Step 2 be committed with the refreshed goldens?**

- **Yes.** The T02 commit should include the T02 source/tests, `T02-scales.md`
  (with the status line flipped to PASS), the README T02 row, this review, and
  the five refreshed goldens. Exclude the untracked `T10-persistence.md`.
- **T05a** is already committed at `cb2292c`; no further T05a commit action
  remains.

**Golden verdict:** the 70..44 → 68..46 change is exactly the 10/8 margin
projection of the same 45.92..66.29 data (new range
`43.9327..68.7741`; legacy would be `41.846..70.364`), all five goldens were
refreshed, no mask/tolerance changed, and 25/25 repeat runs are stable. The
goldens are intentional and unchanged by the B1 fix.

**Round-2 gates:** typecheck pass; **54 files / 381 tests**; `demo:check` pass at
**572.3 KiB** with `"errors": []`; visual smoke **5/5**; repeat **25/25**.

---

**Clean-room:** this review used the repository's tests, the working tree, and
temporary probes under git-ignored `.parity-evidence/t02-step2-t05a/`. No
reference platform code, assets, screenshots, or wording was copied into the
repository. No REA call was needed for this runtime/static gate. The only
durable repository write is this document.
