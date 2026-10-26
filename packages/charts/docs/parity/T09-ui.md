# T09 — UI contract, legend, chrome, settings

**Status:** **final Gate A PASS; P1 residuals applied**
**Correction rounds:** 2 (post-review P0/P1) and 3 (P1 residuals). Review: `docs/parity/reviews/T09-analysis.md` (final Gate A PASS). P0-1…P0-9, P1-1…P1-21 applied; account/plan-gated surfaces remain explicitly unclaimed.
**Owner:** analyst subagent (track T09)
**Verifier:** independent Gate A reviewer (round 1)
**Roadmap:** `docs/18-production-grade-roadmap.md` (F6, P3/P5 UI)
**Execution board:** `docs/19-reference-platform-parity-execution.md`
**Baseline:** `0392189`; source read at `5e086f9` (T00.1 `215cf03`, T02 `5e086f9`)
**Gate A:** `docs/parity/reviews/T09-analysis.md` — focused REA passes complete; see §2.5

---

## 1. Scope and questions

### In scope

- Legend/status structure, identity tokens, OHLCV/change, per-pane source rows,
  hover affordances, collapse, responsive behavior.
- Pane chrome: pane model, A/L scale buttons, per-pane indicator rows, absence of
  pane names, empty-pane lifetime, per-pane actions.
- Tool rail and header toolbar: grouping, flyouts, active state, shortcut hints,
  position/visibility persistence.
- Drawing settings entry points and the floating tool toolbar (tabs, capability
  filtering, transactions, style controls).
- Indicator settings: the exact three-tab model and what each tab owns.
- Alerts UI: creation entry points, panel/log structure, hover chip, history,
  re-arm.
- Workspace shell: multi-cell layout selection, sync flags, per-cell chrome,
  persistence.
- Ownership split: host-owned vs chart-owned vs optional `@terminal/chart-ui`.

### Out of scope (owned elsewhere)

| Area | Owner |
| --- | --- |
| Canvas paint, invalidation, DPR | T03 |
| Scale math, autoscale, axis ticks | T02 |
| Gesture/command controller | T07 |
| Drawing geometry, hit-test, z-order | T08 |
| Datafeed lifecycle, bar merge | T01 |
| Document schema, migrations, storage | T10 |
| Alert provider/engine, localization, RTL | T11 |
| Cross-browser visual matrix execution | T12 |

### Questions this track must answer

1. Exact legend/status structure, identity, values, study rows, hover, collapse.
2. Pane chrome: headers, A/L, indicator rows, empty-pane auto-remove, no names.
3. Tool rail/toolbar groups, flyouts, active state, shortcuts, persistence.
4. Drawing settings tabs, capability filtering, transactions, style controls.
5. Indicator settings Inputs/Style/Visibility and what belongs to each.
6. Alerts UI: price/plot creation, hover chip, history, re-arm.
7. Workspace shell: multi-cell, sync, per-cell chrome, persistence.
8. Host-owned vs chart-owned vs `@terminal/chart-ui`-owned.

---

## 2. Evidence

### 2.1 Method

- **Controlled replay (live):** headless Chromium (`playwright-core@1.64.1`)
  against `#reference-documentation viewport 1440×900 (plus
  1200/900/700/480 for responsive), DPR 1, `en-US`, `UTC`, anonymous session,
  2026-10-24. Twenty-six probe scripts; every DOM read is read-only. Screenshots
  and JSON dumps are in `.parity-evidence/reference-platform/2026-10-24/t09-live/`
  (git-ignored), with `MANIFEST.txt` pinning every artifact. Scripts are stored
  with the captures so each observation can be re-run (`legend.mjs`,
  `study3tabs.mjs`, `axis2.mjs`, `panes.mjs`, `rail3.mjs`, `chrome.mjs`,
  `layout2.mjs`, `twopane.mjs`, `multicell.mjs`, …).
- **Shipped artifact (static):** byte-level literal extraction over seven pinned
  bundles with recorded byte offsets. This is read-only string/identifier
  observation over the captured bytes, not decompilation and not execution.
  Every static claim cites `bundle @ offset`. The analyst's own REA attempt was
  interrupted; the Gate A reviewer then completed three sequential focused passes
  (§2.5), which clears the evidence-policy block. The reviewer re-checked the
  cited offsets: most ranges are honest byte neighborhoods rather than exact
  envelopes, and the corrected claims below cite the reviewer's exact offsets
  where a range was short.
- **Public documentation:** the Charting Library document set already verified in
  `T00-contract.md` §2.1b is reused rather than re-fetched (featuresets, widget
  constructor, custom indicators, saving/loading).
- **Atlas source:** read from the working tree at `5e086f9` (T00.1 `215cf03`
  and T02 `5e086f9` already landed), not from `0392189`. Since `0392189`,
  `src/browser.ts` gained the T00.1 lifecycle/catalog exports, `src/chart.ts`
  gained the lifecycle/catalog/event surface, and `demo/ui/ui.js` /
  `demo/ui/workspace.js` changed one persistence option each
  (`storageKey` → `persistence: { key }`). None of those changes affect the
  claims below; `demo/ui/chart-chrome.js`, `pane-chrome.js`,
  `study-settings.js`, `drawing-settings.js`, `context-menu.js`, and
  `src/core/{chart-chrome,study-legend,pane-layout,menu,alert-line,workspace}.ts`
  are identical to `0392189`. Line/function citations are to the current tree.
- **Not done:** authenticated session. Indicator creation, alert creation,
  drawing creation, and multi-chart layouts are gated for anonymous/free users
  (§2.4). No attempt was made to bypass a gate.

### 2.2 Artifact identity

Captured bundles (`.parity-evidence/reference-platform/2026-10-24/js/`):

| Bundle | Bytes | SHA-256 | Role in this track |
| --- | ---: | --- | --- |
| `chart-widget-gui.1704d20e4e7969de2039.js` | 203,504 | `639d67217868dcb348b5ade03ee9335da5f714cdf8c52c55e330eabec89887ce` | Legend widget, legend classes, collapse, status pills |
| `chart-toolbar-hosts.e36ef993444d94763214.js` | 9,792 | `60534a2370f227c48dcf9040b9badab0dbe2634d2d2db1a3c88e7d1e799ef8a7` | Toolbar host adapter: commands, settings/dialog openers |
| `header-toolbar.170e27bbdc8363a24a78.js` | 57,717 | `be5788f3c41dadf200b05798c061ffdc9168d89733385b3f516dba143839dfaa` | Header component ids, featuresets, toolbar roles |
| `drawing-toolbar.814a4cf8e4d25fecc00e.js` | 94,975 | `ec1b8267a5d89fac0be49940cb2de5077dfc817e510e61d5bb22af8d679569ff` | Rail groups, tool filter, lock/hide/remove, objects tree |
| `floating-toolbars.abfb9c07627e2279f668.js` | 224,868 | `b1e697f3b839e1bfcdcc22c60083c9f5368a1603ac6a2612237efc6f6e530494` | Selected-drawing toolbar, action ids, templates, persistence |
| `studies.6e4807d695c2b31d2cde.js` | 213,162 | `28667ffbc2872e01593f09ce74d0f1c08abaa00d21d143379a4f0de4de1acd99` | Study model, interval visibility, plot display targets |
| `price-scale-mode-buttons-renderer.21606e41802b8bcfb486.js` | 4,288 | `cf450424c4ca6dc82f68f9b2ece6ae6b808e78def80306153830c026e94dacdf` | A/L button renderer semantics |
| `page.html` (capture root) | 427,554 | `004875d13627cf796f3183e2b89cd5ca94426889da3482814cb4f315e70be940` | Earlier page DOM reference |

Live capture manifest: every cited artifact is pinned in
`t09-live/MANIFEST.txt` (47 files, `SHA-256  BYTES  NAME`), generated from the
retained directory. The table below is the subset this dossier cites directly.

| Artifact | Bytes | SHA-256 (first 16) |
| --- | ---: | --- |
| `legend.json` | 83,943 | `fc171ec150f5fd09…` |
| `chrome.json` | 17,059 | `d23a9340e2906cfd…` |
| `layout2.json` | 38,539 | `b6bd948927418b2d…` |
| `axis2.json` | 21,751 | `603e840275c92bac…` |
| `panes.json` | 11,621 | `ad3f4f0cad21c633…` |
| `rail3.json` | 10,265 | `e060593c64d06fe2…` |
| `addstudy.json` | 3,981 | `630613765456158d…` |
| `study3tabs.txt` | 20,158 | `878ac10a6aca51ff…` |
| `30-two-panes.png` | 179,935 | `d237ab316cddc74e…` |
| `26-layout.png` | 82,620 | `c4904589898b3c06…` |
| `31-multicell.png` | — | see `MANIFEST.txt` |
| `11-study-tab-visibility.png` | 201,916 | `b6a7bb5b4d1b0b6b…` |
| `21-legend-context.png` | 198,196 | `f00fb72e19124c28…` |
| `28-study-more.png` | 205,956 | `5fbc282fe09d843a…` |
| `19-after-add-rsi.png` | 351,480 | `841c8476cbb49517…` |

### 2.3 Evidence table

| # | Claim | Evidence | Authority | Confidence | Limitations |
| --- | --- | --- | --- | --- | --- |
| E1 | Legend is a single absolutely-positioned overlay at the chart's top-left: `958×117` at `(60,46)` inside a `970×791` pane at 1440×900. Main identity row is 24 px, the buy/sell preset block 42 px, the sources block 51 px; one study row is 24 px. | `legend.json` `legendTree` | `controlled-replay` | observed | en-US, light theme, one symbol |
| E2 | Identity row = logo (18×18 monogram) + symbol/description button (68×18, `aria-label="Change symbol"`) + interval button (21×18, `aria-label="Change interval"`) + exchange text (65×18, `title="NASDAQ — NASDAQ Stock Market"`), separated by dots. | `legend.json`; `02-legend-hover-series.png` | `controlled-replay` | observed | Title mode description active in the capture |
| E3 | Values block renders `valueItem` pairs: `O/H/L/C` (class `unimportant`), an untitled change item `−0.50 (−0.14%)`, and hidden slots for last-day change/volume/etc. When the change is negative the value color is the down color. | `legend.json` `valuesWrapper` | `controlled-replay` | observed | Colors are theme-specific |
| E4 | Row actions are opacity `0` at rest and `1` on pointer-enter **of that row**: main row → Flag symbol, Symbol/interval chart syncing, Hide, More (28×24 each); study row → Hide, Settings, Remove, More (28×24 each) plus a hidden interval-eye. | `legend2.json` (`before` vs `hoverSeries`/`hoverStudy`); `05-study-hover.png` | `controlled-replay` | observed | Opacity transition timing not measured |
| E5 | Market-status pills sit at the right edge of the identity row as `role="img"` spans (20×18) with a combined tooltip, e.g. `"Market closed · One update every 5 seconds · NASDAQ by Cboe One"`. | `legend.json` `statusesWrapper` | `controlled-replay` | observed | Status vocabulary is feed-specific |
| E6 | Study rows are pane-local. In the two-pane capture the main legend keeps identity and values, and the new pane shows a short strip at the pane top-left whose only text is the source title (`Vol`) plus its row actions — no symbol, timeframe, exchange, OHLC, or index badge. | `30-two-panes.png` | `controlled-replay` | observed | Exact strip text/measurement is not reproducible from the retained JSON; the structural claim (pane-local, no identity) is what stands. Two panes only |
| E7 | Legend collapse toggles between `"Hide indicator legend"` and `"Show indicator legend"`, shortens the legend by 20 px, and keeps the identity row **and values**. A source-count badge is present on the pane legend toggler. | `20-legend-collapsed.png`; `rail.json` `afterCollapse` | `controlled-replay` | observed | Only one source present; multi-source collapse untested |
| E8 | The legend has no `role="region"`/`landmark`; each row is `role="toolbar"`. There is no accessible name on the legend container in the capture. | `legend.json` | `controlled-replay` | observed | a11y tree inspection only, no screen reader |
| E9 | Legend right-click opens a 213×371 context menu with 10 labels — `Symbol title`, `Chart values`, `Bar change values`, `Volume`, `Last day change values`, `Show Buy/Sell buttons`, `Indicator titles`, `Indicator inputs`, `Indicator values`, `Settings…` — separated into four groups by three separators; active items carry a `checked` class, **not** `aria-checked`. | `chrome.json` `ctxLeaves`; `21-legend-context.png` | `controlled-replay` | observed | Checked state read from class names |
| E10 | The A and L controls are 20×22 buttons at the bottom-right of a pane's price axis, present in the DOM but **visually revealed on pointer entry**: `01-initial.png` shows an empty axis strip; `12b-price-axis-hover.png` shows `A`/`L` after the pointer enters the axis (the axis also reveals the `USD` selector); `16-after-AL.png` shows the clicked states. `aria-label="Toggle auto scale"` / `"Toggle log scale"`, active state via an `activated` class, **no `aria-pressed`**. Clicking A clears its active state; clicking L activates log and leaves A off. | `axis2.json`; `panes.json`; `01-initial.png`; `12b-price-axis-hover.png`; `16-after-AL.png` | `controlled-replay` | observed | Range-freeze consequence inferred (see §3.2) |
| E11 | The price axis is `[data-name="price-axis-A"]`, 64 px wide, with a currency selector (`USD`) that is also hover-revealed, and a `price-axis--cursor-ns-resize` hover class. | `axis2.json`; `12b-price-axis-hover.png` | `controlled-replay` | observed | — |
| E12 | A second pane exists only because a source was moved into it: the source `More` menu offers `Move to → New pane above / New pane below` and has no "add empty pane" entry. | `studymore.mjs`; `movepane.mjs`; `29-move-to.png` | `controlled-replay` | observed | Menu items for existing panes appear only with ≥2 panes |
| E13 | A pane has no textual name, header band, or title: the plot occupies the full pane height and the only pane-local text is the source row. No pane-level controls are visible in the retained two-pane capture (the two corner glyphs are the reference platform watermark, not pane controls). | `30-two-panes.png` | `controlled-replay` | observed | Pane-corner control inventory unobserved |
| E14 | Left rail is `52×858` with 27 buttons at `52×38`: group buttons `linetool-group-{cursors,trend-line,gann-and-fibonacci,patterns,prediction-and-measurement,geometric-shapes,annotation,font-icons}`, each with an 11×34 flyout arrow, then `measure`, `zoom`, `magnet-button`, `drawginmode`, `lock-all`, `hide-all`, `removeAllDrawingTools`. | `rail3.json` `leftButtons`/`leftLeaves` | `controlled-replay` | observed | Flyout contents captured in T08 §3.1 |
| E15 | Rail state uses `aria-pressed` on toggles (`Magnet mode…`, `Keep drawing`, `Lock drawings and indicators`, `Hide all drawings`) and reuses `aria-pressed` on flyout arrows (`Trend tools` etc.), where `aria-expanded` would be correct. | `rail3.json` | `controlled-replay` | observed | — |
| E16 | Header toolbar exposes named components: `header-toolbar-{symbol-search,intervals,chart-styles,compare,indicators,study-templates,dropdown,alerts,layouts,save-load,undo-redo,properties,quick-search,trade-desktop,trade-mobile,publish-desktop,publish-mobile,fullscreen,screenshot,telegram-share,replay,financials}`; the toolbar itself is `role="toolbar"` with `aria-orientation`. | `header-toolbar @ 4747–5707`, `@ 29889` | `shipped-artifact` | observed | Minified; ids are internal, not contractual |
| E17 | Header visibility is featureset-driven. Literal offsets: `widget` (@7400), `hide_publish_button` (@8883), `hide_alert_referral_tool` (@11238), `hide_open_popup_button` (@12606), `items_favoriting` (@25646), `header_symbol_search` (@25814), `collapsible_header` (@25887), `show_new_menu_items_in_chart_menus` (@26498). `hide_alert_referral_toast` does **not** exist in the captured bundles. | `header-toolbar` literal offsets above | `shipped-artifact` | observed | Registry data, not runtime rendering; REA-confirmed in review §2.2; round-2 offsets were gate-expression/property starts, now replaced by literal offsets |
| E18 | Toolbar hosts are a read-only adapter over the active chart: `{activeChartCommands, chartSettingsDialogOpener, objectsTreeOpener, chartFloatingTooltipEnabled, drawingToolsState}`; commands include undo/redo, remove-all drawings/studies, `GUIResetScales`. Lifecycle is split: the watched-value wrapper's `release()` unsubscribes `activeChartWidget`; the command group's `destroy()` calls the releases and unsubscribes `onAboutToBeDestroyed`. | `chart-toolbar-hosts @ 120–2520, 6246–6366` | `shipped-artifact` | observed | Confirms T00 claim #8; `release()` ≠ `destroy()` |
| E19 | Chart-settings requests are addressed by tab id (`symbol`, `status-line`, `scales`, `canvas`, `trading`, `events`, `alerts`) and open the shared chart-properties dialog with optional focus return. | `chart-toolbar-hosts @ 2520–3062` | `shipped-artifact` | observed | Tab-id enum body not fully decoded |
| E20 | The indicator settings dialog is a modal-sized panel with a title, a close button labelled `Close menu`, a `role="tablist"` of exactly three `role="tab"` buttons (`Inputs`, `Style`, `Visibility`), a scrollable body and a footer `Defaults` (split button) / `Cancel` / `Ok`. Width is content-sized per tab: 380 (Inputs), 380 (Style), 459 (Visibility). | `study3tabs.txt`; `11-study-tab-style.png`; `11-study-tab-visibility.png` | `controlled-replay` | observed | Inner wrapper is `role="dialog"`; no `aria-modal` observed |
| E21 | `Inputs` renders one row per study input with the schema label and a typed control (`MA Length` numeric stepper, value 20) plus boolean rows (`Color based on previous close`). | `study3tabs.txt` Inputs tree | `controlled-replay` | observed | Only the built-in Volume study could be opened |
| E22 | `Style` renders per-plot rows with a visibility checkbox, color swatch, opacity control and a renderer button; derived plot families appear as indented `Growing`/`Falling` color rows. Then `OUTPUT VALUES` (Precision dropdown, `Labels on price scale`, `Values in status line`) and `INPUT VALUES` (`Inputs in status line`). | `11-study-tab-style.png`; `study3tabs.txt` Style | `controlled-replay` | observed | Only Volume's two plots observed |
| E23 | `Visibility` is **interval visibility**, not pane placement: checkboxes `Ticks`, `Seconds`, `Minutes`, `Hours`, `Days`, `Weeks`, `Months`, `Ranges`, with min/max numeric bounds for the interval families (`1–59`, `1–24`, `1–366`, `1–52`, `1–12`). | `11-study-tab-visibility.png`; `study3tabs.txt` | `controlled-replay` | observed | One study; no pane-placement control on this tab |
| E24 | The study row `More` menu is `281×448` and contains `Add alert on Vol at …` (⌥A), `Add indicator/strategy on Vol…`, `Add this indicator to favorites`, `Visual order`, `Visibility on intervals`, `Move to`, `Pin to scale (now no scale)`, `Copy` (⌘C), `Hide`, `Remove` (⌫), `Object tree`, `Settings…`. | `studymore.mjs`; `28-study-more.png` | `controlled-replay` | observed | Shortcut glyphs are macOS |
| E25 | The indicator picker is `840×638` with tabs `Indicators/Strategies/Profiles/Patterns/Options`, a source sidebar (`Personal`, `My scripts`, `Purchased`, `Built-In`, `Technicals`, `Fundamentals`, `Community`, `Editors' picks`, `Top`, `Trending`, `Marketplace`), a `Search` field and a flat script list. | `panes.json` `indPanel`; `17-indicators-panel.png` | `controlled-replay` | observed | Dump holds ~36 script rows plus tabs/sidebar; full list length unmeasured |
| E26 | Adding a built-in indicator is gated: clicking `Relative Strength Index` leaves the picker open and shows a modal `Access over 100,000 trading indicators … You'll need a free account to access.` with `Join for free`. | `19-after-add-rsi.png`; `addstudy.json` | `controlled-replay` | observed | Blocks multi-pane study-creation observation |
| E27 | Alert creation is gated: `Create alert` opens a full-viewport modal `Never miss a trade again … free plan to start` with `Join for free`. The Alerts panel itself renders `Alerts` / `Log` tabs and the empty state `Alerts notify you instantly when your conditions are met. Create one to get started.` + `Create alert`. | `24-alert-dialog.png`; `25-alerts-panel.png`; `panels.mjs` | `controlled-replay` | observed | Alert dialog contents unobservable |
| E28 | The layout popover lists cell counts `1,2,3,4,5,6,7,8,9,10,12,14,16` with multiple grid-preview variants under most counts, plus a `SYNC IN LAYOUT` section with toggles `Symbol`, `Interval`, `Crosshair`, `Time`, `Date range`, each with an info affordance. The selected preview is a filled tile; no readable preset name is printed. The chart container exposes cell state as classes (`single-visible`, `active`), not text. | `26-layout.png`; `layout2.json` `syncLabels` | `controlled-replay` | observed | Counts 11/13/15 are absent; preview buttons expose no `role`/`aria-label` in the DOM scan; applying a preview is plan-gated (E49) |
| E29 | Chart settings is a `750×613` modal with left nav `Symbol`, `Status line`, `Scales and lines`, `Canvas`, `Trading`, `Alerts`, `Events`, a scrollable body (Symbol: `Candles`, `Color bars based on previous close`, `Body`, `Borders`, `Wick`, `Data modification`, `Adjust data for dividends`, `Precision`, `Timezone`) and footer `Template` / `Cancel` / `Ok`. | `chrome.json` `chartSettings`; `23-chart-settings.png` | `controlled-replay` | observed | Only the Symbol page's text was enumerated |
| E30 | The legend class registry encodes the full row vocabulary: `legend`, `item`, `series`, `study`, `mainTitle`, `inputTitle`, `descTitle`, `intervalTitle`, `providerTitle`, `exchangeTitle`, `styleTitle`, `priceSourceTitle`, `statusesWrapper`, `valuesWrapper`, `valuesAdditionalWrapper`, `valueItem`, `unimportant`, `sourcesWrapper`, `togglerWrapper`, `counter`, `objectTree`, `collapsedSourcesCounter`, `hideInvisibleHover`, `hideValues`, `wrappable`, `directionColumn`, `onlyOneSourceShown`, `minimized`, `micro`, `touchMode`, `onlyOneButtonCanBeStick`, `objectsTreeCanBeShown`, `titleWrapper__active`, `disabledOnInterval`. | `chart-widget-gui @ 26997–29200` | `shipped-artifact` | observed | Class names are build-hashed suffixes on stable stems; REA-confirmed |
| E31 | Legend degradation for multi-chart layouts is an explicit enum: `NoIntervalForMultiChart = 1`, `NoExchangeProviderAndInterval = 2`, `AllVisible = 3` — i.e. in a multi-chart layout a cell can suppress the interval or the exchange/provider segments. | `chart-widget-gui @ 26600–26800` | `shipped-artifact` | observed | Enum only; the trigger conditions are inferred |
| E32 | The legend widget supports host-injected custom widgets by block and position (`addCustomWidgetToLegend` @120565; teardown `_destroyCustomWidgetFromLayerBlock` @134579; `_getCustomWidgetsHeight` @130402/131115) and exposes a legend context-menu delegate (`onShowLegendWidgetContextMenu` @120801). | `chart-widget-gui` exact offsets above | `shipped-artifact` | observed | Extension point is internal, not a documented public API; no `removeCustomWidgetFromLayerBlock` exists |
| E33 | Legend visibility is derived from `_hideInvisibleHover`, `_hideValues`, `_allButtonsWidth`, `_availableWidth`, and a `collapsedDataSourcesCount`/`collapsedDataSourcesTitle` writable — i.e. collapse is computed from measured width, not a fixed rule. | `chart-widget-gui @ 41889, 131041–133441, 138601` | `shipped-artifact` | observed | Exact thresholds not extracted |
| E34 | A/L buttons localize their glyph from the first letter of the translated words (`context: 'The first letter of the "auto" word'` / `"logarithmic"`), and this renderer attaches `aria-label` only when `isAnyMobile`. The live desktop DOM exposes `aria-label` anyway and uses a different button class, so a different renderer path or an accessibility layer supplies it. | `price-scale-mode-buttons-renderer @ 2760–3284` | `shipped-artifact` | observed | Same build was served (`network.json`); this is renderer-path ambiguity, not build drift |
| E35 | Drawing tools are filtered by the user's drawing access before rendering (a filter constructed from `drawingsAccess` with `isToolEnabled`/`isToolGrayed`), and the rail's lock/hide/remove buttons and the objects-tree button are wired through `drawingToolsState` and `objectsTreeOpener`. | `drawing-toolbar @ 3789, 47000–48800` | `shipped-artifact` | observed | Plan gating is product logic, not Atlas scope |
| E36 | The selected-drawing floating toolbar persists **two independent things**: visibility under `ChartSettingsKey.FavoriteDrawingToolbarVisibility` via a `sessionThenLocal` store (@8321/8361), and **position** under a separate `chart.favoriteDrawingsPosition` key (`positionSettingsKey`, @12173). Controls are addressed by `data-name`: `line-tool-width`, `style`, `background-color`, `text-color`, `highlighter-width`, `font-size` (@51241), `templates` (@43607), `templates-menu` (@43645), `add-alert`, `edit-alert`. | `floating-toolbars` exact offsets above | `shipped-artifact` | observed | Some data-names sit just past the originally cited range; offsets corrected per review |
| E37 | Every floating-toolbar property edit is a named chart action with an undo text (`ChartLineToolToolbarChangeLineStyleToSolid/Dashed/Dotted`, `…ChangeFontSizeProperty`), so one control activation = one undo step. | `floating-toolbars @ 38411–39884` | `shipped-artifact` | observed | Undo coalescing during drag not observed |
| E38 | Per-tool property sets are declared as exception cases (`_defaultToolProperties`, `_textPropertiesExceptionCases`, `_brushPropertiesExceptionCases`, `_notePropertiesExceptionCases`, `_riskPropertiesExceptionCases`, …), i.e. the toolbar is capability-filtered per tool. | `floating-toolbars @ 62361–66429` | `shipped-artifact` | observed | Wave-1 tool coverage is T08's |
| E39 | The drawing toolbar's alert button is gated twice: `isFeaturesetEnabled("alerts")` (@57920) and `runOrSignInWithWall(REGWALL_ALERT, …)` (@41726/41750); templates support `applyLineToolsTemplate`, `saveTemplate`, `restoreFactoryDefaults`. | `floating-toolbars @ 40684–41884, 57918–57930, 60961–61676` | `shipped-artifact` | observed | Live alert creation blocked (E27); original range omitted the feature guard |
| E40 | Study visibility is `properties().childs().visible` combined with `isActualInterval()` (e.g. @70213, @114845, @159705), not a `VisibilityType` enum. `VisibilityType.AlwaysOff` (@173131) belongs to currency/unit **metric** visibility (`currencyUnitMetricVisibilityProperty`, `metricConversionEnabled`). Plot display is `StudyPlotDisplayTarget` (@70358). | `studies` exact offsets above | `shipped-artifact` | observed | REA-confirmed in review §2.2; interval gate inferred from three call sites |
| E41 | Atlas legend is a single identity+values block (`chart-legend`) with a collapse toggle; it renders no source rows and no context menu. `legend.genericStudies` is produced by the engine and rendered by **pane chrome**, not by the legend. | `demo/ui/chart-chrome.js:44` `createChartLegend`; `demo/ui/pane-chrome.js` | `analyst-inference` | observed | Source read at `5e086f9` |
| E42 | Atlas study rows live in the pane overlay: `createStudyEntry` builds dot + label + inputs + fallback value + a single `more` button (`role="group"`, `tabIndex=0`). Inline hide/settings/remove are only inside the menu. | `demo/ui/pane-chrome.js:29, createStudyEntry` | `analyst-inference` | observed | Source read at `5e086f9` |
| E43 | Atlas pane chrome is a hover-revealed cluster at the pane top-right containing up/down/collapse/maximize/delete, with A/L rendered as `aria-pressed` buttons that hide `L` when `canLog` is false. `PANE_HEADER_HEIGHT` is only used for collapsed panes. | `demo/ui/pane-chrome.js:updatePane`; `demo/styles/workspace.css:493–520`; `src/core/pane-layout.ts:48,509` | `analyst-inference` | observed | Visual result not re-verified in this round |
| E44 | Atlas study settings implement a three-tab `role="tablist"` (`Inputs`/`Style`/`Visibility`) with roving tabindex and Arrow/Home/End keys; `Visibility` currently contains `Show on chart`, `Placement`, `Move to`, `Scale/Type/Pin` — **not** interval visibility. | `demo/ui/study-settings.js:104,431,520–600` | `analyst-inference` | observed | Source read at `5e086f9` |
| E45 | Atlas drawing settings use four tabs `style`/`text`/`coordinates`/`visibility`, capability-filtered by `drawingSettingsTabs(type)`, with a 350 ms apply debounce. | `demo/ui/drawing-settings.js:98–102,549,693`; `src/core/drawings.ts:157` | `analyst-inference` | observed | Source read at `5e086f9` |
| E46 | Atlas workspace has **8** layout presets (`1x1`, `1x2`, `1x3`, `2x2`, `2x3`, `1x4`, `2x4`, `3x3 flex`) and sync keys `symbol`, `interval`, `chartType`, `crosshair`, `time`, `viewport`, `drawings`, all off by default; reference platform exposes 5 sync flags (`Symbol`, `Interval`, `Crosshair`, `Time`, `Date range`). | `src/core/workspace.ts:121–170`; `layout2.json` | `analyst-inference` + `controlled-replay` | observed | Atlas labels differ; `chartType`/`drawings` are Atlas-only extras |
| E47 | Atlas `reconcilePaneLayout` prunes every non-main pane with zero studies, so empty panes cannot survive a study removal; the main pane is never pruned. | `src/core/pane-layout.ts:231–280` | `analyst-inference` | observed | No UI-level assertion exists yet |
| E48 | Atlas public facade still re-exports renderer internals (`THEMES`, `draw*`, `paintPriceSeries`, `PRICE_SERIES_PAINTERS`, …) from `src/browser.ts`, so a UI package could reach canvas internals by accident. | `src/browser.ts` export block | `analyst-inference` | observed | T00.2 owns the freeze |
| E49 | Multi-chart layouts are **plan-gated**, not anonymous-gated: selecting a 2-cell preview opens a modal headed `Several charts per tab` with `Your plan has 1 chart per tab limit. But our upgraded plans let you see up to 16 linked charts — perfectly synced — all in the same window.` and plan tiles `Basic 1` / `Plus 4` plus `Upgrade now`. | `31-multicell.png` | `controlled-replay` | observed | Free plan = 1 chart/tab; paid plans expose more (Plus shows 4; marketing claims up to 16). Exact per-plan entitlements beyond the two tiles are not observed |
| E50 | The A/L buttons exist in the DOM with `opacity: 1` on the button element in an idle scan, yet are absent from the idle screenshot; they become visible only after pointer entry to the price axis. **Inferred:** an ancestor container is hidden/translated to produce the visual absence. | `axis2.json` `idle` vs `01-initial.png`/`12b-price-axis-hover.png` | `controlled-replay` | observed (inference labelled) | Ancestor chain was not instrumented, so the mechanism is inferred; the screenshot contrast is observed |
| E51 | Atlas's normative UI model keeps indicator rows pane-local, makes the top-left status line `pointer-events: none` except the collapse button, and collapses **values and indicator rows** while keeping symbol · timeframe. | `docs/05-ui.md` §4.3; `demo/styles/chart-chrome.css:329–332`; `demo/ui/chart-chrome.js` `applyStatus` | `historical-reference` | observed | Repo-local normative doc + current CSS; not a reference platform observation |

### 2.4 Observation gates

| Gate | Evidence | What it blocks | Mitigation |
| --- | --- | --- | --- |
| Indicator creation requires an account | E26 | Creating arbitrary studies, multi-source panes, per-study tabs beyond Volume | Observed Volume's three tabs; multi-source pane row behavior remains inferred |
| Alert creation requires a free plan | E27 | Alert dialog tabs, plot-alert creation, chip interaction, history rows | Panel/log structure observed; dialog and chip behavior are inferred from Atlas + docs |
| Drawing creation requires an account | T08 §2.4 | Drawing settings tabs, floating toolbar live behavior | Static bundle evidence (E36–E39) + T08 |
| **Multi-chart layout requires a paid plan** (free = 1 chart/tab) | E49 `31-multicell.png` | Multi-cell runtime, per-cell chrome, active-cell affordance, sync behavior, cell resize/collapse | Layout popover + sync flags observed; multi-cell runtime stays explicitly unclaimed |
| No authenticated session | this session | Saved layouts, favorites, templates, account/plan entitlements | Metadata-only observation; treat save/template/favorites gating as likely but unproven |

**Paywall matrix (normative for chrome):** indicator creation → free account;
alert creation → free plan; drawing creation → account; multi-chart layout →
paid plan (free 1 chart/tab, paid plans up to 16 linked charts, `Basic 1` /
`Plus 4` shown). Saved layouts/templates/favorites were not observable
anonymously. Every one of these must render a capability-unavailable state, not
fail silently, and none may be described as parity-verified.

### 2.5 REA record (cleared by Gate A review)

The analyst's REA call was interrupted, so round 1 carried no REA IDs. The
independent Gate A reviewer completed the required focused passes sequentially
and they cleared the block. Recording them here makes this dossier
self-contained; the IDs are session-scoped to that review and must be re-run,
not re-inspected, in a future session.

| # | Source path | Parameters | Summary view | Parent |
| --- | --- | --- | --- | --- |
| 1 | `js/chart-widget-gui.1704d20e4e7969de2039.js` | `format=directory`, `detail=summary`, `analysis_timeout_ms=60000`, `max_semantic_nodes=60000` | `ev_527b19742559e60b3d15cfa7c55c924ec04b1fe45d0a8cf8c8a6c3ed1274d4f3` | `ev_95c7c3ce76ff1c35556b3509994c912202b8e1a66703c0755de07dde976d7b16` |
| 2 | `js/chart-toolbar-hosts.e36ef993444d94763214.js` | `format=directory`, `detail=complete`, `analysis_timeout_ms=60000`, `max_semantic_nodes=30000` | `ev_ddb322d96752a608ec4fb2681911e426315cf752ed32688d81ae2e2cadfb7bb8` | `ev_471b3e78ce813cb5cab98f77084ec9f04b77d3db00a346f0a15c14b133e52393` |
| 3 | `js/floating-toolbars.abfb9c07627e2279f668.js` | `format=directory`, `detail=summary`, `analysis_timeout_ms=60000`, `max_semantic_nodes=60000` | `ev_a213c36c3527e2b285b593d366281f5f8a406c3ddc1baf19b87115ca9c0b4082` | `ev_d34e92931d7394bb7da07469c3279383655fdc34546289a89252caa254cc2fae` |

Coverage: legend bundle 89 modules / 42,661 AST nodes / 347 findings; toolbar
hosts 4 modules / 2,642 nodes / 26 findings; floating toolbars 177 modules /
50,546 nodes / 622 findings; zero parse failures. Semantic coverage is partial
(60k/20k node ceilings) and the graphs are static, so absence of a relation is
not evidence of absence. The reviewer verified exact literals and function
boundaries by byte-offset reads over the same SHA-256-pinned bytes.

Admissibility after this record:

| Claim class | Examples | Status |
| --- | --- | --- |
| Directly observable UI | Legend DOM/geometry/hover/collapse (E1–E9); A/L visibility (E10, E50); pane text absence (E13); rail groups (E14–E15); settings tabs (E20–E23); source menu (E24); picker/paywalls (E25–E27, E49); layout and sync UI (E28); chart-settings nav (E29) | Admissible |
| Internal wiring/constants | Featuresets and component ids (E16–E19); legend class registry and collapse internals (E30–E33); A/L renderer (E34); drawing filter/toolbar/templates (E35–E39); study visibility (E40) | Admissible, REA-backed; corrected where the review found errors |
| Repo-local Atlas facts | Gap map and §5 ownership (E41–E48, E51) | Admissible |

### 2.6 Public documentation

Reused from `T00-contract.md` §2.1b (verified there):

| Document | Section used here | Claim |
| --- | --- | --- |
| Featuresets (`…/customization/Featuresets`) | Visibility of controls and visual elements | `header_widget` (12 subsets), `legend_widget`, `left_toolbar`, `right_toolbar`, `control_bar`, `timeframes_toolbar`, `property_pages`, `context_menus`, `header_saveload`, `object_tree_legend_mode` are independently disableable |
| Widget Constructor (`…/core_concepts/Widget-Constructor/`) | UI customization; Chart features | `enabled_features`/`disabled_features`, `overrides`, `custom_indicators_getter`, `save_load_adapter`, `autosize` |
| Custom indicators (`…/custom_studies/`) | Add indicators | `metainfo` inputs/plots/styles drive the settings surface |
| Saving and loading (`…/saving_loading/`) | Chart layouts | Layout save/load is a host adapter, not chart state |

---

## 3. Reference platform behavior model

### 3.1 Legend and status

**Structure (observed, E1–E8).** One overlay per pane, anchored to the pane's
top-left:

```text
legend (wrappable, no-wrap by default)
├─ legendMainSourceWrapper
│  ├─ item.series (role=toolbar, hideInvisibleHover)
│  │  ├─ noWrapWrapper → titlesWrapper
│  │  │  ├─ titleWrapper.mainTitle.withDot  → logo + title button (symbol|description)
│  │  │  ├─ titleWrapper.intervalTitle       → interval button
│  │  │  └─ titleWrapper.exchangeTitle       → exchange text
│  │  ├─ buttonsWrapper[data-name=actions]   → flag, linking, eye, more   (opacity 0→1 on row hover)
│  │  └─ statusesWrapper                     → market-status pills (role=img)
│  └─ valuesWrapper → valuesAdditionalWrapper → valueItem[]{ valueTitle?, valueValue }
├─ buy/sell preset block (42 px; Trading only)
└─ sourcesWrapper
   ├─ togglerWrapper → toggler button (aria "Hide|Show indicator legend") + counter
   └─ sources → item.study (role=toolbar) per data source
      ├─ titlesWrapper → titleWrapper.mainTitle (short title, e.g. "Vol") / inputTitle
      ├─ buttonsWrapper → hide, interval-eye, settings, source-code, remove, more
      └─ valuesWrapper → valueValue per plot (title = plot name, value or ∅)
```

- Identity tokens are **separate click targets**: symbol/description opens symbol
  search, interval opens the interval menu, exchange is a status tooltip target
  (E2).
- `styleTitle` and `priceSourceTitle` exist in the class registry (E30) but were
  not rendered for the default candle chart; they are the chart-style and
  price-source affordances for non-candle series.
- `inputTitle` is the input-summary segment used when inputs are shown in the
  legend (`Indicator inputs` in the legend menu).
- Values are label/value pairs; OHLC items are flagged `unimportant` and the
  bundle has a `hideUnimportantValueItems` mode (E3, E30). **Inferred:** that
  this hides OHLC before change/volume — the actual drop order was not observed.

**Study rows (observed, E6, E7).** A study row is 24 px, belongs to its pane, and
carries its own action cluster and its own plot values. It never repeats symbol,
timeframe, or exchange. A pane whose only content is a study therefore has a
24 px legend strip; the main pane keeps the 24 px identity row and adds study
rows below it.

**Hover (observed, E4).** Two independent reveal scopes: main-row actions reveal
when the pointer is anywhere in the main row band; study-row actions reveal when
the pointer is in that study row band. Reveal is opacity only; the buttons keep
their boxes (so they remain hit-testable but invisible — a focus/a11y hazard).

**Collapse (observed, E7; derived, E33).** reference platform's toggler shortens the
legend by one study row (20 px in the observed case), flips its accessible name
between "Hide indicator legend" and "Show indicator legend", and keeps the
identity row **and the chart values**. The bundle computes collapse from measured
width (`_availableWidth`, `_allButtonsWidth`, `hideValues`, `directionColumn`)
rather than a fixed rule, so narrow cells progressively drop value items and then
columns before hiding rows.

> **Atlas divergence (normative).** Atlas keeps identity **and hides values plus
> indicator rows** on collapse (`docs/05-ui.md` §4.3; current CSS hides
> `.chart-legend__primary` and `.chart-legend__studies`). That is a deliberate
> Atlas choice, not reference platform parity, and §5.4 keeps it unless T09 and the UI
> doc are changed together.

**Multi-cell degradation (derived, E31).** The legend has an explicit enum for
multi-chart layouts: a cell may hide the interval (`NoIntervalForMultiChart`) or
both exchange and provider (`NoExchangeProviderAndInterval`). This is the
documented-by-code answer to "what collapses first in a workspace": identity
segments are dropped per cell, not per app.

**Status (observed, E5).** Status is a pill row inside the legend, not a separate
status bar: each pill is `role="img"` with a combined tooltip. The page-level
status bar (render time, Canvas 2D, clock) that the Atlas demo has does **not**
exist in reference platform's chart; the clock, timezone, and ADJ toggle live on the time
axis row.

**Accessibility (observed, E8).** Legend rows are `role="toolbar"`, the container
is unnamed, and checkable menu items use classes rather than `aria-checked`. This
is a place where Atlas should exceed parity rather than copy it.

### 3.2 Pane chrome

**Pane model (observed, E6, E12).** Panes are created by moving a source
(`Move to → New pane above/below`); there is no "add pane" command. Removing the
last source of a pane therefore destroys the pane. This is consistent with
Atlas's `reconcilePaneLayout` pruning rule (E47) and should be stated as the
contract rather than left implicit.

**No pane names (observed, E13).** There is no header band, no title, and no
`aria-label` naming a pane in the observed DOM. Pane identity is positional
(order) plus the sources it contains. The phrase "no pane names" is **T09's
paraphrase**, not a quoted rule: `docs/05-ui.md` §4.3 says there is no per-chart
title/type bar and no numeric cell labels/`Active` badge, and the demo copy in
`demo/ui/study-settings.js` says "Relative placement only; pane names are
intentionally hidden." Those literal sources, plus E13, rule out "Pane 1/2" text
in Atlas chrome.

**A/L (observed, E10/E50; static, E34).** A and L are 20×22 buttons at the
bottom-right of each pane's price axis, **present in the DOM but revealed on
pointer entry**: the idle screenshot has an empty axis strip, and after the
pointer enters the axis the `A`/`L` pair appears (the axis also reveals the
currency selector). Reveal is an ancestor-visibility effect, which is why a naive
`opacity` scan reported them as visible. The pair has `activated` styling and
**no `aria-pressed`**. Clicking `A` clears its active state; clicking `L`
activates log and leaves `A` off. **Inferred:** that turning `A` off freezes the
current range as a manual range — the range was not recorded before/after. The
localized glyph is the first letter of the translated word, so a non-English UI
gets different letters.

> **Atlas divergence (normative).** `docs/05-ui.md` §4.3 requires every visible
> pane to show A/L continuously. That is a deliberate Atlas divergence from
> reference platform's hover-revealed pair; it must be listed as such in the verifier
> matrix and goldens, not described as parity.

**Time axis (observed, E11).** The time-axis row carries the range presets
(`1D 5D 1M 3M 6M YTD 1Y 5Y All`, each with an aria-label like `1 day in 1 minute
intervals`), a `Go to` button, the timezone button, and the `ADJ` toggle with
`aria-pressed=false`. These are chart-owned in reference platform's widget; in Atlas they
are **host chrome** by policy (§5.1, §5.4.9) — an ownership divergence, not a
parity gap.

**Pane actions (observed, E13; inferred).** No pane-level controls are visible in
the retained two-pane capture; the corner glyphs are the reference platform watermark.
The rest of a pane's actions live on its source row. Atlas's current hover
cluster (E43) is therefore **unverified against reference platform**: its button set
(up/down, collapse, maximize, delete) is a superset whose parity is unproven, and
the decision in §4 is Atlas product design, not observed behavior.

### 3.3 Tool rail and header toolbar

> **Evidence status.** The rail *groups, labels, states, and doorways* are
> live-observed; the bundle wiring alongside them is REA-backed (§2.5) and was
> offset-corrected by the Gate A review.

**Rail (observed, E14–E15).** 52 px wide, 38 px rows, eight tool groups each with
a primary button plus an 11 px flyout arrow. After a separator: measure, zoom,
magnet, keep-drawing, lock-all (+ options), hide-all (+ options), remove-all
(+ options). Active tool is indicated by the group button's selected state; the
flyout arrow carries `aria-pressed` as an expander flag (a11y defect).

**Shortcuts (observed E24, E15; documented T08 §3.1).** Shortcut hints appear in
menus (`⌥A`, `⌘C`, `⌫`) and in tooltips (`Trend line · T` in Atlas). Reference platform
localizes modifier glyphs per platform; Atlas already has
`formatShortcut`/`shortcutHint` for this but does not expose them publicly.

**Persistence (static, E36).** The *favorites/drawing* toolbar stores two
independent facts: **visibility** under
`ChartSettingsKey.FavoriteDrawingToolbarVisibility` (`sessionThenLocal`, @8321/8361)
and **position** under `chart.favoriteDrawingsPosition` (`positionSettingsKey`,
@12173). Atlas also persists the selected-drawing toolbar position per toolbar
(`docs/05-ui.md` §4.3, implemented at `61e506b`); reference platform's exact restoration
behavior is not observed.

**Header (observed E16–E17; static E18).** The header is a single `role="toolbar"`
row of independently addressable components, each removable by featureset, with
two render modes (desktop/mobile) and a collapsed-header mode negotiated through
a resizer bridge. Undo/redo are disabled (not hidden) when the stack is empty.

### 3.4 Drawing settings and the floating tool toolbar

> **Evidence status.** Live observation is blocked by the account gate. Statements
> below are REA-backed bundle claims only; they are **not** live parity evidence.

Live drawing settings could not be observed (account gate, T08 §2.4). What the
pinned artifact establishes:

- The floating toolbar is the **fast path**: one row of property controls plus a
  templates menu and an alert button, rendered only while a drawing is selected
  or being created (E36, E39). Lock and anchor buttons exist in the bundle
  (`data-name:"lock"/"unlock"`, `"toggle-anchor"` around 32.7k/33.0k) but those
  offsets were not re-derived here, so they are not used as evidence.
- Controls are per-tool, not universal: each tool declares an exception case that
  determines which property buttons appear (E38). This is the same
  capability-filtering idea Atlas implements with `drawingSettingsTabs`.
- Each control activation is a discrete, named, undoable action (E37), so a
  single click is one undo step; slider-style drags are not observed.
- Alert creation from a drawing is dual-gated (feature flag + sign-in wall), and
  the button's accessible name switches between "add alert" and "edit alert"
  with `data-name` `add-alert`/`edit-alert`.

**Unknown:** reference platform's expanded drawing-settings dialog tab order and labels.
T08 §9 already flags this as a live gate. T09 does not invent them.

### 3.5 Indicator settings: the exact three-tab model

> **Evidence status.** The dialog shell, tab ownership, and control inventory are
> live-observed and confirmed by the Gate A review. Capability-filtering mechanics
> are REA-backed (§2.5).

**Shell (observed, E20).** Title = study short title (`Vol`), close button
(`Close menu`), 32 px tab strip with an underline indicator, scrollable body,
fixed footer `Defaults ⌄` / `Cancel` / `Ok`. The dialog is content-sized per tab
(380 → 459 px when Visibility is selected) and has no visible resize handle.
`Defaults` is a split button: the **label is enabled** while the **caret is
disabled** in all three captured tabs. The caret's intended menu is unobserved;
do not assume an "apply to all / save as default" action.

**Tab ownership (observed, E21–E23).**

| Tab | Owns | Does **not** own |
| --- | --- | --- |
| **Inputs** | One row per `StudyInputSchema`: label + typed control (number stepper, select, source, symbol, timeframe, checkbox). Boolean rows render as label+checkbox. | Plot styling, pane placement, visibility |
| **Style** | Per-plot rows: visibility checkbox, color, opacity/transparency, renderer/style selector; derived families (`Growing`/`Falling`) as indented rows; `OUTPUT VALUES` (Precision, Labels on price scale, Values in status line); `INPUT VALUES` (Inputs in status line). | Input values, interval visibility |
| **Visibility** | **Interval visibility**: a checkbox per interval family (Ticks, Seconds, Minutes, Hours, Days, Weeks, Months, Ranges) with min/max numeric bounds where the family is parameterized. | Pane placement, scale pinning, series visibility |

This is the answer to the track question: the three tabs are
**Inputs = parameters**, **Style = appearance + output flags**, **Visibility =
"on which intervals does this study render"**. Pane placement is *not* a tab; it
lives in the source row's `More` menu (`Move to`, `Pin to scale`) — E24.

**Capability filtering (derived from E22 and E38; E40 for the visibility sentence below).** Rows are generated from
metadata, not hard-coded: plots drive Style rows, inputs drive Inputs rows, and
the interval families are a fixed set for time-based charts. A study with no
plots (profile-style) renders a single explanatory line instead of plot rows
(Atlas already does this). A study whose plots are not switchable must not show a
renderer selector; a band/volume study must not show a pane-placement choice that
would break its normalization. **Study interval visibility is rendered from
`visible` + `isActualInterval()` (E40), not from a `VisibilityType` enum** —
`VisibilityType` is currency/unit metric visibility and must not be used as the
model here.

**Entry points (observed, E4, E20, E24).** (a) Settings icon on the legend study
row; (b) double-click the study's legend row — this opened the dialog directly in
the probe; (c) `Settings…` in the row's `More` menu; (d) `Add alert…` from the
same menu opens the alert editor, not settings.

### 3.6 Alerts UI

> **Mixed.** The panel structure and both gates are live-observed; the editor and
> chip behavior are inferred and belong to T11.

Observed (E27):

- Right-rail `Alerts` panel: tabs `Alerts` | `Log`; empty state copy; primary
  `Create alert` action.
- Header `Alert` button and `Create alert` action open a plan/sign-in wall
  (`Never miss a trade again … free plan to start` / `Join for free`), so the
  editor itself is unobserved. Alert creation is **free-plan-gated**, not merely
  anonymous-gated.

Known from Atlas's implementation and docs (E41–E45 range, `docs/05-ui.md` §4.3):

- Price alert = dashed level line; a centered chip with the price and a delete
  affordance appears only while hovering the line or chip; the chip never prints
  the symbol or alert name (Atlas `alert-line.ts` implements exactly this
  geometry and hover test).
- `once` alerts lose their line/chip after firing; the host panel keeps the
  definition and offers Re-arm.
- Alerts are host-owned and shared across charts; the chart renders levels and
  markers from the provider.

Inferred (not observed, low confidence): reference platform's alert *editor* is a modal
with a condition section and a notifications section, and its log rows are
grouped by alert with a re-arm action for one-shot alerts. T11 owns the alert
contract; T09 owns only the chrome shape and the hover chip.

### 3.7 Workspace shell

Observed (E28):

- Layout selection is a popover listing cell counts
  `1,2,3,4,5,6,7,8,9,10,12,14,16` with multiple icon-only grid previews under
  most counts; selection is a filled tile. No preset name is printed — the name
  belongs in the accessible label.
- `SYNC IN LAYOUT` exposes five toggles: `Symbol`, `Interval`, `Crosshair`,
  `Time`, `Date range`, each with an info affordance.
- Header carries `Layout setup`, `Save` (with a caret for `Manage layouts`), and
  `Quick search`.
- The chart container carries state as classes, not text:
  `chart-container single-visible … active` in the single-cell capture, i.e.
  "how many cells are visible" and "which cell is active" are CSS state, not
  printed labels.
- Selecting a preview opens a **plan paywall** (E49): `Several charts per tab`,
  `Your plan has 1 chart per tab limit. But our upgraded plans let you see up to
  16 linked charts — perfectly synced — all in the same window.`, plan tiles
  `Basic 1` / `Plus 4`, `Upgrade now`. The layout does not change because the
  free plan allows one chart per tab, not because the session is anonymous.
  Therefore **multi-cell runtime (per-cell chrome, active-cell affordance,
  sync behavior, cell resize/collapse) is unobserved and must not be claimed as
  parity.**

Per-cell chrome (inferred, unclaimed): each cell keeps its own legend, axes, and
A/L; there is no cell title bar and no numeric cell badge. The active cell is
expected to be a class/outline on the container (the observed `active` class is
consistent with that), not text. This must be confirmed on a paid-plan
multi-cell layout before any parity claim.

Persistence: not observable anonymously; the Charting Library model is a
save/load adapter owned by the host (public docs), so Atlas should keep the
workspace document host-owned (T10). Save/template/favorites gating is likely but
unproven.

### 3.8 Ownership in reference platform

reference platform's default is **widget-owned chrome**: header, legend, rail, dialogs,
and context menus are rendered by the library, and the host removes or reorders
them through featuresets. The important architectural detail for Atlas is that
the widget's own toolbars are built by a **separate adapter**
(`createChartToolbarHosts`) that exposes read-only watched values and commands
over `activeChartWidget`, with `release()` on each watched value and `destroy()`
on the command group performing the releases plus the
`onAboutToBeDestroyed` unsubscribe (E18). That adapter discipline — not the
widget-owned rendering — is what Atlas should copy, because Atlas's consumers
already own their shells (`apps/web`).

### 3.9 Responsive behavior (observed)

Legend width tracks the pane (`958 → 718 → 418 → 519 → 349` at
1440/1200/900/700/480) and its height grows when values wrap (`117 → 136`) and
shrinks when the Trading block is dropped (`94` at 480). The rail stays 52 px and
the header keeps its components at every width tested; the capture never showed a
burger/overflow menu. This is a site-shell behavior, not a widget contract, and
should not be copied literally — Atlas's own breakpoint table already specifies
more aggressive collapse.

### 3.10 Cancel, error, stale states (for chrome)

- Study settings: `Cancel` discards, `Ok` applies, `Defaults` resets the form to
  definition defaults. Observed: the `Defaults` **label is enabled** and the split
  **caret is disabled** in all three captured tabs; the reset scope beyond
  "restore this form's defaults" is inferred.
- Chart settings: `Template`, `Cancel`, `Ok`; staged edits (Atlas already stages).
- Legend during load: a loader element exists in both the values block and the
  toggler (`loader` spans present but hidden in the capture), so the legend keeps
  its geometry while data loads rather than unmounting.
- Alerts/indicators: gated actions open a sign-in/plan wall instead of failing
  silently — the host must own the equivalent "capability unavailable" state.

---

## 4. Atlas gap map

Tags: **S** = structural, **A** = a11y, **B** = behavioral, **T** = test-only.

| File / function | Current behavior | Required change | Test |
| --- | --- | --- | --- |
| `demo/ui/chart-chrome.js` `createChartLegend` (S,B) | Identity + OHLC/change/volume + collapse. No row actions, no context menu. It is the **status line**, not the source-row host, per `docs/05-ui.md` §4.3. | Keep identity + values here and keep `pointer-events: none` except the collapse button. Do **not** move source rows into the status line; render them in the pane overlay (next row). Keep the current identity retention and the current collapse scope (values + rows) unless `docs/05-ui.md` changes in the same round. | `chart-legend.test.ts`: identity retained on collapse; values+rows hidden; status line non-interactive |
| `demo/ui/chart-chrome.js` `applyStatus` (B) | Collapse gating passes `studyRowCount = 0`, so the toggle disappears whenever the value block is hidden, even though source rows remain. | Compute real row count; `legendCanCollapse` must be true whenever any row exists; toggle label parity (`Hide/Show indicator legend`). Preserve the current identity retention. | `legendCanCollapse` unit matrix (values×rows×collapsed) |
| `src/core/chart-chrome.ts` `legendCanCollapse`, `legendCollapseLabel`, `indicatorStatusVisibility` (B) | Pure helpers exist, correct shape. | Add `sourceRowCount` input; add identity-visibility invariant; extend `indicatorStatusVisibility` with `titleMode`. | `chart-chrome` unit tests |
| `src/core/study-legend.ts` `studyLegendRows` (B) | Already returns `visible`, `error`, `warning`, `inputsLabel`, `paneId`, and one `plots[]` entry per definition plot. | Narrow delta only: stable ordering by source index, per-pane grouping, and the settings-tab/action ids needed by the row menu. Do **not** re-add flags or a per-plot row shape that already exists. | `study-legend` ordering/grouping tests |
| `demo/ui/pane-chrome.js` `createStudyEntry` (S,B) | Pane-local row with a single `more` button; hide/settings/remove live only in the menu. This location already matches the normative pane-local model. | **Keep the pane-local host.** Add inline hide/settings/remove to the row (hover + focus), keep the `more` menu, and render from `studyLegendRows` enriched with action ids. `role="group"` → `role="toolbar"` with `aria-label="<study short title> controls"`. | DOM test: 3 inline actions + menu per row; keyboard tab order; row stays inside the pane rect |
| `demo/ui/pane-chrome.js` `paneElement`/`updatePane` (S,A) | Hover cluster with up/down/collapse/maximize/delete; A/L with `aria-pressed`; no pane name. | Keep no-name rule; reduce cluster to `collapse`/`maximize`/`remove` when a pane has sources (up/down belong to the source's `Move to` menu); add `aria-expanded` on the cluster; keep `L` hidden when `canLog=false` with `aria-disabled` + explanation. | Pane-chrome DOM test; keyboard focus reaches every control |
| `src/core/pane-layout.ts` `reconcilePaneLayout` (B) | Prunes non-main panes with zero studies. | Document as contract; add explicit `removeEmptyPanes` assertion helper; never prune the main pane; return the pruned ids so the host can announce the removal. | `pane-layout` unit: remove last study ⇒ pane gone, focus moves to neighbor |
| `demo/ui/study-settings.js` `settingsTabs` (S,A) | `role=tablist` + Arrow/Home/End; panels `role=tabpanel`. | Add `aria-controls` on tabs (present) and `tabindex=-1` on inactive tabs (present) — keep; add `role="dialog" aria-modal="true" aria-labelledby` on the host and a focus trap/return-focus. | a11y test (axe + focus-order) |
| `demo/ui/study-settings.js` `buildStudySettingsForm` Visibility panel (B) | `Show on chart`, `Placement`, `Move to`, `Scale/Type/Pin`. | Replace the panel body with **interval visibility** (Ticks/Seconds/Minutes/Hours/Days/Weeks/Months/Ranges + bounds) driven by `visible` + `isActualInterval()` (E40). Move `Placement`/`Move to`/`Pin` into the source row `more` menu. Keep `Show on chart` as the row's eye toggle. | Settings round-trip; `updateStudyConfig({visibleOnIntervals})`; no `VisibilityType` usage |
| `demo/ui/study-settings.js` Style panel (B) | Plot rows + Output/Input values sections; precision select 0–4. | Add per-plot renderer selector gated by `switchable`; add opacity control parity; keep sections and order (`OUTPUT VALUES` before `INPUT VALUES`). | Style snapshot golden; `readStudySettingsForm` round-trip |
| `demo/ui/drawing-settings.js` `DrawingSettingsPanel` (B) | 4 tabs, capability filtered, 350 ms debounce. | Add `Visual order`, `Group`, `Alerts`, `Pane` per T08 §4.2; one transaction per gesture; expose `data-name` hooks (`line-tool-width`, `style`, `background-color`, `text-color`) for tests and host overrides. | T08 UI tests + transaction count test |
| `demo/ui/context-menu.js` `createContextMenu` (S) | Chart + drawing menus only. | Add the status-line menu (10 labels + 3 separators, checked state, `Settings…`) and source-row menu parity (`Add alert`, `Add indicator on…`, `Favorites`, `Visual order`, `Visibility on intervals`, `Move to`, `Pin to scale`, `Copy`, `Hide`, `Remove`, `Object tree`, `Settings…`). | Menu snapshot per surface; checked-state assertions |
| `src/core/menu.ts` `MenuGroupId`, `buildChartMenu`, `buildDrawingMenu` (S) | Groups: chart, drawing, drawings, studies, alerts, workspace. | Add `legend` and `source` groups + `checked` field + shortcut hints; keep menu data DOM-free. | `menu` unit snapshot |
| `src/core/alert-line.ts` `alertLineChip` (B,A) | Canvas chip with hover gating; no accessible equivalent. | Keep canvas geometry; add a DOM mirror (visually hidden live region) announcing level + "delete alert" when focused; add `alerts.showLabels` gating. | Chip visibility matrix; a11y live-region test |
| `demo/ui/ui.js` alerts popover (S) | Single list + history + Re-arm. | Add `Alerts`/`Log` tabs, per-alert state colors, empty state parity, and `aria-live="polite"` on the list. | Popover DOM test; re-arm flow test |
| `demo/ui/workspace.js` `mountWorkspace` + `src/core/workspace.ts` (S,B) | **8** presets; sync keys `symbol/interval/chartType/crosshair/time/viewport/drawings`; cells mount legend **and** `createChartToolbar` **and** pane chrome (A/L, indicators, pane cluster). | Add variant previews per count; rename `viewport` to a user-facing `Date range` while keeping the internal key; document `chartType`/`drawings` as Atlas extensions. Per-cell chrome = legend + toolbar + pane chrome (not "legend + axes only"). Multi-cell runtime stays untested behind the paid-plan wall. | Workspace sync matrix; layout preview snapshot; capability-unavailable state for the plan gate |
| `src/chart.ts` `getState`/`getCapabilities` (S) | `getState().legend.genericStudies` already carries id/label/visibility/paneId/band/scale/inputsLabel/warning/plots and is rendered by pane chrome. Missing: row actions/settings tabs, pane pixel rects, theme tokens, settings catalog. | Extend the existing `genericStudies` rows with action/tab ids; add an **optional** `panes.chrome[]` carrying viewport-space rects + `headerActions`; add `getTheme()`; add optional capability fields; add `settingsRequest`. Keep `LegendPayload` stable. | Public-API contract test + type fixture; rect-update event test |
| `src/browser.ts` (S) | Still exports `THEMES`, `draw*`, painters, `LayerStack`. | Freeze the allowlist (T00.2) before extracting `@terminal/chart-ui`; UI package must import only the public entry. | Boundary lint: `chart-ui` import graph must not include `render/*` or `core/scale*` |
| `demo/ui/icons.js` `icon()` (S) | 80-line local SVG set. | `chart-ui` ships its own icon set; add a provenance note that no third-party icon assets are copied. | Asset-provenance checklist |
| `demo/ui/pane-chrome.js` A/L (S) | `aria-pressed` buttons, always visible. | **Deliberate divergence** from reference platform's hover-revealed A/L (`docs/05-ui.md` §4.3). Keep always-visible as an Atlas product choice and record it in the verifier matrix; do not describe it as parity. | Golden: A/L visible at rest; reference platform comparison note in the parity matrix |
| `src/chart.ts` pane geometry (S) | No public pixel rect: `getPaneLayout()` returns height hints only; `ChartLayout` is internal. | Add an optional `getState().panes.chrome[]` with viewport-space `top/height/plotLeft/plotRight`, updated on resize/scroll/maximize (T00/T03 contract). Until it lands, `chart-ui` overlay positioning is **blocked**. | Rect snapshot after resize/maximize/scroll; `chart-ui` degrades without rects |

---

## 5. Proposed contracts

### 5.1 UI surface model and ownership

The chart is canvas + interaction. Everything that is *text in the DOM* is host
chrome; everything that is *pixels on the canvas* is chart-owned. `chart-ui` is an
optional DOM renderer for hosts that do not want to build chrome.

| Surface | Canvas | `@terminal/charts` | `@terminal/chart-ui` (optional) | Host |
| --- | --- | --- | --- | --- |
| Page layout, header, rail, status bar, watchlist, workspace grid | — | — | — | owns |
| Legend/status block (DOM) | — | data + events (`legend`, `status`) | renders | may replace |
| Pane source rows (DOM, pane-local) | — | data + commands | renders | may replace |
| Pane divider, pane collapse strip, A/L buttons (DOM) | axis pixels | geometry + `PaneScaleControl` | renders buttons | may replace |
| Time-axis chrome (range presets, `Go to`, timezone, `ADJ`) | axis pixels | **Atlas policy: host-owned** (chart only supplies capabilities) | renders from capabilities | owns |
| Price/time axes, ticks, crosshair labels | paints | owns + hit-tests | **never** | — |
| Pane plot rect, autoscale, log projection | paints | owns | reads only | — |
| Settings dialogs (chart/study/drawing) | — | schema + apply commands | renders | may replace |
| Context menus | — | menu data (`core/menu`) | renders | may replace |
| Alerts list/history | level lines + markers | provider + payload | renders panel | **owns provider** |
| Alert hover chip | paints chip | owns geometry + hit-test | — | — |
| Chart settings modal | — | `ChartSettings` schema | renders | may replace |
| Workspace document, storage, templates | — | excludes (T10) | — | owns |
| Symbol search, save/load transport | — | — | — | owns |
| Theme tokens | consumes | resolves (`resolveChartTheme`) | consumes | may override |

Rules for `@terminal/chart-ui`:

1. Imports only `@terminal/charts` (public entry), never `../../src/*`, never
   `render/*`, never `core/scale*`.
2. Owns no canvas, no `CanvasRenderingContext2D`, no layout math that affects
   plot geometry.
3. Positions DOM overlays from `getState().panes.chrome[]` viewport-space rects
   only. `getState().panes.layout` carries height hints, **not** pixels, so it is
   not a positioning source. If a rect is missing, the overlay must degrade
   (hide or stack) rather than measure the canvas. This rule is **blocked on the
   public pane-geometry contract** running through T00/T03; until it lands,
   `chart-ui` may render rows inside the pane's own flow but must not absolutely
   position overlays.
4. Renders every control as a native `button`/`input` (or a correct role), with
   `aria-pressed`/`aria-expanded` where applicable — stricter than reference platform.
5. Ships its own tokens that *consume* `ChartTheme`, so DOM and canvas never
   drift.
6. No copied labels, icons, or trade dress; behavior parity only.

### 5.2 Host-chrome contract additions beyond T00.1

T00.1 gives `getState()` (symbol, timeframe, chartType, theme name, viewport,
panes{layout, scaleControls, maximizedPaneId}, legend, status, capabilities,
persistence). T09 needs the following. **Additivity is a design intent, not a
demonstrated property:** `getState().legend` and `LegendPayload` stay unchanged
(`genericStudies` already exists); every new field below is optional with a
documented default, and a host must be able to ignore all of them and still get
today's behavior. The one non-additive item is the pane-rect contract, which
requires T00/T03 to add a public read path rather than reuse `panes.layout`.

```ts
// 1. Pane source rows: the raw rows already exist as LegendPayload.genericStudies.
//    This adds the chrome-facing ids/permissions around the same rows.
export interface LegendSourceRow {
  id: string;                 // study instance id or "main"
  kind: "main" | "study" | "compare";
  index: number;              // display ordinal within the pane (model-only; no badge observed)
  paneId: string;
  title: string;              // short title
  inputSummary: string;       // "MA Length 20" style, host-formatted
  visible: boolean;
  hiddenOnInterval: boolean;  // visible=false because of interval visibility
  status: "ok" | "warning" | "error" | "loading";
  values: { plotId: string; label: string; text: string; color: string | null }[];
  actions: LegendSourceActionId[];
  settingsTabs: StudySettingsTabId[]; // capability-filtered
}

export type LegendSourceActionId =
  | "toggle" | "settings" | "remove" | "more"
  | "visibilityOnIntervals" | "moveToPane" | "pinToScale"
  | "copy" | "favorite" | "objectTree" | "addAlert";

/** Optional snapshot. `LegendPayload.genericStudies` remains the canonical raw
 *  row data; this adds pane grouping + action/tab ids around it. */
export interface LegendState {
  collapsed: boolean;
  canCollapse: boolean;
  rowCount: number;
  panes: { paneId: string; rowIds: string[] }[];   // ids reference LegendSourceRow
  identity: { symbol: string; timeframe: string; exchange: string; titleMode: "symbol" | "description"; monogram: string };
  status: { id: string; kind: "market" | "data" | "warning"; label: string; title: string }[];
}

export type StudySettingsTabId = "inputs" | "style" | "visibility";

export type ChartSettingsTabId =
  | "symbol" | "status-line" | "scales" | "canvas" | "trading" | "alerts" | "events";

/** Interval visibility is a capability, not a free-form filter. */
export interface IntervalVisibilityRule {
  allowed: readonly ("ticks" | "seconds" | "minutes" | "hours" | "days" | "weeks" | "months" | "ranges")[];
  bounds?: Partial<Record<"seconds" | "minutes" | "hours" | "days" | "weeks" | "months",
    { min: number; max: number }>>;
}

// 2. Pane chrome + the public rect source. Viewport-space CSS pixels.
//    Emitted by getState().panes.chrome and re-emitted on resize/scroll/maximize.
export interface PaneChromeState {
  paneId: string;
  main: boolean;
  collapsed: boolean;
  maximized: boolean;
  rect: { top: number; height: number; plotLeft: number; plotRight: number };
  headerActions: ("collapse" | "maximize" | "remove")[];
  scale: { auto: boolean; log: boolean; canLog: boolean; canAuto: boolean };
  rowIds: string[];            // references LegendSourceRow; no duplicated rows
}

// 3. Theme tokens for DOM chrome (T00 defers themes to T04/T09; land before use).
getTheme(): ChartTheme & { seriesPalette: readonly string[] };

// 4. Settings requests carry the tab, not just the id.
type SettingsRequest =
  | { kind: "study"; id: string; tab: StudySettingsTabId }
  | { kind: "drawing"; id: string; tab: DrawingSettingsTab }
  | { kind: "chart"; tab: ChartSettingsTabId }
  | { kind: "alert"; target: { type: "price"; level: number } | { type: "study"; id: string; plotId: string } };
on("settingsRequest", (req: SettingsRequest) => void): Unsubscribe;
on("legendSources", (s: LegendState) => void): Unsubscribe;  // new; existing "legend" event unchanged
on("paneChrome", (p: readonly PaneChromeState[]) => void): Unsubscribe;

// 5. Commands (undo-scoped by the chart).
//    Idempotent: setting visibility/scale/order to the requested state twice is a no-op.
setSourceVisibility(id: string, visible: boolean): boolean;
setSourceIntervalVisibility(id: string, rule: IntervalVisibilityRule): boolean;
moveSourceToPane(id: string, target: { paneId: string } | { newPane: "above" | "below" }): boolean;
pinSourceToScale(id: string, scaleId: string | null): boolean;
reorderSources(ids: readonly string[]): boolean;
removeEmptyPanes(): string[];                              // returns pruned ids
//    NOT idempotent by nature: copy creates a new source. Caller supplies a token;
//    repeating the same token returns the already-created id.
copySource(id: string, clientToken: string): string | null;

// 6. Capability flags the chrome must branch on. All optional with defaults,
//    so a host that ignores them gets today's behavior.
interface ChartCapabilities {
  // …T00 fields…
  legendActions?: readonly LegendSourceActionId[];        // default: ["toggle","settings","remove","more"]
  studySettings?: { tabs: readonly ("inputs"|"style"|"visibility")[]; intervalVisibility: boolean };
  drawingSettings?: { tabs: readonly DrawingSettingsTab[] };
  chartSettings?: readonly ChartSettingsTabId[];
  objectTree?: boolean;                                   // default false
  compareRows?: boolean;                                  // default false
  multiPane?: boolean;                                    // default true
  paneRects?: boolean;                                    // default false until the rect contract lands
  themeTokens?: boolean;                                  // default false until getTheme() lands
}

// 7. Shortcut hints as data (already computed internally).
getShortcutHints(area?: ShortcutArea): { id: string; label: string; keys: string }[];
```

Rationale: every one of these is a read model or a command that the demo chrome
already derives by reaching into internals. Exposing them is the minimum needed
for `chart-ui` to exist without a second implementation.

Additivity caveats: existing `getState()`, `getCapabilities()`,
`getStudyCatalog()`, `getDrawingTools()`, and `getShortcuts()` keep their current
shapes, and every new field is optional with a default. Two items are **not**
additive and gate the UI package: (a) the public pane-rect read path, which T00/T03
must add because `panes.layout` has no pixels; and (b) `getTheme()`, which T00
defers to T04/T09 and which `chart-ui` needs before it may render DOM colors.
Until (b) lands, `chart-ui` renders with host-provided tokens only.

### 5.3 Normative three-tab settings model

```text
StudySettingsDialog
  header: short title + close ("Close menu")
  tabs:   Inputs | Style | Visibility          (role=tablist, 3 role=tab)
  body:   scrollable, one section per tab
  footer: Defaults(split: label enabled, caret disabled) | Cancel | Ok

Inputs      ← one row per StudyInputSchema (number/select/source/symbol/timeframe/checkbox)
Style       ← per-plot: visible, color, opacity, width/style, renderer(if switchable),
              marker shape/location/size, offset, fills
              OUTPUT VALUES: precision, labels on price scale, values in status line
              INPUT VALUES:  inputs in status line
Visibility  ← per interval family: tick/seconds/minutes/hours/days/weeks/months/ranges
              + numeric bounds where parameterized
              (visibility ONLY; placement lives in the source-row menu)
```

Capability filtering rules:

| Condition | Effect |
| --- | --- |
| `definition.plots.length === 0` | Style shows a single explanatory line, no plot rows |
| `plot.switchable` absent | No renderer selector for that plot |
| `definition.band === true` | Pane placement disabled with an inline explanation; scale fixed |
| `definition.scale === "volume" \| "bounded"` | `L` hidden/disabled on that pane |
| Alert provider absent | `Add alert…` hidden (not merely disabled) |
| Drawing access denies a tool | Tool absent from the rail, not disabled |
| Feed lacks the interval family (e.g. no tick data) | That Visibility row is hidden |

Transactions:

- One `Ok` = one undoable settings command (`updateStudyConfig`).
- `Cancel` restores the pre-open snapshot byte-for-byte.
- `Defaults` resets the form only; it is itself undoable once applied.
- Floating-toolbar property edits are individual undo steps (E37 parity).

### 5.4 Normative legend/pane behavior

**Source-row host decision (P0-3).** Atlas keeps **pane-local source rows** and a
**non-interactive status line**, matching `docs/05-ui.md` §4.3. Reference platform's
per-pane legend is the reference *behavior* (pane-local rows at the pane's
top-left), not a reason to move rows into the status line. The status line stays
`pointer-events: none` with only the collapse button interactive; row actions
live on the pane row.

1. The main pane's status line renders identity (symbol, interval, exchange,
   title mode) and chart values only. It is not a row host and has no row
   actions.
2. Each pane renders its own row stack at the pane's top-left from
   `studyLegendRows`, inside the pane rect. Rows are not a header band and do not
   consume plot height.
3. Row actions are revealed on hover **and on keyboard focus** (`:focus-within`),
   fixing reference platform's invisible-focus hazard, and are inline (hide, settings,
   remove) plus a `more` menu.
4. **Collapse hides values and source rows and keeps identity** — Atlas's
   documented and current behavior (`docs/05-ui.md` §4.3; CSS hides
   `.chart-legend__primary` and `.chart-legend__studies`). Reference platform instead
   keeps values and hides only study rows; adopting that requires updating
   `docs/05-ui.md` in the same round, and is **not** part of this contract.
5. **Collapse state is per cell, not per pane.** `docs/05-ui.md` §4.3 specifies
   one chevron per cell and "collapse state is per cell and persisted with the
   workspace"; the current model matches it —
   `WorkspaceCellState.legendCollapsed` (`src/core/workspace.ts:101`, default
   `false`, parsed at :711, updated through `updateWorkspaceCell`). A cell with
   several panes therefore has **one** collapse flag that hides the status-line
   values and every pane's source rows in that cell. **T10 implication:** persist
   `legendCollapsed` once per cell in the workspace document; do not add it to
   `PaneState`, do not duplicate it per pane, and preserve the value across pane
   add/remove/collapse so the cell does not re-expand when a pane is created.
6. Narrow cells drop value items first, then identity segments (interval, then
   exchange/provider), then wrap; they never truncate the symbol. This order is
   inferred from the class registry, not observed.
7. Panes are created only by placing a source; a pane with no sources is removed.
   Main is never removed. No pane ever has a name.
8. A/L are per pane, `aria-pressed` true/false, `L` disabled with a reason when
   the scale cannot be logarithmic. **Atlas shows them continuously; reference platform
   reveals them on pointer entry.** That is a deliberate divergence and must be
   recorded in the parity matrix, not described as parity.
9. Time-axis chrome (range presets, `Go to`, timezone, `ADJ`) is **host-owned**
   under Atlas policy; the chart exposes the capabilities and the host renders
   the strip.

### 5.5 Alerts chrome

- Price alert: canvas dashed level + hover-only chip (price + delete), no name.
- Study alert: marker on the plot + the same chip rule.
- Panel: `Alerts` / `Log`; active rows show state and a Re-arm action for `once`;
  log rows are append-only history.
- Accessibility: the chip is canvas, so the panel row is the accessible
  equivalent and must be focusable; deleting from the chip and from the row are
  the same provider call.

### 5.6 Workspace (handoff to T10)

T09 defines the chrome; T10 owns the document. Required chrome-side shape:
layout count (**Atlas has 8 presets; reference platform exposes counts up to 16), per-cell
legend identity, per-cell active indicator, and the sync table (`symbol`,
`interval`, `crosshair`, `time`, `dateRange`) — with Atlas's `viewport` mapped to
user-facing "Date range" and `chartType`/`drawings` exposed as explicitly
Atlas-only extras. Multi-cell runtime remains untested; the chrome must render a
capability-unavailable state for the plan gate (E49).

---

## 6. Test, a11y, and golden plan

### 6.1 Unit

| Test | Asserts |
| --- | --- |
| `legend-model.test.ts` | Row ordering by source index; identity only on main; `hiddenOnInterval` propagation |
| `chart-chrome.test.ts` | `legendCanCollapse` matrix; label parity; `indicatorStatusVisibility` with titleMode/inputs/values |
| `study-settings-model.test.ts` | Tab ownership mapping; `switchable` filtering; band study disables placement; interval-family filtering by feed capability |
| `drawing-settings-model.test.ts` | `drawingSettingsTabs` per tool; capability gating |
| `pane-layout.test.ts` | Empty-pane pruning returns ids; main never pruned; collapsed height = header |
| `menu.test.ts` | Status-line/source menu item set, separators, checked flags, shortcut hints |
| `workspace-sync.test.ts` | Five-flag matrix; `viewport`↔`Date range` naming |
| `alert-line.test.ts` | Chip visibility tolerance; labels-hidden gating; chip never contains the symbol |

### 6.2 DOM / integration

- Mount the status line + pane rows with: 0 sources, 1 source, 3 sources, 2 panes,
  collapsed, long symbol, `titleMode=description`, `hiddenOnInterval`,
  warning/error study.
- Assert rows render **inside the pane rect**, not in the status line; assert the
  status line remains `pointer-events: none` except the collapse button.
- Assert action reveal on hover **and** focus; assert `aria-expanded` on collapse;
  assert collapse hides values **and** rows while identity stays.
- Assert no pane name is ever rendered (query for text matching `/^Pane \d/` = 0).
- Settings dialog: open each tab, assert exactly 3 tabs, correct `aria-selected`,
  Arrow/Home/End roving, Escape closes, focus returns to the trigger.
- Settings round-trip: change inputs/style/visibility → Ok → `getState()` reflects
  → Cancel restores → Defaults resets.
- Alerts: create price alert → chip on hover → delete from chip → row disappears;
  `once` fire → no line/chip → Re-arm restores.

### 6.3 Golden matrix

| Golden | Variants |
| --- | --- |
| Legend/status | dark/light/high-contrast/colorblind × 1 pane / 2 panes × expanded/collapsed × 1440/900/480 |
| Pane rows | 1/2/3 sources; hidden/warning/error; hover and focus reveal |
| Pane chrome | 1/2/3 panes; collapsed pane; maximized pane; `L` unavailable; **A/L visible at rest (Atlas divergence)** |
| Study settings | Inputs/Style/Visibility × Volume (band) and one separate-pane study |
| Chart settings | Symbol page + footer at 750×613 |
| Alerts panel | empty / active / log |
| Workspace | 1×1, 2×2, 3×3-flex previews + sync panel; **plan-gate state** (paid-plan required) |
| Capability walls | indicator/alert/drawing/multi-chart unavailable states (copy + CTA + no silent failure) |

DPR: 1 and 2. Theming: four built-in themes. No screenshot from the target is
committed; goldens are Atlas renders only.

### 6.4 Accessibility

- Axe clean on every chrome surface (no critical/serious).
- Every control has an accessible name; toggles use `aria-pressed`, expanders
  `aria-expanded`, tabs `aria-selected` + roving tabindex.
- Focus visible on every interactive element, including hover-revealed clusters.
- Legend values are text, not canvas: screen reader can read symbol, timeframe,
  exchange, OHLC, change, volume, and each study's values.
- `aria-live="polite"` on symbol/timeframe change and on alert state changes;
  assertive only for errors.
- Contrast ≥ 4.5:1 text, ≥ 3:1 focus; A/L ≥ 4.5:1 against the axis.
- Keyboard: Tab reaches pane-row actions, A/L, pane cluster, settings tabs; the
  status line is not a tab stop except its collapse button; Escape closes
  dialogs; no trap outside modals.
- Capability-unavailable states are announced (`aria-live`) and never leave focus
  on a dead control.

### 6.5 Performance

- Legend/status DOM updates ≤ 1 per animation frame during crosshair movement.
- No layout read inside `pointermove` (cache rects per frame).
- Settings dialog open ≤ 50 ms for a 12-plot study; no re-render of the canvas.

---

## 7. Implementation plan (not executed)

**Implementation log (this round):** no commits, no source/test/config edits.
Only this dossier, the review-correction edits, and the git-ignored raw captures
under `.parity-evidence/reference-platform/2026-10-24/t09-live/` were produced. No test
suite was run; every check in §6 is proposed, not executed.

Ordered so each phase is independently verifiable and touches disjoint files.

**Phase 0 — Freeze inputs.** Land T00.2 public-surface allowlist first. Add the
§5.2 types as *types only* (no behavior), plus the two contract dependencies:
the **public pane-rect read path** (`getState().panes.chrome`, owned with
T00/T03) and **`getTheme()` token resolution** (T00 defers themes to T04/T09).
Gate: typecheck + contract test + rect-update test on resize/maximize/scroll.

**Phase 1 — Legend model.** Extend `src/core/study-legend.ts` and
`src/core/chart-chrome.ts` to produce per-pane row grouping plus action/tab ids.
No DOM change yet. Gate: unit tests.

**Phase 2 — Legend/status DOM.** Keep `createChartLegend` as identity + values +
status pills + collapse (non-interactive). Rewrite `pane-chrome.js`
`createStudyEntry` into the pane-local row stack with inline hide/settings/remove
and the `more` menu, fed by `studyLegendRows` + action/tab ids. Gate: DOM tests +
status/row goldens + focus assertions.

**Phase 3 — Pane chrome alignment.** Reduce the pane cluster, add `aria-expanded`,
keep A/L with `aria-pressed`, and record the **always-visible A/L divergence**
explicitly. Assert no pane names and empty-pane pruning. Gate: pane tests +
goldens + divergence note in the parity matrix.

**Phase 4 — Settings.** Move placement/scale out of `Visibility`; add interval
visibility; add dialog semantics and focus management; add `data-name` hooks in
drawing settings; wire `settingsRequest`. Gate: round-trip + a11y tests.

**Phase 5 — Menus and alerts.** Status-line context menu, source menu parity, alert
panel tabs, chip accessibility mirror. Gate: menu snapshots + alert flow test.

**Phase 6 — Extract `@terminal/chart-ui`.** Move `demo/ui/*` behind the public
entry, add the import-boundary lint, migrate the demo to consume it, add the
golden matrix to T12. Gate: lint + goldens + demo parity.

Sequencing constraints: Phase 0 before any new public type; Phase 1 before
Phase 2; Phase 6 last. `src/chart.ts` is touched only in Phase 0 (types) and
Phase 4 (events), never concurrently with T02/T03/T07 edits.

---

## 8. Acceptance evidence (analysis round)

- Commands and results:
  - `node <probe>.mjs` × 26 against the live chart — all completed; captures in
    `.parity-evidence/reference-platform/2026-10-24/t09-live/`.
  - `python3` literal extraction over 7 pinned bundles with byte offsets — all
    cited offsets reproducible from the SHA-256-pinned files.
  - `shasum -a 256` over bundles and live captures — recorded in §2.2 and
    `t09-live/MANIFEST.txt`.
  - `git status --porcelain` — the only path this analysis added is this dossier;
    all other changes in the tree belong to sibling tracks.
- Perf numbers: none claimed (analysis only).
- Visual/DPR/a11y results: 1× DPR only; a11y findings are DOM/ARIA observations,
  not an axe run.
- Gate A review: `docs/parity/reviews/T09-analysis.md` — **final PASS**; three
  focused REA passes completed (§2.5). P0-1…P0-9, P1-1…P1-16, and P1-17…P1-21
  applied.
- Analysis gate status: **final PASS, P1 residuals applied.** Legend, pane
  chrome, settings, rail, and chart settings are live-observed; alerts editor,
  drawing settings, multi-cell runtime, and multi-source panes remain
  account/plan-gated and are explicitly unclaimed.
- Capture durability: `t09-live/MANIFEST.txt` (47 artifacts, SHA-256 + bytes);
  `study3tabs.txt` is now retained (20,158 bytes,
  `878ac10a6aca51ff3b25b907dd66d51e5881102f306b8bb8979b7d9c1d399e61`).

---

## 9. Unknowns and residual risk

| Unknown | Why it matters | Next probe |
| --- | --- | --- |
| reference platform alert editor tabs/fields, plot-alert creation, history row anatomy | T11 owns alerts, but T09 must not specify chrome that contradicts reality | Authenticated capture: create price + `once` + plot alert; screenshot dialog, fire, re-arm, log |
| Drawing settings dialog tab order/labels | Atlas has 4 tabs; parity claim is unverified (same gap as T08 §9) | Authenticated capture; snapshot test after |
| Multi-source pane row ordering and multi-source collapse | Only one source per pane was observable; ordering and collapse rules are unverified | Move two studies into one pane (needs indicator creation) |
| Multi-cell runtime (per-cell chrome, active-cell affordance, sync behavior) | Gated by the paid plan (E49); the whole workspace claim is inferred | Paid-plan session: switch to 2×2, change symbol in one cell, verify sync, active-cell outline, cell resize/collapse |
| Public pane-rect contract | `panes.layout` has no pixels, so `chart-ui` cannot position overlays without measuring the canvas | Land `getState().panes.chrome[]` with T00/T03 and test resize/maximize/scroll |
| Empty-pane auto-remove timing (immediate vs on next layout pass) | Affects focus restoration and undo | Remove last source of a pane and observe focus/DOM |
| Exact collapse thresholds in the bundle (`_availableWidth`) | Goldens depend on which values drop first | Instrument a local harness against the bundle's class list, or measure at 40 px steps |
| Header responsive behavior (burger/overflow) | Site shell didn't collapse down to 480; stand-alone widget may differ | Stand-alone Charting Library demo at 360/480/720 |
| Floating-toolbar position semantics | Visibility and position use different keys (E36); Atlas stores position per toolbar, reference platform's restoration behavior is unobserved | Live drag/reload with a drawing selected |
| Theme token contract | `chart-ui` needs resolved tokens; only `ChartTheme` export exists | Add `getTheme()` in Phase 0 and assert DOM/canvas color equality |
| REA session scope | The §2.5 IDs belong to the review session and must be re-run, not re-inspected, by a later verifier | Rerun the three sequential `analyze_javascript_application` calls with the exact parameters in §2.5 |

Risk register:

- **Trade dress.** Copying the legend's exact spacing/typography would import
  look-and-feel. Mitigation: behavior parity (rows, actions, collapse rules) with
  Atlas tokens.
- **Two UIs.** If `chart-ui` is optional but the demo keeps its own chrome, the
  demo becomes a second implementation. Mitigation: Phase 6 migrates the demo.
- **Over-exposing.** Every new getter widens the public surface before T00.2
  freezes it. Mitigation: Phase 0 ordering and a boundary lint.
- **A11y regression from parity.** Copying `aria-pressed` on expanders or missing
  `aria-pressed` on A/L would fail T12. Mitigation: §5.4 normative rules override
  observed behavior.
- **Unblocked chrome, blocked positioning.** Shipping row actions before the
  pane-rect contract lands would force canvas measurement. Mitigation: rule 3
  keeps overlays in normal flow until `panes.chrome` exists.

---

## 10. Verifier verdict

**Verdict:** **FINAL PASS** — P0 corrections and P1 residuals applied
**Checked by:** independent Gate A reviewer (`docs/parity/reviews/T09-analysis.md`)
**Date:** 2026-10-24
**Correction round:** 3 (P1 residuals)

**Gate status.** The evidence-policy block is cleared: three focused REA passes
completed (summary views and parents in §2.5) with zero parse failures, and the
pinned bytes confirm the legend class registry, toolbar-host adapter, and
floating-toolbar data-names. The core UI contract, the ownership model (host
chrome + optional DOM-only `@terminal/chart-ui`, zero canvas/scale math), and the
three-tab settings model are supported.

**Applied in this round (P0):**

| # | Correction | Where |
| --- | --- | --- |
| P0-1 | A/L are DOM-present but hover/focus-revealed; Atlas always-visible is a deliberate divergence | E10, E50, §3.2, §5.4.8, §6.3 |
| P0-2 | Multi-chart layouts are paid-plan-gated (free = 1 chart/tab; paid up to 16 linked, `Basic 1`/`Plus 4`); multi-cell runtime unclaimed | E49, §2.4, §3.7, §5.6 |
| P0-3 | Source rows stay **pane-local**; status line stays non-interactive; collapse hides values + rows per `docs/05-ui.md` | §4, §5.1, §5.4 |
| P0-4 | `panes.layout` has no pixels; add `getState().panes.chrome[]` rect contract (T00/T03) and block overlay positioning until it lands | §4, §5.1 rule 3, §5.2, §7 Phase 0, §9 |
| P0-5 | Visibility key vs position key split (`FavoriteDrawingToolbarVisibility` @8321/8361; `chart.favoriteDrawingsPosition` @12173) | E36, §3.3 |
| P0-6 | Study visibility is `visible` + `isActualInterval()`; `VisibilityType` is currency/unit metric visibility | E40, §3.5 |
| P0-7 | `hide_alert_referral_tool` @11243; `hide_open_popup_button` @12606; `hide_alert_referral_toast` removed | E17 |
| P0-8 | 8 workspace presets; per-cell chrome = legend + toolbar + pane chrome; `genericStudies` exists; `studyLegendRows` delta narrowed | E46, §4, §5.6 |
| P0-9 | Removed "all commands idempotent"; `copySource` takes a client token; new fields optional; `LegendPayload` stable | §5.2 |

**Applied in this round (P1):** E6 exact text/measurement removed; E13 pane
affordances dropped (watermark); E34 "build drift" reworded to renderer-path
ambiguity; E32 method name corrected; E18 `release()`/`destroy()` split; E39
feature-guard offset added; `Defaults` label enabled / caret disabled; E25 row
count; OHLC hide order and A-off range-freeze marked inferred; `study3tabs.txt`
retained + `MANIFEST.txt`; time-axis ownership row; single canonical row
collection; theme-token dependency in Phase 0; A/L divergence and capability
walls in the golden matrix.

**Discrepancies resolved:** the round-1 A/L "always present" claim came from an
`opacity` read that ignored a hidden ancestor (E50); the multi-chart "layout not
applied" was a plan wall, not an anonymous limit (E49); the source-row host and
collapse scope now follow `docs/05-ui.md` §4.3 rather than reference platform's
different collapse.

**Remaining unclaimed (parity-unverified):** alert editor and chip interaction;
drawing-settings live behavior; multi-cell runtime; multi-source panes; saved
layouts/templates/favorites. Each is account/plan-gated and must render a
capability-unavailable state.

**P1 residuals applied (round 3):**

| # | Residual | Where |
| --- | --- | --- |
| P1-17 | Collapse state is **per cell**, not per pane; one `legendCollapsed` flag per cell, with the T10 persistence implication (not in `PaneState`, preserved across pane changes) | §5.4 rule 5 |
| P1-18 | `templates` @43607 / `templates-menu` @43645 replace the `~42956` approximation | E36 |
| P1-19 | E17 uses literal offsets (7400, 8883, 11238, 12606, 25646, 25814, 25887, 26498) instead of gate-expression/property starts | E17 |
| P1-20 | E50's "ancestor hidden/translated" mechanism labelled **inferred** (ancestor chain not instrumented); the screenshot contrast remains observed | E50 |
| P1-21 | §3.5 capability-filtering citation no longer points at E40 (visibility); §3.2 labels "no pane names" as a T09 paraphrase and cites the literal `docs/05-ui.md` / `demo/ui/study-settings.js` wording | §3.2, §3.5 |

**Post-commit scope:** no further Gate A re-check is required. T12 owns ongoing
visual/a11y/browser verification; the five residuals above are non-blocking
and the account/plan-gated surfaces stay out of any parity claim.

**Repro commands:**

```bash
# live captures (read-only, anonymous)
cd .parity-evidence/reference-platform/2026-10-24/t09-live
node legend.mjs && node study3tabs.mjs && node twopane.mjs
awk '{print $1"  "$3}' MANIFEST.txt | shasum -a 256 -c -

# A/L reveal is a screenshot claim, not an opacity claim:
# 01-initial.png = empty axis strip; 12b-price-axis-hover.png = A/L visible

# static offsets
python3 - <<'PY'
b = open('../js/chart-widget-gui.1704d20e4e7969de2039.js','rb').read()
print(b[26997:27480].decode())
PY
```

**Accepted residual risks:** paid-plan and account-gated surfaces; REA re-run
required per session; pane-rect and theme-token contracts not yet delivered.
