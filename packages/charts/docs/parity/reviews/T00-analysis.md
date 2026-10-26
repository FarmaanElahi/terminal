# T00 — Analysis Gate A Review

**Verdict:** PASS
**Track:** T00 — Contract, API, Program
**Artifact reviewed:** `packages/charts/docs/parity/T00-contract.md`
**Artifact SHA-256:** `3f10bb00c0beae51570533ed6a646cf73f6f59945318197db12f5d44cb7e55a2`
**Baseline:** `0392189` (`039218970ff4a959203dd70b1c4edfade78d4904`)
**Execution board:** `packages/charts/docs/19-reference-platform-parity-execution.md` (`41320c5d…7c36`)
**Reviewer:** independent verifier, fresh context
**Date:** 2026-10-24
**Review mode:** read-only. No source, test, config, app, or analysis-document edits.
The only durable write is this review.

---

## 1. Verdict summary

T00 passes Gate A. The three load-bearing claims are supported:

1. **The counts are exact.** `src/index.ts` = 574 names, `src/browser.ts` = 136,
   `AtlasChart` = 157 public members (109 methods, 46 properties, 1 getter,
   1 constructor), render exports = 41. All reproduce from a fresh declaration
   emit at `0392189`.
2. **The Atlas gap map points at real code.** Nineteen spot-checks all match,
   including the destroy gaps, implicit localStorage, constructor auto-load,
   public store/scales/layers, and the missing export-snapshot test.
3. **The v0 direction is coherent.** A canvas chart plus a host-owned DOM chrome
   contract is compatible with the stated "chart/scales = canvas, menus/toolbars/
   dialogs = native DOM" requirement. The optional `@terminal/chart-ui` is a
   chrome-only consumer, not a second renderer.

The defects found are **evidence-labelling and internal-consistency errors**,
not wrong counts, wrong code claims, or a wrong direction. They are listed in
§9. None requires a new evidence round.

---

## 2. Evidence identity re-checked

### 2.1 Command

```bash
cd /Users/farmaan/Public/Code/terminal-charts/.parity-evidence/reference-platform/2026-10-24
for f in js/chart-renderer.*.js js/main_chart.*.js js/chart-widget-gui.*.js \
         js/header-toolbar.*.js js/69484.*.js js/59105.*.js js/22240.*.js \
         js/chart-toolbar-hosts.*.js; do
  shasum -a 256 "$f"; stat -f%z "$f"
done
```

### 2.2 Eight cited bundles

Every path, byte size, and SHA-256 matches the dossier's §2.1 table.

| ID | File | Bytes (cited = computed) | SHA-256 (cited = computed) |
| --- | --- | ---: | --- |
| E1 | `js/chart-renderer.76c284d6bf44b2659fc0.js` | 52,749 ✓ | `86d7944456dbccbd61fb15ec18b932c06efd8224292f9b64448167eb83979725` ✓ |
| E2 | `js/main_chart.567b79df292f502504e5.js` | 124,364 ✓ | `7f54fb968e55668d78a81428795507dba1ec60ce97c724ed93e5e12c6eb1bf8b` ✓ |
| E3 | `js/chart-widget-gui.1704d20e4e7969de2039.js` | 203,504 ✓ | `639d67217868dcb348b5ade03ee9335da5f714cdf8c52c55e330eabec89887ce` ✓ |
| E4 | `js/header-toolbar.170e27bbdc8363a24a78.js` | 57,717 ✓ | `be5788f3c41dadf200b05798c061ffdc9168d89733385b3f516dba143839dfaa` ✓ |
| E5 | `js/69484.b6c9bd37cc8df209e33d.js` | 42,214 ✓ | `1a0f8790e0cbcc302fa1e463b79f322dd8f35b62c1622f09b176be828d6a0ba7` ✓ |
| E6 | `js/59105.a2b87494facb37679f7a.js` | 343,246 ✓ | `8c4d2fdcc8338082ee93d9dc61f2f1a77ccc48ce0bae6424c8d7f06a2a38e4e5` ✓ |
| E7 | `js/22240.69a6062e1d9b14715f04.js` | 1,361,192 ✓ | `5d998c7add3317cb1426f64f11c12306469eb78b5bdbd5c03f12e1a0f0952318` ✓ |
| E8 | `js/chart-toolbar-hosts.e36ef993444d94763214.js` | 9,792 ✓ | `60534a2370f227c48dcf9040b9badab0dbe2634d2d2db1a3c88e7d1e799ef8a7` ✓ |

**Provenance check (additional):** each filename resolves to exactly one entry in
`network.json`, and that entry's `bytes`/`sha256` equals the on-disk file. The
cited hashes are therefore the capture's hashes, not a later edit.

### 2.3 Captured page assets (E9)

| File | Bytes | SHA-256 | Match |
| --- | ---: | --- | --- |
| `page.html` | 427,554 | `004875d13627cf796f3183e2b89cd5ca94426889da3482814cb4f315e70be940` | ✓ |
| `page.txt` | 3,406 | `5551154006e7f89c23f0888027fa7348e10dda613fc34423f2d5150bc899fcf9` | ✓ |
| `page.png` | 208,514 | `52c75f7d61905e8e343bb20919793e9c7ddd4d714f37488a668199363167171d` | ✓ |
| `network.json` | 123,004 | `5762a10f25012f7e8248cef49a5c9a5557fbd5774f3ee7c3b170eb5831acffdc` | ✓ |

`page.png` is 1440×1000, consistent with the stated viewport and DPR 1. `network.json`
has 365 entries, all HTTP 200, summing to **15,921,052 bytes**. `page.txt`
contains the visible labels the dossier claims (AAPL, D/1D controls, Indicators,
Alert, Replay). The DOM marker claims (`header-toolbar`, `drawing-toolbar`,
`widgetbar-wrap`, `pane-top-canvas`, `pane-widget-chart-gui-wrapper`,
`layout__area--top/left/center/right`) are present.

### 2.4 E10 source identity — discrepancy

The dossier's E10 column is headed **“SHA-256”**, but the six values are 40-hex
**git blob IDs**, not SHA-256. Verified with `git hash-object` at `0392189`:

```
1e07dc22d1f810a8e1b476510de4a9350b85dcb5  packages/charts/src/browser.ts
1a6bbc67e4ea092cec027a765bbf7aead79aa031  packages/charts/src/chart.ts
efc09c929716eda9006f42ebd467e95debf5f594  packages/charts/src/index.ts
4860ef0e44c57994da6119615d08adaab255d5cf  packages/charts/package.json
7ff9fd37a682198c5b3dac1b60ec357a86c3513c  packages/charts/docs/11-public-api.md
6b44d160ab24cdba64ab7dab8f5add9c2f12cbd4  apps/web/src/client/components/chart/ChartWidget.tsx
```

**Finding:** identities are correct and reproducible, but the algorithm label is
wrong. See F1.

---

## 3. REA reproducibility

### 3.1 Calls

Three focused `analyze_javascript_application` calls were re-run with the
dossier's parameters:

```text
input_path: /Users/farmaan/Public/Code/terminal-charts/.parity-evidence/reference-platform/2026-10-24
format: directory
detail: summary
source_paths: ["js/59105.a2b87494facb37679f7a.js"]
source_paths: ["js/chart-widget-gui.1704d20e4e7969de2039.js"]
source_paths: ["js/chart-toolbar-hosts.e36ef993444d94763214.js"]
```

### 3.2 Results

| Bundle | Cited evidence ID | Reproduced evidence ID | Parent | Modules | AST nodes | Findings | Match |
| --- | --- | --- | --- | ---: | ---: | ---: | --- |
| `59105` (E6) | `ev_bd9bf975…bc7317` | `ev_bd9bf975d70c0178258cc4a66ef6908b0e39fd12444a9c581b9381aed3bc7317` | `ev_ae3a9d9c…d5aae` | 228 | 91,744 | 3,653 | exact |
| `chart-widget-gui` (E3) | `ev_b7c01e27…c952645` | `ev_b7c01e27a4a19ff302afb052218809827e92cdb3209cddea2de65da75c952645` | `ev_360a07cd…abfe0` | 89 | 42,661 | 347 | exact |
| `chart-toolbar-hosts` (E8) | `ev_f6a17ba2…887fdb` | `ev_f6a17ba20e28fb72099ea2b4e672a7251c86d88fdb7745218bab7fe5c2887fdb` | `ev_dfbe980b…cc5be1` | 4 | 2,642 | 26 | exact |

The dossier's cited IDs are byte-identical strings (the table abbreviates them
for width). Cited = reproduced:

```text
59105:               ev_bd9bf975d70c0178258cc4a66ef6908b0e39fd12444a9c581b9381aed3bc7317
chart-widget-gui:    ev_b7c01e27a4a19ff302afb052218809827e92cdb3209cddea2de65da75c952645
chart-toolbar-hosts: ev_f6a17ba20e28fb72099ea2b4e672a7251c86d88fdb7745218bab7fe5c2887fdb
```

All three also match `text_bytes_read` (343,246 / 203,504 / 9,792). Directory
root SHA-256 is `ba1ba1cf9492b1678b7fcc72a48811c2e6f30494e3c806d96667024d0a07ae3f`.
Coverage is partial in every case, with dynamic-call/object-flow unknowns and
the 366 unselected files declared — the same limitation class the dossier states.

### 3.3 Symbol-level checks

| Claim | Reproduced location | Result |
| --- | --- | --- |
| `createStudy`, `removeEntity`, `getAllStudies`, `createMultipointShape`, `getPanes`, `getTimeScale`, `executeActionById`, `saveChartToServer`, `setVisibleRange`, `getVisibleRange`, `undo`, `redo` exist | E6 | All present, in chart-API class context (`this._chartWidget…`) |
| `createStudy` callback guard | E6 line 41 col 1433 (string), enclosing `console.warn` at ~1420 | Exact code path: `if("function"==typeof s) return console.warn('"createStudy" does not take "callback" parameter anymore'), Promise.resolve(null)` |
| `setEntityVisibility` deprecation | E6 line 41 col 1144 | Exact: `console.warn("\`setEntityVisibility\` is deprecated. Use shape/study API instead")` |
| `exportData` rejection | E6 line 43 col 1504 (string), `return Promise.reject(` at ~1467 | Exact: `Promise.reject("Data export is not supported")` |
| `emitOnce("onChartReady")` after counter reaches zero | E7 line 57 col 2770 | Exact: `d=()=>{--a,0===a&&h()}` with `h=()=>{l||(l=!0,re.emitOnce("onChartReady"))}` |
| `header_widget` 12 subsets | E5 line 3 col 882 | Exact array, in the cited order |
| `charting_library_base` composition | E5 line 3 col 11042 | 75 subsets, including `header_widget`, `legend_widget`, `left_toolbar`, `right_toolbar`, `control_bar`, `timeframes_toolbar`, `context_menus`, `property_pages`, `header_saveload`, `object_tree_legend_mode` |
| “~189 simple feature keys” | E5 registry | JSON registry has 216 keys, 26 with `subsets`; 216 − 26 = 190, minus the non-feature module key `14851` = **189** |
| `createChartToolbarHosts` adapter | E8 module `483858` | Exact: watched values with `.readonly()`, `undo`/`redo`, `removeAll*`, `zoomOut`, `resetScales`, chart-settings/object-tree openers, `release()`, `onAboutToBeDestroyed` cleanup |

### 3.4 Label honesty

The §2.2 matrix is honest: shipped-artifact claims carry the “static syntax does
not prove execution” limitation, and the page capture is labelled
`historical-reference`. Two prose headings are **not** honest enough and are
listed in §8/F3:

- §3.2 “Observed runtime guards” — these are static code paths in the shipped
  bundle, not observed execution.
- §3.6 “Deprecations are runtime-visible” — inferred from static source.

---

## 4. Public documentation check

| Dossier claim | Source checked | Result |
| --- | --- | --- |
| Constructor accepts container/library path/datafeed/chart/data/size/UI/features/studies/save-load options, including `enabled_features`, `disabled_features`, `overrides`, `custom_indicators_getter`, `save_load_adapter`, `load_last_chart`, `auto_save_delay`, `saved_data`, `settings_adapter`, `autosize` | Widget Constructor | Confirmed; every named option appears in the cited sections. `container` is documented as the element inside which the chart iframe is placed. |
| `onChartReady` runs after all data is loaded; call other methods only after it | Widget methods → onChartReady | Confirmed. |
| `chart(index?)` / `activeChart()` return `IChartWidgetApi`; widget `subscribe`/`unsubscribe` is separate from chart event subscriptions; host must unsubscribe when switching charts | Widget methods → chart, activeChart, subscribe/unsubscribe | Confirmed, including “the library does not manage the event subscriptions” across multi-chart layouts. |
| `applyOverrides`, `applyStudiesOverrides`, `setSymbol(symbol, resolution?, callback)`, `changeTheme`, `onShortcut`, `takeClientScreenshot`, `closePopupsAndDialogs` | Widget methods | Confirmed. |
| `widget.remove()` destroys the widget | Cited widget-methods page | **Not listed on that page**; it is an `IChartingLibraryWidget` member. Keep, but cite the API interface. |
| `chartsCount()` supports multi-chart layouts | Widget methods | Weakened: the page lists `chartsCount` under **“Trading Platform methods”**, not Advanced Charts. |
| Datafeed callbacks asynchronous; ascending bars; daily/weekly/monthly at 00:00 UTC; `[from, to)`; `countBack` priority; `noData` stops requests; same-time bar replaces the whole bar; no historical updates without reset | Datafeed API | Confirmed exactly, including the “putToCacheNewBar: time violation” warning and `onResetCacheNeeded` + `chart.resetData()`. |
| Multiple subscriptions pair by `listenerGuid`; library may call in any order and with delay | Datafeed API → Multiple subscriptions / unsubscribeBars | Confirmed. |
| Featuresets gate header, toolbars, legend, timeframes, control bar, property pages, context menus | Featuresets | Confirmed; all named featuresets exist and default On. `header_saveload` is explicitly “not part of the `header_widget` featureset”, matching the dossier's separate listing. |
| `header_widget` shows the header panel and Symbol Search | Featuresets → header_widget | Confirmed. |
| Custom indicators via `custom_indicators_getter(PineJS) => Promise<CustomIndicator[]>`; `name`, `metainfo`, `constructor.init/main`; Pine Script unsupported | Custom indicators | Confirmed. |
| Save/load: host implements REST/API handlers/low-level storage; widget owns Save/Load UI unless `header_saveload` disabled; `auto_save_delay` + `onAutoSaveNeeded` + `saveChartToServer`; `saved_data` / `load_last_chart` | Saving and loading | Confirmed. |
| Versioning via `reference platform.version()`, versioned docs, release notes, pin-and-review | Update the library | Confirmed; v26–v32 selector present, private repo and non-redistributable stated. |

**Docs verdict:** the public-contract model in §3 is supported. The only
factual slips are `chartsCount` scope and the `remove()` citation.

---

## 5. Export and member count reproduction

### 5.1 Command

```bash
cd packages/charts
rm -rf /tmp/atlas-dts-verify
./node_modules/.bin/tsc -p tsconfig.json --noEmit false --declaration \
  --emitDeclarationOnly --outDir /tmp/atlas-dts-verify
node ../../.parity-evidence/verify/count-surface.mjs   # TS compiler API over the emit
```

The emit is 87 `.d.ts` files and exits 0. The scripts are temporary verifier
helpers under git-ignored `.parity-evidence/verify/`.

### 5.2 Reproduced counts

| Surface | Claimed | Reproduced | Delta |
| --- | ---: | ---: | --- |
| `src/browser.ts` exported names | 136 | **136** | 0 |
| `src/index.ts` exported names | 574 | **574** | 0 |
| `src/core/index.ts` exported names | 511 (438 beyond browser) | **511**; 574 − 136 = **438** | 0 |
| `AtlasChart` public members incl. constructor | 157 | **157** | 0 |
| — methods | 109 | **109** | 0 |
| — public properties | 46 | **46** | 0 |
| — public getters | 1 | **1** (`paintBars`) | 0 |
| — constructor | (1, implied) | **1** | 0 |
| Render exports in `browser.ts` | 41 | **41** | 0 |
| — non-contract internals | 38 | **38** (41 − `ThemeName`, `StudyPriceLabel`, `StudyPlotHit`) | 0 |

Render breakdown by originating module:

| Module | Exports |
| --- | ---: |
| `render/renderer.ts` | 19 |
| `render/study-renderer.ts` | 12 |
| `render/study-plot-path.ts` | 8 |
| `render/study-hit-test.ts` | 2 |
| **Total** | **41** |

Group totals in §4.1 also reconcile:
22 (facade/payloads) + 18 (alerts) + 22 (settings) + 11 (chart types) +
14 (study results) + 8 (study-legend/compare/document/drawings/replay/telemetry/
core scalar) + 41 (render) = **136**.
Retained estimate: 16 + 18 + 13 + 5 + 3 + 22 + 8 = **85**.

### 5.3 Catalog counts (used by C10)

Reproduced from source:

- `STUDY_DEFINITIONS`: **41**
- `DRAWING_TOOLS`: **14**
- `CHART_TYPE_OPTIONS`: **20** (1 `DEFAULT_CHART_TYPE` + 19 inline)
- `src/chart.ts`: **3,981 lines** (claimed 3,981)
- `demo/ui`: **8,182 lines** (claimed 8,182)

### 5.4 Unnameable public types — weakened

A compiler-API pass over the facade declarations in `chart.d.ts` that `browser.ts`
exports found **30** type names referenced by public declarations but not
exported by `browser.ts`. The dossier's claim 19 lists 14 and §4.2 lists 16.

Directly referenced, and correctly listed: `Bar`, `Timeframe`, `PriceScaleMode`,
`ChartTool`, `ChartPoint`, `ChartTheme`, `Drawing`, `DrawingType`,
`PaneLayoutState`, `FeedTimeframeConfig`, `TimeframeValidation`, `AlertLineChip`.

Not directly referenced (0 occurrences in `chart.d.ts`): `DrawingStyle`,
`DrawingAnchor`, `PaneState`, `PaneScaleState`. They are reachable only through
non-exported `Drawing` / `PaneLayoutState`, so “referenced by public signatures”
is imprecise.

Names the dossier omits but a host would also need to name today:
`ChartLayout` (returned in `PaneLayoutPayload`), `CommandStack`, `DataStore`,
`PriceScale`, `TimeScale`, `ReplayController`, `StudyEngine`, `Telemetry`,
`VisibleRange`, `TimeTick`, `HoverState`, `PanState`, `PendingDrawing`,
`DirtyState`, `DrawingHandleHover`, `CompareOverlay`, `PaneScaleSide`,
`FeedTimeframeConfigInput`.

The **conclusion** — that the facade leaks unnameable types and this is a
contract hole — is correct. The inventory and the 14-vs-16 count are not. See F2.

---

## 6. Atlas code spot-check

All rows were checked against source at `0392189`; no source file is modified.

| # | Dossier claim | Verified location / behavior | Result |
| --- | --- | --- | --- |
| 1 | Root star-exports core plus browser → 574 | `src/index.ts:1–2` exactly; 574 in emit | Confirmed |
| 2 | Package exposes `.`, `./core`, `./render`, `./browser` | `package.json:7–12` exactly | Confirmed |
| 3 | Browser entry has 41 render exports at `browser.ts:109–158` | Block starts line 109, ends 158; 41 names | Confirmed |
| 4 | 46 public properties incl. `store`, `priceScale`, `timeScale`, `layers`, `preparedSeries`, `paneScales`, `compareOverlays`, `replay`, `history`, `stats` | `chart.ts:423–479`; emit confirms all 46 | Confirmed |
| 5 | `emit` public | `chart.ts:1510` | Confirmed |
| 6 | `key()` / `invalidate()` public | `chart.ts:1506` / `1659` | Confirmed |
| 7 | `loadData` catches feed errors, logs, emits, resolves | `chart.ts:1549–1599`; `catch` calls `console.error`, `emit("error")`, returns | Confirmed |
| 8 | Constructor auto-loads and may emit synchronously | `chart.ts:525–607`; snapshot branch emits `symbol` at 602 and `chartType`; otherwise `void this.loadData()` at 606 | Confirmed |
| 9 | `ChartFeed` = `load` + optional `snapshot` | `chart.ts:146–153`; **also** optional `timeframeConfig` and `timeframeConfigForSymbol` | Confirmed, wording incomplete |
| 10 | `destroy()` persists, removes listeners/observer/a11y, but not canvases/ARIA/feed abort | `chart.ts:3952–3979`; no `layers` removal, no `removeAttribute`, no abort | Confirmed |
| 11 | Implicit localStorage, key `atlas.drawings.v1`, all instances collide | `chart.ts:553` default key; `556` `window.localStorage`; `633–693` loads drawings/state | Confirmed (cited range 553–554 misses 556) |
| 12 | DPR capped at 2; minimum 220×240 | `chart.ts:1620–1622` | Confirmed |
| 13 | 20 `onX` event callbacks, no disposer, no ready promise | `chart.ts:326–371`: 20 event callbacks **plus** `onTextRequest` = 21 `on*` option keys; no `whenReady`, `on(`, `version` | Confirmed, count wording off by one |
| 14 | Docs list 18 event names, omitting `alerts` and `timeframeConfig` | `docs/11-public-api.md:215–217` lists 18; `AtlasChartEventName` at `chart.ts:305–324` has 20 incl. both | Confirmed |
| 15 | No browser.ts test, export snapshot, or boundary lint | 0 test files reference `browser`; `tests/unit` has no public-api test; `scripts/parity` has only `capture-reference.mjs` | Confirmed |
| 16 | Demo UI imports `../../src/*` | 34 imports across 8 `demo/ui` files | Confirmed |
| 17 | `apps/web` has a reference host but no Atlas host | `ChartWidget.tsx` constructs `window.reference platform.widget`; 0 references to `@terminal/charts` or `AtlasChart` | Confirmed |
| 18 | `trading`/`events` are public placeholder settings | `core/chart-settings.ts:153–177`; neither is read in `chart.ts` | Confirmed |
| 19 | README claims `/core` and `/render` public and “Everything below” | `README.md:16–21` | Confirmed |

Additional reproductions:

| Command | Result |
| --- | --- |
| `pnpm --filter @terminal/charts typecheck` | Pass, exit 0 |
| `pnpm --filter @terminal/charts test:unit` | **37 files, 294 tests, all pass** (dossier: same) |
| `git status --short` | Only pre-existing `.gitignore` modification plus untracked parity docs/scripts; no source/test/config edits |
| `browser.tabs.list()` | `browser.disconnected` — reproduces claim 22 |

---

## 7. UI ownership assessment

**Requirement under review:** chart content and scales are canvas; menus,
toolbars, and dialogs are native/DOM.

**T00's decision:** v0 is a canvas chart with a documented host contract; the
host owns header, tool rail, status bar, legend, pane headers, dialogs, and
context menus; an optional `@terminal/chart-ui` may provide that chrome later.
The dossier explicitly redefines “headless” as “no host chrome, not no DOM”.

### 7.1 Coherence

| Surface | Required model | T00 assignment | Coherent? |
| --- | --- | --- | --- |
| Series/pane painting, scales, axes, crosshair, drawings, study plots, alert lines/markers | Canvas | `@terminal/charts` canvas layers | Yes |
| Header, tool rail/toolbar, status bar, workspace | Native/DOM | Host | Yes |
| Legend, pane headers | DOM chrome (not chart content) | Host, optionally `@terminal/chart-ui` | Yes, with a snapshot gap (F4) |
| Settings/alerts dialogs, context menus | Native/DOM | Host, optionally `@terminal/chart-ui` | Yes |
| Datafeed, storage, symbol search | Host | Host | Yes |
| Study/drawing/chart-type/shortcut metadata | Read-only catalog | `@terminal/charts`, host renders | Yes |

There is **no contradiction**. The optional UI package renders chrome only; it
does not take ownership of canvas or scales. Reference platform's widget-owned model is
a deliberate divergence, recorded with tradeoffs in §5.3, not a copied default.

### 7.2 Conditions for the decision to remain coherent

1. **Synchronous chrome snapshot.** If the host owns the legend/status, it must
   be able to render on mount, before any event fires. T00 lists `LegendPayload`
   and `StatusPayload` and an `on()` disposer model, but no `getLegend()` /
   `getStatus()` and no defined `getState()` shape. Events alone are race-prone.
   Add the snapshot (or make `getState()` normative and specify it).
2. **Capability schema.** `getCapabilities()` is named but not typed. Host chrome
   cannot gate controls without a defined `ChartCapabilities` field set.
3. **Hard rule for `@terminal/chart-ui`.** State that the package is DOM-only and
   may not own scales/axes/panes or paint chart content. The decision implies
   this; it should be written as a contract.
4. **Canvas teardown.** The host contract says destroy removes every canvas;
   today it does not. This is already a v0 guarantee (§5.4.5) and a gap row, so
   the direction is right; it must not be lost in T00.5.

### 7.3 Naming

“Headless” is redefined explicitly, but the word normally means DOM-free in this
codebase (`@terminal/charts/core` is described as headless). Recommend
“chrome-less” or “host-chrome” in the public v0 doc to avoid a second meaning.

---

## 8. Contradictions, overreach, and weakened claims

| # | Claim | Assessment | Severity |
| --- | --- | --- | --- |
| C1 | E10 column “SHA-256” | **Wrong label.** Values are git blob SHA-1; all six reproduce with `git hash-object`. | Medium (evidence hygiene) |
| C2 | Claim 19 lists 14 unnameable types; §4.2 lists 16; §4.1 says “add ~14” | **Inconsistent.** Also four listed names are not directly referenced by facade signatures. | Medium |
| C3 | §3.2 heading “Observed runtime guards” | **Overreach.** Static shipped syntax, not runtime observation. The dossier's own limitation column says execution was not proven. | Medium (label honesty) |
| C4 | §3.6 “Deprecations are runtime-visible” | **Inferred**, not observed. Reword to “the captured build contains a warning path”. | Low |
| C5 | §3.1 point 3: `chartsCount()` supports multi-chart layouts | **Weakened.** The cited page lists `chartsCount` under Trading Platform methods. | Low |
| C6 | §3.1 point 5: `widget.remove()` documented | **Not on the cited page.** True of the API interface; cite `IChartingLibraryWidget`. | Low |
| C7 | §7: “apps/web uses `chartReady()` as a fallback” | **Inverted.** `ChartWidget.tsx:332–339` prefers `chartReady()` and falls back to `onChartReady`. | Low |
| C8 | §3.5: changing indicator set “requires a new widget (observed in the in-repo DynamicPineChart host comment)” | A code comment is not an observation. The constructor-only `custom_indicators_getter` supports the inference. | Low |
| C9 | §3.3 / §4.3: `ChartFeed` has “only `load()` and optional `snapshot()`” | **Incomplete.** Also optional `timeframeConfig` and `timeframeConfigForSymbol`. The conclusion (no ranges, no listener identity) still holds. | Low |
| C10 | §4.3: “20 `onX` callbacks” | 20 *event* callbacks plus `onTextRequest` = 21 `on*` options. | Low |
| C11 | §4.1 keeps `StudyPriceLabel` because it is “returned by public methods”, but §5.2 removes `getStudyPriceLabels` | **Internal tension.** Either keep a public producer or drop the type. | Low |
| C12 | §4.4.3 says docs claim destroy releases “storage hooks”; docs also claim “canvases” | Understated, not wrong. Strengthen the row. | Low |
| C13 | Live-browser limitation | **Honest for this session**, reproduced `browser.disconnected`. But sibling tracks (T01, T08) cite `2026-10-24-live` controlled-replay captures, so it is not a program-level blocker. The standalone-library gap remains real. | Medium (scoping) |
| C14 | v0 facade is ~114 methods, vs 109 today | **Design risk, not a factual error.** The cleanup privatizes state and exports but does not shrink the method surface. See F5. | Medium (design) |
| C15 | Static API method names presented as the public contract | Properly caveated in the matrix; the *prose* sometimes reads as runtime behavior. Fix the headings, not the evidence. | Low |

No claim was found to be fabricated. No count was found to be wrong. No
recommended direction was found to be contradicted by the evidence.

---

## 9. Required fixes

These do **not** invalidate Gate A. Each is assigned to the T00 sub-step where it
must land.

### Blocking before the allowlist is frozen

**F1 — Correct the E10 identity label.**
Change the column to “git blob SHA-1 at `0392189`” (and keep the values), or
recompute and publish SHA-256. Add the `git hash-object` command to §2.4. (C1)

**F2 — Make the unnameable-type inventory consistent and complete.**
Pick one count (14 or 16), state whether a name is *directly referenced* or
*reachable through a non-exported type*, and either export or privatize the
additional direct references (`ChartLayout`, `CommandStack`, `DataStore`,
`PriceScale`, `TimeScale`, `ReplayController`, `StudyEngine`, `Telemetry`,
`VisibleRange`, `TimeTick`, `HoverState`, `PanState`, `PendingDrawing`,
`DirtyState`, `DrawingHandleHover`, `CompareOverlay`, `PaneScaleSide`,
`FeedTimeframeConfigInput`). (C2)

**F3 — Relabel static behavior.**
Rename “Observed runtime guards” → “Guards present in the shipped build (not
executed)”. Mark §3.6 deprecations as inferred from static code. Mark the
“new widget” statement as inferred from the constructor-only option. (C3, C4, C8)

**F4 — Define the host-chrome snapshot and capability contract.**
Specify `getState()` (or add `getLegend()`/`getStatus()`) and `ChartCapabilities`
so a host can render the legend/status and gate controls synchronously. Without
this, the host-owned chrome decision is not implementable without races. (§7.2)

**F5 — Justify or narrow the v0 method allowlist.**
The proposed groups total ~114 methods (today: 109). Either justify the
interaction-session methods (`beginDrawingEdit`, `previewDrawing`,
`commitDrawingEdit`, `cancelDrawingEdit`, `drawingScreenPoint`) as stable
contract, or move them behind a narrower editor sub-API. “No accidental exports”
is weaker if the method surface grows while state is privatized. (C14)

### Non-blocking corrections (land in T00.1/T00.2)

**F6 — Scope the live limitation.** Say “unavailable in the T00 session”, note
that sibling track captures exist, and keep T12 as owner of a live/standalone
check. Do not present the live gap as a program-wide blocker. (C13)

**F7 — Correct `ChartFeed`.** Mention `timeframeConfig` and
`timeframeConfigForSymbol`; keep the range/listener-identity gap. (C9)

**F8 — Fix `chartsCount`.** Cite it as Trading Platform-only, or cite
`IChartingLibraryWidget` for Advanced Charts. (C5)

**F9 — Fix the `onX` count.** “20 event callbacks plus `onTextRequest`”. (C10)

**F10 — Resolve `StudyPriceLabel`.** Keep `getStudyPriceLabels` or drop the type;
do not keep a return type with no public producer. (C11)

**F11 — Strengthen the docs row.** `docs/11-public-api.md` also claims canvases
are released; that is the more important contradiction. (C12)

**F12 — Clean-room note.** The §3.5 custom-indicator snippet is a paraphrase of a
public docs example. Mark it “illustrative API shape, not copied library code”
and keep reference platform assets/screenshots out of git. No asset was found in the
repository; `.parity-evidence/` is git-ignored and untracked.

---

## 10. Residual unknowns

| Unknown | Verdict | Reason |
| --- | --- | --- |
| Exact reference platform library version behind the capture | **Accept** | Capture is the public app, not a licensed release; version mapping is genuinely unknowable from the capture. |
| Standalone widget wrapper behavior (`new reference platform.widget`, `onChartReady`, `remove`) | **Accept** | No licensed standalone build. The dossier uses docs for this and says so. The v0 direction does not depend on copying it. |
| Whether `chartReady()` is a public promise API | **Accept, with wording fix** | `apps/web` prefers it; docs only promise `onChartReady`. Keep as unknown. (C7) |
| `ISubscription.subscribe(observer, callback, replay)` semantics | **Accept** | Docs/API page needed; does not change the `on()` + `Unsubscribe` decision. |
| Header ownership inside the standalone widget | **Accept, narrowed** | Docs say `header_widget` is on by default and shows the header panel. The dossier's “site chrome vs widget chrome” caution is correct for the capture. The v0 decision does not depend on resolving it. |
| Datafeed reconnect/backfill exact sequence | **Accept** | T01 owns it; the dossier freezes only the lifecycle shape. |
| `ChartFeed` v1 final field names | **Accept** | Explicitly delegated to T01, with one coordinated pre-0.1 change allowed. |
| Persistence opt-in migration impact | **Reject as “unknown”** | No in-repo consumer uses the package entry; 34 demo imports use `../../src/*`. Grep the demo and add a migration note — a known, bounded task. |
| External consumers of `/core` or `/render` | **Accept** | Package is private `0.1.0`; no in-repo consumer. Registry search is outside this repo. |
| T09 UI package scope/budget | **Accept** | Explicitly provisional; T09 owns it. |
| Trade-dress/legal review | **Accept** | T13 owns it; no assets copied. |
| v0 method-surface size | **Reject as “accepted”** | Must be justified before freeze (F5); not an open evidence question. |

---

## 11. Gate A checklist

| Gate A item | Result |
| --- | --- |
| Read analysis doc and source plan | Done |
| Re-run at least three key evidence checks | Done: 8 hashes, 3 REA analyses, 13 doc claims, full count reproduction |
| Live behavior where observable | Not observable: `browser.disconnected` reproduced; historical capture used and correctly labelled |
| REA static check on the pinned artifact using exact `source_paths` | Done for E3, E6, E8; exact evidence IDs and stats |
| Claims labelled observed/inferred/unknown | Mostly; F3 required for two prose headings |
| Atlas gap map points at real code | Yes: 19/19 spot-checks |
| Proposed model implementable | Yes in direction; F4/F5 required before freeze |
| No copied assets/screenshots committed | Verified: 0 tracked files under `.parity-evidence/`; no images in parity docs |
| No source/test/config edits by analyst | Verified via `git status` and file hashes |
| No accidental exports | Counts classify 136 browser / 574 root; 41 render exports broken down |

---

## 12. Handoff

- **Verdict:** PASS.
- **T00 may proceed to implementation.** Land F1–F5 as part of T00.1/T00.2 before
  the allowlist is frozen; F6–F12 can land in the same documentation pass.
- **No re-analysis required.** The evidence identities, REA results, counts, and
  code claims are reproducible.
- **Gate B must re-check** the final allowlist against F2/F5 and re-run contract
  checks C1–C3, because those are the checks most likely to drift when the export
  map changes.

### Reproduction commands used by this review

```bash
# 1. Bundle identity
cd .parity-evidence/reference-platform/2026-10-24
shasum -a 256 js/{chart-renderer,main_chart,chart-widget-gui,header-toolbar,69484,59105,22240,chart-toolbar-hosts}.*.js
stat -f%z js/*.js

# 2. Capture identity
python3 - <<'PY'
import json
n = json.load(open('network.json'))
print(len(n), sum(e['bytes'] for e in n))
PY

# 3. REA (three calls; detail=summary; exact source_paths as recorded)
#    tools.rea.analyze_javascript_application(input_path=<capture>, format=directory,
#      source_paths=["js/<bundle>"], detail="summary")

# 4. Atlas surface
cd packages/charts
./node_modules/.bin/tsc -p tsconfig.json --noEmit false --declaration \
  --emitDeclarationOnly --outDir /tmp/atlas-dts-verify
node ../../.parity-evidence/verify/count-surface.mjs
node ../../.parity-evidence/verify/unnameable-all.mjs

# 5. Baseline
pnpm --filter @terminal/charts typecheck
pnpm --filter @terminal/charts test:unit

# 6. Source identity
git rev-parse HEAD
git hash-object packages/charts/src/{browser,chart,index}.ts \
  packages/charts/package.json packages/charts/docs/11-public-api.md \
  apps/web/src/client/components/chart/ChartWidget.tsx
```
