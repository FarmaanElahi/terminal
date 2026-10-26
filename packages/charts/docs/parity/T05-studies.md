# T05 — Study runtime and values

**Status:** conditional Gate A PASS; P0-2b applied; T05a, cache/viewport/profile, worker protocol, chart worker wiring, browser worker runtime, plot/background/level/profile/band/fill/static-band/legacy-marker/synthetic/drawing/table render items, label/table semantic fields, merged table spans, plot item cache, and windowed native incremental tail implemented; T05b recursive/worker tail and tooltip interaction parity pending
**Owner:** research sub-agent  
**Verifier:** independent Gate A review (`docs/parity/reviews/T05-analysis.md`); re-check pending  
**Roadmap:** `docs/18-production-grade-roadmap.md` (F4, P4 studies)  
**Execution board:** `docs/19-reference-platform-parity-execution.md` (T05)  
**Source baseline:** `0392189` for all `chart.ts` G-row citations. Current HEAD is `5e086f9`; only `src/chart.ts` differs (+454/−24). See the revision pin in §2.1.  
**Correction round:** 2026-10-24; applies Gate A review W1–W22 and P0-1–P0-6, then T05a static implementation.  
**Date:** 2026-10-24  
**Constraint:** T05a static implementation only. No `src/chart.ts`, `src/render/*`, demo UI, `apps/web`, T12 visual harness, T02 scale-file, T09/T10 doc, or commit changes. `study-*` core files and targeted tests only.

> **Live parity is BLOCKED.** The required five-study live matrix (settings,
> legend values, pane/scale, alert conditions) does not exist for T05. The live
> page load in §2.3 proves only that the public chart loaded; it is not a study
> matrix. The separate T09 capture (`t09-live/`, one RSI add) is **not T05
> evidence**, does not cover five studies, and is **not a substitute**. No Atlas
> default may be changed to a reference platform default, and no live value/default/
> legend/pane/alert parity may be claimed, until that matrix exists. Static
> descriptor/taxonomy, source/display, runtime/cache/tail, worker, units/scale,
> profile, render-item, and alert-policy work are authorized after these P0
> corrections.

**P0 correction status**

| P0 | Correction | Where applied | Status |
| --- | --- | --- | --- |
| P0-1 | Live five-study matrix missing; live value/default/alert parity blocked; T09 not a substitute | header block; §2.3; §6.3; §7 U1 | applied |
| P0-2 | Split `dataRevision`, `viewportRevision`, `styleRevision`, `calcRevision`, `renderRevision`; style-only no recompute; visible-range studies recompute on pan; AVWAP only on anchor change (W18/P0-2b) | §5.1.2–§5.1.7; G12–G14 | applied |
| P0-3 | Stable alert context; AVWAP stable anchor; profiles have no alertable plots; no live viewport (W8/W20) | §3.5; G38; §5.1.7 | applied |
| P0-4 | ADX single-DX seed defect + standard Wilder first-valid 27; flat-series policy (W15) | §2.5; §3.8.7; G41; §5.3.1; §5.3.5 | applied |
| P0-5 | G16/G39/G14 pointers; `STD;Volume` removed/qualified; 81-module evidence (W1–W5, W21) | §2.1; §2.2 E2; G14/G16/G39; §3.8.3 | applied |
| P0-6 | Pin baseline `0392189` for G rows; HEAD `5e086f9` rebase table (W5/W19) | §2.1 revision pin | applied |

## 1. Scope and questions

### In scope

- The 41 Atlas studies: formula, warm-up, null/`na` behavior, inputs/defaults, plot
  types, pane/scale, units, legend values, and alertability.
- Reference platform's distinction between the chart's **source series** and its
  **display series**, and what studies evaluate against.
- How reference platform excludes hidden/structural outputs from scale, legend, price
  labels, crosshair, and alerts.
- The incremental-tail model and the worker/service boundary.
- The target `StudyRuntime` / per-study cache / shared render-item model for Atlas.
- Exact Atlas gaps with file/function locations and a numeric fixture plan.

### Out of scope

- Implementing any change (this round is analysis only).
- Chart-type geometry and bar-set construction (T04), scale math (T02),
  panes/replay/compare (T06), persistence (T10), drawing interaction (T08).
- Public API freeze (T00). This document states the study-runtime contract T00
  should expose, not final public names.
- Copying reference platform code, assets, screenshots, or proprietary study source.
  Only behavior and public formulas are used.

### Questions this track must answer

1. For each of the 41 Atlas studies: formula source, warm-up, null behavior,
   inputs/defaults, plot types, pane/scale, units, legend values, alerts.
2. How does reference platform distinguish source series from display series for studies?
3. How are hidden/structural outputs excluded from scale and alerts?
4. Incremental-tail and worker model: what is recomputed on append/update/config
   change?
5. How should Atlas's `StudyRuntime` / cache / render-item model be structured?

### Method and evidence boundary

This round used:

- Static reading of the pinned, git-ignored capture under
  `.parity-evidence/reference-platform/2026-10-24/` (bundle SHA-256 + byte offsets).
- Public reference platform Help Center and Pine Script documentation for formulas and
  defaults where fetched.
- Direct reading of Atlas `src/core/study-*`, `src/render/study-*`, `src/chart.ts`,
  and `tests/unit/study-*`.
- One live public-chart page load on 2026-10-24. **No study was successfully
  added**, so there are no live study settings, legend values, pane values, or
  alert dialogs in this evidence set. This is the largest evidence gap in T05 and
  is called out again in §7.

REA was used for focused bundle analysis before the live interaction was
interrupted. The retained evidence IDs and bundle hashes are listed in §2. No
claim below depends on executing target code.

## 2. Evidence

### 2.1 Pinned artifacts

Paths are relative to `.parity-evidence/reference-platform/2026-10-24/` unless stated.
Hashes were re-checked with `shasum -a 256`. `network.json` independently records
the same URL/bytes/hash for each script.

| Role | Path | Bytes | SHA-256 | REA parent evidence |
| --- | --- | ---: | --- | --- |
| Study UI / legacy→Pine ID map / profile graphics | `js/studies.6e4807d695c2b31d2cde.js` | 213,162 | `28667ffbc2872e01593f09ce74d0f1c08abaa00d21d143379a4f0de4de1acd99` | `ev_c42faaf9cb13540d86ab3c30d105185da7da8a78e3dcfae30be2178499028313` |
| Study data source, legend, alerts, incremental merge | `js/59000.b41d687c9d2c6a87c495.js` | 177,990 | `805ff089fc1db4cf1c3b5022a05d8c0f52d436e10cfad2f1e34bbfc5f35b029e` | `ev_367a02c767082c304824fdc8244bba8b1b70b980d7c60daa79edc612084c6086` |
| Study metainfo repository / MA metadata | `js/46014.0643dcf4a37ade3d3c27.js` | 52,146 | `24ebf31f6d708752b07d1881c15e4b217f37af1ff3e2460485adaa51a3fbf09c` | `ev_618698efd2e31b6870c6a0086b725ae1f0383d06d48edee12e25ceedad9393fb` |
| Study pane views | `js/study-pane-views.e7d85f26dc39cebc7346.js` | 109,836 | `9bacb54b43b5ee701cca08f7c80a3b3e284f55203b89d3031b7a5dfc8907a581` | `ev_437c97388674fa7adbe273b052ba7d9571c5054d3e4d752cc3749afc87fe7445` |
| Plot type / display-target taxonomy | `js/2408.b75edb218414c974fc5d.js` | 24,003 | `318982e47510adac8d85d059e52cb541a85c9219f44888a7929c03a7971828ec` | not separately analyzed; static bytes read |
| Chart core / pane recalc / price-overlay candidate filter | `js/22240.69a6062e1d9b14715f04.js` | 1,361,192 | `5d998c7add3317cb1426f64f11c12306469eb78b5bdbd5c03f12e1a0f0952318` | not separately analyzed; static bytes read |
| TPO study | `js/tpo-study.9db25e45fde52b0894c1.js` | 18,417 | `113c9b04e9cacf76d7a8bdae9816abfec3fedb660e2612292b4a8f8bb3f0a359` | `ev_5444ffae3133290779d7a8028a84d47f69e87a15e99e768bc096151306eb42fb` |
| Volume Footprint study | `js/volume-footprint-study.0f6414246ce97456dcf3.js` | 16,221 | `d06d04e3dcc34774aad3d3fdede7d2250dc0418d714b59f30fcf824fec1b2127` | `ev_a349bf65c1f655c30d5c0a6cdb2f7c2a7f9886afb339fad2f86a29d66bdf7028` |

Capture root artifact digest: `ba1ba1cf9492b1678b7fcc72a48811c2e6f30494e3c806d96667024d0a07ae3f`.
This is a point-in-time capture-session value, not a reproducible artifact hash: the
Gate A review observed `61e6641f46e0d9892781426144f4fb6566c8238a3d76c3abc558ac7bbcfb7b71`
and `320ebdd2317011189446719745b60ae6a7723a7c557255962aa5678addfd4f72` for the
same root while a concurrent T09 capture wrote `t09-live/`. The per-bundle
SHA-256 values above are authoritative for content. Locator convention:
`bundle:offset` is the byte offset of the quoted fragment in the minified file and
is stable for that SHA-256.

**Revision pin.** All `chart.ts` citations in the G rows use the dossier baseline
`0392189`. Current HEAD is `5e086f9`; between those commits, `src/chart.ts` is the
only study-relevant file that differs (+454/−24), and every other
`study-*`/`render/study-*` file is byte-identical. The behavior is the same, but
the offsets move. At HEAD:

| Symbol | Baseline `0392189` | HEAD `5e086f9` |
| --- | --- | --- |
| `_sourceBars` | `1312` | `1518-1520` |
| `_evaluateStudies` | `1473-1503` | `1679-1705` |
| `_updateScales` | `1738-1746` | `2001-2008` |
| `getStudyAlertDescriptor` | `1028-1049` | `1234-1255` |
| `getStudyPriceLabels` | `3658` | `3948` |
| `pushBar` | `3891-3899` | `4303-4311` |
| public study metadata `warmup` copy | absent | `4148` |

Implementation must re-run the locator checks at the implementation revision
before editing. Do not mix baseline and HEAD line numbers in one change list.
The working tree may also contain uncommitted changes from parallel tracks
(for example `src/chart.ts`, `pane-layout.ts`, `scale.ts`); re-run the locators
against the actual implementation tree, not this table alone.

### 2.2 Evidence ledger

| ID | Claim | Evidence | Authority | Confidence | Limitations |
| --- | --- | --- | --- | --- | --- |
| E1 | The eight pinned bundles match the captured bytes and the `network.json` identities | SHA-256 in §2.1; `network.json`; `shasum -a 256` | shipped-artifact | observed | Live site may ship different bytes later; capture is local-only |
| E2 | Focused REA graph over `js/studies.6e4807…`: **81 modules**, 53,821 AST nodes, 521 findings, coverage 751/1204; 416 inventoried files were unselected at review time | Gate A review `docs/parity/reviews/T05-analysis.md` §1.1/§1.3; summary `ev_accd88a881135a5e7fce314f87078e1f36bdaaaba2f78b5aef230ed19098ecf7`, parent `ev_d05e5a8a86ae576853364e895168bb0631592dcad29d45f735a6499df65381a3` | shipped-artifact | derived | The earlier module-count figure was not reproducible and is withdrawn; use the review's 81-module pass. Unselected-file count is time-dependent because the capture root is mutable |
| E3 | Focused REA graph over `js/59000…` (study data source/legend/alerts): 25 modules, 47,670 AST nodes, 248 findings | `ev_367a02c767082c304824fdc8244bba8b1b70b980d7c60daa79edc612084c6086`; review confirms 25/47,670/248 | shipped-artifact | derived | Same minified limits |
| E4 | Focused REA graph over `js/46014…` (metainfo repository): 11 modules, 13,196 AST nodes, 65 findings | `ev_618698efd2e31b6870c6a0086b725ae1f0383d06d48edee12e25ceedad9393fb` | shipped-artifact | derived | Same |
| E5 | Focused REA graph over `js/study-pane-views…`: 39 modules, 35,841 AST nodes, 284 findings | `ev_437c97388674fa7adbe273b052ba7d9571c5054d3e4d752cc3749afc87fe7445` | shipped-artifact | derived | Same |
| E6 | Focused REA graph over `js/tpo-study…`: 7 modules, 4,360 AST nodes, 59 findings | `ev_5444ffae3133290779d7a8028a84d47f69e87a15e99e768bc096151306eb42fb` | shipped-artifact | derived | Same |
| E7 | Focused REA graph over `js/volume-footprint-study…`: 4 modules, 4,572 AST nodes, 41 findings | `ev_a349bf65c1f655c30d5c0a6cdb2f7c2a7f9886afb339fad2f86a29d66bdf7028` | shipped-artifact | derived | Same |
| E8 | Live public chart loaded: AAPL (BATS), 1D, last 347.73, −0.14%; chart canvas, “Indicators, metrics, and strategies”, “Candles”, “1 day” present; a transient “Got it!” onboarding modal was observed; no login wall | Scenario `ev_75f2ad6b6c6f7b2460f8d9973a9f98ff37dbccdf37641d20d2a81e246a9fb7eb`; page inspect `ev_be2b2c7e2c155dae234528e2b9967207de316e5df8a73195b9c7564ad6b9627e`; accessibility names `ev_26f79b948b0f22510211e568074d0562755510b4fd06b75af41f0127fcc1158e` | controlled-replay | observed | **No study added; no settings/legend/pane values observed.** The five-study live matrix is missing. The T09 `t09-live/` capture is not T05 evidence and is not a substitute |
| E8b | Live parity status: **BLOCKED** | Gate A review §6.2–§6.3; this dossier §2.3/§7 | controlled-replay + analyst-inference | observed (absence) | No five-study value/settings/legend/pane/alert matrix; no Atlas-vs-reference platform numerical comparison exists |
| E9 | reference platform built-in study metadata is requested from the chart API at runtime; the client slices a `metainfo` array instead of shipping complete study definitions | `46014:648` `requestMetadata`, `46014:680` `metainfo.slice`, `46014:480` `requestMetaInfo` | shipped-artifact | observed (static) | Proves metadata delivery, not the server's formula implementation |
| E10 | Legacy built-in study IDs are mapped to Pine standard-study IDs (`STD;…`), e.g. `BB@reference-basicstudies → STD;Bollinger_Bands`, `CMF@reference-basicstudies → STD;Chaikin_Money_Flow`, `VWAP@reference-basicstudies → STD;VWAP` | `studies:76347` (`pineIdForJavaId`), `studies:76759`, `studies:76967`, `studies:79215` | shipped-artifact | observed (static) | Mapping proves identity, not formula/inputs; some IDs are legacy charting-library names. `STD;Volume` is absent from the captured map |
| E11 | Plot taxonomy includes visual and non-visual types; each plot has a display-target bitmask | `2408:20445` `StudyPlotDisplayTarget`; `2408:20847` `isNonVisualPlot`; `2408:21128` `isPlotWithTechnicalValues`; `2408:20575` `isAlertConditionPlot` | shipped-artifact | observed (static) | Enums are inert literals; no execution proof |
| E12 | The study data source consumes incremental plot rows plus a separate non-series payload, a last-bar flag, and a first-updated index; it asks the affected pane to recalculate | `59000:124087` `_onDataUpdated`, `59000:123835` `data.params.nonseries`, `59000:124442` `firstUpdatedTimePointIndex`, `59000:124588` `dataRangeUpdated`, `22240:672644` `recalculatePane` | shipped-artifact | observed (client contract); server behavior inferred | No WebSocket frame capture; server-side recompute scope is inferred. `StudyStatusType` also has `Undefined` |
| E13 | Bar-colorer plots are a distinct output class that recolors the main series; inputs can be hidden when their plots are hidden; inputs whose plots are all `display=None` are skipped in titles | `59000:91036` `isBarColorerPlot`, `59000:161716` `hideWhenPlotsHidden`, `59000:124961` `_skippedTitleInputs` | shipped-artifact | observed (static) | No live settings dialog observed |
| E14 | Legend/price-label formatting is plot- and study-aware; alert identity is collected from study dependencies | `59000:97731` `priceLabelText`, `59000:131332` `studyFormatter`, `59000:89685` `stateForAlert`, `59000:89870` `idForAlert` | shipped-artifact | observed (static) | Exact chart-level legend settings not observed. The per-plot `PriceScale` label gate is inferred, not directly quoted at a locator |
| E15 | reference platform profiles expose POC/VAH/VAL, developing POC/VA, up/down volume and value-area colors; TPO exposes row size, ticks/row, initial balance, splits/merges and POC/VAH/VAL extensions; Volume Footprint exposes buy/sell/delta, percentages, session CVD, POC, HL range and open interest | `studies:150117` `graphics.horizlines`, `studies:152047` `developingPoc`, `studies:152146` `valueAreaColorUp`; `tpo:408` `extendPOC`, `tpo:420` `extendTpoVah`, `tpo:435` `extendTpoVal`, `tpo:929` `blockSize`, `tpo:9983` `ticksPerRow`, `tpo:4096` `initialBalanceHigh`; `volume-footprint:8443` `maxDelta`, `:8606` `sessionCVD`, `:8691` `pocPrice` | shipped-artifact | observed (static) | These are chart-style/study UIs, not the Atlas 41; no live values |
| E16 | Atlas registers exactly 41 studies with unique IDs and defaults | `src/core/study-definitions.ts:183-928`; `tests/unit/studies.test.ts:19-32` | analyst-inference (source) | observed | Source is the baseline, not reference platform behavior |
| E17 | Atlas evaluates studies against raw source bars and ignores `PreparedSeries.studySource`; Heikin Ashi is marked `"source"` despite producing display bars | `src/chart.ts:1493-1499` (baseline `0392189`; HEAD `1699-1705`); `src/core/chart-types.ts:132`, `:192-196`, `:581`; T01 §3.4, G8, G10 | analyst-inference (source) | observed | T01 already owns the data-layer finding; T05 owns the study consequence |
| E18 | Atlas scale/format logic clips signed and out-of-range study values; several studies are labelled with the wrong unit | `src/render/study-scale.ts:65-81`; `src/render/study-renderer.ts:155-197`; `src/core/study-types.ts:593-611`; numeric probe in §2.5 | analyst-inference (source + local execution) | observed | Probe used Atlas's generated fixture, not reference platform values |
| E19 | Atlas recomputes all studies on every store revision, symbol/timeframe change, replay cursor change, or config change; with a viewport study present, pan/zoom also triggers a full recompute of all studies | `src/chart.ts:1473-1503`, `:3891-3899`, `:1738-1746` (baseline `0392189`; HEAD `1679-1705`, `4303-4311`, `2001-2008`) | analyst-inference (source) | observed | No profiling; timing not measured. Pan/zoom without a viewport study does not call `_evaluateStudies` |
| E20 | Atlas has a worker transport seam but no worker is used by the chart; the seam lacks cancellation, timeout, revision identity and transfer | `src/core/study-engine.ts:186-284` | analyst-inference (source) | observed | Tests cover only native fallback |
| E21 | Atlas tests cover registration, alignment, a few formulas, profile bounds, alert type filtering and hit-testing, but not warm-up tables, gaps, zero division, units, source/display studies, or incremental parity | `tests/unit/studies.test.ts`, `study-math.test.ts`, `study-outputs.test.ts`, `study-plots.test.ts`, `study-alert.test.ts`, `study-hit-test.test.ts`, `study-config.test.ts` | analyst-inference (source) | observed | Test intent is not behavior proof. `study-config.test.ts` is present but not a warm-up/source/worker test |
| E22 | Public formulas/defaults used below | SMA <#reference-documentation>; RSI <#reference-documentation>; Keltner <#reference-documentation>; VWAP <#reference-documentation>; non-standard chart data <#reference-documentation>; visible-bar FAQ <#reference-documentation>; Pine reference <#reference-documentation> | external-service | observed for fetched pages; derived for Pine reference | Help pages describe Pine implementations, not necessarily the exact built-in server version; several defaults were not fetched |
| E23 | Numeric probe: first non-null index and value ranges for all 41 Atlas studies on a 400-bar generated NVDA daily fixture | Local read-only esbuild+Node probe against `src/core` (commands in §6); outputs summarized in §2.5; independently reproduced by the Gate A review §4 | analyst-inference (local execution) | observed | Fixture is synthetic; not a reference platform comparison; no durable file |
| E24 | Gate A review of this dossier | `docs/parity/reviews/T05-analysis.md` (CONDITIONAL PASS; W1–W22, P0-1–P0-6) | historical-reference | observed | Review is read-only; its REA IDs were not dereferenced here under execution-board rule 3 |

### 2.3 Live observation record

| Item | Observation | Evidence | Confidence |
| --- | --- | --- | --- |
| Page / symbol | `#reference-documentation AAPL, BATS, 1D, last 347.73, −0.14% | E8 | observed |
| Chart surface | Canvas chart, 1D/5D/1M/…, Candles, “Indicators, metrics, and strategies”, Settings, Compare, Create alert | E8 | observed |
| Onboarding | A transient “Look first / Then leap.” modal with “Got it!” was observed in the live session; it is not present in the retained static HTML, so treat it as a transient pre-capture state | E8 | observed (transient) |
| Study add | Not completed. The click on “Indicators, metrics, and strategies” was interrupted before a study could be selected | E8 | observed (failure) |
| Study settings / inputs | Not observed | — | unknown |
| Study legend values | Not observed | — | unknown |
| Study pane / scale | Not observed | — | unknown |
| Alert dialog for a study | Not observed | — | unknown |

**Consequence: live parity is BLOCKED.** The “live spot-check at least 5 studies”
verifier item in the execution board is **not satisfied** by this round. The
41-study table below is a static/doc-derived model, not a live-verified matrix.
Any row that depends on a reference platform default rather than Atlas source is marked
`M` or `L`, never `H`.

The separate T09 capture (`t09-live/`, one RSI add plus settings/legend/alert
screens) is **not T05 evidence**. It is not a five-study matrix, contains no
Atlas-vs-reference platform numerical comparison, and was produced under T09's scope.
It may reduce future live work, but it cannot be cited for T05 value/default/
legend/pane/alert parity and does not unblock the gate.

### 2.4 Public documentation anchors

| Topic | URL | Use |
| --- | --- | --- |
| SMA formula/inputs; default length 9, source close, offset 0 | <#reference-documentation> | SMA, and default-length contrast with Atlas 20 |
| RSI formula (Wilder RMA), default length 14, source close, divergence/smoothing inputs | <#reference-documentation> | RSI formula/defaults |
| Keltner Channels: 20 EMA basis, ATR bands, multiplier, source, use-EMA, bands style, ATR length | <#reference-documentation> | Keltner gaps |
| VWAP: typical price, cumulative volume, anchor period, source default hlc3, offset, bands | <#reference-documentation> | VWAP/AVWAP gaps |
| Non-standard charts data; HA/Renko/Kagi/P&F/line-break synthetic values | <#reference-documentation> | Source vs display |
| “Get real OHLC price on a Heikin Ashi chart”: `close` is the visible bar | <#reference-documentation> | Studies evaluate display bars |
| Pine `ta.*` reference (sma, ema, rsi, macd, atr, stoch, cci, dmi, tsi, roc, wpr, obv, etc.) | <#reference-documentation> | Formula identities for studies not individually fetched |
| Charting Library indicators / `createStudy` / `getStudyInputs` | <#reference-documentation> | Study instance/input contract |
| Strategy fills on non-standard charts (why “standard OHLC” is an order-fill option, not a study source) | <#reference-documentation> | Prevents a common source/display mistake |

### 2.5 Local numeric probe (Atlas, not reference platform)

Command shape (read-only; temporary bundle outside the repo):

```bash
cd packages/charts
./node_modules/.bin/esbuild /tmp/t05-probe.ts --bundle --platform=node \
  --format=esm --outfile=/tmp/t05-probe.mjs
node /tmp/t05-probe.mjs
```

Fixture: `generateDailyBars("NVDA", 400)`, `1D`, `SESSION_INFO`, visible
`0..399`, default inputs, `StudyEngine.evaluateOne`. `firstNonNull` is the first
index with a finite value, not the number of bars required. Declared warm-up is
the `StudyDefinition.warmup` field.

Selected results (pre-T05a probe; T05a corrections are recorded in §5.0):

| Study | Declared warm-up | First finite index | Consequence |
| --- | ---: | --- | --- |
| `sma` 20 | 20 | 19 | Declared is bars-required; first index is length−1 |
| `hma` 20 | 20 | 22 | Declared too low; HMA needs the second WMA pass |
| `dema` 20 | 40 | 38 | Declared is 2×length, first is 2×(length−1) |
| `tema` 20 | 60 | 57 | Declared is 3×length, first is 3×(length−1) |
| `ichimoku` | 52 | tenkan 8, kijun 25, spanA 51, spanB 77 | Declared covers only Span A; Span B is much later; no future projection |
| `macd` 12/26/9 | 35 | 25/33/33 | Declared is conservative; line vs signal differ |
| `stochastic` 14/3 | 14 | K 13, D 15 | Declared is K warm-up, not D |
| `stochrsi` 14/14/3 | 28 | K 14, D 16 | **Premature K**: `stochasticOf` ignores nulls in the RSI window |
| `dmi` 14 | 27 | plus 14, minus 14, **ADX 14 (premature)** | **ADX math defect**: code emits a single DX as ADX at 14; standard Wilder first ADX is the mean of 14 DX values at index 27. See §3.8.7 and G41 |
| `tsi` 25/13 | 38 | 37 | Declared is one bar conservative |
| `crsi` | 100 | 100 | Matches |
| `wpr` 14 | 14 | 13 | Declared is bars-required |
| `supertrend` 10/3 | 10 | line 9, direction 0 | Direction is 0 from bar 0, not null |
| `psar` | 2 | 0 | Declared is conservative; first SAR is bar 0 |
| `vwap` | 1 | 0 | Declared is conservative |
| `vwma` 20 | 20 | 19 | Declared is bars-required |

**ADX defect (P0-4).** `src/core/study-math.ts:288-348` sets
`adxOut[i] = dx` when `dxCount === 1` (`:338`), so the first ADX at index 14 is a
single DX, not an average. It then uses a simple average while `dxCount <= period`
and Wilder smoothing only after index 27. Standard Wilder ADX has no value until
`period` DX values exist; with period 14 and first DX at index 14, the first
standard ADX is index 27 (the mean of DX[14..27]). The declared warm-up 27 is
therefore the correct first-valid index, and the code's index-14 value is the
defect. A fixture must assert nulls through index 26, the seed at 27, and the
Wilder recurrence after 27. Do not “fix warm-up” by only changing metadata.

Value-range probe (same fixture, default inputs):

| Study | Observed range | Scale declared | Defect |
| --- | --- | --- | --- |
| `wpr` | −99.90 … −0.06 | `bounded` → 0..100 | Entire plot below pane; clipped |
| `tsi` | −51.24 … 43.24 | `bounded` → 0..100 | Negative half clipped |
| `cci` | −291.11 … 228.43 | `bounded` → 0..100 | Both tails clipped |
| `obv` | −1.152 B … 1.172 B | `volume` → 0..max | Negative half clipped |
| `cho` | −99.3 M … 88.2 M | `volume` → 0..max | Negative half clipped |
| `bases` | 0 … 0 | `percent` | Flag 0/1 formatted as percent; no positive sample on this fixture |
| `bbp` | −27.21 … 118.79 | `percent` | Atlas ×100; reference %B is normally a 0..1 ratio |
| `bbw` | 7.71 … 38.19 | `percent` | Atlas ×100; reference width may be a ratio or percent (ambiguous) |
| `cmf` | −0.392 … 0.326 | `percent` | Ratio −1..1 printed with `%` |
| `macd` | −3.44 … 3.69 | `percent` | Price difference printed with `%` |
| `supertrend.direction` | 0 … 1 | `price` (main) | Structural flag is alertable and enters scale collection |

These are Atlas facts, not reference platform parity claims. They define the numeric
fixtures in §5.3.

## 3. Reference platform behavior model

### 3.1 Study lifecycle: metadata, calculation, and rendering are separate

Observed client contract:

1. **Metainfo is requested, not fully shipped.** `StudyMetaInfoRepository.requestMetaInfo()`
   awaits `chartApi.requestMetadata()` and takes `metainfo.slice()`
   (`46014:648`, `46014:680`). The bundle therefore contains repository,
   migration and UI logic, not a complete static table of all study formulas and
   defaults.
2. **Built-ins are Pine standard studies.** The legacy-ID → `STD;…` map
   (`studies:76347`) identifies e.g. `BB@reference-basicstudies` as
   `STD;Bollinger_Bands`, `CMF@reference-basicstudies` as `STD;Chaikin_Money_Flow`,
   `VWAP@reference-basicstudies` as `STD;VWAP`. No local `BB`/`CMF`/`VWAP` formula was
   identified in the focused bundles; the mapping plus runtime metadata is
   consistent with server-side calculation, but this is an inference, not a
   runtime observation.
3. **The client receives plot rows.** `StudyDataSource` subscribes to
   `dataUpdated` and `studyStatusChanged`; `_onDataUpdated(plots, nonseries,
   lastBar, firstUpdatedTimePointIndex)` merges rows and asks the pane to
   recalculate (`59000:124087`, `22240:672644`). `StudyStatusType` is
   Undefined/Loading/Completed/Error (`2408` module `174774`).
4. **Non-series outputs travel separately.** `data.params.nonseries`
   (`59000:123835`) carries outputs that are not one row per bar (backgrounds,
   colorers, profile-like graphics). `lastBar` distinguishes a final update from
   a partial one. `firstUpdatedTimePointIndex` tells the pane where the changed
   range begins (`59000:124442`).
5. **Restart/clear is explicit.** `restart()` calls `clearData()`; session
   changes call `restart(true)`; disconnect calls `stop()`. `pendingUpdatesReady()`
   is awaited before completion is announced (see `StudyMiniChartPlot` in
   `2408`).
6. **Alerts have their own dependency identity.** `stateForAlert` and
   `idForAlert` (`59000:89685`, `59000:89870`) collect study dependencies rather
   than treating the study instance ID as the alert identity.

Inference (not observed): the server computes the Pine study and streams
incremental plot rows; the client does not run a browser Web Worker for built-in
studies. No WebSocket frame capture was retained, so this remains an inference
from the client contract and the `STD;`/metadata evidence.

Atlas consequence: Atlas currently conflates descriptor, calculation, cache,
legend and paint. The target model must separate:

- immutable **descriptor** (id, version, inputs, plots, formats, pane policy);
- mutable **instance** (inputs, style/display overrides, pane/scale assignment);
- **evaluation** (result arrays + revision + error);
- **render items** (geometry shared by paint/hit/labels);
- **alert operand** (explicit alertable output + revision identity).

### 3.2 Source series vs display series (T01 handoff)

T01 establishes the data-layer model; T05 consumes it:

- Every non-standard chart style is a **bar-set study** that replaces the main
  series. Renko, line break, Kagi, P&F, Heikin Ashi and Range therefore produce
  one series object whose bars are the **display** bars. User and built-in
  studies attach to that same series (T01 §3.4, E3/E12/E16).
- Pine's `close` is the visible bar, not the raw feed bar. Reference platform's own FAQ
  says: on an HA/Renko/Kagi/PriceBreak chart, `close` is the synthetic chart
  value; `request.security` with the real ticker is required to get raw OHLC
  (<#reference-documentation>).
- The “Using standard OHLC” option is a **strategy order-fill** option, not a
  study-source switch
  (<#reference-documentation>).
- Consequence: `studySource` is a property of the **prepared series**, not of a
  study. It is `"display"` for every bar-set style (including HA) and `"source"`
  for bar-aligned, non-transformed styles. T01 lists drawdown as Atlas-only,
  source-domain; price-domain studies must not be flattened onto a percent axis
  (T01 §3.4).

reference platform display behavior that follows from this:

- Study values, legend values, hover OHLCV, and drawings all read the display
  series. T01's live HA/Renko evidence shows the legend displaying HA OHLC and
  brick OHLC/volume, not source OHLC (T01 E16).
- `displayIndex` and `sourceIndex` are not interchangeable. A Renko brick maps to
  the source bar that confirmed it; many bricks can share one source time.
- A study's output arrays are indexed in **study space**. If the study evaluates
  display bars, index `i` is a display index. If it evaluates source bars, index
  `i` is a source index and must be mapped through `studyIndexAt` for paint/hit.

Atlas current state (exact):

- `src/core/chart-types.ts:132` declares `studySource`.
- `src/core/chart-types.ts:192-196` maps `studyIndexAt` to display or source.
- `src/core/chart-types.ts:581` returns HA as `createPreparedSeries(toHeikinAshi(bars))`
  with the default `"source"`; Renko/line-break/Kagi/P&F pass `"display"`
  (`:561-579`).
- `src/chart.ts:1493-1499` (baseline `0392189`; HEAD `1699-1705`) always passes
  `bars: this._sourceBars()` and a display-index `visible` range.
- Therefore: HA studies use raw OHLC (wrong); sequence studies compute on source
  bars but are sampled with display indices (wrong or null); viewport studies
  (`vpvr`, `vpfr`, `svp`, `avwap`) receive a display `visible` range against
  source arrays (wrong for sequence charts).
- T01 already records G8 (`chart.ts:1473-1504` baseline; `1679-1705` HEAD ignores
  `studySource`) and G10 (HA `"source"`). T05 adds the **study evaluation/
  sampling** consequence and the required test matrix in §5.3.

Target contract (for T00/T01/T05 alignment; complete context, not “additions
only”):

```text
StudyContext {
  bars: displayBars | sourceBars   // chosen by preparedSeries.studySource
  symbol: SymbolInfo               // session studies and formatting
  timeframe: Timeframe             // annualization/52W/session semantics
  session: SessionInfo             // pivots, ORB, SVP, VWAP anchors
  inputs: StudyInputs              // resolved defaults + instance overrides
  visible: VisibleRange            // expressed in study space, not display space
  studyIndexAt(displayIndex)       // identity for display studies, mapping for source studies
  sourceMode: "source" | "display"
  dataRevision: string             // T01 preparedRevision
  viewportRevision: string         // only used by viewport-dependent studies
}
```

T01 handoff, explicitly:

- T01 owns `preparedRevision`, `studySource`, `sourceIndex`, `displayIndexForTime`
  and the datafeed lifecycle. T05 does not redefine them.
- T05 requires `_evaluateStudies` to receive `preparedSeries.bars` when
  `studySource === "display"`, and to receive `visible` converted to study space.
- T04 must expose Heikin Ashi as a bar-set/display style (not a raw-source style);
  the HA transform belongs to the prepared series, not to each study.
- T06 must include the replay cursor in `preparedRevision`; a replay cursor
  change invalidates every study result (no look-ahead).
- T02 owns percent/indexed/log transforms; T05 only consumes the resolved scale
  and must not flatten price-domain study values into a percent domain.

### 3.3 Output taxonomy, hidden outputs, and structural exclusion

reference platform does not model outputs as “a line with a boolean visible”. It models
a **plot type** plus a **display-target bitmask**:

`StudyPlotDisplayTarget` (`2408:20445`):

| Flag | Value | Meaning |
| --- | ---: | --- |
| None | 0 | Output exists but is displayed nowhere |
| Pane | 1 | Draw in the study/main pane |
| DataWindow | 2 | Include in the Data Window |
| PriceScale | 4 | Allow a price-axis label |
| StatusLine | 8 | Include in the legend/status line |
| PineScreener | 16 | Expose to screener |
| All | 4294967295 | All targets |

Plot types (`2408` module `981642`):

- Visual: `line`, `shapes`, `chars`, `arrows`, `ohlc_open/high/low/close`.
- Colorers: `colorer` (palette), `bar_colorer`, `bg_colorer`, `text_colorer`,
  `ohlc_colorer`, `wick_colorer`, `border_colorer`, `up_colorer`, `down_colorer`.
- Data: `data`, `dataoffset`.
- Alert-only: `alertcondition`.

Helpers and their exact meaning:

- `isPlotSupportDisplay` = line/shapes/chars/arrows. These use the
  `styles[plotId].display` path; OHLC plots use the `ohlcPlots[target].display`
  path instead.
- `isNonVisualPlot` = palette/text/bar colorers (not the background colorer) +
  data/dataoffset + ohlc/wick/border colorers + up/down colorers + alertcondition
  (`2408:20847`). These do not draw a pane series.
- `isPlotWithTechnicalValues` = the non-visual set plus the background colorer
  (`2408:21128`). It is used to exclude technical outputs from price-overlay
  candidate lists (`22240:602216`); the crosshair-magnet attribution is **inferred**,
  not proven by that locator.
- `isBarColorerPlot` is separate (`59000:91036`). A bar colorer recolors the main
  series and invalidates the main-series bar-style cache; it is not a pane plot
  and must not be autoscaled or alerted as a numeric series.
- `isAlertConditionPlot` identifies `alertcondition` (`2408:20575`): a
  non-visual, alert-only output. This is the reference platform mechanism for an alert
  that is not a drawable plot.
- `hideWhenPlotsHidden` (`59000:161716`) hides an input when all plots it
  controls are hidden. `_skippedTitleInputs` (`59000:124961`) removes inputs whose
  plots are all `display=None` from the study title/legend arguments.
- Price labels are gated per plot: `isPlotVisibleAt(plotName, PriceScale)` plus
  the study-level “labels on price scale” and chart-level “show study last value”
  settings. The per-plot `PriceScale` gate is **inferred** from the display-target
  model; only the label-text builder is directly quoted (`59000:97731`). The label
  text is `shortDescription` for a single simple plot, otherwise
  `shortDescription:plotTitle` for price studies (`59000:97731`).

What this implies for scale/alerts/legend:

- **Scale:** the pane autoscale should include only visible pane plots that are
  numeric and not non-visual. Reference platform's price-overlay candidate path explicitly
  filters `isPlotWithTechnicalValues` and `display & Pane` (`22240:602216`).
  The autoscale path is not directly quoted, so this is **inferred** for scale,
  but the same taxonomy and `display` gate are the only consistent model.
- **Alerts:** scalar visual plots and explicit `alertcondition` outputs are
  alertable; colorers/data/backgrounds are not. A hidden plot is not
  automatically alertable just because it has values.
- **Legend/status:** the floating-tooltip provider accepts plots whose display
  mask includes `StatusLine` **or** `Pane`; the legend provider accepts
  `StatusLine` only (`59000`). Hidden plots are omitted from those surfaces, not
  shown with a `visible:false` row.
- **Price labels:** only plots with `PriceScale` and a valid last value are
  labelled (inferred). A study-level boolean is not enough; a study may want
  labels for one plot only.
- **Inputs:** `hideWhenPlotsHidden` keeps the settings dialog coherent when a
  structural output is hidden.

Atlas current state:

- `StudyPlotType` (`study-types.ts:23-45`) has visual types plus `bgcolor` and
  `barcolor`, but no `alertcondition`, `data`, `dataoffset`, palette/colorer
  variants, or per-plot display target.
- `StudyPlotSchema` (`:99-148`) has a per-plot `format` field (`:146`) and
  `visible` via instance overrides, but no display bitmask, `alertable`, `version`,
  `isPriceStudy`, or ratio/flag domain. `format` is not enforced by the pane
  scale/paint path; it is consumed by the legend and price labels.
- `studyPlotContributesToScale` (`:568-571`) excludes only `bgcolor` and
  `barcolor`. Marker/chars/cross values and structural columns still contribute.
- `studyPlotIsAlertable` (`:573-584`) excludes marker/chars/bgcolor/barcolor/
  candle/ohlc, but **allows** `columns`, including `supertrend.direction` and
  `bases.base`.
- `studyPriceLabels` (`study-renderer.ts:1282-1327`) is study-level
  `labelsOnPriceScale`, not per-plot `PriceScale`.
- `studyLegendRows` (`study-legend.ts:79-96`) lists every declared plot with
  `visible: style.visible !== false`; hidden plots remain in the row with
  `visible:false` rather than being omitted.
- There is no `hideWhenPlotsHidden`, no `alertcondition`, no `dataoffset`, no
  palette colorer, and no separate bar-colorer invalidation contract.

### 3.4 Units, formatting, legend values

reference platform separates **value domain** from **presentation format**:

- `studyFormatter(format, priceScale, symbolInfo, precision, false)` is called
  with the study `format` and again with per-plot `format` overrides
  (`59000:131332`; the loop over `ohlcPlots` and `styles` chooses per-plot
  formatters).
- `precision` is study-level and applied by the formatter; price formatting also
  depends on the symbol's price scale (`minmov`/`pricescale`), not a fixed
  `toFixed(2)`.
- `priceLabelText` uses `shortDescription` for the single-simple-plot case; for
  a price study with a distinct plot title it uses
  `shortDescription:plotTitle` (`59000:97731`). This prevents a lone SMA from
  being labelled “SMA:Plot”.
- Legend values are gated by chart `showStudyValues`, study `showLegendValues`,
  and per-plot display targets. The floating-tooltip provider accepts a value
  only if the plot is visible at `StatusLine` **or** `Pane`; the legend provider
  accepts `StatusLine` only (`59000`).
- `showStudyArguments`/title inputs are a separate surface. Inputs whose plots
  are all hidden are removed from the title (`_skippedTitleInputs`).

Atlas current state:

- `formatStudyValue(value, scale, precision)` (`study-types.ts:593-611`) chooses
  the formatter from `StudyScale`, not from a study/plot `format`. Default price
  is `toFixed(2)`, percent is `toFixed(2)%`, bounded is `toFixed(1)`, volume is
  `formatCompact`.
- `StudyPlotSchema.format` exists (`:146`) and is consumed by the legend
  (`study-legend.ts:88-92`) and price labels (`study-renderer.ts:1317`); the pane
  axis uses `StudyScale`, so the format is present but not enforced by the scale.
- `StudyDefinition` has `precision` but no study-level `format`, no
  `isPriceStudy`, no `minTick`/`pricescale`, and no ratio/flag value domain.
- Consequences: MACD (price difference) prints `%`; CMF (ratio −1..1) prints
  `%`; BBP/BBW print `%` although the underlying definition multiplies by 100;
  bases (0/1 flag) prints `%`; low-priced symbols lose precision; study-level
  precision is clamped to 0..4 (`precisionOrNull`).
- The legend's `value` is the first visible plot, or profile POC. It does not
  expose VAH/VAL, developing POC/VA, or multiple profile rows. reference profile
  summaries expose POC, VAH, VAL, HL range, VA range, total volume/TPO and more
  (E15).

### 3.5 Alert boundary

Observed reference platform pieces:

- `alertcondition` is a plot type (`2408:20575`), non-visual by taxonomy
  (`2408:20847`), and is the alert-only output path.
- `stateForAlert`/`idForAlert` (`59000:89685`, `59000:89870`) collect study
  dependencies; `alertCreationAvailable` is a study/series signal
  (`59000:83361`).
- Alert metadata is separate from display: a study can expose an alert condition
  that is not drawn, and a visual plot can be used as a condition subject to the
  study's alert metadata.

Inferred policy (needs live confirmation):

- Alertable outputs are scalar visual plots plus explicit `alertcondition`
  outputs.
- Colorers, backgrounds, data/dataoffset, profiles and drawings are not scalar
  alert operands.
- A hidden plot is not alertable merely because it has values; the study must
  explicitly expose it (or an alertcondition).
- Alert identity includes study ID/version, inputs, symbol, timeframe, and chart
  context. Changing any of those must invalidate or recreate the alert.

Atlas current state:

- `studyPlotIsAlertable` is a type heuristic. It blocks candle/ohlc/marker/chars/
  bg/bar, but allows `columns`; `supertrend.direction` and `bases.base` therefore
  become alert operands.
- `getStudyAlertDescriptor` (`chart.ts:1028-1049` baseline; HEAD `1234-1255`) does
  not check study visibility, plot display target, or whether the plot is
  structural.
- `createStudyPlotOperand` (`study-alert.ts:36-51`) stores `studyId`,
  `studyType`, `plotId`, inputs and `inputsHash`, but not chart type, source
  mode, session, timeframe, prepared revision, or descriptor version.
- `createStudyPlotResolver` (`study-alert.ts:65-144`) recomputes the whole study
  from alert-runtime bars with `visible {0, last}`. **Only AVWAP is affected
  today among viewport studies:** VPVR/VPFR/SVP declare zero plots, so they have
  no plot-alert operands at all. Pre-T05a, the chart anchor was `visible.from`
  while the resolver anchor was bar 0. T05a changes the study default to a stable
  `first-bar` anchor and adds `anchorTime`, but the production resolver/chart
  wiring is T05b.
- There is no `alertcondition` concept, no preset study alert conditions, and no
  policy for hidden/structural outputs.

**Policy-only in T05a.** The `visible-start`/hidden-plot rejection helpers and
`studyAlertAnchorId` are not wired into `chart.ts` or the production resolver
yet; they are tested policy contracts for T05b. `createStudyPlotResolver` still
accepts a `visible-start` AVWAP request, and chart-side hidden-plot filtering
still uses the old descriptor path. The `visible-start` revision key
(`calcRevision` anchorId) is also T05b.

**Alert evaluation policy (P0-3).** Alerts must not receive the live viewport.
Use a stable evaluation context:

- scalar studies: full history (`0..last`) is acceptable because their values do
  not depend on the visible window;
- AVWAP: a stable anchor identity (bar time/id) stored in the instance/operand,
  resolved against full history; panning must not change the alert value;
- profiles: **no alert operands** until a profile plot model exists; their
  current zero-plot definitions are non-alertable by construction;
- structural/hidden outputs: rejected unless the descriptor explicitly marks
  them alertable (e.g. an `alertcondition`), never inferred from `columns`;
- the operand carries chart type, source mode, session, timeframe, descriptor
  version and data revision so the host can stale-check it.

### 3.6 Incremental tail and worker/service model

Observed client contract (E12):

- The data source receives a batch of plot rows, a `nonseries` payload, a
  `lastBar` flag, and `firstUpdatedTimePointIndex`.
- `dataRangeUpdated` fires either `{type:"partial", startIndex, endIndex}` or
  `{type:"full"}`. The pane is recalculated with a change event containing
  `firstUpdatedTimePointIndex` and `nonSeriesOnly`.
- Completion is announced only after `pendingUpdatesReady()` resolves.
- Errors go through `study_error`/`_onStudyError` and `StudyStatusType.Error`.
- `clearData`/`restart`/`stop` are explicit lifecycle operations.

Inference: reference platform's “worker” is a **server-side study service**, not a
browser worker. The browser's job is merge + pane recalc + paint. This matters
because Atlas should not copy a “send all bars to a Worker” design if the goal is
reference platform-like incremental behavior; it should copy the **incremental result
contract** (changed range, last-bar flag, non-series payload, revision).

Atlas current state:

- `StudyEngine.evaluate` maps every instance through `evaluateOne`
  (`study-engine.ts:38-40`). `evaluateOne` builds defaults, validates inputs, and
  calls the runtime synchronously (`:42-99`). The `AbortSignal` is checked only
  before execution (`NativeStudyRuntime.execute`, `:977-979`), not during.
- `normalizeResult` slices every output to `bars.length` but does not pad short
  arrays and has no `na` policy (`:121-150`).
- `StudyGraph.order` exists (`:153-184`) but no definition declares `requires`,
  so the graph is inert. The chart does not use it.
- `StudyWorkerClient` (`:217-284`) exists but is never constructed by
  `chart.ts`. It sends a full copy of `context.bars` per request, has no
  request cancellation/timeout, no revision ID, no transferables, no stale
  response rejection, and `dispose()` clears pending callbacks without resolving
  them. **Superseded by §11–12:** the protocol is hardened and the chart now
  constructs the client when `studyWorker` is configured; transferables,
  shared bar buffers, and coalescing remain open.
- `chart.ts:_evaluateStudies` builds a key containing symbol, timeframe,
  `store.revision`, replay cursor, `visible.from/to`, and every instance's
  inputs/styles/pane/scale (`:1473-1483` baseline; HEAD `1679-1690`). A change to
  any of these triggers **all** studies. With any viewport-dependent study
  present, `_updateScales` calls `_evaluateStudies` on pan/zoom, and because
  `visible.from/to` is in the key, that recomputes **all** studies. Without a
  viewport study, pan/zoom does not call `_evaluateStudies`.
- `pushBar` calls `_evaluateStudies()` on every tick (`:3891-3899` baseline;
  HEAD `4303-4311`); the store revision change forces a full recompute of all
  studies.
- `_updateScales` calls `_evaluateStudies()` when any viewport-dependent study
  exists (`:1738-1746` baseline; HEAD `2001-2008`); since the key already includes
  visible range, this is another full recompute path.
- Hidden studies are still evaluated; there is no “skip invisible” cache state.

### 3.7 Pane, scale, and profile model

reference platform (pane placement inferred from the profile graphics contract and
standard chart behavior; not live-observed this round):

- Price studies overlay the main pane; oscillators use a separate pane; volume is
  a bottom band of the main pane; profiles are price-pane overlays with their own
  horizontal volume magnitude, not a separate “volume scale” pane.
- Profile graphics include POC/VAH/VAL horizontal lines, histogram boxes,
  developing POC/VA, up/down volume colors, and value-area colors
  (`studies:150117`, `studies:152047`, `studies:152146`).
- TPO is a chart style/study with per-session blocks, row size/ticks-per-row,
  initial balance, splits/merges, poor high/low, single prints, and POC/VAH/VAL
  extensions (`tpo-study:408`, `:929`, `:9983`, `:4096`, `:16481`, `:16859`).
- Volume Footprint is a chart style/study with buy/sell volume and percentages,
  delta and percentages, max/min delta, session CVD, POC, HL range, open
  interest (`volume-footprint:8443`, `:8606`, `:8691`, `:7783`).
- Pane autoscale for a study uses visible pane plots; profile bins use price as
  the vertical domain and volume as the horizontal magnitude.

Atlas current state:

- Profile studies are declared `pane: "separate"`, `scale: "volume"`
  (`study-definitions.ts:503-553`). `createStudyScale` special-cases
  `profile && plots.length === 0` to use bin prices as the vertical range
  (`study-renderer.ts:168-173`), so the pane is visually a price pane, but the
  declaration/legend still says `volume` and the pane is separate. This is an
  architectural mismatch with reference's price-pane overlay model.
- `drawProfile` (`study-renderer.ts:306-334`) draws bins as horizontal bars
  right-aligned to `plotRight`, with width `Math.max(40, plotRight * 0.22)` (22%
  of the right-edge coordinate, not 22% of pane width), a dashed POC line, and
  nothing else. No VAH/VAL lines, no developing POC/VA, no value-area shading,
  no placement/width inputs, no per-session profiles.
- `volumeProfile` (`study-math.ts:614-659`) uses typical price `(h+l+c)/3` per
  bar, fixed 70% value area, POC = highest-volume bin center, VAH/VAL from bins
  whose cumulative volume is `<= 70%` (the crossing bin is excluded, so the
  actual value area is < 70%). There is no row-size/ticks-per-row, no split/merge,
  no poor high/low, no single prints, no developing values.
- `vpvr` uses `visible.from..visible.to`; `vpfr` uses `visible.to - lookback`;
  `svp` uses the same range as VPVR. None split by session. `vpfr` is not a
  user-drawn fixed range.
- `avwap` anchors at `visible.from`, so panning changes the anchor and the whole
  AVWAP line. reference Anchored VWAP is a drawing anchored at a user-selected bar.
- `pivots` computes levels only for the last bar from the previous session
  (`study-definitions.ts:680-695`, `previousSessionLevels:155-181`); it does not
  draw per-session step lines, and only P/R1/R2/S1/S2 exist (no R3/S3, mids,
  Fibonacci/Woodie/Camarilla/DM methods).
- `ichimoku` computes tenkan/kijun/spanA/spanB but no chikou; `shiftForward`
  truncates at the array end, so the forward-displaced spans have no future
  projection (`study-definitions.ts:660-668`).
- `levels` computes all-history high/low and a pivot for the last bar on every
  evaluation (`:585-602`), an O(n) scan plus a fixed 5-line overlay.
- `highlow52` uses a rolling 252-bar high/low (`:565-573`); on intraday bars this
  is not 52 weeks.

### 3.8 Per-family study model (all 41)

Notation:

- **Warm-up** `declared/first`: `StudyDefinition.warmup` / first finite index at
  default inputs on the 400-bar fixture. For multi-plot studies, list each plot.
- **Plots**: `L` line, `H` histogram, `C` columns, `3L` three lines, `L+C`,
  `profile`, `levels`.
- **Pane/scale**: Atlas declaration (`main/price`, `sep/percent`,
  `sep/bounded`, `sep/volume`, `main band/volume`).
- **Units**: the actual value domain, not the Atlas label.
- **Alert**: `Y` scalar and mechanically alertable; `Y*` mechanically allowed but
  structural/unit/scale risk; `N` no scalar plot.
- **Conf**: `H` high (source formula + standard/doc identity), `M` medium
  (reference mapping/default partly inferred), `L` low (no direct reference equivalent or
  unstable behavior).

Formula source key:

| Function | File:line |
| --- | --- |
| `sma`, `ema`, `stdev`, `bollinger`, `rsi` | `src/core/indicators.ts:5`, `:34`, `:64`, `:84`, `:112` |
| `wma`, `vwma`, `dema`, `tema`, `hma`, `alma` | `src/core/study-math.ts:26`, `:46`, `:72`, `:78`, `:93`, `:101` |
| `rollingHigh`, `rollingLow`, `highest`, `lowest`, `trueRange`, `atr` | `study-math.ts:134`, `:148`, `:162`, `:170`, `:178`, `:187` |
| `keltner`, `macd`, `stochastic`, `cci`, `adx` | `study-math.ts:210`, `:232`, `:246`, `:265`, `:288` |
| `onBalanceVolume`, `chaikinMoneyFlow`, `chaikinOscillator`, `rateOfChange`, `tsi` | `study-math.ts:350`, `:369`, `:388`, `:402`, `:414` |
| `williamsR`, `compositeRsi`, `volumeWeightedAveragePrice`, `superTrend`, `parabolicSar` | `study-math.ts:437`, `:494`, `:510`, `:532`, `:571` |
| `volumeProfile`, `baseSeries` | `study-math.ts:614`, `:661` |
| Composed definitions (`gmma`, `ichimoku`, `pivots`, `orb`, `levels`, `vwap`, `avwap`, `vpvr`, `vpfr`, `svp`, `highlow52`) | `src/core/study-definitions.ts` at the listed IDs |

#### 3.8.1 Moving averages

| Study (id) | reference counterpart | Formula | Warm-up decl/first | Inputs (Atlas; reference delta) | Plots | Pane/scale | Units | Alert | Conf |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `sma` | SMA (`STD;SMA`) | `sma` | 20/19 | S=close, L=20 (reference doc default 9) | L | main/price | price | Y | H |
| `ema` | EMA (`STD;EMA`) | `ema` | 20/19 | S=close, L=20 (reference default 9, unverified) | L | main/price | price | Y | H |
| `wma` | WMA (`STD;WMA`) | `wma` | 20/19 | S=close, L=20 (reference default 9, unverified) | L | main/price | price | Y | H |
| `vwma` | VWMA (`STD;VWMA`) | `vwma` | 20/19 | S=close, L=20 | L | main/price | price | Y | H |
| `dema` | DEMA (`STD;DEMA`) | `dema` | 40/38 | S=close, L=20 (reference default 9, unverified) | L | main/price | price | Y | H |
| `tema` | TEMA (`STD;TEMA`) | `tema` | 60/57 | S=close, L=20 (reference default 9, unverified) | L | main/price | price | Y | H |
| `hma` | Hull MA (`STD;Hull%1MA`) | `hma` | 22/22 | S=close, L=20 | L | main/price | price | Y | H |
| `alma` | ALMA (reference built-in; exact `STD;` id not captured) | `alma` | 9/8 | S=close, L=9, offset=85 (%), sigma=6 (reference offset 0.85, sigma 6) | L | main/price | price | Y | M |
| `gmma` | GMMA (reference built-in; exact `STD;` id not captured) | `ema` loop | 72/11,23,35,47,59,71 | S=close; fixed 12,24,36,48,60,72 (reference GMMA uses 12 EMAs, lengths 3–60) | 6L | main/price | price | Y | M |

Notes: all Atlas MA defaults are 20 except ALMA 9; the SMA help page explicitly
says reference's default length is 9. Do not change Atlas defaults merely to match reference
without a product decision; record the difference and make defaults explicit per
study. HMA's declared 20 is below its first valid 22. GMMA is not a six-line
study in reference.

#### 3.8.2 Volatility and bands

| Study (id) | reference counterpart | Formula | Warm-up decl/first | Inputs (Atlas; reference delta) | Plots | Pane/scale | Units | Alert | Conf |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `bollinger` | Bollinger Bands (`STD;Bollinger_Bands`) | `bollinger` | 20/19 | S=close, L=20, mult=2 | 3L + fill | main/price | price | Y | H |
| `bbw` | Bollinger Bands Width (`STD;Bollinger_Bands_Width`) | `bollinger` then `(upper−lower)/abs(middle)*100` | 20/19 | S=close, L=20, mult=2 | L | sep/percent | Atlas `%`; reference width ratio/percent ambiguous | Y | M |
| `bbp` | Bollinger Bands %B (`STD;Bollinger_Bands_B`) | `(source−lower)/(upper−lower)*100` | 20/19 | S=close, L=20, mult=2 | L | sep/percent | Atlas `%`; reference %B normally 0..1 ratio | Y | M |
| `keltner` | Keltner Channels (`STD;Keltner_Channels`) | `keltner` | 20/19 | L=20, mult=2 (reference: EMA basis, separate ATR length, source, use-EMA, bands style) | 3L + fill | main/price | price | Y | M |
| `supertrend` | SuperTrend (reference built-in; exact `STD;` id not captured) | `superTrend` | 10/9 (line), 0 (direction) | L=10, mult=3 | L + C* | main/price | price + structural flag | Y (line only) | M |
| `psar` | PSAR (`STD;PSAR`) | `parabolicSar` | 2/0 | step=2%, max=20% | L | main/price | price | Y | H |

Notes: `keltner` uses the same `length` for the EMA and ATR; reference exposes a
separate ATR length (commonly 10) and a bands-style choice. `supertrend`'s
`direction` columns are a structural flag on a price pane; they are currently
alertable and included in scale collection. reference draws SuperTrend as a step-like
line with up/down coloring, not as a price-pane column series. PSAR is normally
plotted as dots/markers, not a connected line.

#### 3.8.3 Volume

| Study (id) | reference counterpart | Formula | Warm-up decl/first | Inputs (Atlas; reference delta) | Plots | Pane/scale | Units | Alert | Conf |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `volume` | Volume (chart series/indicator; no mapped `STD;` ID in captured map) | `bar.v` | 0/0 | colorByDirection=true (reference: color based on bar up/down or bar color; optional volume MA) | C | main band/volume | volume | Y | H |
| `vwap` | VWAP (`STD;VWAP`) | `volumeWeightedAveragePrice(bars, 0)` | 1/0 | S=close input exists but is **ignored**; math uses hlc3; anchor fixed 0 (reference: anchor Session/Week/…, source hlc3, bands 1–3) | L | main/price | price | Y | M |
| `avwap` | Anchored VWAP drawing (not an indicator) | `volumeWeightedAveragePrice(bars, anchor)` | 1/0 | anchor=first-bar (default) or visible-start; anchorTime selects a fixed bar (reference: user-selected bar) | L | main/price | price | Y (stable anchor) | L |
| `obv` | OBV (`STD;On_Balance_Volume`) | `onBalanceVolume` | 1/0 | none | L | sep/price | cumulative volume (signed) | Y | H |
| `cmf` | Chaikin Money Flow (`STD;Chaikin_Money_Flow`) | `chaikinMoneyFlow` | 20/19 | L=20 | H | sep/price | ratio −1..1 | Y | H |
| `cho` | Chaikin Oscillator (`STD;Chaikin_Oscillator`) | `chaikinOscillator` | 10/9 | fast=3, slow=10 | L | sep/price | AD units (signed) | Y | H |

Notes: Atlas `vwap` ignores its `source` input and never resets at a session
boundary; it is an all-history cumulative VWAP using `(h+l+c)/3` (hlc3) regardless
of the `source` value. reference's default anchor is Session and its default source is
`hlc3`; bands are part of the indicator. T05a changed AVWAP's default to a stable
`first-bar` anchor with an optional `anchorTime`; `visible-start` remains an
explicit option but is not the default. T05a moved OBV/CHO to signed price-domain
auto-scale, so negative values are no longer clipped.

#### 3.8.4 Profiles

| Study (id) | reference counterpart | Formula | Warm-up decl/first | Inputs (Atlas; reference delta) | Plots | Pane/scale | Units | Alert | Conf |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `vpvr` | Visible Range Volume Profile | `volumeProfile` typical price bins | 1/none | rows=24 (reference: rows/ticks-per-row, value area %, placement, width, POC/VA lines) | profile | sep/volume | price axis + volume magnitude | N | M |
| `vpfr` | Fixed Range Volume Profile (drawing/indicator) | `volumeProfile` over `to−lookback` | 1/none | rows=24, lookback=120 (reference: user-drawn fixed range) | profile | sep/volume | price axis + volume magnitude | N | L |
| `svp` | Session Volume Profile | `volumeProfile` over visible range | 1/none | rows=24 (reference: per-session blocks, session split/merge, VA %) | profile | sep/volume | price axis + volume magnitude | N | L |

Notes: all three share one implementation and differ only in range. `svp` is not
session-aware. Value area uses `<=70%` and excludes the crossing bin. There are
no VAH/VAL lines, no developing POC/VA, no per-session split/merge, no poor
high/low/single prints, and no row-size/ticks-per-row input. Profiles are
declared separate panes even though the renderer treats their vertical axis as
price. **None of these three has a plot array, so none is a plot-alert operand
today.** Do not describe them as “alert values from a different range”; the
correct statement is “no alertable plot exists until a profile plot model is
added.”

#### 3.8.5 Breadth and session

| Study (id) | reference counterpart | Formula | Warm-up decl/first | Inputs (Atlas; reference delta) | Plots | Pane/scale | Units | Alert | Conf |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `highlow52` | 52 Week High/Low (reference built-in not confirmed) | `rollingHigh/Low(252)` | 252/251 | lookback=252 bars (reference: 52-week calendar/period semantics unverified) | 2L | main/price | price | Y | M |
| `levels` | No direct reference built-in | all-history high/low + pivot(last close) | 1/none | none | 5 levels | main/price | price | N | L |
| `pivots` | Pivot Points Standard (`STD;Pivot%1Points%1Standard`) | `previousSessionLevels` + classic formulas | 1/none | none (reference: method, timeframe, P/R1–R3/S1–S3, mids) | 5 levels | main/price | price | N | M |
| `orb` | No direct reference built-in | first N bars of each session high/low | 3/0 | bars=3 (reference: no built-in ORB) | 2L | main/price | price | Y | L |
| `bases` | No direct reference built-in (legacy platform-style) | `baseSeries` `(highestClose−lowestClose)/abs(close) <= tol` | 20/19 | lookback=20, tolerance=2% | C* | sep/price | 0/1 flag | N | L |

Notes: `pivots` only draws the last bar's previous-session levels, not a
per-session step series. `levels` is O(n) per evaluation and has only five
levels. `orb` uses session day keys, not exchange opening-range conventions.
`bases` is a boolean flag on a percent scale; its compression test uses the
highest/lowest **close** over the lookback, not bar high/low. On a fixture with
no bases it emits all zeros, which is also a scale edge case.

#### 3.8.6 Trend/cloud

| Study (id) | reference counterpart | Formula | Warm-up decl/first | Inputs (Atlas; reference delta) | Plots | Pane/scale | Units | Alert | Conf |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `ichimoku` | Ichimoku Cloud (`STD;Ichimoku%1Cloud`) | `average(rollingHigh/Low)` + `shiftForward(base)` | 77/8,25,51,77 | conversion=9, base=26, span=52 (reference: displacement 26, chikou) | 4L + fill | main/price | price | Y | M |

Notes: no chikou/lagging span; no forward projection beyond the last bar; spanB
first valid at 77 while declared warm-up is 52. reference's cloud is projected 26 bars
ahead and includes the lagging span.

#### 3.8.7 Momentum

| Study (id) | reference counterpart | Formula | Warm-up decl/first | Inputs (Atlas; reference delta) | Plots | Pane/scale | Units | Alert | Conf |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `rsi` | RSI (`STD;RSI`) | `rsi` (Wilder) | 14/14 | S=close, L=14 (reference: smoothing/divergence inputs) | L | sep/bounded | 0..100 | Y | H |
| `macd` | MACD (`STD;MACD`) | `macd` | 35/25,33,33 | S=close, fast=12, slow=26, signal=9 (reference: simple-MA toggles) | 2L + H | sep/price | price difference | Y | H |
| `stochastic` | Stochastic (`STD;Stochastic`) | `stochastic` | 14/13,15 | L=14, smooth=3 (reference: %K/%D smoothing inputs) | 2L | sep/bounded | 0..100 | Y | H |
| `stochrsi` | Stochastic RSI (`STD;Stochastic_RSI`) | `stochasticOf(rsi(...))` | 29/27,29 | rsiLength=14, L=14, smooth=3 | 2L | sep/bounded | 0..100 | Y | M |
| `cci` | CCI (`STD;CCI`) | `cci` | 20/19 | L=20 | L | sep/price | unbounded index | Y | H |
| `dmi` | DMI (`STD;DMI`) | `adx` | 27/27 | L=14 | 3L | sep/bounded | 0..100 | Y | H |
| `tsi` | TSI (reference built-in; exact `STD;` id not captured) | `tsi` | 38/37 | S=close, long=25, short=13 | L | sep/price | −100..100 | Y | H |
| `roc` | ROC (`STD;ROC`) | `rateOfChange` | 12/12 | S=close, L=12 | H | sep/percent | % | Y | H |
| `crsi` | Connors RSI (`STD;Connors_RSI`) | `compositeRsi` | 100/100 | S=close (reference: RSI length 3, streak 2, rank 100) | L | sep/bounded | 0..100 | Y | H |
| `wpr` | Williams %R (`STD;Willams_R`) | `williamsR` | 14/13 | L=14 | L | sep/price | −100..0 | Y | H |

Notes: T05a fixed the old StochRSI window (K/D now 27/29), moved MACD/CMF to
price-domain (no `%`), and moved WPR/TSI/CCI to a signed price-domain auto-scale.
ADX now uses standard Wilder: null through 26, seed at 27. The historical
pre-T05a behavior is retained in §2.5 for comparison. See §5.0.

#### 3.8.8 ATR

| Study (id) | reference counterpart | Formula | Warm-up decl/first | Inputs (Atlas; reference delta) | Plots | Pane/scale | Units | Alert | Conf |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `atr` | ATR (`STD;Average_True_Range`) | `atr` (Wilder) | 14/13 | L=14 | L | sep/price | price | Y | H |

### 3.9 Cross-family observations

1. **Warm-up metadata is now corrected for HMA/Ichimoku/StochRSI but remains
   inconsistent elsewhere.** HMA declares 22, Ichimoku 77 (per-plot
   8/25/51/77), and StochRSI 29 (K/D 27/29). Some studies still declare “bars
   required” (`sma` 20 for first index 19), some declare “first index” (`rsi` 14
   for first index 14), and some are conservative (`macd` 35 vs 33). No
   evaluation/validation path consumes `StudyDefinition.warmup`; at HEAD it is
   only copied into public study metadata (`chart.ts:4148`).
2. **The scale enum conflates value domain and presentation.** `percent` is used
   for true percentages (ROC), ratios (CMF), price differences (MACD), and a
   ×100 %B. `volume` is used for magnitude (volume), signed cumulative series
   (OBV), and AD units (CHO). `bounded` assumes 0..100 for every bounded study.
3. **Structural outputs are first-class plots.** `supertrend.direction` and
   `bases.base` are columns with numeric values, included in scale collection and
   alertable. reference would model these as non-visual/technical or as style metadata.
4. **Profiles are a separate subsystem in Atlas but a price-pane overlay family
   in reference.** The current `StudyResult.profile` (bins/POC/VAH/VAL) is a good start
   but lacks row size, value-area configuration, developing values, and session
   splitting.
5. **reference's client is a merge/render client; Atlas's client is the calculator.**
   This is the root of the runtime gap: Atlas has no incremental result contract,
   so every append/config change is a full recompute; with a viewport study
   present, pan/zoom also becomes a full recompute.
6. **ADX is now standard Wilder in T05a.** The pre-fix code emitted a single DX
   as ADX at index 14; the implementation now nulls through 26, seeds at 27 with
   the mean of DX[14..27], and Wilder-smooths after. See §5.0 and G41.

## 4. Atlas gap map

Severity: `P0` blocks correctness/parity; `P1` blocks production-grade behavior
or verifier gates; `P2` cleanup/dead code. “Test” names are proposed, not
existing.

### 4.1 Contract and metadata

| ID | File/function | Current behavior | Required change | Test |
| --- | --- | --- | --- | --- |
| G01 P0 | `src/core/study-types.ts:23-45` `StudyPlotType` | Visual types + `bgcolor`/`barcolor`; no `alertcondition`, `data`, `dataoffset`, palette/colorer variants | Add the reference plot taxonomy needed by Atlas: visual, colorer/bar-colorer, data/dataoffset, alertcondition; normalize legacy names | `study-taxonomy.test.ts` |
| G02 P0 | `study-types.ts:99-148` `StudyPlotSchema` | Per-plot `format` exists (`:146`) and is used by legend/price labels, but there is no `display` bitmask, `alertable`, `version`, `isPriceStudy`, or ratio/flag domain; the pane scale ignores `format` | Add descriptor metadata; default display `All`; explicit `alertable`; versioned descriptors; enforce format in the scale/paint path | `study-descriptor.test.ts` |
| G03 P0 | `study-types.ts:568-584` `studyPlotContributesToScale`, `studyPlotIsAlertable` | Type heuristics; `columns` allowed; hidden/structural outputs not considered | Classify by descriptor metadata + display target; exclude non-visual/structural; explicit alert conditions | `study-output-policy.test.ts` |
| G04 P1 | `study-types.ts:593-611` `formatStudyValue` | Formatter chosen by `StudyScale`; fixed 2 decimals/percent/bounded | Split value domain (`price/percent/ratio/volume/count/flag`) from format (`price/percent/volume/number`); use symbol price precision and study/plot format | `study-format.test.ts` |
| G05 P1 | `study-types.ts:380-385` `warmup` | Declared but not consumed by evaluation/validation; inconsistent meaning; at HEAD only copied into public metadata (`chart.ts:4148`) | Define `warmup(inputs)` per plot as first-valid offset or bars-required; enforce in fixtures; expose to runtime for tail start | `study-warmup.test.ts` |
| G06 P1 | `study-types.ts:632-718` `effectiveStudyConfig` | Study-level `labelsOnPriceScale`; no per-plot display; pane/scale warning only | Per-plot display target and price-label policy; keep study-level defaults; expose resolved display mask | `study-config.test.ts` |
| G07 P2 | `study-types.ts:757-775` `StudyRuntimeInput/Result` | Runtime input has bars/visible/inputs; no revision, source mode, or changed range | Add `revision`, `sourceMode`, `changedRange`, `tailStart`, `checkpoints`; result includes `updatedFrom`/`lastBar` | `study-runtime-contract.test.ts` |

### 4.2 Runtime, cache, worker

| ID | File/function | Current behavior | Required change | Test |
| --- | --- | --- | --- | --- |
| G08 P0 | `src/core/study-engine.ts:38-99` `evaluate/evaluateOne` | Sequential synchronous full evaluation; no cache/revision | Add per-study cache lookup and revision identity; return cached evaluation when key unchanged | `study-cache.test.ts` |
| G09 P1 | `study-engine.ts:121-150` `normalizeResult` | Slices to length; no padding; no `na` policy | Pad/truncate deterministically; preserve `null`; reject non-finite or map to `null` per policy | `study-normalize.test.ts` |
| G10 P2 | `study-engine.ts:153-184` `StudyGraph.order` | Inert; no `requires` in definitions | Either declare dependencies and use the graph, or remove the dead path | `study-graph.test.ts` |
| G11 P0 | `study-engine.ts:217-284` `StudyWorkerClient` | Unused; full bar copy; no cancel/timeout/revision/transfer; pending leak | Implement worker protocol in §5.1; coalesce by study; cancel superseded; transfer arrays; drop stale | `study-worker.test.ts` |
| G12 P0 | `src/chart.ts:1473-1503` (baseline `0392189`; HEAD `1679-1705`) `_evaluateStudies` | Key includes visible range; evaluates all studies; always `_sourceBars()`; hidden studies evaluated | Key on `calcRevision`; evaluate only dirty studies; honor `studySource`; skip invisible | `study-invalidation.test.ts` |
| G13 P0 | `src/chart.ts:3891-3899` (baseline; HEAD `4303-4311`) `pushBar` | Full recompute on every tick | Tail update for append/replace; only dirty studies | `study-tail.test.ts` |
| G14 P1 | `src/chart.ts:1738-1746` (baseline; HEAD `2001-2008`) `_updateScales` | Any viewport study triggers `_evaluateStudies`; key causes all studies | Recompute only viewport-dependent studies; separate scale recompute from evaluation | `study-viewport.test.ts` |
| G15 P0 | `src/core/chart-types.ts:132`, `:192-196`, `:581` | HA `studySource="source"`; sequence mapping mismatched with evaluation | HA → `"display"`; pass display bars when `studySource==="display"`; pass study-space visible range; keep `studyIndexAt` | `study-source-display.test.ts` (T01 G8/G10) |

### 4.3 Mathematics and units

| ID | File/function | Current behavior | Required change | Test |
| --- | --- | --- | --- | --- |
| G16 P0 | `study-definitions.ts:128-149` `stochasticOf` | Ignores nulls in the window; StochRSI K at 14 | Require `length` valid values; first K after RSI warm-up + length−1; D after smooth−1 | `study-stochrsi.test.ts` |
| G17 P0 | `study-math.ts:614-659` `volumeProfile` | 70% excludes crossing bin; no row size/VA config; POC tie by lowest price; no session split | Include crossing row; configurable VA %; deterministic POC tie rule; row size/ticks; session-aware profile API | `study-profile.test.ts` |
| G18 P0 | `study-math.ts:510-523` `volumeWeightedAveragePrice` | Anchor index only; no session reset/bands/source | Accept anchor predicate/session, source series, optional stdev bands; stable anchor identity | `study-vwap.test.ts` |
| G19 P0 | `study-definitions.ts:466-478` `vwap` | Ignores `source`; anchor 0 | Use source input; session anchor default; expose bands if in scope | `study-vwap-config.test.ts` |
| G20 P0 | `study-definitions.ts:480-500` `avwap` | Anchor `visible.from` changes on pan | Anchor by bar time/id; stable across viewport; interactive anchor in T08 | `study-avwap.test.ts` |
| G21 P1 | `study-definitions.ts:645-668` `ichimoku` | No chikou; forward spans truncated | Add lagging span; project spans forward 26 bars in render/result; warm-up per plot | `study-ichimoku.test.ts` |
| G22 P1 | `study-definitions.ts:671-695` `pivots` | Last bar only; 5 levels; O(n) scan | Per-session step series; P/R1–R3/S1–S3 + mids/methods; cache session levels | `study-pivots.test.ts` |
| G23 P1 | `study-definitions.ts:310-327` `gmma` | 6 EMAs at 12/24/36/48/60/72 | 12 EMAs at reference GMMA lengths; short/long color groups | `study-gmma.test.ts` |
| G24 P1 | `study-definitions.ts:404-418` `keltner` | ATR period = EMA length; no source/MA/bands style | Separate ATR length (default 10), source, EMA/SMA toggle, ATR/high-low bands | `study-keltner.test.ts` |
| G25 **P0** | `study-definitions.ts:420-433` `supertrend` | Direction columns on a main price pane; alertable; `collectStudyScaleValues` includes 0/1, so the main price axis includes 0 | Model direction as non-visual/structural; exclude from scale and alerts **before** broader render-item work; plot line as step/colored | `study-supertrend.test.ts` |
| G26 P1 | `study-definitions.ts:739-756` `bases` | 0/1 flag on percent scale | Count/flag domain; format as boolean/flag; no percent axis | `study-bases.test.ts` |
| G27 P1 | `study-definitions.ts:773-790` `macd` | `percent` scale | Price-difference domain; no `%`; optional zero line | `study-macd-units.test.ts` |
| G28 P1 | `study-definitions.ts:617-629` `cmf` | `percent` scale | Ratio domain (−1..1); no `%` unless a percent variant is explicit | `study-cmf-units.test.ts` |
| G29 P1 | `study-definitions.ts:353-401` `bbw/bbp` | ×100 and `%` | Decide reference-compatible ratio vs percent; expose unit in descriptor; fixtures | `study-bb-units.test.ts` |
| G30 P0 | `study-definitions.ts:605-643` `obv/cho` | `volume` scale forces 0..max | Signed autoscale (min..max) for cumulative/oscillator series | `study-signed-scale.test.ts` |
| G31 P0 | `study-definitions.ts:824-927` `cci/tsi/wpr` | `bounded` forces 0..100 | Per-study domain: CCI auto, TSI −100..100, WPR −100..0 | `study-bounded-domains.test.ts` |
| G32 P1 | `study-definitions.ts:556-573` `highlow52` | Rolling 252 bars | Define 52-week semantics by timeframe/session; or rename to “252-bar high/low” | `study-52w.test.ts` |
| G33 P2 | `study-definitions.ts:575-602` `levels` | All-history scan per evaluation; 5 lines | Cache session/range extremes; define level set and method | `study-levels.test.ts` |

### 4.4 Render, hit-test, legend, alerts

| ID | File/function | Current behavior | Required change | Test |
| --- | --- | --- | --- | --- |
| G34 P0 | `src/render/study-renderer.ts:1115-1265` `drawStudy` | Paint-only; computes geometry inline; synthetic OHLC has a separate main-pane path (`:782-808`) | Build shared render items; paint consumes items; synthetic series is just another item | `study-render-items.test.ts` |
| G35 P0 | `src/render/study-hit-test.ts:95-256` `hitTestStudyPlot` | Recomputes geometry independently; may diverge from paint | Hit-test consumes the same render items; add bounds/segment tests | `study-hit-parity.test.ts` |
| G36 P1 | `study-renderer.ts:306-334` `drawProfile` | Bins right-aligned to `plotRight` with width `max(40, plotRight*0.22)` + dashed POC only | VAH/VAL lines, value-area shading, developing POC/VA, placement/width, per-session blocks | `study-profile-render.test.ts` |
| G37 P1 | `study-legend.ts:48-135` `studyLegendRows` | Lists hidden plots; primary value only; profile POC only | Honor per-plot display targets; omit hidden plots from status line; expose VAH/VAL/POC rows; use descriptor format | `study-legend.test.ts` |
| G38 P0 | `study-alert.ts:65-144` `createStudyPlotResolver` | Full recompute per alert; `visible {0,last}`; structural plots allowed; AVWAP anchor changes from `visible.from` to bar 0; profiles have no plots | Reuse runtime/cache with a stable alert context: full history for scalar studies, stable anchor identity for AVWAP, no live viewport, no profile operands until a profile plot model exists; enforce alertable descriptor; reject structural/hidden | `study-alert-policy.test.ts` |
| G39 P1 | `src/render/study-renderer.ts:1282-1327` `studyPriceLabels`; getter `chart.ts:3658` baseline / `3948` HEAD | Study-level labels; main pane only | Per-plot `PriceScale` display target; support separate-pane labels if reference does | `study-price-labels.test.ts` |
| G40 P2 | `src/render/study-scale.ts:65-81` `applyStudyScaleRange` | Unused duplicate of renderer scale logic; bounded/volume rules wrong | Delete or make it the single scale implementation used by renderer and chart | `study-scale-single-source.test.ts` |
| G41 P0 | `study-math.ts:288-348` `adx` | Emits a single DX as ADX at index 14 (`dxCount === 1 → adxOut[i] = dx`), then simple-averages DX until index 27 and Wilder-smooths after | Default to standard Wilder: null through index 26; seed ADX at 27 with the mean of DX[14..27]; Wilder recurrence after 27. Do not keep the single-DX seed unless a product decision explicitly changes the declared warm-up and documents it. Add a fixture for first-valid ADX and seed value | `study-adx.test.ts` |

**T05a closure status.** Closed in T05a: G16 (StochRSI window), G25 (Supertrend
direction), G26 (Bases flag), G27 (MACD units), G28 (CMF units), G30 (signed
OBV/CHO scale), G31 (WPR/TSI/CCI domains), G41 (ADX seed). Partial: G01–G07
(descriptor/taxonomy/metadata present; chart/render consumers not wired), G29
(BBP/BBW unit metadata declared; ratio-vs-percent parity still live-blocked).
Remaining for T05b: G08–G15 (runtime/cache/source-display), G17–G24 and G32–G39
(math/profile/render/alerts), G40 cleanup.

## 5. Implementation plan and T05a log

This section contains the T05a implementation record and the remaining T05b
design. T05b is implemented incrementally; see the worker and profile records
in §11–12 and earlier T05b sections.

### 5.0 Implementation log — T05a

| Field | Value |
| --- | --- |
| Commit(s) | none |
| Files changed | `src/core/study-types.ts`, `src/core/study-definitions.ts`, `src/core/study-math.ts`, `src/core/study-alert.ts`, `docs/parity/T05-studies.md` |
| Tests added | `tests/unit/study-warmup.test.ts`, `study-adx.test.ts`, `study-units.test.ts`, `study-taxonomy.test.ts`, `study-revision.test.ts`, `study-alert-policy.test.ts` |
| Tests changed | `tests/unit/study-config.test.ts` (MACD now price-domain, not percent) |
| Verification | typecheck PASS; full unit/integration suite PASS (379 tests at the time of the run); targeted study suite PASS; `demo:check` PASS at 572.3 KiB / 576 KiB; visual smoke 5/5 and repeat 25/25 after the intentional T02 10/8 margin golden refresh |
| Local-only evidence | pinned bundle hashes/offsets; Atlas 41-study probe outputs; no durable fixture file |

T05a implemented:

1. **Descriptor/taxonomy.** Added `StudyPlotDisplayTarget` (None/Pane/
   DataWindow/PriceScale/StatusLine/PineScreener/All), `StudyOutputKind`,
   `StudyValueDomain`, `StudyValueFormat`, `StudyViewportDependency`,
   per-plot `display`/`alertable`/`structural`/`valueDomain`/`unit`/`warmup`,
   and per-study `version`/`valueDomain`/`unit`/`plotWarmup`/`alertable`/
   `viewportDependency`. Added `studyPlotDisplay`, `studyPlotOutputKind`,
   `studyPlotIsNonVisual`, `studyPlotIsStructural`, `studyPlotWarmup`,
   `studyValueDomain`, `studyPlotIsAlertableForInstance`.
2. **Warm-up.** HMA 22; Ichimoku 77 with per-plot 8/25/51/77; StochRSI 29 with
   per-plot 27/29. `stochasticOf` now requires a complete finite window, so the
   old synthetic %K=50 at index 14 is gone.
3. **Units/scale.** WPR/TSI/CCI/OBV/CHO moved from clipped `bounded`/`volume`
   to auto-scaled `price` with explicit oscillator/volume domains; OBV/CHO
   legend format is `volume`; MACD/CMF moved to price-domain (no `%`); BBP/BBW
   are explicitly declared percent series; Bases is a price/flag series with
   precision 0. This is a **visible change** (see below).
4. **ADX.** Standard Wilder: null through index 26, seed at 27 with the mean of
   DX[14..27], Wilder recurrence after 27. The old single-DX value at 14 is gone.
5. **Alert policy.** Profiles/levels/pivots are `alertable:false`; SuperTrend
   direction and Bases base are structural, non-visual, non-alertable; hidden
   instance/plot outputs are rejected by `studyPlotIsAlertableForInstance`.
   AVWAP defaults to a stable `first-bar` anchor and accepts `anchorTime`; the
   alert resolver rejects non-alertable definitions and no longer depends on a
   live viewport for AVWAP.
6. **Revision metadata.** Added `StudyRevisionMetadata` /
   `StudyRevisionContext` and a pure `studyRevisionMetadata()` helper. It keeps
   style/display in `renderRevision` only, uses anchor ID for `"anchor"`, and
   visible range for `"visible-range"`. It is **not wired** to chart evaluation
   or `preparedRevision`.

**Policy-only in T05a (production wiring is T05b).** `studyAlertAnchorId`,
`studyInstancePlotIsAlertable`, the `visible-start` AVWAP alert rejection, and
the hidden-plot rejection are helpers/tests, not the live chart path.
`createStudyPlotResolver` has no viewport and still accepts a `visible-start`
AVWAP request unless T05b wires the policy; `chart.ts` still uses its existing
descriptor filter. The `visible-start` revision key (`calcRevision` anchorId) is
also T05b: chart evaluation does not call `studyRevisionMetadata` yet.

**Visual changes to report; T05a did not regenerate any golden (T02 separately
refreshed the 10/8 margin goldens):**

- AVWAP default anchor changed from `visible-start` to `first-bar` (the line no
  longer moves when panning; `anchorTime` selects a fixed bar).
- StochRSI %K/%D now begin at 27/29 instead of 14/16.
- ADX values in 14–26 become `null`; the first ADX appears at 27 and subsequent
  values use Wilder smoothing.
- WPR/TSI/CCI/OBV/CHO panes no longer clip at 0..100/0..max; MACD/CMF/Bases
  legends and axes no longer show `%`; BBP/BBW remain percent.
- SuperTrend direction and Bases base no longer contribute to autoscale or
  alerts.

**Remaining for T05b at the time of the T05a log:** source/display wiring
(`studySource`, study-space visible, HA/sequence), runtime cache/tail wiring,
worker protocol, profiles/render items, chart/render integration, live
five-study matrix and reference-default parity. Source/display, cache/viewport,
profiles, the worker protocol, and chart worker wiring have since landed; the
incremental tail, shared render items, and live parity remain. `demo:check` now passes at 572.3 KiB / 576 KiB; visual smoke is 5/5 and
repeat 25/25 after the intentional T02 10/8 margin golden refresh. T05a did not
regenerate any golden.


### 5.1 Target StudyRuntime / cache / render-item design

#### 5.1.1 Descriptor and instance

```text
StudyDescriptor {
  id, version, name, shortName, category
  pane: "main" | "separate" | "auto"
  valueDomain: "price" | "percent" | "ratio" | "volume" | "count" | "flag"
  defaultFormat: "price" | "percent" | "volume" | "number"
  precision: number | "auto"
  isPriceStudy: boolean
  inputs: StudyInputSchema[]
  plots: StudyPlotSchema[]   // id, type, title, display: bitmask, alertable, format, valueShape, style
  warmup(inputs): Record<plotId, number>  // first finite index per plot; multi-plot studies differ
  calculate(ctx, inputs): StudyResult
}

StudyInstance {
  id, type, version
  inputs
  visible
  paneId, scaleId, noScale
  plots: Record<plotId, { display?: bitmask, type?, color?, width?, visible?, ... }>
}
```

`display` defaults to `All` for visual plots and `None` for structural/colorer
outputs. `alertable` defaults to `true` only for scalar visual plots; it is
`true` for explicit `alertcondition` outputs and `false` for colorers/data/
profiles/levels/drawings.

#### 5.1.2 Revision identity (calculation vs presentation)

Reuse T01's `preparedRevision` as the **data revision**. Do not put style or
display overrides into the calculation key.

```text
dataRevision = preparedRevision
  // T01: datasetEpoch, windowRevision, chartStyleOptions, studySource,
  //      sessionId, replayCursor

viewportRevision = H(visibleRangeInStudySpace)
  // only for viewportDependency === "visible-range"

styleRevision = H(
  theme,
  layout,
  DPR,
  paneId,
  scaleId,
  canonical(instance.plots),   // type/color/width/display/visible overrides
  instance.visible
)

calcRevision = H(
  dataRevision,
  instance.id,
  instance.type,
  descriptor.version,
  canonical(instance.inputs),
  viewportDependency === "visible-range" ? viewportRevision : "",
  viewportDependency === "anchor" ? resolvedAnchorId : ""
)

renderRevision = H(calcRevision, styleRevision)
```

Rules:

- `instance.plots` is **presentation only**. A color, width, plot-type, display
  mask, or visibility change updates `styleRevision`/`renderRevision` and must
  not recalculate values.
- `instance.inputs` and `descriptor.version` are math. They change
  `calcRevision`.
- `dataRevision` changes recalculate every study; a prepend also shifts indices.
- `viewportDependency` is per study:
  - `"none"` — ordinary scalar studies; pan/zoom never recalculates.
  - `"visible-range"` — `vpvr`, `vpfr`, `svp`; the study-space visible range is
    part of `calcRevision`.
  - `"anchor"` — `avwap`; the stable anchor ID is part of `calcRevision`, never
    the visible range. Panning does not change the anchor.
- Hidden/invisible studies keep their cache; visibility is render-only.

#### 5.1.3 Cache states

```text
StudyCacheEntry {
  key: calcRevision
  status: "empty" | "running" | "ready" | "error"
  result: StudyResult
  firstValidIndex: Record<plotId, number>
  lastValidIndex: Record<plotId, number>
  computedFrom: number
  computedTo: number
  inputHash
  durationMs
  error: StudyError | null
}

StudyRenderCacheEntry {
  key: renderRevision
  items: StudyRenderItem[]
  labels: StudyPriceLabel[]
}
```

Rules:

- `calcRevision` unchanged → reuse result; no calculation.
- `renderRevision` unchanged → reuse render items.
- Style/display/visibility/pane/scale/theme/layout/DPR change → reuse result;
  rebuild render items only.
- `instance.inputs` or descriptor version change → full recompute for that study.
- `dataRevision` change → invalidate; use the tail path for append/last-bar
  replacement and a full recompute for prepend/backfill/symbol change. A prepend
  shifts indices, so do not attempt a tail splice.
- `viewportDependency === "visible-range"` and the study-space visible range
  changed → recompute **that study only**.
- `viewportDependency === "anchor"` and the anchor ID changed → recompute that
  study; pan does not change it.
- study invisible → keep cache, skip evaluation/render work.
- error → keep last good result if policy allows, mark stale; otherwise empty.

#### 5.1.4 Incremental tail algorithm

For append or last-bar replacement:

```text
changedFrom = min(previousLength, changedIndex)
tailStart = max(0, changedFrom - maxWarmup - checkpointInterval)
```

- Recursive studies (EMA, RSI, ATR, ADX, SuperTrend, PSAR, MACD, TSI, CRSI)
  keep a checkpoint every `checkpointInterval` bars (suggest 256) containing the
  minimal recursive state. Restart from the checkpoint at or before `tailStart`.
- Window studies (SMA, WMA, rolling high/low, stochastic, CCI, OBV, CMF, CHO,
  ROC, WPR) can recompute the window from `tailStart` without checkpoints.
- Recompute `[tailStart, end]`, splice into the cached arrays, update
  `firstValidIndex`/`lastValidIndex`, and return `updatedFrom = tailStart`,
  `lastBar = true`.
- If the append changes length, `tailStart` is still valid; if a prepend/backfill
  occurs, invalidate full (T01 E15 shows reference platform reloading studies on
  count-based backfill).
- Viewport-dependent studies are not tailed on pan:
  - `vpvr`, `vpfr`, `svp`: **append or replace also requires a full aggregate
    recompute**, not a tail, because the profile is a visible-window aggregate.
    Recompute when the study-space visible range changes.
  - `avwap`: recompute only when its stable anchor ID changes; an append extends
    the cumulative series from the last checkpoint, and pan does not change the
    anchor.

#### 5.1.5 Worker protocol

```text
Request {
  protocolVersion: 1
  requestId, revision: calcRevision, studyId, type, version
  mode: "full" | "tail"
  inputs
  source: {
    symbol, timeframe, sessionId, chartType, studySource
    bars: column arrays (o,h,l,c,v,t) as transferable ArrayBuffers
    length, sourceIndex?   // sourceIndex only for display→source mapping
  }
  viewport?: { visible: VisibleRange }   // only for visible-range studies
  anchorId?: string                     // only for anchored studies
  tailStart?
  checkpoints?
}

Response {
  requestId, revision, studyId
  updatedFrom, lastBar
  plots: Record<plotId, { values: Float64Array, colors?, texts?, open?, high?, low?, close? }>
  nonseries?: { profile?, levels?, bands?, drawings? }
  error?: StudyError
  durationMs
}
```

- One worker per chart (or a pool of two: interactive + background).
- Coalesce requests by `studyId`; a newer `calcRevision` cancels the in-flight
  one.
- Drop responses whose `revision` is not current.
- Transfer `ArrayBuffer`s; do not structured-clone the full bar array per request.
- Timeout (suggest 5 s interactive, 30 s full) → error state; no pending leak.
- Native fallback must produce identical results; parity test compares arrays at
  `1e-9` (exact math) and `1e-6` (recursive).

#### 5.1.6 Render items

```text
StudyRenderItem =
  | { kind:"path", plotId, paneId, scaleId, points: Float32Array, style, z }
  | { kind:"columns", plotId, ..., slots: Float32Array, style, z }
  | { kind:"marker", plotId, ..., x, y, shape, size, style, z }
  | { kind:"fill", plotId, ..., polygons, style, z }
  | { kind:"profileBin", plotId, ..., price, volume, width, style, z }
  | { kind:"level", plotId, ..., value, label, style, z }
  | { kind:"label", plotId, ..., x, y, text, style, z }
```

Each item carries `displayTargets`, `alertable`, `bounds`, and `paneId`.
`drawStudy*` and `hitTestStudyPlot` consume the same items. This is the roadmap's
“shared render items for paint/hit” requirement and removes the duplicate
geometry in `study-hit-test.ts`.

**reference platform adjustment (2026-10-25, §13):** the target is not one chart-wide
switch over a single geometry union. Reference platform creates one pane view per study
plot; each view owns its item array and returns a plot-type renderer. The
renderer owns both `draw` and `hitTest` over that array, and composite hit
testing walks views in reverse with an explicit target priority. Atlas should
keep the common item envelope below for source/cache ownership, but implement
per-plot views and renderer-owned draw/hit rather than centralizing all geometry
in `drawStudyEvaluations`.

#### 5.1.7 Invalidation matrix

| Change | Calculation | Render items | Notes |
| --- | --- | --- | --- |
| Append bar | Tail for ordinary visible studies; **full aggregate** for `vpvr`/`vpfr`/`svp` | Yes | `lastBar=true`; no tail for visible-window profiles |
| Replace last bar | Tail for ordinary studies; **full aggregate** for `vpvr`/`vpfr`/`svp` | Yes | `dataRevision` increments even if length/endpoints unchanged |
| Prepend/backfill | Full | Yes | Index shift; T01 E15 reload behavior |
| Symbol/timeframe/session | Full | Yes | New `dataRevision` |
| Chart type / studySource | Full | Yes | T01 G8/G10 |
| Study input | Full for that study | Yes | New `calcRevision` |
| Descriptor version | Full for that study | Yes | New `calcRevision` |
| Plot style/color/width/type/display | None | Yes | `styleRevision`/`renderRevision` only |
| Visibility off/on | None (keep cache) | Yes | `styleRevision` only; skip paint/hit |
| Pane/scale assignment | None | Yes | `styleRevision`/layout only |
| Pan/zoom, ordinary study | None | No (paint clips) | `viewportDependency:"none"` |
| Pan/zoom, `vpvr`/`vpfr`/`svp` | That study only | Yes | `viewportDependency:"visible-range"` |
| Pan/zoom, `avwap` | None | No (paint clips) | Stable anchor; `viewportDependency:"anchor"` |
| AVWAP anchor change | That study only | Yes | New `anchorId` in `calcRevision` |
| Theme/DPR/resize | None | Yes | `styleRevision` only |
| Replay cursor | Full or truncate | Yes | No look-ahead |
| Alert definition change | None for study | No | Re-evaluate operand against stable alert context; no live viewport |

### 5.2 File-by-file change list (proposed)

| Area | Files | Work |
| --- | --- | --- |
| Contract | `src/core/study-types.ts` | Descriptor/instance/display/alertable/format/domain/warmup |
| Engine/cache | `src/core/study-engine.ts` | Revision key, cache, dirty set, normalize policy |
| Worker | `src/core/study-engine.ts` + new worker entry | Protocol, cancellation, transfer, timeout, parity |
| Source/display | `src/chart.ts`, `src/core/chart-types.ts` | `studySource`, study-space visible, HA/sequence |
| Definitions | `src/core/study-definitions.ts`, `src/core/study-math.ts` | Formula/default/unit/profile/VWAP/AVWAP/Ichimoku/Pivots/GMMA/Keltner/StochRSI/ADX |
| Scale | `src/render/study-scale.ts`, `src/render/study-renderer.ts` | Single scale source; signed/bounded domains; profile axis |
| Render | `src/render/study-renderer.ts`, `src/render/study-plot-path.ts`, new render-items module | Shared geometry |
| Hit-test | `src/render/study-hit-test.ts` | Consume render items |
| Legend | `src/core/study-legend.ts` | Display targets, formats, profile rows |
| Alerts | `src/core/study-alert.ts`, `src/chart.ts` | Descriptor policy, revision/stale, stable alert context (no live viewport) |
| Tests | `tests/unit/study-*.test.ts`, new fixtures | Warm-up, units, gaps, zero division, source/display, worker parity |

### 5.3 Numeric fixture and test plan

#### 5.3.1 Fixture families

| Family | Fixture | Assertions |
| --- | --- | --- |
| MA basics | Closes `[1,2,3,4,5,6]`, SMA3/EMA3/WMA3 | Exact arrays; null prefix; seed behavior; weights |
| Recursive warm-up | 120 bars, EMA/RSI/ATR/ADX/MACD/TSI/SuperTrend/PSAR | First finite index equals the §3.8 table; tail equals full |
| ADX seed | 80 bars with known TR/DM; period 14 | Null through index 26; seed ADX at 27 = mean(DX[14..27]); Wilder recurrence after 27; plus/minus DI at 14 |
| Long warm-up | 400 bars, HMA20, Ichimoku, CRSI, 52W | HMA first 22; Ichimoku spanB 77; CRSI 100; 52W 251 |
| Gaps | Bars with a missing/NaN value, zero volume, zero range | Null policy; recursive restart; no NaN leaks |
| Zero division | Flat high=low; volume 0; previous close 0; basis 0; upper=lower | RSI/Stoch/WPR/CCI/BBW/BBP/CMF/ROC/TSI/VWMA/VWAP explicit expected values; policy table §5.3.5 |
| Units | MACD, CMF, BBP, BBW, Bases, ROC | Formatter output; no `%` for price-difference/ratio; flag not `%` |
| Signed scale | OBV, CHO, TSI, WPR, CCI | Autoscale min/max; no clipping; pane transform |
| Profiles | 30 bars, known volume distribution; zero range; 70% boundary | POC, VAH, VAL, crossing-row inclusion, tie rule, empty; no alert operand |
| Sessions | Two sessions, gap, opening range, previous-day pivots | SVP per session; pivots step lines; ORB reset |
| Source/display | Candle, HA, Renko, Kagi, P&F, line-break | Study uses display bars; legend/hover maps; sequence arrays align |
| Hidden/structural | `bgcolor`, `barcolor`, `direction`, `base`, `alertcondition`, hidden plot | Scale/legend/label/alert policy |
| Worker | Full vs tail after 1 append; config change; cancel; stale; timeout | Equality, no stale application, no leak |
| Alerts | Scalar, structural, hidden, profile, `alertcondition`, AVWAP | Operand allow/deny; stale hash; AVWAP value unchanged by pan; profiles have no operands |

#### 5.3.2 Warm-up table test

For every study, assert:

- `firstFiniteIndex(plot) === table[study][plot]` on the standard fixture.
- `declaredWarmup` is either `firstFiniteIndex + 1` (bars-required) or
  `firstFiniteIndex` (first-index); the descriptor must state which.
- For multi-plot studies, each plot has its own first index; do not collapse to
  one study-level number.
- Known current failures are explicit: StochRSI %K is 14 before G16; DMI ADX is
  14 before G41 (expected 27). The fixture must fail until those fixes land, not
  be loosened to accept the defect.

#### 5.3.3 Tolerance

- Exact arithmetic (SMA/WMA/rolling/ROC/OBV/CMF/CHO/profile): `1e-9` absolute or
  relative.
- Recursive (EMA/RSI/ATR/ADX/MACD/TSI/SuperTrend/PSAR): `1e-6` absolute or
  relative; assert tail-vs-full within the same tolerance.
- Scale/pixel geometry: integer pixels or `0.5 px` where DPR=1; DPR goldens for
  DPR 2.

#### 5.3.4 Known ambiguities to resolve with live probes

| Ambiguity | Why it matters | Next probe |
| --- | --- | --- |
| reference flat-series RSI (50 vs 100 vs `na`) | Atlas returns 50; reference may return 100/`na` | Add RSI to a flat synthetic symbol; read last value |
| reference Stochastic when high=low | Atlas returns 50; reference may return `na` | Flat 20-bar window; read %K |
| reference BBW/BBP ×100 vs ratio | Atlas units and pane labels differ | Add BBW/BBP; read legend/axis values |
| reference POC tie rule and value-area inclusion | Profile parity | Add VPVR to a known distribution; read POC/VAH/VAL |
| reference SVP session boundaries | Atlas has no session profile | Add SVP on an intraday chart; inspect session blocks |
| reference VWAP anchor/bands/source | Atlas is all-history close-based | Add VWAP; inspect settings and values on 1D/5m |
| reference Keltner ATR default (10 vs 20) | Atlas bands too wide/narrow | Add KC; inspect ATR Length |
| reference GMMA lengths | Atlas six lines vs reference twelve | Add GMMA; count lines/colors |
| reference 52W semantics | Atlas uses 252 bars | Add 52W; inspect inputs/timeframe |
| reference study source on HA/Renko | Atlas uses raw source | Add SMA to HA/Renko; compare to display closes |
| reference hidden-plot alert policy | Atlas may expose structural outputs | Hide a plot; inspect alert condition list |
| reference precision/price format | Atlas fixed 2 decimals | Add study on a low-priced symbol; read axis/legend |

#### 5.3.5 Flat-series and zero-denominator policy

This policy must be decided before formula fixtures are frozen; it is currently
**unresolved** and live-blocked.

| Case | Atlas today | Required decision | Fixture |
| --- | --- | --- | --- |
| RSI, avgGain = avgLoss = 0 | returns `50` (`indicators.ts:103-105`) | Keep 50, or return 100/`na` per chosen reference behavior; document in descriptor | Flat 20-bar series; assert every finite RSI |
| Stochastic, high = low | returns `50` (`study-definitions.ts:145`) | Keep 50 or `na`; do not silently change both Stoch and StochRSI | Flat 20-bar window |
| WPR, high = low | returns `null` (`study-math.ts:450`) | Keep `null`; assert no division | Flat 20-bar window |
| CCI, mean deviation = 0 | returns `null` (`study-math.ts:277`) | Keep `null` or 0; assert | Flat 20-bar window |
| BBW, middle = 0 | returns `null` (`study-definitions.ts:373`) | Keep `null`; assert | Zero-price synthetic series |
| BBP, upper = lower | returns `null` (`study-definitions.ts:397`) | Keep `null`; assert | Flat/zero-vol series |
| CMF, volume = 0 | returns `null` (`study-math.ts:383`) | Keep `null`; assert | Zero-volume series |
| ROC/TSI/VWMA/VWAP, denominator 0 | returns `null` (`study-math.ts:408`, `:431`, `:67`, `:520`) | Keep `null`; assert no Infinity/NaN | Zero previous close/zero volume |
| ADX, trSum = 0 | skips DI/ADX (`study-math.ts:328`) | Keep `null` until valid TR; assert | Flat bars with zero range |

Do not change these values as part of a “warm-up fix.” Each row needs its own
fixture and, for reference parity, a live read from the five-study matrix or a dedicated
flat-symbol probe.

### 5.4 Performance budgets (proposed)

| Scenario | Budget | Measurement |
| --- | --- | --- |
| 50k bars, 50 studies, full evaluate | ≤ 250 ms main-thread or ≤ 100 ms worker | `performance.now` around full batch |
| Append 1 bar, 50 studies, tail | ≤ 16 ms | Tail path only; no full recompute |
| Pan/zoom, 1 VPVR + 49 normal studies | ≤ 8 ms | Only VPVR recomputes; normal studies reuse cache |
| Worker round-trip, 1 study tail | ≤ 4 ms | Transfer + compute + merge |
| Memory, 50 studies × 50k bars × 4 plots | ≤ 200 MB | Heap snapshot; Float64Array columns |
| Alert resolve, scalar study | ≤ 2 ms | Cached result; stable full-history context; no live viewport |

These are targets, not measurements. No perf numbers were collected this round.

### 5.5 Sequencing

1. **T01/T05 source contract** (G15, G12): `studySource`, study-space visible,
   HA/sequence tests. This unblocks all numerical parity.
2. **Descriptor/taxonomy** (G01–G06): display targets, alertable, domains,
   formats. This unblocks render/legend/alerts.
3. **Runtime/cache/tail** (G08–G14): revision key (`dataRevision`/`viewportRevision`/`styleRevision`/`calcRevision`), dirty set, tail, viewport.
4. **Worker** (G11): protocol, cancellation, transfer, parity.
5. **Render items/hit-test** (G34–G35): shared geometry.
6. **Structural-output scale/alert exclusion** (G25): Supertrend direction first, before broad render-item work.
7. **Math/unit corrections** (G16–G33, G41): per family, with fixtures; ADX seed and flat-series policy first.
8. **Profile model** (G17, G36): VAH/VAL, value area, sessions, TPO/footprint
   only if product scope includes them.
9. **Alerts** (G38): stable alert context, stale identity, no profile operands, no live viewport.
10. **Verification**: 41 fixtures, 5 live spot-checks, perf, worker parity,
    visual/DPR goldens.

Do not start with formula tweaks before G15/G12; otherwise “correct” formulas are
applied to the wrong bars and indices.

## 6. Acceptance evidence

### 6.1 Commands run (read-only)

```bash
# bundle identity
cd .parity-evidence/reference-platform/2026-10-24/js
shasum -a 256 studies.*.js 59000.*.js 46014.*.js 2408.*.js 22240.*.js \
  study-pane-views.*.js tpo-study.*.js volume-footprint-study.*.js

# static locators
python3 - <<'PY'
b=open('59000.b41d687c9d2c6a87c495.js','rb').read()
for kw in ['_onDataUpdated','data.params.nonseries','firstUpdatedTimePointIndex']:
    print(kw, b.find(kw.encode()))
PY

# Atlas numeric probe (temporary files outside the repo)
cd packages/charts
./node_modules/.bin/esbuild /tmp/t05-probe.ts --bundle --platform=node \
  --format=esm --outfile=/tmp/t05-probe.mjs
node /tmp/t05-probe.mjs

# T05a verification
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/vitest run
pnpm run demo:check
```

### 6.2 Results

- All eight bundle hashes in §2.1 match `network.json` and the local files.
- Static locators resolve to the quoted fragments; offsets are recorded in the
  evidence ledger. The `studies` bundle count is the reproduced **81 modules**
  (53,821 AST nodes, 521 findings); the earlier module-count figure is withdrawn.
- Atlas probe evaluated all 41 studies without error on the 400-bar fixture and
  produced the warm-up/range table in §2.5; the Gate A review independently
  reproduced the 41-row matrix.
- This round changed `src/core/study-types.ts`, `study-definitions.ts`,
  `study-math.ts`, `study-alert.ts`, `tests/unit/study-config.test.ts`, the six
  new study test files, and this document. No `src/chart.ts`, `src/render/*`,
  demo UI, `apps/web`, T12 visual harness, T02 scale file, T09/T10 doc, or commit
  change. Pre-existing working-tree changes to `chart.ts`, `pane-layout.ts`,
  `scale.ts`, `scale.test.ts`, `README.md`, and T09/T10 docs belong to parallel
  tracks and were not touched here.
- `tsc --noEmit` PASS. Full unit/integration suite PASS: 54 files, 379 tests.
  Targeted study suite PASS: 51 tests across 10 files.
- `pnpm run demo:check` PASS at 572.3 KiB / 576 KiB. Visual smoke is 5/5 and
  repeat 25/25 after the intentional T02 10/8 margin golden refresh. T05a did not
  regenerate any golden.

### 6.3 Not yet evidenced

- **The five-study live matrix.** Live settings/inputs/defaults, legend values,
  pane scale, price labels, and alert condition lists remain unobserved.
- Reference platform numerical values for the same fixture (no Atlas-vs-reference comparison).
- The chosen flat-series/zero-denominator policy and the ADX seed behavior
  against reference platform.
- Worker timing/parity.
- Visual/DPR goldens.
- Any performance measurement.
- T09's `t09-live/` capture is not a substitute for any of the above.

## 7. Unknowns and residual risk

| Unknown | Why it matters | Next probe |
| --- | --- | --- |
| U1: No live study matrix | The 41-table defaults/pane/units are doc/source-derived, not live-verified; the execution board's 5-study spot-check is unmet. **Live value/default/alert parity is BLOCKED.** T09's one-RSI capture is not a substitute | Add 5 studies (SMA, RSI, MACD, BB, VWAP), capture settings + legend + pane at a pinned symbol/timeframe/time; repeat on HA and Renko |
| U2: reference formulas are server-side Pine `STD;` studies, not shipped | Public docs describe Pine implementations, not the exact server version; formulas may differ in smoothing/`na` details | Compare live values to local implementations on a known fixture; record version/date |
| U3: Most reference default inputs were not fetched | Atlas defaults (20) differ from reference (e.g. SMA 9); changing them blindly could break Atlas product expectations | Fetch the Help Center page per study; record default, min/max, source options |
| U4: reference autoscale hidden-plot policy is inferred | Atlas currently includes structural plots; a wrong exclusion could hide legitimate levels | Add a study with a hidden plot and a visible plot; compare pane autoscale |
| U5: reference profile row size/value-area defaults and POC tie rule are unverified | Atlas profile values may not match; value-area boundary is currently wrong | Add VPVR/SVP; read POC/VAH/VAL and settings; construct a tie fixture |
| U6: reference alert policy on hidden/structural outputs is inferred | Atlas may allow alerts on `direction`/`base` that reference would not | Open Create Alert on a study with a hidden plot; inspect condition list |
| U7: reference server incremental protocol is inferred | Atlas may over- or under-recompute; tail correctness depends on changed-range semantics | Capture WebSocket frames while appending/replacing a bar; identify `data_update`, `nonseries`, `lastBar` |
| U8: Atlas tests do not cover gaps/units/source/worker | The current green suite can hide the defects in §2.5 | Add the §5.3 fixtures before formula changes |
| U9: No performance data | The 50k/50-study budget is unproven; full recompute may already be acceptable at current sizes | Benchmark full vs tail at 50k/50 studies |
| U10: No visual/DPR goldens for study plots | Paint/hit parity and profile visuals are unverified | Add DPR 1/2 goldens for line/hist/columns/profile/levels |
| U11: reference `studySource` for drawdown is Atlas-specific | Applying display bars to drawdown could flatten price studies onto a percent axis | Decide with T02; keep drawdown `"source"` unless proven otherwise |
| U12: `StudyGraph`/`requires` is dead code | Either dependencies matter for multi-study composition or the path should be removed | Confirm no product dependency; delete or implement |
| U13: reference ADX seed parity | Atlas now uses standard Wilder (first ADX 27); reference's built-in DMI may differ in seed/warm-up | Add DMI live; read first non-empty ADX and settings; compare to the new fixture |
| U14: Flat-series/zero-denominator policy | RSI 50 vs 100/`na`, Stochastic 50 vs `na`, WPR/CCI `null` are unverified; changing them without a policy breaks fixtures | Add flat/zero-range/zero-volume symbols; read the five-study legend values |

### Confidence summary

- **High:** Atlas source behavior, 41 registry/defaults, plot taxonomy and display
  bitmask, full-recompute paths, scale/unit defects, profile limitations, worker
  seam limitations.
- **Medium:** reference formula/default mapping where a public doc or Pine reference was
  available; source/display model (T01 + Pine docs); pane/profile model.
- **Low:** reference live study values/settings, exact reference defaults for unstudied
  indicators, reference alert policy on hidden outputs, reference server incremental protocol,
  profile tie/value-area rules.

## 8. Verifier verdict

**Verdict:** CONDITIONAL PASS — P0 corrections applied; re-check pending. Static
study model/runtime work is authorized; live value/default/legend/pane/alert
parity remains **BLOCKED**.

**Checked by:** independent Gate A review (`docs/parity/reviews/T05-analysis.md`)  
**Date:** 2026-10-24  
**Discrepancies:** P0-1…P0-6 applied in this round; W1–W22 citation/wording fixes applied; T09 capture explicitly excluded as a substitute.  
**Repro commands:** see §6.1.  
**Accepted residual risks:** live parity and reference defaults remain unverified.

Verifier checklist:

- [ ] All eight bundle hashes match `network.json` and local bytes.
- [ ] Every `bundle:offset` locator resolves to the quoted fragment.
- [ ] The `studies` bundle count is 81 modules.
- [ ] The 41-study table covers all 41 registry IDs exactly once.
- [ ] Every `Y*` alertability row has a stated structural/unit reason.
- [ ] Warm-up `declared/first` values reproduce from the probe command.
- [ ] The source/display section agrees with T01 §3.4 and G8/G10.
- [ ] The gap map names exact files/functions and does not claim implementation.
- [ ] G16 points at `study-definitions.ts:128-149`; G39 at
  `study-renderer.ts:1282-1327`; G14 at baseline `1738-1746`.
- [ ] `STD;Volume` is removed/qualified; `volume` is described as a chart
  series/indicator with no mapped standard-study ID.
- [ ] `calcRevision` excludes style/display; `styleRevision` and
  `viewportRevision` are separate; visible-range studies recompute on pan;
  AVWAP recomputes only on anchor change.
- [ ] G38 does not pass the live viewport into alerts; VPVR/VPFR/SVP are stated
  as having no alertable plots today.
- [ ] G41 exists for the ADX single-DX seed and §5.3.5 defines the flat-series
  policy requirement.
- [ ] T05a changed only `study-types.ts`, `study-definitions.ts`,
  `study-math.ts`, `study-alert.ts`, targeted study tests, and this document; no
  `chart.ts`/`render/*`/demo/`apps/web` edit and no commit.
- [ ] Live study spot-check is either completed or explicitly accepted as a
  blocker (currently the latter; T09 is not a substitute).
- [ ] No reference platform code/assets/screenshots copied into the repository.

**Gate status:** T05 analysis is conditionally passed; P0-2b is applied and static
T05a is implemented. T05b remains: source/display wiring, runtime cache/tail,
worker, profiles/render items, and chart/render integration. The execution-board
live gate is still **not** met: the five-study matrix and reference-default parity are
blocked.


## 9. T05b cache slice (2026-10-25)

Implemented the runtime-cache part of G08:

- `StudyContext.revision` is caller-owned and ignored by formulas.
- `StudyEngine` keeps an LRU evaluation cache (default 256, configurable,
  `clearCache()`, `cacheStats()`). Keys cover instance identity, study type and
  descriptor version, normalized inputs, caller revision, symbol/timeframe,
  bar count/edges, and session timezone.
- Viewport dependency now follows the definition metadata: ordinary studies do
  not invalidate on pan; `visible-range` studies key on `from:to`; `anchor`
  studies key on the visible start only.
- `AtlasChart` passes `prepared.revision|store.revision|replay.cursor` into the
  context, so replacing a bar, changing chart type/source, or moving replay
  invalidates the right entries while unchanged studies reuse results.
- Errors are cached too; a failed evaluation with the same identity does not
  rerun on every frame.

Verified: typecheck; **70 files / 537 tests**; `demo:check` **627.3 KiB / 640**.

Profile math slice:

- `volumeProfile` now takes an optional value-area percentage, includes the bin
  that crosses the threshold, breaks POC ties toward the lower price, and returns
  null POC/VAH/VAL for zero-volume windows.
- Added fixtures for crossing-bin inclusion, custom value area, POC tie, and zero
  volume.

Profile render slice:

- Profile rows inside the value area use the stronger accent fill; outside rows
  are muted.
- VAH and VAL are drawn as dashed accent lines, with the POC on the stronger
  accent text color.
- Manually checked on Meridian with VPVR: 24 bins, POC 53.98, VAH 55.68,
  VAL 48.04.

Remaining T05b: incremental tail splice, transferable/shared bar transport,
legend/alert runtime wiring, and chart/render item consumption. Live
value/default/alert parity stays blocked by the missing five-study matrix.


## 10. Indicator axis labels / price lines blocker (2026-10-25)

Verified against the renderer, settings, and targeted tests
(`study-plots.test.ts`, `study-config.test.ts`, `study-outputs.test.ts`,
`scale-runtime.test.ts` — 37 tests):

- **Main-pane plot value chips:** implemented. `labelsOnPriceScale` produces
  right-axis chips for visible, non-band, main-pane scalar plots.
- **Separate-pane plot value chips:** not implemented. `studyPriceLabels`
  explicitly skips `config.pane !== "main"`; separate panes get axis ticks but no
  per-plot value labels on their right-hand scale.
- **Per-pane / multiple indicator scales:** the engine supports `paneId`/
  `scaleId`, creates pane scales, auto-ranges studies by `scaleId`, and the axis
  painter draws ticks for each pane scale. The UI can pin a study to a new
  left/right scale. This is partial capability, not full reference platform parity.
- **Indicator price lines / levels:** only studies that explicitly emit
  `result.levels` get horizontal dashed lines inside the pane. There is no
  generic per-plot price line, right-axis level chip, or settings control for
  plot price lines.
- **Settings:** `Labels on price scale` exists and is wired; there are no
  per-plot line/level controls yet.

**Blocker:** full indicator value labels, price lines, and independent per-plot
scales are parked with the indicator-runtime/pane-scale work. Do not claim
reference platform-level indicator axis/price-line parity until the study output model
carries those render items through runtime, settings, paint, hit testing, and
per-pane scales.


## 11. T05b worker protocol slice (2026-10-25)

- `StudyWorkerClient` now has monotonic per-instance request ids, supersede
  cancellation, per-request timeout, `AbortSignal` cancellation, explicit
  `cancel(instanceId)`, stale-response dropping, and deterministic disposal.
- Timeout returns a typed `StudyEvaluation` error; superseded/aborted/cancelled
  requests reject with `AbortError`.
- Added worker protocol tests for round-trip, timeout, supersede, cancel, abort,
  and native-engine fallback.
- Worker **chart wiring** landed in §12; incremental tail splice and transferable
  bar transport remain T05b work.


## 12. T05b worker chart wiring and browser runtime (2026-10-25)

User architecture decision: the main price series, scales, axes, drawings,
crosshair, and paint stay synchronous. Only study/indicator evaluation moves to
an optional worker. This is an Atlas responsiveness decision; it is not a claim
that reference platform uses a browser worker (the T05 analysis identifies its study
service as server-side).

Implemented:

- `AtlasChartOptions.studyWorker` accepts a `WorkerLike`. With no worker the
  native synchronous `StudyEngine` path is unchanged.
- `AtlasChart._evaluateStudies` starts one worker evaluation per study, keeps
  the current main series interactive, and applies results only when the chart
  revision token is still current. Removed studies are filtered immediately.
- `StudyWorkerClient` cancellation, timeout, stale-response dropping, and
  teardown are used by the chart; `destroy()` invalidates the token, disposes
  pending requests, and terminates the worker when supported.
- Worker requests carry the full `SymbolInfo`, `Timeframe`, session, visible
  range, revision, and bar context. The worker evaluates through
  `StudyEngine.evaluateOne`, so defaults, input validation, result
  normalization, warnings, and its LRU cache are identical to the native path.
- `src/core/study-worker-runtime.ts` exposes `evaluateStudyWorkerRequest` and
  `installStudyWorkerRuntime`; `src/study-worker.ts` is a dedicated-worker
  entry and is exported as `@terminal/charts/study-worker`.
- New integration coverage (`tests/integration/study-worker-chart.test.ts`)
  verifies synchronous main-series readiness, asynchronous study application,
  stale-response rejection, evaluation errors, transport failure, worker/native
  parity, and destroy teardown.

Limitations:

- The Meridian demo does not yet instantiate the worker entry; hosts must bundle
  `@terminal/charts/study-worker` and pass the worker. Native remains the
  default.
- Every request still copies the full bar array and each study is sent
  separately. Transferables, a shared bar buffer, and request coalescing per
  data revision remain.
- Incremental tail splice and shared study render items remain T05b work.
- Worker timing/budget curves are not yet measured; the T12 targets are still
  targets.


## 13. Reference platform verification for shared study render items (2026-10-25)

Question: does the proposed T05b shared study render-item model match how
reference platform separates study output, paint, and hit testing?

Evidence: focused REA `analyze_javascript_application` over five captured
bundles — `study-pane-views.e7d85f26dc39cebc7346.js`, `59000…`,
`86500…`, `39352…`, and `studies…`. Complete analysis:
`ev_84e6bc36503605da1e7b64c65d2cbe7a6f77181260325af346daefb946ab37cf`;
summary view:
`ev_881f3b6fe55d86507f6b2c3ed3b7192fdbdedf817c4d720bbf8b6c3458802279`.
Shipped-artifact, static analysis only; 361 files were outside the selected
scope and runtime behavior was not observed.

Observed:

- Study plots are per-plot pane views. `59000…@119573` `_createViews()` creates
  plot, fill, band, price-axis, and label views; `usePlotsZOrder` assigns their
  slots. `study-pane-views` contains multiple views with `_items`, `items()`, and
  `renderer()`; `86500…@4645` `StudyPaneViewInplaceUpdatable` exposes the same
  item/renderer contract.
- Plot renderers own both paint and hit testing over the same item array.
  `86500…@769` and `@1970` iterate `this._data.items` in `hitTest`; the
  corresponding `_drawImpl` consumes the same items. `study-pane-views@40810`
  shows a background/colorer renderer over `items`; its `hitTest` is deliberately
  null for that output class.
- Composite hit testing walks child renderers in reverse paint order and keeps
  the highest `target()` priority, not the first hit (`studies…@19992`). Paint
  iterates forward.
- Study views use an in-place update path: they merge invalidation, patch items
  from a first index, and keep cached renderers; this is the same
  `StudyPaneViewInplaceUpdatable` contract already recorded in T03.
- Study item arrays carry a visible item range (for example
  `visibleItemsRange`) so paint and hit can restrict work to the same window.

Alignment with Atlas:

- **Matches:** per-plot item identity, shared geometry for paint/hit, per-plot
  z-order, reverse hit order with target priority, cached renderers, and
  windowed item updates.
- **Adjustment:** do not make `StudyRenderItem[]` a central chart-wide geometry
  switch consumed by every plot type. Use a common Atlas item envelope for
  ownership/caching, but keep per-plot views and plot-type renderers as the
  draw/hit owners.
- **Not copied:** reference platform’s built-in studies are server-side Pine results;
  Atlas calculates locally and optionally in a browser worker. The render/pane
  contract is the parity target, not the calculation transport.

Limits and custom indicators:

- The captured page is the reference-platform.com chart, not the Charting Library
  distribution. Its bundles do not contain `custom_indicators_getter`.
- The documented Charting Library custom-indicator contract is host-registered
  JavaScript (`custom_indicators_getter`, `metainfo`, `constructor.init/main`);
  native built-ins are Pine studies. They share the study UI/pane contract, but
  the captured bundles do not prove identical execution or data-access
  capabilities.
- `request.security` is a Pine/native-study data feature in the available
  evidence. We did not observe an equivalent host-JS indicator API. A shared
  native/script data broker is therefore an explicit Atlas requirement for
  one-to-one capability, not a claim of observed reference platform custom-JS parity.
- Static analysis cannot prove live hit order, rendered geometry, or custom
  indicator behavior; those still require controlled-replay fixtures.


## 14. Legacy platform custom-indicator cross-check (2026-10-25)

Question: does the proposed split between data resolution and synchronous
calculation match an implementation that actually exposes user-authored
JavaScript indicators, including secondary symbols/timeframes?

Artifacts:

- `legacy-platform-charts.es-BT-BKB9V.js` — 4,814,057 bytes,
  SHA-256 `005fd113941deeac18ba5861b2e7c69f175fce5a16770d130dcadb1742f49b45`.
- `legacy-platform-charts.pretty.js` — derived readable copy, 7,133,588 bytes,
  SHA-256 `26cfc75e39334e939e4484bd8127d0f07f3751ab92a6991113342689b6cef68f`.
  Line numbers below refer to this derived copy.
- REA application analysis:
  parent `ev_aaa100c6108b71c2096f1cdd0f22c6305ebbfba8724a1278bbe0e3764b7dc3c9`,
  summary `ev_1eae3edc0fea50a05e9a52b5f681c712578ddc4799632acb11489dbd3868a295`.
  Static/shipped-artifact only. REA reported a semantic-graph resource
  constraint; the findings below are direct source reads from the same captured
  bundle, not runtime execution.

Observed implementation:

- Custom indicators execute in a QuickJS WASM sandbox. The sandbox runtime sets
  a CPU interrupt deadline, a 64 MiB memory limit, and a 256 KiB stack limit
  (`legacy-platform-charts.pretty.js:24506-24511`). The embedded authoring contract
  states there is no `window`, DOM, `fetch`, filesystem, or async/timer access
  in authored code.
- The indicator authoring API is `globalThis.indicator.compute(bar)`. The old
  `calculate()` model is explicitly rejected with “calculate()-based indicators
  are no longer supported” (`:26337`). Compiled sandbox definitions expose a
  synchronous `compute` and optional `resolve`, `requiredHistory`, and
  `extendTimeScale` hooks (`:25846-25950`).
- `resolve(params)` is a separate declaration hook. It returns requirement
  aliases with `{ symbol?, timeframe?, gaps?, requiredHistory?, historyAnchor? }`;
  it does not fetch. The host resolver receives `fetchBars`, has abort/cache and
  alignment logic, and is awaited before the engine is recomputed
  (`:17991` `resolver.resolve`, `:203937` `fetchBars`, `:29381-29476`
  `_resolveAndRecomputeWithData`).
- Compute is a synchronous per-bar loop. `IndicatorEngine._computeRange` sets
  the bar index and calls `definition.compute(bar)` for each bar in order
  (`:24002-24370`, `:24357`). It supports append/last-bar incremental paths and
  cooperative time slicing by yielding between chunks, but `compute(bar)` itself
  is not async.
- `computeWhileResolving` is an optional flag. If set, the engine may compute
  without resolved data and mark the pane range pending; otherwise it waits for
  `resolve()` and the host fetch before recomputing (`:26590-26600`).
- Local mutable state is allowed through `bar.state`; output commands such as
  `bar.line`, `bar.box`, `bar.label`, and `bar.table` are bridge commands
  collected by the host. They are not direct network/DOM effects.
- Secondary data is aligned by `gaps: "fill_forward" | "none" | "raw"`, with
  `requiredHistory` and history anchors. The engine receives pre-aligned
  datasets via `setResolvedData` before recomputation.

Conclusion:

- Legacy platform independently confirms the important architecture: **host data
  resolution is separate from calculation, and calculation is synchronous**.
  Fetching is not performed inside `compute(bar)`.
- It also favors a **per-bar synchronous compute** API for user-authored
  indicators, rather than an async `calculate()` callback. That is a stronger
  fit for incremental append/update, bounded state, and `requiredHistory`.
- Drawing/table emission is an output-command boundary, not a raw host side
  effect. Local state is allowed but must be deterministic and resettable.
- `computeWhileResolving` is a UX/latency option, not a reason to make compute
  async. Atlas can defer it until the resolved-data path is complete.

Atlas implication:

- Keep `calculate`/custom compute synchronous and free of feed/network access.
- Add a script-local `resolve`/data-requirement phase before evaluation.
- Use per-bar compute for custom JavaScript indicators; native built-ins can
  remain array-based internally as long as both produce the same `StudyResult`
  and chart surfaces.
- Adopt explicit gaps/history semantics and worker/sandbox limits before
  claiming legacy platform-level custom-indicator capability.


## 15. Reference platform server-output vs render boundary (2026-10-25)

Question: does reference platform's native study server return finished drawings/plots,
and does the client runtime render them?

Observed client contract:

- A native study `data_update` carries `plots` and a required `nonseries`
  payload: `(0,c.assert)(!!e.params.nonseries, "data.params.nonseries is
  missing")`. `_onDataUpdate` merges the row data; `_onDataUpdated` asks the
  owning pane to recalculate and fires a `partial` range update
  (`59000.b41d687c9d2c6a87c495.js:123824-123960`).
- On unpack, `_onDataUnpacked` calls `LiveStudyGraphics.applyUpdate` for the
  non-series graphics payload before `_onDataUpdated`, then
  `_postProcessGraphics()` rebuilds graphics price/time-axis views
  (`59000:145914`, `59000:124442`).
- Study graphics are data-space primitives, not final canvas pixels:
  `study-pane-views.e7d85f26dc39cebc7346.js` consumes `graphics().dwglines()`,
  `dwgboxes()`, `dwglabels()`, `dwgpolylines()`, `dwgtables()`,
  `backgrounds()`, and `horizlines()`, resolves palettes/styles, and projects
  time/index and price via the chart's time/price scales before drawing
  (`study-pane-views@17948`, `@22592`, `@32863`, `@39723`, `@60987`, `@67862`).
- Plot values likewise arrive as per-bar rows and are converted into plot views
  and renderers. The same view/renderer item arrays own paint and hit testing
  (see §13).

Conclusion:

- The server returns **study results**: plot rows plus non-series/graphics
  definitions in data space. It does not return final screen geometry or canvas
  draw calls.
- The client runtime is responsible for merging, alignment, scale projection,
  view/renderer construction, paint, and hit testing.
- That is the same boundary Atlas should preserve: the calculation/worker side
  returns `StudyResult` (plots, levels, bands, profiles, drawings, tables); the
  render layer projects and paints. Do not let the calculation side emit pixels.

Limits and custom indicators:

- No WebSocket frame capture exists; the server-side computation and payload
  shape are inferred from the client's `data_update` contract and the absence of
  a native Pine evaluator in the captured bundles.
- Charting Library custom JS indicators are host/client-executed; they do not
  use this server study service. Do not conflate the two runtimes.
- Evidence: focused REA analysis
  `ev_84e6bc36503605da1e7b64c65d2cbe7a6f77181260325af346daefb946ab37cf`
  (summary `ev_881f3b6fe55d86507f6b2c3ed3b7192fdbdedf817c4d720bbf8b6c3458802279`);
  files and hashes as listed in §13.


## 16. T05b plot render-item implementation (2026-10-25)

Implemented the first shared render-item slice for study plots:

- `StudyRenderItem` is a screen-space discriminated union for `path`, `area`,
  `column`, `glyph`, `marker`, and `chars` output.
- `buildStudyRenderItems` projects one evaluation into per-plot items with
  bounds, z-order, style, color, dash, opacity, and hit geometry.
- `drawStudyRenderItems` paints only those items. `drawStudy` now uses it for
  paths, areas, columns/histograms, glyphs, markers, and character outputs.
- `hitTestStudyPlot` builds and consumes the same items in reverse z-order.
  The old independent `drawColoredPlotPath`, `drawMarkerOutputs`,
  `drawCharsOutputs`, and hit-test geometry branches were removed.
- Path variants preserve per-bar colors/dashes, step geometry, break behavior,
  area fills, line/step/circle/cross/diamond outputs, marker locations, and
  character backgrounds.
- `cachedStudyRenderItems` reuses the projected items across paint and hit
  testing. The cache entry is scoped to the evaluation identity, layout, theme,
  prepared-series identity/revision, time-scale revision/bar spacing, scale
  identity/revision, pane, visible range, and chart type. The hit path scans
  cached items in reverse z-order.
- `buildStudyBackgroundItems` projects `bgcolor` cells into background items.
- `buildStudyLevelItems` projects horizontal levels into line/label items.
- `buildStudyProfileItems` projects profile bins, VAH/VAL, and POC lines into a
  shared profile item.
- `buildStudyLegacyMarkerItems` projects result-level markers into marker items.
- `buildStudyBandItems` projects volume-band plots into the same path/area/
  column/glyph items, adds a hit-only band region, and paints the band separator
  through the level item. The old band paint/hit fallback was removed.
- `buildStudyStaticBandItems` projects static study bands into fill/line/label
  items.
- `buildStudyFillItems` projects plot fills, including classified above/below
  fills, into polygon items.
- `buildStudySyntheticItems` projects synthetic OHLC/candle plots into per-bar
  items; the main synthetic-series phase and separate-pane synthetic plots use
  the same painter.
- `buildStudyDrawingItems` projects indicator-issued line/box/label/table
  graphics into screen-space items. Label/table text measurement is supplied by
  the painter context; the previous drawing-specific paint loop was removed.
- Tables now support per-cell percentage sizing, merged-cell suppression,
  per-cell font size/type/weight/italic, vertical alignment, multiline text,
  and tooltip metadata. Variable column widths and row heights are projected
  into the item.
- Labels support monospace/default fonts, italic, text formatting, multiline
  text, and tooltip metadata.

Coverage and tests:

- `tests/unit/study-render-items.test.ts` covers projected paths, area fills,
  columns, markers, chars, glyphs, backgrounds, levels, profiles, bands,
  static bands, fills, synthetic series, legacy markers, line/box/label/table
  drawings, paint calls, and cache reuse/invalidation.
- `tests/unit/study-hit-test.test.ts` now includes paint-item/hit parity for the
  exact projected path.
- Full suite: 72 files / 561 tests.
- Visual `study-overlay` remains pixel-identical after clipping the itemized
  band to the main pane. The full visual smoke remains 4/5 due to the
  pre-existing `drawing` toolbar baseline drift documented in the worker slice;
  this render-item slice does not touch that baseline.

Still pending:

- exact reference-platform-style label/table visual parity and interaction (see §17);
- full graphics item variants and incremental patching;
- incremental study tail evaluation.


## 17. Reference platform label/table graphics cross-check (2026-10-25)

The captured `study-pane-views` bundle shows that study labels and tables are
data-space graphics payloads rendered by dedicated pane views:

- `DwgLabelPaneView` (`study-pane-views@25964`) receives label items with
  `center`, `y`, shape width/height, vertical offset, text, font/size, bold/
  italic formatting, label style, text color/border color, text alignment,
  line spacing, and tooltip. It caches text measurements and computes placement,
  label height, and style-specific renderers (`xDwg...` classes).
- `DwgTablePaneView` (`study-pane-views@301066`) receives a table plus cells.
  Cells carry row/column, optional percentage width/height, multiline text,
  font size/type/formatting, horizontal/vertical alignment, text/background/
  border/frame colors, merged state, and tooltip. The view computes cell sizes
  from percentages or measured text (`_cellWidth`, `_cellHeight`) and renders
  table/cell borders and frames.
- The server/graphics contract is data-space; the client view performs text
  measurement, layout, clipping, and paint. This matches the render-item
  boundary established in §15.

Atlas status:

- Atlas now models merged-cell suppression, percentage cell sizing, per-cell
  font size/type/weight/italic, vertical alignment, multiline cell text, and
  tooltip metadata. Labels model monospace/default fonts, italic, multiline
  text, and tooltips.
- We still do **not** claim exact reference platform label/table visual parity.
  Remaining work: tooltip interaction/hit testing and hidden-style/visibility
  behavior. Label bubble/shape metrics, table cell metrics, and true merged
  spans are implemented.
- The item boundary and core drawing semantics are correct; the remaining
  gaps are renderer/layout/interaction parity, not a separate render path.

Evidence: focused REA `ev_84e6bc36503605da1e7b64c65d2cbe7a6f77181260325af346daefb946ab37cf`
(summary `ev_881f3b6fe55d86507f6b2c3ed3b7192fdbdedf817c4d720bbf8b6c3458802279`);
`study-pane-views` SHA-256 `9bacb54b43b5ee701cca08f7c80a3b3e284f55203b89d3031b7a5dfc8907a581`.
Static analysis only; no runtime rendering probe.


## 18. Windowed native incremental tail (2026-10-25)

Implemented the first incremental-tail slice without pretending every study is
tail-safe.

- `StudyDefinition.tailLookback(inputs)` marks a study whose latest output can
  be recomputed from a finite source-bar suffix. It is absent for recursive,
  session-state, viewport-dependent, profile, and aggregate studies.
- `StudyEngine` detects append and last-bar replacement, evaluates only
  `lookback + 2` source bars, and splices the latest values into the previous
  normalized result arrays. All prior values are retained unchanged.
- Chart streaming sets an explicit `dataMutation: "append" | "replace"` hint.
  Other calls use `"none"` and therefore take the full-evaluation path; this
  avoids treating arbitrary same-length data replacement as a safe tail.
- Prepend/backfill, symbol/timeframe/session changes, inputs/descriptor changes,
  viewport-dependent studies, non-series outputs, and recursive studies fall
  back to full evaluation.
- Worker evaluation remains full-batch; tail is native-engine only for now.
- The initial opt-in set is SMA, WMA, VWMA, ALMA, HMA, Bollinger, BBW, BBP,
  Volume, 52-week high/low, CMF, Stochastic, CCI, ROC, and Williams %R. The
  parity test compares every marked study's append and replace results against a
  fresh full evaluation.

Tests:

- `tests/unit/study-tail.test.ts` covers append/replace parity, suffix
  execution, marked-study coverage, and full fallback for studies without a
  lookback.
- `tests/integration/study-tail-chart.test.ts` covers streaming append and
  replacing the latest bar through `AtlasChart`.
- Full suite: 74 files / 565 tests.
- `demo:check`: 638.7 KiB / 640 KiB. Visual `study-overlay` remains identical.

Limitations:

- recursive/checkpointed studies still require full recompute;
- profiles, levels, bands, drawings, and other non-series outputs always use
  full evaluation;
- worker evaluation has no tail protocol yet;
- the lookback metadata is a contract for windowed studies, not a generic
  promise that any `calculate` function is tail-safe.
