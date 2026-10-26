# T05 — Analysis Gate A Review

**Verdict: CONDITIONAL PASS (narrow) — P0-1/P0-3/P0-4/P0-5/P0-6 verified; P0-2 is partially verified with residual P0-2b (AVWAP viewport key plus the profile append/replace matrix). Static work may start except the cache/viewport-dependent slice; live study value/default parity remains BLOCKED.**
**Track:** T05 — Study runtime and values  
**Artifact reviewed:** `packages/charts/docs/parity/T05-studies.md`  
**Artifact SHA-256:** `9519d12e08417cce4fe7bfc099a8c33c3bfc5722e228d5e540185d1f767c3c10` (1,457 lines; prior reviewed version `c2860f98…a44154`, 1,233 lines)  
**Execution board SHA-256:** `e6887e512409f39e87db26c65ea44fb4f788386089b8cda3d73f9ebcf9b0593f`  
**T01 dossier SHA-256:** `a53d75cb75de9a1dd6f5de7afc384bbf5e7295ba8415223c009b955d81e4de78`  
**Source baseline:** dossier pins `0392189`; current HEAD is `5e086f9`. The study/engine/render/alert files are byte-identical between the two; `src/chart.ts` is not (+454/−24). The dossier now pins its G-row citations and carries a HEAD rebase table. The shared worktree additionally contains concurrent T02 scale edits (see §0.1).  
**Reviewer:** independent verifier, fresh context  
**Date:** 2026-10-24 (second P0 re-check)  
**Review mode:** read-only. No source, test, config, app, or analysis edit. The only durable write is this review. Temporary probes and command output are under `.parity-evidence/t05-review/` (git-ignored).

> **Scope note.** The dossier's `ev_…` IDs come from the analyst's earlier session. Per
> execution-board rule 3 they were **not** dereferenced with `inspect_analysis_view` or
> `get_evidence_bundle`. The REA IDs in §1 are this review's own passes, run sequentially,
> one at a time, each with `analysis_timeout_ms: 60000`. No bundle code was executed.
> The raw capture root is mutable: a concurrent T09 capture wrote files into it during this
> review, so the root digest changed between calls. Per-bundle SHA-256 remained constant and
> is the authoritative identity.

---

## 0. Decision summary

| Gate question | Result |
| --- | --- |
| Did the required focused REA passes complete? | **Yes** — six of six, no hang, no timeout, no retry. |
| Do the pinned bundles and `network.json` agree? | **Yes** — all eight §2.1 hashes match local bytes and `network.json`. |
| Are the dossier's REA statistics reproducible? | **Yes in the corrected artifact** — the prior version's “712 module nodes” was wrong; E2 now adopts the reproduced **81 modules / 53,821 AST / 521 findings**, and the other five bundles match exactly. |
| Is the reference platform output taxonomy / display-bitmask model supported? | **Yes** — enum values, `isNonVisualPlot`, `isPlotWithTechnicalValues`, `isBarColorerPlot`, `isAlertConditionPlot`, `hideWhenPlotsHidden`, `_skippedTitleInputs` all resolve to the quoted code. |
| Are all 41 Atlas studies present with the claimed IDs/inputs/plots/pane/scale/warm-up/alertability? | **Yes** — 41/41 exactly once; all rows reproduced by a local probe. |
| Are the specific HMA/Ichimoku/StochRSI claims correct? | **Yes** — first finite HMA 22, Ichimoku Span B 77, StochRSI %K 14. |
| Are the Atlas units/scale/runtime/profile/alert defects real? | **Yes** — reproduced from source and numeric probe. |
| Is the live study matrix sufficient? | **No** — no study was added in T05's retained page; no settings, legend values, pane values, or alert dialog. A separate T09 capture has one RSI add, but it is not T05 evidence and is not a five-study value matrix. |
| Did the P0 re-check pass? | **5 of 6 fully; P0-2 partial** — the revision split is present, but residual P0-2b remains (AVWAP still carries the visible range; profile append/replace matrix says “Tail”). |
| Can implementation start? | **Yes, except the cache/viewport-dependent slice.** Static descriptor/taxonomy, source/display, units/scale, profile, render-item, and alert-policy work may start; the cache/viewport-dependent slice waits for P0-2b. Live parity and reference-default changes remain blocked. |

**Verdict rationale.** The dossier's core static model is sound and unusually well
grounded: the reference platform side is confirmed from the pinned bytes, and the Atlas side is
confirmed both by source reading and by an independent numeric probe that reproduces the
dossier's warm-up and range table. The blocks are not “the model is wrong.” They are:

1. the execution-board live item (“spot-check at least 5 studies against reference platform
   values”) is unmet, so no live-parity claim can pass;
2. the proposed cache/revision design still contains one AVWAP contradiction:
   `viewportRevision` includes the live visible range for `"anchor"` (P0-2b); the
   alert-range policy itself is corrected;
3. the earlier three gap-map citation errors and the `STD;Volume` mapping are corrected in
   the second pass;
4. the premature ADX output is now classified as a P0 math defect (G41), not a warm-up
   footnote.

None of these invalidates the static study contract. A conditional pass is the correct gate:
authorize the non-live model/runtime work, require the corrections, and keep live values,
live defaults, and live alert policy explicitly out of scope until a real matrix exists.

**Second-pass update.** The updated artifact clears the citations/mapping, ADX,
live-block, and baseline/HEAD items (P0-1, P0-3, P0-4, P0-5, P0-6). One P0-2
contradiction remains: the AVWAP revision formula still includes the live visible range.
See §0.1.

### 0.1 Post-P0 re-check (second pass, 2026-10-24)

**Scope.** Re-read the updated dossier (`9519d12e…`, 1,457 lines) and re-checked only
P0-1…P0-6, the corrected citations, the 41-row table, table well-formedness, and the
docs-only/source claim. **No new REA call was made**; the six focused passes in §1 remain
the evidence. No source, test, config, or analysis file was edited by this review.

| P0 | Requirement | Updated artifact evidence | Result |
| --- | --- | --- | --- |
| P0-1 | Live five-study matrix missing; T09 excluded; live value/default/alert parity blocked | Header block; §2.3; E8/E8b; §6.3; U1 | **Verified.** Wording is unambiguous: T09 is not T05 evidence, and no default/parity claim is authorized. |
| P0-2 | `dataRevision`/`viewportRevision`/`styleRevision`/`calcRevision`/`renderRevision` split; style-only no recompute; viewport studies recompute; W18 | §5.1.2 formula and rules; §5.1.3; §5.1.4; §5.1.7 | **Partially verified — P0-2b remains.** The split, style-only rule, and visible-range rule are present. But `viewportRevision = H(visibleRangeInStudySpace, …)` is included in `calcRevision` for every non-`none` study, including `"anchor"`. AVWAP therefore still recomputes on every pan if the formula is implemented literally, contradicting §5.1.2 prose (“panning does not change the anchor”), §5.1.3, §5.1.4, and the §5.1.7 row “Pan/zoom, avwap \| None”. The verifier checklist also repeats the broad “viewport-dependent studies recompute on pan,” and the matrix still says “Tail for all visible studies” on append/replace even though §5.1.4 says a visible-window aggregate has no meaningful tail. Fix: for `"anchor"`, use only `resolvedAnchorId` in `viewportRevision` (or omit `viewportRevision` and put the anchor ID directly in `calcRevision`); reword the checklist to “visible-range studies recompute on pan; AVWAP recomputes only on anchor change”; and make the append/replace rows say “full aggregate recompute” for `visible-range` profiles. |
| P0-3 | Stable alert context; AVWAP stable anchor; profiles no alertable plots; G38 corrected | §3.5 policy; G38; §5.1.7 alert row; §5.3.1 alerts | **Verified at policy level.** G38 now says full history for scalar studies, stable anchor for AVWAP, no live viewport, no profile operands. §3.5 correctly narrows the current operand risk to AVWAP and states VPVR/VPFR/SVP have zero plots. The P0-2b cache formula must be fixed so the alert/cache reuse path cannot inherit a viewport-derived key. |
| P0-4 | ADX Wilder seed; flat-series fixture | §2.5 ADX defect; §3.8.7; G41; §5.3.1; §5.3.5 | **Verified for the analysis round.** G41 declares null through 26, seed at 27 = mean(DX[14..27]), Wilder after 27; the code's single-DX-at-14 behavior is explicitly a defect, not a target. The ADX fixture and the flat-series/zero-denominator policy matrix are present. The RSI/Stochastic policy remains intentionally unresolved and live-blocked; no formula may be frozen until it is chosen. |
| P0-5 | G16/G39/G14 pointers; `STD;Volume`; 81 modules | G16 `study-definitions.ts:128-149`; G39 `study-renderer.ts:1282-1327`; G14 baseline `1738-1746` / HEAD `2001-2008`; §3.8.3 volume row; E2 | **Verified.** The three pointers are corrected, `volume` is “chart series/indicator; no mapped `STD;` ID in captured map,” and E2 reports 81 modules / 53,821 AST / 521 findings. Remaining `STD;Volume` mentions are explicit absence/qualification statements. |
| P0-6 | Baseline/HEAD rebase for `chart.ts` | §2.1 revision-pin table; G12–G14/G39/E17/E19 | **Verified for `0392189` vs `5e086f9`.** Seven symbols are tabulated, including `_sourceBars`, `_evaluateStudies`, `_updateScales`, `getStudyAlertDescriptor`, `getStudyPriceLabels`, `pushBar`, and the HEAD-only metadata `warmup` copy. The table is against HEAD, not the dirty worktree; the doc correctly says to re-run locators at the implementation tree. |

**41 rows and tables.** Parsed §3.8: **41 unique IDs**, no missing or extra registry ID;
every table block has a consistent pipe count. The table still lists all 41 studies exactly
once. ✓

**Source scope.** `git status` shows the T05 dossier and this review as the T05 artifacts,
plus `M docs/parity/README.md` and concurrent **T02** work:
`M packages/charts/src/chart.ts`, `M src/core/pane-layout.ts`, `M src/core/scale.ts`, and
`M packages/charts/tests/unit/scale.test.ts`. The diffs are scale-margin/`scaleSeriesOnly`
work (`setPriceRangeWithHeightMargins`, height margins) and its scale test, not `study-*`
changes; no `study-*` or `render/study-*` source/test file is modified. I therefore
**cannot certify the whole worktree is docs-only**, but **no T05-owned source/test/config/app
change is present**; the only source/test diffs are the T02 scale work above. The T05 dossier's
§6.2 statement is true for its own round and explicitly acknowledges parallel-track work in
§2.1. A globally clean tree is a T02/workspace condition, not a T05 P0 failure.

**Static authorization.** T05 may start non-live descriptor/taxonomy, source/display,
units/scale, profile, render-item, and alert-policy work. The cache/viewport-dependent slice
(G08–G14, G20, and G38's cache reuse) must wait for P0-2b. Formula freeze (flat-series/ADX
expected values) waits for the live/policy decisions.

**Live block.** Unchanged: no five-study matrix; no live value/default/legend/pane/alert
parity; T09 excluded.

**Re-check verdict.** **CONDITIONAL PASS (narrow)**, not a clean PASS: five of six P0 areas
are fully verified, and P0-2 has one residual set of contradictions (AVWAP still carries the
live visible range; the append/replace matrix still says “Tail for all visible studies”).
If the owner treats P0-2 as an all-or-nothing precondition, this is a FAIL until P0-2b lands;
otherwise static work may start outside the cache/viewport-dependent slice.

---

## 1. REA verification record

### 1.1 Calls

All calls used the same root:
`/Users/farmaan/Public/Code/terminal-charts/.parity-evidence/reference-platform/2026-10-24`,
`format: "directory"`, `detail: "summary"`, `integrity_policy` default (`fail`), and
`analysis_timeout_ms: 60000`. `source_paths` are relative to that root.

| # | `source_paths` | `max_semantic_nodes` | Summary Evidence | Parent Evidence | Modules | AST nodes | Findings | Coverage | Result |
| --- | --- | ---: | --- | --- | ---: | ---: | ---: | --- | --- |
| 1 | `js/studies.6e4807d695c2b31d2cde.js` | 60,000 | `ev_accd88a881135a5e7fce314f87078e1f36bdaaaba2f78b5aef230ed19098ecf7` | `ev_d05e5a8a86ae576853364e895168bb0631592dcad29d45f735a6499df65381a3` | **81** | 53,821 | 521 | 751/1204 | completed; no timeout |
| 2 | `js/59000.b41d687c9d2c6a87c495.js` | 60,000 | `ev_c0d602b14bd551933e12438f932275ab18711e573a4f292456f33c8b73fbc77a` | `ev_1e918dae615ebe664bb42c4f8a4d030aa01d35d03b6a47b172ff2fbf4f45f75a` | 25 | 47,670 | 248 | 620/1059 | completed; no timeout |
| 3 | `js/46014.0643dcf4a37ade3d3c27.js` | 40,000 | `ev_e567f5788af30ff1d2627469651fe72ca7c5465819cc8eea1f9cfe477a732bd9` | `ev_0e78548854388c1854b1f72b2237350f5fb077394ed8d0b6d96889acb53d90c4` | 11 | 13,196 | 65 | 447/878 | completed; no timeout |
| 4 | `js/study-pane-views.e7d85f26dc39cebc7346.js` | 60,000 | `ev_f80ec5870f4961241701f7ee798537687de3f2da567f00f69e9b1f9d0ee752b5` | `ev_4798d6ec65fdc46ffc127956ed2292ea6e3a7ea33fbdb4713f8b6ce88b1c7bf4` | 39 | 35,841 | 284 | 512/943 | completed; no timeout |
| 5 | `js/tpo-study.9db25e45fde52b0894c1.js` | 20,000 | `ev_bcc24cdd143355913ec22574c10b91bd16c92d2077cb0f1e4c5415f40b6e22d7` | `ev_dfc895608046fb0907aea79ed5ea9c67ac2f65bd6451bfd8d52ed551528b4499` | 7 | 4,360 | 59 | 455/886 | completed; no timeout |
| 6 | `js/volume-footprint-study.0f6414246ce97456dcf3.js` | 20,000 | `ev_aa53147040000f7bd4c7d6da877ab0a62c937045d4b8cb1466694d59bcd8cada` | `ev_2aeffd793e89fb6091e4ec721bf4f1bf8d7e2a48fac4747618f75d82282d2c90` | 4 | 4,572 | 41 | 444/875 | completed; no timeout |

Every call reported `parse_failures: 0`, `invalid_utf8_files: 0`, and `relevant_files: 417`.
The six selected files are the exact files named in the review brief. All six responses
were `complete-within-view` with `exhausted: true`; none needed paging.

**Timeout result.** No call approached the 90-second gate; each returned under its 60-second
`analysis_timeout_ms`. No retry, interruption, or fallback was needed. The analyst's earlier
REA block is therefore cleared.

### 1.2 Bundle identity

`shasum -a 256` over all eight §2.1 bundles (including the two support bundles `2408` and
`22240`, read statically) matches `network.json` byte-for-byte. The six required
bundles:

| Bundle | Bytes | SHA-256 | Match |
| --- | ---: | --- | --- |
| `studies.6e4807d695c2b31d2cde.js` | 213,162 | `28667ffb…de4de1acd99` | yes |
| `59000.b41d687c9d2c6a87c495.js` | 177,990 | `805ff089…f35b029e` | yes |
| `46014.0643dcf4a37ade3d3c27.js` | 52,146 | `24ebf31f…3fbf09c` | yes |
| `study-pane-views.e7d85f26dc39cebc7346.js` | 109,836 | `9bacb54b…907a581` | yes |
| `tpo-study.9db25e45fde52b0894c1.js` | 18,417 | `113c9b04…3f0a359` | yes |
| `volume-footprint-study.0f6414246ce97456dcf3.js` | 16,221 | `d06d04e3…c1b2127` | yes |

### 1.3 Root digest and reproducibility notes

The dossier records capture-root digest `ba1ba1cf9492b1678b7fcc72a48811c2e6f30494e3c806d96667024d0a07ae3f`.
This review observed two different root digests for the same path:

- `61e6641f46e0d9892781426144f4fb6566c8238a3d76c3abc558ac7bbcfb7b71` on calls 1–2;
- `320ebdd2317011189446719745b60ae6a7723a7c557255962aa5678addfd4f72` on calls 3–6.

`.parity-evidence/reference-platform/2026-10-24/t09-live/MANIFEST.txt` and `study3tabs.txt` were
written at 19:10 local, in the same window; the root digest changed between calls 2 and 3,
consistent with those writes. The capture root is therefore mutable and its digest is not a
durable cross-time identity. The dossier already says this (“directory digest
is a capture-session identity; per-bundle SHA-256 values are authoritative”), and the
per-bundle hashes did remain constant. No claim in this review depends on the root digest.

The prior version's `studies` REA statistic was the one non-reproducible evidence number: it
said “712 module nodes … summary coverage 712/1104.” The second pass withdraws that figure
and adopts this review's **81 modules**, 53,821 AST nodes, 521 findings, coverage 751/1204
(E2). 712 is not a module count for this 213 KB bundle; it may have been a retained
semantic-node count from a different budget. The corrected artifact now uses the reproduced
number.

The same snapshot difference explains the dossier's “366 inventoried files were unselected”
(E2): the current root has 417 relevant files (416 unselected), because `t02-live/` and
`t09-live/` were added after the dossier's pass. That count is time-dependent, not a defect.

---

## 2. Claims confirmed

The following are confirmed by this review, with the evidence type noted. “Confirmed” means
the quoted behavior is present in the pinned bytes or in Atlas source; it does not upgrade a
reference platform inference into a runtime observation.

### 2.1 Study lifecycle and metadata

**C1. Metainfo is requested at runtime, not shipped as a complete table.** `46014:480`
`requestMetaInfo()` awaits `this._chartApi.requestMetadata()` and takes
`e.params[1].metainfo.slice()` at `46014:648-680`. The legacy-ID → Pine map is present
(`studies:76347` `pineIdForJavaId`), including `BB@reference-basicstudies → STD;Bollinger_Bands`
(`studies:76733/76759`), `CMF@reference-basicstudies → STD;Chaikin_Money_Flow`
(`studies:76940/76967`), and `VWAP@reference-basicstudies → STD;VWAP` (`studies:79187/79210`).
Confirmed E9/E10.

**C2. The client receives incremental plot rows plus a separate non-series payload.**
`59000:123790` asserts `data.params.nonseries`; `59000:124087` defines
`_onDataUpdated(e,t,s,i)`; `59000:124442` passes `firstUpdatedTimePointIndex`;
`59000:124588` fires `{type:"partial",startIndex,endIndex}` or `{type:"full"}`. Confirmed
E12. `22240:672644` calls `recalculatePane` after the update. The server-side calculation
itself remains an inference, correctly labelled as such by the dossier; no WebSocket frame
capture exists.

**C3. Completion waits for pending updates.** `2408:4368` contains
`StudyMiniChartPlot._onStudyStatusChanged`: on `StudyStatusType.Completed` it awaits
`pendingUpdatesReady().then(...)` before `_onDataCompleted()`. Confirmed E12.

**C4. Error/status lifecycle exists.** `59000:123529` handles `study_loading`,
`study_error`, `study_completed`, and `data_update`; `_onStudyError` is present at
`59000:123547`. `StudyStatusType` is `Undefined/Loading/Completed/Error` at `2408` module
`174774` (the dossier's list omits `Undefined`; minor).

**C5. Alert identity is collected from study dependencies.** `59000:89685`
`stateForAlert()` and `59000:89870` `idForAlert` call `_collectDepsForAlert()` and build the
alert object from `studyDependencies` and `inputsForAlert`. `alertCreationAvailable` is
subscribed at `59000:161716` and unsubscribed at `59000:83361`. Confirmed E14.

### 2.2 Output taxonomy and hidden/structural outputs

**C6. The display-target bitmask is exactly as described.** At `2408:22174`:
`None=0`, `Pane=1`, `DataWindow=2`, `PriceScale=4`, `StatusLine=8`, `PineScreener=16`,
`All=4294967295`. Confirmed E11.

**C7. The non-visual classification is exactly as described.**

- `isNonVisualPlot` (`2408:23637`) = colorer, text_colorer, bar_colorer, data, dataoffset,
  ohlc_colorer, wick_colorer, border_colorer, up_colorer, down_colorer, alertcondition.
  It deliberately does **not** include `bg_colorer`.
- `isPlotWithTechnicalValues` (`2408:23545`) = the non-visual set plus `bg_colorer`.
- `isPlotSupportDisplay` (`2408:23293`) = line, shapes, chars, arrows.
- `isAlertConditionPlot` (`2408:23247`) = `type === "alertcondition"`.
- `isBarColorerPlot` (`59000:91036`) is separate; `_onDataUpdated` invalidates the main
  series bar-style cache on a bar colorer (`59000:124087`).

Confirmed E11/E13. The plot-type string set includes line, colorer, bar_colorer, bg_colorer,
text_colorer, ohlc_colorer, wick_colorer, border_colorer, up_colorer, down_colorer, shapes,
chars, arrows, data, dataoffset, ohlc_open/high/low/close, and alertcondition. The dossier's
§3.3 list is a correct summary, not an exhaustive enumeration (histogram/columns/cross/area
are in the adjacent numeric style enum).

**C8. Input-hiding and title-skipping are real.**

- `59000:161716` builds hide-match groups from `hideWhenPlotsHidden` plot IDs.
- `59000:124961` passes `skippedInputs: this._skippedTitleInputs()` into title inputs.
- `59000:131610` defines `_skippedTitleInputs()` as
  `_hideMatches.filter(e => e.plotIds.every(e => _getPlotDisplayValue(e) === StudyPlotDisplayTarget.None)).map(e => e.id)`.

Confirmed E13. This is the exact “all plots display=None ⇒ remove the input from the title”
semantics the dossier describes.

**C9. The floating-tooltip value provider gates on `StatusLine` or `Pane`.** At
`59000:13291`, `StudyChartFloatingTooltipValuesProvider.getValues` keeps a value only when
`this._study.isPlotVisibleAt(e.id, StatusLine) || isPlotVisibleAt(e.id, Pane)`. The legend
provider at `59000:27941` uses `StatusLine` only. Confirmed, with a wording caveat (W12).

**C10. Price-label text uses `shortDescription` or `shortDescription:plotTitle`.**
`59000:97504-97731` `priceLabelText` returns `shortDescription` for the single-simple-plot
case, otherwise for a price study with a distinct plot title returns
`shortDescription + ":" + title`. Confirmed E14. The per-plot `PriceScale` gate itself is not
quoted at a locator; the dossier's statement about it is an inference (W13).

### 2.3 Units, formatting, legend

**C11. Reference platform separates study/plot format from value domain.** `59000:131332` calls
`studyFormatter(metaInfo.format, priceScale, symbolInfo, precision, false)`; per-plot
`ohlcPlots`/`styles` choose their own formatter. Confirmed E14. The exact chart-level
`showStudyValues`/`showLegendValues` gates are not quoted, but the per-plot display gate is.

**C12. Atlas formats by `StudyScale`, not by study/plot domain.** Verified in source:
`formatStudyValue` (`study-types.ts:592-611`); `studyLegendRows` uses `plot.format` for the
row (`study-legend.ts:88-92`); `studyPriceLabels` uses `plot.format` too
(`study-renderer.ts:1317`); the pane axis uses `StudyScale`. The numeric probe prints MACD
as `%`, CMF as `%`, BBP/BBW as `%`, and Bases as `0.00%` (W7/W10).

**C13. Atlas legend keeps hidden plots and only exposes a primary value or POC.**
`study-legend.ts:79-96` maps every declared plot with `visible: style.visible !== false`; it
does not omit hidden plots. The row value is `primary?.value ?? profileValue ?? "—"`, where
`profileValue` is `POC <price>`. No VAH/VAL/developing rows. Confirmed. The source comment
also says hidden studies stay in the list, which is a slightly stronger behavior than the
dossier mentions.

### 2.4 Source/display, runtime, worker

**C14. Atlas evaluates studies against raw source bars and ignores `studySource`.**
`_sourceBars()` returns `this.replay ? this.replay.bars : this.store.bars` (HEAD
`chart.ts:1518-1520`; baseline `:1312`). `_evaluateStudies` always sets
`bars: this._sourceBars()` and passes display-index `visible` (baseline `chart.ts:1493-1499`;
HEAD `:1699-1705`). `chart-types.ts:581` returns HA as
`createPreparedSeries(toHeikinAshi(bars))` with the default `"source"`; Renko/line-break/
Kagi/P&F pass `"display"` (`:561-579`). `studyIndexAt` is identity for display studies and
maps through `sourceIndex` for source studies (`:192-196`). Confirmed E17.

**C15. Every study is recomputed on every store revision, viewport change, or config
change.** `_evaluateStudies` keys on symbol, timeframe, `store.revision`, replay cursor,
`visible.from/to`, and every instance's inputs/styles/pane/scale
(baseline `chart.ts:1473-1483`; HEAD `:1679-1690`). It calls
`studyEngine.evaluate(this.studyInstances, context)`, which maps **all** instances through
`evaluateOne` (`study-engine.ts:38-40`). `pushBar` calls `_evaluateStudies()` on every tick
(baseline `:3891-3899`; HEAD `:4303-4311`), and `upsertLast` increments `revision`
(`data.ts:601-613`). `_updateScales` calls `_evaluateStudies()` when any of
`vpvr/vpfr/svp/avwap` exists (baseline `:1738-1746`; HEAD `:2001-2008`). Confirmed E19.
There is no per-study cache and no dirty set.

**C16. The worker seam is real but unused and incomplete.** `StudyWorkerClient`
(`study-engine.ts:217-284`) is constructed only in tests, never by `chart.ts`. The request
copies `[...context.bars]`, has no revision/stale-response field, no timeout, no
cancellation, and `dispose()` clears pending callbacks without resolving them.
`NativeStudyRuntime.execute` checks `signal?.aborted` only before calculation
(`study-definitions.ts:977-979`). `normalizeResult` slices to `bars.length` but does not pad
short arrays or map non-finite values (`study-engine.ts:121-150`). `StudyGraph` is inert:
no definition declares `requires`, and nothing in `src/` constructs `StudyGraph`.
Confirmed E20.

### 2.5 Formulas, warm-ups, profiles, alerts

**C17. The specific warm-up claims reproduce exactly.** Independent probe (400 × NVDA
`1D`, default inputs, `StudyEngine.evaluateOne`, visible `0..399`):

| Study | Declared | First finite | Dossier claim | Result |
| --- | ---: | --- | --- | --- |
| `hma` 20 | 20 | **22** | 20/22 | confirmed |
| `ichimoku` | 52 | tenkan 8, kijun 25, Span A 51, **Span B 77** | 52 / 8,25,51,77 | confirmed |
| `stochrsi` 14/14/3 | 28 | **%K 14**, %D 16 | 28 / 14,16 | confirmed |
| `dmi` 14 | 27 | plus/minus/ADX all 14 | 27 / 14 | confirmed (but see W15) |
| `macd` 12/26/9 | 35 | line 25, signal 33, histogram 33 | 35 / 25,33,33 | confirmed |
| `stochastic` 14/3 | 14 | K 13, D 15 | 14 / 13,15 | confirmed |
| `tsi` 25/13 | 38 | 37 | 38 / 37 | confirmed |
| `crsi` | 100 | 100 | 100/100 | confirmed |
| `psar` 2/20 | 2 | 0 | 2 / 0 | confirmed |
| `vwap` | 1 | 0 | 1 / 0 | confirmed |
| `supertrend` 10/3 | 10 | line 9, direction 0 | 10 / 9,0 | confirmed |
| `bases` 20/2% | 20 | 19 | 20 / 19 | confirmed |

The dossier's §2.5 value ranges also reproduce to rounding: WPR
−99.90…−0.06; TSI −51.24…43.24; CCI −291.11…228.43; OBV −1.152B…1.172B; CHO
−99.3M…88.2M; BBP −27.21…118.79; BBW 7.71…38.19; CMF −0.392…0.326; MACD
−3.44…3.69; Bases 0…0; Supertrend direction 0…1.

**C18. The WPR/TSI/CCI/OBV/CHO clipping and MACD/CMF/BBP/BBW/Bases unit defects are real.**
`createStudyScale` (`study-renderer.ts:155-204`) maps `bounded` to `setPriceRange(0,100)`,
`volume` to `setPriceRange(0, max(values))`, and `percent` to a percent label. The probe's
formatted extremes are `-99.9`, `-51.2`, `-291.1` for the bounded studies; `-1.15B` and
`-99.32M` for the signed volume studies; and `-3.44%`, `-0.39%`, `-27.21%`, `7.71%`,
`0.00%` for the mislabelled percent studies. Confirmed E18.

**C19. Structural outputs are first-class plots and enter both scale and alerts.**
`studyPlotContributesToScale` excludes only `bgcolor`/`barcolor`
(`study-types.ts:568-571`); `studyPlotIsAlertable` excludes marker/chars/bg/bar/candle/ohlc
but allows `columns` (`:573-588`). The probe shows `supertrend.direction` and `bases.base`
are columns with `alertable: true` and `contributes: true`. `getStudyAlertDescriptor`
(baseline `chart.ts:1028-1049`; HEAD `:1234-1255`) filters only by
`studyPlotIsAlertable`; it does not filter hidden plots, study visibility, or display
targets. `createStudyPlotOperand` stores `studyType/studyName/studyId/plotId/inputs/
inputsHash` but not chart type, source mode, session, timeframe, prepared revision, or
descriptor version (`study-alert.ts:36-51`). Confirmed E13/E18.

**C20. The alert resolver is a full recompute over `0..last`, not the chart's resolved
range.** `study-alert.ts:100` sets `visible = {from: 0, to: bars.length - 1}`; the resolver
calls `definition.calculate(...)` directly (`:101-131`) and has no chart/cache/revision
context. For AVWAP this changes the anchor from the chart's `visible.from` to bar 0.
Confirmed. The broader statement that VPVR/VPFR/SVP alerts are affected is weakened: those
definitions have zero plots, so they cannot currently become alert operands (W8).

**C21. The profile model is as described.** `volumeProfile`
(`study-math.ts:614-659`) bins by `(h+l+c)/3`, assigns each bar's full volume to one bin,
uses a fixed 70 % value area, and includes a bin only while
`accumulated <= total * 0.7` — so the crossing bin is excluded and the realized value area is
below 70 %. POC is the highest-volume bin center; the stable sort preserves the lower price
on a tie. The probe confirms: controlled distribution → included fraction 48.3 % of total;
tie fixture → POC 12.5 (lower of the two equal bins). Confirmed E15/G17.

**C22. Profiles are visually price panes but declared separate volume panes.**
`vpvr/vpfr/svp` are `pane:"separate", scale:"volume"` (`study-definitions.ts:503-553`);
`createStudyScale` special-cases `profile && plots.length === 0` and sets the price range from
bin prices (`study-renderer.ts:168-173`); `drawProfile` draws bins at
`Math.max(40, plotRight * 0.22)` and a dashed POC only (`:306-334`). No VAH/VAL, shading,
developing values, placement/width, row size, session split, or TPO/footprint. Confirmed
E15/G17/G36. `drawProfile`'s “22 %” is 22 % of the `plotRight` coordinate, not of the pane
width (W11); the substantive claim stands.

**C23. The formula implementations match the dossier's descriptions.** Checked directly:
`wma/vwma/dema/tema/hma/alma`, `keltner`, `macd`, `stochastic`, `cci`, `adx`,
`onBalanceVolume`, `chaikinMoneyFlow`, `chaikinOscillator`, `rateOfChange`, `tsi`,
`williamsR`, `compositeRsi`, `volumeWeightedAveragePrice`, `superTrend`, `parabolicSar`,
`volumeProfile`, `baseSeries`, and the composed definitions (`gmma`, `ichimoku`, `pivots`,
`orb`, `levels`, `vwap`, `avwap`, `vpvr`, `vpfr`, `svp`, `highlow52`). The dossier's formula
source key is accurate except for the `stochasticOf` file (W3). Highlights:
`hma` is
`wma(2*wma(half) - wma(full), round(sqrt(p)))`, hence first 22; `ichimoku` calls
`shiftForward(..., base)` and truncates at the array end, so no future projection and no
chikou; `pivots` computes only the last bar's previous-session P/R1/R2/S1/S2; `levels` scans
all history every evaluation; `orb` resets on `dayKey`; `highlow52` is a rolling 252-bar
high/low; `bases` tests `(highest(close)-lowest(close))/|close| <= tol` (close-series
extremes, not bar high/low — W16); `vwap` ignores its `source` input and uses
`(h+l+c)/3` with anchor 0 (W17).

**C24. Atlas test coverage is as described.** `studies.test.ts` checks the 41-count,
unique IDs, defaults, evaluation without throwing, and a few formulas (SMA/20, etc.).
`study-math.test.ts` checks representative windows but no warm-up table, gaps, zero
division, or unit formatting. `study-outputs.test.ts` checks output policy/plot types.
`study-alert.test.ts` checks input hashing, unknown plots, and alert type filtering, but not
viewport/AVWAP or structural policy. No test asserts `studySource` evaluation, first-finite
tables, worker cancellation/stale responses, or incremental parity. Confirmed E21, with one
omission: `study-config.test.ts` exists and is not listed (not a behavior defect; see P1-5).

**C25. No Atlas `alertcondition`, `data`, `dataoffset`, palette colorer, per-plot display
target, `hideWhenPlotsHidden`, descriptor version, or preset study alert conditions exist.**
Source search is empty for those concepts. `StudyPlotType` has visual types plus
`bgcolor`/`barcolor`; `StudyPlotSchema` has `visible` only via instance overrides; no
`alertable`/`display`/`version`. Confirmed G01/G02/G03.

**C26. The reference platform profile/TPO/footprint property surfaces are present.** Confirmed from
the pinned bytes: `studies:150117` `graphics.horizlines`, `studies:152047`
`developingPoc`/`developingVA`, `studies:152146` `valueAreaColorUp/Down`/`histogramBox`;
`tpo:408/420/435` `extendPOC`/`extendTpoVah`/`extendTpoVal`, `tpo:929` `blockSize`,
`tpo:9983` `ticksPerRow`, `tpo:4096` `initialBalanceHigh`, plus `singleprints` and
poor-high/low properties; `volume-footprint:8443` `maxDelta`, `:8606` `sessionCVD`, `:8691`
`pocPrice`, `:7783` buy/sell volume percentages, and `openInterest`/`highLowRange`
properties. Confirmed E15. The Atlas 41 do not include TPO or Volume Footprint; these are
reference platform chart-style/study surfaces, correctly treated by the dossier as profile-model
evidence, not as Atlas parity rows.

---

## 3. Claims rejected or weakened

| ID | Dossier location | Issue | Severity | Required correction |
| --- | --- | --- | --- | --- |
| W1 | §2.2 E2 (prior version) | The prior version's “712 module nodes” was not reproducible. The focused pass has **81 modules**, 53,821 AST nodes, 521 findings, coverage 751/1204. 712 could be a retained-node count under another budget, but it is not a module count and the paired 712/1104 coverage is not reproduced. **Second pass:** corrected; E2 now reports the 81-module pass. | evidence metadata | Report the reproduced numbers, or label 712 as “retained nodes under budget X” with the actual module count. |
| W2 | §2.1 root digest (prior version) | The prior version's `ba1ba1cf…` was not reproducible. The capture root changed during this review (T09 wrote files at 19:10 local); observed root digests were `61e6641f…` and `320ebdd2…`. **Second pass:** the updated doc labels it a point-in-time capture-session value. | reproducibility | Keep per-bundle SHA-256 as the identity; label the root digest as a point-in-time session value, not a durable artifact hash. |
| W3 | G16 (line 812) | `stochasticOf` is in `src/core/study-definitions.ts:128-149`, **not** `src/core/study-math.ts:128-149`. `study-math.ts:128` is inside `alma`. **Second pass:** G16 points here. | P0 pointer | Retarget G16 to `study-definitions.ts:128-149` (or move the helper into `study-math.ts` as part of the fix and say so). |
| W4 | G39 (line 840) | `studyPriceLabels` is `src/render/study-renderer.ts:1282-1327`, **not** `src/chart.ts:1282-1327`. `chart.ts:1282` is timeline projection at baseline; the chart getter is `getStudyPriceLabels` (baseline `:3658`, HEAD `:3948`). **Second pass:** G39 points here. | P0 pointer | Retarget G39 to `study-renderer.ts:1282-1327` and cite `chart.ts:getStudyPriceLabels` for the public getter. |
| W5 | G14 (line 805) | `_updateScales` is `chart.ts:1738-1746` at the dossier's pinned baseline `0392189`, not `2001-2009`. `2001-2009` matches current HEAD `5e086f9`. G12/G13 use baseline lines, so the dossier mixes revisions. **Second pass:** G14 is pinned to baseline `1738-1746` with HEAD `2001-2008`, and a revision-pin table is added. | P0 pointer | Pin one revision for all `chart.ts` citations. If implementation is at HEAD, rebase G12/G13/G39 too; if at baseline, fix G14. |
| W6 | §3.9 item 1 / G05 | “No code reads `StudyDefinition.warmup`” is true for the evaluation path at baseline, but at current HEAD the public study metadata copies `warmup` into the descriptor (`chart.ts:4148`). The runtime still does not enforce it. | wording | Say “no evaluation/validation path consumes `warmup`; it is only surfaced in public metadata at HEAD.” |
| W7 | G02 (line 788) | “No … per-plot format policy” is wrong as written: `StudyPlotSchema.format` exists (`study-types.ts:146`) and is used by the legend and price labels. The actual gap is that the pane axis/paint use `StudyScale`, there is no ratio/flag domain, and per-plot format is not enforced by the scale. | P1 content | Reword G02/G04: presence vs enforcement, and add `ratio`/`flag` domains. |
| W8 | §3.5 / G38 | “VPVR/VPFR/SVP/AVWAP therefore produce alert values from a different range” overstates today's operands. VPVR/VPFR/SVP have **zero plots**, so they cannot become plot-alert operands at all. Only AVWAP has an alertable line, and its anchor changes from `visible.from` to bar 0 in the resolver. | P1 scope | Narrow the claim to AVWAP; state that profiles are non-alertable because they have no plots, not because their range differs. |
| W9 | §3.6 (lines 538-539) | “Every pan/zoom recomputes every study” is too broad. Pan calls `_evaluateStudies` only through `_updateScales`, and `_updateScales` gates on the presence of a viewport study (`vpvr/vpfr/svp/avwap`). With one present, pan/zoom does trigger a full recompute of **all** studies; without one, pan does not recompute. | P1 wording | State the conditional: “with any viewport-dependent study present, every pan/zoom triggers a full recompute of all studies; the key includes `visible.from/to`.” |
| W10 | §3.4 / G39 | “Only the legend uses `plot.format`” is wrong: `studyPriceLabels` also uses it (`study-renderer.ts:1317`). The pane axis is the part that ignores it. | P2 wording | Say “legend and price labels use `plot.format`; the pane axis uses `StudyScale`.” |
| W11 | §3.7 / G36 | `drawProfile` width is `Math.max(40, state.layout.plotRight * 0.22)`, i.e. 22 % of the right-edge coordinate, not 22 % of the pane/plot width. | P2 wording | Correct the geometry description. |
| W12 | §3.3 (lines 390-393) | The dossier conflates legend and floating tooltip: `StudyChartFloatingTooltipValuesProvider` accepts `StatusLine` **or** `Pane`; the reference legend provider at `59000:27941` accepts `StatusLine` only. | P1 wording | Split “legend/status” into the two providers. |
| W13 | §3.3 price labels | The per-plot `isPlotVisibleAt(plotName, PriceScale)` gate is stated as observed, but the only quoted locator (`59000:97731`) builds the label text. The `PriceScale` gate is plausible but not directly evidenced at a locator. | P1 epistemic | Mark the per-plot `PriceScale` gate “inferred” or add the exact price-axis-view locator. |
| W14 | §3.3 / `22240:602216` | The code filters `!isPlotWithTechnicalValues && isPlotVisibleAt(Pane)` on a price-overlay/force-overlay candidate path. That supports the Pane/technical-values filter, but the “crosshair magnet” attribution is not demonstrated by this locator. | P2 epistemic | Cite it as “price-overlay candidate filter”; if magnet is claimed, add a magnet-path locator. |
| W15 | §3.8.7 `dmi` note (line 747) | The dossier records “first finite ADX is 14” but frames 27 as merely “conservative.” The code emits a **single DX** as ADX at index 14 (`dxCount === 1 → adxOut[i] = dx`) and only averages over subsequent bars. That is not a standard Wilder ADX before the smoothing window fills. This is a behavioral defect, not just a warm-up declaration. **Second pass:** G41 added; §2.5/§3.8.7 now call it a defect and target standard Wilder first ADX 27. | **P0 math** | Add a gap row: first ADX must be after `period` DX values (or explicitly document the single-DX seed if the product chooses it); add a fixture asserting the first valid ADX and the seed value. |
| W16 | §3.8.5 `bases` (line 709) | `baseSeries` looks at the highest/lowest **close** over the lookback, not bar high/low. The formula `(high−low)/abs(close)` is ambiguous and can be implemented as bar-range compression by mistake. | P1 formula | State “highest/lowest close over the lookback” explicitly. |
| W17 | §3.8.3 `vwap` (line 674) | The dossier says the `source` input is ignored, which is true, but does not state that the current math uses `hlc3` typical price. An implementer fixing the ignored input could wire `close` and change values. | P1 formula | Add: “Atlas currently uses `(h+l+c)/3` regardless of the `source` input; reference's default source is hlc3.” |
| W18 | §5.1.2–§5.1.3, §5.1.7 | The revision/cache design is internally inconsistent: `studyRevision` includes `canonical(instance.plots)` (style/display), yet the text says style-only changes must not change the calculation revision; §5.1.3 says a `visible` change **reuses** the result, while §5.1.4 and the invalidation matrix say viewport studies **recompute** on viewport change. Implemented literally, either plot colors invalidate calculations or VPVR/VPFR/SVP/AVWAP never update on pan. **Second pass:** the split is now present, but `viewportRevision` still includes `visibleRangeInStudySpace` for `"anchor"`, so AVWAP still recomputes on pan; residual **P0-2b**. | **P0 design** | Define `calcRevision` (prepared revision, descriptor version, inputs; no style/display), `renderRevision` (style/display/theme/viewport/layout/DPR), and a per-study `viewportDependency` flag whose resolved range is part of the calc key. Reconcile §5.1.3 with §5.1.4/§5.1.7. |
| W19 | §3.2 target `StudyContext` (lines 307-313) | The snippet omits `symbol`, `timeframe`, `session`, and `inputs`, yet `pivots` and `orb` depend on `session`, and every study needs inputs. If T00 implements the snippet literally, session studies break. | P1 design | Show the complete context or label the snippet “additions only.” |
| W20 | §3.5 / G38 | G38 says “pass chart source/visible” to the alert resolver. That would make AVWAP alerts pan-dependent again, contradicting the stable-anchor requirement in G20 and the viewport-independent policy the track is trying to establish. **Second pass:** G38 is corrected to full history for scalar studies + stable anchor for AVWAP + no live viewport; the remaining cache-formula issue is P0-2b. | **P0 design** | Alerts must use a stable study evaluation context: a fixed anchor identity for AVWAP, a defined full-history range for scalar studies, and no profile operands. Do not pass the live viewport into alert evaluation. |
| W21 | §3.8.3 `volume` (line 673) | reference counterpart `STD;Volume` is not in the captured legacy→Pine map (`STD;Volume` and `Volume@reference-basicstudies` are both absent). Volume is a chart series/indicator, not a mapped standard study. **Second pass:** the volume row is qualified; remaining mentions are explicit absence statements. | P1 mapping | Remove the specific `STD;Volume` ID or mark it “no mapped standard study; volume is a series.” |
| W22 | §3.8.5 `bases` / G26 | `bases` is a close-series compression flag on a percent scale; the dossier's “0…0” fixture is one sample. The gap is correctly identified, but the table's “high−low” wording is imprecise (W16). | P2 wording | See W16. |

**Net effect.** No core behavioral model is rejected. The rejected/weakened items are
citation, wording, scope, and design consistency. **Second pass:** the citation, `STD;Volume`,
ADX, live-block, and baseline/HEAD items are corrected; W20's alert policy is corrected. The
only remaining P0 design item is W18/P0-2b (AVWAP still carries the live visible range in
`viewportRevision`, and the append/replace matrix still says “Tail for all visible studies”),
so the cache/viewport-dependent slice remains blocked until P0-2b is fixed.

---

## 4. 41-study spot-check

### 4.1 Method

A read-only esbuild+Node probe imported the actual `src/core` modules, built
`generateDailyBars("NVDA", 400)`, `1D`, `SESSION_INFO`, visible `0..399`, default inputs, and
ran `StudyEngine.evaluateOne` for every definition. It recorded each study's ID, pane,
scale, warm-up, inputs/defaults, plot types, first finite index, min/max, scale contribution,
alertability, and formatted extremes. Commands are in Appendix A. This independently
reproduces the dossier's §2.5 and §3.8 numbers; it is not a reference platform comparison.

The registry and the dossier table both contain **41 unique IDs, with no missing or extra
row**. The table below is machine-generated from the probe. “First” is the first finite
index per plot; `profile`/`levels` mean the study emits a structured result, not an aligned
plot array.

### 4.2 Matrix

| ID | Pane/scale | Warm-up decl / first | Plots | Alert | Dossier row |
| --- | --- | --- | --- | --- | --- |
| `sma` | main/price | 20 / sma:19 | line | Y | ✓ |
| `ema` | main/price | 20 / ema:19 | line | Y | ✓ |
| `wma` | main/price | 20 / wma:19 | line | Y | ✓ |
| `vwma` | main/price | 20 / vwma:19 | line | Y | ✓ |
| `dema` | main/price | 40 / dema:38 | line | Y | ✓ |
| `tema` | main/price | 60 / tema:57 | line | Y | ✓ |
| `hma` | main/price | 20 / **hma:22** | line | Y | ✓ |
| `alma` | main/price | 9 / alma:8 | line | Y | ✓ |
| `gmma` | main/price | 72 / ema12:11, 24:23, 36:35, 48:47, 60:59, 72:71 | 6× line | Y (6) | ✓ |
| `bollinger` | main/price | 20 / upper:19, middle:19, lower:19 | 3× line + fill | Y | ✓ |
| `bbw` | separate/percent | 20 / bbw:19 | line | Y | ✓ |
| `bbp` | separate/percent | 20 / bbp:19 | line | Y | ✓ |
| `keltner` | main/price | 20 / upper:19, middle:19, lower:19 | 3× line + fill | Y | ✓ |
| `supertrend` | main/price | 10 / line:9, direction:0 | line + columns | Y* | ✓ |
| `psar` | main/price | 2 / psar:0 | line | Y | ✓ |
| `volume` | main/volume | 0 / volume:0 | columns | Y | ✓ (reference ID W21) |
| `vwap` | main/price | 1 / vwap:0 | line | Y | ✓ (W17) |
| `avwap` | main/price | 1 / avwap:0 | line | Y | ✓ |
| `vpvr` | separate/volume | 1 / profile | profile | N | ✓ |
| `vpfr` | separate/volume | 1 / profile | profile | N | ✓ |
| `svp` | separate/volume | 1 / profile | profile | N | ✓ |
| `highlow52` | main/price | 252 / high:251, low:251 | 2× line | Y | ✓ |
| `levels` | main/price | 1 / levels | 5 levels | N | ✓ |
| `obv` | separate/volume | 1 / obv:0 | line | Y* | ✓ |
| `cmf` | separate/percent | 20 / cmf:19 | histogram | Y | ✓ |
| `cho` | separate/volume | 10 / cho:9 | line | Y* | ✓ |
| `ichimoku` | main/price | 52 / tenkan:8, kijun:25, spanA:51, **spanB:77** | 4× line + fill | Y | ✓ |
| `pivots` | main/price | 1 / levels | 5 levels | N | ✓ |
| `orb` | main/price | 3 / high:0, low:0 | 2× line | Y | ✓ |
| `bases` | separate/percent | 20 / base:19 | columns | Y* | ✓ |
| `rsi` | separate/bounded | 14 / rsi:14 | line | Y | ✓ |
| `macd` | separate/percent | 35 / macd:25, signal:33, histogram:33 | 2× line + histogram | Y | ✓ |
| `stochastic` | separate/bounded | 14 / k:13, d:15 | 2× line | Y | ✓ |
| `stochrsi` | separate/bounded | 28 / **k:14**, d:16 | 2× line | Y | ✓ |
| `cci` | separate/bounded | 20 / cci:19 | line | Y* | ✓ |
| `atr` | separate/price | 14 / atr:13 | line | Y | ✓ |
| `dmi` | separate/bounded | 27 / plus:14, minus:14, **adx:14** | 3× line | Y | ✓ (W15) |
| `tsi` | separate/bounded | 38 / tsi:37 | line | Y* | ✓ |
| `roc` | separate/percent | 12 / roc:12 | histogram | Y | ✓ |
| `crsi` | separate/bounded | 100 / crsi:100 | line | Y | ✓ |
| `wpr` | separate/bounded | 14 / wpr:13 | line | Y* | ✓ |

`Y*` follows the dossier's convention: mechanically alertable but structural/unit/scale
risk. All 41 IDs, panes, scales, plot types, input defaults (where the dossier lists them),
and warm-up declarations match. The only row-level defects are the reference counterpart for
`volume` (W21) and the under-described `dmi`/ADX behavior (W15). The `bases` formula is
correctly identified as a 0/1 flag, but its “high−low” wording is imprecise (W16).

### 4.3 Family notes

- **Moving averages:** all defaults 20 except ALMA 9. HMA's declared 20 is below the first
  finite 22; DEMA/TEMA declare 2×/3× length and first appear at 2(L−1)/3(L−1). GMMA is six
  EMAs (12…72), not reference's twelve (3…60). These match the dossier.
- **Volatility/bands:** Bollinger/Keltner are 3-line + fill; BBW/BBP are ×100 and `%`;
  Supertrend mixes a price line with an alertable 0/1 column; PSAR is a connected line in
  Atlas (reference uses dots). All match.
- **Volume:** Volume is a 0..max column study; VWAP is an all-history hlc3 cumulative series
  with an ignored `source` input; AVWAP anchors at `visible.from`; OBV/CHO are signed but
  volume-scaled; CMF is a ratio on a percent scale. All match.
- **Profiles:** the three profile studies share one implementation and differ only in range;
  none is session-aware; the profile axis is price but the declaration/legend scale is
  volume. All match.
- **Breadth/session:** 52W is a 252-bar rolling high/low; levels is a five-line all-history
  overlay; pivots is last-bar-only previous-session P/R1/R2/S1/S2; ORB resets on day keys;
  Bases is a 20-bar close-compression flag on a percent scale. All match.
- **Momentum/trend:** Ichimoku has no chikou and truncates forward spans; RSI/Stochastic/
  StochRSI/DMI/TSI/CRSI/WPR all match the declared warm-ups; StochRSI's %K at 14 is
  premature because `stochasticOf` ignores null RSI values. All match.

---

## 5. Atlas gap-map spot-check

I checked all 40 gap rows by symbol search against the source. **37 citations resolve to
the named symbol/function at the stated line (or within three lines). Three do not:** G14,
G16, G39. In addition, G02's “no per-plot format policy” is a content error, and G38's
“pass chart source/visible” is the wrong alert design. The table below lists the
spot-checked rows that matter for the gate.

| Gap | Cited location | Check | Result |
| --- | --- | --- | --- |
| G01 | `study-types.ts:23-45` | `StudyPlotType` has visual + `bgcolor`/`barcolor`; no `alertcondition`/`data`/`dataoffset`/colorers. | ✓ |
| G02 | `study-types.ts:99-148` | No `display`/`alertable`/`version`/`isPriceStudy`; **but `format` exists at `:146` and is used by legend/labels.** | ⚠ W7 |
| G03 | `study-types.ts:568-584` | `studyPlotContributesToScale` excludes only bg/bar; `studyPlotIsAlertable` allows columns. | ✓ |
| G04 | `study-types.ts:593-611` | `formatStudyValue` switches on `StudyScale`; percent/bounded/volume/precision rules as described. | ✓ |
| G05 | `study-types.ts:380-385` | `warmup` is declared but no evaluation path consumes it (metadata exposure at HEAD only). | ✓ / wording W6 |
| G06 | `study-types.ts:632-718` | `effectiveStudyConfig` is study-level; pane/scale warnings; no per-plot display target. | ✓ |
| G07 | `study-types.ts:757-775` | Runtime input has bars/visible/inputs; no revision/source mode/changed range. | ✓ |
| G08 | `study-engine.ts:38-99` | Sequential `evaluate` over all instances; `evaluateOne`; no cache. | ✓ |
| G09 | `study-engine.ts:121-150` | `normalizeResult` slices, no padding, no `na`/NaN policy. | ✓ |
| G10 | `study-engine.ts:153-184` | `StudyGraph.order` exists; no `requires` in definitions; unused by chart. | ✓ |
| G11 | `study-engine.ts:217-284` | Unused worker; full bar copy; no cancel/timeout/revision/transfer; `dispose` leaks pending. | ✓ |
| G12 | `chart.ts:1473-1503` (baseline) | Key includes visible; all studies; `_sourceBars()`; hidden studies evaluated. | ✓ at baseline/HEAD behavior |
| G13 | `chart.ts:3891-3899` (baseline) | `pushBar` → `upsertLast` → `_evaluateStudies`; full recompute. | ✓ |
| G14 | `chart.ts:2001-2009` | `_updateScales` is baseline `:1738-1746`; HEAD `:2001-2008`. Behavior “viewport study → `_evaluateStudies`” is correct. | ⚠ W5 |
| G15 | `chart-types.ts:132,192-196,581` | HA defaults to `"source"`; sequence styles use `"display"`; `studyIndexAt` mapping. | ✓ |
| G16 | `study-math.ts:128-149` | `stochasticOf` is **not** in `study-math.ts`; it is `study-definitions.ts:128-149`. | ✗ W3 |
| G17 | `study-math.ts:614-659` | 70 % `<=` rule excludes the crossing bin; no row size/VA config/session. | ✓ |
| G18 | `study-math.ts:510-523` | Anchor index only; no session/bands/source. | ✓ |
| G19 | `study-definitions.ts:466-478` | VWAP ignores `source`, anchor 0, hlc3 math. | ✓ / W17 |
| G20 | `study-definitions.ts:480-500` | AVWAP anchor = `visible.from` or 0. | ✓ |
| G25 | `study-definitions.ts:420-433` | Direction columns on a main price pane; alertable; included in scale. **Main-axis contamination is more severe than P1.** | ⚠ severity |
| G26 | `study-definitions.ts:739-756` | Bases is a 0/1 column on a percent scale. | ✓ |
| G27 | `study-definitions.ts:773-790` | MACD plots have no format override; scale is percent. | ✓ |
| G28 | `study-definitions.ts:617-629` | CMF histogram on percent. | ✓ |
| G29 | `study-definitions.ts:353-401` | BBW/BBP ×100 on percent. | ✓ |
| G30 | `study-definitions.ts:605-643` | OBV/CHO volume-scaled; negative values clipped. | ✓ |
| G31 | `study-definitions.ts:824-927` | CCI/TSI/WPR bounded 0..100; domains as described. | ✓ |
| G34 | `study-renderer.ts:1115-1265` | `drawStudy` computes geometry inline; synthetic OHLC path at `:782-808`. | ✓ |
| G35 | `study-hit-test.ts:95-256` | Hit-test recomputes scale/band/plot geometry independently. | ✓ |
| G36 | `study-renderer.ts:306-334` | Bins + dashed POC; no VAH/VAL/developing/VA shading; width is 22 % of `plotRight` (W11). | ✓ / W11 |
| G37 | `study-legend.ts:48-135` | Lists hidden plots; primary value/POC only. | ✓ |
| G38 | `study-alert.ts:65-144` | Full recompute at `0..last`; no chart context; `studyPlotIsAlertable` only. G38's proposed “pass visible” is wrong for AVWAP. | ⚠ W8/W20 |
| G39 | `chart.ts:1282-1327` | `studyPriceLabels` is `study-renderer.ts:1282-1327`; chart getter is `getStudyPriceLabels`. | ✗ W4 |
| G40 | `study-scale.ts:65-81` | `applyStudyScaleRange` is defined but unused; duplicate scale logic. | ✓ |

**Gap-map verdict.** The map is usable and mostly precise. The three citation errors would
send an implementer to the wrong file/revision, so they must be corrected before the map is
used as a work list. The more important content issues are G02 (format exists), G25
(severity), and G38 (alert viewport policy).

---

## 6. Live-evidence sufficiency

### 6.1 What T05 retained

T05's own live evidence is the root capture `page.html`, `page.png`, `page.txt` plus the
analyst's earlier browser evidence IDs (E8). The retained page corroborates the basic live
observation:

- `page.html` contains `aria-label="Chart for BATS:AAPL, 1 day"` and the title
  `AAPL 347.73 ▼ −0.14%`; the “Candles” and “1 day” controls and
  “Indicators, metrics, and strategies” are present.
- `page.txt` lists AAPL, 347.73, −0.50 (−0.14 %), volume 39.53 M.
- The legend contains the main-series item and no populated study rows; there are no study settings or study values.
- The dossier's “Got it!” onboarding modal is not present in the retained HTML; it may have
  been a transient pre-capture state. This is immaterial to the study gate.

The dossier's E8 browser evidence IDs (`ev_75f2…`, `ev_be2b…`, `ev_26f7…`) are from the
analyst's earlier session; they were not dereferenced here under rule 3. The static page
corroborates the symbol/timeframe/price, not the study matrix.

### 6.2 What is missing

The dossier is correct that it has:

- no study add completion;
- no study settings/inputs dialog;
- no legend values;
- no pane/scale values;
- no alert dialog/condition list;
- no reference platform numerical comparison for any Atlas study.

The execution board's T05 verifier item — “Live spot-check at least 5 studies against
reference platform values” — is therefore **unmet**. This is not a paperwork gap: every row in
§3.8 that depends on a reference platform default rather than an Atlas source is marked `M`/`L` for
that reason, and the dossier is explicit about it.

A separate T09 capture now exists in the same root (`t09-live/`): it includes `19-after-add-rsi.png`,
study settings dialogs (`06/07-study-settings*`, `study3tabs.txt`), legend/pane captures
(`03/05/20/30`), and an alert dialog (`24-alert-dialog.png`). It shows one study (RSI) added
and the settings tabs (Inputs/Style/Visibility), plus a “Vol” settings dialog. It is **not**
T05 evidence, does not cover five studies, does not include a value comparison against
Atlas, and was produced under T09's scope. It can reduce future live work, but it cannot be
used to claim T05 live parity.

### 6.3 Decision

**Blocking for live parity; not blocking for the static model/runtime.** The Atlas defects
that T05 asks to fix are proven from Atlas source and an independent probe; the reference platform
**client** runtime contract is proven from the pinned bytes (server-side calculation remains
an explicit inference). Waiting for a full live matrix before writing the
descriptor/cache/render-item/scale/profile code would not change those facts.
But no one may claim “study values match reference platform,” change Atlas defaults to reference defaults,
or close the T05 gate until the five-study matrix exists. This is the conditional-pass
boundary: static work proceeds, live claims do not.

---

## 7. Required fixes before implementation

### P0 — must land before the affected code

**P0-1. Fix the work-list pointers.**
Retarget G16 to `study-definitions.ts:128-149`; G39 to
`study-renderer.ts:1282-1327`; G14 to the chosen `chart.ts` revision. Remove or qualify
`STD;Volume`. Without this, three implementation tasks point at the wrong file and the
`volume` reference mapping is unsupported.

**P0-2. Reconcile the revision/cache design (W18).**
Split calculation and presentation revisions. `calcRevision` should contain the prepared
revision, descriptor version, and canonical inputs, but **not** `instance.plots` style/display
overrides. `renderRevision` should contain style/display, theme, layout, DPR, and the
viewport. Viewport-dependent studies need a per-study `viewportDependency` plus a resolved
range/anchor in the calc key; they must not be covered by the blanket “visible change reuses
result” rule. Reconcile §5.1.2, §5.1.3, §5.1.4, and the §5.1.7 matrix. Complete the
`StudyContext` snippet with `symbol`, `timeframe`, `session`, and `inputs` (W19).

**P0-3. Reconcile the alert policy (W8/W20).**
Do not pass the live viewport into alert evaluation. Define a stable evaluation context:
full history for scalar studies; a stable anchor identity for AVWAP (G20); no profile
operands until a profile plot model exists. Keep the structural/hidden rejection and the
chart-type/source-mode/revision identity in the operand. Correct the claim that VPVR/VPFR/
SVP currently produce alert values — they have no plots.

**P0-4. Add the ADX defect and the flat-series policy (W15).**
Add a gap row for the single-DX seed at index 14 and choose the intended first-valid ADX
(standard Wilder smoothing after `period` DX values, or an explicitly documented seed).
Add fixtures for the first valid ADX and the flat-series cases (RSI 50 vs 100/`na`;
Stochastic 50 vs `na`; zero range; zero volume; zero denominator). Otherwise a “warm-up
fix” can leave the DMI/RSI/Stochastic values wrong.

**P0-5. Elevate the Supertrend structural-scale defect.**
`supertrend.direction` is a 0/1 column on a main price pane and
`collectStudyScaleValues` includes it, so the main price axis includes 0. The dossier's G25
is P1; this is a visible correctness bug in every Supertrend chart. Make the exclusion part
of the first structural-output change, before the broader render-item work.

**P0-6. Keep live parity and defaults blocked.**
Do not change Atlas defaults (SMA 9 etc.), claim reference formula parity, or claim live legend/
pane/alert behavior until the five-study matrix exists. Record the T09 capture as a separate
non-substitute.

### P1 — should land with the design work

- **P1-1.** State that Atlas VWAP uses `hlc3` today; when fixing the ignored `source` input,
  preserve the reference default source or make the change explicit (W17).
- **P1-2.** Correct the `bases` wording to “highest/lowest close over the lookback” (W16).
- **P1-3.** Fix E2's module count and the root-digest reproducibility note (W1/W2).
- **P1-4.** Split legend vs floating-tooltip gating (W12); mark the per-plot `PriceScale`
  label gate and the magnet attribution as inferred unless a locator is added (W13/W14);
  correct “only the legend uses `plot.format`” (W10).
- **P1-5.** Add `study-config.test.ts` to the test inventory (see C24); keep the proposed
  warm-up/unit/gap/worker fixtures.
- **P1-6.** Rebase all `chart.ts` citations to the implementation revision (HEAD `5e086f9`
  is +454/−24 from `0392189`); do not mix baseline and HEAD line numbers.

### P2 — cleanup

- Correct the 22 % profile-width wording (W11).
- Note the `StudyStatusType.Undefined` value if the status enum is described.
- Clarify that `drawProfile` right-aligns to `plotRight` and uses `Math.max(40, …)`.

---

## 8. Residual unknowns

| Unknown | Why it matters | Next probe |
| --- | --- | --- |
| reference study formulas are server-side Pine `STD;` studies, not shipped | The exact smoothing/`na`/seed behavior of the reference server version is not proven by the client | Compare live values on a pinned fixture; record site/version/date |
| reference default inputs | Atlas defaults differ (SMA 20 vs reference 9); changing them blindly is a product change | Fetch the help page per study; capture the settings dialog for the five-study matrix |
| reference flat-series behavior (RSI/Stochastic/WPR/CCI/BB/CMF) | Atlas returns 50/`null`/skips; reference may return `na` or a different value; fixtures depend on it | Add flat/zero-range/zero-volume symbols and read the legend |
| reference hidden/structural alert policy | Atlas currently allows `direction`/`base`; reference may not | Open Create Alert on a study with hidden and visible plots; read the condition list |
| reference autoscale hidden-plot policy | The dossier's scale exclusion is inferred from taxonomy; a wrong rule could hide legitimate levels | Add a multi-plot study with one hidden plot; compare the pane range |
| reference profile value-area/POC tie/row size | Atlas uses `<=70 %` excluding the crossing bin and typical-price bins; reference may differ | Add VPVR/SVP; read POC/VAH/VAL and the settings |
| reference server incremental protocol (`data_update`, `nonseries`, `lastBar`, firstUpdated) | The client contract is proven; the server's actual changed-range semantics are not | Capture WebSocket frames while appending/replacing a bar |
| reference study source on HA/Renko live values | Atlas uses raw source; the dossier relies on T01's live HA/Renko legend evidence, not a study-value comparison | Add SMA to HA and Renko; compare the study values to display closes |
| reference `STD;Volume` / volume-as-series | The captured map has no `STD;Volume`; the dossier's row is unsupported | Live-add volume; inspect its settings/identity; or remove the ID |
| reference ADX seed/warm-up | Atlas emits a single DX as ADX at 14; reference's built-in DMI may differ | Add DMI; read the first non-empty ADX and the settings |
| reference drawdown `studySource` | T01 says drawdown is Atlas-only/source-domain; forcing display could flatten price studies onto a percent axis | Decide with T01/T02; keep `"source"` until proven otherwise |
| Worker timing/parity, tail correctness, visual/DPR goldens | No implementation exists; the budgets are targets, not measurements | Benchmark full vs tail; compare native/worker arrays at `1e-9`/`1e-6`; add DPR goldens |
| Profile session/TPO/footprint semantics in Atlas | Atlas has no session profile or TPO/footprint study; reference evidence is for future scope | Product decision; do not add scope silently |

---

## 9. Gate decision

**Gate A static model: PASS WITH CORRECTIONS.** The reference platform output taxonomy, display
bitmask, hidden/structural helpers, metainfo/STD mapping, incremental client contract, and
the Atlas 41-study registry/defects are confirmed. The core model is not speculative.
P0-1/P0-3/P0-4/P0-5/P0-6 are verified; P0-2 has residual P0-2b (AVWAP viewport key;
profile append/replace matrix).

**Gate A live parity: BLOCKED.** No five-study live value/settings/legend/pane/alert matrix
exists. The dossier's own checklist says this is a blocker, and the execution board requires
it. The separate T09 capture is not a substitute.

**Overall verdict: CONDITIONAL PASS (narrow).** T05 may proceed with non-live study
descriptor/taxonomy, source/display, units/scale, profile, render-item, and alert-policy
work. The cache/viewport-dependent slice waits for P0-2b. It may not claim live parity, change Atlas
defaults to unverified reference defaults, or close the track until the live matrix exists.

**Conditions of the pass:**

1. Fix P0-2b: the `"anchor"` branch of `viewportRevision` must use only the stable anchor
   ID, not the live visible range; reword the verifier checklist accordingly; make the
   append/replace rows a full aggregate recompute for `visible-range` profiles.
2. The first implementation slice is the source/display + descriptor/taxonomy + scale policy,
   not formula tweaks, per the dossier's own sequencing.
3. Every numerical fixture is checked against the probe table and the chosen flat-series
   policy; formula freeze waits for that policy.
4. The live matrix is added as a separate, explicit gate; it is not inferred from T09.
5. Re-run the `chart.ts` locators against the actual implementation tree; the shared worktree
   now has concurrent T02 scale edits, so the HEAD table alone is not sufficient.

---

## Appendix A — Reproduction commands

```bash
# Bundle identity (all eight §2.1 bundles, including the 2408/22240 support bundles)
cd /Users/farmaan/Public/Code/terminal-charts/.parity-evidence/reference-platform/2026-10-24/js
shasum -a 256 studies.6e4807d695c2b31d2cde.js 59000.b41d687c9d2c6a87c495.js \
  46014.0643dcf4a37ade3d3c27.js study-pane-views.e7d85f26dc39cebc7346.js \
  tpo-study.9db25e45fde52b0894c1.js volume-footprint-study.0f6414246ce97456dcf3.js \
  2408.b75edb218414c974fc5d.js 22240.69a6062e1d9b14715f04.js

# 41-study matrix and warm-up/range probe (temporary, git-ignored)
cd /Users/farmaan/Public/Code/terminal-charts
./packages/charts/node_modules/.bin/esbuild \
  .parity-evidence/t05-review/probe.ts --bundle --platform=node --format=esm \
  --outfile=.parity-evidence/t05-review/probe.mjs
node .parity-evidence/t05-review/probe.mjs > .parity-evidence/t05-review/probe.json

# Profile distribution / value-area / AVWAP / VPVR probe
./packages/charts/node_modules/.bin/esbuild \
  .parity-evidence/t05-review/profile.ts --bundle --platform=node --format=esm \
  --outfile=.parity-evidence/t05-review/profile.mjs
node .parity-evidence/t05-review/profile.mjs

# Static locator checks
python3 .parity-evidence/t05-review/offsets.py

# Existing test sanity (read-only; no source changes)
cd packages/charts
./node_modules/.bin/vitest run tests/unit/study-config.test.ts
```

REA calls were made through the Code Mode `tools.rea.analyze_javascript_application`
executor with the parameters in §1.1; they cannot be replayed from a shell without the REA
MCP server.

## Appendix B — Final report

- **Verdict:** **CONDITIONAL PASS (narrow)**. P0-1/P0-3/P0-4/P0-5/P0-6 verified;
  P0-2 partially verified with residual P0-2b (AVWAP viewport key; profile append/replace
  matrix). Static study model/runtime work is authorized outside the cache/viewport-dependent
  slice; live study value/default/alert parity remains BLOCKED.
- **P0 corrections verified:** live block/T09 exclusion (P0-1); revision split present but
  AVWAP still carries the visible range in `viewportRevision` (P0-2, partial); alert policy
  corrected to stable anchor/full history/no profile operands (P0-3); ADX standard-Wilder
  target + fixtures (P0-4); G16/G39/G14 pointers, `STD;Volume` qualification, 81-module
  evidence (P0-5); baseline/HEAD rebase table (P0-6). 41/41 rows and all table blocks remain
  well-formed.
- **REA IDs:** `ev_accd88…98ecf7` (studies), `ev_c0d602…bc77a` (59000),
  `ev_e567f5…32bd9` (46014), `ev_f80ec5…752b5` (study-pane-views),
  `ev_bcc24c…e22d7` (tpo), `ev_aa5314…8cada` (volume-footprint). All completed under the
  60 s analysis timeout; no new REA was run for this re-check.
- **Remaining blockers:** (1) **P0-2b** — remove `visibleRangeInStudySpace` from the
  `"anchor"` branch of `viewportRevision`, correct the checklist, and make the append/replace
  rows a full aggregate recompute for `visible-range` profiles; (2) live five-study
  matrix missing; (3) flat-series/zero-denominator and ADX-vs-reference policy remains live-blocked;
  (4) the shared worktree has concurrent T02 scale source/test edits, so re-run `chart.ts`
  locators at the implementation tree; T05 itself added no source/test/config/app change.
- **May T05 static work start?** Yes, for non-live descriptor/taxonomy, source/display,
  units/scale, profile, render-item, and alert-policy work. No for the cache/viewport-dependent slice
  until P0-2b; no for live value/default/legend/pane/alert parity or reference-default changes
  until the five-study matrix exists.
