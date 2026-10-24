# T08 — Drawings, geometry, source, tools, UI

**Status:** conditional Gate A PASS; errata applied  
**Owner:** T08 research sub-agent  
**Verifier:** independent verifier (conditional Gate A PASS, final)  
**Roadmap:** `docs/18-production-grade-roadmap.md` (F5)  
**Execution board:** `docs/19-tradingview-parity-execution.md` (T08)  
**Baseline:** `0392189` (`charts`)  
**Gate A review:** `docs/parity/reviews/T08-analysis.md` (conditional PASS; errata applied)  
**T08a:** shared geometry and ownership authority committed (`600f3e7`).
**T08b:** geometry-native paint/hit integration committed.
**T08c:** geometry-native pending preview and tool-hint metadata committed.
**T08a demo budget:** 600 KiB retained (T08a alone 594.7 KiB; combined T07b tree 611.4 KiB fails separately)
**Raw evidence:** `.parity-evidence/tradingview/2026-10-24/` and `.parity-evidence/tradingview/2026-10-24-live/` (both git-ignored)

---

## 1. Scope and questions

### In scope

- The 14 Wave-1 tools currently declared by Atlas:
  `trendline`, `ray`, `hline`, `vline`, `cross`, `channel`, `rect`, `ellipse`,
  `triangle`, `arc`, `polyline`, `arrow`, `text`, `callout`.
- Anchor model, creation sequence, constraints, handles, hit regions, style
  defaults, z-order, grouping, pane ownership, text/callout editing, and
  drawing alerts.
- The shared geometry/source seam required before Wave 2 tools, multi-select,
  groups, and pane-local drawings.
- Atlas's current drawing contracts, rendering path, controller, demo UI,
  persistence, and tests.

### Out of scope

- Wave 2–4 tools (fib/gann/patterns/pitchforks/forecasting/volume/brush/icon
  families), scripting/Pine ownership, and the 97-tool expansion itself.
- Implementing any change in this round. This dossier is analysis only.
- Copying TradingView code, assets, screenshots, or templates. All statements
  below describe behavior, constants, and contracts only.

### Questions

1. What are the exact Wave-1 anchors, creation sequence, constraints, hit boxes,
   handles, style defaults, z-order, grouping, text/callout, and alert behavior?
2. How does TradingView paint and hit-test the same geometry?
3. How are pane-local drawings projected and clipped?
4. How do multi-select/group transforms, transactions, undo, and style
   coalescing work?
5. What should Atlas's `DrawingGeometry` / `DrawingSource` contracts be?
6. Which Atlas ownership metadata is dead today, and which fields must become
   authoritative?

---

## 2. Evidence

### 2.1 Method

- **Shipped artifact:** `tools.rea.*` was available and used. Focused REA
  analysis was run on three baseline bundles and on eleven lazy-loaded
  line-tool chunks with explicit `source_paths`; the remaining captured
  bundles were not analyzed. The baseline capture did not include the
  tool-class chunks because the public page had not opened a drawing tool yet;
  the chunks were resolved through the page's webpack chunk map and fetched
  from `static.tradingview.com` on 2026-10-24. Their byte identities are
  recorded below.
- **Controlled replay (live):** headless Chromium, 1440×1000, DPR 1, en-US,
  UTC, anonymous session on `https://www.tradingview.com/chart/`. Toolbar DOM,
  menu labels, hotkey hints, API surface, and paywall state were observed.
- **Controlled replay (Atlas):** source inspection at `0392189` via
  `git show 0392189:<path>`; prior Atlas probes in
  `docs/reviews/plot-drawing-architecture.md`. The working tree was dirty with
  unrelated changes during review, so line citations are baseline-only.
- **Public contract:** TradingView Help Center and Charting Library API docs.
- **Not done:** logged-in live creation/editing. The anonymous public chart
  gates drawing creation behind an account (see 2.4). No attempt was made to
  bypass that gate.

### 2.2 Evidence table

| Claim | Evidence | Authority | Confidence | Limitations |
| --- | --- | --- | --- | --- |
| Wave-1 tool placement, labels, toolbar groups, quick buttons | Live DOM capture `2026-10-24-live/recon.json`, `toolbar-groups.json`, `hover-trend.png` | `controlled-replay` | observed | Anonymous public chart; labels are en-US |
| Default tool hotkeys shown by the website | `toolbar-groups.json`: Trend tools menu has Trendline ⌥T, Horizontal line ⌥H, Horizontal ray ⌥J, Vertical line ⌥V, Crossline ⌥C; Rectangle ⌥⇧R appears in the geometric-shapes menu, not the Trend tools menu | `controlled-replay` | observed | Rectangle attribution corrected |
| Anonymous drawing creation is paywalled | `verify-live.json`; `verify-live-api.json` (`Error: Cannot create "trend_line" shape`; `shapesAfter: []`); screenshot `verify-live.png` | `controlled-replay` | observed | Blocks live handle/settings observation |
| 12/14 Wave-1 anchor counts directly observed; ray/arrow inherited | 11 tool chunks + `22240` Text class; REA `ev_bab19bf0b0877a5e5ed06d745023a61810c2345aeac41b0be233a23da506e6dd` | `shipped-artifact` | observed / high-confidence derived | Ray and arrow subclass bodies are in an uncaptured `LineToolTrendLine` base chunk |
| Ellipse uses 3 source points and 4 interactive handles | `line-tool-ellipse.c0bb804f…js` (`pointsCount(){return 3}`; pane view builds p0, p1, radius p2, opposite-radius p3) | `shipped-artifact` | observed | Renderer math inferred from code |
| Arc uses 3 anchors (chord + bulge) and circular-arc math, not a Bézier | `line-tool-arc.08728f7e…js` (`pointsCount(){return 3}`; circle construction) | `shipped-artifact` | observed | Exact sweep constants derived from code |
| Channel uses 7 ratio levels and 6 handles | `line-tool-parallel-channel.04c3e3ff…js` (`pointsCount(){return 3}`, level defaults, anchor enum) | `shipped-artifact` | observed | Ratio/visibility defaults observed in code |
| Rectangle uses 8 handles and a middle-line property | `line-tool-rectangle.e50e06d2…js` (anchor enum 0–7) | `shipped-artifact` | observed | Handle hit radius not directly observed |
| Polyline is variable-length, closes/fills when clicking the first point, and rejects points closer than the interaction threshold | `line-tool-poly-line.2ce90cd7…js` | `shipped-artifact` | observed | Close threshold measured from code |
| Per-tool style defaults (colors, width 2, font 14, fill opacity) | Tool chunk defaults; `DEFAULT_LINE_TOOL_LINE_WIDTH` module | `shipped-artifact` | observed | Theme overrides may alter effective color |
| Hit tolerance depends on input mode: mouse 3 px line/3 px curve/2 px anchor; touch 13/10/13 | `js/98550.671928…js` constant table + live `interactionTolerance()` probe (`runtime-constants.json`) | `shipped-artifact`, `controlled-replay` | observed | Headless mouse mode only; touch values from table |
| Anchor handle radius 6 px mouse / 13 px touch; selected stroke 3 / 0 | `js/22240.69a6062e…js` (`_anchorRadius`, `createLineAnchor`) | `shipped-artifact` | observed | Radius is paint radius; exact hit sum is derived |
| Paint and hit consume the same renderer data; hit targets distinguish body, filled background, handle, locked | Tool renderer `hitTest`/`_drawImpl` pairs; `HitTarget.MovePoint`, `MovePointBackground`, `ChangePoint`, `Regular` | `shipped-artifact` | observed | Precedence is the enum, not paint order; see next rows |
| Handles are visible on hover or selection, not when locked | `22240.69a6062e…js` (`areAnchorsVisible`: hovered+unlocked or selected, and edit mode) | `shipped-artifact` | observed | Hover/selected paint still needs live visual confirmation |
| Composite hit precedence is the numeric `HitTarget` enum | `98550.671928…js` composite `hitTest`: reverse renderer iteration, replace only when `target() > current.target()` | `shipped-artifact` | observed | Enum values: `MovePointBackground=1`, `Regular=2`, `MovePoint=3`, `ChangePoint=4` |
| Z-order is a numeric value, not an integer | `22240.69a6062e…js` `newLineToolZOrder`: 10,000-block allocation, 0.001 fractional steps; persisted `zorder` is a number | `shipped-artifact` | observed | “Above existing” derivation from allocation path |
| Groups are first-class, nestable behind `nestedDrawingsGroupsEnabled`, named, and own a subtree | `22240…js` group state serializer and `createGroup` assert; Charting Library `LineToolsGroupState`; Help Center nested groups article | `shipped-artifact`, `external-service` | observed | Nested groups are feature-flagged; group transform pivot not verified |
| Multi-select is Ctrl/⌘-click or Ctrl/⌘-drag marquee | Help Center “How to select several objects”; TradingView multiselect blog | `external-service` | observed | Exact modifier on all platforms is documented, not live-tested |
| Drawings can live in indicator panes and are projected/clipped per pane | Help Center drawing-tools article; `paneForSource` and pane view code | `external-service`, `shipped-artifact` | derived | Not observed live (paywall) |
| Drawing alerts are per-tool opt-in | `10092` base `canHasAlert(){return!1}`; `97858` line-tool base has no override; tool chunks: trendline/hline/vline/channel true, rectangle `alerts` flag, crossline false; ellipse/triangle/arc/polyline/text/callout no override | `shipped-artifact` | observed | Ray/arrow base chunk uncaptured; unverified |
| Atlas has dead ownership metadata and duplicated paint/hit geometry | Atlas source at `0392189` (`core/types.ts`, `core/drawings.ts`, `render/renderer.ts`, `chart.ts`) | `historical-reference` | observed | Source inspection only |
| Atlas baseline: 100 drawings paint ≈2.6 ms; hit ≈0.068 ms/call | `docs/reviews/plot-drawing-architecture.md` probe results | `historical-reference` | observed | Prior machine/conditions; use as baseline, not a gate |

### 2.3 Artifact identity

Baseline capture bundles (from `docs/parity/evidence/tradingview-baseline.md`):

| Bundle | SHA-256 |
| --- | --- |
| `full-toolset.9f5bbf871159992006f1.js` | `56ff5eb4fc2f67182fcec24ea43d1728cd2efd5c6caaad87fe8e83e249784bd6` |
| `drawing-toolbar.814a4cf8e4d25fecc00e.js` | `ec1b8267a5d89fac0be49940cb2de5077dfc817e510e61d5bb22af8d679569ff` |
| `drawing-lock-options.97a5025ff5803dd07176.js` | `0e01c975b518683bf7ef6b969f478581113838820ed2dafd1482a2d1f8ff04cb` |
| `line-tools-icons.968f0cc9c384399925db.js` | `02f634027e7f038184b0164d6a4b39d01065502371004f0b0446bca3995eb007` |
| `line-tools-split-adjuster.39dfd9cbfe074564a637.js` | `5ba202f7df38ecaf11f6729b656fdedba4fd276574cd4e6f21d788d1280318f4` |
| `floating-toolbars.abfb9c07627e2279f668.js` | `b1e697f3b839e1bfcdcc22c60083c9f5368a1603ac6a2612237efc6f6e530494` |

Focused live bundles (all SHA-256):

| File | Bytes | SHA-256 | Role |
| --- | ---: | --- | --- |
| `js/22240.69a6062e1d9b14715f04.js` | 1,361,192 | `5d998c7add3317cb1426f64f11c12306469eb78b5bdbd5c03f12e1a0f0952318` | Line-tool model, z-order, groups, hit test, handles, text engine |
| `js/98550.67192899750491124454.js` | 28,788 | `104c9ea8b7e90c77b5d96c60da5cdb9c4b7b19e9dba74924a42fd85804c20410` | `interactionTolerance`, renderer primitives |
| `js/59105.a2b87494facb37679f7a.js` | 343,246 | `8c4d2fdcc8338082ee93d9dc61f2f1a77ccc48ce0bae6424c8d7f06a2a38e4e5` | Public chart API: create shape, z-order, groups |
| `js/10092.70cacd274cf1bfba0c53.js` | 130,907 | `8c3640b9a7c3505441183a3307e0608d53185daa28f634cb28c57b493ded0019` | Source base class, alert capability defaults |
| `js/97858.de0dbfc0a641fb184c9f.js` | 85,332 | `a85a6422e208211639d7bba7eff3ba3833b4d3f0c92338a232884f23fdb50baa` | Line-tool alert binding/state |

Lazy-loaded tool files (fetched 2026-10-24 from
`https://static.tradingview.com/static/bundles/`; `tools/` contains 16 files):

| File | Bytes | SHA-256 | `network3` capture | 11-source REA | Notes |
| --- | ---: | --- | --- | --- | --- |
| `37225.c9a1fe077e3b633d3b3a.js` | 15,509 | `8cd078a091050e6b3f390e152e74e97191462c0e42c59430255338d6a411c12f` | no | no | Separately fetched; generic trend properties/renderer module, **not** the `LineToolTrendLine` class base |
| `line-tool-trend-line.ea1c529a421445b852c1.js` | 11,595 | `69856d3400b5d60c51d303d12ab60b5fd214593729c72e5598189e9ad8b62a7c` | yes | yes | Trendline class; 2 points |
| `line-tool-parallel-channel.04c3e3ffc1bc5b44291c.js` | 23,641 | `96d5a9f663648a0ac1ea5858dafe4fd4eea7b7c9bc923fa36bc8f849c77e22d6` | yes | yes | 3 points; 6 handles; 7 levels |
| `line-tool-rectangle.e50e06d20504baa526d8.js` | 19,549 | `230c52bc98b17308eb32602a3a856489dd82873adc9943c62ba4d8c6bbf6e3ae` | yes | yes | 2 points; 8 handles |
| `line-tool-ellipse.c0bb804f4d0b1e9be1d8.js` | 16,172 | `13b5bdd838559353bd93c72eefd9f80a94a23ef8984989ffcfb65b0092fc36f6` | yes | yes | 3 source points; 4 handles |
| `line-tool-triangle.db24d18d9d84ff2e27da.js` | 7,582 | `3860cb219fc8da886590355bfb1f2392df6168409ad814d8b3dd14192e826a56` | yes | yes | 3 points |
| `line-tool-arc.08728f7e3fb5c0bd1fa3.js` | 12,023 | `30dbfaeb370dbd8d51ad7d3866b34a1951cabf28caade4a1a7ac8c6dff0798a3` | yes | yes | 3 points; circular arc |
| `line-tool-poly-line.2ce90cd779b3fe91f558.js` | 9,924 | `5c680cee332c147e48c7c1f91a599f45ad0bb3d79717bf937d99dccaa85c2f13` | yes | yes | Variable points; close/fill |
| `line-tool-callout.335da4f997bd97131eb4.js` | 13,497 | `40527df7e41f61d8aaf9a163b4989f9883a1a9f290931094fa3224c608bea7b3` | yes | yes | 2 points; bubble/tail |
| `line-tool-horizontal-line.d1bf724fcbf78bb37a09.js` | 11,624 | `490be8690c9b214e5017b8b580d0cccc054afed36eec99a9ed3dc1967c2c6818` | yes | yes | 1 point; price label |
| `line-tool-vertical-line.c3665c408343ae1f97e9.js` | 14,761 | `fece37b593d0c11e3d04890c5e14975fc4c0cb232c843dd9a424a7bb2cddfaf8` | yes | yes | 1 point; time label |
| `line-tool-cross-line.0c3683cdb7d5878c2ea4.js` | 10,057 | `8be081d448e3a3914006f60fb0459af5579ad65ea275820d33998ab5b1602492` | yes | yes | 1 point; no alert |
| `line-tool-circle.07c6f375e6fff6094ab2.js` | 9,371 | `b0a82c3d8e8b306c2c6df6500662d5f3e6e0aa51c4d68bbbf970dab9dd798e9d` | no | no | Separately fetched; Shift-circle reference only; not a Wave-1 tool |
| `line-tool-comment.51bea5693f3b4b7a33f3.js` | 10,290 | `7d3fbbef293b18233e43be3bc8d1d3d958cc6c973d5e54568eca96ee564a1696` | no | no | Separately fetched; not used in Wave-1 claims |
| `line-tool-horizontal-ray.30d74d62f7e18f142cbb.js` | 10,182 | `5f2838c1007c98f112135854c3e4f79cf478f9af36ed70f753fa8713a686c6f2` | no | no | Separately fetched; not used in Wave-1 claims |
| `line-tool-trend-angle.ce45c871bafcabbcbb4e.js` | 9,365 | `815e37ae1789eab3da3bc7b7732bb2e0b4cbc235fd92f9a5c38e0fa615335ec1` | no | no | Separately fetched; not used in Wave-1 claims |

Provenance notes:

- Every row above is pinned in this §2.3 table by byte count and SHA-256. The
  `network3` and `11-source REA` columns record capture/analysis provenance;
  “no” does not mean unpinned.
- The 11 `network3` tool responses are also the 11 sources in the focused REA
  run. `37225`, circle, comment, horizontal-ray, and trend-angle are pinned by
  SHA-256 but are outside both that capture manifest and that 11-source run.
- Text behavior (anchor/handle/inline-edit claims) comes from the captured
  `22240` Text class, not from a separate `line-tool-text` file.
- Ray and arrow counts are inherited from the uncaptured `LineToolTrendLine`
  class base; their subclass bodies are not in the 11 analyzed tool files.
- A later 13-source rerun that adds `37225` and circle is
  `ev_9200244839f471b751df21a094d623e28d9f41290ddc90ca511643e2b5c0e9c3`
  (view `ev_b1144a40a5c3658cf4d798edbd885d3c132d11c575b7b8bbb5073c614f1ef6f2`);
  it does not change the Wave-1 claims. Focused `22240` and `98550` reruns are
  `ev_35fb223629280e54ac59321e7d85f304993a784d3654e3cec7e4b96ec9ff2133`
  and `ev_ce3e57ec2e419bf47b60e4beda689cecddc78e3f170c3ea9ac56a829c00ddf1c`.

REA evidence:

- Baseline bundle analysis:
  - View: `ev_b48b424273e36c53a0882aa47df0dce4407950306420e4c6fa9a39a5916c768b`
  - Parent: `ev_e8aa27ac959a18bfcb6b0734e827767b0536e0d0d0849dd5cc082ae4705032fb`
  - Root artifact: `ba1ba1cf9492b1678b7fcc72a48811c2e6f30494e3c806d96667024d0a07ae3f`
- Focused tool-chunk analysis:
  - View: `ev_d5ef1dcd6fc6098517acbc327dbabe757b50da89268298ccb9bb1ef7714386ca`
  - Parent: `ev_bab19bf0b0877a5e5ed06d745023a61810c2345aeac41b0be233a23da506e6dd`
  - 11 focused sources, 59 modules, 42,452 AST nodes, 651 findings; coverage partial because obfuscated/minified dynamic calls dominate.

### 2.4 Live scenario and blocker

Observed, 2026-10-24:

1. The left drawing rail exposes eight groups in this order: Cursors, Trend tools,
   Gann and Fibonacci tools, Patterns, Forecasting and measurement tools,
   Geometric shapes, Annotation tools, Icons.
2. Quick buttons on the rail are Trendline, Fib retracement, XABCD pattern,
   Long position, Brush, Text, Icon; then Magnets, Lock options, Hide options,
   Remove options.
3. The Trend tools menu order is: Trendline, Ray, Info line, Extended line,
   Trend angle, Horizontal line, Horizontal ray, Vertical line, Crossline;
   then Channels: Parallel channel, Regression trend, Flat top/bottom, Disjoint
   channel; then Pitchforks.
4. Selecting Trendline and clicking the plot opened a modal:
   “Unlock all drawings for your analysis … Join for free to access trendline
   and every other drawing tool.” No shape was created; `getAllShapes()`
   returned `[]`; `getLineToolsState()` returned empty `sources`/`groups`;
   `TradingViewApi.selectLineTool("trend_line")` left the selected tool at
   `cursor`.
5. The public API surface was otherwise observable and read-only useful:
   `createShape`/`createMultipointShape`, `getAllShapes`, `getShapeById`,
   `availableZOrderOperations`, `sendToBack`/`bringToFront`/
   `bringForward`/`sendBackward`, `selection`, `showPropertiesDialog`,
   `getLineToolsState`/`applyLineToolsState`, `chartModel`, `chartUndoModel`.
   The awaited API probe in `verify-live-api.json` confirms that both
   `createShape` and `createMultipointShape` reject with
   `Error: Cannot create "trend_line" shape` and leave `shapesAfter: []`.
   `createShape` is gated by the same drawing-creation permission; the earlier
   `getShapeById` error was downstream of the rejected promise.

**Consequence:** live creation, handles, hover, selection, settings, z-order and
lock/hide were **not** observed in a logged-in session. Those facts are derived
from shipped artifact code and public documentation, and are marked accordingly.
This is the main evidence limitation for the full parity/live-only gate. A
logged-in capture must be added before that **full parity/live-only gate** can
pass; the conditional static Gate A scope in §10 does not depend on it.

### 2.5 Public documentation references

These are contracts/descriptions, not proof that the website build executes the
same path. The Charting Library is a separate product from the public website;
shape names and options are used as the public contract.

| Topic | URL | Used for |
| --- | --- | --- |
| Drawing tools overview | https://www.tradingview.com/support/solutions/43000703396-drawing-tools-available-on-tradingview | Tool families, indicator-pane drawings, magnet/lock/hide/keep-drawing behavior |
| Arc | https://www.tradingview.com/support/solutions/43000516989/ | Border/background style, visibility |
| Ellipse | https://www.tradingview.com/support/solutions/43000516988/ | Shift-to-circle, border/background |
| Rectangle | https://www.tradingview.com/support/solutions/43000516984/ | Shape family/style |
| Parallel channel | https://www.tradingview.com/support/solutions/43000518117/ | Channel family/style |
| Polyline | https://www.tradingview.com/support/solutions/43000516986/ | Polyline family/style |
| Triangle | https://www.tradingview.com/support/solutions/43000516814/ | Triangle family/style |
| Arrow | https://www.tradingview.com/support/solutions/43000518134-arrow/ | Arrow family/style |
| Text | https://www.tradingview.com/support/solutions/43000516983/ | Text tool |
| Callout | https://www.tradingview.com/support/solutions/43000516978/ | Callout tool |
| Ray | https://www.tradingview.com/support/solutions/43000518113/ | Ray tool |
| Horizontal line | https://www.tradingview.com/support/solutions/43000518124/ | Horizontal line |
| Vertical line | https://www.tradingview.com/support/solutions/43000518093/ | Vertical line |
| Crossline | https://www.tradingview.com/support/solutions/43000477747/ | Crossline |
| Multi-select | https://www.tradingview.com/support/solutions/43000537219-how-to-select-several-objects | Ctrl/⌘-click and marquee selection |
| Nested groups | https://www.tradingview.com/support/solutions/43000795451-how-to-create-nested-groups-of-drawings | Object Tree grouping and nesting |
| Multipoint shape API | https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.CreateMultipointShapeOptions | Shape keys, lock/selection/save/undo, ownerStudyId, text, z-order, overrides |
| Shape options base | https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.CreateShapeOptionsBase | Shared creation options |
| Line tool state | https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.LineToolState | Persisted source state |
| Group state | https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.LineToolsGroupState | id/name/parentGroupId/symbol |
| Z-order operations | https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.AvailableZOrderOperations | Available bring/send operations |
| Chart API | https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.IChartWidgetApi | createShape, z-order, selection, properties |
| Selection API | https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.ISelectionApi | Selection add/set/remove/contains |
| Shape groups API | https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.IShapesGroupControllerApi | Group controller contract |

---

## 3. TradingView behavior model

### 3.1 Tool inventory and toolbar

The website runtime shape map contains 99 keys, including cursors and utility
modes; the roadmap's “97-tool” figure is the drawing-tool expansion estimate,
not a raw key count. The 14 Wave-1 Atlas tools map as follows:

| Atlas type | TradingView shape key | Internal line-tool name | Toolbar location |
| --- | --- | --- | --- |
| `trendline` | `trend_line` | `LineToolTrendLine` | Trend tools → Lines; quick button |
| `ray` | `ray` | `LineToolRay` | Trend tools → Lines |
| `hline` | `horizontal_line` | `LineToolHorzLine` | Trend tools → Lines |
| `vline` | `vertical_line` | `LineToolVertLine` | Trend tools → Lines |
| `cross` | `cross_line` | `LineToolCrossLine` | Trend tools → Lines |
| `channel` | `parallel_channel` | `LineToolParallelChannel` | Trend tools → Channels |
| `rect` | `rectangle` | `LineToolRectangle` | Geometric shapes → Shapes |
| `ellipse` | `ellipse` | `LineToolEllipse` | Geometric shapes → Shapes |
| `triangle` | `triangle` | `LineToolTriangle` | Geometric shapes → Shapes |
| `arc` | `arc` | `LineToolArc` | Geometric shapes → Shapes |
| `polyline` | `polyline` | `LineToolPolyline` | Geometric shapes → Shapes |
| `arrow` | `arrow` | `LineToolArrow` | Geometric shapes → Arrows |
| `text` | `text` | `LineToolText` | Annotation tools → Text and notes; quick button |
| `callout` | `callout` | `LineToolCallout` | Annotation tools → Text and notes |

Default hotkey hints observed in the live menus: the Trend tools menu shows
Trendline `⌥T`, Horizontal line `⌥H`, Horizontal ray `⌥J`, Vertical line `⌥V`,
Crossline `⌥C`; Rectangle `⌥⇧R` appears in the geometric-shapes menu. The other
Wave-1 tools showed no default hint. Atlas currently assigns plain letters to
all 14 (`T`, `Y`, `H`, `I`, `C`, `P`, `R`, `O`, `G`, `A`, `L`, `W`, `X`, `Q`)
and reserves `V` for the cursor. This is a deliberate host contract difference,
not a parity match; see §3.6 and §4.

### 3.2 Per-tool table (14 Wave-1 tools)

Legend: mouse/touch hit tolerance is the artifact's `interactionTolerance()`
table; “fill” means the interior is hit only when the tool's background/fill
property is enabled. “Handles” counts interactive anchor handles, not raw
points alone. Confidence is for the row as a whole; the weakest cell governs.

| # | Tool | Anchors and creation | Constraints | Handles | Hit box | Default style | Persist | Alerts | Conf. |
| ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Trendline | 2: p0 origin, p1 end. Click-click; a press-drag path exists for tools flagged drawn-with-pressed-button (not individually verified for trendline). Preview from p0 to pointer. | Shift = 45° snap; magnet weak/strong/snap-to-indicators; timeframe visibility; lock breaks editing | 2 anchors | Segment distance ≤3 px mouse / ≤13 px touch; extended segments when `extendLeft`/`extendRight` | `#2962FF`, 2 px solid, text 14; stats hidden by default | Points (bar index+price+interval), style, z-order, group, alert id | Yes (trendline override) | observed anchors/style; creation derived |
| 2 | Ray | 2: p0 origin, p1 direction. Same sequence as trendline. | `extendRight` default true; Shift 45° | 2 anchors | Ray distance ≤3/13; optional left extension | `#2962FF`, 2 px solid, text 14 | Same | Unverified (inherits uncaptured `LineToolTrendLine` base) | high-confidence derived; base uncaptured |
| 3 | Horizontal line | 1: single click commits immediately. | Magnet; optional inline text; price-axis label default on | 1 handle near 90% pane width | `abs(y−y0) ≤ 3/13` across pane | `#2962FF`, 2 px solid, text 12 | Same | Yes | observed |
| 4 | Vertical line | 1: single click commits. | Optional inline text with vertical orientation; time-axis label default on | 1 handle near 90% pane height | `abs(x−x0) ≤ 3/13` across pane | `#2962FF`, 2 px solid, text 14 | Same | Yes | observed |
| 5 | Crossline | 1: single click commits. | Price and time labels default on | 1 handle at intersection | Either horizontal or vertical line within 3/13 | `#2962FF`, 2 px solid | Same | **No** (`canHasAlert` false) | observed |
| 6 | Parallel channel | 3: p0, p1 define the base line; p2 defines the offset. Preview shows base and offset. | Shift 45° on the base; `extendLeft`/`extendRight`; price offset property; optional label | 6: base p0/p1, far p2/p3, base midpoint, far midpoint | Base/far/median/visible ratio lines ≤3/13; fill region if background on | All 7 levels `#2962FF`; base/far 2 px, median dashed 1 px, inner 1 px; fill `#2962FF` 20% | Points, 7 level styles/coeffs, fill, extend, label, price offset, z/group/alert | Yes | observed |
| 7 | Rectangle | 2: opposite corners. Preview from first corner. | Shift 45° diagonal; optional middle line; inline text; `extendLeft`/`extendRight` | 8: 4 corners + 4 edge midpoints | Border and interior; text box; handle | Border `#9C27B0` 2 px; fill `#9C27B0` 20% with transparency 50; text 14 | Points, style, middle-line style, text, fill, z/group/alert | Yes when `alerts` feature flag is on (zone alert) | observed |
| 8 | Ellipse | 3 source points: p0/p1 define one axis; p2 sets the perpendicular radius. Shift while placing the second point derives the third point for a circle. | Shift = circle; 45° snap available | **4 interactive handles**: p0, p1, radius p2, opposite-radius p3. Role/resize behavior is present; exact `PaneCursorType` token for opposite-radius is unverified/live-gated. | Rotated ellipse curve ≤3/13; interior if fill on | Border `#F23645` 2 px; fill 20%, transparency 50; text 14 | Points, style, fill, text, z/group | **No** in analyzed build (no `canHasAlert` override) | observed |
| 9 | Triangle | 3: three vertices. | Fill optional; no 45° snap | 3 anchors | Three edges ≤3/13; interior if fill on | Border `#089981` 2 px; fill 20%, transparency 80 | Points, style, fill, z/group | **No** in analyzed build (no override) | observed |
| 10 | Arc | 3: p0/p1 are chord endpoints; p2 sets the bulge (sagitta). | Fill optional; not a Bézier control point | 3 anchors | Circular arc distance ≤3 px mouse / ≤10 px touch; no chord hit | Border `#E91E63` 2 px; fill 20%, transparency 80 | Points, style, fill, z/group | **No** in analyzed build (no override) | observed |
| 11 | Polyline | Variable (≥2): click to add; Enter or double-click finishes. Clicking within threshold of the first point closes and fills. | Min distance between points 5 px mouse / 10 px touch; fill on close | Every vertex | Segments ≤3/13; polygon interior if `filled` and background on | Border `#00BCD4` 2 px; fill 20%, transparency 80; `filled` false | Variable points, style, fill, z/group | **No** in analyzed build (no override) | observed |
| 12 | Arrow | 2: p0 tail, p1 head. Trendline subclass. | Shift 45°; arrowhead at right end | 2 anchors | Segment ≤3/13; arrowhead is part of the end decoration | `#2962FF` 2 px; right end = arrow | Points, style, z/group | Unverified (inherits uncaptured `LineToolTrendLine` base) | high-confidence derived; base uncaptured |
| 13 | Text | 1: click creates the text and opens the inline editor. | Optional word wrap (default width 200); empty text is removed on deselect; optional background/border | 0 normally; 1 wrap-width handle when wrapping | Measured text box plus padding | Text `#2962FF`, 14 px; fill off, border off; bold/italic off | 1 point, text, style, word-wrap, z/group | **No** in analyzed build (no override) | observed |
| 14 | Callout | 2: p0 tail anchor, p1 bubble anchor; inline editor on creation. | Optional word wrap 200; empty text removed on deselect | 2 anchors | Bubble box + tail line | White text; border `#0097A7` 2 px; background `rgba(0,151,167,0.7)`; 14 px | Points, text, style, word-wrap, z/group | **No** in analyzed build (no override) | observed |

Notes:

- **Text and callout are the only tools whose primary content is inline-edited
  text with remove-if-empty semantics.** Text has a single anchor; callout has
  a tail anchor plus a bubble anchor. Several shape/line tools also accept
  label text, but the label is secondary to their geometry.
- **Ellipse is not a 2-corner bounding box.** A 2-point ellipse is a circle
  tool; the ellipse tool adds a third source point that sets the perpendicular
  radius, producing a rotated ellipse. It exposes **4 interactive handles**:
  p0, p1, radius p2, and a derived opposite-radius p3. Atlas currently models it
  as an axis-aligned 2-corner box.
- **Arc is not a quadratic Bézier.** p2 is a bulge/sagitta handle; the renderer
  constructs a circular arc whose chord is p0–p1 and whose height is set by p2.
- **Alert capability is per-tool opt-in, not line-tool-wide.** Confirmed
  alertable: trendline, horizontal line, vertical line, channel. Rectangle is
  alertable only when the `alerts` feature flag is on (zone alert). Crossline is
  false. **Non-alertable in the analyzed build:** ellipse, triangle, arc,
  polyline, text, callout. **Unverified:** ray and arrow, whose
  `LineToolTrendLine` base chunk is not captured. Phase 7 is scoped to the
  confirmed set only.

### 3.3 Creation state machines

Observed/derived behavior:

- **One-anchor tools (`hline`, `vline`, `cross`, `text`)** commit on the first
  press. `text` immediately enters edit mode; the other three finish.
- **Two-anchor tools (`trendline`, `ray`, `arrow`, `rect`)** place p0 on the
  first press, follow the pointer, and commit on the second press. The website
  also supports press-drag-release for tools flagged “drawn with pressed
  button”; Atlas currently supports click-click only.
- **Three-anchor tools (`channel`, `ellipse`, `triangle`, `arc`)** place points
  sequentially and commit when `pointsCount()` is reached. Channel p2 is an
  offset, ellipse p2 is a radius, arc p2 is a bulge, triangle p2 is a vertex.
- **Polyline** stays in “line being created” mode until Enter/double-click.
  Adding a point within `minDistanceBetweenPoints` of the previous point is
  ignored. Adding one within threshold of the first point closes the polygon,
  sets `filled`, and finishes. A one-point polyline paints a dot and hit-tests
  as a circle.
- **Text/callout** create the source first, then open the inline editor.
  Deselecting an empty text/callout removes it. Atlas instead asks the host for
  a string before creating the drawing; cancelling returns to the cursor tool.
- **Cancel** (Escape) drops pending anchors without creating a drawing. Atlas
  does this. TradingView also exits the active tool after a committed drawing
  unless “Keep drawing” is enabled; Atlas always returns to the cursor.
- **Locked drawings** cannot start a handle/body drag and return `Regular`
  hit targets; they can still be selected. Hidden drawings are not painted or
  hit-tested and can only be restored through the object tree/UI.
- **Read-only charts** disable creation and editing.

### 3.4 How paint and hit test share geometry

TradingView does not have a separate hit-test implementation per tool. Each
line tool has a pane view. The pane view transforms the source's data points
into media coordinates, constructs renderer data, and appends renderers
(fill/stroke, text, anchors, alerts) to a composite. Paint calls each
renderer's draw method; hit test calls the same renderer's `hitTest` with the
same `_data`.

Consequences:

- A renderer's hit predicate is the inverse of its draw geometry. A trendline
  hit-tests the same segment it strokes (including extended portions); a
  triangle hit-tests the same three edges and the same fill polygon; an arc
  hit-tests the same circular arc it strokes.
- Hit results carry drag metadata: `snappingPrice`, `snappingIndex`,
  `nonDiscreteIndex`, `pointIndex`, `ownerSourceId`. Starting a drag therefore
  uses the exact hit point that the renderer reported, not a re-derived one.
- Hit targets are typed: `MovePointBackground=1`, `Regular=2`, `MovePoint=3`,
  `ChangePoint=4`. The composite iterates renderers in reverse but replaces the
  result only when `target() > current.target()`, so precedence is the
  **highest-priority `HitTarget` enum**, not the last-painted renderer.
- Anchor handles are separate renderers appended after the body. They carry a
  6 px (mouse) or 13 px (touch) radius and are visible when the source is
  **hovered or selected** and not locked (`areAnchorsVisible()` also requires
  edit mode). Selection alone is not required.
- Off-screen handling is per renderer: horizontal/vertical lines early-exit;
  a trendline whose both anchors are left of the visible range and which does
  not extend is skipped.

Resolved: T08b/T08c removed the duplicate production switches. Paint, preview,
hit testing, handles, bounds, and stats now consume the same
`DrawingGeometry` primitives. The old `drawDrawingShape`, `fillDrawingShape`,
and `core/drawings.ts hitTest` implementations are deleted rather than kept as
fallbacks.

### 3.5 Hit regions and tolerances

Artifact `interactionTolerance()` returns different constants by pointer type:

| Constant | Mouse | Touch |
| --- | ---: | ---: |
| common | 3 | 13 |
| line | 3 | 13 |
| tradingLine | 3 | 16 |
| minDistanceBetweenPoints | 5 | 10 |
| series | 2 | 14 |
| curve | 3 | 10 |
| anchor | 2 | 13 |
| esd | 0 | 4 |

Renderer rules observed in tool chunks:

| Renderer | Hit band |
| --- | --- |
| Generic line / vertical line | `interactionTolerance().line + lineWidth / 2` |
| Polyline | `max(interactionTolerance().line, ceil(lineWidth / 2))` |
| Parallel channel | `interactionTolerance().line` only; no width term |
| Ellipse / arc | `interactionTolerance().curve` with analytic transformed distance |
| Filled triangle / rectangle / polyline | Edge band as above; interior only when fill/background is enabled |
| Text | Measured text box plus padding, not the anchor point |
| Handles | `interactionTolerance().anchor` around the 6/13 px handle radius; selected stroke 3 px mouse / 0 px touch |

Atlas uses a single `tolerance = 6` for every tool, a 10 px handle radius, and
a fixed text box (`max(44, width)`, height `textSize + 11`). This is neither the
mouse nor the touch contract. For a 2 px generic line, TradingView's mouse band
is about 4 px versus Atlas 6 px (≈1.5×); the gap is ≈2× where the renderer
omits the width term. Atlas has no touch-specific mode.

### 3.6 Handles, constraints, and cursors

| Tool family | Handle set | Cursor/behavior |
| --- | --- | --- |
| Trendline, ray, arrow, triangle, arc, polyline, callout | Raw anchors only | Move-point; vertical/horizontal resize cursors where the tool overrides |
| Ellipse | 4: p0, p1 axis endpoints, radius p2, opposite-radius p3 | Radius/opposite-radius resize; exact `PaneCursorType` token for opposite-radius unverified/live-gated; Shift circle |
| Text | 0 normally; 1 wrap-width handle when word wrap is on | Horizontal resize of the wrap width |
| Horizontal line | 1 anchor at ~90% width | Vertical resize |
| Vertical line | 1 anchor at ~90% height | Horizontal resize |
| Crossline | 1 anchor at intersection | Move |
| Rectangle | 8: left-top, right-bottom, left-bottom, right-top, left-middle, right-middle, top-middle, bottom-middle | Corner and edge cursors; midpoints resize one axis |
| Parallel channel | 6: base endpoints, far endpoints, base midpoint, far midpoint (price-offset property, not a handle) | Base/far move; midpoints resize the channel height |

Constraints observed:

- **Handle visibility:** anchors appear when the drawing is hovered or selected,
  and only when it is not locked and the chart is in edit mode. Hover is a
  first-class state, not just selection.
- **45° snap** is available on trendline/ray/arrow, parallel channel,
  rectangle, ellipse/circle, and trend angle. It is not on triangle, arc, or
  polyline. Shift activates it.
- **Ellipse Shift** derives a circle from the two axis points (Help Center).
- **Magnet** is global, not per-tool: weak, strong, and snap-to-indicators.
  Strong snaps to OHLC; weak allows nearby placement; snap-to-indicators
  includes overlay study values.
- **Minimum point distance** prevents duplicate polyline vertices and closes a
  polygon near the first point.
- **Clone by drag** uses the platform modifier (Ctrl/⌘) and a movement
  threshold of 8 px; the clone set is the current selection plus the source.
- **Multi-select** is Ctrl/⌘-click or Ctrl/⌘-drag marquee; the object tree also
  supports range selection. A selection is homogeneous: either line tools or
  groups, not a mix.
- **Lock all drawings** is a global visibility mode (drawings/indicators/all),
  separate from each drawing's own lock flag.
- **Keep drawing** is a toolbar toggle: if off, a committed drawing returns to
  the cursor; if on, the tool stays armed.

### 3.7 Style defaults

TradingView's drawing defaults are per tool, not one global palette. Width is
2 for all stroked Wave-1 tools; the shared default constant is 2.
“Transparency” is the stored property; effective paint opacity is
approximately `1 − transparency/100` before any explicit alpha color is
applied.

| Tool | Stroke | Width | Fill / background | Text |
| --- | --- | ---: | --- | --- |
| Trendline / ray / arrow | `#2962FF` | 2 | none | 14 px |
| Horizontal line | `#2962FF` | 2 | none | 12 px |
| Vertical line | `#2962FF` | 2 | none | 14 px, vertical |
| Crossline | `#2962FF` | 2 | none | none |
| Parallel channel | `#2962FF` all levels | 2 base/far, 1 inner/median | `#2962FF` 20%; transparency 80 | label 14 px |
| Rectangle | `#9C27B0` | 2 | `#9C27B0` 20%; transparency 50; middle line off | 14 px |
| Ellipse | `#F23645` | 2 | `#F23645` 20%; transparency 50 | 14 px |
| Triangle | `#089981` | 2 | `#089981` 20%; transparency 80 | none |
| Arc | `#E91E63` | 2 | `#E91E63` 20%; transparency 80 | none |
| Polyline | `#00BCD4` | 2 | `#00BCD4` 20%; transparency 80; `filled` false | none |
| Text | none | — | fill off, border off; background `#2962FF` alpha 25 if enabled | `#2962FF` 14 px; wrap off, width 200 |
| Callout | border `#0097A7` | 2 | background `rgba(0,151,167,0.7)`; transparency 50 | white 14 px; wrap off, width 200 |

Line ends are `Normal`, `Arrow`, or `Circle` only. Atlas adds `square`; that is
an Atlas extension, not a TradingView parity claim.

Atlas's single `DEFAULT_DRAWING_STYLE` is materially different: color `null`
resolved from the theme, width 1.5, text size 11, fill opacity 0.1, and
rectangle/triangle/ellipse/channel fills resolved from theme `seriesSoft`/
`accentSoft` rather than per-tool colors. A parity implementation needs a
per-tool default table and a theme-aware resolver, not one global style.

### 3.8 Z-order, groups, and panes

**Z-order**

- Each pane has an ordered source list. Every source has a numeric `zorder`,
  not an integer. New line tools are allocated in 10,000 blocks with 0.001
  fractional steps (`newLineToolZOrder`), normalized on load, and inserted
  above the current visible sources.
- Operations exposed by the API and context menu: bring to front, send to back,
  bring forward, send backward, insert before/after a target. Each is an
  undoable command (`UndoCommand` subclasses in the pane source-order code).
- Paint iterates ascending z-order; hit test walks the same order from the top.
  The object tree shows the same order.
- In the source model, studies and drawings share the per-pane source order, so
  a study can sit above a drawing or vice versa. “Specially z-ordered” sources
  (for example trading objects) are excluded from normal allocation.
- Groups move as a unit: z-order operations gather the group's subtree and
  insert it before/after the target as one command. Members are contiguous.

**Groups**

- Groups are first-class objects with `id`, `name`, `symbol`, optional
  `currencyId`/`unitId`, and optional `parentGroupId`.
- Nested groups are behind `nestedDrawingsGroupsEnabled`: group creation asserts
  that nesting is enabled before accepting a group as a child, and hierarchy
  restore returns early when the flag is off. The flag's default state was not
  captured; treat nesting as feature-gated.
- Line-tool state stores `groupId`. Group state stores `parentGroupId`.
- Groups are created in the Object Tree by selecting drawings/groups,
  right-clicking, and choosing “Create a group of drawings”; groups can be
  dragged into other groups and renamed.
- A group selection behaves like one object for move, delete, copy, z-order,
  and style application. Group transforms apply to the whole subtree; the
  transform pivot/scale is a live-gate item (§9).
- A group cannot span panes; inserting/moving a member into a different pane is
  rejected or performs an explicit pane move.

**Pane-local projection**

- A drawing has an owner source (main series or a study) and therefore a pane.
  Points are stored as bar index + price (+ interval/time for persistence).
- Projection uses the chart time scale and the owning pane's price scale. An
  indicator-pane drawing therefore uses that study's scale, not the main price
  scale.
- Paint clips to the pane rectangle. Horizontal lines extend to pane width;
  vertical lines to pane height; trendlines/channels are clipped by the pane
  box. Drawings do not paint over axis gutters or other panes.
- Moving a drawing between panes is an explicit operation; groups keep all
  members in one pane.
- Drawings attached to a study can be prohibited from alerts if the owner
  source disallows line-tool alerts.

### 3.9 Transactions, undo, and style coalescing

- History is chart-wide (`chartWidgetCollection.undoHistory`), not per drawing.
- Selection changes run inside a `selectionMacro`; z-order operations are
  `UndoCommand`s; group operations and multi-source moves use
  `beginUndoMacro`/`endUndoMacro`.
- Geometry drags use `startChangingLinetool` → `changeLinePoint` →
  `endChangingLinetool`, producing one command for the gesture. Handle edits
  carry the exact `pointIndex` from hit testing.
- Style edits are applied through the property applier; the source/undo model
  supports begin/end-change batching for a slider or color gesture, producing
  one undo step (inferred from the property/undo code, not live-observed due to
  the paywall).
- Cloning by modifier is also a single command; the clone set is the current
  selection plus the source, and the clone is committed only after the 8 px
  movement threshold.
- Undo/redo selection context is part of the command/macro model (observed);
  Atlas currently clears selection on undo/redo. A redo after a new action is
  discarded.

### 3.10 Text and callout specifics

Text and callout are the only tools whose primary content is text. In addition,
several Wave-1 shape/line tools carry inline or settings-driven text labels:
horizontal and vertical lines, rectangle, ellipse, channel label, and trendline
text (the last two were observed as properties/definition views rather than
live inline editing). The shape label text participates in hit testing and is
excluded from fill/edge hit regions where the renderer creates an exclusion
box. Atlas currently exposes text only on `text` and `callout`; `rect`,
`ellipse`, `hline`, `vline`, and `channel` cannot carry a label.

**Text**

- One anchor. Creation opens an inline editor immediately.
- Empty text is removed when the drawing is deselected.
- Word wrap is off by default; when enabled, the wrap width is 200 px and the
  text box exposes one width handle at the right edge.
- Text can be centered on creation (the source has a “center position” path);
  the anchor is the text box's anchor, not its center in all cases.
- Default style is 14 px, blue text, no fill, no border. Optional background
  uses blue with alpha 25; optional border uses cold gray 550.
- The text renderer measures line boxes, line height, line spacing, bold/italic,
  rotation, and an outline border for hover/edit/selection. Hit testing uses
  the measured text box plus padding.

**Callout**

- Two anchors: a tail anchor and a bubble anchor.
- Inline editor on creation; empty text removed on deselect.
- Bubble text is white, 14 px, with a sky-blue border and a 70%-alpha
  sky-blue background; word wrap is off by default and width 200 when enabled.
- The rendered geometry is a leader/tail from p0 to the bubble plus the bubble
  box; hit testing covers the bubble and the tail.

Atlas currently renders callout as a plain leader line plus a single-line chip
at p1 offset `(8,−8)`, with a fixed 44 px minimum width and no wrap, tail
shape, or inline editing. Text is a host prompt, not an in-canvas editor.

### 3.11 Drawing alerts

Alert capability is **per-tool opt-in**, not a line-tool-wide capability.

Observed matrix in the analyzed build:

| Tool | `canHasAlert` | Gate A statement |
| --- | --- | --- |
| Trendline | true | Alertable |
| Horizontal line | true | Alertable |
| Vertical line | true | Alertable |
| Parallel channel | true | Alertable |
| Rectangle | returns the `alerts` feature flag | Alertable only when `alerts` is on (zone alert) |
| Crossline | false | Not alertable |
| Ellipse | no override; base false | Not alertable in analyzed build |
| Triangle | no override; base false | Not alertable in analyzed build |
| Arc | no override; base false | Not alertable in analyzed build |
| Polyline | no override; base false | Not alertable in analyzed build |
| Text | no override; base false | Not alertable in analyzed build |
| Callout | no override; base false | Not alertable in analyzed build |
| Ray | inherited from uncaptured `LineToolTrendLine` base | **Unverified** |
| Arrow | inherited from uncaptured `LineToolTrendLine` base | **Unverified** |

The base hierarchy is fully captured for the “No” rows:
`InplaceTextLineDataSource` → `LineDataSource` → `DataSource`, with
`DataSource.canHasAlert(){return!1}`. No “Yes” override exists in the
ellipse/triangle/arc/polyline/text/callout/circle chunks. Trendline, horizontal
line, vertical line, and channel override to true; rectangle returns the
feature flag; crossline overrides false.

Workflow:

- A line tool can carry an `alertId` in its persisted state. Restore calls
  `restoreAlert(alertId)` only if `canHasAlert()`, the alerts feature is
  enabled, the chart is not read-only, and the chart is not a just-cloned chart.
- `stateForAlert()` returns points, state, type, stable alert id, title,
  interval, optional text, and optional study plots. Rectangle overrides it
  with `ShapeType.Rectangle` and a `rect` containing base time, coordinate
  offsets/prices, and extend flags. This is a zone alert, not just a price line.
- `createLineToolAlertBinding` refuses when the owner source cannot have alerts
  on line tools. The binding synchronizes alert geometry as the drawing moves
  and can remove/detach the alert with the drawing.
- Charting Library shape creation exposes `lock`, `disableSelection`,
  `disableSave`, `disableUndo`, `showInObjectsTree`, `ownerStudyId`, `text`,
  `overrides`, `filled`, and `zOrder: "top" | "bottom"`.

Atlas alerts are `price` or `plot` only. `AlertType` in
`packages/alerts-core/src/types.ts` has no drawing variant, and the chart alert
UI only creates price-line/plot alerts. There is no `Drawing.alertId`, no
`canHasAlert`/`stateForAlert`, and no alert geometry sync when a drawing moves.
Phase 7 is scoped to trendline, hline, vline, channel, and rectangle-when-
enabled; non-alertable tools return `null`/no menu; ray/arrow stay unverified.

### 3.12 Persistence and state shape

- TradingView persists line tools as a map of `sources` keyed by id plus a map
  of `groups`. A source record includes id, type, owner source, points/state,
  z-order, optional group id, symbol/currency/unit, and optional alert id.
- A group record includes id, name, symbol, currency/unit, and optional parent
  group id.
- Points are bar-index + price (+ interval/time). This keeps a drawing attached
  to a bar when data is prepended or when the visible range changes.
- Current-version restore warns/skips sources with no points, and API creation
  validates exact point counts (`Wrong points count for ...`). That validation
  does **not** mean legacy state is never reinterpreted: v1→v2 migration for
  arc and ellipse rewrites a 2-point legacy state into 3 points (the missing
  radius/bulge point is synthesized). Atlas v3 migration must use the same
  precedent: explicit, versioned 2→3 upgrades with a migration record, not a
  silent parse-time reinterpretation.

Atlas persists a v2 `{ version, byKey }` document of flat `Drawing[]` records.
It stores `t` + `price` anchors (no canonical bar index), plus `paneId`,
`zOrder`, `groupId`, `owner`. Those ownership fields round-trip but have no
runtime effect. `core/document.ts` separately embeds drawings in
`ChartDocumentV1` with only a loose `isDrawing` shape check, so workspace loads
can bypass `parseDrawingDocument` validation entirely.

---

## 4. Atlas gap map

### 4.1 Dead ownership metadata today

| Field | Written by | Read by production behavior | Current effect | Required authority |
| --- | --- | --- | --- | --- |
| `Drawing.paneId` | `createDrawing`, `serialize`, `parse` | Nothing in paint/hit/clip | Persist/equality only | Authoritative pane selection for projection, clip, hit, z-order, group validity |
| `DrawingAnchor.paneId` | `createDrawing`, `copyDrawing`, `serialize`, `parse` | Nothing | Persist/equality only | Remove in v3; one pane per drawing is sufficient and avoids ambiguous cross-pane anchors |
| `Drawing.zOrder` | `createDrawing` option, serialize, parse | Nothing; paint/hit use array index | Stale after `reorderDrawing`; reload preserves a lie; stored value is numeric, not integer | Authoritative numeric paint/hit order with 10,000-block/fractional allocation; array order becomes insertion/debug order |
| `Drawing.groupId` | `createDrawing` option, serialize, parse | Nothing | Persist/equality only | Authoritative group membership backed by a group table |
| `Drawing.owner` | `createDrawing` option, serialize, parse | Nothing | Persist/equality only; indicator drawings travel a separate study path | Authoritative owner filter/persistence boundary, or remove from the user record |
| `Drawing.alertId` | absent | absent | No drawing alerts | Add and make authoritative for alert restore/sync |
| `Drawing.revision` | absent | absent | No cache invalidation | Runtime revision for geometry/hit caches (not persisted) |

Note: `DrawingPatch` does not include `paneId`, `zOrder`, `groupId`, `owner`, or
`alertId`. Even the dead fields cannot be updated through the public patch API;
only creation/serialization can set them. Any new authority needs explicit
methods or a widened patch contract.

### 4.2 Gap table

| File/function | Current behavior | Required change | Test |
| --- | --- | --- | --- |
| `src/core/types.ts` `Drawing`, `DrawingAnchor`, `DrawingStyle` | Flat record with dead ownership fields; anchors are `t`+price only | Split persisted record/state from runtime source; add canonical bar index/interval, `paneId`, `revision`, `alertId`; remove anchor-level paneId | Type/round-trip tests; authority mutation tests |
| `src/core/drawings.ts` `DRAWING_TOOLS` | 14 definitions with anchors/shortcut/text flag only | Add per-tool spec: anchors, handle roles, constraints, default style, capabilities, alert capability, pane policy | Spec table tests |
| `src/core/drawings.ts` `DEFAULT_DRAWING_STYLE` | Global theme-derived style, width 1.5, text 11, fill 0.1 | Per-tool defaults resolved against theme; width 2, text 14 (hline 12), per-tool colors/fills | Golden/default tests |
| `src/core/drawings.ts` `drawingCapabilities` | Coarse booleans; text/callout/rect/channel approximations | Capability matrix must match the per-tool spec (fill toggle, middle line, levels, wrap, alerts) | Capability snapshot tests |
| `src/core/drawings.ts` `screenPoints` | One time scale + one price scale; no pane | Project through the drawing's pane and owner scale; return geometry inputs, not just points | Pane projection tests |
| `src/core/drawings.ts` `hitTest` | Single 6 px tolerance; separate approximations for each type; arc sampled from Bézier; ellipse bbox; rect/triangle always fill-hit | Consume `DrawingGeometry`; input-mode tolerance table; fill only when enabled; analytic arc/ellipse; handle targets | Per-tool hit matrix |
| `src/core/drawings.ts` `drawingBounds` | Bounds of anchors only; hline/vline zero-area | Bounds of painted geometry/handles/text | Bounds tests |
| `src/core/drawings.ts` `reorderDrawing` | Moves array position | Reassign authoritative `zOrder` among siblings; group-aware; one transaction | Z-order tests |
| `src/core/drawings.ts` `DrawingEditSession` | One drawing; before/after snapshot | Support group/selection-of-many; keep one transaction per gesture | Multi-drawing session tests |
| History | `CommandStack` removed; chart/drawings use `HistoryPort` transactions, bounds, merge keys/windows, and selection hooks | One history port for all gestures | History fuzz |
| `src/core/drawings.ts` `serialize`/`parse` | v2 flat `byKey`; persists dead fields; no groups table | v3 with per-bucket groups, z-order normalization, anchor index/interval, alert ids; migrate v1/v2 | Migration tests |
| `src/render/renderer.ts` `drawDrawings` | Iterates array order; clips to main pane; no group/z sort | Iterate authoritative z-order per pane; clip each pane; draw group selection once | Paint-order pixels; pane goldens |
| `src/render/renderer.ts` geometry painter | **Removed** `drawDrawingShape`/`fillDrawingShape`; committed and provisional paint use `DrawingGeometry` primitives | Keep one geometry path; no per-tool switch | Per-tool goldens |
| `src/render/renderer.ts` `drawTextLabel` | Single line, fixed min 44×22, no wrap, chip background | Measured multiline text box, wrap, padding, background/border, tail/leader for callout; labels on hline/vline/rect/ellipse/channel | Text/callout and shape-label goldens |
| `src/render/renderer.ts` `drawEndpoint`/`drawArrowHead` | Atlas endpoint decorations; arrowhead fixed size option | Align with line-end enum; arrowhead derived from line width; `square` is extension-only | Endpoint tests |
| `src/chart.ts` `_drawingAt` | Uses `DrawingSource.hitTest` in reverse z-order; geometry tolerance and pane authority | Keep one geometry/hit path | Hit probes |
| `src/chart.ts` `_selectedHandleAt` | Only raw anchors, 10 px, no roles | Use geometry handles (corner/edge/midpoint/radius/opposite-radius/wrap/rotation) with role cursors | Handle probes |
| `src/chart.ts` `_handlePointerDown`/`Move`/`Up` | Body translate by time/price delta; anchor edit by index; no modifiers | Add 45° snap, magnet, clone modifier, marquee, group transform, pane-valid drag; hover state feeds handle visibility | Gesture matrix |
| `src/chart.ts` `_commitDrawing` | Host prompt for text/callout; empty prompt cancels | Create source then inline edit; remove-if-empty; keep-drawing policy | Text/callout tests |
| `src/chart.ts` `moveDrawingOrder`/`bringDrawingForward`/`sendDrawingBackward` | Array-only; `zOrder` unchanged | Update authoritative z-order; group subtree; one command; reload-consistent | Z-order reload test |
| `src/chart.ts` `selectDrawing`, `getSelectionBounds` | Single id; anchor bounds | Selection set + group selection; painted bounds; marquee | Multi-select tests |
| `src/chart.ts` `_renderState` | `screenFor` uses main `priceScale`; `drawings` flat | Per-pane projection map; geometry/source revision; group payload | Pane render tests |
| `src/chart.ts` `_continueDrawing` / `_insideMain` | Creation only inside main pane | Allow pane-local creation; reject cross-pane groups | Pane creation test |
| `src/core/document.ts` `ChartDocumentV1`/`parseChartDocument` | Loose `isDrawing`; no groups; no normalization | Validate through drawing parser; v3 groups; migrate z/pane/group | Workspace round-trip |
| `demo/ui/drawing-settings.js` | 4 tabs, 350 ms debounce, capability hidden controls | Add Visual order, group, alerts, pane, inline text coordination; keep one transaction per gesture | UI transaction tests |
| `demo/ui/context-menu.js` | Single clipboard, array-order visual order, no groups | Group create/ungroup, nested group, multi-selection, alert, pane move | Context-menu tests |
| `packages/alerts-core/src/types.ts` | `AlertType` `price`/`plot` only | Add a drawing operand/type for the confirmed set only (trendline/hline/vline/channel, rectangle flag); stale rules; non-alertable tools return null/no menu | Alert contract matrix tests |
| `tests/unit/drawings.test.ts` | Round-trips `paneId`/`zOrder`/`groupId`/`owner` but does not prove authority; inherits the 2-point ellipse from `DRAWING_TOOL_DEFS`; does not assert quadratic arc construction; no transaction tests | Replace with spec-driven geometry/hit/handle tests; add ownership-authority and transaction tests; add ellipse 4-handle and arc-construction probes | Full suite |

### 4.3 Behavioral deltas that matter most

1. **Geometry truth:** Atlas's ellipse, arc, channel, rectangle, and polyline
   are simplified shapes. Two of them (`ellipse`, `arc`) are different
   constructions, not just missing options.
2. **Hit truth:** Atlas has one 6 px tolerance and duplicated predicates.
   TradingView is 3 px mouse / 13 px touch on lines, with typed targets and
   fill-aware hit regions.
3. **Ordering truth:** Atlas paints/hits array order while persisting an unused
   `zOrder`. Any future sort by `zOrder` will reorder existing charts.
4. **Ownership truth:** `paneId`/`groupId`/`owner` are inert. Multi-pane
   drawings, groups, and script ownership cannot be implemented correctly until
   these fields drive projection, selection, and persistence.
5. **Text truth:** Atlas has a prompt, not an editor; TradingView has inline
   editing, wrapping, empty-removal, measured boxes, and callout bubbles.
6. **Transaction truth:** Atlas has one-drawing edit sessions but no history
   macros; group moves, multi-delete, and z-order need transactions.

---

## 5. Proposed Atlas contracts

These are design contracts, not implemented code. They are shaped to be
internal seams first, then optionally public API.

### 5.1 `DrawingGeometry`

One pure geometry object per drawing per projection. Paint, hit test, handles,
selection bounds, statistics, a11y bounds, and alert geometry all consume it.

```ts
export type DrawingHandleRole =
  | "anchor"
  | "edge-midpoint"
  | "radius"
  | "opposite-radius"
  | "rotation"
  | "wrap-width"
  | "price-offset";

export interface DrawingHandle {
  id: string;
  role: DrawingHandleRole;
  /** Anchor index or role-local index. */
  index: number;
  point: ScreenPoint;
  cursor: PaneCursorType;
  visible: boolean;
  hitRadius: number;
}

export type DrawingPrimitive =
  | { kind: "line"; a: ScreenPoint; b: ScreenPoint; dashed?: boolean }
  | { kind: "ray"; origin: ScreenPoint; through: ScreenPoint }
  | { kind: "arc"; center: ScreenPoint; radius: number; start: number; end: number; clockwise: boolean }
  | { kind: "polygon"; points: readonly ScreenPoint[]; closed: boolean }
  | { kind: "text"; box: DrawingRect; lines: readonly string[]; align: DrawingTextAlign };

export interface DrawingGeometry {
  drawingId: string;
  type: DrawingType;
  paneId: string;
  revision: number;
  /** Projected canonical anchors, in source order. */
  anchors: readonly ScreenPoint[];
  /** Paint primitives in paint order. */
  primitives: readonly DrawingPrimitive[];
  /** Interactive handles, in hit priority order. */
  handles: readonly DrawingHandle[];
  bounds: DrawingBounds;
  /** Optional painted fill region; absent when fill is disabled. */
  fill: readonly ScreenPoint[] | null;
  /** Optional text box / callout bubble. */
  text: DrawingRect | null;
  /** Statistics anchors/labels, already laid out. */
  stats: readonly DrawingStatLabel[];
  /** Everything hit-testable, so paint and hit cannot drift. */
  hitRegions: readonly DrawingHitRegion[];
}
```

`DrawingHitRegion` should be generated from the same primitives, not authored
twice:

```ts
export type DrawingHitTarget = "stroke" | "fill" | "text" | "handle";

export interface DrawingHitRegion {
  target: DrawingHitTarget;
  primitiveIndex: number;
  tolerance: number;       // resolved from input mode by the caller
  handle?: DrawingHandle;
}
```

Recommended API:

```ts
buildDrawingGeometry(
  source: DrawingSource,
  projection: DrawingProjection,
  mode: "paint" | "hit"
): DrawingGeometry;

hitDrawingGeometry(
  geometry: DrawingGeometry,
  point: ScreenPoint,
  input: InputMode
): DrawingHit | null; // highest-priority typed target
```

`DrawingProjection` carries the pane rect, the pane's price scale, the chart
time scale, `indexForTime`/`timeForIndex`, theme, and DPR. The projection is
the only place pane-local scale selection lives.

### 5.2 `DrawingSource`

A source is the identity/ownership envelope around immutable drawing state.
It makes paint, hit, persistence, and alerts agree.

```ts
export type DrawingOwner =
  | { kind: "user" }
  | { kind: "indicator"; studyId: string }
  | { kind: "study"; studyId: string };

export interface DrawingSource {
  readonly id: string;
  readonly type: DrawingType;
  readonly owner: DrawingOwner;
  readonly paneId: string;          // "main" or study pane id
  readonly zOrder: number;          // authoritative within pane
  readonly groupId: string | null;
  readonly revision: number;        // runtime cache key
  readonly state: DrawingState;     // points/style/text/lock/hidden/timeframes/alertId

  geometry(projection: DrawingProjection): DrawingGeometry;
  hitTest(projection: DrawingProjection, point: ScreenPoint, input: InputMode): DrawingHit | null;
  stateForAlert(): DrawingAlertState | null;
  toRecord(): DrawingRecord;        // persistence
}
```

`DrawingState` holds canonical anchors (bar index + price + interval, with `t`
as a persistence fallback), style, text, lock/hidden/timeframes, and alert id.
The source is not a canvas object and must not own DOM or renderer state.

### 5.3 Z-order, group, pane, transaction, and alert design

**Z-order**

- `zOrder` is authoritative; array order is not. Paint sorts by
  `(paneId, zOrder, id)`; hit walks the reverse of the same sorted list.
- Allocate numeric z-order in 10,000 blocks with 0.001 fractional steps; new
  drawings go above the current visible sources in their pane. Normalize on
  load: missing/duplicate `zOrder` gets the prior array index, then compact.
- Operations: `bringToFront`, `sendToBack`, `bringForward`, `sendBackward`,
  `insertBefore`, `insertAfter`, each as one transaction. Groups operate on the
  whole subtree and keep members contiguous.
- Persist `zOrder`; on reload, paint/hit/object-tree order must match the
  pre-reload order. A mutation test must prove that changing `zOrder` changes
  both paint order and hit precedence.

**Groups**

- Add a per-bucket group table:
  `{ id, name, parentGroupId?, paneId, zOrder }`.
- `Drawing.groupId` points at a group; group membership is authoritative.
- Selection is a set of drawing ids and/or group ids. A group selection expands
  to leaves for transforms but paints one group outline.
- Group transform should compute a screen-space bounds/pivot, apply a data-space
  delta to every leaf, and commit one transaction. The pivot/scale rule is
  live-gated (§9) and must not be guessed. Group z-order moves the subtree.
  Group style changes apply to all leaves with a merge key and one transaction.
- Groups cannot span panes. Group creation/ungroup/nesting is explicit.
- Persistence bumps the drawing document to v3 with `{ drawings, groups }` per
  key. v1/v2 migrate by assigning `zOrder` from array order and synthesizing a
  group record for each distinct `groupId` (or clearing invalid group refs).

**Panes**

- `paneId` is authoritative and defaults to `"main"`. A drawing's projection
  uses that pane's rect and price scale.
- Paint clips to the pane rect. Horizontal/vertical/cross lines extend to the
  pane edges; other geometry is clipped by the pane box.
- Creation, hit test, selection, and z-order are pane-local. Cross-pane drag is
  either rejected or becomes an explicit `moveDrawingToPane` transaction.
- Remove `DrawingAnchor.paneId` in v3; one pane per drawing, matching
  TradingView's non-cross-pane model.
- The `owner` field must either filter user vs indicator/study drawings at the
  persistence and hit boundaries, or be removed. Do not keep an inert `owner`.

**Transactions and history**

- Drawing commands run on `HistoryPort` with `beginTransaction(label)`,
  `commitTransaction()`, `abortTransaction()`, and
  `run(command, { mergeKey?, mergeWindow? })`.
- One command per: create, body drag, handle drag, group drag, style gesture,
  z-order op, group create/ungroup, pane move, multi-delete, alert create/
  delete.
- Merge consecutive commands with the same `mergeKey` (for example
  `style:<drawingId>:color`) within a short window or inside an explicit edit
  session. Keep the first `before` and the latest `after`.
- Store selection before/after each transaction so undo/redo restores a valid
  selection. Bounded stack with a memory budget; 10k-operation fuzz must stay
  consistent.
- `DrawingEditSession` becomes a thin façade over a transaction and supports a
  set of drawings, not one.

**Alerts**

- Add a drawing operand to the alert contract, or add `drawingId` to
  `AlertDefinition` with an explicit `AlertType: "drawing"` variant.
- Scope implementation to the confirmed alertable set: trendline, horizontal
  line, vertical line, channel, and rectangle only when the `alerts` feature is
  enabled. Non-alertable tools (ellipse, triangle, arc, polyline, text, callout)
  return `null` and show no alert menu. Ray/arrow remain unverified and are not
  claimed until the base chunk is captured or live-probed.
- `DrawingSource.stateForAlert()` returns shape-specific geometry: confirmed
  line tools return a price line; rectangle returns a zone. Channel's band
  representation is an Atlas design choice to validate, not an observed
  TradingView payload.
- Store `alertId` on the drawing. On move/edit, synchronize geometry; on
  delete, detach or stale the alert. Crossline remains non-alertable.
- Gate on read-only, alerts feature, owner-source `canHasAlertOnLineTools`, and
  stale symbol/timeframe.

---

## 6. Test and golden plan

### 6.1 Unit tests

1. **Spec table test** (`tests/unit/drawing-specs.test.ts`): each of the 14
   tools declares anchors, handle roles, constraints, default style, fill
   policy, wrap policy, pane policy, and alert capability. Assert the table is
   complete and no tool falls through to a default.
2. **Geometry table test** (`tests/unit/drawing-geometry.test.ts`): canonical
   anchors per tool; assert anchor count, primitive kinds, handle roles, bounds,
   fill presence/absence, and text boxes. Include ellipse **4-handle** roles
   (p0, p1, radius p2, opposite-radius p3) and arc circular construction (no
   Bézier control point).
3. **Hit matrix** (`tests/unit/drawing-hit.test.ts`): for each tool, a point on
   the stroke, just inside/outside mouse tolerance, just inside/outside touch
   tolerance, inside fill, on a handle, on text, and outside the pane. Assert
   the typed target and highest-priority drawing. Include the per-renderer hit-band table:
   generic line/vertical `tolerance + lineWidth/2`; polyline
   `max(tolerance, ceil(lineWidth/2))`; channel `tolerance` only; curves
   `curve` tolerance.
4. **Ownership authority** (`tests/unit/drawing-authority.test.ts`): mutate only
   `zOrder` (including a fractional value), `paneId`, `groupId`, `owner`,
   `alertId`, and assert an observable behavior change. This is the regression
   test for dead metadata.
5. **Persistence migration** (`tests/unit/drawing-document.test.ts`): v1/v2 →
   v3; z-order normalization; group table; duplicate ids; unknown types;
   malformed points; stale group refs; alert id round-trip. Add explicit v1
   arc/ellipse **2→3** migration examples and assert the migration record.
6. **History** (`tests/unit/drawing-history.test.ts`): transaction commit/abort;
   merge windows; group transform one undo; multi-delete one undo; selection
   restoration; 10k randomized ops with groups and z-order invariants.
7. **Text/callout** (`tests/unit/drawing-text.test.ts`): wrap measurement, empty
   removal, callout tail/bubble bounds, inline edit commit/cancel.
8. **Alerts** (`tests/unit/drawing-alerts.test.ts`): alertable matrix only —
   trendline, hline, vline, channel, rectangle (feature flag); assert null/no
   menu for ellipse, triangle, arc, polyline, text, callout, crossline; assert
   ray/arrow stay unverified.

### 6.2 Integration tests

- `tests/integration/drawing-pane.test.ts`: main + two study panes; create in
  each; resize/reorder/collapse panes; scroll/zoom; assert projection and clip
  against the expected pane rect and price scale; cross-pane move is one undo.
- `tests/integration/drawing-zorder.test.ts`: three overlapping shapes; assert
  paint order via pixel probes and hit order via highest-priority target; bring/send/
  forward/back; fractional `zOrder`; reload normalization; group subtree moves
  together.
- `tests/integration/drawing-multiselect.test.ts`: Ctrl/⌘-click, marquee,
  group create, group move, group delete, one undo each; mixed source/group
  selection is rejected.
- `tests/integration/drawing-persistence.test.ts`: workspace `ChartDocumentV1`
  round-trip through the strict drawing parser; no dead fields survive without
  authority; v3 document loads in the chart and demo.
- `tests/integration/drawing-alerts.test.ts`: create/move/delete drawing alert
  for trendline/hline/vline/channel and rectangle (flag on); alert follows
  geometry; stale after delete; crossline and non-alertable tools have no alert
  entry.
- `tests/integration/drawing-stress.test.ts`: 500 drawings, 10k random hit
  probes, 10k undo/redo fuzz, no throws and no unbounded memory growth.

### 6.3 Golden matrix

Per-tool states: committed, selected, hovered anchor, **hover-only (not
selected)**, locked, hidden, and in-progress preview. Add an ellipse
opposite-radius handle hover/selected case. Baseline matrix:

- 14 tools × 7 states × DPR 1/2 × dark/light = 392 images at 1440×1000.
- DPR 3 and 800×600 subset on 14 representative tools (one per family) = 28
  additional images; plus 4 ellipse opposite-radius hover/selected images.
- Pane matrix: 4 representative tools in main/study panes, 3 pane heights.
- Group matrix: 3 overlapping shapes + a group selection + z-order variants.

Golden rules:

- Pixel/SSIM tolerance documented per scenario; no screenshots from TradingView
  are stored or compared. Goldens are Atlas-only behavior records.
- Every golden has a companion geometry/hit probe so a visual change without a
  geometry change fails.
- Selected/locked/hidden/preview states are separate images; do not hide state
  differences in one fixture.

### 6.4 Browser and a11y probes

- Keyboard-only: select each tool by shortcut, place anchors with Space/Enter,
  finish polyline with Enter, cancel with Escape, delete, undo/redo, group move.
- Focus/announce: tool selection, anchor placement, selection change, lock/hide,
  z-order, group create/ungroup, alert state.
- Hover-state assertion: hover a drawing without selecting it; assert handles
  and hover cursor appear, a locked drawing shows no editable handles, and a
  hidden drawing is not hit.
- Pointer matrix: mouse, touch, pen; drag threshold; pointercancel; window blur;
  lost capture; no stuck drag or preview.
- DPR 1/2/3: integer device bounds, crisp odd/even strokes, no bitmap stretch.
- Reduced motion: no inertia/preview animation dependency.

### 6.5 Acceptance thresholds

- One `DrawingGeometry` consumed by paint/hit/handles/bounds/stats; no duplicate
  per-tool switch remains in production.
- Every persisted ownership field has a mutation test proving runtime authority.
- Z-order paint/hit/reload agree for overlapping shapes and groups; numeric
  allocation and fractional steps normalize deterministically.
- 14 tools pass per-tool geometry/hit/handle probes in mouse and touch modes;
  ellipse's opposite-radius handle is exercised.
- Drawing alerts exist only for the confirmed set; non-alertable tools return
  null and show no menu.
- One undo per gesture/group/style; 10k fuzz passes; 500-drawing stress within
  the T03 frame budget (baseline 2.6 ms/100 drawings; set the 500 target with
  T03, not in isolation).
- Wave 1 goldens reviewed; no Wave 2–4 tool is claimed.

---

## 7. Implementation plan (not implemented)

### Phase 0 — Freeze and evidence closure

- Add a logged-in drawing capture to close the live-observation gap. Do not
  bypass the paywall with an unauthenticated session.

**Live-gate checklist** (each item names the test/golden it unlocks):

| Live probe | Test/golden |
| --- | --- |
| Group move with two differently sized drawings; record pivot/scale and undo count | `drawing-multiselect` group-transform test; group pivot golden |
| Settings dialog tabs/labels/order capture | `drawing-settings` snapshot test; settings-tab golden |
| Hover (not selected) and selected visual states for each family | hover/selected golden matrix; hover-state assertion in §6.4 |
| Lock/hide plus object-tree restore path | locked/hidden hit matrix; object-tree restore golden |
| Ray/arrow alert menus; text/callout alert menus | alert matrix test; alert-menu golden |

- Freeze the 14-tool spec table and v3 document shape.
- Add the evidence gate checklist to this dossier; independent verifier replays
  at least the anchor-count, tolerance, ellipse/arc, and z-order checks.
- **Exit:** evidence gate PASS; no source changes.

### Phase 1 — Contracts and adapters (no behavior change)

- Add `src/core/drawing-specs.ts` (per-tool spec), `drawing-geometry.ts`,
  `drawing-source.ts`, and a runtime `revision` field.
- Adapt existing `Drawing` records into sources at the chart boundary.
- Keep the old renderer/hit test as the only implementation initially; assert
  the new geometry matches the old for the subset where they agree.
- Add migration scaffolding for v3 but keep writing v2 until Phase 3.
- **Exit:** typecheck; new unit specs; no visual diff.

### Phase 2 — Geometry unification

- Drive `drawDrawings`, `_drawingAt`, `_selectedHandleAt`, `getSelectionBounds`,
  stats, and a11y bounds from `DrawingGeometry`.
- Delete the duplicate per-tool hit predicates and the duplicate shape switch.
- Implement the input-mode tolerance table and typed hit targets.
- Match current visuals first for unchanged tools; then fix ellipse/arc/channel/
  rectangle/polyline geometry.
- **Exit:** paint/hit parity probes; no duplicate geometry path; current goldens
  updated only for intentional geometry fixes.

### Phase 3 — Ownership authority

- Make `paneId`, `zOrder`, `groupId`, and `owner` authoritative.
- Add the per-bucket group table and v3 document; migrate v1/v2.
- Migration tests: v1 2-point arc/ellipse → 3-point with the synthesized
  radius/bulge point and a migration record; v2 ownership fields normalized;
  no silent parse-time reinterpretation.
- Implement pane-local projection/clip; remove anchor-level `paneId`.
- Implement z-order operations and group subtree ordering; update reload.
- **Exit:** ownership mutation tests; z-order reload test; multi-pane render
  tests; v3 round-trip.

### Phase 4 — Wave-1 tool completion

- Ellipse: 3-point rotated ellipse, Shift circle, 4 handles (axis p0/p1, radius
  p2, opposite-radius p3), with role-based resize cursors; the exact
  opposite-radius cursor token is live-gated.
- Arc: 3-point circular arc with fill.
- Channel: 7 levels, median, extend, fill, ratio labels, price offset.
- Rectangle: 8 handles, middle line, text, extend.
- Polyline: variable finish, close-on-first, fill, min distance, dot case.
- Hline/vline/cross: axis labels, inline text, pane-width/height handles.
- Arrow: line-end decorations consistent with the line-end enum.
- Text/callout: inline editor seam, wrap, measured box, empty removal, callout
  tail/bubble.
- **Exit:** authorized geometry, hit, and committed-state goldens for all 14
  tools. Deferred hover/selected/settings/lock-hide UI goldens are tracked
  separately under §10 and are **not** Phase 4 exit criteria.

### Phase 5 — Interaction and grouping

- 45° snap, magnet, min-distance, clone modifier, marquee/multi-select.
- Group create/ungroup/nest, group transform, group style, group z-order.
- Handle roles/cursors, keyboard creation, keep-drawing policy.
- **Exit:** gesture matrix; no stuck drag/preview; group undo tests.

### Phase 6 — Transactions and style coalescing

- History transactions/macros, merge keys/windows, bounded stack.
- One undo per gesture/group/style; selection restoration; redo invalidation.
- Replace UI debounce-only coalescing with explicit edit sessions.
- **Exit:** history fuzz; UI transaction tests; 10k operations.

### Phase 7 — Drawing alerts (confirmed set only)

- Extend the alert contract with a drawing operand/type; add `alertId`.
- Implement `stateForAlert`, line/zone/band geometry, sync on move, stale on
  delete, crossline rejection, owner-source gating.
- Cover only trendline, horizontal line, vertical line, channel, and rectangle
  when the `alerts` feature is on. Do not add alerts for ellipse, triangle, arc,
  polyline, text, or callout. Leave ray/arrow unverified.
- Add the drawing alert UI and history integration for the confirmed set.
- **Exit:** alert contract tests; UI round-trip; no orphan alerts; no alert menu
  on non-alertable tools.

### Phase 8 — Quality and cutover

- Complete goldens (states/DPR/themes/panes/groups), a11y, stress, perf.
- Update demo to public package APIs only; remove dead fields and old code.
- Independent verifier runs the three key checks and signs the dossier.
- **Exit:** T08 gate; Wave 2–4 explicitly not claimed.

### Sequencing constraints

- Phase 2 must precede Phase 4/5; otherwise every tool fix lands twice.
- Phase 3 must precede pane-local creation and group transforms.
- Phase 6 must precede group/multi-select UX, or undo will be wrong.
- Phase 7 depends on Phase 3 (pane/owner) and Phase 6 (transactions).
- Do not start Wave 2 tools before the 14-tool geometry and ownership seams are
  stable.

---

## 8. Acceptance evidence (analysis round)

### Commands and results

- `git status --short` at `0392189`: the worktree contains unrelated
  modifications (source/renderer/demo/tests) made by another process, plus
  pre-existing untracked execution-board/parity/script files. This round
  added only `docs/parity/T08-drawings.md`; no source, test, config, or
  `apps/web` changes were made. All Atlas citations use
  `git show 0392189:<path>`.
- Correction round: read `docs/parity/reviews/T08-analysis.md`; applied its
  P0/P1 corrections to this dossier. No source, test, config, `apps/web`, or
  live-capture changes were made.
- REA baseline analysis: `ev_e8aa27ac…` / view `ev_b48b…`; root artifact
  `ba1ba1cf…`; 3 sources, 330 modules, 375,019 AST nodes; coverage partial.
- REA tool-chunk analysis: `ev_bab19bf0…` / view `ev_d5ef1dcd…`; 11 sources,
  59 modules, 42,452 AST nodes; coverage partial.
- Focused provenance reruns: 13-source tool set
  `ev_9200244839f471b751df21a094d623e28d9f41290ddc90ca511643e2b5c0e9c3`
  (view `ev_b1144a40…`) adds `37225` and circle; `22240` focused
  `ev_35fb2236…`; `98550` focused `ev_ce3e57ec…`. See §2.3.
- Live capture: 366 JS responses; toolbar groups/menus observed; anonymous
  drawing creation blocked by modal; `getAllShapes()` empty; no bypass.
- Lazy tool files: 16 files in `tools/`; 11 captured in `network3` and analyzed
  by the 11-source REA run; all 16 SHA-256 pinned in §2.3.

### Perf numbers

- Prior Atlas probe: 100 drawings paint ≈2.6 ms; hit ≈0.068 ms/call
  (`docs/reviews/plot-drawing-architecture.md`). No new perf run this round;
  use as baseline, not as the 500-drawing gate.

### Visual/DPR/a11y results

- No Atlas visual changes this round.
- No Atlas DPR/a11y run this round.
- TradingView live screenshots are local-only and are not committed.

### Analysis gate status

- Dossier exists and has an evidence table: **yes**.
- Gate A P0/P1 corrections: **landed**; four non-blocking errata applied.
- Live creation/edit evidence: **blocked by paywall** (see §2.4); live-only
  items remain live-gated in §9.
- Evidence gate: **conditional Gate A PASS (final); errata applied**. The full
  parity/live-only gate remains blocked on the items in §9/§10.

---

## 9. Unknowns and residual risk

`Live gate` means the item is **not a behavior fact** in this dossier. The
affected parity/UI work is blocked until a logged-in capture or an explicit
product decision is recorded. `Accepted static` means the item is sufficiently
pinned for the authorized phases; exact visual parity may still need live.

| Unknown | Gate A status | Why it matters | Next probe / decision |
| --- | --- | --- | --- |
| Logged-in creation/editing behavior for all 14 tools | Live gate | The primary live evidence is blocked; anchors are from code, not observed UX | Authenticated browser session; capture creation, handles, hover, selection, settings |
| Hover (not selected) and selected visual states | Live gate | Handle visibility model is static, but exact hover outline/price labels are not observed | Hover-only and selected golden matrix; hover-state assertion in §6.4 |
| Settings layout/labels/tab order | Live gate | Atlas must not claim TradingView settings parity without a capture | Settings tab/label snapshot test; settings golden after live |
| Object-tree visual order and drag reorder | Live gate | Numeric z-order is static; object-tree UI order/restore needs live | Z-order mutation test; object-tree golden after live |
| Lock/hide + object-tree restore path | Live gate | Hit/global modes are static; restore UI is not observed | Locked/hidden hit matrix; object-tree restore golden after live |
| Group transform pivot and rotation rules | **Blocked** (live gate) | Must not guess the transform math/pivot | Live group move with two differently sized drawings; record pivot/scale and undo count; **or** explicit Atlas product decision |
| Text/callout alert support | **Resolved static for analyzed build: no** | No `canHasAlert` override; base false | Keep `stateForAlert()` null and no alert menu; live only if product decides to add it |
| Ray/arrow alert support | Unverified (live gate) | Their `LineToolTrendLine` base chunk is uncaptured | Live alert-menu probe or capture the shared base chunk; do not claim “yes” |
| Polyline settings tab absence | Live gate | No settings capture; `_coordinatesPropertyDefinitions` returns null in code, but UI parity is unobserved | Settings tab/label capture; settings snapshot test |
| Exact anchor-handle hit sum | Accepted static | Radius 6/13 and anchor tolerance 2/13 are static; the anchor renderer's hit predicate was not executed | Live handle probe or focused renderer execution |
| Exact ellipse opposite-radius `PaneCursorType` token | Live gate | The role/resize behavior is present, but the cursor enum token is not enumerated in captured evidence | Hover-cursor capture or explicit product decision; do not guess the token |
| Magnet thresholds and snap-to-indicators | Live gate for exact parity | Atlas has no magnet model | Implement Atlas-defined magnet; live weak/strong/indicator probes before parity claim |
| Exact 45° snap math (screen vs price/time) | Live gate for exact parity | Availability is static; exact math is not | Live Shift-drag at multiple scales; compare anchor coordinates |
| Style coalescing window and property merge semantics | Live gate for exact parity | Batching exists; exact undo boundaries need live | Live slider drag + undo count; one-undo-per-gesture tests |
| Pane assignment rules for study-attached drawings | Partial live gate | Owner/pane model is docs+code; exact study-pane scale/clip is unobserved | Main + 2 study pane projection/clip tests; live RSI-pane probe |
| Whether studies and drawings truly interleave in one z-order | Live gate | Affects overlap parity; Atlas paints separate layers | Live overlap study/drawing; object-tree order; pixel probe |
| Website build vs Charting Library contract differences | Accepted static distinction | Shape names/contracts are shared, not identical builds | Keep the distinction; pin both artifact builds |
| Future whitespace and bar-index anchoring | Accepted design risk | Atlas stores timestamps; TV stores index+price | Live draw into future space; scroll/reload/prepend data; v3 anchor design |
| Alert stale/ownership rules when attached to a study | Partial static | Needed for production-grade alerts; binding code is captured | Focused artifact trace + live probe |

Residual risk after correction: moderate on exact geometry constants
(code-read, not executed); high on live-only UX details (hover/selection,
settings, object-tree/lock-hide restore, group transform); low on tool
inventory, anchor counts, handle counts/roles, default colors, z-order
allocation, and the Atlas gap map.

---

## 10. Scoped disposition (conditional Gate A)

**Authorized (conditional pass; scope unchanged)**

- Phase 1 contracts (`DrawingGeometry`/`DrawingSource`, spec table, v3 shape).
- Phase 2 geometry unification for the statically confirmed constructions:
  ellipse (3 source points, 4 handles), arc (circular, 3 points), channel (3
  points/6 handles/7 levels), rectangle (2 points/8 handles), polyline
  (variable/close-fill), plus the simple line tools.
- Phase 3 ownership authority with **numeric z-order**, pane/group/owner
  authority, and v1/v2→v3 migration.
- Static hit-target model, handle counts/roles, and dead-metadata gap map.
- Phase 7 may proceed only for the confirmed alertable set
  (trendline/hline/vline/channel; rectangle when the `alerts` flag is on).

**Blocked**

- Phase 4 hover/selection/settings/lock-hide **UI parity**.
- Phase 5 group transform/marquee/magnet/45° **exact parity**.
- Phase 7 alerts for non-alertable tools and text/callout.

**Condition:** the blocked items require a logged-in live capture or an
explicit product decision recorded in the execution board. Non-alertable tools
must remain non-alertable in the analyzed build; ray/arrow stay unverified
until their base chunk is captured or live-probed.

---

## 11. Verifier verdict

**Verdict:** CONDITIONAL PASS (final) — errata applied; authorized/blocked
scope in §10 unchanged.  
**Checked by:** independent verifier (conditional Gate A re-check, final)  
**Date:** 2026-10-24  
**Corrections landed:** P0-1 through P0-10 and P1-1 through P1-6 in
`docs/parity/reviews/T08-analysis.md`, plus the four non-blocking errata.  
**Discrepancies:** none blocking; live-only items remain deferred exactly as
scoped in §10.  
**Repro commands:** see §2.1 and §8; raw evidence paths are git-ignored.  
**Accepted residual risks:** hover/selection visuals, settings layout,
object-tree/lock-hide restore, anchor hit sum, exact ellipse
opposite-radius cursor token, magnet thresholds, exact 45° math,
style-coalescing boundaries, study-pane exact clip.  
**Rejected / blocked:** group transform pivot, text/callout alerts,
ray/arrow “yes,” integer z-order, 3-handle ellipse, blanket `max` hit formula,
unscoped “no silent reinterpretation.”

---

## 12. T08a — Shared geometry and ownership authority

**Status:** committed (`600f3e7`).

**Scope:** core-only contracts, geometry, ownership, z-order, migration, and
tests. No `chart.ts`, renderer, UI, T03/T05/T07, or live-parity changes.

### Files

- New `src/core/drawing-geometry.ts`: pure pane-local geometry, primitives,
  handles, bounds, stats, hit regions, hit testing, and Wave-1 geometry specs.
- New `src/core/drawing-source.ts`: `DrawingSource`, pane/group/owner/revision
  authority, numeric z-order allocation/normalization, and source hit/items.
- `src/core/drawings.ts`: ellipse spec now 3 anchors; optional ownership fields
  in `DrawingPatch`, creation, equality, serialization, parsing; legacy
  arc/ellipse point migration.
- `src/core/document.ts`: workspace drawing buckets use the same legacy
  arc/ellipse point migration.
- `src/core/types.ts`: optional `parentGroupId` and `filled`; owner now includes
  `"study"`; numeric z-order comment.
- `src/core/index.ts`: exports the new geometry/source modules.
- Tests: `tests/unit/drawing-geometry.test.ts`,
  `tests/unit/drawing-source.test.ts`, and extended
  `tests/unit/drawings.test.ts`.
- `scripts/verify.mjs`: demo verifier's ellipse sequence now supplies 3 anchors.
  This is test harness data, not UI/source behavior.

### Geometry contract

`buildDrawingGeometry(drawing, projection, options)` returns one
`DrawingGeometry` containing:

- projected anchors;
- paint primitives (line/ray/polyline/box/ellipse/arc/arrow/text);
- interactive handles with roles and cursors;
- clipped bounds and pane clip;
- fill polygon and text box;
- anchor stats;
- hit regions.

`hitTestDrawingGeometry(geometry, point, options)` walks the same primitives and
regions. `DrawingSource.geometry()`, `.items()`, and `.hitTest()` are the
ownership-aware seam; T08d wired them into paint, render-source hit testing, and
controller hit testing.

Authorized Wave-1 constructions:

| Tool | Geometry |
| --- | --- |
| Ellipse | 3 source points (axis p0/p1, radius p2); 4 handles including derived opposite-radius p3; rotated ellipse. The opposite-radius cursor uses a neutral geometry cursor; the exact TradingView `PaneCursorType` token remains live-gated. |
| Arc | 3 points; circular arc through the points (no Bézier control point); arc fill |
| Channel | 3 points; 7 ratio levels; 6 handles; base/far/median roles; fill |
| Rectangle | 2 points; 8 handles; box + fill |
| Polyline | variable points; `filled` closure; close/min-distance thresholds |
| Text/callout | measured text boxes; callout tail + bubble; handles per source model |
| Simple lines | pane-clipped hline/vline/cross/trendline/ray/arrow |

### Ownership, z-order, and pane contract

- `DrawingSource` exposes `paneId`, numeric `zOrder`, `groupId`,
  `parentGroupId`, `owner`, and `revision`.
- `paneId` defaults to `"main"`; geometry is hidden and empty when the drawing
  belongs to another pane.
- Numeric z-order: `DRAWING_Z_ORDER_BLOCK = 10,000`,
  `DRAWING_Z_ORDER_STEP = 0.001`, `nextDrawingZOrder`,
  `normalizeDrawingZOrder`, `zOrderBetween`, `compareDrawingZOrder`, and
  `sortDrawingSources`.
- Projection is pane-local: the caller supplies the pane rect plus the pane's
  time/price scales. Line primitives are clipped to the pane; closed shapes
  carry `clip` for consumer clipping.
- Group ancestry is exposed through `groupId`/`parentGroupId` and the
  `groupParentId(source, groups)` helper.
- `owner` authority supports `"user"`, `"indicator"`, and `"study"`.

### Migration rules

The drawing document wire version remains **2** to avoid a compatibility break.
`parseDrawingDocument` upgrades legacy v1/v2 records with exactly two
arc/ellipse points:

- **Ellipse:** keep p0/p1 and synthesize an adjacent-corner radius point p2 so
  the record becomes a valid 3-point ellipse. This is a normalized, best-effort
  migration; the old axis-aligned bounding-box appearance is not guaranteed
  pixel-identical.
- **Arc:** keep p0/p1 and add a bulge point at the chord midpoint plus 10% of
  the chord's price span (or a small absolute offset when the chord is flat).
- Modern 3-point records are left unchanged.
- The migration is deterministic and tested for both document versions.

The future v3 group table remains a Phase 3 follow-up; T08a does not change the
wire version.

### Verification

- T08a-specific tests: `drawing-geometry` 15/15, `drawing-source` 9/9,
  `drawings` 16/16 pass (40 tests).
- Full package test: 67 files, 506 tests passed.
- `pnpm --filter @terminal/charts typecheck`: passed.
- T08a-only `demo:check`: passed in a clean worktree: build 594.7 KiB
  (608,922 bytes), budget 600 KiB; demo verify exit 0.
- Current combined T08a+T07b worktree builds 611.4 KiB (626,095 bytes), which
  exceeds the committed 600 KiB demo cap. This overage is T07b's, not T08a's;
  see the budget decision below.

### Bundle budget decision (A: retain the committed 600 KiB cap)

`check-size.mjs` is reverted to **600 KiB**; T12's committed demo budget remains
authoritative. Measurements from clean worktrees:

| Tree | Bytes | KiB | Delta |
| --- | ---: | ---: | ---: |
| `257abaf` baseline | 607,548 | 593.3 | — |
| T08a only (baseline + this track) | 608,922 | 594.7 | **+1.4 KiB** |
| T08a + T07b combined worktree | 626,095 | 611.4 | **+16.8 KiB from T07b** |

T08a therefore fits the 600 KiB demo gate with about 5.3 KiB headroom. The
combined 611.4 KiB result is **not attributable to drawing geometry**: the new
geometry/source modules add ~1.4 KiB minified and their symbols are absent from
the demo bundle. T07b must resolve its 16.8 KiB overage under its own budget
decision; the separate core bundle gate (T12) is unchanged.

### Blocked scope (unchanged)

No live hover/selection/settings/lock-hide UI parity, group transform, marquee,
magnet, 45-degree exact parity, or drawing-alert UI was implemented. Those remain
blocked per §10.


## 13. T08b — Geometry-native paint and hit integration (2026-10-25)

Implemented:

- `renderer.drawDrawings` now builds committed drawing geometry with the shared
  `buildDrawingGeometry` projection and paints line/polyline/ellipse/arc/box/
  text/arrow primitives. Selection underlay, endpoint decorations, style stats,
  and handles use the same geometry.
- The renderer projection measures text with the live canvas context so text and
  callout boxes use the same width for paint and hit testing.
- `AtlasChart._drawingAt` now calls `hitTestDrawingGeometry`; `_selectedHandleAt`
  uses geometry handles and only exposes handles backed by source anchors.
- Geometry stats are filtered by `showPriceLabels`, `showMiddlePoint`,
  `showPriceRange`, and `showPercentChange`, preserving the pre-T08b style gates.
- Added a chart-level ellipse hit test using a three-anchor ellipse edge; the old
  raw-anchor path could not select this shape.
- Regenerated only `tests/visual/baselines/chromium/drawing.png` for the
  intentional geometry-native path (subpixel AA, same visible result).

Verified: typecheck; **69 files / 522 tests**; `demo:check` **621.3 KiB / 640**;
visual smoke **5/5**. Preview parity was closed by T08c.


## 14. T08c — Pending preview and tool hints (2026-10-25)

Implemented:

- `PendingPreview` now carries data-space anchors (committed anchors plus the
  live pointer anchor) instead of a screen-point list. `AtlasChart` builds them
  through the same `_dataPointAt` projection used for committed placement.
- `drawDrawings` builds the pending shape with `buildDrawingGeometry` and paints
  it with the preview style (dashed accent, no fill). Partial shapes use
  `provisional: true` construction geometry (anchor ring for one point, polyline
  for two), so there is no second painter or fallback path.
- Ellipse/arc/channel previews now match the committed three-anchor geometry;
  previously ellipse ignored the radius anchor and arc used a quadratic curve.
- Removed the production `drawDrawingShape`/`fillDrawingShape` switches and the
  old `core/drawings.ts hitTest` switch. Chart hit testing, render-source hit
  testing, paint, preview, handles, and bounds all use geometry.
- Meridian tool hints now read `anchors`, `variable`, and `requiresText` from
  `DRAWING_TOOLS` instead of a hardcoded two/three-point list. This fixes ellipse
  (three), hline/vline/cross (one), and keeps text/polyline wording correct.
- `demo:verify` asserts the hint anchor count for all fixed-anchor tools.

Verified: typecheck; **70 files / 534 tests**; `demo:check` **625.5 KiB / 640**;
visual smoke **5/5**. Manual Meridian runs confirm the partial ellipse preview is
a construction line with an anchor ring, and the three-anchor preview matches the
committed ellipse and handle placement.


## 15. T08d — DrawingSource wiring (2026-10-25)

- `drawDrawings` iterates `createDrawingSources(drawings)` in z-order and calls
  `source.geometry(projection)` for paint. Missing z-order falls back to array
  position; the source owns pane/group/owner/revision identity.
- `AtlasChart._drawingAt` and the render-source drawing hit path use
  `DrawingSource.hitTest` in reverse z-order.
- `DRAWING_ITEMS` derives from the same sorted sources.
- Added source-order coverage for missing z-order and explicit z-order.

Verified: typecheck; **70 files / 535 tests**; `demo:check` **626.9 KiB / 640**; visual smoke **5/5**.
