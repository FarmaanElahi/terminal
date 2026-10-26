# T01 — Independent Gate A review

**Verdict:** **PASS (final)** — all requested correction-round items are
verified; two non-blocking clarifications remain, recorded in “Final Gate A
re-check” below.
**Reviewed:** 2026-10-24, baseline `0392189`; first review + correction round
**Reviewer:** fresh-context Gate A verifier
**Artifact:** `packages/charts/docs/parity/T01-data.md`
**Raw evidence:** `.parity-evidence/reference-platform/2026-10-24/` (git-ignored)
**Constraint:** read-only review. No source, test, config, app, or analysis-document
changes were made by this review. The only durable output is this file; temporary
scripts and captures are under `.parity-evidence/`.
**Review basis:** code spot-checks use baseline `0392189`
(`git show 0392189:<path>`). The working tree acquired concurrent uncommitted
changes to `src/chart.ts`, `src/browser.ts`, `src/render/renderer.ts`, and demo UI
during this review; those changes belong to another track and are not T01 evidence.

Clean-room note: no target code, assets, screenshots, or proprietary wire text was
copied into this document. Only hashes, public names, module identifiers, and
behavioral observations are recorded.

## Final Gate A re-check — 2026-10-24 correction round

**Final verdict: PASS.** The updated dossier applies §8.1–§8.11. No blocking
unsupported claim remains. T01 may proceed to implementation with the two
non-blocking clarifications below.

### Corrections verified

| Prior fix | Updated artifact | Status |
| --- | --- | --- |
| §8.1 E3 evidence identity | T01 §2.1, E3, §6 | **Verified.** E3 now cites `ev_ef51cd3f…b843` (parent `ev_b08747de…c2546`) for `37039`; the withdrawn `ev_0ae94d3f…798b` → `ev_7ae1b2ad…6279` → `js/69484…` pointer is documented in E3 and §6. The 37039 stats and hash match. |
| §8.2 five E2 bundles and view/parent distinction | T01 §2.1 table, E2, §6 | **Verified.** The five exact paths and SHA-256 values are named; `37039` is separated as E3. E2 correctly says `ev_2817…` is an `inspect_analysis_view` of parent `ev_ad5e3c8e…10277`; the review re-run `ev_3ec9…` matches 338 modules / 135,077 AST nodes. |
| §8.3 E15 scope | E15, §7 | **Verified.** It records the count-based `request_more_data[...,24]` at +19.844 s immediately after the Renko load, the five study IDs, and “no data or index-shift frame captured.” The panning attribution and the claim of an observed whole-window re-send are gone from the evidence claim. |
| §8.4 E16 index/HA-low correction | E16, §3.4 | **Verified.** It distinguishes the HA default view (`310.35/316.94/308.85/312.56`) from the right-edge/last bar (`343.88/351.73/343.88/348.58`), cites `out6.json`, `53-ma.png`, and the fresh review re-capture, and states the HA low (343.88) differs from the source low (345.75). `53-ma.png` was re-opened and shows the 343.88 values. |
| §8.5 dataset/window separation and no-resubscribe test | §3.5, §3.6, G3/G7, §5.1, §5.2, §5.3 | **Verified.** `datasetEpoch` is symbol/resolution/currency-adjustment/chart-style only. Backfill/prepend changes `windowRevision` and must not change `datasetEpoch` or resubscribe. The “Backfill subscription” and “Backfill does not resubscribe” tests are present. |
| §8.6 cancellation | §3.6, G1, G15, §5.2, §5.3 | **Verified.** `loadBars` takes `signal?: AbortSignal` or the feed exposes `cancelBars(requestId)`; `FeedRequestManager` gains `cancel()`; the gate is explicitly “no superseded request remains in flight and no stale result is applied.” |
| §8.7 `studySource` wording | §4, G8, root-cause summary | **Verified.** It now says `studySource` is ignored by the evaluation path but drives `studyIndexAt` sampling in the view; no “never read” claim remains. |
| §8.8 G16 aliases | G16 | **Verified.** It notes `60m`→`1h` already exists, bare `60` is rejected, and bare reference platform IDs are added only if the contract requires them. |
| §8.9 `PreparedSeries.revision` / T00 | §5.2 step 4, §5.3, §5.4, docs table | **Verified.** T00 approval is required; the public API doc and minimal fixtures/optional-field options are named. |
| §8.10 doc/test list | §5.3, §5.4 | **Verified.** HA study source, HA/Renko display legend, `updateLast` revision, stale catch, backfill prepend, no-resubscribe, reconnect, and no-abandoned-request tests are listed; the doc-conflict table covers 02/05/08/17/11/04. |
| §8.11 E12/E13 minor fixes | E12, E13, E14 | **Verified.** E12 distinguishes frame-receipt lag from embedded `t_ms` and says the 300 count comes from `create_series`; E13 is resolution/tag only and says the style swap is E16; E14 notes capture-local `sds_sym_*` names. |

### Non-blocking clarifications still open

1. **`windowRevision` is defined as a hash, but §3.6 says “not older.”** A hash
   supports equality, not ordering, and the formula’s
   `initialOrBackfillPageIdentity` is not defined. Either make `windowRevision` a
   monotonic counter (or a counter plus a content digest), or state that ordering
   is by the existing monotonic `requestId` / `sourceRevision` and
   `windowRevision` is identity only. The plan already has monotonic request IDs,
   so this is a wording/contract clarification, not a new model.
2. **E15’s limitation still says “whole-window re-send is a contract requirement.”**
   The public reference platform docs require older bars/`countBack`, not a full-window
   re-send, and T01 §7 says not to assume the response shape. Change this phrase to
   “not observed; not assumed” to remove the internal contradiction. This does not
   affect the plan, which already treats the response as unknown.

### Handoff

T01 may proceed to implementation. The HA/Renko display-legend changes remain
co-owned with T04/T08/T09; the `PreparedSeries.revision` public type remains
T00-gated. The two clarifications above should be folded into the implementation
notes before the apply-page gate is coded.

**Residual unknowns accepted:** the backfill response shape (no data/index-shift
frame observed), the library’s stale-`getBars` policy, the non-contractual ~5 s
unsubscribe overlap, native reconnect (offline emulation did not sever the socket),
the `onResetCacheNeeded` full-vs-visible reload scope, embeddable-library HA study
semantics, duplicate display times for sequence bars, Renko volume semantics,
`data_status`/`has_empty_bars`/`session_holidays` behavior, and the proprietary
non-contractual wire tags. The HA/Renko observable was re-captured in the first
review; `out4`/`out5`/`out6` remain session-local.

## 1. Gate summary

> Historical note: §§1–9 record the initial review. The updated dossier resolved
> the E3/E15/E16, revision, and cancellation items; the “Final Gate A re-check”
> above supersedes the historical dispositions where the artifact has changed.

| Gate item | Result |
| --- | --- |
| Pinned artifact and five focused bundles reproduce | Pass |
| Chart styles are bar-set studies; HA is `BarSetHeikenAshi` | Pass |
| HA is not special-cased as a source series in the focused evidence | Pass, bounded by unselected files |
| Public datafeed contract claims | Pass, one wording caveat |
| Atlas G1–G17 code claims | Pass for the five critical behaviors; G16 and two summaries weakened |
| Live HA/Renko legend and style-swap observation | Re-captured; display values confirmed; one index claim rejected |
| Backfill live claim | Count-based request confirmed; causal/response detail rejected |
| Implementation plan implementable | Yes; the dataset-epoch and cancellation corrections are applied |

**Initial conditional issues (now corrected):** the first review found the E3
evidence pointer was wrong, the E15/E16 live claims overstated what the cited
captures showed, and the revision model contained an epoch/window ambiguity. The
underlying model was sound and independently reproducible, so these were dossier
corrections rather than a rejection of the approach. The correction round is
verified in “Final Gate A re-check” above; only the two non-blocking clarifications
remain.

## 2. Evidence identity and reproduction

### 2.1 Pinned bundle hashes

Command:

```bash
cd .parity-evidence/reference-platform/2026-10-24/js
shasum -a 256 \
  main_chart.567b79df292f502504e5.js \
  chart-renderer.76c284d6bf44b2659fc0.js \
  studies.6e4807d695c2b31d2cde.js \
  symbol-search-dialog.21a0ccb655a64fe228a0.js \
  change-interval-dialog.a7e8001bd2a231dd0cd3.js \
  37039.38ff228cdb38623088b8.js
```

| Role | Path | SHA-256 | Doc reference |
| --- | --- | --- | --- |
| main chart | `js/main_chart.567b79df292f502504e5.js` | `7f54fb968e55668d78a81428795507dba1ec60ce97c724ed93e5e12c6eb1bf8b` | E1 (`7f54fb96…bf8b`) |
| renderer | `js/chart-renderer.76c284d6bf44b2659fc0.js` | `86d7944456dbccbd61fb15ec18b932c06efd8224292f9b64448167eb83979725` | E1 (`86d79444…9725`) |
| studies | `js/studies.6e4807d695c2b31d2cde.js` | `28667ffbc2872e01593f09ce74d0f1c08abaa00d21d143379a4f0de4de1acd99` | E1 (`28667ffb…acd99`) |
| symbol search | `js/symbol-search-dialog.21a0ccb655a64fe228a0.js` | `6953c01dac0205b15673e7fb985cab4dcdf72b66f142792e55fe6ca0fb645eaf` | not named in T01 |
| interval dialog | `js/change-interval-dialog.a7e8001bd2a231dd0cd3.js` | `bc55dc22b1092c563055740e8ea7fc679a24a7c0421db0adfdac6eb0062d3e55` | not named in T01 |
| chart-style map | `js/37039.38ff228cdb38623088b8.js` | `b38432da0f9dfb192edcf66dfb3162ebecc4f94766b6b3cc163aa828c2f0d6cc` | E3 |

`network.json` confirms every above hash and byte count for the captured URLs.
The three E1 hashes and the E3 hash match the document exactly. The document does
not name the five E2 bundles; the five above are the exact set recorded in the
parent Evidence of `ev_2817…` (see §2.2).

### 2.2 E2 — five-bundle graph

Reproduction used the exact paths and order recorded in the analyst's parent
Evidence, format `directory`:

```text
input_path: .parity-evidence/reference-platform/2026-10-24
source_paths:
  js/main_chart.567b79df292f502504e5.js
  js/chart-renderer.76c284d6bf44b2659fc0.js
  js/studies.6e4807d695c2b31d2cde.js
  js/symbol-search-dialog.21a0ccb655a64fe228a0.js
  js/change-interval-dialog.a7e8001bd2a231dd0cd3.js
```

Review-session Evidence:
`ev_3ec9bdb7c21423a290663931d8fc860e7072825d2be0288f9e640fddf3f9c80c`
(parent `ev_de1f0dedbcd1d8e249fe70db37dcaa86a0f4767092be51572262adff4ce614c5`).

Result:

- root artifact `ba1ba1cf9492b1678b7fcc72a48811c2e6f30494e3c806d96667024d0a07ae3f`;
- 5 parsed JavaScript files, 338 modules, 135,077 visited AST nodes, 4,682
  findings, 502,125 text bytes;
- 362 unselected files of 367 relevant files.

This matches E2 exactly. The doc's root hash, file count, module count, and AST
count are correct.

The analyst's `ev_2817dc52…c16a` is an `inspect_analysis_view` summary, not the
original analysis. Its parent is `ev_ad5e3c8e…10277`, whose `source_paths` are the
five paths above. That distinction matters when auditing E2: cite the parent or
the re-run, not only the view.

### 2.3 E3 — chart-style map and the evidence-identity defect

The document cites
`ev_0ae94d3f1103038f51da0c773f94f48666e5a7e6b789ab94c8f308313eed798b` as the
REA evidence “on `js/37039.38ff228cdb38623088b8.js`”. That is **not** what the
evidence contains. The record is an `inspect_analysis_view` whose parent is
`ev_7ae1b2adb5fea04172dab3bafd2f4f790027974f4e3e2b453091fadb312e6279`, with:

```json
"source_paths": ["js/69484.b6c9bd37cc8df209e33d.js"]
```

That parent is a 1-file, 37-module, 7,151-AST-node analysis of `69484`, which
contains **none** of `BarSetRenko`, `BarSetHeikenAshi`, or
`CHART_STYLE_STUDY_DATA`. The cited hash `b38432da…d6cc` is correct for `37039`,
but the evidence pointer is wrong. This is a traceability defect in E3, §6, and
the verdict reproducibility claim; it is not evidence that the underlying map is
false.

Independent re-run on the correct bundle:

- `ev_ef51cd3fc960589853451bce466dd5faf1f52ff17ddf7dd8580a270e1911b843`
  (summary view; parent
  `ev_b08747de9e166a4d8b044d504a5712efa0bdce17cb3b97a62305fd642e8c2546`);
- 1 parsed file, 34 modules, 16,417 AST nodes, 112 findings;
- SHA-256 `b38432da0f9dfb192edcf66dfb3162ebecc4f94766b6b3cc163aa828c2f0d6cc`.

Raw bytes in `37039` contain the inert literal map at webpack module `983945`
(`CHART_STYLE_STUDY_DATA`):

| Chart style | Bar-set study | Basic study version |
| --- | --- | --- |
| `ChartStyle.Renko` | `BarSetRenko@reference-prostudies` | 73 |
| `ChartStyle.LineBreak` | `BarSetPriceBreak@reference-prostudies` | 34 |
| `ChartStyle.Kagi` | `BarSetKagi@reference-prostudies` | 73 |
| `ChartStyle.PnF` | `BarSetPnF@reference-prostudies` | 73 |
| `ChartStyle.HeikinAshi` | `BarSetHeikenAshi@reference-basicstudies` | 60 |
| `ChartStyle.Range` | `BarSetRange@reference-basicstudies` | 72 |

The same map is present in `js/4455.e4e6a86858eb961f72eb.js`
(`427e1e355dff864393ab072ea98429bbd96d7a15fa63ee827d07bf62f7f9b536`).
`js/4455` also contains the reverse lookup `getStudySymbolChartStyle` (module
`452263`), which maps a study ID back to its chart style. This corroborates the
“bar-set study *is* the chart style” model rather than merely an incidental string.

Live corroboration from `out5.json`:

- HA style resolve uses
  `"type":"BarSetHeikenAshi@reference-basicstudies-60!"` and re-points `sds_sym_3`;
- Renko style resolve re-points `sds_sym_4`; an unauthorized Renko dataset returns
  `study_not_auth:BarSetRenko@reference-prostudies-78`.

The claim “HA is `BarSetHeikenAshi` and not special-cased as a source series” is
supported by the map, the reverse map, and the live resolve. The negative half is
bounded: 362 inventoried files were not analyzed, so a hidden HA-as-source branch
elsewhere is not disproved. The document's own limitation (“literal map proves
intended wiring, not execution”) is appropriate.

### 2.4 E4 — BarSet as a first-class series type

`js/12432.280882443821e23202c0.js`
(`a298953027a301c5b91eb99dec7c247ddc0b7c4e3736a04a2545223140f4a376`)
contains:

- `SeriesType.BarSet` (two occurrences);
- `isBarSetSeries` (one occurrence);
- `deriveFormatterFromMainSeriesPresentationData` (one occurrence).

Review-session evidence:
`ev_053d1684fa762260916f81d11791516a1fbabb49f6d04e503123ceb5fe92fd7f`
(parent `ev_440ec91f4427e37b7a8816bf48a95b61f3b274f0681086bfefceb1e597c83c1f`);
40 modules, 5,575 AST nodes.

The literals are real, but the “consumed by formatters/**presentation**” wording is
broader than the evidence: the observed use is in alert-formatting code. It proves
`BarSet` is a recognized series type in a formatter path, not general chart
presentation. Mark E4 **confirmed but narrow**.

## 3. Public contract verification

Checked against the cited reference platform Charting Library pages:

- `IDatafeedChartApi.getBars(symbolInfo, resolution, periodParams, onResult, onError)`
  — signature matches.
- `resolveSymbol(name, onResolve, onError, extension?)` — signature matches; the
  docs confirm that differing `name`/`ticker` causes a second resolve and that
  `"unknown_symbol"` produces the ghost icon.
- `subscribeBars(symbolInfo, resolution, onTick, listenerGuid, onResetCacheNeededCallback)`
  — signature matches; the callback is documented as “executed when bar data has
  changed.”
- `unsubscribeBars(listenerGuid)` — matches; the prose calls the same identifier
  `subscriberUID` and says the library typically waits about 5 seconds.
- `PeriodParams {from, to, countBack, firstDataRequest}` — all four exist;
  `countBack` is explicitly higher priority than `from`; `from`/`to` are seconds,
  `to` is not inclusive, and bar `time` is milliseconds. The document's E6 wording
  is correct.
- `HistoryMetadata {noData?, nextTime?}` — both optional; `nextTime` is
  milliseconds in the Charting Library API and seconds in the UDF protocol;
  `noData` means no more data on the server and stops the request loop. E7 is
  correct.
- Subscription dataset = symbol + resolution + currency + chart type; multiple
  `subscriberUID`s must be routed independently; updates are complete bars; a
  historical bar may not be updated; the old subscription remains active for
  “typically 5 seconds.” E8 is correct.
- Duplicate-time assertion, shifted/misaligned bar times, holiday/`nextTime`
  handling, host-owned reconnect via `resetCache()` + `resetData()`, and the
  datafeed-invoked `onResetCacheNeededCallback` are all documented. E9 is correct.
- Daily/weekly/monthly bar time at 00:00 UTC; lazy creation of a new bar on the
  first update; new-bar finalization has no explicit event. Correct.

One wording caveat: §3.1 says “The library does not retry `getBars`.” The docs say
the library **does** call `getBars` multiple times when the returned count is short
or the requested range is not covered; what it does not do is restore a broken
connection. Revise to “the library does not restore a broken connection” to avoid a
false negative during implementation.

The native Charting Library contract is not the proprietary chart wire protocol.
The document consistently labels the latter as a conceptual model and warns against
copying the `s1…s7` tags. That boundary is correct.

## 4. Atlas code spot-check (G1–G17)

All paths below are repository-relative. “Confirmed” means the current behavior
statement matches the code at the cited location.

| Item | Current behavior checked | Location | Result |
| --- | --- | --- | --- |
| G1 | `ChartFeed` has only `snapshot?`, `load(symbol,timeframe)`, timeframe config; no resolve/range/subscribe/metadata | `src/chart.ts:146-153` | Confirmed |
| G2 | `loadToken` guards success; `catch` has no token guard and emits/clears loading; no abort | `src/chart.ts:1558`, `1568`, `1592-1597` | Confirmed |
| G3 | `store.setBars(bars)` replaces the whole window; no epoch/range/`firstDataRequest`/prepend | `src/chart.ts:1569` | Confirmed |
| G4 | `upsertLast` replaces equal time, appends newer, silently drops older and still bumps `revision`; no validation; `prepend` unused; `updateLast` does not bump | `src/core/data.ts:601-647`; `prepend` only at `tests/unit/data.test.ts:107` | Confirmed |
| G5 | `MockFeed.load` dedupes by symbol / timeframe / count, uses one snapshot and fixed delay; no range/error/unsubscribe | `src/core/data.ts:488-507` | Confirmed |
| G6 | `normalizeBars` dedupes/sorts/repairs envelope, but is used only by CSV import and tests | `src/core/data.ts:144-168`; `src/core/csv.ts:115`; no chart import | Confirmed |
| G7 | Prepared cache key = chart type, `store.revision`, length, first/last time, replay cursor, options; no symbol/timeframe/session/`studySource` | `src/chart.ts:1229-1237` | Confirmed |
| G8 | `context.bars = this._sourceBars()`; study key has symbol/timeframe/revision/replay/visible/instances, not chart type/options/prepared revision | `src/chart.ts:1475-1494` | Confirmed |
| G9 | `setChartType`/`setChartTypeOptions` call `_prepareSeries` and update the legend; neither calls `_evaluateStudies` | `src/chart.ts:3673-3722` | Confirmed |
| G10 | Renko/line-break/Kagi/P&F get `studySource:"display"`; HA and drawdown fall through to the default `"source"` | `src/core/chart-types.ts:558-581` | Confirmed |
| G11 | `createPreparedSeries` has mapping/`studyIndexAt` but no `revision`; `displayIndexForTime`/`timeAt` are nearest-index/time, not a unique inverse for duplicate times | `src/core/chart-types.ts:169-206` | Confirmed |
| G12 | Legend `bar`/`previousClose`/`change` come from `store.at(sourceIndex)`; `total` is `store.length`; `chartValue` is display close but only labelled for percent axes | `src/chart.ts:1896-1947` | Confirmed |
| G13 | Timeline/search uses binary/nearest index; duplicate times collapse to one index; Renko reuses the confirming source `t` for multiple bricks | `src/core/timeline.ts:35-53,173-182`; `src/core/chart-types.ts:247,256`; test expects `[2,2,3,3,3,3,3]` | Confirmed |
| G14 | `appendBar`/`updateBar` delegate to `pushBar`; `pushBar` does `upsertLast` + prepare + non-forced study evaluate; an in-flight `loadData` can later `setBars` and clobber; no finalize event | `src/chart.ts:3238-3244`, `3891-3899` | Confirmed. Note: `pushBar` uses `upsertLast`, which does bump revision; the non-forced key would miss a future `updateLast`-only streaming path. |
| G15 | `BarRangeCache`/`FeedRequestManager` are defined and unit-tested but not used by the chart; `FeedRequestManager.run` coalesces but has no cancellation | `src/core/data.ts:514-571`; only tests reference them | Confirmed, with the cancellation gap |
| G16 | Capability model covers ticks/volume/range/base timeframe, but not `data_status`, `has_empty_bars`, `session_holidays`; bare `60` is rejected, while `60m` already aliases to `1h` | `src/core/feed-config.ts:201-230`; `src/core/timeframe.ts:20-42` | Partially confirmed; wording “no resolution aliases” is imprecise |
| G17 | Tests cover append/upsert/coalescing and timeframe isolation; no stale-error, backfill, reconnect, feed-empty/one-bar, or study-source integration | `tests/unit/data.test.ts:186-201`; `tests/integration/timeframe-pipeline.test.ts:151` | Confirmed; `chart-types` has an empty-array test, not a feed test |

### Critical behavior statements

The five behaviors the brief singled out are all correct:

1. `_evaluateStudies` always passes `_sourceBars()`; `studySource` never reaches the
   study evaluation path.
2. `prepareChartSeries(..., "heikin-ashi")` returns `studySource:"source"`.
3. `DataStore.updateLast` mutates the last bar without incrementing `revision`.
4. The `loadData` `catch` path is not token-guarded and can clear loading / emit an
   error for an abandoned request.
5. `_updateLegend` reads OHLC/previous close from the source store, not from the
   prepared display bars.

One precision fix: the document's §4 summary says `studySource` is “never read.”
It is read by `PreparedSeries.studyIndexAt` (`src/core/chart-types.ts:195`) and
then by the legend (`src/chart.ts:1900`), study rendering
(`src/render/study-renderer.ts:77,93`), study scale (`src/render/study-scale.ts:43`),
and hit-testing (`src/render/study-hit-test.ts:49`). It is not read by the study
*evaluation* path. Change “never read” to “never read by `_evaluateStudies`; it
does affect study-index sampling in the view.” This distinction matters: the
current bug is that evaluation and sampling disagree, not that the flag is unused.

## 5. Live evidence re-check

### 5.1 Fresh re-capture (this review)

Temporary capture:
`.parity-evidence/review/recapture-t01.json`, with screenshots
`recapture-candle.png`, `recapture-ha.png`, `recapture-renko.png`. The script is
`recapture-t01.mjs`; these are git-ignored and session-local.

Observed on 2026-10-24, AAPL 1D, 1440×1000, UTC, anonymous:

| State | Legend OHLC | Notes |
| --- | --- | --- |
| Candle (last bar) | O 349.12 / H 351.73 / L 345.75 / C 347.73 | matches `out5` candle step |
| HA, default view | O 310.35 / H 316.94 / L 308.85 / C 312.56 | **not** the last bar; index 200 of the 300-bar HA series retained in `out6.json` |
| HA, right-edge/last bar | O 343.88 / H 351.73 / L 343.88 / C 348.58 | the values quoted in E16 |
| Renko, default view | O 160.00 / H 168.00 / L 160.00 / C 168.00 | an old brick, not the last brick |
| Renko, right-edge/last bar | O 344.00 / H 347.73 / L 344.00 / C 347.73 | display brick, not source OHLC |

This confirms the core E16 claim: the legend OHLC on HA/Renko is display-series
OHLC, not source OHLC. It also shows that the phrase “same default legend index”
is wrong: the default legend after a style switch is not the last source bar. The
quoted HA values are reproducible only at the right-edge/last bar. The cited
`42-ha.png` and `50-ha.png` show the 310.35/316.94/308.85/312.56 default view, not
the 343.88 values. The evidence row should cite `out6.json` explicitly for the
343.88 values and drop the same-index assertion.

Also note E16's limitation “HA last-bar values coincide with source H/L” is not
correct: the HA high (351.73) coincides with the source high, but the HA low
(343.88) is below the source low (345.75) because the HA open is 343.88. The HA
close is 348.58, not the source close 347.73. The values are transformed, which is
the point.

### 5.2 `out4.json` — initial load, resolution/symbol switches, offline

Observed at relative times from the capture start:

- `resolve_symbol sds_sym_1` + `create_series(..., "5", 300, "")` at +3.313 s.
- `series_loading` frame received at +5.653 s; the frame's embedded `t_ms` is
  +3.420 s, only ~107 ms after the request. The “2.3 s later” in E12 is the
  **frame-delivery lag**, not the server event. The exact 300-bar count was not
  retained by the capture summarizer; the `create_series` count is 300.
- `series_completed` is `streaming` with `rt_update_period:5`; one
  `timescale_update` carries the initial window.
- Resolution switches use `modify_series` tags `s2`, `s3`, `s4`; `out5` adds
  `s5…s7`. Each response is tagged; the reset `timescale_update` has `s: []` and
  the new tag before the new window.
- Symbol switch in `out4` (AAPL→MSFT): `resolve_symbol sds_sym_3` +
  `modify_series s5` in the same millisecond at +33.770 s; first data at
  +34.520 s (+750 ms); the update starts with `s: []`/`s5` and then the new
  window. Old bars are not incrementally merged. (In `out5`, `sds_sym_3` is the
  HA series and `sds_sym_4` the Renko series; these are different capture
  sessions, so the symbol names are not comparable across files.)
- Offline window +43.765 s to +48.791 s: the main `reference data host` socket
  remains open; `~h~5` and `~h~6` heartbeats arrive 10 s apart after the window;
  no reconnect/reset sequence. A pushstream socket closes during the window, but
  the data socket does not. E18 is confirmed for the data socket.

### 5.3 `out5.json` / `out6.json` — style swap, auth failure, backfill

- HA `resolve_symbol` uses `BarSetHeikenAshi@reference-basicstudies-60!`; Renko uses
  `BarSetRenko` and re-points `sds_sym_4`; both are series symbol objects, as E16
  says.
- Series errors at +30.201 s and +31.319 s:
  `series_error … "study_not_auth:BarSetRenko@reference-prostudies-78"`; the client then
  issues `modify_series` with `"D"` (tags `s5`/`s7`) and completes. E17 is
  confirmed.
- Renko legend at the default view: O 160 / H 168 / L 160 / C 168, Vol 1.26 B;
  source volume in the same capture was 39.53 M. E16's Renko values and the
  display-vs-source volume contrast are confirmed.
- `request_more_data … sds_1, 24` occurs at +19.844 s, immediately after the Renko
  series load and **before** the recorded `panned` step at +29.168 s. It is
  count-based, which supports the backfill direction, but the document's “after
  panning” attribution is not supported by this capture.
- Study reloads follow the request at +19.941 s for **five** study IDs
  (`MOZ581`, `7gKbUT`, `nHgTqY`, `5Y8dN4`, `afNAkQ`), not four. No subsequent
  `timescale_update` in `out5` carries the requested data or a shifted-index
  window; only `series_loading`/`study_completed` and empty `du` updates follow.
  The “server re-sends the whole window with shifted indices” claim is therefore
  **unverified in this capture**.

This is the most important live-evidence correction: count-based backfill and
study invalidation are observed; the whole-window re-send, index shift, and
panning trigger are not. If the implementation plan relies on the re-send as a
fact, re-capture with a pan and wait for the data response before relying on it.

## 6. Claims confirmed, rejected, or weakened

### Confirmed

- E1/E2/E3/E4 hashes, source paths, and graph statistics (E2 exactly; E3/E4 with
  the citation caveat below).
- Chart styles are bar-set studies; HA is `BarSetHeikenAshi`, not a source-series
  special case in the focused evidence.
- `BarSet` is a recognized series type in a formatter path.
- The public datafeed signatures and the merge/no-data/reconnect rules in E5–E9.
- The five critical Atlas behaviors (§4).
- Live: style swap changes the series symbol object; HA/Renko legend values are
  display values; Renko auth failure and `"D"` fallback; symbol/resolution
  re-pointing with tags; offline data socket survival.
- G1–G17 current-behavior statements, except the G16 wording and the two
  overstated summaries noted below.

### Rejected or weakened

| Claim | Disposition |
| --- | --- |
| E3 evidence ID `ev_0ae94d3f…798b` is the 37039 analysis | **Rejected.** It is a summary view of `js/69484…`; use the 37039 re-run ID or a corrected analyst ID. The hash/path and literal map are otherwise correct. |
| E15 “request … after panning a Renko chart”; “server re-sends the whole window with shifted indices” | **Rejected as stated.** The request is at +19.844 s after the Renko load; `panned` is at +29.168 s. No data/index-shift response is in the capture. Count-based request + study reload are confirmed. |
| E15 “all four studies” | **Weakened.** Five study IDs reload. |
| E16 “same default legend index” | **Rejected.** HA default is index 200 (310.35…); the quoted 343.88 values are the right-edge/last bar. The display-legend conclusion is confirmed. |
| E16 “HA last-bar values coincide with source H/L” | **Rejected.** HA high coincides; HA low is 343.88 vs source 345.75. |
| E12 “`series_loading` 2.3 s later” | **Weakened.** That is the frame-receipt delta; embedded `t_ms` is ~107 ms after the request. The exact 300-bar count was not independently recounted. |
| §4 “`studySource` … never read” | **Weakened.** It is read by `studyIndexAt` (legend, study rendering, scale, hit-testing); it is not read by `_evaluateStudies`. |
| G16 “no resolution aliases (`60` vs `1h`)” | **Weakened.** `60m`→`1h` exists; bare `60` is rejected. The required alias work is real, but the wording overstates the absence. |
| §3.5 “dataset epoch changes when the window base shifts” | **Weakened/ambiguous.** This conflicts with plan step 3 (“one epoch per symbol/timeframe/style/adjustment”) and would make a prepend look like a dataset change. |
| §3.6/§5.2 “no abandoned requests” | **Plan gap.** The proposed `loadBars` contract has no abort signal and `FeedRequestManager` has no cancellation; dropping a stale result is not the same as cancelling an in-flight request. |
| E4 “formatters/presentation” | **Weakened.** Proven in alert formatting; general chart presentation not shown. |

## 7. Conflicts with current tests and docs

These are expected coordinated changes, not automatic failures. The HA correction
is the main one; the legend-display rule is broader than HA.

### Docs that assert the old source/raw behavior

| File | Conflict |
| --- | --- |
| `docs/02-rendering.md:394` | Says the current wave keeps the legend on raw OHLC and that bar-aligned types evaluate studies on source OHLCV; HA is bar-aligned, so this forbids the T01 HA/display change. |
| `docs/02-rendering.md:332` | Says Renko studies use display but “the legend continues to report the raw source OHLC”; T01 requires display OHLCV for transformed styles. |
| `docs/02-rendering.md:296-305` | HA section says legend may show raw or HA OHLC explicitly but does not choose; later text chooses raw. Reconcile to display-by-default with a documented source alternative. |
| `docs/05-ui.md:209` | Says HA paints a transformed series but the legend continues to report raw OHLC. |
| `docs/08-capability-matrix.md:11,28` | Says HA proves transformed series with raw OHLC legend; also describes bar-aligned identity/source mapping, which conflicts with HA `studySource:"display"` unless the doc states `barAligned` and `studySource` are orthogonal. |
| `docs/17-core-architecture-parity.md:37,149,250` | Current-state rows say HA studies/legend read raw. Update after implementation; the required-change rows at 300/334/385 already target HA-consistent values. |
| `docs/11-public-api.md:263` | Lists `PreparedSeries` fields; adding `revision` requires a T00/public-surface update. |

### Tests and fixtures

- `tests/unit/chart-types.test.ts:176-185` does not assert HA `studySource`; it
  will not fail when HA changes to `"display"`. Add the assertion required by G10.
- `tests/unit/data.test.ts:123-130` exercises `updateLast` but does not assert a
  revision delta; it will not catch the G4 bug. Add an explicit revision test.
- `tests/unit/render-pane-clip.test.ts:106` constructs a minimal `PreparedSeries`
  fixture. A **required** `revision` field will break type-checking; either make
  the field optional or update this fixture (and the casts in
  `candle-geometry.test.ts`, `study-outputs.test.ts`, `study-plots.test.ts`).
- No current test asserts HA legend OHLC, Renko legend OHLC, or the
  no-abandoned-request behavior; these are new tests.
- `docs/04-testing.md` CT-08 (“HA display bars remain mapped to raw source bars”)
  remains compatible; extend it with the study-source/legend expectation.

### Cross-track ownership

T01 owns the prepared-series values, revision, and tests. The view changes in
T01 §5.2 step 6 (legend/hover/drawings) are consumers owned by T04/T08/T09. T01 should
land the display-bar accessor and prepared revision, then hand the view changes to
those tracks rather than editing `chart.ts` concurrently. The execution board's
conflict rule already puts T01 before T05/T08 in `chart.ts`; make this handoff
explicit in the implementation log.

## 8. Required fixes before implementation

**Status after the correction round:** §8.1–§8.11 are addressed in the updated
`T01-data.md`; see “Final Gate A re-check” above. The two residual clarifications
there are non-blocking.

1. **Fix E3's evidence identity.** Replace `ev_0ae94d3f…798b` with a real 37039
   analysis ID (e.g. the review re-run `ev_ef51cd3f…b843` / parent
   `ev_b08747de…c2546`) or re-run and record the new ID. Fix §6 as well.
2. **Name the five E2 bundles and hashes.** Add
   `symbol-search-dialog.21a0ccb655a64fe228a0.js` and
   `change-interval-dialog.a7e8001bd2a231dd0cd3.js` to E2/E1; state that 37039 is
   a separate E3 analysis. The current E2 stats reproduce exactly with that set.
   Also note that `ev_2817…` is a summary **view** whose parent is
   `ev_ad5e3c8e…10277`; cite the parent or the re-run, not only the view.
3. **Rewrite E15.** Remove “after panning” and “server re-sends the whole window
   with shifted indices” unless a new capture shows the data response. Record
   “count-based `request_more_data[...,24]` immediately after the Renko series
   load; five study IDs reload; no data/index-shift frame captured.”
4. **Rewrite E16.** Drop “same default legend index”; cite `out6.json` for the
   343.88 values and the fresh recapture for both default and right-edge views.
   Correct the “coincide with source H/L” limitation (HA low differs).
5. **Separate dataset identity from window revision.** Define `datasetEpoch` as
   symbol + resolution + currency/adjustment + chart style only. Define a separate
   `windowRevision`/`sourceRevision` for initial load, prepend/backfill, and
   reconnect. Do not bump `datasetEpoch` on a prepend; otherwise backfill looks
   like a new subscription. Make §3.5 agree with plan step 3 and add a test that
   backfill does not resubscribe.
6. **Add cancellation to the contract.** Add `AbortSignal`/`cancel(requestId)` to
   `loadBars` and a cancellation method to `FeedRequestManager`, or redefine the
   gate from “no abandoned requests” to “no stale result applied.” As written,
   the plan cannot satisfy its own gate.
7. **Correct the `studySource` summary.** Say it is ignored by
   `_evaluateStudies`, not “never read.”
8. **Correct the G16 alias wording.** `60m`→`1h` already exists; bare `60` is
   rejected. Add bare reference platform resolution IDs to `parseTimeframe` if the feed
   contract must accept them.
9. **Coordinate the public type change.** `PreparedSeries.revision` is exported
   via `src/browser.ts`; T00 must bless it. Update `docs/11-public-api.md` and the
   minimal test fixtures, or make `revision` optional.
10. **Land the doc updates and tests in §7** with the implementation, not before
    the evidence gate. At minimum: HA `studySource:"display"` test, HA/Renko
    display-legend tests, `updateLast` revision test, stale-catch test, backfill
    prepend test, reconnect test, no-abandoned-request test.
11. **Minor:** change E12's “2.3 s later” to “frame delivery lag; embedded server
    `t_ms` ≈ +0.1 s,” and E13's style citation: E13 is a resolution switch; cite
    `out5` for the style swap.

## 9. Residual unknowns

### Accepted

- Exact stale-`getBars` policy in the library (docs silent; T01 correctly makes
  Atlas explicit).
- Unsubscribe overlap “typically 5 s” is not contractual.
- `onResetCacheNeededCallback` full vs visible-range reload scope.
- Duplicate display times for sequence bars; the proposed index-first policy is a
  valid design choice.
- Renko volume semantics; the current Atlas split is not reference platform-equivalent
  and remains an explicit unknown.
- `data_status`/`has_empty_bars`/`session_holidays` behavior.
- Native reconnect behavior: the offline emulation did not sever the data socket;
  the docs-only reconnect model is acceptable if labelled as such.
- Proprietary `s1…s7` tags are not the public contract; do not copy them.

### Rejected or requiring new evidence

- E15's whole-window re-send/index shift and “after panning” trigger: unverified;
  re-capture if the implementation depends on it.
- E16's “same default legend index”: contradicted by the screenshots and the fresh
  recapture.
- E3's cited evidence ID: wrong; use a corrected 37039 analysis ID.
- Exact initial 300-bar count and 2.3 s delay: not independently counted; treat
  as a capture-timing detail, not a protocol fact.

### Accepted only as inference

- HA study evaluation on HA bars in the embeddable Charting Library. The native
  site’s bar-set resolve, the study reloads, and the Pine/help-center synthetic
  semantics support it, but the embeddable library’s exact study-input path was
  not executed. Keep the document’s “medium/derived” label.

## 10. Verdict and handoff

**Verdict: PASS (final).** The initial review's conditions are met in the updated
`T01-data.md`; see “Final Gate A re-check” above. The core behavior model is
supported:

- chart styles are bar-set studies, including HA as `BarSetHeikenAshi`;
- `studySource` is ignored by the study evaluation path but drives view sampling,
  so evaluation and sampling must be aligned;
- the legend currently reads source bars;
- the feed contract, merge rules, no-data handling, and reconnect ownership match
  the public docs;
- the Atlas gap map points at real code, and the five critical current behaviors
  are confirmed.

**T01 may proceed to implementation.** The remaining items are non-blocking
clarifications: make `windowRevision` orderable or explicitly use `requestId` /
`sourceRevision` for ordering, and remove the E15 “whole-window re-send is a
contract requirement” phrase. The HA/legend view changes are required coordinated
changes with T04/T08/T09/T00, not reasons to reject the model.

### Repro commands used by this review

```bash
# Hashes
cd .parity-evidence/reference-platform/2026-10-24/js
shasum -a 256 main_chart.567b79df292f502504e5.js \
  chart-renderer.76c284d6bf44b2659fc0.js \
  studies.6e4807d695c2b31d2cde.js \
  symbol-search-dialog.21a0ccb655a64fe228a0.js \
  change-interval-dialog.a7e8001bd2a231dd0cd3.js \
  37039.38ff228cdb38623088b8.js

# E2 reproduction (REA)
# input_path: .parity-evidence/reference-platform/2026-10-24
# format: directory
# source_paths: the five paths in §2.2, in that order
# result: ev_3ec9bdb7…c80c; 338 modules; 135,077 AST nodes

# E3 reproduction (REA)
# source_paths: ["js/37039.38ff228cdb38623088b8.js"]
# result: ev_ef51cd3f…b843; 34 modules; 16,417 AST nodes

# E3 cited evidence mismatch
# ev_0ae94d3f…798b -> parent ev_7ae1b2ad…6279
# parent source_paths: ["js/69484.b6c9bd37cc8df209e33d.js"]

# Live re-capture
node .parity-evidence/review/recapture-t01.mjs
cat .parity-evidence/review/recapture-t01.json
```

### Review-session evidence IDs

| Purpose | Evidence ID |
| --- | --- |
| E2 five-bundle graph | `ev_3ec9bdb7c21423a290663931d8fc860e7072825d2be0288f9e640fddf3f9c80c` |
| E2 parent | `ev_de1f0dedbcd1d8e249fe70db37dcaa86a0f4767092be51572262adff4ce614c5` |
| 37039 chart-style map | `ev_ef51cd3fc960589853451bce466dd5faf1f52ff17ddf7dd8580a270e1911b843` |
| 37039 parent | `ev_b08747de9e166a4d8b044d504a5712efa0bdce17cb3b97a62305fd642e8c2546` |
| 12432 BarSet literals | `ev_053d1684fa762260916f81d11791516a1fbabb49f6d04e503123ceb5fe92fd7f` |
| 12432 parent | `ev_440ec91f4427e37b7a8816bf48a95b61f3b274f0681086bfefceb1e597c83c1f` |
| Analyst E2 view (wrong level to cite alone) | `ev_2817dc5257b967a0387f650c00f005fcfdefc27aa0e4ea181bb66286fbd3c16a` |
| Analyst E3 view (points at 69484) | `ev_0ae94d3f1103038f51da0c773f94f48666e5a7e6b789ab94c8f308313eed798b` |
| Analyst E3 view parent (69484) | `ev_7ae1b2adb5fea04172dab3bafd2f4f790027974f4e3e2b453091fadb312e6279` |
| Analyst E2 view parent (five bundles) | `ev_ad5e3c8ee535220ad8f2bfedc05e849096474ff36107871258777c6340a10277` |
