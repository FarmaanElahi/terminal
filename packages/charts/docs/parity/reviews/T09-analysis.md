# T09 — Analysis Gate A Review

**Verdict:** **PASS (final)** — all nine P0 corrections are substantially
verified in the updated artifact; P1-1…P1-16 are applied. Five new non-blocking
P1 editorial residuals remain (the per-cell collapse wording and four
offset/label accuracy items). No P0 blocker remains for the confirmed UI scope.
**Prior verdict:** CONDITIONAL PASS (round 1; superseded by the final re-check
below and retained as the audit trail).

**Track:** T09 — UI contract, legend, chrome, settings  
**Artifact reviewed:** `packages/charts/docs/parity/T09-ui.md` (updated correction round)  
**Artifact SHA-256:** `a8f91817dcb69c742c0c81b123daa3d0b6a26d06c7f16c5da16a7b8731320fd7` (1,127 lines; round 1 `4c120bd87c228b9e056cded6c4dcfc8d33b7b18bcb85992c7dda7894cf4441b0`, 956 lines)  
**Execution board SHA-256:** `e6887e512409f39e87db26c65ea44fb4f788386089b8cda3d73f9ebcf9b0593f`  
**T00 contract SHA-256:** `c8fb10222b1e445a3c7ac18a2fc30710cd3908a2fc5495f544aee2513eb8048e`  
**T08 dossier SHA-256:** `a3881bc1ce58506596d5a7bb1709ea4e2ec60397c24a8087fb630887e817bbba`  
**Atlas source:** current HEAD `5e086f9`; every cited demo/core file is byte-identical to `0392189` (`git diff --stat` is empty for the T09 set).  
**Reviewer:** independent verifier, fresh context  
**Date:** 2026-10-24  
**Review mode:** read-only. No source, test, config, app, workspace, or analysis
edits. The only durable write is this review. Temporary crops and probe output
are under `.parity-evidence/` or the harness temp directory.

> **Scope note.** I re-read the retained live capture
> (`.parity-evidence/reference-platform/2026-10-24/t09-live/`) and did not open a new
> authenticated or anonymous reference platform session. All live statements below are
> checks of the retained DOM/JSON/screenshots, not new observations. REA calls
> were strictly sequential, one at a time, as required by execution-board
> rules 1–6. The target bundles were parsed as inert text; no bundle code was
> executed.

---

## Final Gate A re-check — 2026-10-24 correction round

**Final verdict: PASS.** All nine P0 corrections are substantively verified in
the updated artifact; P1-1…P1-16 are applied. Five new non-blocking P1 editorial
residuals remain (listed below). No new capture or REA pass was required: the
pinned bundles and the retained live capture are unchanged, and the round-1
evidence IDs still identify the same analysis.

**Updated artifact:** `packages/charts/docs/parity/T09-ui.md`, SHA-256
`a8f91817dcb69c742c0c81b123daa3d0b6a26d06c7f16c5da16a7b8731320fd7`, 1,127 lines
(was 956). This is a correction round, not a new evidence round. The dossier's
own §10 still says “re-check pending”; this review is that re-check, so the
final PASS here supersedes the self-label.
**Evidence durability:** `t09-live/MANIFEST.txt` contains 47 rows;
`awk '{print $1"  "$3}' MANIFEST.txt | shasum -a 256 -c -` reports **47/47 OK**.
`study3tabs.txt` is now retained at 20,158 bytes with SHA-256
`878ac10a6aca51ff3b25b907dd66d51e5881102f306b8bb8979b7d9c1d399e61`;
`31-multicell.png` is pinned at 373,727 bytes.
**Integrity / diff-level check:** §2.3 contains E1–E51 with no gaps and no
duplicate numbers; every heading is unique; code fences are balanced (8); no
substantive paragraph is duplicated; §3.1–§3.5 retain every round-1 subsection
(structure, study rows, hover, collapse, multi-cell, status, a11y; pane
model/names/A-L/time axis/actions; rail/shortcuts/persistence/header; drawing
toolbar/unknown; settings shell/tabs/capability/entry points). No missing or
reconstructed section and no duplicate table was found. The signs of the
partial overwrite are stale/new wording items, not lost structure: they are
recorded as P1-17…P1-21 below.

### Nine P0 status

| P0 | Status | Re-check |
| --- | --- | --- |
| **P0-1** A/L not “always present” | **Verified** | E10 now says DOM-present but visually revealed on pointer entry, citing `01-initial.png` vs `12b-price-axis-hover.png`; E50 explains the earlier opacity-only read; §3.2 repeats the correction; §5.4.7 and §6.3 record Atlas's always-visible A/L as a deliberate divergence. No remaining claim of reference platform “always present.” |
| **P0-2** Multi-chart paywall | **Verified** | E49 records the modal, free plan = 1 chart/tab, paid plans up to 16 linked charts, `Basic 1` / `Plus 4`; §2.4 gate and paywall matrix, §3.7, and §5.6 all state that multi-cell runtime is unclaimed. No “anonymous multi-cell” claim remains. |
| **P0-3** Source-row host and collapse | **Verified, one P1 wording residual** | §4 keeps `createChartLegend` as the non-interactive status line; §5.1 separates pane source rows; §5.4.1–§5.4.4 keeps rows pane-local and collapse = values + rows + identity per `docs/05-ui.md`. **P1-17:** §5.4.4 still says collapse state is “per pane”; the cited doc says “per cell.” |
| **P0-4** Pane-rect dependency | **Verified** | §4 (two rows), §5.1 rule 3, §5.2 `PaneChromeState.rect` / `panes.chrome`, §7 Phase 0, and §9 all state that `panes.layout` has no pixels, that overlay positioning is blocked until T00/T03 adds the public rect path, and that `chart-ui` must degrade rather than measure the canvas. |
| **P0-5** Visibility vs position keys | **Verified** | E36 and §3.3 split `ChartSettingsKey.FavoriteDrawingToolbarVisibility` (@8321/8361) from `chart.favoriteDrawingsPosition` (@12173); the “shared key” limitation is gone. **P1-18:** the `templates`/`templates-menu` offset `~42956` is not the data-name offset. |
| **P0-6** `VisibilityType` misattribution | **Verified** | E40 now uses `properties().childs().visible` + `isActualInterval()` and identifies `VisibilityType.AlwaysOff` as currency/unit metric visibility; §3.5 repeats the correction and forbids using `VisibilityType` as the interval model. The limitation correctly says the interval gate is inferred from three call sites. |
| **P0-7** E17 feature flags | **Verified, P1 label residual** | E17 uses `hide_alert_referral_tool` (@11243), `hide_open_popup_button` (@12606), and removes `hide_alert_referral_toast`; the other five flags are present. **P1-19:** the four later offsets point to the gate expression/property start, not the literal token, so “exact offsets” should be relabeled or narrowed. |
| **P0-8** 8 presets / overclaims | **Verified** | E46 says 8 presets; §4 workspace row says 8 and lists legend + toolbar + pane chrome; §5.6 says 8; `genericStudies` and `studyLegendRows` deltas are narrowed to the genuinely missing action/tab/grouping data. |
| **P0-9** `copySource` / additivity | **Verified** | §5.2 removes “all idempotent,” gives `copySource(id, clientToken)`, marks capability/read fields optional with defaults, keeps `LegendPayload` and `getState().legend` stable, and calls out the pane-rect contract as the one non-additive item. |

### P1 status

| P1 items | Status |
| --- | --- |
| P1-1 E6 lower-strip text/measurement | **Applied.** Exact `1 · Vol · 50.16 M · ∅` and 842×24 removed; structural pane-local/no-identity claim retained. |
| P1-2 E13 pane affordances | **Applied.** Watermark explanation retained; pane-control inventory marked unobserved. |
| P1-3 E34 build drift | **Applied.** Reworded as renderer-path ambiguity; same build acknowledged. |
| P1-4 E32 method name | **Applied.** `_destroyCustomWidgetFromLayerBlock`; negative note that `removeCustomWidgetFromLayerBlock` does not exist. |
| P1-5 E39 range | **Applied.** Feature guard @57920 / 57918–57930 added. |
| P1-6 `Defaults` caret | **Applied.** §3.5 and §3.10 say label enabled, caret disabled in all three captured tabs. |
| P1-7 OHLC hide order | **Applied.** Marked inferred in §3.1; E3 no longer asserts the order. |
| P1-8 A-off range freeze | **Applied.** Marked inferred in E10 limitation and §3.2. |
| P1-9 E18 release/destroy | **Applied.** E18 and §3.8 split watched-value `release()` from command-group `destroy()`. |
| P1-10 lock/anchor offsets | **Applied as a caveat.** §3.4 says offsets were not re-derived and are not used as evidence. |
| P1-11 `studyLegendRows` delta | **Applied.** §4 now says flags/plots already exist; delta is ordering/grouping/action ids. |
| P1-12 `genericStudies` | **Applied.** E41 and §4 say the model exists and is rendered by pane chrome. |
| P1-13 8 presets / per-cell chrome | **Applied.** E46, §4, §5.6 corrected. |
| P1-14 identity retention | **Applied.** §4 says current identity retention is already correct; real defect is toggle gating. |
| P1-15 durable `study3tabs.txt` / manifest | **Applied and verified.** 47/47 hashes OK; `study3tabs.txt` retained. |
| P1-16 E25 row count | **Applied.** “~36 script rows plus tabs/sidebar; full list unmeasured.” |

### New non-blocking P1 residuals

- **P1-17 (contract wording).** §5.4.4 says “Collapse state is per pane and
  persisted in the document.” `docs/05-ui.md` §4.3 says “per cell.” Change to
  per cell, or explicitly split status-line collapse (per cell) from a separate
  pane-row collapse (per pane). Fix before T10 consumes the workspace schema.
- **P1-18 (offset).** E36 cites `templates`/`templates-menu` at `~42956`; the
  actual data-name offsets are 43607/43645. Use those or cite the templates
  action block separately.
- **P1-19 (label).** E17's offsets for `items_favoriting` (25617),
  `header_symbol_search` (25737), `collapsible_header` (25857), and
  `show_new_menu_items_in_chart_menus` (26457) are gate-expression/property
  starts, not literal starts. Relabel them as expression offsets or use the
  literal offsets (7400, 8883, 11238, 12606, 25646, 25814, 25887, 26498).
- **P1-20 (evidence label).** E50 asserts an ancestor container is
  “hidden/translated,” while its limitation says the ancestor chain was not
  instrumented. Label the cause inferred or instrument the ancestor chain.
- **P1-21 (stale citations).** §3.5 says capability filtering is “derived from
  E22, E38, E40”; E40 is interval visibility, not capability filtering. §3.2
  also paraphrases `docs/05-ui.md` as a “‘no pane names’ rule”; the doc says no
  per-chart title/type bar and no numeric cell labels. Editorial.

### Final gate decision

**T09 may proceed to implementation for the confirmed UI scope, under the
plan-gated residuals already recorded.** There are **no remaining P0
blockers**. P1-17 should be fixed before T10 owns the collapse-state schema;
P1-18…P1-21 are editorial and should be fixed before Gate B. The account/paid
surfaces remain explicitly unclaimed: alert editor/chip, drawing-settings live
behavior, multi-cell runtime, multi-source panes, and saved
layouts/templates/favorites.

---

## 0. Decision summary (round 1 audit trail)

| Gate question | Result |
| --- | --- |
| Did a focused REA pass complete? | **Yes** — three passes, all completed well inside the 90-second budget, no hang, no timeout. |
| Is the core UI model supported? | **Yes, with corrections** — per-pane legend, 24 px study row, no pane names, three settings tabs, interval-visibility tab, placement/scale in the source menu, 20×22 A/L, chart-settings nav, layout counts/sync flags, indicator/alert paywalls. |
| Is the ownership model supported? | **Yes** — canvas/chart-owned state with host-owned chrome and an optional DOM-only `@terminal/chart-ui` that consumes public state and performs zero canvas/scale math. The read path for pane rectangles and the additivity claim need correction. |
| Are all internal-wiring claims now admissible? | **Mostly** — class registry, adapter shape, and data-names are confirmed from the pinned bytes. Specific claims E17, E32, E36, E39, and E40 are wrong or incomplete and must be corrected. |
| Can implementation start? | **Only after P0-1 through P0-9 below.** The account-gated surfaces remain parity-unverified and must not be claimed as parity. |

**Verdict rationale.** The dossier's analysis block was an evidence-policy block,
not a demonstrated defect in the UI contract. The REA passes clear that block.
What remains is a correction round: one wrong live behavior (A/L hover gating),
one omitted paywall (multi-chart layouts), two conflicts with `docs/05-ui.md`
(source-row host and collapse semantics), one unimplementable API rule (pane
rectangles), and several bundle-wiring/label errors.

---

## 1. REA verification record

All calls used the same extracted capture root:
`/Users/farmaan/Public/Code/terminal-charts/.parity-evidence/reference-platform/2026-10-24`
(`format: "directory"`). The root directory digest reported by REA was
`61e6641f46e0d9892781426144f4fb6566c8238a3d76c3abc558ac7bbcfb7b71`;
each selected file's own digest matches §2.2 (see §2.1).

| # | Call | Exact parameters | Evidence | Statistics | Time / result |
| --- | --- | --- | --- | --- | --- |
| 1 | `analyze_javascript_application` — legend bundle | `input_path` = capture root; `format` = `directory`; `source_paths` = `["js/chart-widget-gui.1704d20e4e7969de2039.js"]`; `detail` = `summary`; `analysis_timeout_ms` = 60000; `max_semantic_nodes` = 60000 | summary view `ev_527b19742559e60b3d15cfa7c55c924ec04b1fe45d0a8cf8c8a6c3ed1274d4f3`; parent `ev_95c7c3ce76ff1c35556b3509994c912202b8e1a66703c0755de07dde976d7b16` | 203,504 text bytes; 1 parsed file; **89 modules**; **42,661 AST nodes**; 347 findings; 0 parse failures; semantic coverage partial (60k node ceiling) | **4.6 s**, no timeout |
| 2 | `analyze_javascript_application` — toolbar-host bundle | `input_path` = capture root; `format` = `directory`; `source_paths` = `["js/chart-toolbar-hosts.e36ef993444d94763214.js"]`; `detail` = `complete`; `analysis_timeout_ms` = 60000; `max_semantic_nodes` = 30000 | parent `ev_471b3e78ce813cb5cab98f77084ec9f04b77d3db00a346f0a15c14b133e52393`; summary view `ev_ddb322d96752a608ec4fb2681911e426315cf752ed32688d81ae2e2cadfb7bb8` | 9,792 text bytes; 1 parsed file; **4 modules**; **2,642 AST nodes**; 26 findings; 0 parse failures; semantic coverage partial | Completed, no hang. The complete MCP payload exceeded the 10,485,760-byte stdio budget; the analysis was retained and read through the summary view. |
| 3 | `analyze_javascript_application` — floating-toolbars bundle | `input_path` = capture root; `format` = `directory`; `source_paths` = `["js/floating-toolbars.abfb9c07627e2279f668.js"]`; `detail` = `summary`; `analysis_timeout_ms` = 60000; `max_semantic_nodes` = 60000 | summary view `ev_a213c36c3527e2b285b593d366281f5f8a406c3ddc1baf19b87115ca9c0b4082`; parent `ev_d34e92931d7394bb7da07469c3279383655fdc34546289a89252caa254cc2fae` | 224,868 text bytes; 1 parsed file; **177 modules**; **50,546 AST nodes**; 622 findings; 0 parse failures; semantic coverage partial (20k per-file ceiling) | **5.4 s**, no timeout |

Supplemental same-session views (not new analyses): module-reference page
`ev_152eb0673b2244f09f81a0bd6a97a790247fd02243d1b8324632596db5353cf5`
(265 module references for the legend bundle) and facts page
`ev_fe8281aff1aa52c51623aa28adcaadb52922bc2731a74c265a59b011af6ea14f`
(348 file facts). These were used only to confirm that the selected source was
indexed under the expected digest; they are not independent evidence.

**Timeout result.** No REA call reached the 90-second limit. No call hung. The
analyst's reported hang was not reproducible under sequential use; this is
consistent with the execution board's warning that parallel REA calls hang.

**REA coverage limits that matter for this gate:**

- The analysis is static syntax reconstruction. It does not execute the bundle
  and does not prove runtime rendering.
- The semantic graphs are partial: 16,053 unknowns for the legend bundle,
  5,541 for the toolbar hosts, and 17,277 for the floating toolbars. Absence of a
  relation is not evidence of absence.
- I did not obtain a function-level semantic trace of `createChartToolbarHosts`
  or the legend widget because the complete host payload exceeded the MCP
  transport budget and the trace tool requires the full inline Evidence object.
  The exact literals, function boundaries, and release subscriptions were
  therefore verified by byte-offset reads over the same SHA-256-pinned bytes.
  This is sufficient for presence and structure, not for runtime semantics.

---

## 2. Artifact identity and offset checks

### 2.1 Bundle and capture identity

All eight bundle identities in §2.2 match byte-for-byte:

| File | Bytes | SHA-256 | Result |
| --- | ---: | --- | --- |
| `chart-widget-gui.1704d20e4e7969de2039.js` | 203,504 | `639d67217868dcb348b5ade03ee9335da5f714cdf8c52c55e330eabec89887ce` | match |
| `chart-toolbar-hosts.e36ef993444d94763214.js` | 9,792 | `60534a2370f227c48dcf9040b9badab0dbe2634d2d2db1a3c88e7d1e799ef8a7` | match |
| `header-toolbar.170e27bbdc8363a24a78.js` | 57,717 | `be5788f3c41dadf200b05798c061ffdc9168d89733385b3f516dba143839dfaa` | match |
| `drawing-toolbar.814a4cf8e4d25fecc00e.js` | 94,975 | `ec1b8267a5d89fac0be49940cb2de5077dfc817e510e61d5bb22af8d679569ff` | match |
| `floating-toolbars.abfb9c07627e2279f668.js` | 224,868 | `b1e697f3b839e1bfcdcc22c60083c9f5368a1603ac6a2612237efc6f6e530494` | match |
| `studies.6e4807d695c2b31d2cde.js` | 213,162 | `28667ffbc2872e01593f09ce74d0f1c08abaa00d21d143379a4f0de4de1acd99` | match |
| `price-scale-mode-buttons-renderer.21606e41802b8bcfb486.js` | 4,288 | `cf450424c4ca6dc82f68f9b2ece6ae6b808e78def80306153830c026e94dacdf` | match |
| `page.html` | 427,554 | `004875d13627cf796f3183e2b89cd5ca94426889da3482814cb4f315e70be940` | match |

All thirteen live-capture identities in §2.2 match:

`legend.json` `fc171ec150f5fd09…`, `chrome.json` `d23a9340e2906cfd…`,
`layout2.json` `b6bd948927418b2d…`, `axis2.json` `603e840275c92bac…`,
`panes.json` `ad3f4f0cad21c633…`, `rail3.json` `e060593c64d06fe2…`,
`addstudy.json` `630613765456158d…`, `30-two-panes.png` `d237ab316cddc74e…`,
`26-layout.png` `c4904589898b3c06…`, `11-study-tab-visibility.png`
`b6a7bb5b4d1b0b6b…`, `21-legend-context.png` `f00fb72e19124c28…`,
`28-study-more.png` `5fbc282fe09d843a…`, `19-after-add-rsi.png`
`841c8476cbb49517…`. Byte sizes also match in every row.

**Reproducibility defect.** E20–E22 cite `study3tabs.txt`, but that file is not
in `t09-live/`. I found the actual 20,158-byte capture at the harness temp path
`/private/var/folders/2w/q21h9bd97xnf4vlvj0w131l00000gn/T/opencode/t09/study3tabs.txt`
(SHA-256 `878ac10a6aca51ff3b25b907dd66d51e5881102f306b8bb8979b7d9c1d399e61`)
and used it to verify E20–E23. It must be copied into the durable capture
directory; a temporary file is not a durable citation. The screenshots
`11-study-tab-style.png` and `11-study-tab-visibility.png` independently
support the same tab content.

### 2.2 Offset spot-check

Every cited offset was read from the pinned bytes. Ranges that land on the
claimed construct are marked **confirmed**; approximate or incomplete ranges are
marked **partial**.

| Claim | Cited location | Observed at that location | Result |
| --- | --- | --- | --- |
| E16 header component ids; toolbar role | `header-toolbar` 4747–5707, 29889 | exact `header-toolbar-{symbol-search,…,financials}` id table; `role:"toolbar"` / `aria-orientation` | **confirmed** |
| E17 feature-set registry | `header-toolbar` 7359, 8799, 25617–26457 | `widget` at 7359; `hide_publish_button` at 8799; `items_favoriting`, `header_symbol_search`, `collapsible_header`, `show_new_menu_items_in_chart_menus` in range. `hide_alert_referral_toast` is **absent**; the actual key is `hide_alert_referral_tool` at 11243. `hide_open_popup_button` is at 12606, outside the cited range. | **partial / wrong flag** |
| E18 toolbar-host adapter and release | `chart-toolbar-hosts` 120–2520, 6246–6366 | `createChartToolbarHosts` returns `activeChartCommands`, `chartSettingsDialogOpener`, `objectsTreeOpener`, `chartFloatingTooltipEnabled`, `drawingToolsState`; watched wrapper has `release()`, command group exposes `destroy()` and subscribes/unsubscribes `onAboutToBeDestroyed` | **confirmed with naming nuance** |
| E19 chart-settings tab mapping | `chart-toolbar-hosts` 2520–3062 | mapping `{symbol, "status-line", scales, canvas, trading, events, alerts}` to `TabNames` plus `showGeneralChartProperties(tab, {shouldReturnFocus})` | **confirmed** |
| E20–E23 settings tabs | `study3tabs.txt` (temp copy) | 380×312 dialog; `role="tablist"`; exactly three `role="tab"` buttons; Inputs `MA Length` + boolean; Style plot rows + OUTPUT/INPUT VALUES; Visibility Ticks/Seconds/Minutes/Hours/Days/Weeks/Months/Ranges with bounds 1–59, 1–24, 1–366, 1–52, 1–12; caret of `Defaults` disabled | **confirmed; one wording error in §3.10** |
| E24 source-row More menu | `28-study-more.png` | 281×448 menu; exact item set and order; `Move to → New pane above/below` | **confirmed** |
| E30 legend class registry | `chart-widget-gui` 26997–29200 | the full list of 34 class stems in E30, including `hideInvisibleHover`, `hideValues`, `wrappable`, `directionColumn`, `onlyOneSourceShown`, `minimized`, `micro`, `touchMode`, `titleWrapper__active`, `disabledOnInterval` | **confirmed** |
| E31 multi-chart degradation enum | `chart-widget-gui` 26600–26800 | `NoIntervalForMultiChart=1`, `NoExchangeProviderAndInterval=2`, `AllVisible=3` | **confirmed** |
| E32 custom legend widgets | `chart-widget-gui` 120480–134737, 138761 | `addCustomWidgetToLegend` at 120565; `_getCustomWidgetsHeight` at 130402/131115; `onShowLegendWidgetContextMenu` at 120801; `_destroyCustomWidgetFromLayerBlock` at 134579. `removeCustomWidgetFromLayerBlock` does not exist. | **partial / wrong method name** |
| E33 collapse from measured width | `chart-widget-gui` 41889, 131041–133441, 138601 | `_hideInvisibleHover`, `_hideValues` combine, `_allButtonsWidth`, `_availableWidth`, writable `collapsedDataSourcesCount`/`Title` | **confirmed** |
| E34 A/L renderer aria-label | `price-scale-mode-buttons-renderer` 2760–3284 | `const t = s.isAnyMobile`; `ariaLabel` and outer `aria-label` are attached only when `t` | **bytes confirmed; conclusion rejected** — see §4 |
| E35 drawing tool filter | `drawing-toolbar` 3789, 47000–48800 | a filter constructed from `drawingsAccess` with `isToolEnabled`/`isToolGrayed`; `objectsTreeOpener`; `drawingToolsState` | **behavior confirmed; `ToolFilter` symbol name not present** |
| E36 floating toolbar persistence/data-names | `floating-toolbars` 8267–8467, 48541–51183, 56879–57918 | `FavoriteDrawingToolbarVisibility` + `sessionThenLocal`; data-names `line-tool-width`, `style`, `background-color`, `text-color`, `highlighter-width`, `font-size`, `templates`, `templates-menu`, `add-alert`, `edit-alert`. Position uses a separate key at 12173 (`chart.favoriteDrawingsPosition`). Some data-names sit just outside the cited ranges (e.g. `font-size` at 51241). | **partial / persistence conflated** |
| E37 named undoable actions | `floating-toolbars` 38411–39884 | `ChartLineToolToolbarChangeLineStyleTo{ Solid, Dashed, Dotted }`, font-size action, `undoText` | **confirmed** |
| E38 per-tool exception cases | `floating-toolbars` 62361–66429 | `_defaultToolProperties`, `_brushPropertiesExceptionCase`, `_bezierPropertiesExceptionCases`, `_textPropertiesExceptionCases`, `_rangeExceptionCases` | **confirmed** |
| E39 alert/template gates | `floating-toolbars` 40684–41884, 60961–61676 | `runOrSignInWithWall(REGWALL_ALERT, …)`, alert availability, templates apply/save/restore. The `isFeaturesetEnabled("alerts")` guard is at 57920, outside both cited ranges. | **behavior confirmed; range incomplete** |
| E40 study visibility enums | `studies` 173131, 70358, 60091–62091 | `VisibilityType.AlwaysOff` is used with `currencyUnitMetricVisibilityProperty` and `metricConversionEnabled`; `isActualInterval()` + `properties().childs().visible` is the study interval gate. `StudyPlotDisplayTarget` is real. | **bytes confirmed; interpretation wrong** |
| E46 Atlas workspace | `src/core/workspace.ts` 121–170 | `WORKSPACE_LAYOUTS` contains **8** presets, not 9; 7 sync keys all default false | **wrong count** |

The dossier's offset claims are generally honest byte neighborhoods rather than
exact envelopes. Several ranges stop a few dozen bytes short of a cited literal
(`font-size`, `add-alert`, `templates`, the alert feature guard). This is not a
material evidence failure, but the corrected dossier should either widen the
ranges or cite the exact offsets for each named literal.

---

## 3. Claims confirmed

The following core UI contract is supported by the retained live capture and was
independently re-checked. This is the part of T09 that implementation can build
against.

| Claim group | Verification | Status |
| --- | --- | --- |
| **Legend geometry and structure** (E1–E5, E7–E9) | `legend.json`: legend box 958×117 at (60,46); main row 24 px; buy/sell block 42 px; sources block 51 px; study row 24 px. Identity tokens are separate buttons with `aria-label="Change symbol"` / `"Change interval"`; exchange is a text target. Values are label/value pairs, OHLC `unimportant`, untitled change item, hidden volume slot. Status pills are 20×18 `role=img` with a combined tooltip. Row actions are opacity 0 at rest, 1 on row hover. Collapse flips the accessible name between Hide/Show indicator legend, removes 20 px, keeps identity and values. Legend root has no landmark role; rows are `role=toolbar`. Legend context menu is 213×371 with the labels listed in E9 (10 labels plus three separators), checked via class not `aria-checked`. | **confirmed**; §4's “11 items” overcounts the 10 labels |
| **Per-pane legend, no identity repetition** (E6 structure) | `30-two-panes.png`: the lower pane has a 24 px strip beginning with the `Vol` source title and actions; it has no symbol, timeframe, exchange, or OHLC. The upper/main legend retains identity and values. | **confirmed structurally**; exact lower-strip text removed in the correction round |
| **No pane names** (E13 no-name half) | The two-pane capture has no pane title bar, no header band, no "Pane 1/2" text. Pane identity is positional plus contained sources. | **confirmed** |
| **Three-tab study settings** (E20–E23) | `study3tabs.txt`: `role=dialog` inner wrapper (no `aria-modal`), title `Vol`, close `Close menu`, `role=tablist` with exactly three `role=tab` buttons, `aria-selected` states, scrollable body, footer `Defaults`/`Cancel`/`Ok`. Inputs: `MA Length` numeric input `20`, checkbox `Color based on previous close`. Style: `Volume` with visibility checkbox, swatch, opacity slider, renderer button; indented `Growing`/`Falling`; `OUTPUT VALUES` (Precision, Labels on price scale, Values in status line); `INPUT VALUES` (Inputs in status line). Visibility: Ticks, Seconds, Minutes, Hours, Days, Weeks, Months, Ranges; bounds 1–59, 1–24, 1–366, 1–52, 1–12. | **confirmed**; `study3tabs.txt` must be made durable |
| **Visibility is interval visibility, not placement** (E23) | The Visibility tab contains no pane selector, no scale pin, no series visibility. Pane placement and scale pinning are in the source-row `More` menu (`Move to`, `Pin to scale`). | **confirmed** |
| **Placement/scale in the source menu** (E24) | `28-study-more.png` and `29-move-to.png` show `Add alert on Vol at 39.53M… ⌥A`, `Add indicator/strategy on Vol…`, `Add this indicator to favorites`, `Visual order`, `Visibility on intervals`, `Move to`, `Pin to scale (now no scale)`, `Copy ⌘C`, `Hide`, `Remove ⌫`, `Object tree`, `Settings…`; `Move to` offers only `New pane above` / `New pane below`. | **confirmed** |
| **A/L size, labels, state semantics** (E10 subset) | `axis2.json` / `panes.json`: 20×22 buttons at (1036,807) and (1060,807); desktop `aria-label="Toggle auto scale"` / `"Toggle log scale"`; active state via `activated` class; no `aria-pressed`; clicking A leaves it off; clicking L activates log and leaves A off. | **confirmed**; hover-gating correction applied in the final re-check |
| **Price axis** (E11) | `data-name="price-axis-A"`, 64 px wide, currency selector, `cursor-ns-resize` hover class. | **confirmed** |
| **Rail** (E14–E15) | 52×858 rail, 27 visible 52×38 buttons, eight `linetool-group-*` groups with 11×34 flyout arrows, then measure/zoom/magnet/drawginmode/lock-all/hide-all/removeAllDrawingTools; `aria-pressed` used on toggles and on flyout arrows. | **confirmed** |
| **Header ids and role** (E16) | Exact `header-toolbar-*` component id table; `role=toolbar`, `aria-orientation`. | **confirmed** |
| **Chart settings** (E29) | 750×613 dialog; left nav `Symbol`, `Status line`, `Scales and lines`, `Canvas`, `Trading`, `Alerts`, `Events`; Symbol body `Candles`, `Color bars based on previous close`, `Body`, `Borders`, `Wick`, `Data modification`, `Adjust data for dividends`, `Precision`, `Timezone`; footer `Template`/`Cancel`/`Ok`. | **confirmed** |
| **Layout popover and sync flags** (E28 subset) | `26-layout.png`: counts `1,2,3,4,5,6,7,8,9,10,12,14,16`, multiple grid-preview variants, filled selected tile, `SYNC IN LAYOUT` with `Symbol`, `Interval`, `Crosshair`, `Time`, `Date range` plus info affordances. `layout2.json` confirms the five unique labels. | **confirmed**; paywall added and multi-cell runtime explicitly unclaimed |
| **Indicator/alert paywalls** (E26–E27) | `19-after-add-rsi.png`: `Access over 100,000 trading indicators … You'll need a free account to access.` + `Join for free`; picker stays behind the modal. `24-alert-dialog.png`: `Never miss a trade again … free plan to start` + `Join for free`. `25-alerts-panel.png`: `Alerts`/`Log` tabs, empty-state copy, `Create alert`. | **confirmed** |
| **Atlas legend/study/pane facts** (E41–E45, E47–E48) | `chart-chrome.js` renders identity+values+collapse only and does not render `genericStudies`; `pane-chrome.js` `createStudyEntry` is a pane overlay with `role=group`, one `more` button, double-click/context-menu/keyboard open; `pane-chrome.js` A/L use `aria-pressed`, hide `L` when `canLog=false`; `study-settings.js` has the three-tab roving-tabindex shell and the current Visibility panel is placement/scale, not intervals; `drawing-settings.js` has four tabs and a 350 ms debounce; `reconcilePaneLayout` prunes empty non-main panes and never prunes main; `browser.ts` still re-exports `THEMES`, `draw*`, painters, `LayerStack`. | **confirmed** |

---

## 4. Claims rejected or weakened

### P0 — changes the contract or blocks implementation

| # | Claim | Finding | Required correction |
| --- | --- | --- | --- |
| **P0-1** | E10/§3.2: A/L are “always present (not hover gated)” | **Rejected.** `01-initial.png` has no visible A/L at (1036,807). `12b-price-axis-hover.png` and `16-after-AL.png` show them only after the pointer moves onto the price axis. The 20×22 boxes and labels are real, and the buttons exist in the DOM, but they are visually hover/focus-revealed. The two-pane `y=543`/`y=807` coordinates are DOM boxes of hidden controls, not visible controls in `30-two-panes.png`. | Rewrite E10/§3.2: “present in the DOM at 20×22; revealed on hover/focus (observed after the pointer entered the price axis); no `aria-pressed`.” State explicitly that Atlas's `docs/05-ui.md` always-visible A/L is a deliberate divergence, not reference platform parity. |
| **P0-2** | §2.4: “Layout change not applied anonymously” | **Rejected as a description of the gate.** `31-multicell.png` is a **plan paywall**: “Your plan has 1 chart per tab limit. But our upgraded plans let you see up to 16 linked charts…” with `Basic 1` / `Plus 4` / `Upgrade now`. The layout did not change because the free plan is limited to one chart per tab, not because of a generic anonymous-session limitation. | Add multi-chart layout to the paywall matrix: free plan = 1 chart/tab; paid plans expose up to 16 linked charts. Multi-cell runtime remains unobserved; do not infer per-cell chrome or sync behavior from the popover alone. |
| **P0-3** | §4/§5.4.4: “Legend becomes the source host”; “Collapse hides source rows only” | **Conflicts with Atlas's normative UI document and current implementation.** `docs/05-ui.md` §4.3 says indicator rows belong to their pane, **not** the top-left status line; it also says the chevron “collapses value and indicator rows while keeping symbol · timeframe visible,” and the status-line block has `pointer-events: none` with only the collapse button interactive. Current `chart-chrome.css` hides `.chart-legend__primary` and `.chart-legend__studies` on collapse. T09 instead proposes interactive source rows in the status line and a collapse that hides source rows only (reference platform behavior). | Choose one model before implementation: (a) keep Atlas's pane-local indicator rows and add actions there, leaving the status line non-interactive; or (b) adopt the reference platform per-pane legend and update `docs/05-ui.md` (row ownership, pointer events, collapse behavior, per-cell persistence). Do not leave both models normative. |
| **P0-4** | §5.1 rule 3: position DOM overlays from `getState().panes.layout` rects only | **Unimplementable as written.** `PaneState` currently has only `id`, `height` hint, `collapsed`, `main`, `studyIds`, `scales`; there is no `top`/`height` in CSS pixels/`plotLeft`/`plotRight`. The proposed `PaneChromeState` has rects but §5.2 does not say where they are read from, and the rule says “if a rect is missing it must degrade, not recompute.” A `chart-ui` package cannot position a pane overlay without either a public rect source or measuring the canvas, and the latter violates the zero-layout-math rule. | Add an explicit public read path: e.g. `getState().panes.chrome: PaneChromeState[]` with viewport-space rects, plus a documented update event on resize/scroll/maximize. Make `chart-ui` degrade on missing rects. Then rule 3 is testable. |
| **P0-5** | E36/§3.3: visibility **and position** persist under `ChartSettingsKey.FavoriteDrawingToolbarVisibility`; “position key is shared with favorites visibility” | **Rejected.** Visibility uses `FavoriteDrawingToolbarVisibility` (`sessionThenLocal`, 8321/8361). Position uses a separate `chart.favoriteDrawingsPosition` key (`positionSettingsKey`, 12173). The limitation “Position key is shared with favorites visibility” is wrong. | Split the claim: visibility key vs position key. Record both offsets. Do not describe them as one key. |
| **P0-6** | E40: “Study visibility is modeled as `VisibilityType`” | **Rejected as an interpretation.** `VisibilityType.AlwaysOff` at 173131 belongs to `currencyUnitMetricVisibilityProperty` / `metricConversionEnabled` (currency/unit metric visibility). Study interval visibility is `properties().childs().visible` + `isActualInterval()` (e.g. 70213, 114845, 159705). `StudyPlotDisplayTarget` is correctly identified. | Replace E40 with the `visible` + `isActualInterval()` model, or drop the `VisibilityType` sentence. Do not cite `VisibilityType` as the interval-visibility model in §3.5. |
| **P0-7** | E17: featureset `hide_alert_referral_toast` | **Rejected.** That literal is absent from the captured bundles. The header uses `hide_alert_referral_tool` at 11243. `hide_open_popup_button` is at 12606, outside the cited 25617–26457 range. | Correct the flag name and offsets. Keep `widget`, `header_symbol_search`, `collapsible_header`, `items_favoriting`, `hide_publish_button`, `hide_open_popup_button`, `show_new_menu_items_in_chart_menus`. |
| **P0-8** | E46/§4: Atlas has 9 layout presets | **Rejected.** `WORKSPACE_LAYOUTS` has **8** entries: `1x1`, `1x2`, `1x3`, `2x2`, `2x3`, `1x4`, `2x4`, `3x3 flex`. The ninth `id:` occurrence in the file is unrelated. | Correct the count to 8. Keep the 7 sync keys (`symbol`, `interval`, `chartType`, `crosshair`, `time`, `viewport`, `drawings`), all off by default. |
| **P0-9** | §5.2: “Commands (all idempotent…)” includes `copySource` | **Rejected.** `copySource(id): string | null` creates a new source and cannot be idempotent as specified. | Remove “all idempotent,” or give copy a client-supplied idempotency key and specify the duplicate behavior. |

### P1 — evidence accuracy / reproducibility

| # | Claim | Finding | Required correction |
| --- | --- | --- | --- |
| P1-1 | E6: lower pane legend contains “`1 · Vol · 50.16 M · ∅`” at 842×24 | The lower strip in `30-two-panes.png` shows `Vol` plus eye/settings/trash/more and **no** index badge, value, or `∅`. The exact text is not reproducible from any retained JSON. The 24 px height and pane-local/no-identity structure are confirmed. | Keep the structural claim; remove the exact string and the 842×24 measurement unless the `twopane.mjs` stdout is retained. |
| P1-2 | E13: “Two small pane-level affordances appear just above the divider at the pane’s top-right” | The two small icons in `30-two-panes.png` are the reference platform watermark (lightning + `E`), not pane controls. No pane-level controls are visible in the retained capture. | Drop the affordance sentence or retain the `twopane.mjs` `paneControls` output. Keep the confirmed “no pane name/header band” claim. |
| P1-3 | E34/§10: desktop A/L `aria-label` is “build drift vs the pinned bundle” | **Unsupported.** `network.json` shows the captured desktop page loaded exactly `price-scale-mode-buttons-renderer.21606e41802b8bcfb486.js` with the same SHA-256 (200, 4,288 bytes). The pinned renderer's `isAnyMobile` gate explains why that component omits the label on desktop, but the live button's class (`priceScaleModeButton-tzk2lJM6 priceScaleMode`) does not match the renderer's inner-button class (`… priceScaleModeButtons__button-_mS3UChv`), so the live control is plausibly a different renderer path. Either way, the same build was served; “build drift” is unsupported. | Reword as “the pinned mobile renderer omits `aria-label` on desktop; the live desktop DOM exposes it, so a different renderer path or an accessibility layer supplies it.” Do not use this as evidence of build drift. |
| P1-4 | E32: `removeCustomWidgetFromLayerBlock` | The method is `_destroyCustomWidgetFromLayerBlock` (134579). There is no `removeCustomWidgetFromLayerBlock`. The claim also duplicates `addCustomWidgetToLegend`. | Correct the method name and remove the duplicate. |
| P1-5 | E39: alert button double gate at 40684–41884 / 60961–61676 | `runOrSignInWithWall`/`REGWALL_ALERT` are at 41726/41750, but the `isFeaturesetEnabled("alerts")` guard is at 57920, outside both ranges. | Add 57920 or widen the range. |
| P1-6 | §3.10: `Defaults` is “an enabled split button” | The split caret is `disabled` in all three captured tabs (`study3tabs.txt`, lines 49, 185, 311). The label is enabled. | Say “Defaults label enabled; caret disabled in the Volume capture.” |
| P1-7 | §3.1: OHLC `unimportant` means responsive mode hides them “before hiding change/volume” | The class and `hideValues`/`hideUniportantValueItems` exist, but the actual hiding order was not observed. | Label the priority as inferred, not observed. |
| P1-8 | §3.2: turning A off “freezes the current range as a manual range” | The click/state change is observed; the range-freeze consequence is inferred. | Label inferred or add a probe that records the range before/after. |
| P1-9 | E18/§3.8: “`release()` unsubscribes `activeChartWidget` and `onAboutToBeDestroyed`” | The watched wrapper's `release()` unsubscribes `activeChartWidget`; the command group's `destroy()` calls the releases and unsubscribes `onAboutToBeDestroyed`. | Correct the method names. The architectural lesson (subscription release on destroy) stands. |
| P1-10 | §3.4: floating toolbar has “a lock button and an anchor button” | The bytes support `data-name:"lock"/"unlock"` (around 32.7k) and `data-name:"toggle-anchor"` (around 33.0k), but E36–E39 do not cite those offsets. | Add the offsets or drop the sentence from the evidence-backed list. |
| P1-11 | §4: `src/core/study-legend.ts studyLegendRows` needs “hidden/error/warning flags and inputs summary; return one row per plot” | Current code already returns `visible`, `error`, `warning`, `inputsLabel`, and one `plots[]` entry per definition plot. | Narrow the delta to ordering/actions/settings-tabs and per-pane grouping. |
| P1-12 | §4: `src/chart.ts getState` has “No source-level legend model” | `getState().legend` already includes `LegendPayload.genericStudies` with id, label, visibility, paneId, band, scale, inputsLabel, warning, and plots. It is rendered by pane chrome, not the legend. | Reword: “source-level model exists as `genericStudies`; extend it with actions/settingsTabs/status and render it from the chosen host.” |
| P1-13 | §4: workspace “9 presets” and “per-cell chrome = legend + axes only” | 8 presets. Current cells also mount `createChartToolbar` and pane chrome (A/L, indicators, pane controls), not only legend + axes. | Correct both statements. |
| P1-14 | §4: `createChartLegend` “Keep identity row always visible on collapse” | Current CSS already keeps `.chart-legend__head` (identity) visible; collapse hides `.chart-legend__primary` and `.chart-legend__studies`. The real defect is the toggle being gated on values only. | Reword the required change to “keep the toggle whenever any row exists; preserve the current identity retention.” |
| P1-15 | E20–E23 cite `study3tabs.txt` | Not in `t09-live/`; only in the harness temp directory. | Copy the 20,158-byte file into the capture and add a capture manifest with hashes. |
| P1-16 | E25: the indicator list is “truncated at 60 rows in the dump” | `panes.json` has 56 total leaves including tabs and the source sidebar, so the script list is ~36 rows; the “60 rows” figure is not reproducible from the retained dump. | State the observed row count or drop the truncation figure; it is not material to the picker contract. |

---

## 5. Atlas gap-map spot-check

The gap map is broadly directionally right, but it overstates several deltas and
contains the P0 conflicts above. Spot-check results:

| Area | T09 gap-map claim | Verified current state | Verdict |
| --- | --- | --- | --- |
| **Legend row actions** | Legend becomes the source host with hide/settings/remove/more per row | `createChartLegend` renders identity + values + collapse only. Study rows are pane overlays with a single `more` button (`createStudyEntry`); hide/settings/remove live only in the menu. | **Direction correct, host decision unresolved** (P0-3). |
| **Visibility tab semantics** | Replace `Show on chart`/`Placement`/`Move to`/`Scale/Type/Pin` with interval grid | `study-settings.js` Visibility currently contains `Show on chart`, `Placement`, `Move to`, `Scale` (`Type`, `Pin to scale`). There is no interval grid and no `visibleOnIntervals` config field anywhere in `src/` or `demo/`. | **Confirmed**; this is the largest genuine UI delta. |
| **No interval visibility** | Atlas has none | `grep` for `visibleOnIntervals`, `intervalVisibility`, `visibilityOnIntervals` returns nothing. | **Confirmed.** |
| **Placement/scale in Visibility** | Move to source-row `More` | Current placement/scale controls are in the Visibility panel; the source menu has no `Move to`/`Pin to scale`. | **Confirmed.** |
| **Legend row actions / a11y** | `role=group` → `role=toolbar`, inline actions, focus-within | Current row is `role=group`, `tabIndex=0`, one `more`; no inline hide/settings/remove. | **Confirmed.** |
| **Workspace presets / sync keys** | 9 presets; 7 sync keys; rename `viewport` to `Date range` | 8 presets; 7 sync keys all false by default; `viewport` is the internal key. | **Count wrong (P0-8); rest confirmed.** |
| **Per-cell chrome** | Legend + axes only | Cells mount legend, chart toolbar, pane chrome (A/L, indicator overlays, pane cluster). | **Wrong.** |
| **Host adapter ownership** | Copy reference platform's adapter discipline, not its widget-owned chrome | T00 §5 already recommends the same; T08 uses the same bundle as evidence. | **Confirmed and consistent with T00/T08.** |
| **`studyLegendRows` delta** | Needs flags/inputs/one-row-per-plot | Already returns all of those. | **Overstated.** |
| **`getState` legend model** | None exists | `genericStudies` exists in `LegendPayload` and is passed to pane chrome. | **Overstated.** |

**Normative-document conflicts.** These are not just wording issues; they decide
what gets built:

1. `docs/05-ui.md` §4.3: “Indicator rows belong to their pane, not the top-left
   status line.” T09 §4: “Legend becomes the source host… Move rows into the
   legend model.” These are different products.
2. `docs/05-ui.md` §4.3: collapse hides “value and indicator rows.” T09 §5.4.4:
   “Collapse hides source rows only; identity stays.” Current code hides values
   and studies. Reference platform hides only the study row and keeps values (confirmed
   in `20-legend-collapsed.png`). T09 is proposing reference platform behavior without
   updating Atlas's document.
3. `docs/05-ui.md` §4.3: status line is `pointer-events: none` with only the
   collapse button interactive. T09's hover/focus row actions require pointer
   events and focusable controls in that block.
4. `docs/05-ui.md` §4.3: “Every visible pane shows a compact A and L.” That is
   an intentional divergence from reference platform's hover-gated A/L; T09 currently
   claims the opposite (that reference platform is always-visible) and does not record
   the divergence.

---

## 6. Ownership and architecture assessment

**The recommendation is sound and matches the expected boundary.** T09 concludes:
host-owned shell/chrome, an optional DOM-only `@terminal/chart-ui`, and the chart
package owning canvas, scales, axes, and interaction state. This is consistent
with T00 §5.3 (the hybrid model: canvas + optional UI package) and with T08's
drawing boundary. The reference platform lesson T09 extracts — a read-only adapter over
the active chart with explicit subscription release — is the right one to copy,
not widget-owned rendering.

**Confirmed architectural strengths:**

- `chart-ui` consumes only the public entry and never `render/*` or
  `core/scale*`; rule 1 is explicit.
- `chart-ui` owns no canvas, no `CanvasRenderingContext2D`, and no layout math
  that affects plot geometry; rule 2 is explicit.
- The chart resolves theme/color; the UI package consumes tokens; rule 5
  prevents DOM/canvas drift.
- Alerts remain provider-owned; the chart draws level lines/markers; the panel
  is host/chart-ui chrome. This matches T11's ownership split.
- Workspace document/storage remains host/T10-owned; T09 only defines chrome.
- The settings request event is a read/command seam, not a second state store.

**Architectural gaps that must be closed:**

1. **No public pane-rectangle read model.** `PaneState` has height hints only.
   The proposed `PaneChromeState` has rects, but there is no `getState()` path to
   it and rule 3 points at `panes.layout`. Without this, `chart-ui` must measure
   the canvas, which violates the zero-layout-math rule. Add a `panes.chrome`
   snapshot (or `layout.panes[].rect`) updated on resize/scroll/maximize.
2. **`copySource` is not idempotent.** Either drop the “all idempotent” claim or
   define a client token and duplicate semantics.
3. **Additivity is asserted, not demonstrated.** §5.2 says “all additive” and
   “new fields are optional,” but `LegendState` is described as replacing the
   flat `LegendPayload` as the rendering source and the capability fields are
   shown as required. Keep `getState().legend` stable; add
   `getState().legendSources` or `panes[].legend` as a separate optional field;
   mark every new capability optional with defaults.
4. **Time-axis ownership is unresolved.** T09 observes that reference platform puts
   range presets, timezone, `Go to`, and `ADJ` on the time-axis row (chart-owned)
   while Atlas currently keeps them as host chrome. §5.1 has no row for this
   strip, and the “host owns page header/rail/status bar” row does not resolve
   it. Decide explicitly: either host-owned (Atlas policy) with chart-ui
   rendering from capabilities, or chart-owned with a `TimeAxisChromeState`.
5. **Redundant legend state.** `LegendState.panes[].rows` and
   `PaneChromeState.legend` duplicate the same rows. Pick one canonical
   collection; the other should reference ids.
6. **Adapter release naming.** The architectural rule is “release every
   subscription on destroy,” but the bundle exposes `release()` on watched
   values and `destroy()` on the command group. State the exact lifecycle
   contract so implementers do not leak `onAboutToBeDestroyed`.
7. **No theme-token getter yet.** `getTheme()` is proposed, but T00 defers theme
   tokens to T04/T09; the implementation plan must land the token contract
   before the UI package renders DOM colors. Otherwise DOM/canvas drift is
   likely.

---

## 7. Required fixes before implementation (round 1 audit trail)

> **Status after the correction round:** P0-1…P0-9 are applied and verified;
> P1-1…P1-16 are applied. The list below is retained as the round-1 audit
> trail. The only new residuals are P1-17…P1-21 in the final re-check; none is a
> P0 blocker.

### P0 — blocking

1. **Rewrite E10/§3.2 A/L visibility.** Mark the buttons as hover/focus-revealed
   in reference platform, retain the 20×22/aria/click evidence, and record Atlas's
   always-visible A/L as a deliberate divergence.
2. **Add the multi-chart plan paywall.** Update §2.4 and the paywall boundary:
   free plan = 1 chart/tab; paid plans up to 16 linked charts; multi-cell runtime
   and per-cell sync remain unobserved. Do not present “layout change not applied
   anonymously” as the gate.
3. **Resolve the source-row host and collapse model.** Choose pane-local rows
   versus a per-pane legend; align `docs/05-ui.md` §4.3 (`pointer-events`,
   collapse scope, indicator-row ownership) with the choice. Do not leave the
   current doc and the new contract contradictory.
4. **Define the public pane-rectangle read path.** Update §5.1 rule 3 and §5.2
   so `chart-ui` consumes a documented `getState()` rect source and degrades on
   missing rects. No canvas measurement.
5. **Fix E36 persistence.** Separate
   `ChartSettingsKey.FavoriteDrawingToolbarVisibility` from
   `chart.favoriteDrawingsPosition`; correct the limitation.
6. **Fix E40.** Replace the `VisibilityType` sentence with the
   `visible` + `isActualInterval()` study model, or drop it.
7. **Fix E17.** Correct `hide_alert_referral_toast` → `hide_alert_referral_tool`
   and the `hide_open_popup_button` offset.
8. **Fix E46/§4 counts and overstatements.** 8 presets, not 9; correct
   “per-cell chrome = legend + axes only”; correct “no source-level legend
   model” and the `studyLegendRows` delta.
9. **Fix §5.2 idempotence/additivity.** Remove `copySource` from the idempotent
   set; mark new fields optional and keep `LegendPayload` stable.

### P1 — required before Gate B / final

10. Correct E6 exact lower-strip text/measurement, E13 pane affordances, E34
    build-drift wording, E32 method name, E18 release/destroy naming, E39 offset
    range, §3.10 `Defaults` caret, §3.1 value-hiding order, §3.2 A-off inference,
    E25's row-count figure.
11. Copy `study3tabs.txt` into `t09-live/` and add a capture manifest with
    SHA-256 and byte counts for every cited artifact.
12. Add the time-axis ownership row and the redundant-legend-state decision.
13. Add the `getTheme()` / theme-token dependency to Phase 0.
14. Add the A/L divergence and the multi-chart paywall to the test/golden matrix
    (hover-revealed vs always-visible; capability-unavailable state).

---

## 8. Residual unknowns and paywalls

| Surface | Gate | What remains unknown | Consequence |
| --- | --- | --- | --- |
| Indicator creation | Free account (`19-after-add-rsi.png`) | Arbitrary study tabs, multi-source pane row ordering, non-Volume inputs/styles, `switchable` renderer filtering | Only Volume's three tabs are observed. Do not generalize plot-row behavior beyond Volume. |
| Alert creation | Free plan (`24-alert-dialog.png`) | Editor fields/tabs, plot-alert creation, chip interaction, history row anatomy, re-arm | T11 owns the editor; T09 should specify only the panel/chip shape. |
| Drawing creation | Account (T08 §2.4) | Drawing-settings dialog tab order/labels, floating-toolbar live behavior | T08 remains live-gated; T09's E36–E39 are static bundle claims, not live parity. |
| Multi-chart layout | Paid plan (`31-multicell.png`) | Per-cell chrome, active-cell affordance, sync behavior, cell resize/collapse | The whole workspace/multi-cell claim is inferred. Do not claim parity. |
| Saved layouts/templates/favorites | Not observed (metadata-only) | Save/load menus, template persistence, favorites toolbar position | Host-owned; do not claim persistence parity. |
| Multi-source pane | Indicator gate | Source index badge semantics, row ordering, multi-source collapse | The `1` badge meaning is inferred from one source. |
| Collapse thresholds | Bundle internals | Exact `_availableWidth` thresholds and drop order | Goldens must be Atlas-authored, not copied. |
| Header responsive behavior | Site shell | Burger/overflow behavior at 360/480 | Not observed; do not copy the site shell literally. |
| Theme tokens | Atlas gap | No `getTheme()` yet | `chart-ui` cannot guarantee DOM/canvas color equality. |
| Native alert/log persistence | T11/T10 | Provider/document schema | Out of T09 scope. |

**Paywall summary to add to the dossier:** indicator creation requires a free
account; alert creation requires a free plan; drawing creation requires an
account; multi-chart layouts require a paid plan (free = 1 chart/tab, paid up to
16 linked); saved layouts/templates/favorites were not observable anonymously,
so treat account/plan gating as likely but not proven. The chart UI must expose a
capability-unavailable state for each, not silently fail.

---

## 9. Gate decision (round 1 audit trail)

**Round-1 decision: CONDITIONAL PASS.** The REA block was cleared: the required
focused analyses completed, the pinned bundles parse with zero failures, and the
legend class registry, toolbar-host adapter, and floating-toolbar data-names were
confirmed from the pinned bytes. The core UI contract and the host-owned/optional
`chart-ui` ownership model were supported, subject to the P0 corrections.

**Final decision: PASS** (see the final re-check at the top). T09 may proceed to
implementation for the confirmed UI scope under the plan-gated residuals. The
account-gated surfaces (multi-cell runtime, alert editor, drawing-settings live
behavior, arbitrary study tabs) remain parity-unverified and must stay out of any
parity claim.

**Residual corrections before T10/Gate B:** P1-17 (per-cell collapse wording;
fix before T10 owns the schema) and P1-18…P1-21 (offset/label/edit citations).
No new live capture or REA run is required; the existing evidence is sufficient.

---

## Appendix — reproduction commands

```bash
# Bundle identity (all eight must match §2.1)
cd .parity-evidence/reference-platform/2026-10-24
shasum -a 256 js/chart-widget-gui.1704d20e4e7969de2039.js \
  js/chart-toolbar-hosts.e36ef993444d94763214.js \
  js/header-toolbar.170e27bbdc8363a24a78.js \
  js/drawing-toolbar.814a4cf8e4d25fecc00e.js \
  js/floating-toolbars.abfb9c07627e2279f668.js \
  js/studies.6e4807d695c2b31d2cde.js \
  js/price-scale-mode-buttons-renderer.21606e41802b8bcfb486.js page.html

# Legend class registry
python3 - <<'PY'
b = open('js/chart-widget-gui.1704d20e4e7969de2039.js','rb').read()
print(b[26997:27480].decode())
PY

# A/L renderer mobile gate
python3 - <<'PY'
b = open('js/price-scale-mode-buttons-renderer.21606e41802b8bcfb486.js','rb').read()
print(b[2500:2820].decode())
PY

# Fixture persistence keys
python3 - <<'PY'
b = open('js/floating-toolbars.abfb9c07627e2279f668.js','rb').read()
print(b[8250:8420].decode())
print(b[12080:12320].decode())
PY

# Live capture hashes (thirteen must match §2.1)
cd .parity-evidence/reference-platform/2026-10-24/t09-live
shasum -a 256 legend.json chrome.json layout2.json axis2.json panes.json \
  rail3.json addstudy.json 30-two-panes.png 26-layout.png \
  11-study-tab-visibility.png 21-legend-context.png 28-study-more.png \
  19-after-add-rsi.png
```

REA calls must be repeated sequentially with the exact `source_paths` in §1;
do not run them in parallel. The evidence IDs in §1 are session-scoped to this
review; a future session must re-run the focused analyses rather than call
`inspect_analysis_view` with these IDs.
