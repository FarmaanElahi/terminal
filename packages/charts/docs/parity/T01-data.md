# T01 — Data, feed, prepared series

**Status:** analysis complete — final Gate A PASS; implementation gated on sequencing
**Owner:** research sub-agent
**Verifier:** Gate A verifier (final PASS recorded 2026-10-24)
**Roadmap:** `docs/18-production-grade-roadmap.md` (F1, P1)
**Execution board:** `docs/19-tradingview-parity-execution.md` (T01)
**Baseline commit:** `0392189`
**Date:** 2026-10-24
**Correction round:** 2026-10-24, applies `docs/parity/reviews/T01-analysis.md` §8.1–§8.11,
plus the two final non-blocking clarifications (page ordering and E15 scope).
This round is docs-only: no source, test, config, or app changes; no commits.
Implementation starts only after T00.1 and T03/T07 controller extraction.

## 1. Scope and questions

In scope:

- The observable TradingView data lifecycle: symbol resolution, ranged history,
  live subscription, cancellation, request identity, empty/error results, and
  recovery after a broken connection.
- The source-vs-display split for Renko, Kagi, Point & Figure, line break, and
  Heikin Ashi, including what studies, legend, hover, and drawings read.
- Bar merge rules for last-bar replacement, append, duplicate, out-of-order,
  stale responses, finalization, and reconnect.
- The revision key a prepared series and its dependent studies need.
- Atlas's current feed/prepared-series implementation and its failure modes.

Out of scope (other tracks):

- Chart-type rendering geometry and brick/box algorithms (T04).
- Scale/viewport math (T02), drawing interaction (T08), pane/replay (T06).
- Host API surface (T00). This document references the datafeed contract T00
  should expose, not the final public API names.

Questions this track must answer:

1. Exact datafeed contract semantics for `resolveSymbol`, `getBars`,
   `subscribeBars`, `unsubscribeBars`, request identity, `historyMetadata`,
   `periodParams`, no-data, errors, and reconnect.
2. Source vs display bars for the five non-standard chart types; meaning of
   `studySource` for studies and legend/hover values.
3. Bar update merge rules for every delivery order.
4. What invalidates prepared series and dependent studies.
5. Atlas feed lifecycle/contract, mapped to current files.

## 2. Evidence

All target content is treated as data. REA static analysis does not execute the
target; live protocol captures are passive observation of the public chart.

### 2.1 Pinned bundle identities

The five E2 bundles are exactly this set, in this order. `37039` is a separate
E3 analysis and is not part of the five-bundle graph.

| Role | Path | SHA-256 |
| --- | --- | --- |
| main chart | `js/main_chart.567b79df292f502504e5.js` | `7f54fb968e55668d78a81428795507dba1ec60ce97c724ed93e5e12c6eb1bf8b` |
| renderer | `js/chart-renderer.76c284d6bf44b2659fc0.js` | `86d7944456dbccbd61fb15ec18b932c06efd8224292f9b64448167eb83979725` |
| studies | `js/studies.6e4807d695c2b31d2cde.js` | `28667ffbc2872e01593f09ce74d0f1c08abaa00d21d143379a4f0de4de1acd99` |
| symbol search | `js/symbol-search-dialog.21a0ccb655a64fe228a0.js` | `6953c01dac0205b15673e7fb985cab4dcdf72b66f142792e55fe6ca0fb645eaf` |
| interval dialog | `js/change-interval-dialog.a7e8001bd2a231dd0cd3.js` | `bc55dc22b1092c563055740e8ea7fc679a24a7c0421db0adfdac6eb0062d3e55` |

Separate E3 analysis: `js/37039.38ff228cdb38623088b8.js`, SHA-256
`b38432da0f9dfb192edcf66dfb3162ebecc4f94766b6b3cc163aa828c2f0d6cc`.
`network.json` independently confirms the hashes and byte counts for the
captured URLs.

### 2.2 Evidence ledger

| ID | Claim | Evidence | Authority | Confidence | Limitations |
| --- | --- | --- | --- | --- | --- |
| E1 | The five focused bundles in Table 2.1 match the pinned baseline bytes | SHA-256 in Table 2.1; copies under `.parity-evidence/tradingview/2026-10-24/js/` | shipped-artifact | observed | Local git-ignored capture; live site may ship different bytes later |
| E2 | Focused application graph over exactly the five paths in Table 2.1, in that order | REA parent evidence `ev_ad5e3c8ee535220ad8f2bfedc05e849096474ff36107871258777c6340a10277` (original analysis). `ev_2817dc5257b967a0387f650c00f005fcfdefc27aa0e4ea181bb66286fbd3c16a` is an `inspect_analysis_view` summary of that parent, not the original analysis. Review re-run: `ev_3ec9bdb7c21423a290663931d8fc860e7072825d2be0288f9e640fddf3f9c80c` (parent `ev_de1f0dedbcd1d8e249fe70db37dcaa86a0f4767092be51572262adff4ce614c5`). Root artifact `ba1ba1cf9492b1678b7fcc72a48811c2e6f30494e3c806d96667024d0a07ae3f`; 5 parsed files, 338 modules, 135,077 AST nodes, 4,682 findings, 502,125 text bytes | shipped-artifact | derived | Semantic graph partial; minified depth limits; 362 of 367 inventoried files unselected |
| E3 | Chart styles are implemented as bar-set studies; Heikin Ashi is not special-cased as a source series in the focused evidence | REA 37039 analysis `ev_ef51cd3fc960589853451bce466dd5faf1f52ff17ddf7dd8580a270e1911b843` (summary view; parent `ev_b08747de9e166a4d8b044d504a5712efa0bdce17cb3b97a62305fd642e8c2546`); 1 parsed file, 34 modules, 16,417 AST nodes, 112 findings; SHA-256 `b38432da0f9dfb192edcf66dfb3162ebecc4f94766b6b3cc163aa828c2f0d6cc`. Inert literal map at webpack module `983945` (`CHART_STYLE_STUDY_DATA`): `ChartStyle.Renko → BarSetRenko@tv-prostudies` (v73), `LineBreak → BarSetPriceBreak@tv-prostudies` (v34), `Kagi → BarSetKagi@tv-prostudies` (v73), `PnF → BarSetPnF@tv-prostudies` (v73), `HeikinAshi → BarSetHeikenAshi@tv-basicstudies` (v60), `Range → BarSetRange@tv-basicstudies` (v72). Duplicate map in `js/4455…` (SHA-256 `427e1e35…536`) with reverse lookup `getStudySymbolChartStyle` (module `452263`) | shipped-artifact | observed | Literal map proves intended wiring, not execution; 362 unselected files leave a hidden HA-as-source branch undissolved; no code copied. The prior pointer `ev_0ae94d3f…798b` was wrong: it is a summary view whose parent `ev_7ae1b2ad…6279` analyzed `js/69484…`, which contains none of the bar-set IDs. Superseded by the IDs above |
| E4 | `BarSet` is a recognized series type in an alert-formatting path | `js/12432…` (SHA-256 `a2989530…a376`) literals `SeriesType.BarSet`, `isBarSetSeries`, `deriveFormatterFromMainSeriesPresentationData`; review corroboration `ev_053d1684fa762260916f81d11791516a1fbabb49f6d04e503123ceb5fe92fd7f` (parent `ev_440ec91f4427e37b7a8816bf48a95b61f3b274f0681086bfefceb1e597c83c1f`) | shipped-artifact | observed (static, narrow) | Proven in alert formatting, not general chart presentation; inert code |
| E5 | Datafeed contract: `getBars(symbolInfo, resolution, periodParams, onResult, onError)`, `resolveSymbol(name, onResolve, onError, extension?)`, `subscribeBars(symbolInfo, resolution, onTick, listenerGuid, onResetCacheNeededCallback)`, `unsubscribeBars(listenerGuid)` | <https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.IDatafeedChartApi/> and <https://www.tradingview.com/charting-library-docs/latest/connecting_data/datafeed-api/required-methods/> | external-service | observed | Docs describe the embeddable library, not the native chart wire protocol |
| E6 | `periodParams = {from, to, countBack, firstDataRequest}`; `countBack` outranks `from`; `to` is exclusive and in seconds while bar `time` is ms | <https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.PeriodParams/>; required-methods “Correct amount of data”; UDF notes | external-service | observed | “Might request more bars than visible” is documented but unquantified |
| E7 | `historyMetadata = {noData?, nextTime?}`; `noData` stops infinite history loops; `nextTime` is ms in the API (seconds in UDF) | <https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.HistoryMetadata/>; Datafeed-Issues “Infinite data requests” | external-service | observed | Exact retry cadence undocumented |
| E8 | Subscription dataset = symbol + resolution + currency + chart type; old subscription stays live ~5 s after a switch; each `subscriberUID` must be routed independently; updates are complete bars; no historical bar may be updated | <https://www.tradingview.com/charting-library-docs/latest/connecting_data/datafeed-api/datafeed-subscriptions/>; required-methods “Bar replacement”; Datafeed-Issues “Time violation” | external-service | observed | “typically 5 s” is not contractual; overlap length unverified live |
| E9 | Failure/recovery: duplicate bar times assert; lib shifts misaligned bar times; holiday gaps use `nextTime`/`session_holidays`; the library does **not** restore a broken connection — host calls `resetCache()` + `resetData()`; feed can signal `onResetCacheNeededCallback` | <https://www.tradingview.com/charting-library-docs/latest/connecting_data/Datafeed-Issues/>; IDatafeedChartApi callback table | external-service | observed | Native chart reconnect behavior differs from library behavior |
| E10 | Non-standard charts use synthetic OHLC; a strategy on Renko fills at brick prices; HA has exactly one HA bar per regular bar and offers “Using standard OHLC” for order fills | <https://www.tradingview.com/support/solutions/43000481029-strategy-produces-unrealistic-results-on-non-standard-chart-types-heikin-ashi-renko-etc/> | external-service | observed | Help-center page is about strategies, not indicator plots |
| E11 | Pine exposes HA/Renko/line-break/Kagi/P&F as distinct synthetic series (`heikinashi`, `renko`, `linebreak`, `kagi`, `pointfigure`) whose OHLC are synthetic | <https://www.tradingview.com/pine-script-docs/v4/essential/non-standard-chart-types-data/> | external-service | observed | v4 docs (v6 equivalent not fetched); confirms synthetic semantics only |
| E12 | Live: chart data is a Socket.IO stream, not HTTP. Initial 5m load: `resolve_symbol` + `create_series[..., "5", 300, ""]` at +3.313 s; `series_loading` frame received at +5.653 s but its embedded `t_ms` is +3.420 s (~107 ms after the request); one `timescale_update` carries the initial window; `series_completed` is `streaming` with `rt_update_period:5` | Session capture 2026-10-24, AAPL 5m, `/tmp/tvprobe/out4.json` (session-local, not durable); timing re-read from `docs/parity/reviews/T01-analysis.md` §5.2 | controlled-replay | observed | Frame-delivery lag is not server latency; the 300-bar count comes from `create_series`, not an independent recount; anonymous session; protocol is proprietary and must not be copied |
| E13 | Live: switching **resolution** re-points the same series slot with a monotonic version tag (`modify_series[..., "1D", ""]`, tags `s2`…`s4` in `out4`, `s5`…`s7` in `out5`); each response is tagged; a reset `timescale_update` with `s: []` and the new tag precedes the new window | `out4.json`, `out5.json` | controlled-replay | observed | Tag scheme is native-chart internals, useful only as a model; the style swap is E16, not this row |
| E14 | Live: symbol switch re-resolves and re-points the series (`resolve_symbol sds_sym_3` + `modify_series s5` in the same millisecond at +33.770 s; first data +750 ms); old bars are not incrementally merged | `out4.json` | controlled-replay | observed | Single symbol pair (AAPL→MSFT); `sds_sym_*` names are capture-local and not comparable across `out4`/`out5` |
| E15 | Live: count-based backfill request `request_more_data[..., 24]` at +19.844 s, immediately after the Renko series load; five study IDs reload (`MOZ581`, `7gKbUT`, `nHgTqY`, `5Y8dN4`, `afNAkQ`); **no data or index-shift frame was captured** in response | `out5.json`; timing re-read from `docs/parity/reviews/T01-analysis.md` §5.3 | controlled-replay | observed (request/reload only) | No response payload, no index shift, and no panning attribution. Public docs require older bars/countBack, not a full-window re-send; a full-window re-send is **not observed and not assumed** |
| E16 | Live: chart-style change swaps the series symbol object (`sds_sym_3` HA, `sds_sym_4` Renko) and the legend shows display-series values. HA default view `O310.35 H316.94 L308.85 C312.56`; HA right-edge/last bar `O343.88 H351.73 L343.88 C348.58` (source last bar `349.12/351.73/345.75/347.73`). Renko default `O160.00 H168.00 L160.00 C168.00`, `Vol 1.26 B` while source volume was `39.53 M`; Renko right-edge `O344.00 H347.73 L344.00 C347.73` | Right-edge HA values: `out6.json` and `53-ma.png`. Default HA/Renko and right-edge Renko: fresh review re-capture in `docs/parity/reviews/T01-analysis.md` §5.1 (`.parity-evidence/review/recapture-t01.json`, `recapture-ha.png`, `recapture-renko.png`). Style-swap protocol: `out5.json` | controlled-replay | observed | Default legend index is **not** the last source bar; the 343.88 values are right-edge only. HA high coincides with source high (351.73) but HA low is 343.88 vs source low 345.75, and HA close is 348.58 vs source 347.73. Review re-capture was not independently re-run in this correction round |
| E17 | Live: a bar-set that is not authorized fails per-series (`series_error`, `study_not_auth:BarSetRenko@tv-prostudies-78`) and the client silently retries with a supported resolution (`"D"`) | `out5.json` after switching Renko → 5m/15m | controlled-replay | observed | Anonymous entitlement; error text is proprietary |
| E18 | Live: offline emulation did not close the data socket; keepalive `ping` continued every 10 s and heartbeats continued; no reconnect/reset sequence was observed | `out4.json` offline window (+43.765 s to +48.791 s per review §5.2) | controlled-replay | observed | CDP offline did not sever the established WebSocket; reconnect behavior remains unobserved (see §7) |

## 3. TradingView behavior model

### 3.1 Contract surface (library semantics)

| Method | Inputs that matter | Required behavior | Observable failure if wrong |
| --- | --- | --- | --- |
| `onReady` | none | Publish supported resolutions, exchanges, symbol types, currency codes | Symbol search/interval UI empty |
| `resolveSymbol` | `symbolName`, `extension?` | Return `LibrarySymbolInfo` (ticker/name, exchange, `timezone`, `session`, `session_holidays`, `pricescale`, `minmov`, `has_intraday`/`has_daily`, `supported_resolutions`, `visible_plots_set`, `data_status`, `has_empty_bars`). Name ≠ ticker triggers a second resolve | Ghost icon / repeated resolves; shifted bars |
| `getBars` | `symbolInfo`, `resolution`, `periodParams{from,to,countBack,firstDataRequest}`, callbacks | Return ascending, unique, complete OHLCV bars in `[from,to)`; honor `countBack` over range; include earlier bars if the range is short; do not include the `to` bar | Infinite requests, duplicate-time assertion, gaps |
| `subscribeBars` | `symbolInfo`, `resolution`, `onTick`, `listenerGuid`, `onResetCacheNeededCallback` | Push complete bars whose `time` is the bar's **open time**; only the last bar may be replaced or one newer bar appended; keep routing by GUID until unsubscribe | `putToCacheNewBar: time violation` |
| `unsubscribeBars` | `listenerGuid` | Stop that exact stream; expect a delay (~5 s) and an overlap with the new dataset | Leaked streams / wrong-symbol updates |

Key semantics observed in docs, not inferred:

- **Request identity.** `getBars` has no request token. Correlation is closure
  identity plus `(symbolInfo, resolution, periodParams)`. Subscriptions are
  correlated by `listenerGuid`/`subscriberUID`. There is no documented
  stale-response rule for history; the library's own cache decides what is
  applied. Atlas should add an explicit token rather than depend on that.
- **Replacement is whole-bar.** A tick whose `time` equals the last bar replaces
  every OHLCV field; there is no field-level merge.
- **History is immutable.** A late update for a historical bar is an error, not
  a patch. Corrections require `resetCache()` + `resetData()` or
  `onResetCacheNeededCallback`.
- **New bar creation is lazy.** A new bar appears on the first update for the
  new interval; it is never pre-created when the previous bar closes.
- **No-data is terminal for a direction.** `noData: true` means “no older data
  on the server”; an empty array without it means “ask again”, which produces
  the documented infinite-request loop. `nextTime` (ms in the API) points at the
  closest available bar in the past.
- **Daily/weekly/monthly times are 00:00 UTC of the trading day**, not session
  open. Intraday times are bar-open times in UTC ms.
- **Reconnect is host-owned.** The library does not restore a broken connection.
  It does re-call `getBars` when a returned range is short or does not cover the
  request, but it never reconnects on its own. Host: `resetCache()` then
  `resetData()`; the datafeed may instead invoke `onResetCacheNeededCallback`
  when its cached bars changed.

### 3.2 Load / subscribe / update / reconnect state machine

```text
                 resolveSymbol(name)
                        │ ok                    │ error("unknown_symbol"|text)
                        ▼                       ▼
                 SYMBOL_RESOLVED            SYMBOL_ERROR (ghost/notice)
                        │
                        ▼
   ┌──────────────► HISTORY_LOAD(getBars: firstDataRequest=true)
   │                    │ onResult(bars, {noData?,nextTime?})
   │                    │ onError(text)
   │                    ▼
   │             BARS_READY(unique, ascending, normalized)
   │                    │
   │                    ├── subscribeBars(dataset, GUID) ──► LIVE
   │                    │                                      │ onTick(bar)
   │                    │                                      ▼
   │                    │                              MERGE_LAST_BAR
   │                    │                        time == last  → replace whole bar
   │                    │                        time >  last  → append (may create)
   │                    │                        time <  last  → reject (time violation)
   │                    │
   │                    └── viewport reaches left edge → getBars(older range / countBack)
   │                                                       └── prepend + shift indices
   │                                                           + recompute dependents
   │
   └── resetCache() + resetData()   ◄── reconnect / correction / dataset change
                    │
                    └── unsubscribeBars(old GUID) after overlap (~5 s)
```

Dataset switch ordering (observed live; resolution/symbol re-pointing E13/E14,
chart-style swap E16):

1. New dataset identity is established (`resolve_symbol` if symbol changed).
2. The main series is re-pointed to a new revision. In the native protocol this
   is `modify_series` with a monotonically increasing tag; the public contract's
   equivalent is `unsubscribeBars(old)` + `getBars(new)` + `subscribeBars(new)`.
3. A reset/empty update clears the old window before the new window arrives.
4. The new history window arrives; studies bound to the series are invalidated
   and recomputed.
5. The old subscription is torn down only after the overlap.

For Atlas the important invariants are: **new dataset identity before data
application**, **one revision per applied window**, and **no write from a
revision older than the applied one**.

### 3.3 Bar merge rules

| Incoming | TradingView rule | Notes |
| --- | --- | --- |
| `time == last.time` | Replace the entire bar (OHLCV) | Whole-bar replacement; not a patch |
| `time > last.time` | Append one bar | New bar appears on first update of the interval |
| `time < last.time` | Reject (`time violation`) | Only a cache reset can correct history |
| Duplicate time inside one history page | Assertion `data must have unique times` | Do not return the `to` bar; dedupe upstream |
| Out-of-order history page | Bars must be ascending | Library may shift misaligned times |
| Empty page, older data exists | Return empty (or `nextTime`) and expect another request | `noData` only when exhausted |
| Empty page, no older data | `noData: true` | Stops the request loop |
| Stale response for an abandoned dataset | Library-side cache decides | Not documented; Atlas must be explicit |
| Reconnect | Cache reset then history reload | No silent merge across the gap |
| Finalization | No explicit event; last bar simply stops changing | A new interval needs its first tick |

### 3.4 Source vs display mapping

**Observed model:** every non-standard chart style is a *bar-set study* that
replaces the main series (E3). Renko, line break, Kagi, P&F, Heikin Ashi (and
Range) therefore produce one series object whose bars are the display bars.
User studies and built-in studies attach to that same series (live:
`create_study … "sds_1"` — E12, E15), so they evaluate on the transformed bars,
not on the underlying time bars.

| Chart style | Display bars | Study input | Legend/hover OHLCV | Evidence |
| --- | --- | --- | --- | --- |
| Candle/bar/line/area/baseline | source 1:1 | source | source | E5, E6 |
| Heikin Ashi | HA transform, 1 per source bar | **display (HA)** | **HA OHLC** (volume stays one value per source bar) | E3 `BarSetHeikenAshi`, E16 legend, E10 “one HA bar per regular bar” |
| Renko | bricks, N per source bar | **display (bricks)** | **brick OHLC**, brick volume | E3 `BarSetRenko`, E16 legend `160/168`, `Vol 1.26 B` |
| Kagi | lines | display | line OHLC | E3 `BarSetKagi` |
| Point & Figure | columns | display | column OHLC/box count | E3 `BarSetPnF` |
| Line break | lines | display | line OHLC | E3 `BarSetPriceBreak` |
| Drawdown | percent series, 1:1 | source (price-domain studies must not be flattened onto a percent axis) | percent value + source OHLC | Atlas-only type; see T02/F2 |

Consequences that matter for T01:

- `studySource` is a property of the **prepared series**, not of a study. For
  every bar-set style it is `"display"`; for bar-aligned non-transformed styles
  it is `"source"`. HA is a bar-set style even though it is bar-aligned.
- The legend must read the **display** bar for OHLC/volume/change on
  transformed styles. The live HA default-view legend
  (`310.35/316.94/308.85/312.56`) and HA right-edge legend
  (`343.88/351.73/343.88/348.58`), plus Renko (`160/168`, `1.26 B`), prove this;
  source-bar values would be factually wrong. The default legend index after a
  style switch is not the last source bar.
- `displayIndex` and `sourceIndex` are not interchangeable: a brick maps to the
  source bar that confirmed it, and many bricks can share one source bar/time.
- TradingView exposes “Using standard OHLC” only as a *strategy order-fill*
  option (E10), not as the default study input. Atlas must not use that option
  to justify source-bar studies on HA.

### 3.5 What invalidates a prepared series and its dependents

Dataset identity, page order, and window identity must stay separate. Conflating
them makes a backfill look like a new subscription, or lets an old page win.

```text
datasetEpoch = H(
  symbol, resolution, currency/adjustment, chartStyle
)
  // subscription identity only. Changes require unsubscribe/resubscribe.
  // Backfill/prepend MUST NOT change this.

requestId = monotonic counter per dataset
  // assigned when loadBars is issued. Orders pages and cancels superseded
  // requests. Request IDs are the only ordering key for page application.

sourceRevision = monotonic counter per dataset
  // increments on every applied store mutation:
  //   initial replace, prepend/backfill, reconnect reload, correction,
  //   last-bar replacement, append.

windowRevision = sourceRevision
  // monotonic window identity (an integer counter, not a hash), so it is
  // orderable and stable for prepared/study keys. It is not the page-order key;
  // requestId is.

preparedRevision = H(
  datasetEpoch,
  windowRevision,
  chartStyleOptions,   // canonical serialization
  studySource,
  sessionId,           // exchange session/timezone and holiday table
  replayCursor
)
```

Rules derived from the observed model:

- `datasetEpoch` changes only for symbol, resolution, currency/adjustment, or
  chart style. A chart-style change is a new dataset (E8) and re-points the
  series (E16); it requires a resubscribe-equivalent transition.
- **Page ordering uses `requestId`, not `windowRevision`.** A page applies only
  if `page.datasetEpoch === currentEpoch` and `page.requestId` is greater than or
  equal to the highest applied `requestId` for that dataset. A page with an older
  `requestId` is stale even if it arrives later; a superseded in-flight request
  is cancelled as well (dropping is not sufficient).
- A history page — initial load, prepend/backfill, reconnect reload, correction —
  increments `sourceRevision` (and therefore `windowRevision`). A prepend shifts
  display indices, which invalidates every index-keyed study result, but it
  **does not** change `datasetEpoch` and **must not** trigger
  unsubscribe/subscribe.
- A last-bar replacement must increment `sourceRevision` even though length and
  endpoints are unchanged.
- Chart-style option changes change `preparedRevision`; they do not change
  `datasetEpoch` unless the style itself changed.
- Study results are keyed by `preparedRevision` + instance inputs + plot/style
  config + visible-range policy. Changing the visible window may require more
  warmup history but must not change values for the same bar.
- Reconnect/cache reset increments `datasetEpoch` (new subscription epoch) and
  `sourceRevision`/`windowRevision`; a response from an older epoch or request is
  dropped, never merged.
- Required regression: **backfill does not resubscribe** — assert the same
  listener GUID / subscription count before and after a prepend (§5.1).

### 3.6 Proposed Atlas feed lifecycle (behavioral contract)

The contract below is a design target, not an API freeze (T00 owns names). It is
expressed as the minimum behavior the controller needs to satisfy the matrix in
§5.

```text
resolve(symbol) → ResolvedSymbol
  { symbol, ticker, timezone, session, sessionHolidays?, priceScale, minMove,
    supportedResolutions, dataStatus, hasEmptyBars, capabilities }

loadBars(dataset, range{fromMs,toMs,countBack,firstDataRequest},
         requestId, { signal?: AbortSignal }) → BarPage
  // or the feed exposes cancelBars(requestId); both must abandon transport work
  { bars, metadata{noData?, nextTimeMs?}, requestId, datasetEpoch,
    windowRevision /* monotonic = sourceRevision */ }

subscribeBars(dataset, listenerGuid, onTick, onResetCacheNeeded) → handle
  onTick(bar, datasetEpoch)
  onResetCacheNeeded()            // datafeed → chart: drop cache, reload

unsubscribeBars(listenerGuid)
```

Invariants:

1. `datasetEpoch` covers symbol, resolution, adjustment/currency, and chart
   style only. A change creates a new subscription epoch before any data is
   applied. Backfill does **not** change it.
2. Every applied page carries `datasetEpoch`, `requestId`, and `windowRevision`.
   Apply only if the epoch matches the current dataset and `requestId` is greater
   than or equal to the highest applied request ID for that dataset; otherwise
   drop and record telemetry. `windowRevision` is a monotonic identity used by
   prepared/study keys, not the page-order key.
3. Superseded requests are cancelled through the `signal` (or
   `cancelBars(requestId)`) and through a cancellation method on
   `FeedRequestManager`. Dropping a stale result is necessary but not sufficient.
4. `firstDataRequest` selects the initial replace; later pages prepend and shift
   indices. A page that overlaps the current window is merged by time, never
   concatenated. A prepend does not resubscribe.
5. Ticks merge through the store's explicit result (`replace` / `append` /
   `reject-older` / `invalid`). Only effective changes bump `windowRevision`.
6. Empty + `noData:false` is a retry; empty + `noData:true` ends backfill.
   `nextTimeMs` narrows the next range.
7. Any reset (`onResetCacheNeeded`, reconnect, correction) bumps the epoch and
   rebuilds history; no bar from before the reset is merged after it.
8. Prepared series and studies are keyed by the revision in §3.5; a stale
   revision can never write into current state.

Mapping to current files: `ChartFeed` (`src/chart.ts:146`), `MockFeed.load`
(`src/core/data.ts:488`), `DataStore` (`src/core/data.ts:577`),
`_prepareSeries` (`src/chart.ts:1227`), `_evaluateStudies`
(`src/chart.ts:1473`), `_updateLegend` (`src/chart.ts:1896`).

## 4. Atlas gap map

Current Atlas has a single-shot `load(symbol, timeframe) → Bar[]` contract. There
is no subscription, no range, no metadata, no error taxonomy, and no revision
identity. `studySource` is ignored by the study evaluation path, but it still
drives `studyIndexAt` sampling in the view (legend, study rendering, study scale,
and hit-testing), so evaluation and sampling currently disagree.

File and line references below are to baseline commit `0392189`. Concurrent
tracks are editing `src/chart.ts`, `src/browser.ts`, `src/render/renderer.ts`,
the demo UI, and `docs/11-public-api.md`; re-locate by symbol if a line has
shifted.

| # | File/function | Current behavior | Required change | Test |
| --- | --- | --- | --- | --- |
| G1 | `src/chart.ts:146-153` `ChartFeed` | `snapshot?` + `load(symbol, timeframe)` only; no resolve, range, subscribe, unsubscribe, metadata, or capabilities beyond timeframes | Replace with a lifecycle contract: `resolveSymbol`, `loadBars({from,to,countBack,firstDataRequest,requestId,signal})`, `subscribeBars({listenerGuid,onTick,onResetCacheNeeded})`, `unsubscribeBars(guid)`, `onError`, capabilities/metadata | Contract type test; adapter compiles; no data-shape regression |
| G2 | `src/chart.ts:1549-1598` `loadData` | Monotonic `loadToken` (1558) guards success (1568) but the `catch` (1592-1597) has no token guard: a stale failure still clears loading and emits `error`; the request is never aborted | Guard the catch with the token/epoch; classify errors (`resolve`, `history`, `subscribe`, `auth`, `offline`); keep loading owned by the newest request; cancel/abort when the feed supports it | Slow old failure after fast switch must not clear loading or emit for the old symbol |
| G3 | `src/chart.ts:1558-1598` load application | `store.setBars(bars)` replaces the whole window; no range identity, no `firstDataRequest`, no prepend path | Apply by range with explicit `datasetEpoch` + `windowRevision`: initial replace, prepend/backfill, reconnect reset; reject a page from an older revision | Backfill prepends without losing viewport; stale page is dropped |
| G4 | `src/core/data.ts:577-669` `DataStore` | `upsertLast` replaces equal time, appends newer, silently drops older and still bumps `revision`; no finite/OHLC validation; `prepend` (616) is unused; `updateLast` (643) does **not** bump `revision` | Explicit merge result enum (`replaced`/`appended`/`rejected-older`/`invalid`); validate/repair like `normalizeBars`; bump revision on every effective change; remove the unused patch path or make it revision-safe | Duplicate, out-of-order, invalid, and last-bar replacement each produce the documented revision delta |
| G5 | `src/core/data.ts:488-508` `MockFeed.load` | In-flight dedupe keyed by `symbol / timeframe / count`; one full snapshot; fixed delay; no range/countBack, no error injection, no unsubscribe | Turn into a deterministic adapter behind the new contract; support ranges, empty/no-data, errors, duplicates, out-of-order, slow/stale responses, reconnect | Adapter conformance suite runs every matrix case |
| G6 | `src/core/data.ts:144-168` `normalizeBars` | Correct dedupe/sort/envelope repair but is not applied on the chart path | Call at the feed boundary (or make it part of `loadBars`) and keep it for tests/fixtures | Malformed/duplicate page cannot reach the store |
| G7 | `src/chart.ts:1227-1248` `_prepareSeries` | Key = chartType, `store.revision`, length, first/last time, replay cursor, options. No dataset/symbol/timeframe/session/studySource identity | Use the prepared revision from §3.5; include `datasetEpoch` + `windowRevision` + style options + studySource + session | Symbol/timeframe/style/option/data change each invalidate exactly once; backfill changes `windowRevision` only |
| G8 | `src/chart.ts:1473-1504` `_evaluateStudies` | `context.bars = this._sourceBars()` (1494) always; key (1475-1483) has symbol, timeframe, store revision, replay, visible range, instances — **not** chart type, style options, or prepared revision. The flag still affects `studyIndexAt` sampling in the view | Pass `preparedSeries.bars` when `studySource === "display"`; key on prepared revision + instance config; recompute on every prepared invalidation | Renko/line-break/Kagi/P&F/HA SMA follows display closes; sampling index equals evaluation index |
| G9 | `src/chart.ts:3673-3697` `setChartType`, `3699-3722` `setChartTypeOptions` | `_prepareSeries()` only; no `_evaluateStudies`, no legend re-key (only `_legendKey = ""`) | Re-evaluate studies (and compare overlays) after prepare; update legend from display values | Switching type immediately updates study values and legend |
| G10 | `src/core/chart-types.ts:553-582` `prepareChartSeries` | Renko/line-break/Kagi/P&F get `"display"`; **HA falls through to the default `"source"`** (581); drawdown also `"source"` | HA must be `"display"`; document drawdown explicitly (percent domain, source studies only if T02 says so); keep `barAligned` orthogonal to `studySource` | `prepareChartSeries(..., "heikin-ashi").studySource === "display"` |
| G11 | `src/core/chart-types.ts:169-206` `createPreparedSeries` | Mapping and `studyIndexAt` exist and are correct in isolation; no revision field; `displayIndexForTime`/`timeAt` assume a monotonic unique time axis | Add `revision` and a stable display identity (`displayIndex`, `sourceIndex`, ordinal), because sequence bars can share a source timestamp | Two bricks from one source bar remain distinguishable in hover/drawings |
| G12 | `src/chart.ts:1896-1947` `_updateLegend` | `bar`/`previousClose`/`change` come from `store.at(sourceIndex)` (1901-1905); `chartValue` is the display close but only labeled for percent axes; `total` is `store.length` while `index` is a source index (1930-1932) | Emit display OHLCV for transformed styles; keep `sourceBar` separately; make `total` match the index space; legend key includes prepared revision | HA legend shows HA OHLC; Renko shows brick OHLC/volume; hover on each brick differs |
| G13 | `src/core/timeline.ts:39-58,172-180`; `PreparedSeries.displayIndexForTime` | Binary search over `bar.t`; duplicates collapse to one index; sequence bricks reuse the confirming source time | Provide a bar-set-aware mapping (index-first) or a documented duplicate-time policy; drawings/hover must use display index, not nearest time | Duplicate-time bricks resolve deterministically; drawing anchors survive backfill |
| G14 | `src/chart.ts:1312-1314` `_sourceBars`; `3237-3245` `appendBar`/`updateBar`; `3891-3899` `pushBar` | Streaming entry exists but is host-pushed; `pushBar` can race an in-flight `loadData` that later calls `setBars` and clobbers the tick; no finalize event | Route stream updates through the same epoch/merge path; reject ticks for an older epoch or while the dataset is not live; expose finalize/`lastBarTime` to host | Tick during reload is not lost or applied to the wrong dataset |
| G15 | `src/core/data.ts:514-571` `BarRangeCache`, `FeedRequestManager` | Implemented and tested but never used by the chart; `run` coalesces identical requests but has no cancellation | Wire into the controller (cache by dataset+range, coalesce identical requests, cancel superseded ones via `AbortSignal`/`cancel()`); add a cancellation method to `FeedRequestManager` | One network call per identical range; superseded request is cancelled and no stale result is applied |
| G16 | `src/core/feed-config.ts:201-230` `validateTimeframe` (+ `ChartFeed.timeframeConfig`) | Good capability model (ticks/volume/range/base timeframe) but no `data_status`, `has_empty_bars`, `session_holidays`. `60m`→`1h` already aliases in `parseTimeframe`; bare `60` is rejected | Extend metadata to cover data status, empty bars, holidays; if the feed contract must accept bare TradingView resolution IDs (`1`, `5`, `60`, `240`, `D`, `W`, `M`), add them in `parseTimeframe` with an explicit canonicalization rule | Alias `60m` stays `1h`; bare `60` resolves to `1h` only if the contract requires it; unsupported range bars rejected |
| G17 | `tests/unit/data.test.ts:186-201`; `tests/integration/timeframe-pipeline.test.ts:151` | Cover append/upsert/coalescing and timeframe isolation; nothing covers stale errors, backfill, reconnect, empty/one-bar, or study source | Add the matrix in §5 | See §5 |

Root-cause summary: **the prepared series already knows more than the controller
uses.** `PreparedSeries` has `studySource`, `sourceIndex`, `studyIndexAt`,
`displayIndexForTime`, and `timeAt`; `_evaluateStudies` ignores `studySource`
while the view samples with it, the study key ignores chart style, and the legend
reads the source store. The feed layer is a fixture loader, not a lifecycle.

## 5. Test matrix and implementation plan (analysis only)

### 5.1 Test matrix

| Case | Injection | Expected contract behavior | Expected Atlas behavior after fix | Today |
| --- | --- | --- | --- | --- |
| Fast switch A→B | Resolve A slowly, switch to B immediately | Only B is applied; A is cancelled through the signal/request ID | Loading owned by B; no A error/telemetry; B bars/studies painted | `loadToken` protects success only; A error still lands (G2) |
| Slow old response | A resolves after B with 300 bars | A page is discarded and its request cancelled; no index shift | Epoch/token check before `setBars`; abort fired; no study recompute for A | Success dropped; request abandoned (G2/G3) |
| Reconnect | Drop live stream, then restore | New subscription epoch; cache reset + full history reload; no merge across gap; resubscribe with a new GUID | Increment `datasetEpoch` and `windowRevision`, clear/mark stale, reload, resubscribe, recompute | No subscribe/reconnect path (G1/G14) |
| Backfill | Request older bars with `countBack` N | Older bars prepended; indices shift; dependent studies recompute; viewport preserved; **same subscription** | `prepend` + `windowRevision` bump + study recompute + `firstDataRequest=false`; no unsubscribe/subscribe | `prepend` unused; no request (G3/G4) |
| Backfill subscription | Instrument subscribe/unsubscribe counts around a prepend | Subscription GUID and count unchanged | No resubscribe; listener still receives ticks | No path yet; add explicit assertion |
| Duplicate | Tick with `t == last.t` twice, then a history page containing `to` | Whole-bar replace; history duplicate asserts/dedupes | Replace whole bar; dedupe page at boundary; revision once per effective change | Replace works; history duplicate not deduped at boundary (G4/G6) |
| Out-of-order | Tick with `t < last.t` | Reject; log/telemetry; do not rewrite history | Return `rejected-older`; **no** revision bump | Silently dropped, revision still bumped (G4) |
| Empty | `onResult([], {})` for an older range | Retry per library; may loop | Adapter returns “empty, more available”; controller requests next range | No range concept |
| No data | `onResult([], {noData:true})` | Terminal; stop requesting older data | Mark series exhausted; disable backfill | Absent |
| One bar | History with 1 bar; then click/hover | Docs warn one bar may error on click; return ≥2 when possible | Render/hover/legend safe at length 1; studies produce nulls | Untested |
| Sequence source | Renko bricks, SMA(3) | SMA uses brick closes; legend shows brick OHLC; hover maps brick→source | `studySource="display"`, display legend, per-brick hover | Studies use source; legend shows source (G8/G10/G12) |
| HA source | HA series, SMA(3) | SMA uses HA closes; legend shows HA OHLC | Same as above with `studySource="display"` for HA | HA marked `"source"` (G10) |
| Stale style | Change style while history in flight | New style dataset epoch wins; studies recompute once | Style change starts a new `datasetEpoch` and bumps prepared revision; late bars apply to the current style | Style change does not recompute studies (G9) |
| Finalize | Last bar stops changing, then new interval | New bar appears only on first tick | Host receives a finalize signal or a stable last-bar marker | No finalize concept (G14) |

### 5.2 Implementation plan (do not implement in this round)

Ordered to respect the controller conflict rule in `docs/19` (T01 runs after
T03/T07 extraction):

1. **Freeze the contract in types** (`core/data.ts` or a new `core/feed.ts`).
   Add `ResolvedSymbol`, `BarRange`, `BarPage`, `HistoryMetadata`,
   `FeedError{kind}`, `SubscriptionHandle`, `FeedCapabilities`. No controller
   change yet; `MockFeed` implements the new interface as an adapter.
2. **Make the store merge explicit** (`DataStore`). Return a merge result,
   validate/normalize at the boundary, always bump revision on effective change,
   and give `prepend` a real caller.
3. **Add dataset epochs, window revisions, and cancellation in the controller.**
   One `datasetEpoch` per (symbol, resolution, style, adjustment); a separate
   `windowRevision` for initial load, prepend/backfill, reconnect, correction,
   and last-bar replacement. Monotonic request IDs order pages; a single
   `applyPage(datasetEpoch, requestId, page)` gate used by history, backfill, and
   reconnect. `windowRevision` is a monotonic counter equal to `sourceRevision`
   and identifies the applied window for prepared/study keys. `loadBars` takes
   an `AbortSignal` (or the feed exposes `cancelBars(requestId)`);
   `FeedRequestManager` gains `cancel()`. A prepend bumps only
   `sourceRevision`/`windowRevision` and never resubscribes.
4. **Prepared revision (T00 approval required).** Adding `revision` to
   `PreparedSeries` is a public type change exported through `src/browser.ts`.
   T00 must bless it before implementation; update `docs/11-public-api.md` and
   the minimal `PreparedSeries` fixtures (or make the field optional). Compute it
   from `datasetEpoch` + `windowRevision` + style options + `studySource` +
   session + replay cursor. Replace the ad-hoc cache key in `_prepareSeries`.
   Do not edit code in this round.
5. **Honor studySource.** Pass display bars when set; include prepared revision
   in the study key; re-evaluate on style/option change; add per-study result
   revision (feeds T05).
6. **Land display-bar accessors and hand off the view changes.** T01 owns the
   prepared values, revision, and display-bar accessors. T04/T08/T09 consume
   those accessors for legend/hover/drawings; T01 does not edit `chart.ts` view
   paths concurrently with those tracks.
7. **Wire cache/request manager** into the controller and add the matrix above
   as unit + integration tests. Gate wording: **no superseded request remains in
   flight and no stale result is applied**. Only after the matrix is green,
   including the §5.3 test list, should the feed be advertised as
   production-capable.

Non-goals for this track: brick/box algorithms (T04), study math (T05), pane
layout (T06), public API names (T00).

### 5.3 Required doc and test updates (land with implementation, not now)

Tests that must exist before the gate can pass:

| Test | File to extend/add | Assertion |
| --- | --- | --- |
| HA `studySource` | `tests/unit/chart-types.test.ts:176-185` | `prepareChartSeries(..., "heikin-ashi").studySource === "display"` |
| HA display legend | new view/unit test (co-owned T04/T08/T09) | Legend OHLC equals HA bar OHLC, not the source bar |
| Renko display legend | new view/unit test (co-owned T04/T08/T09) | Legend OHLC/volume equals the brick, per-brick hover differs |
| `updateLast` revision | `tests/unit/data.test.ts:123-130` | `revision` increments on an effective patch; a no-op patch does not |
| Stale catch | new controller/feed test | A rejected old load cannot clear loading or emit `error` for the new dataset |
| Backfill prepend | `tests/unit/data.test.ts`, new integration test | Prepend shifts indices, bumps `windowRevision`, preserves viewport, recomputes studies |
| Backfill does not resubscribe | new feed-instrumentation test | Subscription count and GUID unchanged across a prepend |
| Reconnect | new feed test | Cache reset, new `datasetEpoch`, full reload, new GUID, no cross-gap merge |
| No abandoned request | new feed/request-manager test | Superseded request is cancelled (signal/cancel) and its result cannot be applied |

Fixture coordination: `PreparedSeries.revision` is a public type change. Update
the `PreparedSeries` contract in `docs/11-public-api.md` (baseline line 263) and
either make the field optional or update the minimal `PreparedSeries`-shaped
fixtures in `tests/unit/render-pane-clip.test.ts` plus the casts in
`candle-geometry.test.ts`, `study-outputs.test.ts`, and `study-plots.test.ts`.
Coordinate with T00 before changing the exported type; line numbers may move
with concurrent T00 edits.

Docs that currently assert the old source/raw behavior and must be reconciled
with the implementation:

| File | Conflict to resolve |
| --- | --- |
| `docs/02-rendering.md:394` | Keeps legend on raw OHLC and says bar-aligned types evaluate on source OHLCV |
| `docs/02-rendering.md:332` | Renko studies use display but legend reports raw source OHLC |
| `docs/02-rendering.md:296-305` | HA section leaves legend raw/HA ambiguous, then chooses raw |
| `docs/05-ui.md:209` | HA legend continues to report raw OHLC |
| `docs/08-capability-matrix.md:11,28` | HA described as transformed series with raw legend; clarify `barAligned` and `studySource` are orthogonal |
| `docs/17-core-architecture-parity.md:37,149,250` | Current-state rows say HA studies/legend read raw; update after implementation (300/334/385 already target HA-consistent values) |
| `docs/11-public-api.md` (`PreparedSeries`, baseline line 263) | `PreparedSeries` field list must include `revision` (T00) |
| `docs/04-testing.md` CT-08 | Extend “HA display bars remain mapped” with the study-source/legend expectation |

### 5.4 Cross-track handoff

- **T01 owns** prepared-series values, source/display mapping, revision identity,
  feed contract, and the data/prepared tests above.
- **HA/Renko display-legend work is co-owned with T04/T08/T09.** T01 lands the
  display-bar accessors; those tracks own the legend, hover, and drawing
  consumption.
- **T04 (chart types), T08 (drawings), T09 (legend/UI) consume** the display-bar
  accessors and prepared revision; they own the view-side rendering, legend,
  hover, and drawing changes.
- **PreparedSeries.revision remains T00-gated.** T00 approves the public field
  and the `docs/11-public-api.md` update before T01 changes the exported type.
- **T05** consumes the per-study revision and the corrected study input source;
  it must not re-derive display bars independently.
- **Sequencing:** T01 implementation remains after T00.1 and T03/T07 controller
  extraction, and before T05/T08. Controller sequencing otherwise follows
  `docs/19`.

## 6. Acceptance evidence

Correction round 2026-10-24: docs-only. No source, test, config, or app changes;
no commits. This section records evidence identity; the final gate verdict is in
§8.

- **E2 (five bundles):** parent analysis
  `ev_ad5e3c8ee535220ad8f2bfedc05e849096474ff36107871258777c6340a10277`;
  `ev_2817dc5257b967a0387f650c00f005fcfdefc27aa0e4ea181bb66286fbd3c16a`
  is a summary view of that parent, not the original. Review re-run
  `ev_3ec9bdb7c21423a290663931d8fc860e7072825d2be0288f9e640fddf3f9c80c`
  (parent `ev_de1f0dedbcd1d8e249fe70db37dcaa86a0f4767092be51572262adff4ce614c5`)
  reproduces 338 modules and 135,077 AST nodes.
- **E3 (37039 chart-style map):**
  `ev_ef51cd3fc960589853451bce466dd5faf1f52ff17ddf7dd8580a270e1911b843`
  (summary view; parent
  `ev_b08747de9e166a4d8b044d504a5712efa0bdce17cb3b97a62305fd642e8c2546`);
  34 modules, 16,417 AST nodes.
- **Withdrawn pointer:** `ev_0ae94d3f1103038f51da0c773f94f48666e5a7e6b789ab94c8f308313eed798b`
  is not the 37039 analysis; its parent `ev_7ae1b2adb5fea04172dab3bafd2f4f790027974f4e3e2b453091fadb312e6279`
  analyzed `js/69484…`, which contains none of the bar-set IDs. Do not cite it
  for E3.
- **E4 (BarSet literals):** corroborating view
  `ev_053d1684fa762260916f81d11791516a1fbabb49f6d04e503123ceb5fe92fd7f`
  (parent `ev_440ec91f4427e37b7a8816bf48a95b61f3b274f0681086bfefceb1e597c83c1f`),
  40 modules, 5,575 AST nodes.
- All analyses are bound to root artifact
  `ba1ba1cf9492b1678b7fcc72a48811c2e6f30494e3c806d96667024d0a07ae3f`.
- Bundle SHA-256 values are in Table 2.1 and the E3 row; live captures
  `out4.json`, `out5.json`, `out6.json` and screenshots are under `/tmp/tvprobe/`
  (session-local, not durable). The fresh HA/Renko re-capture belongs to the
  review (`.parity-evidence/review/recapture-t01.json`) and was not re-run here.
  Re-capture all live evidence before using this dossier as a gate.

## 7. Unknowns and residual risk

| Unknown | Why it matters | Next probe |
| --- | --- | --- |
| Backfill response shape: no data or index-shift frame was captured after `request_more_data` | The prepend implementation must not assume a full-window re-send until it is observed | Pan a Renko/candle chart and wait for the data update; record `timescale_update`/`du` with `index_diff` |
| The library's exact stale-`getBars` policy (drop, cache, or apply by range) is undocumented | Determines how much explicit request-token logic Atlas needs | Controlled harness with two overlapping `getBars` ranges and a delayed callback |
| Unsubscribe overlap is “typically 5 s”, not contractual | Subscription leak/duplicate updates during fast switches | Library demo with instrumented subscribe/unsubscribe timestamps |
| Native reconnect path was not observed (offline emulation did not sever the socket) | Reconnect semantics rest on docs (E9), not live evidence | Terminate the WebSocket from the page, then observe reset/resubscribe |
| Whether `onResetCacheNeededCallback` forces a full reload or a visible-range reload | Affects backfill/correction cost | Library harness with a callback fired after a synthetic correction |
| HA study behavior in the embeddable library vs the native chart | The bar-set evidence is from the native site; docs say scripts see synthetic HA OHLC | Charting Library demo with a custom study on an HA chart |
| Duplicate display times for sequence bars | Time-keyed drawings/hover can snap to the wrong brick | Inspect a production Renko series for repeated brick times; test `indexForTime` |
| Renko volume semantics (Atlas splits a source bar's volume across bricks) | Legend/study volume may disagree with TradingView | Compare a brick's volume against the sum of contributing trades |
| `data_status`/`has_empty_bars`/`session_holidays` behavior | Empty-session handling and gap policy | Library harness with a holiday + `has_empty_bars` |
| Proprietary wire tags (`s1…s7`) are not the public contract | Copying them would be a clean-room violation and a maintenance trap | None — use only as a conceptual model |

Confidence summary:

- High/observed: chart styles are bar-set studies (E3), display legend values
  (E16), subscription dataset identity (E8), merge rules (E8/E9), period params
  (E6), no-data (E7), count-based backfill request + study reload (E15).
- Medium/derived: exact study-input semantics in the embeddable library (E3/E10
  + inference), reconnect behavior (docs only), duplicate-time impact,
  backfill response shape (request observed, response not).
- Narrow: E4 proves `BarSet` in alert formatting only.
- Inferred: recommended Atlas revision-key composition; per-study revision
  granularity; display-bar accessor ownership split.

## 8. Verifier verdict

**Verdict:** PASS — final Gate A.
**Checked by:** independent Gate A verifier (`docs/parity/reviews/T01-analysis.md`)
**Date:** 2026-10-24
**Discrepancies:** none blocking. Final clarifications applied: page ordering uses
monotonic `requestId` (not a hash comparison); `windowRevision` is a monotonic
counter; E15 no longer assumes a full-window re-send.
**Repro commands:** §2 tables, §6 evidence identities, and
`docs/parity/evidence/tradingview-baseline.md`
**Accepted residual risks:** §7 unknowns remain open; live captures are
session-local; backfill response shape is unverified; reconnect is docs-only.
**Implementation precondition:** T00.1 and T03/T07 controller extraction;
`PreparedSeries.revision` remains T00-gated.


## 9. T01a implementation record (2026-10-25)

Implemented:

- `PreparedSeries.revision` and a prepared key covering symbol, timeframe, session, chart type, options, study source, store revision, replay cursor.
- Display identity with `displayIndex`/`sourceIndex`/`occurrence`; deterministic duplicate-time lookup and `displayIndexForTime(time, occurrence)`.
- `studySourceForChartType`: HA, Renko, line break, Kagi, P&F evaluate on display bars; normal/drawdown on source.
- Study evaluation key includes prepared revision + study source; re-evaluation on chart-type/options/replay/data changes.
- Legend payload now carries display bar + source bar, display/source indices, consistent total.
- Tests: `prepared-series.test.ts` (5) and extended chart-type tests.

Verified at implementation time: typecheck pass; 69 files / 517 tests; demo:check pass 604.2 KiB / 640 KiB; visual smoke 5/5.

T01c replaced these gaps with live subscriptions, backfill, reset-cache reload, and `cancelBars` propagation.


## 10. T01b implementation record (2026-10-25)

Implemented:

- `core/feed.ts`: `ChartFeed` v1 with required `loadBars`, plus `resolveSymbol`, `subscribeBars`, `cancelBars`, `BarRequest`, `BarPage`, `HistoryMetadata`, `ResolvedSymbolInfo`.
- `AtlasChart.loadData`: the only history path is `loadBars`; it passes a monotonic
  `requestId` + `AbortSignal`, aborts the previous request, drops stale success
  and stale failure, and settles loading on the current request only.
- Removed the optional `snapshot`/`load` feed fallback. Initial paint now follows
  the same v1 load path; compare-series hydration uses `loadBars` asynchronously.
- Refreshed the five T12 smoke goldens for the intentional asynchronous initial
  viewport (150 default daily bars).
- `destroy()` aborts the in-flight feed request.
- `MockFeed.resolveSymbol` and `MockFeed.loadBars` adapter.
- `DataStore.mergeBar` explicit `replaced`/`appended`/`rejected-older`/`invalid`; `updateLast` bumps revision only on an effective change; `upsertLast` returns the merge result.
- Tests: merge result/revision, `MockFeed` v1, aborted request, and chart `loadBars` preference/request identity.

Verified: typecheck, full tests, demo:check, visual smoke.

T01c closed these in §11.


## 11. T01c subscription slice (2026-10-25)

Implemented the live-bar lifecycle:

- `AtlasChart` subscribes through `ChartFeed.subscribeBars` after a successful
  load/snapshot and keeps one subscription per symbol/timeframe.
- `onBar` merges through `DataStore.mergeBar`; stale/invalid bars are ignored,
  replacements recompute studies, and appends follow the right edge only when
  the viewport was already at latest.
- `onResetCacheNeeded` reloads quietly; detach happens before every load and on
  destroy. Subscriptions are re-established after the reload settles.
- Integration coverage for replace/append and destroy cleanup.

Backfill slice:

- Reaching the left viewport edge triggers `loadBars` with `firstDataRequest:
  false`, `to: first.t - 1`, and a `countBack` covering two screens.
- Older bars are deduped/prepended through `DataStore.prepend`; the viewport is
  shifted by the added count so visible content stays anchored. `metadata.noData`
  or a no-op prepend latches exhaustion until the next load.
- Backfill requests carry a monotonic request id and `AbortSignal`; a new load or
  destroy aborts them.
- Added integration coverage for the request shape and prepend.

Cancellation slice:

- `loadData` calls `cancelBars` for the superseded request before aborting it.
- Backfill calls `cancelBars` for the in-flight backfill on a new load or destroy.
- The unused `FeedRequestManager` and its test were removed; `AbortSignal` plus
  the feed's `cancelBars` is the single cancellation path.

Reconnect remains host-driven through `onResetCacheNeeded`; the engine does not
own a WebSocket transport.


## 12. Meridian feed v1 cutover (2026-10-25)

- Meridian's compare add/restore paths now call `ChartFeed.loadBars` and set
  compare series after the chart is ready.
- Alert source loading and simulated alert ticks call `MockFeed.loadBars`
  directly; live alert bars are merged after the async base load.
- No `feed.snapshot(...)` or `feed.load(...)` call remains under `demo/`.
- `MockFeed.snapshot`/`load` were removed; `barsFor` is the synchronous fixture
  accessor and `loadBars` is the only feed contract.
- Replay still works from the chart store (`ReplayController`), not from a feed
  snapshot; demo replay start/step/exit verification passes.
- `demo:verify` now waits for the async shell compare operation instead of a
  fixed timeout.
