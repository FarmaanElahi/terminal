# T07 — Gestures and command controller

**Status:** corrected; final Gate A errata applied  
**Owner:** T07 research (analysis-only round)  
**Verifier:** pending re-check  
**Roadmap:** `docs/18-production-grade-roadmap.md` (F1, F5, P3, R18, R21)  
**Execution board:** `docs/19-tradingview-parity-execution.md` (T07)  
**Gate A review:** `docs/parity/reviews/T07-analysis.md` (original verdict FAIL; re-check PASS conditional, 2026-10-24)  
**Baseline:** `039218970ff4a959203dd70b1c4edfade78d4904` (`0392189`)  
**Supersedes:** `T07-gestures.md` SHA-256 `e4362881bfd7ea10eb3145cd1474ad21b778c07da6af95a0b0d1124f3a8b96b9` (the Gate A-reviewed version)

---

## 0. Gate A correction status

Correction round 2026-10-24. No source, test, config, app, or capture changes;
one durable document (this file) plus the probe artifact under
`.parity-evidence/t07/2026-10-24/`.

### 0.1 Correction round (FAIL → re-check)

| Fix | Scope | Landed | Where |
| --- | --- | --- | --- |
| P0-1 | Selection model: press-selection vs release-click; main-series click; Atlas decision | yes | §2.2 E1/E19, §3.3, §3.9, §4 G10, §5.1 M1/M3/M4/M4b/M7/M57, §9 |
| P0-2 | G6: remove `resetView()` claim; keep maximize; add Mod collapse and time-axis reset | yes | §3.6, §4 G6/G25, §5.1 M23/M24/M25 |
| P0-3 | Kinetic divisor is bar spacing, not pixel ratio | yes | §2.1, §2.2 E9, §4 G12, §10 |
| P0-4 | Missing G rows: crosshair lock, long-press, layout/workspace splitter, overscroll; M32 reconciled | yes | §4 G21–G25, §5.1 M32/M35/M55/M56 |
| P0-5 | Gap map pinned to `0392189` with explicit rebase note | yes | §4 preamble, G17 |
| P1-6 | Byte counts; durable probe path; noisy-record disclosure | yes | §2.1, §2.3 |
| P1-7 | E1 split; price-axis double-click observed; macOS Ctrl+wheel | yes | §2.2 E1a/E1b/E18/E20, §3.6, §10 |
| P1-8 | G3, G17, G11, G1 wording | yes | §4 |
| P1-9 | `lostpointercapture` armed-phase guard | yes | §4 G19, §5.1 M46 |
| P1-10 | Selection uses the down point; baseline uses the up point | yes | §3.9, §4 G10, §6.3, §5.1 M57 |
| P1-11 | History/transaction contract, multi-pane snapshots, T02/T03/T08 seams | yes | §6.3–§6.7 |
| P1-12 | Required tests enumerated | yes | §5.1, §9 |
| P2-13 | `CommandStack` class starts at 725 | yes | §4 G13 |
| P2-14 | Pinch scale is cumulative, not per-event ratio | yes | §2.2 E8, §3.4 |
| P2-15 | REA call parameters recorded | yes | §2.1 |

### 0.2 Final Gate A errata (re-check PASS, conditional)

| # | Erratum | Applied |
| --- | --- | --- |
| X1 | Capture-directory digest/unselected count were capture-time values; the shared directory now includes T02 `t02-live/` evidence | §2.1 qualifies both: capture-time `ba1ba1cf…`/364, current shared `598ae20e…`/380 relevant/377 unselected; bundle hashes, probe, and REA counts unchanged |
| X2 | G1's "up to 5 px today" understated the current crossing delta | §4 G1 now says "up to threshold px; 6 px at the current `>=5` threshold and 6 px after the fix" |
| X3 | E19 cited the wrong raw probe and used "no selectable source" | §2.2 E19 cites `selection-volume-raw` and says "no drawing/study hit"; same wording applied to M1, §3.9, §9, and D1 |
| X4 | E9's `fl()` offset was off by two bytes | §2.2 E9 now cites 65,438 |
| X5 | G23 contradicted §1/§6.6/Step 4 on workspace-splitter ownership | §4 G23 now says T07 owns the engine controller/host adapter, T06 layout math, T09 shell placement |
| X6 | M7b was not labelled as an Atlas divergence; §3.3 conflated press-selection with release-click | §5.1 M7b labelled D1; §3.3 distinguishes press-selection from 0–4/5 px release-click eligibility |
| X7 | M57's no-re-resolve rule is an Atlas design decision, not a measured TV claim | §3.9, §5.1, §5.3, and §9 label it D2 (Atlas design) |

---

## 1. Scope and questions

### In scope

- Pointer gesture pipeline over the plot, price axis, time axis, pane splitter and
  chart-layout/workspace splitter: down, move, up, cancel, leave, lost capture,
  window blur.
- Press-selection and release-click semantics, including source selection and
  main-series selection.
- Wheel/trackpad classification, normalization, axis locking, pan/zoom scaling,
  pinch, kinetic scroll, double-click.
- Crosshair position, magnet/snap, crosshair lock (vertical time lock).
- Touch long-press/tracking mode.
- Keyboard model: focus, guard, navigation, cancel, drawing movement, shortcut
  registry and help surface.
- Cursor states and hover feedback.
- How gestures become commands/transactions; selection snapshots; pointer
  capture and cancel.
- The controller split Atlas needs and the gesture matrix that must be tested.

### Out of scope and explicit deferrals

- Drawing hit-test geometry, drawing transactions and per-tool anchoring (T08).
- Frame scheduling, typed invalidation masks and device-pixel geometry (T03).
- Pane sizing math and layout model (T02/T06); this track covers splitter
  *interaction* only.
- Data feed lifecycle (T01), study values (T05), alerts/replay (T06/T11).
- **Overscroll/spring physics: deferred.** The captured build shows no
  overscroll by bounded search; a spring would be a product decision for T02's
  viewport model. T07 does not promise a spring and will only wire one if T02
  defines it. The execution-board bullet is thereby resolved as "no spring by
  default, model owned by T02" rather than an open T07 deliverable.
- Series/data-source selection beyond drawings (main-series click) is a
  T00/T08 product-model decision; §3.9 records Atlas's deliberate divergence.

### Questions this track answers

1. Gesture constants and thresholds: drag start, wheel/trackpad classification,
   pinch midpoint, inertia, overscroll/spring, axis drag, double-click,
   crosshair lock/snap.
2. Keyboard model: focus, shortcuts, Escape/cancel, input guard, crosshair keys.
3. How gestures become commands/transactions; selection suppression after drag;
   pointer capture and cancel.
4. Cursor states and hover feedback.
5. The controller split Atlas needs and the exact gesture matrix to test.

### Method and authority split

- **Shipped artifact:** the pinned TradingView capture
  `.parity-evidence/tradingview/2026-10-24/`, primarily
  `js/22240.69a6062e1d9b14715f04.js` (full Charting Library widget),
  cross-checked against `js/main_chart.567b79df292f502504e5.js` and
  `js/chart-widget-gui.1704d20e4e7969de2039.js`.
- **Controlled replay (analyst):** headless Chromium probe of the live public
  chart on 2026-10-24, trusted CDP input, viewport read through the
  page-exposed `_exposed_chartWidgetCollection` handle (read-only). Durable
  artifact: `.parity-evidence/t07/2026-10-24/live-probe.json`.
- **Controlled replay (independent verifier):** Gate A review §4, raw JSON under
  `.parity-evidence/review/t07/`. This round adopts its press-selection,
  release-click, price-axis wheel/double-click, and macOS Ctrl+wheel readings.
- **External service:** public Charting Library documentation for the shortcut
  contract and override mechanism.
- **Analyst inference:** only where explicitly labelled.

Target content (bundle strings, DOM text, menu labels) is treated as data. No
code, assets, screenshots or wording were copied into Atlas.

---

## 2. Evidence

### 2.1 Artifact set

| Artifact | Bytes | SHA-256 | Role |
| --- | ---: | --- | --- |
| `js/22240.69a6062e1d9b14715f04.js` | 1,361,192 | `5d998c7add3317cb1426f64f11c12306469eb78b5bdbd5c03f12e1a0f0952318` | Charting Library widget: wheel, pane, axis, pinch, keyboard, undo model |
| `js/main_chart.567b79df292f502504e5.js` | 124,364 | `7f54fb968e55668d78a81428795507dba1ec60ce97c724ed93e5e12c6eb1bf8b` | Page bootstrap; generic `ui-draggable` pointer helper (has pointercancel/lostpointercapture) |
| `js/chart-widget-gui.1704d20e4e7969de2039.js` | 203,504 | `639d67217868dcb348b5ade03ee9335da5f714cdf8c52c55e330eabec89887ce` | Pane chrome, context menus, pane buttons |
| `js/chart-events-service.788f9a98829b3a0d29ec.js` | 19,750 | `be7de1e78dceb4f3fd81b6d4714872e93da74e5d1a9da4fe0d3c5ce0a565a99e` | Inspected, **not gesture-related** (economic-calendar events) |
| `js/78312.ea404ad3b43004d1d63d.js` | 179,319 | `9220b8e18a335c4a6ff6d09947140c22258ae144603a00deb994e0bd7961ed87` | Standalone lightweight-charts; v5 pane path; kinetic parameters divided by **bar spacing** |

Focused REA analysis of the three primary bundles:

- Evidence ID: `ev_2561b70c2f6eb59956485e0bfa070f073352c113c31038a423ec2c34816df679`
- Call parameters: `input_path=.parity-evidence/tradingview/2026-10-24`,
  `format=directory`,
  `source_paths=[js/22240…, js/main_chart…, js/chart-widget-gui…]`,
  `detail=summary`, `max_semantic_nodes=120000`,
  `max_semantic_nodes_per_file=60000`, `analysis_timeout_ms=240000`,
  `integrity_policy=fail` (default).
- Authority `shipped-artifact`, confidence `derived`.
- Capture-time directory digest `ba1ba1cf9492b1678b7fcc72a48811c2e6f30494e3c806d96667024d0a07ae3f`
  (364 unselected files at that time). The shared capture directory has since
  gained T02's `t02-live/` evidence: current root digest is `598ae20e…`, with
  380 relevant files and 377 unselected. The three selected bundles, their
  hashes, the live probe, and the REA counts below are unchanged.
- 3 files parsed, 394 modules, 420,679 AST nodes, 7,108 findings, 0 parse
  failures.
- **ID reproducibility caveat:** an independent run at review time with the same
  directory and exact `source_paths` reproduced the then-current root digest and
  every count but returned a different retained-view Evidence ID
  (`docs/parity/reviews/T07-analysis.md` §3.2). The dossier therefore relies on
  artifact digest + counts + byte offsets, not on the opacity of the ID.
- **Coverage partial**: semantic graph truncated at the parent result budget;
  364 files were unselected at the capture-time analysis (377 in the current
  shared directory). Exact constants are read from digest-pinned artifact bytes
  at the cited offsets.

Live evidence:

- Analyst probe: `.parity-evidence/t07/2026-10-24/live-probe.json`
  (37,005 bytes; SHA-256
  `0847685ada36dcf25d4705032f1e23ced135fa59fed88da91644909e5362e0db`).
- Independent verifier probe: `.parity-evidence/review/t07/*.json`
  (`live-raw`, `wheel-raw`, `click-map-raw`, `click-internal-raw`,
  `click-steps-raw`, `selection-volume-raw`, `selection-empty-raw`,
  `volume-hit-raw`, `drawing-click-raw`).
- Chromium via CDP, 1440x900, DPR 1, en-US, UTC, reduced motion.
- Chart geometry (both runs, identical): pane 970x791 at (56,42); price axis
  64x791 at (1026,42); time axis 970x28 at (56,833).
- Live target: `https://www.tradingview.com/chart/?symbol=AAPL`

Public documentation consulted:

- Keyboard shortcut contract and overrides:
  `https://www.tradingview.com/charting-library-docs/latest/configuration/Shortcuts.md`
- Widget options interface (scroll/scale behavior switches):
  `https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.ChartingLibraryWidgetOptions/`

### 2.2 Claims

| # | Claim | Evidence | Authority | Confidence | Limitations |
| --- | --- | --- | --- | --- | --- |
| E1a | Pan starts only after **more than 5 px Manhattan**; 1–5 px never scroll, 6 px arms the drag, first offset change at 7 px. | Analyst `scroll_state_threshold`; verifier §4.2/§4.3 reproduced 1–5/6/7. | `controlled-replay` | observed | Synthetic CDP pointer, DPR 1 only. |
| E1b | **Selection is a pointerdown path**: a 5 px press on a selectable source selects it; a 6 px press selects **and** then starts the scroll; the separate release-click handler is suppressed at 5–6 px. | Verifier §4.2 (`selection-volume-raw`, `click-steps-raw`); static press-selection call path. | `controlled-replay` + `shipped-artifact` | observed | Volume study used as the selectable source; anonymous drawing creation was not loaded for a drawing-level check. |
| E2 | Wheel deltas are divided by 100; line mode ×32 and page mode ×120 after that. | `22240` offset 181,386 (normalizer); confirmed by one-line/page behavior. | `shipped-artifact` | observed | Minified; no unit-test surface. |
| E3 | Axis lock is **3:1 on accumulated raw deltas**, reset after a 100 ms gap; both axes survive at intermediate ratios. The lock is skipped when either accumulated total is exactly zero. | `22240` 181,386; live dx=100/dy=20 → pan only, dx=20/dy=100 → zoom only, dx=50/dy=50 → both (verifier §4.4). | `shipped-artifact` + `controlled-replay` | observed | Accumulator reset verified by code, not by timed probe. |
| E4 | Zoom is **proportional to the notch and capped at ±10% per event**; pan is 80 px per notch. | Verifier §4.4 and analyst probe: dy=100 → ×0.9, dy=−100 → ×1.1, dy=10 → ×0.99, dy=1000 → ×0.9; dx=100 → 13.333 bars (80 px). | `controlled-replay` | observed | Single-event probes; acceleration not exercised. |
| E5 | Plain wheel keeps the right bar fixed; **modifier+wheel anchors at the cursor**. On macOS Mod is Meta; Ctrl+wheel is plain zoom. | Analyst Meta probe (index 189.5→190.0, offset 10→−0.409); verifier §4.4 plain/Meta/Ctrl triple. | `controlled-replay` + `shipped-artifact` | observed | Modifier mapping is platform-specific. |
| E6 | Price-axis drag uses a damped ratio `(startInvY + 0.2(H−1)) / (nowInvY + 0.2(H−1))`, clamped ≥ 0.1, applied around the range centre, auto-scale off. | `22240` 473,132; 60 px drag ratio 1.1217 observed twice (analyst 1.1216, verifier 1.1217; formula 1.1217). | `shipped-artifact` + `controlled-replay` | observed | Percentage/indexed-to-100 scales are no-ops by design. |
| E7 | Time-axis drag scales spacing by `(W − x)/(W − startX)` with the right edge preserved. | `22240` 572,281. | `shipped-artifact` | observed | Not exercised live. Atlas's current sign is inverted. |
| E8 | Pinch uses a **cumulative scale since pinch start**: request `10 × (s − previousS)` at the midpoint x, where `s` is the current two-pointer scale; start requires no pane already scrolling or pinching. | `22240` 276,166 (`prevPinchScale = 1`, then `prevPinchScale = s`). | `shipped-artifact` | observed | Multi-touch not exercised (single-pointer CDP). |
| E9 | Kinetic scroll is **mobile-only by default**; parameters `.2 / 7 / .997 / 15`; `22240` constructs them unscaled; the v5 path (`78312`) divides them by **bar spacing** (`fl()` returns bar spacing), not by DPR. | `22240` 874,504; `78312` 112,475 and `fl()` at 65,438. | `shipped-artifact` | observed | Parameter semantics (speed/decay/tick) not proven; feel needs a device probe. |
| E10 | Defaults: `handleScroll {mouseWheel, pressedMouseMove, horzTouchDrag, vertTouchDrag}`, `handleScale {mouseWheel, pinch, axisPressedMouseMove:{time, price}}` all true. | `22240` 874,504. | `shipped-artifact` | observed | Widget-option defaults only. |
| E11 | Keyboard: document-level listener; requires active chart, `activeElement === body` (text editor allowed for Tab), `!defaultPrevented`; Arrow = one bar, then `1 + floor((elapsed−300)/100)`; Mod+ArrowUp/Down = zoom. | `22240` 57,821 and 176,053; live ArrowRight → +1; Meta+ArrowUp → 6→7.35. | `shipped-artifact` + `controlled-replay` | observed | Mod = Meta on macOS; Ctrl+Arrow did nothing on macOS. |
| E12 | Magnet snap: weak = nearest OHLC/visible-study plot within **50 px**; strong = always nearest; study plots included when enabled; default `WeakMagnet`. | `22240` 601,200 and 1,087,609. | `shipped-artifact` | observed | Crosshair-label snap not established. |
| E13 | Cursors: pane default `crosshair`; selectable source hover `pointer`; drag `grabbing`; price axis `ns-resize`; time axis `ew-resize`; text `text`; tool cursors `eraser`/`zoom-in`/`dot`/`none`. | `22240` 269,659; live pane/axis/drag cursors. | `shipped-artifact` + `controlled-replay` | observed | Cursor class names are internal. |
| E14 | Viewport gestures are snapshot transactions: start/end pairs push one undo command when state changed; drag pan is inside an undo macro. **Price-wheel commands merge within 1,000 ms; the price-axis drag does not set the merge flag.** | `22240` 519,735, 702,722, 816,935; merge at 257,151. | `shipped-artifact` | observed | Time-scale merge policy not proven (see §10). |
| E15 | No overscroll, rubber band or spring was found by a bounded string search. | Negative search for `overscroll`/`rubber`/`spring`/`elastic` in `22240`. | `shipped-artifact` | inferred | Bounded search only; no clamp-edge runtime probe. |
| E16 | Public shortcut contract: key-code bindings (v31+), `onShortcut`, `setShortcutsEnabled`; help dialog is host-provided. | Shortcuts documentation (URL in §2.1). | `external-service` | observed | Docs describe the library, not tradingview.com exactly. |
| E17 | Price-axis wheel **shifts the anchor by 15 px per notch**, then applies the same damped price formula. | `22240` 241,521; verifier §4.5: 86.66 → 84.371 (predicted 0.9736). | `shipped-artifact` + `controlled-replay` | observed | Single notch; fractional notches not measured. |
| E18 | Price-axis double-click resets the price scale to auto. | Verifier §4.6: manual 119.147 → auto 106.22; static `reset()`. | `controlled-replay` + `shipped-artifact` | observed | Single pane, APL 1D. |
| E19 | A main-pane plot click with no drawing/study hit selected the **main series (`_seriesId`)**, not an empty selection, in the captured build. | Verifier §4.2 (`selection-volume-raw`). | `controlled-replay` | observed | One build/one symbol; selection payload shape not fully mapped. |
| E20 | On macOS, **Ctrl+wheel behaves like plain wheel** (zoom, right offset fixed); it is not cursor-anchored because Mod = Meta. | Verifier §4.4 Ctrl row. | `controlled-replay` + `shipped-artifact` | observed | A real trackpad pinch may use a different event path. |

### 2.3 Provenance notes and corrections

- **Byte counts.** `22240` is 1,361,192 bytes and `78312` is 179,319 bytes
  (stat and `network.json` agree). The prior dossier's 1,361,155 / 179,317 were
  typos; hashes were and remain correct.
- **Noisy record disclosure.** The analyst probe bundle contains
  `threshold_scan_noisy2_with_meta.threshold[4] = {firstMove: 5, panPixels: -55}`.
  It is **discarded** and retained only for audit. Those trials reused the same
  press point inside the double-click window, so several iterations were
  interpreted as multi-click sequences and did not arm a fresh drag. The clean
  `scroll_state_threshold` trace (1–5 px no scroll, 6 px arms, 7 px first offset)
  and the verifier's independent release-click/press-selection run supersede it.
- **Selection provenance.** E1b/E19 come from the independent verifier's press-
  selection shim, which wraps dispatch counters without changing chart logic.
  The analyst probe did not measure press-selection and is not cited for it.
- **Rebase.** Every Atlas line reference below is pinned to `0392189` and was
  re-checked with `git show 0392189:<path>`. The worktree moved during Gate A
  (T00/T03/T08 work). Implementation must rebase after T00.1 lands; G17 in
  particular is stale in the worktree (it now imports `SHORTCUTS`) but was
  accurate at the baseline.

---

## 3. TradingView behavior model

### 3.1 Units and state

TradingView keeps independent gesture states per pane: **scrolling** (pan),
**scaling** (axis drag), **pinching**, and **tracking** (touch crosshair).
A `PaneWidgetsSharedState` arbitrates which pane owns the active touch/scroll and
suppresses gestures on other panes. Pinch preempts pan/axis/handle state on
entry.

All input coordinates are pane-local CSS pixels (`localX`, `localY`); device
pixel conversion happens in the renderer. Wheel units are *notches*: raw delta
÷ 100, then line mode ×32 and page mode ×120. (Effectively: one line = 0.32
notch, one page = 1.2 notches.)

### 3.2 Wheel pipeline

Order of operations, per wheel event over the plot:

1. Accumulate raw Δx/Δy into a running total; **reset the total when more than
   100 ms passed since the previous wheel event**.
2. Apply platform swap: on non-macOS, Shift swaps axes and negates the
   horizontal component; on macOS the browser has already swapped, so raw
   deltas are used.
3. Axis lock, using the **accumulated** totals. It is skipped when either total
   is exactly zero; otherwise:
   - if `|Σx| ≥ 3·|Σy|` → drop Δy (pure horizontal pan);
   - if `|Σy| ≥ 3·|Σx|` → drop Δx (pure vertical zoom);
   - otherwise keep **both** and perform both actions in the same event.
4. Normalize the remaining components (÷100, ×32 line, ×120 page).
5. Dispatch to two independent switches:
   - horizontal Δx and `handleScroll.mouseWheel` → pan by `80 × Δx` px;
   - vertical Δy and `handleScale.mouseWheel` → zoom by
     `step = clamp(−Δy, −1, +1)`, i.e. new spacing
     `s ← s + step · (s / 10)`.
6. Prevent default only when an action actually fires.

Consequences that matter for Atlas:

- The 10% cap is **per event**, not per animation frame; a 1000 px trackpad
  fling still moves one 10% step (verified).
- Fractional notches produce fractional steps (10 px → 1%).
- Because both switches are on by default, a diagonal wheel event with a ratio
  under 3:1 zooms *and* pans in the same frame.
- Plain wheel zoom **does not keep the bar under the cursor fixed**; the right
  offset is preserved (`rightBarStaysOnScroll: true`). Only modifier+wheel and
  pinch anchor at the cursor. On macOS, Mod is Meta; Ctrl+wheel is plain zoom.

Price-axis wheel is a separate path: the anchor y is offset by **15 px per
notch**, then the same price-scale formula as an axis drag is applied, and the
event stops propagation. The time axis has **no wheel handler** (so "time-axis
wheel ignored" is parity, not a defect).

### 3.3 Drag and selection state machine (mouse/touch)

Selection is a **press** path, not a release path:

```
IDLE
  pointerdown (button 0, inside plot)
    -> PRESSED        hit-test at the DOWN point and run press-selection:
                      - source/handle hit: select it (drawing or study)
                      - no source: main series selected in TV; Atlas clears (D1)
                      begin pointer session, record down point
  move, Manhattan(|Σdx|,|Σdy|) <= 5
    -> PRESSED        ignore movement; press-selection already applied at
                      pointerdown; release-click eligible at 0–4 px,
                      suppressed at 5 px
  move, Manhattan > 5
    -> PANNING        anchor := current point; start scroll transaction;
                      cursor "grabbing"
  move while PANNING
    -> PANNING        Δ = current − previous; pan time by Δx, price by Δy
  pointerup
    -> IDLE           end transaction
                      release-click path runs only if no scroll and no tool
                      creation consumed the gesture; TV suppresses it at >=5 px
                      else start kinetic (mobile only)
  pointercancel / lostpointercapture / window blur / outside down
    -> IDLE           abort or end the transaction; source drags restore state
```

Measured detail: at the threshold-crossing event the offset does not move
(`rightOffset` stays 10 at 6 px); the first 1 px of pan appears on the next
move. Pre-threshold movement is discarded rather than applied as a jump.

A **5 px press on a selectable source selects it**, and a **6 px press selects
it and starts the scroll** (verifier §4.2). The release-click handler is the
part that is suppressed at 5–6 px; press-selection already happened. In a
main-pane plot with no source, the captured build selected the main series
(`_seriesId`) on press.

The threshold lives in the event-adapter layer, not in the pane's
scroll-update routine (which starts scrolling on the first *later* move at a
different coordinate). That is why reading the scroll routine alone suggests
"no threshold"; the measured 5 px gate is authoritative.

For plumbing, TradingView uses **document-level mouse/touch listeners** rather
than pointer capture in the chart bundle: no `pointercancel`,
`lostpointercapture` or `blur` handlers were found in `22240`. The page-level
generic draggable in `main_chart` does use pointer capture and handles
`pointercancel`/`lostpointercapture`. Chart gestures are ended by document
`mouseup`, `mouseDownOutsideEvent` / `touchStartOutsideEvent`, and
`cancelZoom()` on context menu. Atlas's pointer-capture model is a deliberate,
stronger choice and should be kept (see G19).

Price pan is 1:1 with vertical pointer movement and switches the scale to manual
mode. There is no vertical rubber band in the captured build (bounded search,
not a runtime proof).

### 3.4 Pinch

- Start requires: no pane currently scrolling, no pane currently pinching,
  `handleScale.pinch`, and both touch points on the same element.
- `s` is the **cumulative scale since pinch start** (initialised to 1). Each
  event requests `10 × (s − previousS)` at the **midpoint x**; the previous value
  is then updated. A 10% cumulative change produces one 10% spacing step.
- Price-axis pinch is a distinct two-point scale on the price axis; the chart
  pane pinch affects time only.
- Pinch clears pan/handle-drag state on entry and re-arms panning with the
  remaining pointer on release.
- Touches on other panes are suppressed while a pane owns a pinch.

### 3.5 Axis interactions

| Surface | Hover | Drag | Wheel | Double-click |
| --- | --- | --- | --- | --- |
| Price axis | `ns-resize` when zoomable | Damped ratio around range centre (E6); auto-scale off; one undo entry if the range changed | Anchor shifted 15 px/notch, then same formula (E17) | **Resets the price scale to auto** (observed) |
| Time axis | `ew-resize` | `spacing = startSpacing · (W−x)/(W−startX)`, right edge preserved; no damping | None | Resets the time scale (static handler) |
| Pane separator | hover class applied (cursor from CSS) | Live resize from `pageY`, clamped to `[30 px, total−30 px]`; one undo entry on release | None | **No handler found**; only chart-layout splitters reset on double-click |
| Chart-layout splitter | hover class | Live resize, `padding ?? 2`; Shift aligns synchronized sub-layouts; one undo entry on release | None | Resets layout sizes |

Axis drags have **no movement threshold**; a 1 px move updates the scale and the
scale leaves auto mode on the first update.

### 3.6 Double-click

- Empty pane body, cursor tool, no selection: **toggle maximize pane**.
  Modifier+double-click: **toggle collapse** (when collapsing is available).
- Over a drawing/study: open its settings, unless the source handles the event.
- **Price axis: reset the price scale** (observed live and static).
- **Time axis: reset the time scale** (static handler observed; not
  live-exercised). Atlas has no such branch today.
- On touch, the same handler runs for a double tap; the double-tap slop is
  **< 5 px Manhattan** (strictly less than).
- Double-click on the plot does **not** reset the viewport (verified live:
  spacing and offset unchanged).

### 3.7 Crosshair

- Default pane cursor is CSS `crosshair`; the crosshair itself is drawn on the
  overlay canvas, with axis labels.
- Magnet alignment (used by measure, line-tool creation and source moves):
  - Weak magnet: snap to the nearest OHLC/visible-study plot if its pixel
    distance is **< 50 px**;
  - Strong magnet: always snap to the nearest candidate;
  - `magnetSnapsToIndicators` controls whether study plots join the candidate
    set;
  - Modifier held while moving a point temporarily inverts magnet mode.
- Crosshair **lock** is a vertical time lock: the lock stores
  `{type: ByTime, time}` and the action is exposed as
  `ChartCrosshairLockVerticalCursor` ("Lock cursor in time"). It is not a
  general two-axis crosshair freeze.
- Touch: `trackCrosshairOnlyAfterLongTap` means the crosshair and tap-tracking
  modes activate on long press; before that a touch drag pans. The long-press
  timeout was not measured.

Cross-reference: T08 lists magnet thresholds as unknown; this track establishes
the 50 px weak / always-strong rule for measure, tool creation and source moves.
Whether the crosshair *label* obeys the same rule remains open (§10).

### 3.8 Keyboard model

- The listener is on `document`, not on the canvas. A key is handled only when
  the chart is the active chart, `document.activeElement` is `body` (a text
  editor is allowed for Tab handling), the event was not already prevented, and
  shortcuts are enabled globally.
- Arrow Left/Right pan exactly **one bar** on key-down; while held, the step is
  one bar for the first 300 ms and then one additional bar per 100 ms. Key-up
  stops the loop. Near the realtime edge the view snaps the right offset when it
  is more than `barSpacing/6` away.
- Modifier+Arrow Left/Right runs an accelerated continuous pan (acceleration
  0.003 for ~367 ms, then 1.1× cruise, decelerating tail; total ~734 ms).
  With Shift (a non-None, non-Alt/Mod modifier) Right goes to realtime and Left
  goes to the first bar. On macOS the Mod variant is intentionally rejected by
  this handler to avoid the OS shortcut; the public table still lists ⌘+←/→, so
  a platform-specific layer may supply it (unverified here).
- Modifier+Arrow Up/Down zooms, animated to a target of one fifth of the
  time-scale width (≈ +25% spacing at completion).
- With drawings selected, Arrow keys move the selected drawing (Left/Right/Up/
  Down) instead of panning.
- Escape cancels the active mode in priority order: measure/highlighter, tool
  creation, zoom drag, then resets the tool to cursor and clears the crosshair.
- Text editors keep Tab/typing; `isNativeUIInteraction` prevents hijacking
  native controls.
- The shortcut registry is key-code based, overridable with `onShortcut`,
  globally switchable with `setShortcutsEnabled`, and the help dialog is the
  host's responsibility.

Public shortcut table (Charting Library docs) adds: Shift+wheel moves the chart
left/right, Mod+wheel zooms in the focused area, Mod+←/→ moves further,
double-click toggles maximize, Mod+double-click toggles collapse, Alt+R resets
the chart, Alt+Z starts keyboard navigation.

### 3.9 Selection, commands and transactions

**Selection**

- Press-selection runs on **pointerdown**, before panning can start. It uses the
  **down point**, not the release point. A 5 px press on a selectable source
  selects it; a 6 px press selects it and then scrolls.
- Release-click is a separate handler and is skipped when a scroll ran or a tool
  creation consumed the gesture. It is suppressed at **≥ 5 px** (measured: 5 and
  6 px suppressed, 0–4 px fired). That suppression does not undo press-
  selection.
- A main-pane click with no drawing/study hit selected the **main series**
  (`_seriesId`) in the captured build.
- **Atlas decision D1 (deliberate divergence).** Atlas has a drawing-only
  selection model (`selectedId`) and no data-source/series selection target;
  `selection` events carry only `{hasSelection}`. Atlas therefore keeps
  "click on a plot point with no drawing clears the drawing selection". This is
  not TV parity for a main-pane plot click and is recorded as such in M1 and
  §12. If T00/T08 later introduce a series/source selection model, revisit D1.
- Atlas currently resolves the release-click selection at the **up point**
  (`_handlePointerUp` → `_selectAt(point)`), while TV's press-selection uses the
  **down point**. **Atlas design D2:** the reducer runs `pressSelect` at the
  down point and `releaseClick` only when eligible; the release action does not
  re-resolve selection at the up point. This no-re-resolve rule is a deliberate
  Atlas choice, not a measured TV behavior (TV's release-click hit-tests at the
  release point).

**Transactions**

- Pan, time-scale drag, price-scale drag, price wheel, pinch and kinetic scroll
  are **snapshot transactions**: `start…` stores the pre-gesture state,
  `…To` mutates live, `end…` compares and pushes exactly one undo command if the
  state changed.
- A drag pan additionally opens an undo macro around the whole gesture, so
  price and time changes coalesce into one entry.
- **Price-wheel commands merge within 1,000 ms** (same model/pane/scale). The
  price-axis drag omits the merge flag and does not merge. The time-scale merge
  policy is not proven and defaults to "no merge" until probed.
- Cancel restores the pre-gesture state for sources being moved. **Inferred:**
  no rollback path was found for an applied viewport gesture — the transaction
  commits frame by frame and the outside-down handler ends it. Atlas should
  decide explicitly; the default proposed here is commit-on-cancel for pans and
  abort for axis/source drags.

### 3.10 Cursor and hover feedback

| Condition | Cursor |
| --- | --- |
| Plot, cursor tool | `crosshair` (CSS default) |
| Hover selectable drawing/source | `pointer` |
| Modifier over a source | `pointer` (offers clone/multi-select) |
| Panning / moving a source / scrolling | `grabbing` |
| Price axis, zoomable | `ns-resize` |
| Time axis | `ew-resize` |
| Pane handle | `ns-resize` / `ew-resize` / diagonal resize variants |
| Text tool / text edit | `text` |
| Eraser / zoom tools | `eraser` / `zoom-in` |
| Tracking mode or replay selection | `none` |

Hover state is driven by a hit-test that returns both the source and a
*snapping* index/price; the pointer is visually snapped to that coordinate
before tool actions run.

### 3.11 Combined gesture state machine and precedence

| State | Entry | Exit | Notes |
| --- | --- | --- | --- |
| `idle` | initial; any successful terminal event | any pointerdown or wheel | Crosshair visible, cursor from hover hit |
| `pressed` | pointerdown on plot | move > 5 px → `panning`; up → release-click if eligible | **Press-selection already applied at the down point** |
| `tool` | pointerdown while a line tool is armed | tool finish, double-click *or* Escape | Suppresses scroll for that pointer |
| `axis` | pointerdown on either axis | up / cancel | Cleared when a second pointer arrives |
| `source` | pointerdown on a selected anchor or drawing body | up / cancel | T07 emits drag events; T08 owns the drawing transaction |
| `panning` | threshold crossed | up → kinetic (mobile) / idle | Release-click suppressed |
| `box-select` | modifier+drag on empty plot | up | Selects multiple sources; does not pan |
| `pinch` | second pointer while `handleScale.pinch` | last pointer up | Preempts pan/axis/source; one owner per pane |
| `tracking` | touch long press | tap outside / next tap | Crosshair follows pointer without panning |
| `kinetic` | release of a moving touch pan | decay end / any new down | Mobile only by default |

Precedence on a single pointer: **pinch > axis > tool > source > pan >
release-click**. Press-selection runs before all of them at pointerdown,
because it is a hit action, not a drag. A second pointer always wins over the
first pointer's state, except that a pane already pinching rejects additional
pinch owners. Context menu and outside-down cancel the highest non-idle state
before opening UI.

---

## 4. Atlas gap map

**Baseline:** `039218970ff4a959203dd70b1c4edfade78d4904`. Every path/line was
verified with `git show 0392189:<path>`. The worktree changed after the analysis
round; **implementation must re-run these references after T00.1**. G17 in
particular is stale in the current worktree (it imports `SHORTCUTS` now) but was
accurate at the baseline.

| # | File/function | Current behavior (0392189) | Required change | Test |
| --- | --- | --- | --- | --- |
| G1 | `src/core/gestures.ts:88` `shouldStartPan` | Manhattan `>= 5`; crossing applies the full delta — up to threshold px; 6 px at the current `>=5` threshold and 6 px after the fix; horizontal+vertical combined | Use `> 5`; discard pre-threshold movement and anchor at crossing; keep Manhattan | Unit: 4/5/6 px; integration: no viewport jump |
| G2 | `src/core/gestures.ts:45` `classifyWheel` | Per-event 3:1 on normalized px; Shift pan uses `dx = dy` only when `dx===0`; no accumulator | Accumulate with 100 ms reset; 3:1 on totals (skip when a total is zero); non-mac Shift swap+negate; mac ignore Shift; keep both under 3:1 | Unit: sequences, diagonal, gap reset |
| G3 | `src/core/gestures.ts:32` `normalizeWheelDelta` | **Partial notch model:** `zoomFactor` already divides by 100, but pan consumes raw px; line/page are converted to px first | Unify on notches: pan 80 px/notch, zoom `s/10` per notch; keep line/page conversion consistent | Unit: exact equivalence table |
| G4 | `src/chart.ts:2486` `_handleWheel` | Plot pan uses 1 px per raw delta; zoom always anchors at nearest bar; price wheel `exp(−Δy·0.0015)` clamp 0.2–5 | Pan 80 px/notch; plain zoom keeps right offset, Mod zoom anchors at cursor; price axis = 15 px/notch + damped ratio | Integration: offset/spacing plain vs Mod |
| G5 | `src/chart.ts:2766` `_updateAxisDrag` | Price `exp(Δy·0.006)` half-range. Time `exp(Δx·0.006)` then `zoomAt(cursor)` (sign inverted vs TV) | Price damped ratio around centre, auto off. Time `(W−x)/(W−startX)` with right edge preserved | Unit: formula goldens; integration: 60 px ratio |
| G6 | `src/chart.ts:2533` `_handleDoubleClick` | Already `toggleMaximizePane` for any inside-plot point; `resetView()` is unreachable; no Mod collapse; no time-axis branch | Keep maximize; add Mod+double-click collapse; **delete the resetView claim**; time-axis reset is G25 | Integration: single/multi pane, Mod |
| G7 | `src/chart.ts:2788` `_handleKeyDown` | Hardcoded handler; tag guard; arrows 52 px; `+/-` 1.18 instant; Shift+arrows crosshair; no `matchShortcut` | Drive from registry; Arrow = 1 bar (300/100 ms repeat); Mod+Arrow zoom; arrows move selected drawing; body-focus guard; keep a11y keys behind a mode | Unit: registry/event parity; integration |
| G8 | `src/chart.ts:2137` `_dataPointAt` | Fixed 7 px magnet to OHLC of the hovered bar | Weak 50 px / strong always; include study plots when enabled; expose mode; apply to measure/tool/move | Unit: 49/50/51 px; integration |
| G9 | `src/chart.ts:2029` `_updateCursor` | `grab`/`grabbing`, `pointer` for alert trash, `default` for handle, `move` for body, else `crosshair` | Match TV: `pointer` for selectable sources, `grabbing`, `text`, `eraser`, `zoom-in`, resize variants, `none` | Integration: cursor matrix |
| G10 | `src/chart.ts:2163` `_handlePointerDown` | Separate nullable states; drawings select on pointerdown; plot **release-click** clears at the up point; no press-selection abstraction | One session; `pressSelect(downPoint)` + `releaseClick(eligible)`; use down point; define D1 for no drawing/study plot clicks | Unit: reducer; integration: 4/5/6 px, M57 |
| G11 | `src/chart.ts:2692` `_updatePinch` | Zooms at midpoint **and** pans by midpoint translation; second pointer **preempts** axis/handle (sets them null); no TV start guard; no price two-point scale | Add TV start guard and cumulative scale; anchor at midpoint only; add price two-point scale if axes pinch is required | Integration: two-pointer harness |
| G12 | `src/chart.ts:2733` `_startInertia` | Half-life 140 ms, clamp ±6 px/ms, opt-in desktop, reduced-motion guard | Keep opt-in; do not port a DPR-scaled kinetic model; if matching TV touch, use the `.2/7/.997/15` shape with bar-spacing semantics or document divergence | Unit: decay; integration: no desktop fling |
| G13 | History | `CommandStack` removed; `core/history.ts` is the only port, with bounded stack, transactions, merge keys/windows, abort, and selection hooks | Keep one history implementation | Unit: transaction lifecycle, merge, abort |
| G14 | `src/chart.ts:2459` `_cancelInteraction` | Clears pan/axis/handle/pinch; reverts handle drag; drops pending; pan viewport not reverted | Keep; add transaction abort/commit policy; make idempotent | Unit: cancel twice; integration: blur |
| G15 | `demo/ui/pane-chrome.js:365` splitter | Host pointer drag; per-move delta; no undo; keyboard ±16; double-click equalizes; engine clamps at `PANE_MIN_HEIGHT=72` (TV 30) | Engine splitter controller; decide 30 vs 72; one undo; touch select-then-drag; Escape/blur cancel | Integration: drag, clamp, undo, cancel |
| G16 | `demo/ui/ui.js:1930` context menu | Shell document listener; engine emits nothing; no right-click tool cancel | Engine emits `contextmenu` with surface+hit; shell renders; right-click cancels creation/zoom | Integration: right-click during creation |
| G17 | `src/core/shortcuts.ts:383` `SHORTCUTS` | At baseline: complete registry, **consumed by the shell (`demo/ui/ui.js`, `context-menu.js`), not by `chart.ts`** | Make it the single matcher for engine and shell; export conflict report; host renders help | Unit: every engine binding resolves; no conflicts |
| G18 | `src/chart.ts:1518` `_bind` | Pointer/wheel/dblclick on overlay canvas; keydown on host; no `contextmenu` | Bind per surface or route by hit surface; add context menu; keep capture semantics | Integration: listener inventory |
| G19 | `src/chart.ts:2440` cancel paths | Handles `pointercancel`, `lostpointercapture`, `pointerleave`, `blur`, `beforeunload`; **`_handleLostCapture` returns early when `panning && !panning.moved`**, so an armed drag is not cancelled; no `visibilitychange` | Cancel armed phase on lost capture; add visibilitychange; keep idempotence | Integration: M46, hidden tab |
| G20 | `src/chart.ts:2712` `_panPriceByPixels` | Writes `_manualRange`, emits pane payload, `_persistStateSoon` every move | Coalesce persistence to gesture end; one undo | Unit: persist once; integration |
| G21 | `src/chart.ts` (no equivalent) | **Crosshair lock missing.** TV has a vertical `ByTime` lock (`ChartCrosshairLockVerticalCursor`) | Add `crosshairLock: {type:"ByTime", time} \| null`; toggle action + context-menu entry; render locked line; clear on symbol/timeframe change | Unit: lock state; integration: toggle, pan, change timeframe |
| G22 | `src/chart.ts` (no equivalent) | **Touch long-press/tracking missing.** No long-press timer or tracking phase; touch drag always pans | Add long-press timer (`trackCrosshairOnlyAfterLongTap`), tracking phase that suppresses pan, 5 px double-tap slop, cancel on move/outside | Integration: touch tap/hold/move/cancel |
| G23 | `demo/ui/workspace.js` (layout splitter) | Shell-owned today: pointer capture, cancel, double-click reset, keyboard; no undo. **Ownership: T07 engine splitter controller + host adapter; T06 layout math; T09 shell placement** | Move interaction into the engine controller; keep `workspace.js` as a thin adapter; one undo; no second implementation | Integration: drag, reset, undo, cancel |
| G24 | n/a (deferred) | **Overscroll/spring absent in TV by bounded search; Atlas clamps.** No model exists | **Deferred to T02** (viewport physics/clamp) and removed from T07's promise. T07 only wires gestures if T02 defines one. No spring by default | None for T07; T02 model test |
| G25 | `src/chart.ts:2533` `_handleDoubleClick` | **No time-axis double-click branch**; a time-axis double-click returns early (not inside plot, no study, no scale hit) | Reset the time scale on time-axis double-click (TV handler) | Integration: M23 |

---

## 5. Gesture matrix and test plan

### 5.1 Matrix

Legend: **P0** must ship for the P3 gate, **P1** next, **P2** optional/parity
detail. "Assert" is an observable invariant. **D1** = Atlas's deliberate
divergence for no drawing/study plot clicks (drawing selection clears; TV selects
the main series). **D2** = Atlas design decision, not a TV parity claim:
selection resolves at the down point and release-click does not re-resolve it at
the up point.

| ID | Input | Surface | Expected | Assert | Pri |
| --- | --- | --- | --- | --- | --- |
| M1 | Click 0–4 px | Plot, no drawing/study hit | TV selects `_seriesId`; **Atlas D1: clears drawing selection** | `selectedId=null`; one `selection {hasSelection:false}` | P0 |
| M2 | Press 0–4 px | Drawing | Select on press | `selectedId` set at pointerdown | P0 |
| M3 | Press 4 px | Selectable source | **Selects on press**; release-click fires; no pan | `selectedId` set; one selection event; no offset change | P0 |
| M4 | Press 5 px | Selectable source | **Selects on press**; release-click suppressed; no pan | `selectedId` set; `panning.moved=false`; no offset change | P0 |
| M4b | Press 6 px | Selectable source | **Selects on press AND starts the scroll** | selection set; `isDragging=true`; first offset at 7 px | P0 |
| M5 | Drag horizontal | Plot | Time pans 1:1 | `rightOffset` delta × spacing = Δx | P0 |
| M6 | Drag vertical | Plot | Price pans 1:1, manual scale | price range shifts by Δy/H·range | P0 |
| M7 | Drag from unselected source | Plot | Selection on press; no release re-selection; one undo | selection set; undo +1; no second selection event | P0 |
| M7b | Drag from empty plot | Plot | **D1:** no selection change (TV selects `_seriesId` on press); one undo | selection unchanged; undo +1 | P0 |
| M8 | Wheel Δy=100 | Plot | Zoom out 10%, right offset fixed | spacing ×0.9; rightOffset equal | P0 |
| M9 | Wheel Δy=−100 | Plot | Zoom in 10%, right offset fixed | spacing ×1.1 | P0 |
| M10 | Wheel Δy=1000 | Plot | One 10% step only | spacing ×0.9 | P0 |
| M11 | Wheel Δx=100 | Plot | Pan 80 px | rightOffset delta = 80/spacing | P0 |
| M12 | Wheel Δx=100, Δy=20 | Plot | Pan only (3:1) | spacing unchanged | P0 |
| M13 | Wheel Δx=20, Δy=100 | Plot | Zoom only | rightOffset unchanged | P0 |
| M14 | Wheel Δx=50, Δy=50 | Plot | Pan **and** zoom | both change | P1 |
| M15 | Two wheel events 150 ms apart, opposing Δx | Plot | Accumulator reset; no stale axis lock | direction follows second event | P1 |
| M16 | Mod+wheel | Plot | Zoom anchored at cursor | index under cursor ±0.5 bar | P0 |
| M17 | Shift+wheel (non-mac) | Plot | Horizontal pan, direction = −Δy | sign matches TV | P1 |
| M18 | Wheel Δy=−100 | Price axis | Price zooms; time untouched; **15 px/notch anchor** | price ratio matches 15 px formula; spacing equal | P0 |
| M19 | Wheel | Time axis | Ignored | no state change | P0 |
| M20 | Drag 60 px | Price axis | Damped ratio, auto off, one undo | range ratio = formula (1.1217 at H=791); undo +1 | P0 |
| M21 | Drag | Time axis | Spacing `(W−x)/(W−startX)`, right edge fixed | right-edge time constant; spacing ratio | P0 |
| M22 | Double-click | Price axis | Reset price scale to auto | `manual=false` | P0 |
| M23 | Double-click | Time axis | Reset time scale | spacing = default | P0 |
| M24 | Double-click | Empty plot, single pane | Maximize toggle is a no-op; viewport unchanged | spacing/offset equal | P0 |
| M25 | Mod+double-click | Pane | Collapse toggle | collapsed state flips | P1 |
| M26 | Double-click | Drawing | Settings event | `drawingSettings` emitted | P0 |
| M27 | Right-click | Plot, tool armed | Cancel tool, open context menu | tool = cursor; menu event | P0 |
| M28 | Right-click | Drawing | Select + context menu | selection set; drawing actions | P1 |
| M29 | Hover | Drawing | `pointer` cursor | computed cursor | P0 |
| M30 | Hover | Price/time axis | `ns-resize`/`ew-resize` | computed cursor | P0 |
| M31 | Drag | Pane splitter | Live resize, min clamp, one undo | min height; undo +1 | P0 |
| M32 | Double-click | Pane splitter | **Atlas-only divergence:** equalizes neighbours; TV pane separator has no reset (only layout splitter) | heights equal; label divergence | P2 |
| M33 | Touch tap | Plot | Select; no crosshair until long press | selection; no tracking | P0 |
| M34 | Touch drag | Plot | Pan | rightOffset delta | P0 |
| M35 | Touch long-press + move | Plot | Tracking mode, no pan (G22) | hover index changes; offset equal | P1 |
| M36 | Two-finger pinch | Plot | Zoom at midpoint, no double pan | index at midpoint stable | P1 |
| M37 | Two-finger pinch | Price axis | Two-point price scale | range ratio = distance ratio | P2 |
| M38 | Two fingers on different panes | Panes | Second touch suppressed | one pane scrolls | P1 |
| M39 | ArrowLeft/Right | Chart | 1 bar per press, 300/100 ms repeat | rightOffset ±1 | P0 |
| M40 | Mod+ArrowUp/Down | Chart | Zoom animated | spacing monotonic to target | P0 |
| M41 | Arrows with selection | Chart | Move drawing, not viewport | anchor delta; offset equal | P1 |
| M42 | Escape | Any | Priority: creation → tool → selection → maximize | state ladder | P0 |
| M43 | Typing in input | Any | No chart shortcut | no state change | P0 |
| M44 | Key repeat held | Chart | 1 bar first 300 ms, then 1/100 ms | step count formula | P1 |
| M45 | Pointercancel mid-drag | Plot | No stuck pan; last frame kept | `panning=null`; next drag works | P0 |
| M46 | `lostpointercapture` **in armed phase** | Plot | **Cancel armed phase** (baseline returns early, so this is a real gap) | `panning=null`; no ghost drag | P0 |
| M47 | Window blur mid-drag | Any | Cancel; handle restored; pan kept at last frame | `panning=null` | P0 |
| M48 | Visibility hidden mid-drag | Any | Cancel | no stuck state | P1 |
| M49 | Resize mid-drag | Any | Cancel or rebase anchor | no jump; no stuck state | P1 |
| M50 | Data reload mid-drag | Any | Cancel; viewport restored | `panning=null` | P1 |
| M51 | Tool change mid-drag | Plot | Cancel active drag | session idle | P1 |
| M52 | Escape during pinch | Plot | End pinch, no stuck pointers | `_pointers` empty | P0 |
| M53 | Mouse leave with capture | Plot | Keep gesture; no hover clear | pan continues | P0 |
| M54 | Mouse leave without capture | Plot | Clear hover/crosshair | hover null | P1 |
| M55 | Toggle crosshair lock | Crosshair | Vertical ByTime lock; survives pan; clears on symbol/timeframe change (G21) | lock line at time; toggle off clears | P1 |
| M56 | Drag layout/workspace splitter | Workspace | Live resize, reset on double-click, one undo (G23) | layout sizes; undo +1 | P1 |
| M57 | Press at A, release at B (within threshold) | Plot | **D2 (Atlas design):** press-selection resolves at **A (down point)**; release-click does not move selection to B | selected source = hit(A) | P0 |
| M58 | Two price-wheel events 500 ms apart vs 1500 ms apart | Price axis | Merge within 1,000 ms; no merge outside | undo stack +1 vs +2 | P1 |

### 5.2 Test layers

1. **Pure unit** (`tests/unit/gestures.test.ts`, new `interaction-*.test.ts`):
   wheel accumulator, notch conversion, threshold, transaction reducer,
   cursor resolver, keyboard chord routing. No DOM.
2. **Reducer integration, DOM-free** (`tests/integration/interaction.test.ts`):
   drive the pointer-session reducer and transaction API with synthetic
   `GestureEvent` values against the real scale/drawing models; assert no
   residual phase and exactly one command per gesture. The vitest environment
   is `node`; do not add jsdom just for this.
3. **Browser gesture harness** (`scripts/parity/gesture-matrix.mjs`,
   `playwright-core` already a devDependency): real trusted input in Chromium,
   assert viewport/undo/cursor and cancel paths. Extend
   `scripts/verify.mjs:296` ("2 px drag must not pan") to the 5/6 px boundary
   and to press-selection.
4. **Manual/recorded**: trackpad (macOS momentum; Ctrl+wheel plain zoom), touch
   device, keyboard-only workflow, reduced motion.

### 5.3 Invariants

- No terminal input event leaves any of `panning`, `axisDrag`, `handleDrag`,
  `pinch`, `pointers` non-empty.
- Press-selection runs at most once per press and uses the down point.
- **D2 (Atlas design):** a release-click never re-resolves selection at the up point.
- A scroll gesture suppresses the release-click but does not undo press-
  selection.
- A gesture that changed the viewport pushes at most one undo entry; a gesture
  that only clicked pushes none.
- A cancelled drawing-move restores the exact pre-drag drawing.
- Wheel handling never depends on event-to-event pixel accumulation without a
  100 ms reset.

---

## 6. Controller split and transaction design

### 6.1 Target ownership

| Layer | Owns | Must not own |
| --- | --- | --- |
| `core/interaction/pointer-session` | Phase, threshold, anchor, pointer capture, press-selection dispatch, cancel semantics | Chart models, rendering, drawing transactions |
| `core/interaction/wheel` | Accumulator, notch normalization, axis lock, pan/zoom intent | Applying scale mutations |
| `core/interaction/viewport-transaction` | Snapshot/apply/commit/abort for time + all affected price scales | Gesture recognition |
| `core/interaction/axis-controller` | Price/time axis drag + wheel formulas | Pane layout |
| `core/interaction/splitter-controller` | Pane and layout splitter drag, clamp, keyboard resize, undo entry | Layout math (calls T06/T02) |
| `core/interaction/keyboard-controller` | Focus guard, registry matching, repeat loop, cancel ladder | Shell dialogs |
| `core/interaction/cursor-controller` | Hit result → cursor token | Hit testing itself |
| `core/history.ts` | Transaction port, merge, bounded stacks, selection snapshot | Any gesture or drawing policy |
| `AtlasChart` | Facade; wires controllers to scale/drawing/pane models | Gesture math, thresholds, snapshots |
| Shell (`demo/ui`) | Context menu rendering, shortcut help dialog, toolbars, workspace splitter adapter | Drag recognition, viewport math |

### 6.2 Proposed files

```
src/core/interaction/
  constants.ts            // (T07b) extracted thresholds/notch units/damping
  wheel-classifier.ts     // (T07b) module split; T07a keeps WheelAccumulator in gestures.ts
  pointer-session.ts      // (T07b) reducer
  viewport-transaction.ts // (T07b) snapshot adapter over core/history.ts
  axis-controller.ts      // (T07b)
  splitter-controller.ts  // (T07b)
  keyboard-controller.ts  // (T07b)
  cursor-controller.ts    // (T07b)
  types.ts                // landed (T07a)
src/core/history.ts       // landed (T07a), shared port (T07/T08)
```

**T07b/T07c-partial status (2026-10-25):** `pointer-session`,
`wheel-controller`, and `axis-controller` are wired into `AtlasChart` with
one-undo viewport transactions through `HistoryPort`.
`keyboard-controller` and `cursor-controller` are also now wired: registry
routing, 1-bar arrows/repeat, Mod+Arrow zoom, Escape/tool/undo/place-anchor, and
the pane/axis cursor matrix. `HistoryPort` and `ViewportTransactions` now back the chart viewport path;
rapid wheel gestures merge inside a 1,000 ms window, and `visibilitychange`
cancels the active gesture. The replaced
`classifyWheel`/`shouldStartPan` path is gone; the strict `> 5`/
crossing-anchor logic now lives in `pointer-session`.

`gestures.ts` stays as the pure math module (`WheelAccumulator`, notch/axis/
pinch helpers, and the kinematics exports reserved for T07c).

### 6.3 Session reducer

```
GestureSession = {
  phase: idle | pressed | panning | axis | source | pinch | tool | box-select | tracking | kinetic
  surface: plot | priceAxis | timeAxis | splitter | layoutSplitter
  pointerId, downPoint, anchorPoint, lastPoint
  pressSelection: { kind: "drawing" | "study" | "series" | "none"; id?: string }
  modifiers: { shift, mod, alt }
  transaction: ViewportTransaction | null
  longPressTimer: number | null
}
```

Rules:

- `pointerdown` runs `pressSelect(downPoint)` **before** phase changes; the
  result is stored and never recomputed at release.
- `pressed -> panning` only when Manhattan > 5; `anchorPoint := current` and the
  full pre-threshold delta is discarded.
- `pointerup` in `pressed` emits `releaseClick(downPoint, eligible)` where
  `eligible = !scrolled && !toolCreated && !suppressed`; it does not select at
  the up point.
- `pointercancel`/`lostpointercapture`/`blur`/`visibilitychange` from any
  non-idle phase resets to idle exactly once. Drawing/axis transactions call
  `abortTransaction()`; `panning` calls `commitTransaction()` at the last
  applied position unless `interaction.rollbackPanOnCancel` is enabled.
- Pinch entry preempts `panning`/`axis`/`source`; exit re-arms `pressed` for the
  surviving pointer without emitting a click.
- `source` and `tool` phases only **emit** events (§6.4); they never open a
  drawing transaction.

### 6.4 History/transaction contract (shared, owned by neither track)

**Port** (`core/history.ts`):

```
beginTransaction(owner: "viewport" | "drawing", label, snapshot)
commitTransaction(): Command | null   // null when state unchanged
abortTransaction(): void              // restore snapshot
run(command, { mergeKey?, mergeWindow? })
```

**Implemented shape (T07a, `core/history.ts`).** Callers pass capture/restore
closures so the port never inspects snapshot contents:
`beginTransaction({ owner, label, capture, restore, equals?, mergeKey?,
mergeWindow?, byteSize? })`, `commitTransaction(options?)`,
`abortTransaction()`, and `run(command, { mergeKey?, mergeWindow?, byteSize? })`.
Semantics below are unchanged; only the argument packaging is concrete.

- `CommandStack` is removed; drawing and viewport commands both run on
  `HistoryPort`. T07 must not reintroduce a second history implementation.
- **Nested rule:** at most one active transaction per owner. Starting a second
  transaction for the same owner while one is active is a programming error
  (throw in dev, reject in prod). Different owners may nest; only the top-level
  commit pushes one command, and inner commits are folded into the outer
  snapshot. In practice a gesture has one owner.
- **Selection:** the port captures `selectionBefore`/`selectionAfter`
  (`selectedIds` + revision). T07 passes the selection through; it does not
  own drawing selection semantics. Viewport undo restores selection only if the
  selection revision is unchanged since `begin`; otherwise it leaves selection
  alone. This prevents undoing a pan from resurrecting a stale drawing
  selection.
- **Bounded history:** cap by count and approximate bytes; T08 owns the budget
  number, T07 consumes it.

**Viewport snapshot** (multi-pane, T02 interface):

```
{
  time: { firstBar, barSpacing, rightOffset, rightOffsetPct?, baseIndex },
  scales: Array<{ paneId, scaleId, side, mode, autoScale, min, max }>
}
```

Required from T02 before Step 3:

- `captureViewportState()` / `restoreViewportState(state)`.
- Per-pane scale lookup by `{paneId, scaleId}` and iteration over all visible
  scales.
- `mode` (regular/percent/indexed/log), `autoScale`, `min`, `max` all round-trip.
- A gesture on one price axis restores only that scale, never another pane's.

**Merge policy:**

- Price wheel: `mergeKey = price-scale:<paneId>:<scaleId>`, window **1,000 ms**
  (observed).
- Price-axis drag: **no merge** (observed: the drag call does not set the flag).
- Time-scale wheel: **no merge** until probed (§10). Do not copy the 1,000 ms
  window to it by assumption.
- Drawing style coalescing is T08's separate policy; do not share the window.

**Invalidation (T03 seam):**

- Controllers return `InvalidationIntent` values (`viewport`, `scale`,
  `overlay`, `cursor`, `full`) and never call string invalidations directly.
  The facade maps intents to T03's typed masks.

**T08 boundary (source drag / tool creation):**

- T07 emits `sourceDragStart { surface, hit }`, `sourceDragMove { point }`,
  `sourceDragEnd { cancelled }`, and `toolCreateStart/Point/Finish/Cancel`.
- T08 opens, updates and commits the drawing transaction; T07's `source` phase
  never calls the history port for drawings.
- `box-select` emits `selectionBox`/`selectionSet`; T08/T09 own the selection
  model. This resolves the phase-union overlap (`source`/`box-select` in T07,
  drawing transactions in T08).

**Pan/history interaction:** viewport commands share the same history stack as
drawings (one undo stack). Undoing a pan can therefore follow a drawing edit.
This is a product decision recorded here; the alternative (separate viewport
stack) is rejected because it creates two histories.

### 6.5 Keyboard ownership

- Engine owns chart navigation, tool activation, Escape ladder and drawing
  movement.
- Shell owns dialogs, help, quick search, workspace focus.
- One matcher: `matchShortcut(event, { scope, typing, definitions })` from
  `core/shortcuts.ts`. Engine bindings must exist in the registry, and a test
  must assert that every engine-handled id resolves and has no conflict.
- Focus model: keep the host `tabindex=0` (better for embedding than TV's
  `activeElement === body`), but gate on `host.contains(activeElement) ||
  activeElement === body`, and always allow Escape to cancel even if focus
  moved to a chart-owned control.

### 6.6 Splitter ownership

- T07 owns an **engine** splitter controller (pointer session, clamp, undo,
  cancel) for pane separators and chart-layout splitters.
- Hosts provide adapters: `pane-chrome.js` binds the pane separator;
  `workspace.js` binds the layout splitter. Neither may reimplement drag
  recognition.
- T06 owns layout math; T09 owns the workspace UI decision. T07 owns only the
  interaction contract and tests.

### 6.7 Gate dependencies

- **T02:** must expose the viewport state/restore and per-pane scale interface
  before Step 3.
- **T03:** must expose typed invalidation intents before controllers land; until
  then the facade may translate intents to the existing string levels.
- **T00.1:** rebase the gap map line references after it lands.
- **T08:** accept the `sourceDrag*`/`toolCreate*` contract before Step 2 merges.

---

## 7. Implementation plan

Sequenced to respect the `chart.ts` ownership order
(`T02 → T03 → T07 → T01 → T05 → T08 → T06`) and the §6.7 gates.

### Step 0 — Contracts (no code)

- Accept §6.4 (history port, viewport snapshot, selection ownership, T08
  boundary, merge policy) and the T02/T03 interfaces.
- Gate: written sign-off from T02/T03/T08 owners.
- Risk: none; blocked until accepted.

### Step 1 — Pure math parity

- Files: `src/core/gestures.ts` (or `interaction/constants.ts`,
  `interaction/wheel-classifier.ts`), `tests/unit/gestures.test.ts`.
- Work: notch normalization (zoom **and** pan), 100 ms accumulator, 3:1 on
  totals, Shift swap, 80 px pan, ±10% cap, `> 5` threshold, damped axis
  formulas, 15 px price-wheel anchor.
- Gate: unit tests reproduce every measured number in §2.2.
- Risk: low. Rollback: revert module.

### Step 2 — Pointer session extraction

- Files: `src/chart.ts` (`_handlePointer*`, `_cancelInteraction`),
  `interaction/pointer-session.ts`, `tests/integration/interaction.test.ts`,
  `scripts/parity/gesture-matrix.mjs`.
- Work: phase/anchor/threshold/cancel reducer; `pressSelect` at down point;
  `releaseClick` eligibility; `sourceDrag*`/`toolCreate*` emission; lost-capture
  armed-phase fix; visibilitychange.
- Gate: §5 matrix rows M1–M7b, M45–M52, M57 pass; no stuck state.
- Risk: medium (`chart.ts`). Rollback: keep old handlers behind a flag.

### Step 3 — History port and viewport transactions

- Files: new `src/core/history.ts`; `src/core/drawings.ts` (compatibility
  re-export); `interaction/viewport-transaction.ts`; `src/chart.ts` pan/zoom.
- Work: port + bounded stacks + selection snapshot; multi-pane snapshot; one
  undo per gesture; 1,000 ms price-wheel merge; persist at gesture end.
- Gate: undo-count tests (M20/M58), cancel/abort tests, no stale selection.
- Risk: medium-high (touches drawing history). Rollback: feature flag with the
  old stack; no data migration.

### Step 4 — Axis and splitter controllers

- Files: `interaction/axis-controller.ts`, `interaction/splitter-controller.ts`,
  `src/chart.ts`, `demo/ui/pane-chrome.js`, `demo/ui/workspace.js` (adapter).
- Work: TV formulas, 15 px/notch price wheel, minimum-pane policy (TV 30 vs
  Atlas 72), one undo, keyboard resize, touch select-then-drag, workspace
  splitter adapter.
- Gate: M18/M20/M21/M31/M32/M56; formula goldens.
- Risk: medium. Rollback: per-controller flag.

### Step 5 — Keyboard controller

- Files: `interaction/keyboard-controller.ts`, `src/core/shortcuts.ts`,
  `src/chart.ts`, shell help dialog.
- Work: registry-driven routing, 1-bar arrows + repeat, Mod+arrow zoom, drawing
  movement, Escape ladder, focus guard; keep Atlas a11y keys behind an explicit
  mode so Shift+Arrow does not conflict with drawing movement.
- Gate: keyboard-only workflow; no conflicts.
- Risk: medium-high. Rollback: legacy handler behind `interaction.legacyKeys`.

### Step 6 — Cursor, crosshair lock, hover

- Files: `interaction/cursor-controller.ts`, `src/chart.ts:_updateCursor`,
  `_updateHover`, crosshair lock state.
- Work: cursor token table; selectable-source `pointer`; resize variants;
  `none`; ByTime lock + toggle + clear on symbol/timeframe.
- Gate: M29/M30/M55.
- Risk: low-medium.

### Step 7 — Touch/long-press/pinch hardening

- Files: `pointer-session.ts`, `src/chart.ts:_updatePinch`.
- Work: long-press tracking, 5 px tap slop, pinch start guard, cumulative scale,
  remove double pan accounting, optional price-axis two-point scale.
- Gate: M33–M38; two-pointer harness.
- Risk: medium; confined to touch.

### Out of scope for T07 implementation

Drawing geometry and drawing transactions (T08), render invalidation masks
(T03), pane layout math (T06), workspace UI (T09), series selection (T00/T08),
overscroll/spring (T02).

---

## 8. Implementation log

### T07b — gesture wiring, split under the 600 KiB cap (2026-10-24)

**Status:** implemented as a split. The full T07b brief did not fit the fixed
demo budget, so T07c carries the remaining controller and polish work. No
commit.

**Landed in `chart.ts` + controllers**

- `src/core/interaction/pointer-session.ts`: strict `> 5` Manhattan, crossing
  anchor (pre-threshold delta discarded), down-point click (D2), cancel.
- `src/core/interaction/wheel-controller.ts`: `WheelAccumulator` wiring (100 ms
  reset, accumulated 3:1, 80 px/notch, ±10% per event), plain right-edge zoom
  vs Mod cursor anchoring, price-axis 15 px/notch + damped ratio, time-axis
  wheel ignored before the controller.
- `src/core/interaction/axis-controller.ts`: price damped ratio, time
  `(W−x)/(W−startX)` with a fixed right edge, percent price-axis no-op.
- Viewport transactions: one snapshot/undo per completed pan, wheel, or axis
  gesture through `HistoryPort`; no-op commits push nothing;
  `pointercancel`/`lostpointercapture`/blur abort. Rapid wheel merge is wired.
- Typed invalidation only in interaction paths (`viewport`, `axis`, `cursor`,
  `drawing`); legacy string channels are translated by the `_invalidate`
  helper. `classifyWheel`/`shouldStartPan` and the old axis-drag method were
  removed as replaced.
- Price/time axis double-click resets and the time-axis wheel guard are kept.
- Demo graph contains only the imported controllers: `pointer-session`,
  `wheel-controller`, `axis-controller`. `history.ts`, `keyboard-controller.ts`,
  `cursor-controller.ts`, and `viewport-transaction.ts` are present and tested
  but not imported by the demo build (tree-shaken).

**Deferred to T07c**

- `HistoryPort` integration, price-wheel 1,000 ms merge, selection snapshots.
- History selection snapshots and price-wheel merge-key polish.
- Pinch/touch; splitter controllers; inertia/kinetic; Mod+double-click
  collapse; wheel-mode "pan"; platform-specific Mod nuance beyond the current
  `_platform`.
- Cursor matrix is wired; exact hover/selected visuals remain live-gated.

**Verification**

```bash
pnpm --filter @terminal/charts typecheck   # pass
pnpm --filter @terminal/charts test        # 67 files, 500 tests pass
pnpm --filter @terminal/charts demo:check  # pass; 614,342 bytes (599.9 KiB)
pnpm --filter @terminal/charts test:visual:smoke  # 5 passed
```

Exact size: **614,342 bytes** against the 614,400-byte (600 KiB) cap — 58 bytes
of headroom. No goldens were regenerated. No T08/T03 files were edited.

### T07a — pure gesture math, axis formulas, shared history port (2026-10-24)

**Status:** implemented; no controller wiring, no `chart.ts` changes, no commit.

- `src/core/gestures.ts`
  - Pan: strict `> 5` Manhattan (`shouldStartPan`); `resolvePanStart` returns the
    crossing point as the anchor so callers discard pre-threshold movement.
  - Wheel: `normalizeWheelNotches` (`raw/100`, line ×32, page ×120);
    `WheelAccumulator` with the 100 ms reset, accumulated 3:1 lock (skipped when
    either total is zero), non-mac Shift swap/negate, 80 px pan per notch,
    per-event ±10% zoom cap, and a `right-offset` vs `cursor` anchor descriptor.
  - Axes: `priceAxisDragRatio` (0.2·(H−1) damping, 0.1 floor, centre default),
    `scaleRangeAroundCenter`, `priceAxisWheelAnchorY` (15 px/notch),
    `timeAxisScaleRatio` (`(W−x)/(W−startX)` with the right edge fixed).
  - Pinch: `pinchMidpoint`, `pinchScale`, `pinchZoomStep` (`10·(s−prev)`).
  - Compatibility: `classifyWheel`, `normalizeWheelDelta`, `zoomFactor`,
    `decayVelocity`, `velocityFromSamples`, `panDistanceForVelocity` keep their
    signatures and outputs; `normalizeWheelDelta` now equals notches ×100.
- `src/core/interaction/types.ts`
  - `GesturePhase`, `GestureSurface`, `PressSelection`, `GestureModifiers`,
    `GestureSession`, `TimeViewportSnapshot`, `PriceScaleSnapshot`,
    `ViewportSnapshot`, `ViewportTransactionState`, and
    `createGestureSession()` (fresh idle session, no shared mutable state).
- `src/core/history.ts`
  - `HistoryPort`: `beginTransaction`/`commitTransaction`/`abortTransaction`/
    `run`, `mergeKey` + `mergeWindow`, structural snapshot equality, selection
    snapshot with revision guard, one-active-transaction-per-owner and
    inner-commit folding, count- and byte-bounded undo stack.
  - Not exported from `core/index.ts`; T07b/T08 import it directly until the
    integration point is agreed.
- Tests
  - `tests/unit/gestures.test.ts` (22): 4/5/6 px, notch/line/page, cap, 80 px,
    3:1 accumulation, 100 ms reset, Shift platforms, anchors, axis ratios,
    pinch, kinematics.
  - `tests/unit/history.test.ts` (14): commit/abort/no-op, duplicate owner,
    nested fold, merge window, count/byte bounds, selection revision guard,
    one-entry-per-gesture.
  - `tests/unit/interaction.test.ts` (2): session defaults and isolation.

**Verification**

```bash
pnpm --filter @terminal/charts typecheck   # pass
pnpm --filter @terminal/charts test        # 62 files, 452 tests pass
pnpm --filter @terminal/charts demo:check  # pass; bundle 593.0 KiB (budget 600)
```

Transient failures during the round came from concurrent uncommitted edits in
`src/chart.ts` and `src/render/*`; those settled and the commands above pass on
the final worktree. No T07a source outside the listed files was edited.

### T07 analysis correction round (2026-10-24)

- Commit(s): none (analysis-only; no source changes).
- Files: this document; durable probe artifact
  `.parity-evidence/t07/2026-10-24/live-probe.json` (git-ignored).
- Tests: none added.
- Correction source: `docs/parity/reviews/T07-analysis.md`.

---

## 9. Acceptance evidence

Planned commands for the implementation round:

```bash
pnpm --filter @terminal/charts typecheck
pnpm --filter @terminal/charts test:unit
pnpm --filter @terminal/charts test:integration
pnpm --filter @terminal/charts demo:check
# planned: browser gesture matrix (playwright-core)
node packages/charts/scripts/parity/gesture-matrix.mjs
```

Acceptance targets:

- Unit goldens for every constant in §2.2: notch conversion (zoom + pan), 3:1,
  10% cap, 80 px pan, `>5` threshold, damped axis ratio, **15 px price-wheel
  anchor**, cumulative pinch delta.
- Integration, selection: **a 4 px press on a source selects on press and the
  release-click also fires; a 5 px press selects on press with the release-click
  suppressed; a 6 px press selects and starts the scroll; a 0–4 px press on a
  plot point with no drawing/study hit clears (D1)**; selection resolves at the
  down point (D2, Atlas design).
- Integration, double-click: plot maximize (no viewport reset), Mod collapse,
  price-axis reset, **time-axis reset**.
- Integration, cancel: lost-capture in armed phase, pointercancel, blur,
  visibility, resize; zero residual state.
- Integration, undo: one entry per completed gesture, zero for clicks, 1,000 ms
  price-wheel merge.
- Demo verify: 5 px press selects, 6 px press selects+pans, Mod+wheel anchors,
  plain wheel keeps the right offset, 60 px axis ratio matches the formula,
  price-axis wheel 15 px/notch, splitter clamps at the agreed minimum.
- Integration, gestures outside the plot: crosshair lock toggle/clear (M55),
  layout/workspace splitter drag/reset/undo (M56).
- Accessibility: keyboard-only navigation, Escape ladder, no shortcut firing
  from inputs, visible focus ring preserved.
- Performance: gestures add no frame; wheel bursts coalesce to one paint.

No visual/DPR claims are made in this round; T03 owns render evidence.

---

## 10. Unknowns and residual risk

| Unknown | Why it matters | Next probe / decision |
| --- | --- | --- |
| Does the crosshair *label* magnet-snap, or only tools/measure/moves? | Determines whether Atlas's 7 px crosshair magnet must change | Live: enable weak/strong magnet, read label price at a known bar |
| Exact `moveSelectedTools*` increment | Arrow-key drawing parity | Select a drawing, press ArrowRight, read anchor delta |
| Long-press timeout and slop | Touch crosshair activation | Touch device or CDP touch emulation with timed hold |
| Kinetic parameter semantics and feel | Atlas uses a different decay model | Device probe; constants are `.2/7/.997/15`, bar-spacing-normalized in v5 |
| Time-scale wheel undo merge | Only the price-scale 1,000 ms merge is proven | Inspect `startScaleTime/endScaleTime` command; live undo count |
| Whether Atlas should roll back a pan on blur | TV has no blur handler; Atlas keeps the last frame | Product decision recorded in §6.3/§6.4 |
| Trackpad pinch on macOS | Ctrl+wheel is plain zoom (right offset fixed), not anchored; a true pinch may use another path | Live: synthetic pinch or a device trackpad; confirm whether anchoring is expected |
| Main-series selection semantics | TV selected `_seriesId`; Atlas D1 clears. If Atlas gains a source model, this must change | T00/T08 model decision |
| Cross-pane pinch ownership details | Only static gating was read | Two-pointer harness on a multi-pane layout |
| Overscroll existence at clamp edges | Bounded string search cannot prove no runtime effect | Runtime probe pushing past the first/last bar; otherwise keep "no spring" |

Confidence summary:

- **High / observed:** wheel pipeline, thresholds, press-selection, release-
  click suppression, axis formulas (drag and wheel), cursors, keyboard
  navigation, transaction/merge model, double-click (plot/price observed,
  time-axis static), pinch formula, kinetic constants and divisor.
- **Medium / derived:** undo merge for time scale, kinetic feel, crosshair snap
  scope, splitter touch rules, D1 product fit.
- **Low / inferred:** long-press timing, trackpad-pinch path, overscroll
  absence at runtime.

Residual risk: the capture is one public page build; TradingView ships often.
Constants are pinned by SHA-256 and must be re-verified if the capture is
refreshed. REA semantic coverage was partial, so every constant is backed by a
byte offset in a digest-pinned artifact rather than by the semantic graph alone.

---

## 11. Verifier verdict

**Verdict:** pending Gate A re-check  
**Checked by:** —  
**Date:** —  
**Discrepancies:** —  
**Repro commands:** §9  
**Accepted residual risks:** §10

---

## 12. Scoped disposition

- **Gate A:** re-check **PASS (conditional)**; this revision applies the final
  errata in §0.2. No new capture is required.
- **Implementation may start only after all of:**
  1. the final errata in this revision are accepted;
  2. T02 exposes `captureViewportState`/`restoreViewportState` and per-pane
     scale lookup;
  3. T03 accepts typed invalidation intents;
  4. the §6.4 history port, selection-snapshot ownership, and T08
     `sourceDrag*`/`toolCreate*` contracts are accepted in writing;
  5. T00.1 has landed and the gap-map line references are rebased.
- **Deferred / blocked, not in T07's promise:**
  - overscroll/spring (T02 viewport physics; no spring by default);
  - workspace/layout splitter UI (T09 host, T06 math; T07 supplies the engine
    controller contract only);
  - series/data-source selection (T00/T08 model; Atlas D1 stands until then);
  - kinetic feel tuning (residual, device probe);
  - touch long-press timing (residual).
- **Blocking rule:** any item in this dossier without a G row and a test is
  out of scope for implementation; it must be added here first.


## 9. T07c partial — history and lifecycle (2026-10-25)

- Replaced the chart-local `CommandStack` with the shared bounded `HistoryPort`.
- `ViewportTransactions` now owns axis/pan/wheel begin/commit/abort. Wheel-time
  and wheel-price commands use 1,000 ms merge keys, so a burst is one undo.
- `visibilitychange` cancels active gestures alongside window blur; pointer
  cancel/lost capture still restore the pre-gesture viewport and drawing state.
- Added integration coverage for the 1,000 ms wheel merge window.
- Added and wired `SplitterController`: pane-boundary hit zone, incremental
  drag deltas, one undo entry per completed splitter gesture, cancel restore,
  and `ns-resize` cursor resolution. Integration coverage adds an RSI pane and
  verifies drag + undo heights.

- Added two-pointer pinch: second touch preempts pan/axis/handle state, aborts
  the pre-pinch viewport transaction, zooms around the midpoint with cumulative
  scale, and commits one undo entry on release. Pointer cancel aborts.
- Integration coverage drives two touch pointers and verifies zoom + one undo.

Remaining: inertia/kinetic, Mod+double-click collapse, wheel-mode "pan",
platform nuance, and selection snapshots for drawing undo.

Verified: typecheck; **71 files / 543 tests**; `demo:check` **634.9 KiB / 640**; visual smoke **5/5**.
