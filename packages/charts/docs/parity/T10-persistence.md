# T10 — Persistence, workspace, templates

**Status:** analysis complete; Gate A pending (REA policy blocker, see §2.1 and §9)
**Owner:** T10 research sub-agent
**Verifier:** unassigned
**Roadmap:** `docs/18-production-grade-roadmap.md` (F7, P5)
**Execution board:** `docs/19-reference-platform-parity-execution.md` (T10)
**Baseline:** `0392189`; T00.1 host contract at `215cf03`
**Source inspected:** `d3d6b0f` (working tree; persistence sources unchanged since
`c04a8e9`)
**Raw evidence:** `.parity-evidence/reference-platform/2026-10-24/` (git-ignored)

---

## 1. Scope and questions

### In scope

- Reference platform chart layout save/load, chart/indicator/drawing templates, user
  settings, autosave, restore-last-chart, and cross-device storage semantics.
- The durable document model: required vs optional fields, versioning,
  migration, unknown-field policy, corruption fallback, and import/export
  validation.
- What persists in Atlas today: symbol, timeframe, chart type, scales, panes,
  studies, drawings, alerts, replay, viewport, theme, workspace cells.
- One storage authority vs demo-only state; autosave vs explicit save; instance
  keys; the relationship between chart documents and workspace documents.
- Undo/redo scope and persistence transaction boundaries.
- Atlas's current persistence code, demo wiring, and tests.

### Out of scope

- Any implementation in this round. This dossier is analysis only; no source,
  test, config, `apps/web`, or commit was changed.
- Reference platform's internal layout JSON schema, bundle-level migration code, and
  save/load UI internals. REA is blocked by the project hang policy (§2.1), so
  this dossier makes **no internal reference platform implementation claims**.
- Alert product semantics (T11), plugin/localization/responsive work (T11),
  exact visual goldens (T12), and server backend implementation (host).
- Watchlist product UI. The watchlist is treated as a host user-settings
  surface, not a chart document field.

### Questions

1. How does reference platform model layout/template save/load, chart state,
   watchlist/workspace, and cross-device behavior?
2. What is the minimal durable document? How are versioning, migration,
   corruption fallback, and unknown fields handled?
3. Which fields persist: symbol, timeframe, chart type, scales, panes, studies,
   drawings, alerts, replay, viewport, theme, workspace cells?
4. What is the storage authority? Where does demo-only state live? Is saving
   automatic or explicit? What are the instance keys?
5. What are the undo/redo and transaction persistence boundaries?
6. What are the import/export formats and their validation rules?

### Definitions used in this dossier

| Term | Meaning |
| --- | --- |
| **Layout** | Durable chart content: symbol, interval, chart type, studies, drawings, panes, settings, compare. In reference platform, a layout is one chart (Advanced Charts) or a group of charts (Trading Platform). |
| **Template** | A reusable subset: chart style (main-series/pane/scale colors), indicator set/settings, or one drawing tool's properties. A template is not a layout. |
| **Document** | A serialized envelope with a kind discriminator, schema version, metadata, and content. |
| **Workspace** | Multi-cell composition: layout preset, ordered cells, active cell, splitter tracks, sync flags, per-cell chart documents/session. |
| **Session state** | Viewport, replay cursor, selection, hover, active tool, panel sizes. Session state may be persisted by product choice but is not chart content. |
| **Adapter** | Host-owned transport for reading/writing documents (localStorage, IndexedDB, REST, WebSocket, server). The chart package owns schema/validation, not transport. |

### Key findings

1. Reference platform separates **layout**, **templates**, and **user settings**. A
   layout is durable chart content; the visible time range is explicitly not
   part of it; chart/indicator/drawing templates are reusable subsets; watchlist
   and UI preferences are user settings. The host owns storage through an
   adapter; autosave is a host loop over `onAutoSaveNeeded` +
   `saveChartToServer`.
2. Atlas has **three document shapes and six local key families**, with chart
   fields duplicated between the workspace document and each chart state
   document. There is no single coordinator and no cross-key transaction.
3. The chart document has **no viewport, replay, alerts, kind, revision, or
   updatedAt**. The workspace has viewport but **no drawings, replay, or
   alerts**. Standalone charts lose the viewport; replay is never persisted.
4. Import/validation is **shallow**: malformed drawing points, unknown drawing
   types/themes, duplicate study IDs, and raw chart-type options are accepted;
   unknown fields are dropped. The drawing-document path and chart-document path
   validate the same drawing differently.
5. Both chart and workspace parsers **reject future versions and silently fall
   back to defaults**, then overwrite the corrupt/future payload on the next
   autosave. There is no backup, quarantine, or warning.
6. Storage failures are **silent**: quota/security errors on write are swallowed,
   and an unguarded `getItem` can throw during chart construction.
7. Undo/redo is **drawing-only and unscoped**: study/pane/scale/chart/settings
   mutations persist but do not enter or clear history, so a later undo can run
   out of order.
8. Recommended direction: one **kind/version/revision envelope**, one shared
   validator, one persistence coordinator per workspace, a migration registry
   with backup/quarantine, an async host adapter with stable IDs, explicit
   session fields, and either chart-wide transactions or a documented undo
   exclusion.

---

## 2. Evidence

### 2.1 Method and REA status

- **REA is not used in this dossier.** A single `tools.rea.open_binary` call on
  `js/main_chart.567b79df292f502504e5.js` was started, hung, and was interrupted
  per the board's REA concurrency/hang policy. No further REA calls were made.
  There are **no REA evidence IDs** for T10.
- Because the board now requires REA for internal reference platform implementation
  claims, this dossier deliberately limits reference platform claims to:
  - public Charting Library documentation (`external-service`),
  - direct observation of the anonymous chart DOM/screenshot (`controlled-replay`),
  - artifact identity and narrow service-name/logger checks on local bytes
    (`shipped-artifact`, supplementary; no schema or behavior inference).
- No behavioral claim about reference platform internals is made. The only byte-level
  reference platform observations are artifact identity and narrow service-name/logger
  presence, used only to describe what the capture does and does not contain.
  Atlas claims are read directly from the repository (`historical-reference`).
- **Explicit no-artifact-claim justification:** the T10 behavior model answers
  "what does the public contract promise and what is directly observable?" It
  does not answer "how does reference platform implement layout versioning, migration,
  corruption recovery, or autosave triggers internally?" Those remain unknown
  (§8) and require a focused REA pass on the lazy save/load chunks if Gate A
  demands them. This is a blocker, not a waiver.
- Public docs were read on 2026-10-24 from
  `#reference-documentation
  - `saving_loading`, `saving_loading/save-load-adapter`,
  - `saving_loading/low-level-api`,
  - `saving_loading/save-load-rest-api` and `.../chart-layout-methods`,
  - `saving_loading/saving_drawings_separately`,
  - `saving_loading/user-settings`,
  - `customization/Featuresets`, `customization/customization-precedence`,
  - API pages for `ChartingLibraryWidgetOptions`, `IExternalSaveLoadAdapter`,
  - `IChartingLibraryWidget`, `ChartData`, `ChartTemplateContent`,
  - `SavedStateMetaInfo`.
- Live observation is the anonymous capture already in
  `.parity-evidence/reference-platform/2026-10-24/`: `page.html`, `page.png`,
  `page.txt`, `network.json`. No login, no Save/Load click, and no template menu
  was opened. The anonymous page's actual save path is therefore **not
  observed**; gating is stated as likely, not proven.
- Local bundle inspection used `grep`/`strings` only:
  - `main_chart` identifies header-toolbar IDs and save/load/layout service
    names. It does **not** contain the layout JSON schema.
  - `persistent-logger` is a logging/IndexedDB module, not chart layout
    (see §2.4). It is not used as layout evidence.
  - `chart-widget-gui` and `chart-renderer` contained no save/load/template/
    storage identifiers in the focused grep; they are not used as evidence.
- Atlas probes were run from a temporary directory outside the repository,
  bundling `src/core/document.ts` and `src/core/workspace.ts` with the package's
  esbuild. No repository file was created or modified by the probes.
- Targeted tests were run against the current tree; results are in §7.

**Confidence summary:** Atlas source behavior is `observed` (source plus
probes). Reference platform public-contract claims are `observed` from documentation or
direct UI. Reference platform internal persistence behavior is `unknown`; no claim in
this dossier depends on it. Derived recommendations are marked `inferred` where
they go beyond the public contract.

### 2.2 Evidence table

| ID | Claim | Evidence | Authority | Confidence | Limitations |
| --- | --- | --- | --- | --- | --- |
| E1 | A reference platform chart layout contains drawings, indicators, and chart settings such as colors and styles; the visible time range is explicitly **not** included and the library always displays the most recent data | `saving_loading` docs, "Chart layouts" | `external-service` | observed | Product docs; no schema |
| E2 | Layouts are saved/loaded through built-in header buttons; `header_saveload` hides them; the save shortcut is `Ctrl/Cmd+S` by default | `saving_loading`; Featuresets `header_saveload`, `save_shortcut` | `external-service` | observed | Anonymous page save not exercised |
| E3 | Chart templates are main-series/pane/scale color/style sets, available in Trading Platform only, gated by `chart_template_storage` | `saving_loading` "Chart templates"; Featuresets | `external-service` | observed | Not available in Advanced Charts |
| E4 | Indicator templates contain applied indicators and their settings **except precision**, gated by `study_templates`; low-level `createStudyTemplate`/`applyStudyTemplate` accept `saveSymbol`/`saveInterval` | `saving_loading`; `low-level-api` | `external-service` | observed | Exact template JSON not documented |
| E5 | Drawing templates contain one drawing tool's properties, are Trading Platform only, and are gated by `drawing_templates` | `saving_loading`; Featuresets | `external-service` | observed | Not observed live |
| E6 | User settings are separate from layouts and include resolution, order ticket, trading settings, summary row, widget bars, chart style, and watchlist; localStorage is the default; `settings_adapter` can replace it | `saving_loading/user-settings` | `external-service` | observed | Exact key/value catalog not public |
| E7 | High-level storage is host-owned: REST API, API handlers (`save_load_adapter`), or low-level `save()`/`load()`; localStorage is possible but server is recommended due to size limits | `saving_loading`; `save-load-adapter`; `low-level-api` | `external-service` | observed | No built-in backend |
| E8 | `ChartData` is `{ content: string, id?, name, symbol, resolution, timestamp }`; `content` is a string and metadata is stored alongside it; no schema is documented | `ChartData`; REST chart-layout methods | `external-service` | observed | Host should treat `content` as opaque because no schema is published |
| E9 | The REST API separates chart layouts, study templates, drawings, and drawing templates; identity is `client_id` + `user_id` (+ chart/layout ID) | `save-load-rest-api`; `saving_drawings_separately` | `external-service` | observed | Server behavior is host-defined |
| E10 | `IExternalSaveLoadAdapter` exposes list/get/save/remove for charts, chart templates, study templates, drawing templates, and optional separate drawings; chart save returns an ID | `IExternalSaveLoadAdapter` | `external-service` | observed | Method set is large; not all methods mandatory in every product |
| E11 | Autosave is host-implemented: set `auto_save_delay` (seconds), subscribe to `onAutoSaveNeeded`, and call `saveChartToServer`; the library supplies the signal and save call, not a storage backend | `saving_loading` "Save charts automatically"; widget option `auto_save_delay` | `external-service` | observed | Trigger inventory and coalescing details are not documented |
| E12 | Restore-last-chart is explicit: `load_last_chart: true` with the high-level API, or `saved_data`/`load(state)` with the low-level API; `symbol` takes precedence over `load_last_chart` | `saving_loading`; widget option `load_last_chart`; `saved_data` | `external-service` | observed | Conflict/corruption behavior not documented |
| E13 | `saved_data_meta_info` is `{ name, description, uid }`; it is metadata, not content | `SavedStateMetaInfo` | `external-service` | observed | No version field |
| E14 | Customization precedence is: `applyOverrides` > `load` > `saved_data` > `settings_overrides` > `settings_adapter` > `localStorage` > `overrides` > `custom_themes` | `customization-precedence` | `external-service` | observed | Applies to settings/styles, not document content |
| E15 | `ChartTemplateContent` has optional `version`, `chartProperties.paneProperties`, `chartProperties.scalesProperties`, `mainSourceProperties`, and is indexable | `ChartTemplateContent` | `external-service` | observed | Migration policy not documented |
| E16 | Multiple layouts may share a name by default; `confirm_overwrite_if_chart_layout_with_name_exists` is off by default | Featuresets | `external-service` | observed | Save dialog UX not observed |
| E17 | Trading Platform multi-chart layouts group charts; `header_layouttoggle` selects layouts; `support_multicharts` enables sync-related actions | `saving_loading`; Featuresets | `external-service` | observed | Detail of group layout content not public |
| E18 | Watchlists are user settings, support import/export, multiple watchlists, and cross-tab sync (`watchlist_cross_tab_sync`, 29.2+) | `user-settings`; Featuresets | `external-service` | observed | Storage keys not public |
| E19 | Drawings can be saved inside the layout or in a separate storage keyed by layout/chart/symbol; `saveload_separate_drawings_storage` is off by default; migration requires a stored flag and `chart_load_requested` + `saveChartToServer` | `saving_drawings_separately` | `external-service` | observed | Exact `LineToolsAndGroupsState` fields are explicitly black-boxed by the docs |
| E20 | Layout/template content version migration, unknown-field handling, corruption fallback, and cross-device conflict resolution are **not documented** | Absence from the above pages; REA blocked | `analyst-inference` | inferred | This is an evidence gap, not evidence of absence of behavior |
| L1 | Anonymous chart exposes a split **Save** button (`aria-label="Save all charts for all symbols and intervals on your layout"`), a **Manage layouts** menu, **Layout setup**, **Indicator templates**, **Undo/Redo**, and a watchlist; undo/redo are disabled on the fresh chart | `page.html` IDs `header-toolbar-save-load`, `header-toolbar-layouts`, `header-toolbar-study-templates`, `header-toolbar-undo-redo`; `page.png` | `controlled-replay` | observed | DOM/screenshot; no click |
| L2 | The anonymous page shows an **Upgrade** control and an **Alert** control; no login was performed; no save/template operation was completed | `page.png`, `page.txt` | `controlled-replay` | observed | Gating not proven |
| L3 | The public page's Save button is marked interactive in the DOM, but the save path may still be account-gated | `page.html` class `isInteractive`; account context | `controlled-replay` | observed (DOM) / inferred (gating) | No click outcome |
| L4 | The capture contains 365 JS files but no captured save/load schema chunk; `network.json` shows no chart-storage request | `js/` listing; `network.json` | `controlled-replay` | observed | Absence in one capture only |
| B1 | `main_chart` contains `SaveChartService`, `LoadChartService`, `ChartLayoutHost`, `StudyTemplates`, and header IDs; it does not expose the layout schema | Local `grep`; SHA-256 below | `shipped-artifact` | observed | Identity/supplementary only; internal claims unverified |
| B2 | `persistent-logger` opens IndexedDB `"Sessions Logs"` v1 with `session` and `entry` stores and keeps at most 10 sessions; it is logging, **not chart layout** | Local `grep`/`tail`; SHA-256 below | `shipped-artifact` | observed | Module-level naming can mislead; not used as layout evidence |
| B3 | `chart-widget-gui` and `chart-renderer` show no save/load/template/storage identifiers in the focused grep | Local `grep`; SHA-256 below | `shipped-artifact` | observed | Minified; focused patterns only |
| A1 | Atlas chart v2 is rejected (`null`); viewport in a chart document is dropped; exportState has no viewport; malformed drawing points are accepted; unknown drawing type/theme and 500-char symbol are accepted; unknown top-level fields are dropped | Probe `probe.ts` output (§2.5) | `historical-reference` | observed | Current source only |
| A2 | Atlas workspace v2 is rejected (`null`); nested pane version 99 is coerced to v1; duplicate cell IDs are repaired; theme is only length-checked; `chartTypeOptions` is cast raw; `firstBar` is not clamped; workspace has no `createdAt` | Probe `probe2.ts` output (§2.5) | `historical-reference` | observed | Current source only |
| A3 | Atlas persists chart content in two keys (`key` drawings + `key:state` chart document) and workspace content in a third key; chart state, workspace cell, and app theme duplicate fields | Source inspection `src/chart.ts`, `demo/ui/workspace.js`, `demo/ui/ui.js` | `historical-reference` | observed | No runtime probe of precedence |
| A4 | Atlas chart persistence is opt-in after T00.1; `Storage` is synchronous; `getItem` in constructor loaders is not guarded; `setItem` errors are swallowed | `src/chart.ts:716–729`, `839–905` | `historical-reference` | observed | Source only |
| A5 | Atlas undo/redo covers drawings only; study/pane/scale/chart/settings mutations are not pushed to history and do not clear it | `src/chart.ts` `history.run` sites; `addStudy`/`removeStudy`/`setChartType`/`setSettings`; `src/core/drawings.ts` `CommandStack` | `historical-reference` | observed | Source only |
| A6 | Atlas's required T00 C8 test `tests/integration/persistence.test.ts` is absent; related covered tests pass | `ls tests/integration`; targeted vitest run | `historical-reference` | observed | C8 has four explicitly required assertions; browser/storage-failure coverage is a separate T12/verification concern |
| A7 | Atlas workspace restore silently falls back to a new default on malformed/unknown-version JSON, and deleted cell IDs can leave stale per-chart keys that are reused on re-add | `parseWorkspaceState`; `resizeWorkspace`; `storageKeyFor`; `destroyCell` | `historical-reference` | observed | Source only |
| A8 | The drawing-document path and chart-document path validate the same drawing differently: the drawing path drops a bad point/type, while the chart path accepts them | Probe `probe3.ts`; `src/core/drawings.ts:667`; `src/core/document.ts:52` | `historical-reference` | observed | Current source only |

### 2.3 Artifact identity

Local capture bundles:

| Bundle | SHA-256 |
| --- | --- |
| `js/main_chart.567b79df292f502504e5.js` | `7f54fb968e55668d78a81428795507dba1ec60ce97c724ed93e5e12c6eb1bf8b` |
| `js/chart-widget-gui.1704d20e4e7969de2039.js` | `639d67217868dcb348b5ade03ee9335da5f714cdf8c52c55e330eabec89887ce` |
| `js/chart-renderer.76c284d6bf44b2659fc0.js` | `86d7944456dbccbd61fb15ec18b932c06efd8224292f9b64448167eb83979725` |
| `js/persistent-logger.f26fa10687d448448617.js` | `1dfa0ab65aaf3fcbd3c4fdc9bec3a81793437c31c9311cdeb46663c968a60445` |
| `page.html` | `004875d13627cf796f3183e2b89cd5ca94426889da3482814cb4f315e70be940` |
| `page.txt` | `5551154006e7f89c23f0888027fa7348e10dda613fc34423f2d5150bc899fcf9` |
| `page.png` | `52c75f7d61905e8e343bb20919793e9c7ddd4d714f37488a668199363167171d` |
| `network.json` | `5762a10f25012f7e8248cef49a5c9a5557fbd5774f3ee7c3b170eb5831acffdc` |

No REA evidence IDs exist. This is intentional and disclosed; do not cite REA
IDs for T10.

### 2.4 What `persistent-logger` is (and is not)

Local string extraction from
`persistent-logger.f26fa10687d448448617.js` shows:

- `initPersistentLogger()` installs a logger backed by IndexedDB.
- Database name `"Sessions Logs"`, version `1`.
- Object stores: `session` (auto-increment key; `startDate` index) and `entry`
  (auto-increment key; `date` and `session` indexes).
- `_addEntry` keeps at most 10 sessions, deleting the oldest.
- Entries are `{ date, level, message, category }`.

This is diagnostic logging, not chart layout persistence. It is **not**
evidence that reference platform chart layouts are stored in IndexedDB, and it must not
be described as such.

### 2.5 Atlas probes (current tree)

Probe inputs and outputs (temporary bundles outside the repo; no source
changes):

| Probe | Input | Output |
| --- | --- | --- |
| Future chart document | `{version:2, symbol:"NVDA", timeframe:"1D", chartType:"candle"}` | `null` |
| Viewport in chart document | v1 document plus `viewport:{firstBar:10,barSpacing:8,rightOffset:2}` | Parsed document; no `viewport` field |
| Chart export has viewport | `createChartDocument({...})` | `false` |
| Malformed drawing in chart doc | `{id:"d1", type:"trendline", points:["not-a-point"]}` | Accepted; point became a character-indexed object (`{"0":"n",...}`) |
| Malformed drawing in drawing doc | Same bad point plus unknown `type` plus one valid drawing | Bad point and bad type dropped; valid drawing survives |
| Unknown drawing type in chart doc | `type:"not-a-tool"` | Accepted |
| Unknown theme | `theme:"neon"` | Accepted |
| Long symbol | `symbol:"X".repeat(500)` | Accepted (length 500) |
| Unknown top-level fields | `alerts`, `replay`, `future` | Dropped |
| String `createdAt` | `createdAt:"yesterday"` | Replaced with `Date.now()` |
| Duplicate study IDs | Two studies with `id:"same"` | Accepted (both) |
| Unknown study type | `type:"quantum"` | Accepted |
| Unvalidated plots | `plots:{sma:{color:42,width:"wide",bogus:true}}` | Accepted verbatim |
| Dangling pane study ref | `studyIds:["ghost"]` | Reconciled away |
| Future workspace | `{version:2}` | `null` |
| Nested pane version 99 | workspace cell `paneLayout.version:99` | Coerced to `{version:1,...}` |
| Duplicate cell IDs | Two `cell-1` cells | Repaired to `cell-1`, `cell-2` |
| Bad theme in workspace | 39-char string | Accepted |
| Raw `chartTypeOptions` | `{renkoBrickSize:-5,junk:"yes"}` | Accepted verbatim |
| Extreme viewport | `firstBar:1e12, barSpacing:1e12, rightOffset:1e9` | `firstBar:1e12`, `barSpacing:10000`, `rightOffset:1000000` |
| Workspace `createdAt` | Any workspace | Absent |

### 2.6 Public documentation evidence map

| Topic | Page | Fact used |
| --- | --- | --- |
| Layout definition | `saving_loading` | Drawings/indicators/settings; visible range excluded; always latest data |
| Layout save/load UI | `saving_loading`; Featuresets | Header Save/Load; `header_saveload`; `save_shortcut` |
| Chart template | `saving_loading`; Featuresets | Main-series/pane/scale styles; Trading Platform; `chart_template_storage` |
| Indicator template | `saving_loading`; `low-level-api` | Studies/settings except precision; `study_templates`; `createStudyTemplate` |
| Drawing template | `saving_loading`; Featuresets | Per-tool properties; Trading Platform; `drawing_templates` |
| Storage approaches | `saving_loading`; `save-load-adapter`; `low-level-api`; REST | REST, adapter, low-level |
| Adapter contract | `IExternalSaveLoadAdapter`; `ChartData` | List/get/save/remove; `content` string + metadata |
| Autosave | `saving_loading`; Widget options | `auto_save_delay` seconds; `onAutoSaveNeeded`; `saveChartToServer` |
| Restore last | `saving_loading`; Widget options | `load_last_chart`; `saved_data`; symbol precedence |
| Separate drawings | `saving_drawings_separately` | Layout or separate drawing storage; migration flag; tombstone semantics |
| User settings | `user-settings`; Featuresets | Separate from layout; localStorage default; `settings_adapter` |
| Precedence | `customization-precedence` | Host overrides > load > saved_data > settings overrides/adapter/localStorage |
| Multi-chart | `saving_loading`; Featuresets | Trading Platform layout group; `header_layouttoggle`; `support_multicharts` |
| Watchlist | `user-settings`; Featuresets | User setting; import/export; multiple lists; cross-tab sync |
| Template version | `ChartTemplateContent` | Optional `version`; chart/scales/pane properties |
| Metadata | `SavedStateMetaInfo` | `name`, `description`, `uid` |
| Conflict/name policy | Featuresets | Duplicate layout names allowed unless confirm feature on |

### 2.7 Coverage gaps

- No REA verification of save/load service code, layout serialization, migration,
  corruption handling, or autosave triggers.
- No logged-in live save/load/template flow, no Save dialog, no Manage layouts
  menu contents, and no cross-device account.
- No captured layout JSON from either the public chart or the Charting Library.
- No public documentation of layout content schema, unknown-field rules, or
  migration.
- Atlas has no server/cross-device implementation to observe; only localStorage.

---

## 3. Reference platform behavior model

### 3.1 Vocabulary and document kinds

The public contract distinguishes five things that are easy to conflate:

1. **Chart layout** — durable chart content. In Advanced Charts it is one chart;
   in Trading Platform it can be a group of charts. It includes drawings,
   indicators, and chart settings (colors/styles). The visible time range is
   explicitly **not** part of the layout; the library shows the most recent data.
2. **Chart template** — a reusable set of main-series/pane/scale style
   properties. Trading Platform only, gated by `chart_template_storage`.
3. **Indicator template** — applied indicators and their inputs/styles, except
   precision. Gated by `study_templates`.
4. **Drawing template** — one drawing tool's properties. Trading Platform only,
   gated by `drawing_templates`.
5. **User settings** — preferences that survive layout changes: resolution,
   order ticket settings, trading settings, summary row, widget-bar state,
   chart style, watchlist. Stored separately, localStorage by default, or via
   `settings_adapter`.

A layout is therefore not a template, and a template is not a layout. Atlas
currently calls a full chart document a "chart template"; that naming is a
semantic mismatch (§4).

### 3.2 Save/load paths and ownership

The public contract has three storage approaches:

| Approach | What it stores | Who owns UI | Notes |
| --- | --- | --- | --- |
| REST API | Layouts, study templates, drawings, drawing templates | reference platform UI | Predefined endpoints; host implements server |
| API handlers (`save_load_adapter`) | Same, with custom auth/error logic | reference platform UI | Host implements `IExternalSaveLoadAdapter` |
| Low-level API | Layouts and indicator templates | Host UI | `widget.save()` / `widget.load()`; no chart templates |

Key contract facts:

- `ChartData` is `{ content: string, id?, name, symbol, resolution, timestamp }`.
  The host stores `content` as a string alongside searchable metadata. No layout
  schema is published, so the host should treat `content` as opaque and must not
  parse it.
- `IExternalSaveLoadAdapter` separates charts, chart templates, study templates,
  drawing templates, and optional separate drawings. Chart save returns an ID.
- The REST API uses `charts_storage_api_version` (`1.0`/`1.1`), `client_id`, and
  `user_id`; this is a **transport** version, not the layout content version.
- `saved_data` initializes a chart from a saved layout object; `widget.load(state)`
  applies one later. `saved_data_meta_info` is only `{name, description, uid}`.
- `load_last_chart: true` restores the most recent server layout. If `symbol` is
  also set, `symbol` wins and the saved layout's symbol is ignored.
- The Save button is layout-scoped: the live label is "Save all charts for all
  symbols and intervals on your layout." A split menu exposes "Manage layouts."
- Layout names are not unique by default; the confirm-overwrite featureset is
  off. A product that needs unique names must implement that policy itself.

### 3.3 Autosave, explicit save, and restore

reference platform separates the **signal** from the **write**:

1. Set `auto_save_delay` in seconds. It reduces the frequency of
   `onAutoSaveNeeded` calls.
2. Subscribe to `onAutoSaveNeeded`.
3. Call `saveChartToServer` yourself.

The library does not implement a storage backend; the save call reaches the
host adapter or REST API. `saveChartToServer` throws on failure. There is no
documented dirty-state, retry, or save-status contract; the host owns those.

Explicit save and autosave coexist: the header Save button is an explicit save;
autosave is an opt-in host loop on top of the same save call. Restore is also
explicit: `load_last_chart` for the high-level API, or `saved_data`/`load()` for
the low-level API. The public docs do not define a conflict policy between a
pending autosave and an explicit save, nor what happens if the host adapter
fails during autosave.

### 3.4 Templates

| Template | Contents | Availability | Gate | Persistence |
| --- | --- | --- | --- | --- |
| Chart | Main-series, pane, and scale style properties; optional `version` | Trading Platform | `chart_template_storage` | Adapter/REST `getAllChartTemplates`, `getChartTemplateContent`, `saveChartTemplate`, `removeChartTemplate` |
| Indicator | Applied indicators + settings; precision excluded | Advanced Charts + Trading Platform | `study_templates` | Adapter/REST study-template methods; low-level `createStudyTemplate`/`applyStudyTemplate` with `saveSymbol`/`saveInterval` |
| Drawing | One tool's properties (line style, text alignment, etc.) | Trading Platform | `drawing_templates` | Adapter/REST drawing-template methods |
| Layout | Full chart content (drawings/indicators/settings) | Both products | `header_saveload` for UI | Adapter/REST/low-level; visible range excluded |

Default feature states: `chart_template_storage` is off, `study_templates` is
off, `drawing_templates` is on (but Trading Platform only), and
`saveload_separate_drawings_storage` is off. The docs explicitly say chart
templates are not supported by the low-level API; use API handlers instead. They
also state indicator templates omit precision by design because precision
follows the symbol.

### 3.5 User settings and watchlist

User settings are a separate storage scope because they must survive layout
changes. The public list includes resolution, order-ticket defaults, trading
settings, summary row, widget-bar state, chart style, and watchlist. The default
is localStorage; `use_localstorage_for_settings` disables it, and
`settings_adapter` replaces it with `initialSettings`, `setValue`, and
`removeValue`.

`settings_adapter` is not a layout store. It receives key/value settings and is
applied before or alongside layout content according to the documented
precedence:

`applyOverrides` > `load` > `saved_data` > `settings_overrides` >
`settings_adapter` > `localStorage` > `overrides` > `custom_themes`.

Atlas has no equivalent explicit precedence. Its constructor currently applies
host options first, then lets the stored chart document override settings,
studies, chart type, and theme, while `options.paneLayout` is applied after the
stored document and therefore wins for panes. A host that passes branding
settings cannot rely on them surviving a stored document. T10 should define
precedence and a host lock/override mechanism rather than leaving it to
constructor statement order.

Watchlists are user settings, not chart content. The featureset list shows
multiple watchlists, import/export, and cross-tab sync (29.2+). The exact
storage keys are not public.

### 3.6 Multi-chart layouts and workspace

Trading Platform's chart layout is a group of charts; `header_layouttoggle`
selects layouts and `support_multicharts` enables layout-related actions such as
drawing sync. The live Save label confirms the save scope is all charts, symbols,
and intervals in the layout.

Drawing sync is explicitly scoped by `sharingMode` in the separate-drawings
adapter: `NotShared`, `SharedInLayout`, and `GloballyShared`. The host must route
each save to the correct bucket; load requests carry `requestType` and
`requestContext` so the host can return only main-series, symbol-less, or
study-pane drawings. This is the closest public analog to Atlas's workspace sync
flags.

### 3.7 Versioning, validation, migration, corruption, unknown fields

What is public:

- `ChartTemplateContent.version` is an optional number. The host is not told how
  to migrate it.
- `charts_storage_api_version` versions the transport (`1.0`/`1.1`), not the
  layout content.
- Layout content is an opaque string in `ChartData`. The host stores and returns
  it; the library owns interpretation.
- Separate-drawings state objects are explicitly "black boxes" and must not be
  modified outside the library. Deletions are `null` tombstones.
- Separate-drawings migration requires a host-side "saved in combined mode"
  flag, a `chart_load_requested` listener, and a re-save via
  `saveChartToServer`.

What is **not** public and not observed:

- The layout JSON schema and field list.
- Whether unknown fields are preserved or dropped.
- Version migration rules, forward compatibility, and downgrade behavior.
- Corruption fallback, backup, or quarantine behavior.
- Whether a failed load leaves the previous layout, a blank chart, or a partial
  chart.
- Cross-device conflict resolution (last write, version check, merge, or error).

These are unknowns, not "reference platform drops unknown fields" claims. The only
defensible design statement is: reference platform keeps layout content opaque to the
host, so the library can evolve it without a host-visible migration contract.
Atlas exposes its document publicly, so Atlas must own that contract explicitly.

### 3.8 Cross-device behavior

The high-level paths are server-oriented:

- `client_id` groups users/sites; `user_id` identifies a user within the group.
- The REST API lists/saves/loads/deletes layouts and templates by those IDs.
- `load_last_chart` restores the most recent saved layout on startup.
- User settings can use `settings_adapter` with server storage.
- Drawings can be stored separately and globally per symbol, so the same symbol's
  drawings appear across layouts.
- Watchlists support cross-tab sync; chart-layout cross-tab behavior is not
  documented.

The docs recommend a server over localStorage because of localStorage size
limits, and the demo storage is explicitly unstable. No public doc defines
offline queueing, conflict resolution, or revision tokens.

### 3.9 Undo/redo

The public API exposes `undo`/`redo` and an undo/redo state subscription, and
`removeEntity` accepts `disableUndo`. Prior verified dossiers record a
chart-wide history host and toolbar undo text (T00), and chart-wide (not
per-drawing) history with transaction/macro support (T08). Those are inherited
observations, not re-verified in this round; the public docs themselves do not
specify the full undo scope.

What is not public: whether undo history is persisted across reload. The
reasonable inference (not observation) is that history is session state; a
layout document contains content, not the command stack. Atlas should not persist
undo history.

### 3.10 Persistence matrix: what persists

Legend: **reference** = reference platform public behavior; **Atlas now** = current Atlas
behavior at `d3d6b0f`; **Target** = proposed T10 contract.

| Field | reference | Atlas now: single chart | Atlas now: workspace cell | Atlas now: persisted where | Target |
| --- | --- | --- | --- | --- | --- |
| Symbol | Yes (layout metadata/content; `symbol` option can override on restore) | `exportState` yes | Yes | Chart state + workspace | Chart document |
| Timeframe/resolution | Yes | Yes | Yes | Chart state + workspace | Chart document |
| Chart type | Yes | Yes | Yes | Chart state + workspace | Chart document |
| Chart-type options | Yes (series properties) | Yes (inside settings) | Yes (separate field) | Chart state + workspace | Chart document |
| Scale mode | Yes (scales settings) | Yes (`settings.scales.mode`) | Yes (`scaleMode`) | Chart state + workspace | Chart document |
| Panes/order/heights/collapse/scales | Yes | Yes (`paneLayout`) | Yes | Chart state + workspace | Chart document |
| Studies/indicators | Yes | Yes | Yes | Chart state + workspace | Chart document |
| Drawings | Yes (default in layout; optional separate) | Yes (`exportState`) | **No** | Drawing key **and** chart state (duplicate) | Chart document or coordinated separate store |
| Compare overlays | Likely yes (compare is an indicator) | Yes | Yes | Chart state + workspace | Chart document |
| Chart settings/colors | Yes | Yes | Yes | Chart state + workspace | Chart document |
| Theme | Chart style yes; app theme is a user setting | Yes (`theme` string) | Yes | Chart state + workspace + `meridian:theme` | One named theme field + user preference |
| Viewport (visible range) | **No** (explicitly excluded) | **No** (`exportState` drops it) | Yes | Workspace only | Optional session state, explicit opt-in |
| Replay cursor | Not documented; likely no | **No** | **No** | Nowhere | Optional session state, explicit opt-in; T06 owns contract |
| Alerts | Not documented as layout content | **No** (provider cache only) | **No** | Alert provider | Host alert provider (T11); never chart doc |
| Active cell | Not documented | n/a | Yes | Workspace | Workspace |
| Layout/tracks/sync flags | Multi-chart layout has layout grouping/sync toggles | n/a | Yes | Workspace | Workspace |
| `legendCollapsed` | User/UI state | No | Yes | Workspace | Workspace/session |
| Watchlist | User setting, separate | No | No | Nowhere | Host user settings (not T10) |
| Selected drawing/active tool | Not documented | No | No | Nowhere | Session only |
| Undo/redo stack | Session | No | No | Nowhere | Session only |
| Panel/toolbar position | User setting/localStorage | No | No | `meridian:workspace:panel`, `meridian:drawing-toolbar-position:v1` | User settings adapter |
| Study outputs | Recomputed | No | No | Nowhere | Never persisted |

**Minimal durable chart document.** Required to reconstruct a chart:

- document kind + version,
- symbol, timeframe, chart type,
- settings (or a normalized diff against defaults),
- studies (including hidden/visible, pane/scale ownership),
- pane layout,
- drawings (embedded, or a reference to a separately committed drawing store),
- compare overlays.

Optional, product-decided:

- theme name,
- viewport (session; reference platform explicitly excludes it from layout),
- replay cursor/speed (session; never `playing`),
- `legendCollapsed`, selection, active tool,
- name/createdAt/updatedAt/revision.

Never in the chart document: bars/feed data, computed study outputs, alert
definitions/history, undo stack, hover/crosshair, market status, feed
capabilities (derive on load), credentials.

**Minimal workspace document.** Required: layout ID, ordered cell IDs, each
cell's chart document (or reference), active cell ID. Optional: splitter tracks,
sync flags, per-cell viewport/replay, panel/session state. A workspace document
must not duplicate chart content in a second shape; each cell references one
chart document.

### 3.11 Schema and version model (proposed)

Use one explicit envelope per document kind. The host adapter stores/returns the
envelope; the chart package validates and migrates it.

```text
DocumentEnvelope<T> {
  schema:
    | "atlas.chart"
    | "atlas.workspace"
    | "atlas.drawings"
    | "atlas.chart-style"
    | "atlas.study-template"
    | "atlas.drawing-template"
    | "atlas.user";
  version: number;              // content schema version, integer
  revision: number;             // monotonic per document, for conflict detection
  updatedAt: number;            // epoch ms
  producer?: { app: string; api: string };
  content: T;
  extensions?: Record<string, unknown>; // unknown same-major fields preserved
}
```

Rules:

1. **Kind discriminator is mandatory.** A version number alone cannot distinguish
   a chart document from a workspace or drawing document.
2. **Version is per document kind.** Chart, workspace, drawings, and user
   settings version independently. Do not reuse one number across kinds.
3. **Transport version is separate.** Adapter protocol version (if any) is not
   the document version; reference platform's `charts_storage_api_version` is the model.
4. **Same-major compatibility.** Adding optional fields is backward-compatible;
   removing, renaming, or changing semantics requires a major bump. Readers
   preserve unknown fields under `extensions` (or per-section extension bags)
   and never silently discard them on a successful read/write cycle.
5. **Future major is not silently downgraded.** Quarantine the raw payload, load
   the last-known-good backup or defaults, surface a typed warning, and do not
   overwrite the future document until the user chooses.
6. **Revision is optimistic concurrency.** A save carries `baseRevision`; the
   adapter returns `saved` or `conflict`. The package does not auto-merge chart
   content; the host resolves (keep local, keep remote, duplicate).
7. **Canonical serialization for tests.** Stable key order and no ambient
   timestamps inside content; `updatedAt` lives in the envelope so round-trip
   byte comparisons are possible.
8. **Metadata mirrors the layout manager.** `id`, `name`, `symbol`, `timeframe`,
   `createdAt`, `updatedAt` are envelope/metadata fields, not duplicated inside
   content. This follows `ChartData`'s content-plus-metadata split.
9. **No ambient state.** Do not persist `Date.now()` inside content on read; a
   malformed/missing timestamp must not silently replace the document's
   identity.
10. **Template vs layout kinds are distinct.** A style template is
    `atlas.chart-style`; an indicator template is `atlas.study-template`; a
    drawing template is `atlas.drawing-template`; none is an `atlas.chart`.

Concrete content sketches:

```text
ChartDocumentV2.content {
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  theme?: string;
  settings: ChartSettings;
  studies: StudyInstance[];
  panes: PaneLayoutState;
  drawings?: Drawing[];              // or drawingsRef + drawingRevision
  compare: CompareDocument[];
  session?: {
    viewport?: { firstBar; barSpacing; rightOffset; from?; to? };
    replay?: { cursor: number; speed?: number };  // never `playing`
    legendCollapsed?: boolean;
  };
}

WorkspaceDocumentV2.content {
  layout: WorkspaceLayoutId;
  activeCellId: string;
  cells: Array<{ id: string; chart: ChartDocumentV2 }>;
  sync?: WorkspaceSyncFlags;
  tracks?: WorkspaceTracks;
}
```

`session` is optional and product-gated; `drawings` is embedded in v2 by
default so a single write is atomic. If a host needs per-symbol/global drawings,
the coordinator stores a separate drawing document and both documents share a
`drawingRevision` or manifest revision; the chart document then carries a
reference instead of a duplicate drawing array.

### 3.12 Migration matrix

Current Atlas behavior in the "Now" column; target behavior in "Required".

| Source | Now | Required |
| --- | --- | --- |
| Chart v0 `{version: 0 or undefined, byKey}` | Migrates to `ChartDocumentV1` with symbol default `NVDA`, timeframe `1D`, chart type `candle`; drawings from `byKey`; all else default; no report | Migrate to v2 with a report; preserve valid symbol/timeframe/chartType/theme; keep drawings; if identity invalid, repair with report |
| Chart v1 | Accepted; settings normalized; drawings weakly validated; unknown fields dropped; no viewport/replay/kind | Stepwise v1→v2; strict drawing validation; preserve extensions; add kind/version/revision; report repairs/drops |
| Chart v2 | **Rejected (`null`)** | Accepted current |
| Chart v3+ | Rejected (`null`); next save overwrites with defaults | Quarantine + backup/default load; never overwrite until user acts |
| Drawing v1 | Accepted; upgraded to v2 on output | Keep; add report and item-level salvage |
| Drawing v2 | Accepted | Keep |
| Drawing v0 / `{byKey}` without version | Rejected | Accept if `byKey` shape is valid; migrate with report |
| Drawing document under chart state key | Ignored by `_loadStoredState`; chart defaults | Detect by shape, reroute/migrate, report |
| Chart document under drawing key | Rejected by `parseDrawingDocument`; drawings lost | Detect chart shape, migrate chart doc, move drawings, report |
| Workspace v1 | Accepted; nested pane version ignored; theme only length-checked; duplicate IDs repaired; unknown layout falls back to 1x1 and truncates cells | Stepwise v1→v2; validate every field; unknown layout → keep raw + report, do not truncate silently; attach chart docs by stable cell ID |
| Workspace v2 | **Rejected (`null`)** | Accepted current |
| Workspace v3+ | Rejected (`null`); rewritten on next save | Quarantine + backup/default; never overwrite |
| Pane layout v1 | Accepted in chart docs; workspace parser ignores version | One validator; invalid version → repair with report or quarantine, not silent coercion |
| Pane layout v2+ | Chart parser resets to empty; workspace parser coerces | Explicit migration or quarantine + report |
| Settings (no version) | Normalized every parse; unknown fields dropped | Normalize with report; preserve unknown extension keys |
| Legacy separate-pane volume study | Workspace migrates to main band; chart doc path does not | Apply the same migration in the shared study validator; report |
| Duplicate study IDs | Accepted in both chart and workspace docs | Repair/regenerate + report; never leave duplicate IDs |
| Unknown study type | Accepted; renderer may skip | Keep as unknown with warning, or drop with report; never crash |
| Unknown theme | Chart accepts string but chart loader ignores unknown; workspace accepts any ≤40 chars | Map to default theme + warning; do not store unusable theme |
| Invalid chart type | Chart doc rejects whole document; workspace repairs to default | Repair to default + report if identity fields otherwise valid; reject only if unrecoverable |
| Missing required identity | Chart doc `null`; workspace defaults | Reject whole document with typed error; preserve raw/backup |
| Future/unknown fields | Dropped | Preserve in `extensions`; round-trip within same major |

### 3.13 Persistence ownership (proposed)

| Area | Source of truth | Writes | Reads | Current Atlas | Target |
| --- | --- | --- | --- | --- | --- |
| Chart content (symbol/timeframe/type/theme/settings/studies/panes/compare) | Chart instance | Chart persistence coordinator | Chart instance on restore | Chart state + workspace cell duplicate | One chart document; workspace references it |
| Drawings | Chart instance, keyed by symbol+timeframe | Chart instance | Chart instance | Drawing key + duplicated inside chart state | Embedded in chart doc, or separate store committed with a manifest revision |
| Viewport | Chart instance/session | Coordinator on gesture end | Coordinator after bars load | Workspace only; standalone chart loses it | Optional session field, explicit `includeViewport` |
| Replay | Chart instance/session; T06 contract | Coordinator on seek/stop | Coordinator after bars load | Never | Optional session field; never persist `playing` |
| Alerts | Host `AlertProvider` | Provider | Provider | Provider | Provider; chart only renders cache |
| Workspace composition (layout/cells/active/tracks/sync) | Workspace shell | Workspace coordinator | Workspace shell | Workspace key | Workspace document; one authority |
| User settings (theme scope, panel, toolbar, watchlist) | Host/user | Host adapter | Host adapter | Scattered demo keys | `atlas.user` document via same adapter; not chart content |
| Undo/redo | Chart memory | Never persisted | Never restored | Drawing-only memory | Session only; clear on document load |
| Bars/feed | Feed | Never persisted | Feed reload | Not persisted | Not persisted |
| Study outputs | Recomputed | Never persisted | Recomputed | Not persisted | Not persisted |
| Templates | Host/T11 product | Host adapter | Host adapter | Full chart doc misnamed "template" | Style/study/drawing templates as distinct kinds; layout export separate |

**One authority does not mean one blob.** reference platform itself has one adapter
interface but several scopes (layout, study template, drawing template, separate
drawings, user settings). Atlas should copy that shape: one coordinator/adapter
contract, multiple explicitly typed document kinds, and no field owned by two
kinds. If drawings are stored separately, the coordinator must commit the chart
document and drawing document with a shared revision or a manifest so a crash
cannot leave them inconsistent.

### 3.14 Failure and recovery behavior (proposed)

| Failure | Current Atlas | Required |
| --- | --- | --- |
| Storage getter throws (private mode/security) | Constructor guards only `window.localStorage` acquisition; `getItem` in `_loadStoredState`/`_loadStoredDrawings` is unguarded and can throw during construction | Typed `storage-unavailable` result; load defaults; emit persistence event; no constructor throw |
| `setItem` quota/security failure | Silently swallowed in chart and workspace; no UI signal, so work can be lost | Surface `save-failed` with reason; keep dirty state; retry/manual save; never claim saved |
| Malformed JSON | Chart: silent defaults; workspace: silent new default; next save overwrites corrupt bytes | Quarantine raw payload, load backup, then defaults; emit typed report; never overwrite quarantine until user clears |
| Partial document | Repairs silently; some fields dropped | Field-level repair report; preserve raw; load repaired doc; list dropped/unknown counts |
| Unknown major version | `null` → defaults → overwrite | Read-only/quarantine; backup/default load; do not overwrite without explicit user action |
| Unknown fields within same major | Dropped | Preserve under extensions; round-trip |
| Malformed drawing in chart doc | Accepted by weak `isDrawing`; can produce invalid points | Item-level rejection with report; valid siblings survive; never accept non-finite/non-point anchors |
| Malformed drawing in drawing doc | Individual drawings filtered; root invalid → all lost | Same item-level validator; report; salvage valid buckets |
| Dangling study/pane/scale refs | Pane reconcile drops/repairs silently | Repair + report; preserve unknown study entries |
| Duplicate IDs | Chart accepts; workspace repairs | Repair/regenerate + report; stable references |
| Feed load failure after import | Import mutates state and returns `true`; async failure leaves a half-applied chart | Two-phase import: validate → apply transaction → async load; on failure roll back to pre-import snapshot byte-for-byte |
| Deleted cell re-added | Old per-cell key still exists; chart state can override new cell settings/studies/chartType/theme | Delete/retire cell keys on removal; never reuse cell IDs; or version cell keys |
| Two charts share a key | Both write same buckets/state; last writer wins | Reject empty/duplicate keys; require stable instance IDs; collision detection |
| Cross-tab writes | No `storage` listener; last writer wins | Revision/manifest; `storage` event handling; conflict event |
| Cross-device writes | Not supported | Adapter revision/ETag/409; host conflict UI; no silent last-write-wins |
| Destroy flush failure | Swallowed | Report; best-effort retry; dirty state remains for next session if host keeps it |

**Backup/quarantine design for local storage.** Web Storage has no atomic
multi-key transaction. Use a manifest:

1. Serialize the next document to a unique blob key.
2. Write/verify the blob.
3. Atomically replace the small manifest key with
   `{ currentKey, backupKey, revision, updatedAt }`.
4. Keep the previous current as backup (1–3 generations).
5. On load: read manifest → current blob → validate; on failure try backup;
   then defaults. Move the failed bytes to a quarantine key with the error and
   version, and never overwrite them until the user clears storage.
6. On save failure before the manifest switch, the old manifest still points to
   the last good document. No partial state is visible.

For a server adapter, the same envelope plus `baseRevision` gives optimistic
concurrency. The package should expose a typed conflict; it should not merge.

### 3.15 Autosave vs explicit save (proposed)

| Concern | reference platform | Atlas now | Target |
| --- | --- | --- | --- |
| Explicit save | Header Save / `saveChartToServer`; can throw | No save API; demo template download only | `save(): Promise<SaveResult>`; host UI; typed result |
| Autosave | Opt-in; `auto_save_delay` + `onAutoSaveNeeded` + host save | Chart 200 ms debounce; workspace 260 ms; always on | Opt-in auto-save with configurable delay; same coordinator |
| Dirty state | Host-owned; not documented | None | `dirty`, `saving`, `saved`, `error`, `lastSavedAt`; event |
| Coalescing | Host sets delay | Per mutation; viewport/pan writes repeatedly | Coalesce per gesture; flush on pointerup/settings apply/save |
| Flush boundaries | Host choice | `destroy` and `beforeunload`; chart timer canceled on destroy | `pagehide` + `visibilitychange` + `destroy`; destroy flush returns result |
| Save failure UX | Host adapter decides | Silent | Typed error + retry + persistent banner in demo |
| Save scope | All charts/symbols/intervals in layout | One chart or one workspace cell | Workspace root or chart root, explicit |
| Save naming | Name, duplicate names allowed by default | No name | `name` metadata; duplicate policy host/T11 |

### 3.16 Instance keys (proposed)

Current Atlas keys are string-derived from `persistence.key` and demo cell IDs:

```text
chart key        = <key>                 // DrawingDocument
chart state key  = <key>:state           // ChartDocument
workspace key    = meridian:workspace:v1
```

Problems:

- `key` may be empty; two charts can share it; no validation.
- `cell-N` is positional and reused after layout shrink/grow; stale keys
  resurrect old settings/studies/chartType/theme.
- The first cell has a special unsuffixed key; renaming/migrating cell-1 breaks
  the association.
- The key does not encode document kind or version; a future format change
  cannot coexist with old clients.
- Drawings and state are separate keys, so they can diverge.

Target:

- Stable, opaque `workspaceId`, `chartId` (UUID or monotonic ID) assigned once;
  never reused.
- Adapter key derivation: `atlas:<kind>:v<major>:<scope>:<id>`; include a
  workspace/chart scope and document kind.
- Local adapter additionally uses a manifest per workspace; individual blob keys
  are implementation detail.
- Reject empty keys, duplicate keys, and keys over a bounded length; surface a
  typed error at construction/mount.
- Legacy `cell-N` mapping is a one-time migration table; after migration, the
  old keys are retired, not reused.

---

## 4. Atlas gap map

### 4.1 Current storage topology

```text
localStorage (demo + chart package)
├── meridian:workspace:v1                     WorkspaceState v1
│     layout, cells[config/viewport/pane/settings], activeCellId,
│     sync flags, tracks
├── meridian:workspace:panel                  "0" | "1" (demo UI)
├── meridian:theme                            theme name (demo user setting)
├── meridian:drawing-toolbar-position:v1      { left, top } (demo UI)
├── meridian:drawings:v1                      DrawingDocument v2 (cell-1)
├── meridian:drawings:v1:cell-N               DrawingDocument v2 (cell N)
└── meridian:drawings:v1[:cell-N]:state       ChartDocument v1 (cell N)
```

Facts:

- **Three document shapes**: `ChartDocumentV1`, `DrawingDocument` v2,
  `WorkspaceState` v1 (plus nested `PaneLayoutState` v1).
- **Six key families** in the demo (workspace, panel, theme, toolbar, drawings,
  chart state), with no single coordinator.
- **Duplicate authority**: chart fields live in both the workspace cell and the
  chart state document; drawings live in the drawing key and are also embedded
  in the chart state document. The chart state document's drawings are ignored
  on load but are still written, so they can be stale duplicates.
- **Workspace has no drawings, replay, or alerts**; a workspace-only backup or
  transfer loses drawings.
- **Theme is triple-owned**: `meridian:theme` (app), `cell.theme` (workspace),
  `document.theme` (chart state). The constructor lets stored chart state win
  over the workspace cell for theme/settings/studies/chartType, while the
  workspace wins for pane layout because `options.paneLayout` is applied after
  `_loadStoredState`.
- **No transaction across keys**: workspace save, chart state save, and drawing
  save are separate writes. A crash can leave them divergent.

### 4.2 Current document shapes

`ChartDocumentV1` (`src/core/document.ts:21`):

```text
{
  version: 1,
  symbol, timeframe, chartType, theme,
  studies: StudyInstance[],
  drawings: Record<key, Drawing[]>,
  compare: CompareDocument[],
  settings: ChartSettings,
  paneLayout: PaneLayoutState | null,
  createdAt: number
}
```

It has **no** `kind`, `updatedAt`, `revision`, `viewport`, `replay`, `alerts`,
or `legendCollapsed`.

`WorkspaceState` (`src/core/workspace.ts:104`):

```text
{
  version: 1,
  layout, cells: WorkspaceCellState[], activeCellId,
  sync: WorkspaceSyncFlags, tracks: { columns, rows }
}
```

`WorkspaceCellState` has symbol, timeframe, chartType, theme, scaleMode,
chartTypeOptions, studyInstances, compare, settings, viewport, paneLayout,
legendCollapsed. It has **no** drawings, replay, alerts, or timestamps.

`DrawingDocument` (`src/core/drawings.ts:582`): `{ version: 2, byKey }`; parser
accepts v1/v2 and silently upgrades v1 output.

### 4.3 Gap table

| File/function | Current behavior | Required change | Test |
| --- | --- | --- | --- |
| `src/core/document.ts` `ChartDocumentV1` | Version 1 only; no kind/revision/updatedAt; no viewport/replay/alerts | Add envelope/kind/version/revision; define session fields explicitly | Schema fixture; v1→v2 round-trip |
| `src/core/document.ts` `createChartDocument` | Defaults missing fields; shallow-copies study plots; writes `createdAt: Date.now()` on every export | Pure, deterministic builder; deep clone; no ambient time in content; preserve extensions | Determinism; deep-copy mutation test |
| `src/core/document.ts` `serializeChartDocument` | Plain `JSON.stringify`; no canonical order/envelope | Canonical serialize with document kind/version/revision | Byte-stable round-trip |
| `src/core/document.ts` `isDrawing` | Checks only `id` string, `type` string, `points` array | Reuse the strong drawing validator; reject non-finite anchors, unknown tools, bad point counts, non-object points | Malformed point/type/count matrix |
| `src/core/document.ts` `parseDrawingBucket` | Maps weak `isDrawing`; spreads arbitrary point values | Item-level validation; report rejected items; preserve valid siblings | Partial bucket salvage |
| `src/core/document.ts` `parseStudy` | Accepts any `type`; filters inputs; casts `plots`; allows duplicate IDs | Validate type against registry (or mark unknown), normalize config, unique IDs, validate plots | Unknown type, duplicate ID, bad plots |
| `src/core/document.ts` `parseChartDocument` | v1 exact; v0 byKey; unknown version → `null`; symbol/theme unbounded; invalid chart type rejects all; unknown fields dropped | Migration registry; strict-but-repairing validation; report; preserve extensions; quarantine future | v0/v1/v2/future/corrupt matrix |
| `src/core/document.ts` `parseChartDocument` (viewport/replay) | Drops any `viewport`/`replay` field | Add optional session contract with clamping and explicit opt-in | Viewport/replay round-trip and clamp |
| `src/core/workspace.ts` `WorkspaceState` | Version 1 only; no revision/updatedAt; no drawings/replay/alerts | Add envelope/version; define cell/chart reference; session fields | Workspace v1→v2 |
| `src/core/workspace.ts` `serializeWorkspaceState` | Plain JSON; timeframe normalized; no envelope | Canonical envelope with revision; no duplicate chart fields | Byte-stable round-trip |
| `src/core/workspace.ts` `parseCell` | Theme only length-checked; `chartTypeOptions` raw cast; pane layout parsed inline and version ignored; no referential validation | Shared validators; enum/number/string limits; pane version check; referential integrity; report | Hostile cell matrix |
| `src/core/workspace.ts` `parseViewport` | `firstBar` unbounded; spacing/offset clamped to extreme values | Clamp against data at apply time; reject non-finite; report out-of-range | Extreme/stale viewport |
| `src/core/workspace.ts` `parseWorkspaceState` | Unknown version → `null`; unknown layout → 1x1 truncation; silent repair; no backup/quarantine | Migration registry; backup/quarantine; report; never silently truncate cells | Unknown version/layout; partial file |
| `src/core/workspace.ts` `createWorkspaceState` / `resizeWorkspace` | Positional `cell-N` IDs reused; removed cell keys not retired | Stable IDs; retire keys; migration map | Remove/re-add cell; key collision |
| `src/core/workspace.ts` `updateWorkspaceCell` | Shallow merge; no validation | Typed patch validation or internal-only use | Invalid patch |
| `src/chart.ts` `persistence` option | `Storage` only; empty key accepted; synchronous | Async adapter; stable instance ID; key validation; conflict/revision | Adapter contract; duplicate key |
| `src/chart.ts` constructor persistence | Guards localStorage acquisition, but `getItem` in loaders is unguarded | Wrap all storage reads; typed unavailable/degraded state | Throwing storage getter |
| `src/chart.ts` `_loadStoredState` | Applies stored settings/studies/chartType/theme over host/workspace options; no report | Explicit precedence (`host > document > user > defaults` or restore policy); report repairs | Host override precedence |
| `src/chart.ts` `_loadStoredDrawings` | Reads drawing key; replaces all buckets; no migration from chart doc/state | One document load; detect legacy shapes; report; merge only by explicit rule | Legacy drawing/state keys |
| `src/chart.ts` `_persistStateSoon/_persistStateNow` | 200 ms debounce; `setItem` errors swallowed; no dirty/error state | Coordinator save; typed failure; dirty/saving/saved; retry | Quota/security failure |
| `src/chart.ts` `_persistDrawings` | Writes drawing key then schedules state (which embeds drawings) | One write per transaction; no duplicate drawings | Write-count test |
| `src/chart.ts` `exportState` | No viewport/replay; includes drawings; no envelope | Same document as persistence; session opt-in; kind/version | Export/persist equivalence |
| `src/chart.ts` `importState` | Parses weakly; mutates before async load; no rollback/report; returns `true` on feed failure | Two-phase validate/apply; snapshot rollback; typed report; atomic failure | Corrupt/partial/feed-failure import |
| `src/chart.ts` `importState` (history) | Clears history after mutation | Clear only on successful commit; restore on rollback | History after failed import |
| `src/chart.ts` `setViewport` | No persistence call | Coordinator session save on gesture end if enabled | Viewport persistence |
| `src/chart.ts` `startReplay`/`seekReplay` | No persistence | Optional session save; never `playing` | Replay restore/clamp |
| `src/chart.ts` `addStudy/updateStudy/removeStudy/setChartType/setScaleMode/setSettings` | Persist but do not enter history; do not clear history | Chart-wide transactions or explicit exclusion + history clear; one save per transaction | Undo ordering after non-drawing mutation |
| `src/chart.ts` `undo/redo` | Drawing commands only; clears selection | Transaction-aware history; restore selection; explicit documented scope | Cross-mutation undo matrix |
| `src/core/drawings.ts` `CommandStack` | Push/pop only; no transactions, labels, merge, bounds | Transaction/macro API, merge keys/windows, bounded stack; persist on commit | Gesture = one transaction |
| `src/core/drawings.ts` `parseDrawingDocument` | v1/v2 accepted; individual items filtered; no count/size/id limits | Shared validator with limits; item report; duplicate ID handling | Hostile drawing doc |
| `src/core/pane-layout.ts` `parsePaneLayout` | v1 only; invalid resets; caps panes 100/scales 32 | Versioned migration; report; keep compatible unknown fields | Pane v1/v2/future |
| `src/core/workspace.ts` inline pane parser | Ignores `version`; coerces panes | Delete duplicate parser; call shared parser | Cross-parser equivalence |
| `demo/ui/workspace.js` `storageKeyFor` | `cell-N` positional keys; first cell special | Stable IDs; manifest/coordinator | Cell remove/re-add |
| `demo/ui/workspace.js` `captureState/saveNow` | Duplicates chart fields; no drawings; silent quota | One workspace doc referencing chart docs; typed save status | Workspace round-trip + drawings |
| `demo/ui/workspace.js` `handleChartEvent` | Saves on every event; viewport/pan writes repeatedly | Coalesce per gesture/transaction; flush boundaries | Save count per gesture |
| `demo/ui/workspace.js` `reset` | Removes workspace + drawing/state prefix; leaves theme/panel/toolbar | Coordinator clears all docs or only selected scopes; explicit reset options | Reset scope test |
| `demo/ui/ui.js` `saveTemplate/loadTemplate` | Downloads full `ChartDocumentV1` as "chart template" | Rename to layout export; separate style/study/drawing templates; envelope | Template kind tests |
| `demo/ui/ui.js` theme | Global `meridian:theme` plus per-cell/doc theme; import sets all charts | Define one theme authority/precedence; host lock option | Theme precedence matrix |
| `tests/integration/persistence.test.ts` | **Missing** (required by T00 C8) | Add C8: no-I/O, key isolation, atomic import, lossless round-trip | C8 |
| `tests/integration/workspace-persistence.test.ts` | Writes a `ChartDocument` to a drawing key; only parses pure functions | Use real chart persistence path; assert actual keys and precedence | Real-storage integration |

### 4.4 Highest-risk deltas

1. **Split authority is the root cause.** Workspace and chart state both own
   settings/studies/chartType/theme; the chart constructor's load order lets the
   chart state override the workspace cell for some fields and the workspace
   override for pane layout. Any cross-device/legacy import sees different
   results depending on which keys happen to exist.
2. **Drawings are duplicated and inconsistently validated.** The chart document
   path accepts malformed points that the drawing document path rejects. A
   template import can therefore create drawings that the next reload cannot
   render, while a direct drawing import rejects them.
3. **Corruption is destructive.** Unknown versions/JSON return `null`, then the
   next autosave overwrites the only copy. There is no backup, quarantine, or
   warning. This violates the F7 "no blank chart" requirement.
4. **Future versions are unreadable by old clients and old clients overwrite
   them.** A forward-compatible minor field is dropped; a future major is
   rejected and destroyed on next save.
5. **Viewport/replay are not in the chart document.** Standalone charts lose
   the viewport on reload; replay is never persisted. The workspace persists
   viewport only, via a separate key, with retry logic and no transaction with
   chart content.
6. **Undo is drawing-only but not scoped.** Adding a study, changing chart type,
   or changing settings does not clear history. A later undo can reverse an
   older drawing command out of order, while the newer mutation remains.
7. **Storage failures are silent.** Quota/security failures look successful;
   users lose work without a signal. Unguarded `getItem` can throw during
   construction.
8. **No stable identity.** Positional cell IDs reuse stale keys; empty or
   duplicate `persistence.key` values collide.
9. **No cross-device or cross-tab contract.** Synchronous `Storage` cannot
   support a server adapter; no revision/conflict handling.
10. **Terminology is wrong.** The demo's "chart template" is a full layout; reference's
    chart template is a style subset. This will confuse consumers and tests.

### 4.5 What already works

- T00.1 made persistence opt-in and added a deprecated `storageKey` alias; two
  charts can use distinct keys.
- Drawing document v1→v2 migration exists and is tested.
- Chart document v0 drawing-only migration exists and is tested.
- Workspace parser repairs partial cells, duplicate IDs, invalid sync flags,
  track weights, and legacy separate-pane volume.
- Pane order/height/collapse/scales round-trip through both chart and workspace
  documents; no-scale is preserved.
- Settings normalization is a single path and is covered by tests.
- Workspace viewport restore retries until bars/layout are available and
  reapplies once after resize.
- Targeted persistence-related tests pass (§7).

---

## 5. Test plan

### 5.1 Fixtures

Create deterministic fixtures (checked in under `tests/fixtures/persistence/`)
for:

- minimal chart v1/v2, full chart v2 with panes/studies/drawings/compare,
- chart v0 drawing-only, chart v1 legacy, chart v2 current,
- drawing v1/v2, drawing v0 `{byKey}`,
- workspace v1/v2 with 1, 4, 9 cells, flexible 3x3,
- malformed/truncated/partial/unknown-version/unknown-field variants,
- hostile strings (`__proto__`, `constructor`, long unicode, HTML/script),
- viewport/replay boundary fixtures.

Fixtures must be small, human-readable JSON. No production user data.

### 5.2 Unit tests

| ID | Test | Assertion |
| --- | --- | --- |
| T10-U1 | Chart v2 round-trip | Byte-stable canonical output; every field preserved |
| T10-U2 | Chart v1→v2 migration | Report lists migrated fields; no data loss; idempotent |
| T10-U3 | Chart v0→v2 | Drawings preserved; defaults documented; report |
| T10-U4 | Chart v3 rejection | Typed future-version error; no mutation; no overwrite |
| T10-U5 | Unknown fields | Preserved under `extensions`; round-trip |
| T10-U6 | Malformed drawing | Item rejected; valid siblings survive; report path |
| T10-U7 | Unknown drawing type | Rejected or marked unknown with warning; no crash |
| T10-U8 | Duplicate study IDs | Repaired/regenerated; references updated |
| T10-U9 | Unknown study type | Preserved-with-warning or dropped-with-report; no crash |
| T10-U10 | Pane/scale referential integrity | Dangling refs repaired; report |
| T10-U11 | Workspace v1→v2 | Layout/cells/active/tracks/sync preserved; report |
| T10-U12 | Workspace unknown layout | No silent truncation; raw preserved; report |
| T10-U13 | Theme/type/option validation | Invalid enums repaired; raw options not cast |
| T10-U14 | Viewport clamp | First bar/spacing/offset within bounds; stale data no crash |
| T10-U15 | Replay clamp | Cursor 0..len-1; `playing` never restored |
| T10-U16 | Command transaction | Gesture/group/style = one history entry; one save |
| T10-U17 | Non-drawing mutation | Either undoable or explicitly excluded; history ordering correct |
| T10-U18 | Import report | Counts migrated/repaired/dropped/unknown; stable schema |

### 5.3 Integration tests

| ID | Test | Assertion |
| --- | --- | --- |
| T10-I1 | Chart storage round-trip | Chart restores symbol/timeframe/type/settings/studies/panes/compare/drawings |
| T10-I2 | Workspace storage round-trip | Layout/cells/active/tracks/sync/viewport/pane/legend restore |
| T10-I3 | Workspace + chart docs together | Workspace references chart docs; no duplicate authority; precedence documented |
| T10-I4 | Corrupt JSON | Backup/default load; raw quarantined; no overwrite; typed event |
| T10-I5 | Partial document | Field repairs + report; chart still usable |
| T10-I6 | Unknown major | Read-only/default load; no overwrite |
| T10-I7 | Storage getter throws | Constructor survives; degraded state; no storage writes |
| T10-I8 | `setItem` quota/security throws | Save fails visibly; dirty state remains; retry works |
| T10-I9 | Import atomicity | Malformed/unsupported import leaves chart byte-identical |
| T10-I10 | Async feed failure after import | Roll back to pre-import document; no partial state |
| T10-I11 | Duplicate/empty instance key | Rejected with typed error; no collision |
| T10-I12 | Deleted cell re-add | No stale settings/studies/theme resurrection |
| T10-I13 | Two charts same page | Independent keys/state; no cross-talk |
| T10-I14 | Reset scope | Only selected documents cleared; user settings policy explicit |
| T10-I15 | Viewport persistence | Standalone chart restores viewport when enabled; disabled = latest view |
| T10-I16 | Replay persistence | Cursor restored; playing=false; symbol/timeframe change clears |
| T10-I17 | Save coalescing | Pan/zoom gesture produces one write; drawing gesture one write |
| T10-I18 | Destroy flush | Pending dirty state flushed once; no writes after destroy |

### 5.4 Browser and failure probes

- Chromium/WebKit/Firefox: private mode / storage disabled, quota exceeded
  (fill localStorage), `storage` event from another tab, `pagehide` during
  pending save, reload during save, slow feed after import.
- Verify no blank chart: corrupt primary + valid backup renders backup; corrupt
  both renders documented defaults with visible non-blocking warning.
- Verify no unhandled rejection/promise during constructor/import.
- Verify `beforeunload` is not the only flush path (mobile pagehide).
- Verify ARIA announcement for save/recovery status (reuse chart live region or
  host status).

### 5.5 Cross-device / adapter tests

- In-memory async adapter with `list/get/save/delete`, revision checks.
- Two clients save from same base revision: second gets conflict, no silent
  overwrite.
- Offline client: load fails, keeps local dirty state, retries; no data loss.
- User A/B isolation by `client_id`/`user_id`; anonymous shared bucket.
- `load_last_chart` equivalent: load most recent on mount; symbol override
  precedence.
- Separate drawings: per-symbol global bucket; layout-scoped bucket; tombstone
  deletion; load-request filtering (main series, symbol-less, study pane).
- No server credentials in document; adapter owns auth.

### 5.6 Migration and corruption matrix tests

- Every row in §3.12 gets a fixture and expected report.
- Migration is idempotent: migrate(migrate(x)) == migrate(x).
- Migration never mutates input bytes; output is a new object.
- Unknown fields survive one read/write cycle within the same major.
- Future major is not downgraded/overwritten.
- Cross-kind detection: chart doc in drawing key, drawing doc in state key,
  workspace doc with chart-doc shape.
- Legacy demo keys (`meridian:drawings:v1[:cell-N]`, `:state`,
  `meridian:workspace:v1`) migrate once; old keys retired or marked.
- Byte-for-byte rollback: snapshot all keys before import; on failure compare
  every key and byte.

### 5.7 Acceptance thresholds

- 100% of §3.12 rows covered by an automated test.
- Zero silent data loss on corrupt/future/partial documents (quarantine or
  backup always exists before overwrite).
- Zero storage writes on `persistence: false` (C8).
- Import failure leaves a byte-identical storage snapshot and in-memory state.
- Round-trip: `parse(serialize(doc))` deep-equals `doc` for v2 fixtures.
- Save coalescing: one write per drawing gesture, one per splitter release, one
  per settings apply; pan/zoom ≤1 write per 250 ms.
- 9 cells × 50 studies × 500 drawings serialize/parse within budget on the
  reference machine (record actual numbers; no invented threshold until T12).
- Cross-device conflict test returns a typed conflict, never last-write-wins
  silently.

### 5.8 Commands

```bash
pnpm --filter @terminal/charts test
pnpm --filter @terminal/charts typecheck
# new:
vitest run tests/unit/document.test.ts
vitest run tests/integration/persistence.test.ts
vitest run tests/integration/persistence-recovery.test.ts
vitest run tests/integration/workspace-persistence.test.ts
```

Browser harness: extend `scripts/verify.mjs` or Playwright with storage-failure
and reload scenarios; do not add a second ad-hoc harness.

---

## 6. Implementation plan (not implemented)

No code was written in this round. The plan below is ordered so each phase has a
testable exit and no phase depends on a later contract decision.

### Phase 0 — Freeze decisions and ownership

- Product decisions:
  - Is theme per-chart, per-workspace, or per-user? Current triple ownership must
    collapse to one.
  - Is viewport persisted by default, opt-in, or never? Reference platform excludes it
    from layout; Atlas workspace currently persists it. Decide product default.
  - Is replay persisted? T06 owns the replay contract; T10 only provides an
    optional session field if T06 asks.
  - Are alerts in scope for layout export? Recommendation: no; host provider.
  - Local storage vs IndexedDB vs server for the demo; server adapter contract.
  - Migration policy for existing demo users: auto-migrate with backup, or
    one-time reset with export.
- Exit: written decision record in T10/roadmap; no schema code yet.

### Phase 1 — Schema and envelope

- Define `DocumentEnvelope`, `ChartDocumentV2`, `WorkspaceDocumentV2`,
  `DrawingDocumentV3` (or keep v2 with envelope), `UserSettingsDocument`.
- Add `kind`, `version`, `revision`, `updatedAt`, `producer`, `extensions`.
- Decide whether drawings are embedded or referenced. Recommendation: embed in
  v2 for one-write atomicity; add separate drawing storage later only with a
  manifest/revision.
- Define v2 content fields and optional session fields (`viewport`, `replay`).
- Exit: type/schema tests; no behavior change.

### Phase 2 — One validator, strict but repairing

- Replace `isDrawing` in `document.ts` with the strong drawing validator (or a
  shared module) so import, drawing import, and chart load use one path.
- Add limits: string lengths, array counts, points per drawing, panes/scales,
  compare count, document bytes; reject `__proto__`/`constructor` keys.
- Validate study types/IDs/configs, pane/scale/study references, chart type,
  timeframe, theme, options.
- Return `ValidationResult<T> { document, issues, source }` instead of `T|null`
  where recovery is possible; reserve `null` for unreadable identity.
- Exit: hostile fixture matrix; valid siblings survive; report paths stable.

### Phase 3 — Migration, backup, quarantine

- Implement a migration registry per kind: `v0→v1→v2` (chart), `v1→v2`
  (workspace), `v1→v2/v3` (drawings), no-op current.
- Migrations are pure, stepwise, idempotent, and report every change.
- Add backup/quarantine to the local adapter; never overwrite a corrupt/future
  payload before a successful read or explicit reset.
- Add cross-kind detection and legacy demo-key migration.
- Exit: §3.12 matrix; byte-for-byte rollback; no data loss.

### Phase 4 — One storage authority

- Introduce `PersistenceCoordinator` per workspace/chart:
  - one root document (workspace) or chart document,
  - stable `workspaceId`/`chartId`,
  - key derivation + manifest,
  - one write per transaction,
  - async adapter interface (`load/save/list/delete`, optional `subscribe`).
- Remove duplicate chart fields from the workspace cell: cell references a chart
  document; no second copy of settings/studies/theme/chartType.
- Remove the duplicate drawings write inside chart state; one document owns
  drawings.
- Demo uses the coordinator; no direct `localStorage` calls outside the local
  adapter. User settings use the same adapter under `atlas.user`.
- Exit: C8; two keys don't collide; workspace round-trip includes drawings;
  delete/re-add has no stale state.

### Phase 5 — Save lifecycle

- Add `save()`, `flush()`, `dirty/saving/saved/error/lastSavedAt`, and a
  `persistence` event.
- Autosave opt-in with `autoSaveDelayMs`; coalesce per gesture/transaction;
  flush on `pagehide`, `visibilitychange`, and `destroy`.
- Surface quota/security/conflict errors; retry policy; demo banner/toast.
- Exit: failure injection; no silent loss; one write per gesture.

### Phase 6 — Viewport and replay

- Add optional session fields to the chart/workspace document.
- Restore after bars/layout are ready (reuse/replace the demo retry logic).
- Clamp against data; clear replay on symbol/timeframe change; never restore
  `playing=true`.
- Make `includeViewport`/`includeReplay` explicit; document that reference platform
  layout excludes visible range, so this is a product extension.
- Exit: viewport/replay matrix; no blank/overscrolled chart.

### Phase 7 — Undo and transaction boundaries

- Choose one:
  - chart-wide transaction history covering study/pane/scale/chart/settings, or
  - explicit exclusion: history clears on any non-undoable mutation and the
    public API documents the scope.
- Add transaction/macro support to `CommandStack` (labels, merge keys/windows,
  bounds, selection before/after).
- Persist only committed transactions; do not persist history.
- Clear/restore history correctly on import/rollback.
- Exit: cross-mutation undo matrix; gesture = one undo; no out-of-order undo.

### Phase 8 — Import/export, templates, demo

- Rename demo "chart template" to "layout export" (full `atlas.chart`).
- Add distinct style/study/drawing template kinds (T11 owns UI/product; T10
  owns schema) and do not mix them with layouts.
- Add import preview/report: migrated fields, repaired fields, dropped fields,
  unknown studies, unmatched drawings, version, source backup.
- Add export envelope with kind/version/revision; stable file names.
- Add "Manage layouts" only if product wants a layout manager; otherwise keep
  the host UI out of the package.
- Exit: import/export matrix; round-trip; rollback; UX copy reviewed.

### Sequencing constraints

- Phase 2 (validator) must precede Phase 3/4; otherwise migration writes
  unvalidated data.
- Phase 4 (authority) must precede Phase 5 (autosave); otherwise autosave
  multiplies split writes.
- Phase 7 (undo) can run in parallel with 5/6 but must land before UI exposes
  study/pane undo.
- Phase 8 depends on T11 for template UI; do not duplicate T11 work here.
- Do not migrate users until backup/quarantine and rollback tests pass.

---

## 7. Acceptance evidence (analysis round)

### Commands and results

- `git rev-parse HEAD` → `d3d6b0f27d3b1fdd8a869093373a7fcd41d14d17`.
- `git log --oneline` confirms baseline `0392189`, T00.1 `215cf03`.
- `git status --short` shows pre-existing changes from other tracks; this round
  adds only `docs/parity/T10-persistence.md`.
- `vitest run tests/unit/workspace.test.ts tests/unit/pane-persistence.test.ts
  tests/integration/workspace-persistence.test.ts tests/unit/settings.test.ts
  tests/unit/timeframe-storage.test.ts tests/integration/host-contract.test.ts`
  → **6 files, 52 tests, all passed** (≈0.5 s on the reference machine).
- `shasum -a 256` over the capture artifacts → §2.3.
- Local probes → §2.5; temporary bundles were created under the approved
  temporary directory, not the repository.

### Perf numbers

- No new perf run. T10 is analysis-only. Do not use a serialization budget until
  the v2 document shape and fixture sizes exist; record actual numbers then.

### Visual/DPR/a11y results

- No Atlas visual changes this round.
- No Atlas DPR/a11y run this round.
- Reference platform live screenshot is local-only (`page.png`), not committed.

### Analysis gate status

- Dossier exists, follows the template shape, and has an evidence table: **yes**.
- REA-backed internal verification: **no** (blocked; explicit no-artifact-claim
  justification in §2.1).
- C8 test present: **no** (`tests/integration/persistence.test.ts` missing).
- Implementation plan is analysis-only: **yes**; no source/test/config changes.

---

## 8. Unknowns and residual risk

| Unknown | Why it matters | Next probe |
| --- | --- | --- |
| reference platform layout JSON schema and field list | Determines whether Atlas's document is comparable; current comparison is semantic only | Focused REA on save/load chunks when REA is stable; capture a real layout via low-level `save()` in a licensed demo |
| reference layout version/migration rules | Atlas must not invent a migration contract that conflicts with consumer expectations | REA/capture multiple library versions and diff layout output |
| reference corruption/fallback behavior | "No blank chart" is an Atlas requirement, but parity behavior is unknown | Controlled corrupt `saved_data`/`load()` probe in a licensed demo |
| reference unknown-field/forward-compat behavior | Atlas needs a policy; reference may preserve or drop | Capture a layout, inject an unknown field, reload |
| reference autosave trigger inventory | `auto_save_delay` only reduces events; which actions fire is undocumented | Instrument `onAutoSaveNeeded` in a licensed demo across symbol/style/drawing changes |
| reference cross-device conflict policy | Host adapter may need revision/conflict semantics | Two-client save experiment against a controlled backend |
| reference template content schema/migration | Chart template has a version field but no migration docs | REA/capture chart template content versions |
| reference whether alerts/replay/active cell are in layout | Directly affects the "what persists" matrix | Licensed save/load diff of those states |
| reference watchlist storage keys/cross-tab mechanism | Only relevant if Atlas adds a watchlist | Inspect docs/devtools in a licensed session |
| Atlas product decision: theme scope | Triple ownership cannot be resolved by code alone | Product/T09/T11 decision |
| Atlas product decision: viewport/replay persistence | reference excludes viewport from layout; Atlas workspace persists it | Product/T02/T06 decision |
| Atlas migration rollout for existing demo users | Legacy keys are ambiguous and may contain duplicates | Design migration + backup; test with captured demo storage |
| Storage size limits in real browsers | 9 cells × 500 drawings can exceed localStorage | Measure UTF-16 bytes; consider IndexedDB/server adapter |
| Cross-tab behavior | No `storage` listener today; two tabs overwrite | Browser probe; decide last-write vs conflict |
| Host adapter async contract | Current `Storage` is sync; cross-device requires async | T00/T10 contract decision; type tests |

---

## 9. Verifier verdict

**Verdict:** PENDING (analysis only; not independently reviewed)

**Checked by:** unassigned

**Date:** 2026-10-24

**Discrepancies:** none verified yet.

**Repro commands:**

```bash
cd packages/charts
git rev-parse HEAD
vitest run tests/unit/workspace.test.ts tests/unit/pane-persistence.test.ts \
  tests/integration/workspace-persistence.test.ts tests/unit/settings.test.ts \
  tests/unit/timeframe-storage.test.ts tests/integration/host-contract.test.ts
shasum -a 256 .parity-evidence/reference-platform/2026-10-24/page.html \
  .parity-evidence/reference-platform/2026-10-24/js/main_chart.567b79df292f502504e5.js
```

**Accepted residual risks:**

- No internal reference platform verification (REA blocked). Gate A must either accept
  the explicit no-artifact-claim justification or block for a focused REA pass.
- No logged-in save/template/cross-device observation.
- No implementation; all Atlas gaps are proposals, not verified fixes.
- C8 and the full corruption/migration matrix are not yet implemented.
