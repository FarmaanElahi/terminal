# T00 — Contract, API, Program

**Status:** analysis; T00.1 implemented (`docs/parity/T00-implementation.md`)  
**Owner:** research sub-agent (T00)  
**Verifier:** pending  
**Roadmap:** `docs/18-production-grade-roadmap.md`  
**Execution board:** `docs/19-tradingview-parity-execution.md`  
**Baseline:** `0392189`  
**Analysis date:** 2026-10-24

---

## 1. Scope and questions

### In scope

- TradingView’s public **Charting Library widget contract**: construction, readiness,
  `chart()` / `activeChart()`, chart methods, event subscriptions, datafeed
  lifecycle, header/toolbar/legend ownership, custom studies, versioning and
  deprecation.
- The current Atlas public surface: `src/index.ts`, `src/browser.ts`,
  `package.json` exports, `AtlasChart`’s public members, and the types those
  signatures require.
- The supported UI model for `@terminal/charts`.
- Host lifecycle/ownership guarantees.
- API v0 include/exclude decisions that support P1–P5 without exposing renderer
  or model internals.

### Out of scope

- Implementing any API change, test, build change, or demo change.
- Re-analyzing all 365 captured bundles. Only exact source paths were selected.
- Copying TradingView code, assets, fonts, icons, screenshots, or trade dress.
- Claims about runtime behavior that were not observed or documented. The live
  browser was unavailable in this session (see §2.3).

### Questions

| ID | Question |
| --- | --- |
| Q1 | What is TradingView’s public widget contract: constructor options, `onChartReady`, `chart()` methods, event subscriptions, datafeed lifecycle, header/toolbar ownership, custom study API, versioning/deprecation? |
| Q2 | Which Atlas exports in `src/browser.ts` are genuinely public versus accidental internals? |
| Q3 | Should the supported UI model be an embeddable UI package or a headless chart with a documented host contract? |
| Q4 | What lifecycle/ownership guarantees does the host need: create/destroy, datafeed subscription, event unsubscribe, resize, persistence? |
| Q5 | What should API v0 include/exclude to support P1–P5 without leaking internals? |

### Method and limits

- REA `analyze_javascript_application` was run with **exact `source_paths`** on
  eight bundles. No whole-capture call was made. Each result is a static
  shipped-artifact observation; bundle bootstrap code was not executed.
- Public behavior comes from official Charting Library docs (latest, v26–v32
  selector visible) and from the in-repo TradingView host in `apps/web`.
- The live chart could not be observed: the desktop browser was not connected
  (`browser.tabs.open` returned `browser.disconnected`). The pinned page capture
  from 2026-10-24 is used as `historical-reference`, and is explicitly not
  treated as a live session.
- Atlas counts were produced from a temporary declaration emit
  (`tsc --emitDeclarationOnly` into a temp directory) and the TypeScript
  compiler API. No repository source, tests, config, or app files were changed.

---

## 2. Evidence

### 2.1 Evidence inventory

| ID | Artifact / source | SHA-256 | REA evidence (source-selected) | Scope / stats | Limitations |
| --- | --- | --- | --- | --- | --- |
| E1 | `js/chart-renderer.76c284d6bf44b2659fc0.js` | `86d7944456dbccbd61fb15ec18b932c06efd8224292f9b64448167eb83979725` | `ev_1b35b44222edf2e49be2cd9307d6150fdd06131e7f4e46365d82f7f14dc8843c` (parent `ev_e524ab63a4d36a573f126e40730d26dffb9d103859aee917b3dae05766e94207`) | 52,749 B; 32 modules; 12,607 AST nodes; 234 findings | Minified; static only; chart-page build |
| E2 | `js/main_chart.567b79df292f502504e5.js` | `7f54fb968e55668d78a81428795507dba1ec60ce97c724ed93e5e12c6eb1bf8b` | `ev_cc0b5469e79bf6b14da4ac77131dcdfc144730fb84a36bbef0424094b4d8c5e1` (parent `ev_819da80f4915f2daf84a1e4559187c27eaeb929ac02ef5762510331cd54657f0`) | 124,364 B; 69 modules; 37,349 nodes; 3,542 findings | Minified; static only |
| E3 | `js/chart-widget-gui.1704d20e4e7969de2039.js` | `639d67217868dcb348b5ade03ee9335da5f714cdf8c52c55e330eabec89887ce` | `ev_b7c01e27a4a19ff302afb052218809827e92cdb3209cddea2de65da75c952645` (parent `ev_360a07cdd775b6b842014f1536bc62e8e4fefd796cbbe71cf3f7cf6103fabfe0`) | 203,504 B; 89 modules; 42,661 nodes; 347 findings | Minified; static only |
| E4 | `js/header-toolbar.170e27bbdc8363a24a78.js` | `be5788f3c41dadf200b05798c061ffdc9168d89733385b3f516dba143839dfaa` | `ev_73cfffac14e912aa6d63d044560dbba81a41e309731381b44d3c8a3fb2e7d29c` (parent `ev_71e47fb2e75580a7ce8cbe0f74623a677e00a5130e7f58bcd7cbd9eeb3a4f784`) | 57,717 B; 50 modules; 14,208 nodes; 165 findings | Minified; static only |
| E5 | `js/69484.b6c9bd37cc8df209e33d.js` | `1a0f8790e0cbcc302fa1e463b79f322dd8f35b62c1622f09b176be828d6a0ba7` | `ev_49b81d583498cdfee9caa3cd44721499fcae0a667c7128f69551942612294bf7` (parent `ev_041b79932f409d1e0f390df288ba6c220fa3b7f76e227c6c993626702e959a47`) | 42,214 B; 37 modules; 7,151 nodes; 98 findings | Featureset registry, not runtime UI behavior |
| E6 | `js/59105.a2b87494facb37679f7a.js` | `8c4d2fdcc8338082ee93d9dc61f2f1a77ccc48ce0bae6424c8d7f06a2a38e4e5` | `ev_bd9bf975d70c0178258cc4a66ef6908b0e39fd12444a9c581b9381aed3bc7317` (parent `ev_ae3a9d9c953f5aa1da43a19460796d72c5d97273cdc93c32d311346a334d5aae`) | 343,246 B; 228 modules; 91,744 nodes; 3,653 findings | Minified; chart-page API class, not proof of standalone widget wrapper execution |
| E7 | `js/22240.69a6062e1d9b14715f04.js` | `5d998c7add3317cb1426f64f11c12306469eb78b5bdbd5c03f12e1a0f0952318` | `ev_da40d53cd17ab04e42ea5cc0a53261725488f1fef87298f3c705ce694f937894` (parent `ev_f9d0f75cb3c17236f167f21d3bfd544180744542a93252d26ed3134c70731a87`) | 1,361,192 B; 236 modules; 340,669 nodes; 3,219 findings | Minified; static only; largest bundle |
| E8 | `js/chart-toolbar-hosts.e36ef993444d94763214.js` | `60534a2370f227c48dcf9040b9badab0dbe2634d2d2db1a3c88e7d1e799ef8a7` | `ev_f6a17ba20e28fb72099ea2b4e672a7251c86d88fdb7745218bab7fe5c2887fdb` (parent `ev_dfbe980ba5b035873c3006e6cc9bedd0d7291a820d4e4f3e0e7239a1cc2c5be1`) | 9,792 B; 4 modules; 2,642 nodes; 26 findings | Minified; one build |
| E9 | Captured public chart page, 2026-10-24 | `page.html` `004875d13627cf796f3183e2b89cd5ca94426889da3482814cb4f315e70be940`; `page.txt` `5551154006e7f89c23f0888027fa7348e10dda613fc34423f2d5150bc899fcf9`; `page.png` `52c75f7d61905e8e343bb20919793e9c7ddd4d714f37488a668199363167171d`; `network.json` `5762a10f25012f7e8248cef49a5c9a5557fbd5774f3ee7c3b170eb5831acffdc` | n/a (capture, not REA) | 365 JS responses, 15,921,052 B; 1440×1000, DPR 1, en-US, UTC | Full tradingview.com app, not the standalone Charting Library widget; capture not live |

Raw capture root: `/Users/farmaan/Public/Code/terminal-charts/.parity-evidence/tradingview/2026-10-24/`
(git-ignored). Capture metadata: `docs/parity/evidence/tradingview-baseline.md`.

### 2.1a Atlas source identity (git blob SHA-1 at `0392189`)

These are **git blob IDs**, not SHA-256. They reproduce with `git hash-object`
against the baseline commit.

| ID | File | git blob SHA-1 at `0392189` |
| --- | --- | --- |
| E10 | `packages/charts/src/browser.ts` | `1e07dc22d1f810a8e1b476510de4a9350b85dcb5` |
| E10 | `packages/charts/src/chart.ts` | `1a6bbc67e4ea092cec027a765bbf7aead79aa031` |
| E10 | `packages/charts/src/index.ts` | `efc09c929716eda9006f42ebd467e95debf5f594` |
| E10 | `packages/charts/package.json` | `4860ef0e44c57994da6119615d08adaab255d5cf` |
| E10 | `packages/charts/docs/11-public-api.md` | `7ff9fd37a682198c5b3dac1b60ec357a86c3513c` |
| E10 | `apps/web/src/client/components/chart/ChartWidget.tsx` | `6b44d160ab24cdba64ab7dab8f5add9c2f12cbd4` |

E10’s scope is source and declaration analysis: ~4k-line controller; 136 browser
exports; 574 root exports; 8,182 demo UI lines. Static TypeScript; no runtime
execution.

### 2.1b Public documentation

| Document | URL | Sections used |
| --- | --- | --- |
| Widget Constructor | `https://www.tradingview.com/charting-library-docs/latest/core_concepts/Widget-Constructor/` | Advanced Charts parameters; Widget configuration; Chart configuration; Data configuration; Chart size; UI customization; Chart features; Indicators and drawings; Saving and loading chart |
| Widget methods | `https://www.tradingview.com/charting-library-docs/latest/core_concepts/widget-methods/` | `onChartReady`; `chart`; `activeChart`; `subscribe`/`unsubscribe`; `applyOverrides`; `setSymbol`; `changeTheme` |
| Datafeed API | `https://www.tradingview.com/charting-library-docs/latest/connecting_data/Datafeed-API/` | Asynchronous callbacks; `onReady`; `resolveSymbol`; `getBars`; `subscribeBars`; `unsubscribeBars`; Sequence diagrams |
| Featuresets | `https://www.tradingview.com/charting-library-docs/latest/customization/Featuresets` | How to use; Simple and complex featuresets; Visibility of controls and visual elements |
| Custom indicators | `https://www.tradingview.com/charting-library-docs/latest/custom_studies/` | Add indicators; Indicator object |
| Saving and loading | `https://www.tradingview.com/charting-library-docs/latest/saving_loading/` | Chart layouts; Implementation; Save charts automatically; Restore last saved chart |
| Update the library | `https://www.tradingview.com/charting-library-docs/latest/releases/Update-Library` | Check a library version; Review release notes |
| `IChartWidgetApi` | `https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.IChartWidgetApi/` | Chart method inventory |
| `IChartingLibraryWidget` | `https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.IChartingLibraryWidget/` | Widget method inventory |
| `IDatafeedChartApi` | `https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.IDatafeedChartApi/` | Datafeed method inventory |
| `ISubscription` | `https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.ISubscription/` | Event subscription shape |
| `SubscribeEventsMap` | `https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.SubscribeEventsMap/` | Widget event names |

### 2.2 Claim matrix

| # | Claim | Evidence | Authority | Confidence | Limitations |
| --- | --- | --- | --- | --- | --- |
| 1 | The public chart page shipped 365 JS responses and 15.9 MB of JS; the named bundles and hashes are stable for this capture. | E9 `network.json`; baseline doc | `historical-reference` | `observed` | 2026-10-24 capture; site changes over time |
| 2 | The 59105 API bundle implements documented widget/chart method names: `createStudy`, `removeEntity`, `getAllStudies`, `createShape`, `createMultipointShape`, `getPanes`, `getTimeScale`, `executeActionById`, `saveChartToServer`, `undo`/`redo`, `setVisibleRange`, `getVisibleRange`. | E6, module 59105 | `shipped-artifact` | `observed` | Minified; static syntax does not prove execution; chart-page build |
| 3 | `createStudy` no longer accepts a callback: it warns `"createStudy" does not take "callback" parameter anymore` and returns `Promise.resolve(null)` when a function is passed. | E6 line 41 col 1420 | `shipped-artifact` | `observed` | One build; exact public-version mapping unknown |
| 4 | `setEntityVisibility` is deprecated (`console.warn`) and `exportData` rejects with “Data export is not supported” in this build. | E6 line 41 col 1144; line 43 col 1467 | `shipped-artifact` | `observed` | Feature/plan-dependent; not proof of all builds |
| 5 | `onChartReady` is emitted once (`emitOnce("onChartReady")`) after readiness counters reach zero. | E7 line 57 col 2770 | `shipped-artifact` | `observed` | Page bootstrap event bus, not the standalone widget wrapper |
| 6 | `header_widget` is a composite featureset with 12 subsets: `header_widget_dom_node`, `header_symbol_search`, `header_resolutions`, `header_chart_type`, `header_settings`, `header_indicators`, `header_compare`, `header_undo_redo`, `header_quick_search`, `header_fullscreen_button`, `compare_symbol`, `header_screenshot`. | E5 line 3 col 881 | `shipped-artifact` | `observed` | Registry data, not runtime rendering |
| 7 | `charting_library_base` composes `header_widget`, `legend_widget`, `left_toolbar`, `right_toolbar`, `control_bar`, `timeframes_toolbar`, `context_menus`, `property_pages`, `header_saveload`, `object_tree_legend_mode`, and related featuresets. | E5 line 3 col 11041 | `shipped-artifact` | `observed` | Feature registry; exact product gating not observed |
| 8 | Toolbar hosts are separate adapters over the active chart: read-only watched values, commands (`undo`, `redo`, `removeAll*`, `zoomOut`, `resetScales`), chart-settings/dialog openers, drawing-tool state, `release()`, and `onAboutToBeDestroyed` cleanup. | E8 module `483858`, `createChartToolbarHosts` | `shipped-artifact` | `observed` | Minified; one build; no execution |
| 9 | The widget constructor accepts container/library path/datafeed/chart/data/size/UI/features/studies/save-load options, including `enabled_features`, `disabled_features`, `overrides`, `custom_indicators_getter`, `save_load_adapter`, `load_last_chart`, `auto_save_delay`, `saved_data`, `settings_adapter`, `autosize`. | Widget Constructor docs | `external-service` | `observed` | Official docs latest; captured page build may differ |
| 10 | `onChartReady` runs after all data is loaded and other methods should be called only after it; `chart(index?)` and `activeChart()` return `IChartWidgetApi`; widget `subscribe`/`unsubscribe` and chart event subscriptions are separate. | Widget methods docs | `external-service` | `observed` | Docs apply to Charting Library, not the tradingview.com page |
| 11 | Datafeed callbacks must be asynchronous; bars are ascending; daily/weekly/monthly time is 00:00 UTC; `countBack` is more important than `[from,to)`; `noData` stops further requests; same-time realtime bar replaces the whole last bar; historical bars cannot be updated without a cache reset. | Datafeed API docs, sections “Asynchronous callbacks”, “getBars”, “subscribeBars” | `external-service` | `observed` | Documented contract; not runtime-tested here |
| 12 | `subscribeBars`/`unsubscribeBars` pair by an opaque `listenerGuid`; multiple subscriptions can coexist during symbol/resolution switches; the library can call them in any order and with delay. | Datafeed API docs, “Multiple subscriptions”/“unsubscribeBars” | `external-service` | `observed` | Documented contract |
| 13 | The widget owns header, legend, toolbars, panes, dialogs and context menus by default; the host controls them through featuresets such as `header_widget`, `header_saveload`, `left_toolbar`, `right_toolbar`, `legend_widget`, `timeframes_toolbar`, `control_bar`, `property_pages`, `context_menus`. | Featuresets docs; E5 | `external-service` + `shipped-artifact` | `observed` | Docs list simple featuresets; the bundle contains ~189 simple feature keys, not all documented |
| 14 | Custom indicators are registered through `custom_indicators_getter(PineJS) => Promise<CustomIndicator[]>`; each has `name`, `metainfo`, and `constructor` with `init()`/`main()`; Pine Script is not supported. | Custom indicators docs, “Add indicators” | `external-service` | `observed` | Docs contract; no runtime test |
| 15 | Library versioning uses `TradingView.version()`, versioned docs (v26–v32 visible) and release notes with breaking changes; hosts are expected to pin and review releases. | Update library docs, “Check a library version”, “Review release notes” | `external-service` | `observed` | No exact captured-page semver |
| 16 | The captured page DOM contains `header-toolbar-*` controls, `drawing-toolbar`, `legend`, `pane`, `pane-top-canvas`, `pane-widget-chart-gui-wrapper`, right `widgetbar-wrap`, and page layout areas (`layout__area--top/left/center/right`). | E9 `page.html:370` | `historical-reference` | `observed` | Site chrome and widget chrome are mixed; not the standalone widget |
| 17 | At baseline `0392189`, Atlas `src/browser.ts` exported 136 names and `src/index.ts` exposed 574. Browser entry included 41 render exports, of which 38 were non-contract internals. T00.1 adds lifecycle/catalog types; T00.2 re-counts and freezes the allowlist. | E10; temporary d.ts + TS checker | `analyst-inference` | `observed` | Baseline counts; exact current count in `T00-implementation.md` / T00.2 |
| 18 | At baseline `0392189`, `AtlasChart` had 157 public members including the constructor: 109 methods, 46 public properties, and 1 public getter. T00.1 adds lifecycle/catalog methods and `editor`; T00.2 re-counts. | E10 `chart.d.ts` | `analyst-inference` | `observed` | Baseline `0392189`; declaration output |
| 19 | Public facade declarations reference **30 type names not exported from `browser.ts`**; four more are reachable only through a non-exported type (`DrawingStyle`/`DrawingAnchor` via `Drawing`; `PaneState`/`PaneScaleState` via `PaneLayoutState`). | E10 `chart.d.ts` vs `browser.ts`; TS compiler API | `analyst-inference` | `observed` | Structural typing can hide the gap at call sites; exact split in §4.2 |
| 20 | At baseline `0392189`, no unit test imported `src/browser.ts`; there was no export-surface snapshot, boundary lint, or type-level public API fixture. T00.1 added `tests/unit/public-api.test.ts`; the full d.ts allowlist and C2 fixture remain T00.2. | `grep` over `tests/`; E10 | `analyst-inference` | `observed` | Baseline claim; current status in `T00-implementation.md` |
| 21 | The demo UI is 8,182 lines and imports `../../src/*` directly; `apps/web` has a real TradingView widget host but no Atlas host. | E10 demo files; `ChartWidget.tsx:237–311` | `analyst-inference` | `observed` | Repo-local; external consumers unknown |
| 22 | Live observation was not performed **in the T00 session**: the desktop browser is disconnected. | `browser.tabs.open` → `browser.disconnected` | `analyst-inference` | `observed` | T00-session limitation, not a program-wide blocker; sibling tracks have controlled-replay captures; T12 owns live/standalone verification |

### 2.3 Live observation status

| Item | Result |
| --- | --- |
| URL | `https://www.tradingview.com/chart/` |
| Attempt | `browser.tabs.open({ url, focus: false })` |
| Result | `[browser.disconnected] No desktop browser is connected to this session.` |
| Fallback | Pinned 2026-10-24 capture (`page.html`, `page.txt`, `page.png`, `network.json`) from headless Chromium 1440×1000, DPR 1, en-US, UTC |
| What the capture proves | Shipped bytes and public page DOM at that time; visible labels AAPL/1D/Indicators/Alert/Replay/Save/Trade/OHLC/Vol |
| What it does not prove | Standalone Charting Library widget behavior, `new TradingView.widget`, `onChartReady` timing, constructor validation, live interactions |
| Login/posting | None; observation-only intent; no credentials used |

The live browser was unavailable **in the T00 session**. This is not a
program-level blocker: sibling tracks (T01, T08) use their own controlled-replay
captures, and T12 owns a live/standalone-library verification pass. The
standalone-library gap remains a real evidence gap for exact widget-wrapper
behavior; see §7.

### 2.4 Reproduction

```bash
# 1. Inspect capture identities
python3 - <<'PY'
import json
for e in json.load(open('.parity-evidence/tradingview/2026-10-24/network.json')):
    if any(k in e['url'] for k in ['chart-renderer','main_chart','chart-widget-gui','header-toolbar','chart-toolbar-hosts','59105','69484','22240']):
        print(e['url'].split('/')[-1], e['bytes'], e['sha256'])
PY

# 2. Focused REA analysis (one bundle per call; never the whole directory)
#    input_path: .parity-evidence/tradingview/2026-10-24
#    format: directory
#    source_paths: ["js/59105.a2b87494facb37679f7a.js"]
#    detail: summary
#    Then inspect the returned parent_evidence_id.

# 3. Regenerate the declaration surface used for the counts
cd packages/charts
./node_modules/.bin/tsc -p tsconfig.json --noEmit false --declaration \
  --emitDeclarationOnly --outDir /tmp/atlas-dts

# 4. Baseline checks
pnpm --filter @terminal/charts typecheck
pnpm --filter @terminal/charts test:unit

# 5. Source identity (git blob SHA-1, not SHA-256)
cd /Users/farmaan/Public/Code/terminal-charts
git rev-parse HEAD
git hash-object packages/charts/src/browser.ts packages/charts/src/chart.ts \
  packages/charts/src/index.ts packages/charts/package.json \
  packages/charts/docs/11-public-api.md \
  apps/web/src/client/components/chart/ChartWidget.tsx
```

`/tmp/atlas-dts` is outside the repository; no source or test file was modified.

---

## 3. TradingView behavior model

### 3.1 Widget construction, readiness, lifecycle

TradingView’s public model is an **embeddable widget that owns its UI**, configured
at construction and controlled imperatively after readiness.

| Area | Constructor options (documented) | Behavior |
| --- | --- | --- |
| Embedding | `container`, `library_path`, `debug` | The host supplies a container and the static library path; the widget creates its own document/frame and chrome. |
| Chart | `symbol`, `interval`, `timeframe`, `time_frames`, `timezone`, `locale`, `favorites` | Defaults are applied at creation; most can be changed through widget/chart methods. |
| Data | `datafeed`, `additional_symbol_info_fields`, `snapshot_url` | The datafeed is a host object implementing `IBasicDataFeed`; the widget never fetches vendor data itself. |
| Size | `width`, `height`, `fullscreen`, `autosize` | `autosize` follows the container; the host owns page layout. |
| UI | `toolbar_bg`, `theme`, `custom_themes`, `custom_css_url`, `custom_font_family`, `custom_formatters`, `custom_translate_function`, `numeric_formatting`, `overrides`, `settings_overrides`, `loading_screen`, `context_menu`, `time_scale`, `header_widget_buttons_mode` | Host can restyle but not replace internal component trees except through documented hooks. |
| Features | `enabled_features`, `disabled_features` | String featuresets add/remove UI and behavior; complex featuresets compose simple ones. |
| Studies/drawings | `study_count_limit`, `studies_access`, `studies_overrides`, `custom_indicators_getter`, `drawings_access` | Host can restrict the inventory and register custom indicators. |
| Symbol search | `symbol_search_request_delay`, `symbol_search_complete`, `compare_symbols` | Host controls search behavior and compare defaults. |
| Save/load | `charts_storage_url`, `charts_storage_api_version`, `client_id`, `user_id`, `save_load_adapter`, `load_last_chart`, `auto_save_delay`, `saved_data`, `saved_data_meta_info`, `settings_adapter` | Host owns storage; widget owns the save/load UI unless disabled. |

Readiness and lifecycle:

1. `new TradingView.widget(options)` creates the widget.
2. `widget.onChartReady(callback)` runs when all data is loaded and the widget is
   ready. The docs explicitly say to call other widget methods only after this
   callback. E7 corroborates a single `emitOnce("onChartReady")` after readiness
   counters reach zero.
3. `widget.chart(index?)` returns `IChartWidgetApi` for a specific chart;
   `widget.activeChart()` returns the selected chart. `chartsCount()` and
   `activeChartIndex()` are listed under **Trading Platform methods**, not
   Advanced Charts; use `chart(index)` / `activeChart()` for the single-chart
   library. (The `IChartingLibraryWidget` interface is the authoritative member
   list.)
4. Widget-level `subscribe(event, callback)` / `unsubscribe(event, callback)`
   handle widget events; chart-level `onX()` methods return subscription objects
   (`subscribe(observer, callback, replay?)`). The docs state the library does
   **not** manage chart event subscriptions when users switch charts in a
   multi-chart layout; the host must unsubscribe from the old chart.
5. `widget.remove()` destroys the widget; this member is documented on
   `IChartingLibraryWidget`, not on the “Widget methods” guide page.
   `saveChartToServer`, `load(state)`, `setSymbol(symbol, resolution?, callback)`,
   `changeTheme`, `applyOverrides`, `applyStudiesOverrides`, `onShortcut`,
   `takeClientScreenshot`, `closePopupsAndDialogs` are the documented
   lifecycle/control methods.

**Atlas implication:** `AtlasChart` currently auto-loads in its constructor and
exposes no ready promise. Hosts cannot know when the first legend/viewport paint
is safe, and initial emits can occur before a late `on()` attachment. API v0
needs an explicit ready state and event-subscription model (§5.2, §5.4).

### 3.2 Chart API and subscriptions

The chart API is broad but internally consistent: reads return plain values or
watched values; mutations return `void`, an ID, or a Promise; events return
`ISubscription`.

| Category | Methods observed in E6 and/or documented | Notes |
| --- | --- | --- |
| Symbol/resolution | `symbol()`, `setSymbol`, `resolution`, `setResolution`, `onSymbolChanged`, `onIntervalChanged` | Symbol and resolution changes are separate events. |
| Studies | `createStudy`, `removeEntity`, `getAllStudies`, `getStudyById`, `getStudyTemplateSnapshot` | `createStudy` now returns a Promise; a callback is rejected with a warning. |
| Shapes/drawings | `createShape`, `createMultipointShape`, `getShapeById`, `removeEntity`, `removeAllShapes`, `getAllShapes`, `selectLineTool`, `selectedLineTool` | Shapes are created from point arrays + a shape name; entity IDs are opaque. |
| Panes/scales | `getPanes`, `getTimeScale`, `getPriceScale`, `setVisibleRange`, `getVisibleRange`, `setBarSpacing`, `fitContent`, `resetData` | Pane APIs expose pane objects, not flat pane records. |
| Actions/shortcuts | `executeActionById`, `getCheckableActionState`, `onShortcut` | Hosts can invoke named actions rather than reimplement commands. |
| History | `undo`, `redo`, subscription to undo/redo state | The toolbar host reads `undoText`/`redoText` and calls `undo`/`redo`. |
| Events | `onDataLoaded`, `onSymbolChanged`, `onIntervalChanged`, `onVisibleRangeChanged`, `onChartTypeChanged`, `crossHairMoved`, `whenChartReady` | The `onX` methods return an `ISubscription`; `whenChartReady(callback)` is a callback. |
| Export | `exportData` | Rejects with “Data export is not supported” in the captured build. |
| Persistence | `saveChartToServer`, `load(state)`, `saved_data` / `save_load_adapter` | Host save/load adapter or low-level state. |

Guards present in the shipped build (not executed):

- `createStudy(..., callback)` → `console.warn('"createStudy" does not take
  "callback" parameter anymore')` and `Promise.resolve(null)` (E6 line 41).
- `setEntityVisibility` → deprecation warning, then applies through the
  shape/study API (E6 line 41).
- `exportData` → `Promise.reject("Data export is not supported")` (E6 line 43).

**Atlas implication:** Atlas already has opaque IDs and a rich study/drawing
model, but its event callbacks are constructor options with no unsubscribe and
its mutation methods are synchronous `void`/`string`/`boolean`. API v0 should
keep synchronous built-ins but make event disposal and error results explicit.

### 3.3 Datafeed lifecycle

The datafeed is a host-implemented object assigned to `datafeed`. The widget
calls it; the host calls back asynchronously.

| Method | Contract | Failure / edge behavior |
| --- | --- | --- |
| `onReady(callback)` | Supply `DatafeedConfiguration`: supported resolutions, exchanges, symbol types, marks/time support. | Callback must be asynchronous (macro-task). |
| `searchSymbols(input, exchange, type, cb)` | Return matching `SearchSymbolResultItem[]`; empty array for no match. | Search delay is host-configurable. |
| `resolveSymbol(name, onResolve, onError, extension)` | Return `LibrarySymbolInfo` (ticker, name, exchange, session, timezone, minmov, pricescale, supported resolutions, format, etc.). | `onResolveError("unknown_symbol")` shows the standard invalid-symbol state. |
| `getBars(symbolInfo, resolution, periodParams, onHistory, onError)` | `periodParams = { from, to, countBack, firstDataRequest }`; `from` inclusive, `to` exclusive; bars ascending. | Return `HistoryMetadata { noData, nextTime }`; `noData: true` stops further range requests. `countBack` is more important than exact range. |
| `subscribeBars(symbolInfo, resolution, onRealtime, listenerGuid, onResetCacheNeeded)` | Push the latest bar or a new bar; same timestamp replaces the entire last bar. | Cannot update a historical bar; use reset-cache + `chart.resetData()`. Multiple subscriptions can coexist. |
| `unsubscribeBars(listenerGuid)` | Stop the exact subscription identified by the GUID passed to `subscribeBars`. | The library may call subscribe/unsubscribe in any order and with delay. |
| Optional marks/time | `getMarks`, `getTimescaleMarks`, `getServerTime` | Only called when the configuration advertises support. |

Lifecycle sequence (documented):

```text
widget created
  → datafeed.onReady(config)
  → datafeed.resolveSymbol(symbol)
  → datafeed.getBars(firstDataRequest: true, countBack)
  → datafeed.subscribeBars(listenerGuid)
  → onChartReady
  → user changes symbol/resolution
      → resolveSymbol/getBars for the new target
      → subscribeBars(new listenerGuid)
      → unsubscribeBars(old listenerGuid) after the switch settles
  → connection loss
      → onResetCacheNeeded → chart.resetData() → re-request
  → widget.remove()
      → unsubscribe all listeners
```

**Atlas implication:** `ChartFeed` currently has `load()`, optional `snapshot()`,
optional `timeframeConfig`, and optional `timeframeConfigForSymbol()`. It cannot
express range requests, `countBack`, `firstDataRequest`, `noData`, listener
identity, reset-cache, or concurrent subscriptions. T01 must replace the range
and streaming parts; v0 must freeze the lifecycle guarantees even if T01 refines
names.

### 3.4 Header, toolbar, and legend ownership

TradingView’s default is **widget-owned chrome**:

- Header: symbol search, resolutions, chart type, settings, indicators, compare,
  undo/redo, quick search, fullscreen, screenshot.
- Left toolbar: drawing tools.
- Right widget bar: watchlist/news/details/data window in Trading Platform;
  object tree and other panels in Advanced Charts.
- Bottom: timeframes toolbar, control bar, timezone menu.
- Chart-local: legend, pane headers, pane controls, price/time axes, dialogs,
  context menus, drawing settings, indicator settings, alerts UI.

The host changes this through featuresets, not by reaching into widget internals.
E5’s `header_widget` subsets and `charting_library_base` composition are the
shipped registry for this model. The docs describe the same behavior:
`header_widget` shows the header panel and Symbol Search; `header_saveload`,
`left_toolbar`, `right_toolbar`, `legend_widget`, `timeframes_toolbar`,
`control_bar`, `property_pages`, and `context_menus` are independently
disableable.

E8 shows the implementation pattern that makes this modular: a toolbar host is a
separate adapter that exposes read-only watched values and commands
(`activeChartCommands`, `chartSettingsDialogOpener`, `objectsTreeOpener`,
`drawingToolsState`), subscribes to `activeChartWidget`, and releases all
subscriptions on `onAboutToBeDestroyed`. This is the intended UI boundary; that
every UI bundle uses only this adapter is inferred, not proven by one static
bundle.

Captured page DOM (E9, `page.html:370`) is consistent with that architecture but
is **not** the standalone widget: the page has `layout__area--top/left/center/right`,
a site-level header (`header-toolbar-*`), a left `drawing-toolbar`, a chart
container with its own `legend`, `pane`, `pane-top-canvas`, and a right
`widgetbar-wrap`. Treat site chrome and widget chrome as separate; the capture
alone cannot prove which component owns the header in the standalone library.

Ownership summary:

| Surface | TradingView owner | Host control |
| --- | --- | --- |
| Container/page layout | Host | Host |
| Header | Widget | `header_widget` + subsets, `header_widget_buttons_mode`, `header_widget_dom_node` |
| Left/right toolbars | Widget | `left_toolbar`, `right_toolbar`, `show_object_tree`, `hide_right_toolbar` |
| Legend/status | Widget | `legend_widget`, `display_legend_on_all_charts`, `edit_buttons_in_legend`, etc. |
| Panes/scales/axes | Widget | APIs (`getPanes`, `getPriceScale`, `getTimeScale`) + settings overrides |
| Dialogs/context menus | Widget | `property_pages`, `context_menus`, custom context menu callbacks |
| Save/load UI | Widget | `header_saveload`, `save_load_adapter` / `charts_storage_url` |
| Datafeed | Host | `datafeed` |
| Custom indicators | Host-provided, widget-executed | `custom_indicators_getter`, `studies_access` |
| Theme/format | Host-configured, widget-applied | `theme`, `custom_themes`, `overrides`, `custom_formatters` |

**Atlas implication:** Atlas currently has no chrome in the package; all parity UI
is in `demo/ui` and imports `../../src/*`. That is neither TradingView’s
widget-owned model nor a documented host contract. T00 must choose one; §5.3
recommends a host contract plus an optional UI package.

### 3.5 Custom study API

Documented flow. The snippet below is an **illustrative API shape**, paraphrased
from public documentation; it is not copied library code, and no TradingView
asset, font, icon, or screenshot is added to the repository.

```ts
new TradingView.widget({
  custom_indicators_getter: function (PineJS) {
    return Promise.resolve([
      {
        name: "my_indicator",
        metainfo: { /* title, shortTitle, plots, inputs, styles, pane/scale */ },
        constructor: function () {
          this.init = function (ctx, inputs) { /* ... */ };
          this.main = function (ctx, inputs) { /* ... */ };
        },
      },
    ]);
  },
});
```

Key properties:

- `name` is the internal unique study ID; `metainfo` describes plots, inputs,
  styles, pane/scale, precision, etc.; `constructor` supplies `init()`/`main()`.
- Registration happens at widget construction. Changing the indicator set
  requires a new widget — **inferred** from the constructor-only
  `custom_indicators_getter` option; the in-repo `DynamicPineChart` comment is a
  code comment, not runtime evidence.
- Pine Script is **not** supported in the library; custom indicators are
  JavaScript executed by the library.
- Studies created from the UI or `createStudy(name, forceOverlay, lock, inputs)`
  use the registered name and inputs.

**Atlas implication:** Atlas has 41 built-in studies and a declarative
`StudyDefinition`/`StudyRuntime` seam, but no public registration path. The
`PluginRegistry` validates manifests but does not execute studies. v0 should
**not** promise custom study authoring. It should expose only built-in study
configuration and a read-only catalog; a future track owns the custom-study
contract.

### 3.6 Versioning and deprecation

- `TradingView.version()` returns the library version; the docs show a version
  selector for v26–v32 and require reading release notes for breaking changes.
- The library is distributed from a private repository and is not
  redistributable; hosts pin a version and test upgrades.
- The captured build contains deprecation/unsupported code paths. These are
  **static observations, not runtime execution**; that the warnings are visible
  at runtime is inferred from the shipped code:
  - `createStudy` callback form removed: warns once per call and resolves `null`.
  - `setEntityVisibility` deprecated: warns and falls back to shape/study APIs.
  - `exportData` unsupported in the captured build: returns a rejected Promise.
- Method signatures evolve additively where possible; breaking changes are
  called out in release notes and require host changes.

**Atlas implication:** the package is private `0.1.0` and exposes TypeScript
source. There is no `version()` API, no deprecation policy, no release-notes
discipline, and no built-artifact contract. API v0 should add a version constant
and method, a written deprecation window, and treat the document schema as a
separate versioned contract.

### 3.7 TradingView → Atlas contract map

| TradingView concept | Observed/documented behavior | Atlas v0 equivalent (recommended) |
| --- | --- | --- |
| `new TradingView.widget(options)` | Widget creates chrome inside host container | `new AtlasChart(host, options)` creates canvases + interaction only; host chrome |
| `onChartReady(cb)` | Fires after data loaded and widget ready | `await chart.whenReady()` + `"ready"` event |
| `widget.chart()` / `activeChart()` | Returns chart API; multi-chart index | `AtlasChart` instance is the chart; host maps cells to instances |
| `widget.subscribe(event, cb)` | Widget event bus with unsubscribe | `chart.on(event, cb): Unsubscribe` |
| `chart.onX().subscribe(null, cb)` | Subscription object; host must unsubscribe | `chart.on("x", cb)` returns disposer |
| `createStudy(name, overlay, lock, inputs)` | Promise + opaque study id | `addStudy(type, inputs, config): string` (sync) |
| `removeEntity(id, {disableUndo})` | Remove study/shape by opaque id | `removeStudy(id)` / `removeDrawing(id)` |
| `createShape` / `createMultipointShape` | Point arrays + shape name | `addDrawing({ type, points, style })` |
| `getPanes` / `getTimeScale` | Pane and time-scale APIs | `getPaneLayout`, `getViewport`, `getTimeAt` |
| `saveChartToServer` / `load(state)` | Host save/load adapter or low-level state | `exportStateString()` / `importState(raw)`; host storage |
| `datafeed` | Full async lifecycle with listener GUIDs | `ChartFeed` v1 (T01) |
| `custom_indicators_getter` | Host-registered JS studies | Deferred; built-in catalog only in v0 |
| `enabled_features` / `disabled_features` | String featuresets gate UI/behavior | Host-owned UI; `getCapabilities()` read-only |
| `applyOverrides` / `overrides` | String-key property map | `setSettings(patch)` typed settings |
| `TradingView.version()` | Version string + release notes | `AtlasChart.version()` / `ATLAS_CHART_API_VERSION` |

---

## 4. Atlas gap map

### 4.1 Export-surface audit

Counts are from the baseline `0392189` declaration emit. “Public candidate” means
it is part of the proposed v0 contract (§5.2), not that it is currently correct.
A browser export is public only if a host needs it to call the facade, interpret
a payload, construct an option, or render host chrome from a documented catalog;
otherwise it is internal even if it is currently exported.

| Entry point | Current | Public candidates | Accidental / internal | v0 decision |
| --- | ---: | ---: | ---: | --- |
| `src/index.ts` | 574 names (`export * from "./core/index.js"` + browser) | ~100 | ~474 | Root exports only the browser allowlist; remove core star |
| `src/browser.ts` | 136 names | ~85 | ~51 | Keep allowlist; add nameable public types (§4.2); remove internals |
| `@terminal/charts` (package `.`) | `src/index.ts` (574) | ~100 | ~474 | Point `.` at the allowlist entry |
| `@terminal/charts/core` | `src/core/index.ts` (`export *`, 438 extra names) | 0 in v0 | 438 | Remove from `exports`; keep as internal source path for tests/demo |
| `@terminal/charts/render` | `src/render/renderer.ts` | 0 | renderer | Remove from `exports` |
| `@terminal/charts/browser` | `src/browser.ts` | ~100 | ~51 | Merge into `.` or keep as alias with the same allowlist |

Breakdown of the 136 browser exports:

| Group | Count | Examples | Decision |
| --- | ---: | --- | --- |
| Chart facade + payloads | 22 | `AtlasChart`, `AtlasChartOptions`, `ChartFeed`, `LegendPayload`, `PaneLayoutPayload` | Keep, extend |
| Alert provider types | 18 | `AlertProvider`, `AlertDefinition`, `AlertEvent` | Keep |
| Settings types/values | 22 | `ChartSettings`, `ChartSettingsPatch`, `DEFAULT_CHART_SETTINGS`, `resolveChartTheme` | Keep supported; remove 6 normalizers/presets |
| Chart-type metadata | 11 | `CHART_TYPE_OPTIONS`, `ChartTypeOption`, `chartTypeOption` | Keep 5; remove 6 series/prepare internals |
| Study result/config types | 14 | `StudyInstance`, `StudyEvaluation`, `StudyPlotSchema`, `StudyLegendRow` | Keep 13; remove `StudyRuntime` |
| Study-legend / compare / document / drawings / replay / telemetry / core scalar | 8 | `StudyLegendRow`, `CompareSeries`, `ChartDocumentV1`, `DrawingPatch`, `ReplaySnapshot`, `TelemetrySink`, `ChartType` | Keep |
| Render/study-renderer | 41 | `LayerStack`, `drawData`, `paintPriceSeries`, `computeLayout`, `createStudyScale`, `studyPlotPath` | Keep 3 return types; remove 38 |
| **Total** | **136** | | **~85 retained + public type additions; exact allowlist in §5.2** |

The three render types worth retaining are `StudyPlotHit` and `StudyPriceLabel`
(returned by public methods) and `ThemeName` (used by options). They should move
to a public `contracts.ts` module so the public entry never imports
`render/study-hit-test` or `render/study-renderer`. `AlertLineChip` is another
return type currently not exported from `browser.ts`.

### 4.2 Facade and state audit

At baseline `0392189`, `AtlasChart` was a 3,981-line controller. Its declaration
exposed **157 public members including the constructor**: 109 methods, 46 public
properties, and 1 public getter. T00.1 adds lifecycle/catalog methods and the
`editor` sub-API; T00.2 re-counts and privatizes the state. This is a larger
accidental API than `browser.ts` alone.

Public state that should not be host-mutable:

| Member | Why it leaks | v0 direction |
| --- | --- | --- |
| `store`, `preparedSeries`, `paintBars` | Bypasses feed, normalization, and prepared-series revisions | Private; add `getBars()` / `getVisibleBars()` if needed |
| `priceScale`, `timeScale`, `visible`, `layout`, `paneScales` | Bypasses one-scale model and layout invariants | Private; expose `getViewport`, `getState().panes`, `getPaneLayout` |
| `layers` | Gives hosts raw canvases and DPR behavior | Private |
| `drawings`, `drawingsByKey`, `selectedId`, `pending`, `pointer`, `hover`, `hoveredHandle`, `panning` | Bypasses command stack/selection ownership | Private; add `getDrawings()`, `getSelection()` |
| `studyEngine`, `studyInstances`, `studyEvaluations`, `compareSeries`, `compareOverlays`, `replay`, `alertProvider` | Bypasses engine/provider ownership | Private; add read-only getters |
| `dirty`, `raf`, `loadToken`, `stats`, `history` | Frame/command internals | Private |
| `emit`, `invalidate`, `key`, `loadData` | Host can forge events, force paints, or reload behind the lifecycle | Private; keep `on`, `reload`, `whenReady` |

Unnameable public types. A compiler-API pass over `chart.d.ts` found **30 names
directly referenced by public facade declarations but not exported from
`browser.ts`**, plus **4 names reachable only through a non-exported type**.
The distinction matters: the first group appears in a public signature; the
second is inaccessible until the owner type is exported or privatized.

| Class | Names | v0 action |
| --- | --- | --- |
| Directly referenced, currently listed | `Bar`, `Timeframe`, `PriceScaleMode`, `ChartTool`, `ChartPoint`, `ChartTheme`, `Drawing`, `DrawingType`, `PaneLayoutState`, `FeedTimeframeConfig`, `TimeframeValidation`, `AlertLineChip` (12) | Export as public contract types |
| Directly referenced, omitted from the dossier | `ChartLayout`, `CommandStack`, `DataStore`, `PriceScale`, `TimeScale`, `ReplayController`, `StudyEngine`, `Telemetry`, `VisibleRange`, `TimeTick`, `HoverState`, `PanState`, `PendingDrawing`, `DirtyState`, `DrawingHandleHover`, `CompareOverlay`, `PaneScaleSide`, `FeedTimeframeConfigInput` (18) | Export only those retained in v0 (`FeedTimeframeConfigInput`, `PaneScaleSide`, `PaneScaleMode`); privatize the rest |
| Reachable only through a non-exported type | `DrawingStyle`, `DrawingAnchor` (via `Drawing`); `PaneState`, `PaneScaleState` (via `PaneLayoutState`) (4) | Export with their owners; otherwise remain private |

v0 therefore exports the types its retained signatures actually need and
privatizes the state that created the remaining direct references. The exact
allowlist is in §5.2; T00.2 must not freeze until C2 proves that every public
signature type is importable.

Public-method aliases and lifecycle gaps:

- `pushBar`, `appendBar`, and `updateBar` all exist; only `pushBar` should be
  canonical.
- `loadData({ quiet, resetViewport, viewport })` is documented but is a
  low-level reload with options the host should not need; expose `reload()` and
  keep viewport restore inside `importState`.
- `on<Event>` constructor callbacks have no unsubscribe; `emit` is public.
- The constructor calls `void this.loadData()` and may emit `symbol`/`chartType`
  synchronously when a snapshot feed exists. A host that attaches `on` after
  construction can miss the first events.
- `loadData` catches feed errors, logs them, emits `error`, and resolves. A host
  awaiting it cannot distinguish success from failure.
- `destroy()` persists state, removes listeners/observers, and removes the a11y
  live region, but does **not** remove the four canvases, restore
  `role`/`aria-label`/`tabindex`, or abort an in-flight feed request; there is no
  readiness promise to reject.
- `storageKey` defaults to `"atlas.drawings.v1"` and `storage` defaults to
  `window.localStorage`; every instance shares the same key unless the host
  passes a unique one. Persistence is implicit, not opt-in.

### 4.3 Gap table

This is the **baseline gap map at `0392189`**. T00.1 landed the lifecycle,
catalog, destroy, persistence, and contract-test items; `T00-implementation.md`
is authoritative for current status. The remaining T00.2 items are the export/
package collapse and public-property privatization.

| File/function | Current behavior | Required change | Test |
| --- | --- | --- | --- |
| `src/index.ts:1–2` | `export * from "./core/index.js"` plus browser → 574 names | Root = browser allowlist only; no core star | Export snapshot C1 |
| `package.json:7–12` | `.`, `./core`, `./render`, `./browser` all public | `.` only (optional `./contracts`); remove core/render; document internal source paths for repo use | Package export test C12 |
| `src/browser.ts:109–158` | 41 render exports, 38 non-contract | Move render internals out; keep 3 return types in `contracts.ts` | Export snapshot C1 |
| `src/browser.ts:1–108` | 136 names; 6 settings normalizers and 6 chart-type internals | Keep ~85; add missing domain/payload types | Type fixture C2 |
| `src/chart.ts:423–479` | 46 public properties incl. store/scales/layers/preparedSeries/history | Private or readonly; add narrow getters | API snapshot C1/C2 |
| `src/chart.ts:1510` | `emit(name, payload)` public | Private; `on()` is the only subscription path | Type fixture C2 |
| `src/chart.ts:1506, 1659` | `key()`, `invalidate(level)` public | Private | Type fixture C2 |
| `src/chart.ts:1546–1619` | `loadData` swallows errors, no abort | `reload()` with typed error, abort signal, stale guard | Feed/lifecycle C5/C6 |
| `src/chart.ts:326–371` | 20 event callbacks plus `onTextRequest` = 21 `on*` option keys; no disposer, no ready promise | Add `on(event, cb): Unsubscribe`, `whenReady()`, typed error, split `symbol`/`timeframe` | Lifecycle C4/C5/C7 |
| `src/chart.ts:525–605` | Constructor auto-loads and can emit before host `on()` | Defer first events or document `getState()` as authoritative; ready state | Lifecycle C5 |
| `src/chart.ts:146–153` | `ChartFeed` = `load` + optional `snapshot`/`timeframeConfig`/`timeframeConfigForSymbol`; no range/listener identity | v1: resolve, loadBars, subscribeBars, unsubscribeBars, reset-cache, listener IDs | Feed matrix C6 |
| `src/chart.ts:3952–3979` | Leaves canvases and host attributes; no feed abort; pending readiness not settled | Idempotent teardown; remove owned DOM; abort; reject pending; no events after destroy | Lifecycle C4 |
| `src/chart.ts:553–554, 633–693` | Implicit localStorage, default `atlas.drawings.v1`, all instances collide | Opt-in `persistence`, required `instanceId` for local, atomic import | Persistence C8 |
| `src/chart.ts:1616–1658` | DPR capped at 2; min 220×240; no layout event | Exact DPR/hpr (T03); `"layout"` event; defer 0-size paint | Resize/DPR C9 |
| `demo/ui/*.js` (8,182 lines) | Imports `../../src/*`; UI is not package-based | Demo consumes public entry; parity UI moves to optional `@terminal/chart-ui` (T09) | Boundary C3 |
| `src/browser.ts` | No capability/study/drawing/shortcut catalog | T00.1 added `getCapabilities`, `getStudyCatalog`, `getDrawingTools`, `getShortcuts`; keep them in the T00.2 allowlist | UI metadata C10 |
| `src/chart.ts:304–324` vs `docs/11-public-api.md:215–232` | Event names `alerts`/`timeframeConfig` exist but docs omit them; payload map absent | One typed `AtlasChartEventMap`; generate/check docs | Docs sync C11 |
| `src/chart.ts:326–371` | No `instanceId`, `locale`, `timezone`, `persistence`, `onReady`, `features` | Add host identity/persistence/ready options; defer locale/timezone to P5 | Options type test C2 |
| `src/core/chart-settings.ts:153–177` | `trading`/`events` placeholders are public settings | Remove from public type or mark unsupported; keep internal for demo | Settings test C10 |
| `apps/web/.../ChartWidget.tsx:237–311` | Real TV host flows; no Atlas host | Build an Atlas host fixture with ready/setSymbol/setResolution/createStudy/save/load/subscribe/remove | Host fixture C12 |
| `README.md` package boundaries | Claims `/core` and `/render` public and “Everything below” | Rewrite to v0 contract; no internals | Docs check C11 |
| `tests/` | At baseline, no `browser.ts` import, export snapshot, or boundary lint. T00.1 added `public-api`, `lifecycle`, and `host-contract` tests; boundary lint and the full C2 fixture remain T00.2. | Add C1–C12 | CI |

### 4.4 Documentation and API contradictions

1. `docs/11-public-api.md:215–232` lists 18 event names but omits `alerts` and
   `timeframeConfig`, both present in `AtlasChartEventName`.
2. The same doc documents `on<Event>` callbacks but not `whenReady`, and does not
   say when the first event can fire.
3. It says `destroy()` releases listeners, observers, storage hooks, **and
   canvases**; the implementation leaves the four canvases and host ARIA
   attributes in place. The canvas claim is the more important contradiction.
4. It says `resize()` is idempotent for unchanged integer CSS size + DPR; the
   implementation also clamps minimum size and DPR 2, which the host cannot see.
5. It documents `appendBar`/`updateBar` as streaming aliases but does not name
   `pushBar` as canonical.
6. `README.md` says `@terminal/charts` contains “Everything below” and `/render`
   is for custom shells; T00’s gate is “no accidental exports,” so this claim
   must be narrowed.
7. `docs/01-architecture.md` plans `atlas-react`/`atlas-chart` packages, but
   T00 must record the supported UI boundary now; the architecture diagram is
   not a public contract.

---

## 5. Implementation log

### 5.1 Analysis actions

- Read `src/browser.ts`, `src/index.ts`, `src/chart.ts`, `package.json`,
  `docs/11-public-api.md`, `docs/17-core-architecture-parity.md`,
  `docs/18-production-grade-roadmap.md`, `docs/19-tradingview-parity-execution.md`.
- Inspected the in-repo TradingView host:
  `apps/web/src/client/components/chart/ChartWidget.tsx:237–311`.
- Selected eight exact bundles for REA analysis; recorded evidence IDs and
  hashes in §2.1.
- Generated a temporary declaration emit and counted exports/members with the
  TypeScript compiler API.
- Ran baseline `typecheck` and `test:unit`.
- **No source, test, config, app, or commit changes in the analysis pass.** The
  only analysis write was this document. T00.1 implementation changes are
  recorded in `docs/parity/T00-implementation.md`.

### 5.2 Recommended API v0 surface

#### Entry points

| Entry | v0 decision |
| --- | --- |
| `@terminal/charts` | The supported public entry. Exports the allowlist below. |
| `@terminal/charts/core` | **Remove from `package.json` exports.** Keep `src/core` as an internal source path for tests/demo only. |
| `@terminal/charts/render` | **Remove.** No host-facing painter/layer contract in v0. |
| `@terminal/charts/browser` | Keep as an alias of `.` only if needed for migration; same allowlist. |
| `@terminal/charts/contracts` | Optional: pure types/constants for host adapters. If used, it must be DOM-free and contain no implementations. |
| `@terminal/charts/workspace` | Deferred to T10; not v0. |

#### Public values

`AtlasChart`, `ATLAS_CHART_API_VERSION`, `CHART_TYPE_OPTIONS`,
`chartTypeOption`, `isChartType`, `DEFAULT_CHART_SETTINGS`,
`resolveChartTheme`, `formatTimeframe`.

#### Public types

- **Facade/payloads:** `AtlasChartOptions`, `AtlasChartEventName`,
  `AtlasChartEventMap`, `ChartFeed`, `FeedTimeframeConfig`,
  `FeedTimeframeConfigInput`, `TimeframeValidation`, `BarRequest`, `BarResponse`,
  `BarSubscription`, `FeedSymbolInfo`, `Unsubscribe`, `LegendPayload`,
  `StatusPayload`, `LoadingPayload`, `SymbolPayload`, `TimeframePayload`,
  `TimeframeConfigPayload`, `CrosshairPayload`, `SelectionPayload`,
  `DrawingsPayload`, `DrawingSettingsPayload`, `StudySettingsPayload`,
  `PaneLayoutPayload`, `LayoutPayload`, `ViewportPayload`, `ViewportSnapshot`,
  `HistoryPayload`, `AlertsPayload`, `AlertMarker`, `PaneScaleControl`,
  `StudyAlertDescriptor`, `AtlasChartError`, `AtlasChartState`,
  `AtlasChartReadyState`, `DrawingEditor`, `ChartCapabilities`,
  `StudyCatalogEntry`, `DrawingToolInfo`.
- **Domain:** `Bar`, `Timeframe`, `ChartType`, `ChartTool`, `PriceScaleMode`,
  `ChartPoint`, `ChartTheme`, `ThemeName`, `Drawing`, `DrawingPatch`,
  `DrawingAnchor`, `DrawingStyle`, `DrawingType`, `StudyInstance`,
  `StudyEvaluation`, `StudyPlotResult`, `StudyPlotSchema`, `StudyLegendRow`,
  `StudyConfigWarning`, `StudyOutputType`, `StudyValueShape`,
  `StudyMarkerShape`, `StudyMarkerLocation`, `StudyLabelStyle`, `StudyBand`,
  `StudyBarColorOverride`, `StudyDrawing`, `StudyInputSchema`,
  `StudyFillSchema`, `CompareSeries`, `CompareRenderType`,
  `ReplaySnapshot`, `ChartDocumentV1`, `ChartSettings`, `ChartSettingsPatch`,
  `ChartAppearanceSettings`, `ChartInteractionSettings`, `ChartSymbolSettings`,
  `ChartStatusLineSettings`, `ChartScalesSettings`, `ChartAlertsSettings`,
  `ChartSymbolFamily`, `ChartSymbolPresetDefinition`, `BarWidthStyle`,
  `GridStyle`, `ChartTypeOptions`, `ChartTypeOption`, `TelemetrySink`,
  `PaneLayoutState`, `PaneState`, `PaneScaleState`, `PaneScaleSide`,
  `PaneScaleMode`, `PaneGeometry`, `PaneScaleGeometry`, `StudyPlotHit`,
  `StudyPriceLabel`, `AlertLineChip`, `DrawingToolDefinition`,
  `DrawingCapabilities`, `DrawingSettingsTab`, `ShortcutDefinition`.
- **Alert provider:** the 18 `Alert*` names currently re-exported from
  `@terminal/alerts-core` (`AlertCreateInput`, `AlertDefinition`,
  `AlertDefinitionPatch`, `AlertDirection`, `AlertDisplay`, `AlertEvent`,
  `AlertHistoryQuery`, `AlertOperand`, `AlertOperator`, `AlertProvider`,
  `AlertProviderChange`, `AlertQuery`, `AlertState`, `AlertStatus`,
  `AlertStudyInputs`, `AlertStudyPlotOperand`, `AlertTrigger`, `AlertType`).

`PaneLayoutPayload` should expose a stable `PaneGeometry`/`PaneScaleGeometry`
shape, not the renderer’s `ChartLayout`/`PaneRect` internals.

**Proposed `ChartFeed` v1 minimum** (T01 owns final field names; this is the
lifecycle shape v0 must not lose):

```ts
interface ChartFeed {
  resolveSymbol?(symbol: string): Promise<FeedSymbolInfo> | FeedSymbolInfo;
  loadBars(request: BarRequest): Promise<BarResponse>;
  subscribeBars(request: BarSubscription): Unsubscribe;
  timeframeConfig?: FeedTimeframeConfigInput;
  timeframeConfigForSymbol?(symbol: string): FeedTimeframeConfigInput | undefined;
}

interface BarRequest {
  symbol: string;
  timeframe: Timeframe;
  from: number;              // inclusive, UTC ms
  to: number;                // exclusive, UTC ms
  countBack?: number;        // priority over the range
  firstDataRequest: boolean;
  requestId: number;         // stale-response guard
  signal?: AbortSignal;      // destroy/switch cancellation
}

interface BarResponse {
  bars: Bar[];               // ascending, unique timestamps
  metadata?: { noData?: boolean; nextTime?: number };
}

interface BarSubscription {
  symbol: string;
  timeframe: Timeframe;
  listenerId: string;        // opaque; matched by unsubscribe
  onBar(bar: Bar): void;     // same timestamp replaces the whole last bar
  onResetCacheNeeded(): void;
}
```

`FeedSymbolInfo` must at minimum carry `ticker`, `name`, `description`, `exchange`,
`session`, `timezone`, `pricescale`, `minmov`, `format`, and
`supportedTimeframes`. T01 may add `hasIntraday`, `hasDaily`, and session
holidays; the chart must not infer them from the symbol string.

#### Facade methods by group

| Group | v0 methods |
| --- | --- |
| Lifecycle | `whenReady`, `destroy`, `resize`, `on`, `getState`, `getCapabilities`, `version` |
| Config | `getSymbol`, `setSymbol`, `getTimeframe`, `setTimeframe`, `getChartType`, `setChartType`, `setChartTypeOptions`, `getTheme`, `setTheme`, `getSettings`, `setSettings`, `resetSettings`, `setScaleMode`, `getShortcuts` |
| Data | `reload`, `pushBar`, `getBars`, `getTimeframeConfig`, `getAvailableTimeframes`, `validateTimeframe`, `refreshTimeframeConfig` |
| Viewport | `getViewport`, `setViewport`, `resetView`, `scrollToRealtime`, `fitContent`, `zoom`, `zoomIn`, `zoomOut`, `panByBars`, `panByPixels`, `getTimeAt`, `getIndexForTime`, `displayIndexForTime`, `setCrosshairAt`, `clearCrosshair` |
| Studies | `getStudies`, `setStudies`, `addStudy`, `updateStudy`, `updateStudyConfig`, `removeStudy`, `duplicateStudy`, `getStudyEvaluations`, `getStudyWarnings`, `getStudyPriceLabels`, `hitTestStudy`, `getStudyCatalog` |
| Panes | `getPaneLayout`, `getPaneScaleControls`, `togglePaneAutoScale`, `togglePaneLogScale`, `moveStudyToPane`, `reorderPane`, `togglePaneCollapsed`, `deletePane`, `resizePaneBoundary`, `setPaneScroll` |
| Drawings | `getDrawings`, `setTool`, `addDrawing`, `updateDrawing`, `removeDrawing`, `selectDrawing`, `deleteSelected`, `undo`, `redo`, `bringDrawingForward`, `sendDrawingBackward`, `drawingAtClientPoint`, `showAllDrawings`, `removeAllDrawings`, `getDrawingTools` |
| Drawing editor | `editor.begin(id)`, `editor.preview(patch)`, `editor.commit()`, `editor.cancel()`, `editor.bounds()`, `editor.pointAt(id)` |
| Compare/replay | `setCompareSeries`, `startReplay`, `stopReplay`, `seekReplay`, `stepReplay`, `getReplay` |
| Alerts | `getAlertProvider`, `getAlerts`, `createAlert`, `updateAlert`, `deleteAlert`, `rearmAlert`, `getAlertHistory`, `getAlertMarkers`, `getAlertLineChips`, `getStudyAlertDescriptor`, `createStudyPlotOperand`, `getStudyAlertBindings` |
| Persistence | `exportState`, `exportStateString`, `importState`, `exportDrawings`, `importDrawings` |

This is **102 frozen top-level methods plus a six-method `editor` sub-API** —
below today’s 109 public methods. The following remain available but are
**provisional, not part of the frozen v0 surface**: `moveStudyToNewPane`,
`moveStudyToAdjacentPane`, `pinStudyScale`, `createStudyScale`,
`toggleMaximizePane`, `setPaneLayout`, `getTimeTicks`, `refreshLegend`,
`displayIndexForTime`, `appendBar`, `updateBar`, and the top-level
`beginDrawingEdit`/`previewDrawing`/`commitDrawingEdit`/`cancelDrawingEdit`/
`getSelectionBounds`/`drawingScreenPoint` compatibility methods. They may change
in a 0.x minor with a deprecation warning.

#### Synchronous host-chrome snapshot

`getState()` is the race-free mount path for host-owned chrome. It returns a new
plain object; mutating it does not mutate the chart. `legend` is `null` until the
first data/legend update; after `whenReady()` it is populated. `status` is always
available.

```ts
export type AtlasChartReadyState = "idle" | "loading" | "ready" | "error" | "destroyed";

export interface AtlasChartState {
  version: string;
  ready: boolean;
  readyState: AtlasChartReadyState;
  loading: boolean;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  theme: ThemeName;
  viewport: ViewportSnapshot;
  panes: {
    layout: PaneLayoutState;
    scaleControls: PaneScaleControl[];
    maximizedPaneId: string | null;
  };
  legend: LegendPayload | null;
  status: StatusPayload;
  capabilities: ChartCapabilities;
  persistence: { enabled: boolean; key: string | null };
}

export interface ChartCapabilities {
  chartTypes: readonly ChartType[];
  studies: readonly string[];
  drawingTools: readonly DrawingType[];
  timeframes: readonly Timeframe[];
  panes: boolean;
  compare: boolean;
  replay: boolean;
  alerts: boolean;        // true only when an alert provider is attached
  customStudies: boolean; // false in v0
}
```

The catalogs use metadata-only entries; they never expose `calculate` or renderer
functions.

```ts
export interface StudyCatalogEntry {
  id: string;
  name: string;
  shortName: string;
  category: string;
  inputs: readonly StudyInputSchema[];
  plots: readonly StudyPlotSchema[];
  fills: readonly StudyFillSchema[];
  pane: "main" | "separate";
  scale: "price" | "percent" | "bounded" | "volume";
  band: boolean;
  warmup: number;
  requires: readonly string[];
}

export interface DrawingToolInfo extends DrawingToolDefinition {
  capabilities: DrawingCapabilities;
  settingsTabs: readonly DrawingSettingsTab[];
}
```

#### Drawing editor sub-API

Custom tool UIs use `chart.editor` instead of adding six more top-level methods.
It wraps the existing coalesced edit session; `commit()` is exactly one undo
command, `cancel()` restores the pre-session state.

```ts
export interface DrawingEditor {
  begin(drawingId: string): boolean;
  preview(patch: DrawingPatch): boolean;
  commit(): boolean;
  cancel(): boolean;
  bounds(): { left: number; right: number; top: number; bottom: number } | null;
  pointAt(drawingId: string): ChartPoint | null;
}
```

Read methods that return arrays/objects (`getBars`, `getDrawings`, `getStudies`,
`getSettings`, `getPaneLayout`, `getStudyEvaluations`) return **snapshots**;
mutating the returned value must not mutate chart state. Use the corresponding
setter/command to change state.

**Additions relative to today:** `whenReady`, `on`, `getState`, `getCapabilities`,
`version`, `getBars`, `getDrawings`, `getStudies`, `getStudyCatalog`,
`getDrawingTools`, `getShortcuts`, `editor`, `reload`,
`AtlasChartError`, `AtlasChartState`, `AtlasChartReadyState`, `DrawingEditor`,
`AtlasChartEventMap`, `ChartCapabilities`, `StudyCatalogEntry`,
`DrawingToolInfo`, `PaneGeometry`, `PaneScaleGeometry`, `TimeframePayload`,
`BarRequest`, `BarResponse`, `BarSubscription`, `FeedSymbolInfo`, `Unsubscribe`.

**Removals relative to today:** all render/study-renderer exports; `LayerStack`,
`computeLayout`, `draw*`, `paintPriceSeries`, `THEMES`, `THEME_NAMES`,
`FONT_STACK`, `CHART_TYPE_RENDERERS`, `PRICE_SERIES_PAINTERS`,
`createPreparedSeries`, `prepareChartSeries`, `barsForChartType`,
`isCloseOnlyChartType`, `toHeikinAshi`, `cloneChartSettings`,
`mergeChartSettings`, `normalizeChartSettings`, `applyChartSymbolPreset`,
`chartSymbolFamily`, `symbolPresetsForChartType`, `StudyRuntime`,
`StudyLabelReservation`, study geometry glyph types; the core star export.
From the facade: `emit`, `invalidate`, `key`, `loadData` options,
`appendBar`/`updateBar` aliases, `setPaneLayout` (use `importState`),
`getTimeTicks`, `refreshLegend` (renderer detail), and all public state fields
listed in §4.2.

#### P1–P5 coverage

| Phase | Host flow | v0 API |
| --- | --- | --- |
| P1 | Feed, symbol/timeframe switch, history/stream, resize, persistence, host adapter | `ChartFeed` v1, `setSymbol`/`setTimeframe`, `reload`, `pushBar`, `resize`, `whenReady`, `destroy`, `exportState`/`importState` |
| P2 | Chart type, options, theme, scale, viewport, axes | `setChartType`, `setChartTypeOptions`, `setTheme`, `setScaleMode`, `getViewport`/`setViewport`, `getState().panes` |
| P3 | Tools, drawings, undo, settings, selection, a11y | `setTool`, `getDrawings`/`addDrawing`/`updateDrawing`/`removeDrawing`, edit sessions, `undo`/`redo`, `getDrawingTools`, `on("selection")`, `on("drawingSettings")` |
| P4 | Studies, panes, compare, sessions, replay | `getStudies`/`addStudy`/`updateStudy`/`updateStudyConfig`/`removeStudy`, pane actions, `getStudyCatalog`, `setCompareSeries`, replay methods |
| P5 | Alerts, templates, plugins, localization, responsive | Alert provider methods, `exportState`/`importState`, `getCapabilities`; plugin/locale/workspace contracts deferred |

#### Explicitly excluded or deferred

| Item | Decision | Reason |
| --- | --- | --- |
| Custom study authoring (`StudyDefinition`, `StudyRuntime`, worker/plugin execution) | Defer to T05/T11 | No public execution contract yet; `PluginRegistry` validates only |
| Workspace/multi-cell shell | Defer to T10 | Host-level; `src/core/workspace.ts` stays internal/DOM-free |
| Template/drawing-template storage | Defer to T10/P5 | No versioned template contract in v0 |
| Featureset string registry | Not in v0 | Host owns UI; `getCapabilities()` is the read-only seam |
| Custom themes/tokens | Defer to T04/T09 | Only four built-in themes today |
| Locale/timezone/RTL | Defer to P5 | Formatting helpers exist, not a committed contract |
| Data export/screenshot/order lines | Not in v0 | `exportData` is unsupported in the captured build; no Atlas implementation |
| Drawing alerts | Defer to T08/T11 | Not implemented |
| Renderer extension (`ChartTypeRenderer`/painters) | Not in v0 | Registry is static; extension contract unproven |
| Raw scales/stores/prepared series/gestures/math | Never public | Implementation details with independent invariants |

### 5.3 UI ownership decision

**Decision: v0 is a canvas-only, framework-free chart with a documented host
contract. It is not an embeddable UI package, and it is not DOM-free (“headless”
here means no host chrome, not no DOM).**

| Surface | Owner in v0 |
| --- | --- |
| Page layout, header, tool rail, status bar, watchlist, workspace | Host |
| Legend, pane headers, settings dialogs, alerts dialogs, context menus | Host (optionally via `@terminal/chart-ui`) |
| Canvas layers, panes/scales, axes, crosshair, drawings/studies rendering, alerts line/marker rendering | `@terminal/charts` |
| Datafeed, storage backend, symbol search, save/load transport | Host |
| Study/drawing/chart-type/shortcut metadata | `@terminal/charts` exposes read-only catalogs; host renders |
| Text/callout editing, drawing/study settings requests | Host handles callbacks; chart owns the request event |

**Why this model**

- `apps/web` already has a React shell and a real TradingView host
  (`ChartWidget.tsx`), so a framework-specific UI package would fight the
  existing host. A host contract lets the React app adopt Atlas without
  rewriting its shell.
- The demo UI is 8,182 lines and imports `../../src/*`; packaging it as-is would
  freeze demo structure and design at the same moment the API is least stable.
- TradingView can ship widget-owned UI because it has a mature contract and a
  featureset registry; Atlas has neither yet. Copying the UI model now would
  lock in the wrong boundary.
- T09 still needs a parity UI deliverable. The recommended path is a separate
  optional `@terminal/chart-ui` package that consumes only the v0 host contract
  (no `../../src` imports), with the demo migrated to it. This keeps the engine
  small while giving consumers a ready-made shell later.

**Tradeoffs**

| Model | Pros | Cons | Verdict |
| --- | --- | --- | --- |
| Embeddable UI inside `@terminal/charts` | Parity UI out of the box; one test target; matches TradingView’s default | Bundle/CSS/design lock-in; React/vanilla duplication; slows API freeze; risks trade-dress copying; conflicts with `apps/web` | Reject for v0 |
| Canvas-only + host contract | Small, framework-free; fits `apps/web`; fastest API freeze; clear ownership | Every host builds chrome; T09 must ship a separate UI; requires metadata/layout APIs | **Recommended v0** |
| Hybrid: canvas + optional `@terminal/chart-ui` | Keeps v0 small; gives parity UI later; one public boundary for UI | Two packages to maintain; UI package must be tested against the contract | **Recommended target after v0** |

TradingView comparison: TradingView’s default is the embeddable model, but its
toolbar host is a separate adapter (`createChartToolbarHosts`, E8) with
`release()` and `onAboutToBeDestroyed`. Atlas should adopt the **adapter
discipline** without adopting the **widget-owned chrome** in v0.

Consequences:

- `@terminal/chart-ui` is **DOM-only**: it may render legend, pane headers, tool
  rails, dialogs, and menus, but it may not own or paint scales, axes, panes, or
  chart content. The canvas remains `@terminal/charts`-owned.
- T09 owns `@terminal/chart-ui` (legend, pane chrome, tool rail/toolbar,
  settings, alerts) and must import only `@terminal/charts`; the workspace shell
  remains host/T10-owned.
- T12 owns the visual/a11y/browser matrix for that package.
- The demo becomes a consumer, not a second implementation.
- The chart must expose `getCapabilities`, `getStudyCatalog`, `getDrawingTools`,
  `getShortcuts`, `getState().panes`, and selection/settings events.

### 5.4 Lifecycle and ownership guarantees

These are the guarantees the host can rely on in API v0. They are normative for
T01–T11 and testable in T12.

1. **Creation is side-effect free outside the container.** The constructor
   creates only its own canvas subtree and a11y node inside `host`; it does not
   mutate page globals, other DOM, or storage unless `persistence` is explicitly
   configured.
2. **Readiness is explicit.** `whenReady()` resolves after the initial symbol
   resolution, history load, study evaluation, and first paint. It rejects with a
   typed `AtlasChartError` on a fatal feed/timeframe error. `readyState` is
   observable (`idle → loading → ready | error → destroyed`).
3. **Events are subscribable without races.** `on(event, handler)` returns an
   idempotent `Unsubscribe`. `getState()` is authoritative for current values.
   Events emitted before `whenReady()` are documented; a handler attached after
   construction must not miss the first state because `getState()` covers it.
4. **Handler isolation.** A throwing event handler cannot prevent other handlers
   or the chart from continuing; the error is reported through the error channel
   and telemetry.
5. **Destroy is complete and idempotent.** `destroy()`:
   - stops/resets feed subscriptions and aborts in-flight requests;
   - cancels RAF, resize observer, timers, and animation frames;
   - removes pointer/wheel/keyboard/window/document listeners;
   - removes every canvas and a11y node it created;
   - restores `role`, `aria-label`, and `tabindex` it changed;
   - unsubscribes from the alert provider;
   - rejects any pending `whenReady()` with an abort error;
   - stops emitting events and stops writing storage.
   Calling it twice is safe.
6. **One active data subscription per chart.** A chart subscribes to the current
   symbol/timeframe and unsubscribes on switch/destroy. Stale history or realtime
   callbacks carry a request/listener token and are ignored after invalidation.
   Multiple concurrent subscriptions are allowed only when the feed advertises
   them and the host uses distinct listener IDs.
7. **Resize ownership.** The host owns the container size. The chart observes it
   and exposes `resize()`; it never changes host layout. Zero-size containers
   defer paint. Fractional CSS sizes and DPR changes produce one coherent frame
   (T03 owns exact DPR). A `"layout"` event reports pane/axis geometry changes.
8. **Persistence ownership.** Storage is opt-in. `persistence: "none"` performs
   no reads/writes. Local persistence requires a unique `instanceId` (or
   `storageKey`); two charts must not collide. `importState` validates the whole
   document before applying; malformed input leaves the current chart unchanged.
9. **Multi-instance isolation.** No module-level mutable state, no shared
   storage key, no shared RAF/observer, no global event bus. Two charts in one
   page are independent.
10. **Theme ownership.** The host can set a theme and settings patch; the chart
    resolves tokens internally and does not read arbitrary host CSS. Theme
    tokens exposed to UI are read-only.
11. **Accessibility ownership.** The chart sets `role="application"`, an
    `aria-label` (unless the host supplied one), a tabindex, and a hidden live
    region; destroy restores prior values. The host may override labels.
12. **Error semantics.** Feed errors, invalid timeframes, invalid imports,
    renderer failures, and filter errors are typed, observable, and do not leave
    a half-applied state. `reload()`/`importState()` reject or return a typed
    failure; they do not silently swallow.

TradingView comparison: points 2, 5, 6, 7, and 8 correspond to `onChartReady`,
`remove()`, `listenerGuid`, `autosize`, and `save_load_adapter`; points 3–4 are
stricter than TradingView because Atlas exposes a single `on()` rather than
multiple delegate APIs.

### 5.5 Implementation plan (not executed)

| Step | Work | Depends on | Exit |
| --- | --- | --- | --- |
| T00.1 | Freeze the allowlist and rewrite `docs/11-public-api.md`; add `docs/parity/T00-contract.md` | — | This doc reviewed |
| T00.2 | Add `src/contracts.ts` for public types/constants; add facade getters (`getState`, `getDrawings`, `getStudies`, `getCapabilities`, catalogs) without removing internals yet | T00.1 | Type fixture compiles |
| T00.3 | Migrate `demo/ui` to the public entry (or to the new catalogs); remove `../../src` imports | T00.2 | Boundary lint green |
| T00.4 | Collapse exports: `index.ts` → allowlist; remove `./core`/`./render`; update README/package docs | T00.2, T00.3 | Export snapshot green |
| T00.5 | Harden facade: private state, `on`/`whenReady`/`version`, typed errors, complete destroy, opt-in persistence | T00.4 | Lifecycle/persistence tests green |
| T01.1 | Implement `ChartFeed` v1 behind the v0 lifecycle guarantees | T00.5 | Feed matrix green |
| T09.1 | Decide and prototype `@terminal/chart-ui` against the host contract; demo becomes first consumer | T00.4 | UI imports only public API |
| T12.1 | Add C1–C12 to CI and the browser matrix | T00.5, T09.1 | Contract gate in CI |
| T13.1 | Publish API v0 doc, migration notes, deprecation policy, clean-room/legal sign-off | T00.5 | Release checklist |

Ordering is deliberate: **types/catalogs before demo migration, demo migration
before export collapse, export collapse before facade hardening**. Removing
`./core`/`./render` first would break the demo and the existing tests; adding
public catalogs first gives the demo a legal path off internals.

### 5.6 Program decisions

| Decision | Choice | Consequence |
| --- | --- | --- |
| Version | API v0 ships as `0.1.0`; semver; `1.0.0` only after P1–P5 gates | Hosts can adopt with a clear pre-1.0 warning; no “production-grade” claim from version alone |
| Compatibility | Additive within a 0.x minor; deprecate for one minor with a runtime warning; remove in the next minor | Mirrors TradingView’s warn-then-remove pattern without freezing a premature 1.0 |
| Public entry | One root entry; `./core` and `./render` are not contracts | No accidental import of renderer/model internals; internal source paths remain for repo tests |
| UI | Host contract in v0; optional `@terminal/chart-ui` after v0 | T09 owns parity chrome; `apps/web` keeps its React shell |
| Release gate | C1–C12 plus T12 golden/browser/a11y/perf evidence | No track claims parity from a screenshot, a test count, or a static string match |
| Scope quarantine | No Wave 2–4 drawings, scripting, Rust/Wasm, or new chart breadth until gates pass | Keeps T00–T13 focused on production-grade P0–P5 |
| Evidence | Every public export is documented, typed, and covered by a contract check | The verifier can reconcile the doc against the surface mechanically |

---

## 6. Acceptance evidence

### 6.1 Contract checks to add

| ID | Check | Command / harness | Pass condition |
| --- | --- | --- | --- |
| C1 | Export allowlist snapshot | `tests/unit/public-api.test.ts` + d.ts generator | Exact sorted names/kinds equal the v0 allowlist; any addition/removal fails |
| C2 | Type-name completeness | `tests/types/public-api.ts` + `tsc --noEmit` | Every public signature type is importable from `@terminal/charts`; `@ts-expect-error` rejects `LayerStack`, `drawData`, `PriceScale`, `MockFeed` |
| C3 | Import boundaries | `scripts/parity/check-import-boundaries.mjs` | No `../../src` in `demo/`; no `@terminal/charts/core`/`/render` in `demo/` or `apps/web/` |
| C4 | Lifecycle teardown | browser harness (`scripts/verify.mjs` or Playwright test) | Create/destroy 20 charts; zero canvas/a11y leftovers; listeners/observers disconnected; no event after destroy; double destroy safe |
| C5 | Ready ordering | browser harness with delayed fake feed | `whenReady()` resolves after first paint; fatal feed error rejects; no undocumented pre-ready event |
| C6 | Feed matrix | `tests/integration/feed-contract.test.ts` | Fast switch, slow old response, duplicate, out-of-order, empty/noData, error, reconnect/reset; subscribe/unsubscribe paired by listener ID |
| C7 | Event unsubscribe/isolation | `tests/unit/events.test.ts` | Disposer is idempotent; one throwing handler does not block others; payload shape matches types |
| C8 | Persistence ownership | `tests/integration/persistence.test.ts` | `persistence:"none"` does zero storage I/O; two keys do not collide; malformed import is atomic; round-trip lossless |
| C9 | Resize/DPR | browser harness at 0×0, 1×1, DPR 1/1.25/2/3 | No throw, no blank frame, `"layout"` fires; exact hpr/vpr (T03) |
| C10 | UI metadata completeness | `tests/unit/catalog.test.ts` | 41 studies, 14 drawing tools, 20 chart types, shortcuts; capabilities match actual features; no render imports |
| C11 | Docs/API sync | `scripts/parity/check-api-docs.mjs` | Every documented export exists; every export is documented; event names/payloads match `AtlasChartEventMap` |
| C12 | Host fixture | `apps/web` test or `tests/browser/host-fixture` | Ready → setSymbol → setResolution → addStudy → export/import → subscribe/unsubscribe → destroy; only public imports |

Additional gate checks:

- T00.1 landed the runtime value snapshot, lifecycle, host-contract, and
  persistence tests. The full declaration allowlist (C1) and the C2 type-name
  fixture remain T00.2; see `T00-implementation.md`.
- No `apps/web` production dependency on `@terminal/charts` internals.
- `package.json` has no `./core`/`./render` export.
- `README.md` and `docs/11-public-api.md` do not claim internals are public.
- The demo bundle imports only the public entry (bundle-metafile assertion).

### 6.2 Commands and results (this analysis)

| Command | Result |
| --- | --- |
| `pnpm --filter @terminal/charts typecheck` | Pass (no output) |
| `pnpm --filter @terminal/charts test:unit` | Pass: 37 files, 294 tests |
| Temporary `tsc --declaration --emitDeclarationOnly` + TS checker | `browser.ts` 136 exports; `index.ts` 574; `AtlasChart` 157 public members (109 methods, 46 props, 1 getter) |
| `git diff --stat` | Only the pre-existing `.gitignore` change; no source/test/config edits |
| REA analyses | E1–E8 recorded; no whole-capture call |
| `browser.tabs.open` | Disconnected; no live observation |
| T00.1 implementation | `typecheck` pass; `test` 44 files / 321 tests; `demo:check` pass; bundle 566.3 KiB / 576 KiB. Full record in `T00-implementation.md`. |

### 6.3 Perf, visual, DPR, and a11y

Not measured. This is analysis-only and the live browser was unavailable. No
performance, visual-parity, DPR, or accessibility claim is made in this document.
T12 owns the measurement harness; T00 only defines the contract tests.

---

## 7. Unknowns and residual risk

| Unknown | Why it matters | Next probe | Confidence |
| --- | --- | --- | --- |
| Exact TradingView library version used by the captured page | Method availability and feature defaults vary by version (v26–v32) | Load `TradingView.version()` in a controlled standalone library session; or pin a licensed release | Low |
| Standalone widget wrapper behavior (`new TradingView.widget`, `onChartReady`, `remove`) | The capture is the tradingview.com app, not the Charting Library bundle | Obtain a licensed standalone `charting_library` build and run a controlled scenario | Low |
| Whether `chartReady()` is a public promise API | `apps/web` uses it as a fallback, but docs only describe `onChartReady` | Check the current `IChartingLibraryWidget` API page / test in a standalone build | Medium |
| Exact `ISubscription.subscribe(observer, callback, replay)` semantics | Atlas `on()` should decide whether to replay last value | Docs/API page + controlled probe | Medium |
| Whether the header belongs inside the standalone widget or only the site shell | UI ownership decision depends on the product boundary | Standalone widget scenario at 1440×1000 | Medium |
| Exact datafeed behavior under reconnect/backfill | T01 implementation must match | Controlled replay with a fake feed and the documented sequence diagrams | Medium |
| Atlas feed v1 final field names/signatures | T01 may refine our proposal | T01 design review before implementation | Medium |
| Impact of making persistence opt-in | Existing demo/host may rely on implicit localStorage | Grep current storage usage; migration note; demo test | Medium |
| Whether any external consumer uses `@terminal/charts/core` or `/render` | Removing subpaths is breaking | Search workspace and published consumers; package registry check | Low |
| T09 UI package scope and bundle budget | The hybrid model depends on it | T09 design spike; T12 bundle budget | Low |
| Trade-dress/legal review of a parity UI package | Clean-room requires behavior-only design | T13 legal/clean-room audit | Medium |

Residual risk after this analysis:

- **Medium:** API v0 may still expose too much if the allowlist is implemented
  before the demo migration. Mitigation: C1/C2/C3 gate in the same change.
- **Medium:** the feed v1 contract could be wrong if it is frozen before T01’s
  failure-path tests. Mitigation: v0 freezes lifecycle guarantees, T01 owns exact
  signatures and may make one coordinated pre-0.1 change.
- **Low:** removing `./core`/`./render` breaks an unknown external consumer.
  The package is private `0.1.0`; no in-repo consumer uses the package entry.
- **Low:** the UI decision may be revisited by T09. The decision is explicitly
  provisional for the UI package, not for the chart/host boundary.

---

## 8. Verifier verdict

**Verdict:** Gate A PASS (`docs/parity/reviews/T00-analysis.md`); Gate B pending T00.1 verification  
**Checked by:** independent Gate A verifier; T00.1 verifier pending  
**Date:** 2026-10-24  
**Discrepancies:** Gate A defects F1–F12 landed; see `T00-implementation.md`  
**Repro commands:** see §2.4 and §6.1  
**Accepted residual risks:** the unknowns in §7, especially the absence of a
standalone Charting Library artifact. The disconnected browser is a T00-session
limitation; T12 owns live/standalone verification.

Verifier checklist:

- [ ] Re-run C1 export snapshot against `src/browser.ts` and confirm no
      undocumented export.
- [ ] Re-run C2 type fixture: every public signature type is importable; no
      render/core internal is importable from the root.
- [ ] Re-run C3 boundary lint: `demo/` and `apps/web/` use only public entries.
- [ ] Re-run one lifecycle scenario (C4/C5) in a browser: ready ordering,
      destroy cleanup, no events after destroy.
- [ ] Re-run one feed scenario (C6): slow old response cannot overwrite newer
      data; subscribe/unsubscribe pair by ID.
- [ ] Check the TradingView claims in §3 against at least two public doc URLs and
      one E1–E8 bundle.
- [ ] Confirm no TradingView code/assets/fonts/icons/screenshots were copied
      into `docs/parity/T00-contract.md` or the repo.
- [ ] Confirm `apps/web` does not import `@terminal/charts` internals and that
      the package export map matches §5.2.
- [ ] Review the UI decision in §5.3 and record acceptance or a T09 revision.
