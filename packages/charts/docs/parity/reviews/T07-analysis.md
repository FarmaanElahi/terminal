# T07 — Analysis Gate A Review

**Verdict:** PASS — Gate A final
**Track:** T07 — Gestures and command controller
**Artifact reviewed:** `packages/charts/docs/parity/T07-gestures.md`
**Artifact SHA-256:** `29d7549e1d9de937aac52d707676eec8515560042ff346010791e850ebe5c7b1`
**Round-1 verdict:** FAIL (superseded by §0; retained in §11)
**Baseline:** `039218970ff4a959203dd70b1c4edfade78d4904` (`0392189`)
**Execution board:** `packages/charts/docs/19-reference-platform-parity-execution.md` (`41320c5df45138cf051fe0497518ec9a2cdd55068306066d6fb93d255b057c36`)
**Reviewer:** independent verifier, fresh context
**Date:** 2026-10-24
**Review mode:** read-only. No source, test, config, app, or analysis-document edits. The only durable write is this review. Temporary probe scripts and raw JSON live under git-ignored `.parity-evidence/review/t07/`.

> **Workspace note.** While this review ran, another process modified the
> working tree (`chart.ts` at 14:19:55, +442/−24; later `ui.js`,
> `workspace.js`, `browser.ts`, `renderer.ts`). Every Atlas claim below was
> re-checked with `git show 0392189:<path>` against the committed baseline, not
> the moving worktree. The current worktree is no longer the baseline; T07 must
> rebase its line references before implementation.

---

## 0. Final Gate A re-check (2026-10-24, errata applied)

**Final verdict: PASS.** The round-1 material defects in the selection model,
G6, E9, and the gap map are corrected, and the seven follow-up errata are
applied. The behavior model and the Atlas gap map are supported by the pinned
evidence. No behavior-model blocker remains; implementation still requires the
§12 prerequisites.

**Artifact identity.** Updated dossier SHA-256
`29d7549e1d9de937aac52d707676eec8515560042ff346010791e850ebe5c7b1`
(supersedes `7f8396ff…`, and the round-1 `e4362881…`). The five cited bundle
hashes still match the captured bytes; the durable probe
`.parity-evidence/t07/2026-10-24/live-probe.json` is present (37,005 bytes,
`0847685ada36dcf25d4705032f1e23ced135fa59fed88da91644909e5362e0db`).

### 0.1 Corrections verified

| Fix | Status | Re-check |
| --- | --- | --- |
| **P0-1 selection model** | **Verified** | E1a/E1b split; §3.3/§3.9 press-selection at the down point, release-click separate and suppressed at ≥5 px; E19 main-series `_seriesId`; D1 documented; M1/M3/M4/M4b/M7/M57 updated; `selection-volume-raw` and `click-steps-raw` support 5 px press-select and 6 px press-select+scroll. |
| **P0-2 G6** | **Verified** | G6 no longer claims `resetView()`; states that `toggleMaximizePane` already exists and `resetView` is unreachable; adds Mod+collapse; G25/M23 add time-axis double-click reset at `chart.ts:2533`. |
| **P0-3 E9/G12** | **Verified** | E9 and the artifact table now say the `78312` kinetic divisor is **bar spacing** (`fl()`), not DPR; `22240` constants are unscaled; G12 forbids a DPR-scaled port. `fl()` is now cited at 65,438. |
| **P0-4 gap map** | **Verified** | G21 crosshair lock, G22 long-press/tracking, G23 workspace splitter, G24 overscroll deferred to T02, G25 time-axis reset; M32 relabelled Atlas-only; M35/M55/M56 added. G23 now states T07 engine controller + host adapter, T06 layout math, T09 shell placement. |
| **P0-5 baseline** | **Verified** | §4 preamble pins `0392189` and requires a T00.1 rebase; G13 is now `:725`; G16 `:1930`; G17 says the shell consumed the registry at baseline, not `chart.ts`; all G rows resolve at the baseline or are explicitly “no equivalent”/deferred. |
| **P1-6** | **Verified** | `22240` 1,361,192 and `78312` 179,319; durable probe path; noisy `{5 px, −55 px}` record disclosed and discarded with the double-click-window explanation. |
| **P1-7** | **Verified** | E1a/E1b, E18 price-axis double-click observed, E20 macOS Ctrl+wheel plain zoom; §3.6/§10 updated. |
| **P1-8** | **Verified** | G3 partial notch model, G17 shell ownership, G11 preemption, and G1 current-crossing wording (“up to threshold px; 6 px at the current `>=5` threshold and 6 px after the fix”) are corrected. |
| **P1-9** | **Verified** | G19 records the `_handleLostCapture` armed-phase early return; M46 requires cancelling the armed phase. |
| **P1-10** | **Verified** | §3.9/G10/M57 separate `pressSelect(downPoint)` from `releaseClick`; the reducer does not re-resolve at the up point. M57 is labelled **D2** as an Atlas design rule, not a measured reference claim. |
| **P1-11** | **Verified** | §6.4 adds the `core/history.ts` port, nested-owner rule, selection revision, multi-pane snapshot, 1,000 ms price-wheel/no-merge drag policy, T03 invalidation intents, and T08 `sourceDrag*`/`toolCreate*` boundary. |
| **P1-12** | **Verified** | Matrix adds M1–M4b/M7/M7b/M23–M25/M32/M35/M46/M55–M58; §9 acceptance covers 4/5/6 px, D1, down-point selection, double-click, cancel, and undo. |
| **P2-13** | **Verified** | G13 `CommandStack` at `:725`. |
| **P2-14** | **Verified** | E8/§3.4 describe the cumulative pinch scale, not a per-event ratio. |
| **P2-15** | **Verified with caveat** | REA call parameters are recorded; the cited Evidence ID remains opaque and is covered by the dossier’s reproducibility caveat. |

### 0.2 Errata confirmed

| # | Erratum | Re-check |
| --- | --- | --- |
| X1 | Capture-directory digest/unselected count | §2.1 now separates capture-time `ba1ba1cf…`/364 from the current shared `598ae20e…`/380 relevant/377 unselected, and states the bundle hashes, probe, and REA counts are unchanged. |
| X2 | G1 crossing wording | §4 G1 now says “up to threshold px; 6 px at the current `>=5` threshold and 6 px after the fix.” |
| X3 | E19 raw probe and “no selectable source” | E19 cites `selection-volume-raw` and says “no drawing/study hit”; the wording is applied to M1, §3.9, §9, and D1. |
| X4 | E9 `fl()` offset | E9 now cites 65,438; the bar-spacing claim is unchanged. |
| X5 | G23 ownership | G23 reconciles T07 engine controller + host adapter, T06 layout math, and T09 shell placement; `workspace.js` is a thin adapter, not a second implementation. |
| X6 | M7b and §3.3 press/release conflation | M7b is labelled D1; §3.3 says press-selection is applied at pointerdown and release-click is eligible only at 0–4 px, suppressed at 5 px. |
| X7 | M57 no-re-resolve rule | §3.9, M57, §5.3, and §9 label it **D2 (Atlas design)**, not a measured reference parity claim. |

**Remaining blocker:** none. The §12 prerequisites are implementation gates,
not analysis-gate blockers.

### 0.3 May T07 proceed to implementation?

**Yes, under the §12 prerequisites.** The analysis gate is PASS; no errata
remain. Implementation may start only after:

1. This Gate A re-check is recorded as PASS (this section).
2. T02 exposes `captureViewportState`/`restoreViewportState` and per-pane scale
   lookup.
3. T03 accepts typed invalidation intents.
4. The §6.4 history port, selection-snapshot ownership, and T08
   `sourceDrag*`/`toolCreate*` contracts are accepted in writing.
5. T00.1 has landed and the gap-map line references are rebased.

### 0.4 Residual unknowns accepted

The §10 table remains the accepted set: crosshair-label magnet scope,
`moveSelectedTools*` increment, long-press timing, kinetic feel, time-scale
wheel merge, pan-rollback policy, trackpad-pinch path, main-series/D1 product
fit, cross-pane pinch ownership, and runtime overscroll at clamp edges. The
capture-time/current directory distinction is recorded in §2.1; it is not a
behavior unknown.

---

## 1. Verdict summary (round 1, superseded)

> The findings below are the round-1 FAIL review, retained for audit. The final
> decision is §0: PASS.

T07's **reference platform behavior model is mostly supported**, but it is not ready
for implementation. The wheel pipeline, axis formulas, magnet threshold,
keyboard model, cursor set, and transaction shape all reproduce. Three defects
are material to this track:

1. **The selection model is contradictory.** reference platform runs its selection
   macro on **pointerdown**. A 5 px press on a selectable source selects it; a
   6 px press selects it *and* then starts the scroll; and a main-pane plot
   click selected the main series (`_seriesId`) in the captured build rather
   than an empty selection. The dossier says “selection happens on click only” and “a drag never changes
   selection” (§3.9, §5.3, M7), and M1 expects
   `selection.hasSelection=false` after an empty-plot click. Those claims do
   not match the live build. The release-click handler is suppressed at 5–6 px,
   but press-selection is a separate path. Atlas selects drawings on
   pointerdown but clears on release for a click with no drawing; the models
   differ for plot/main-series clicks. Fix M1/M7/§6.3/G10; keep the 5 px pan
   threshold.
2. **The Atlas G6 code claim is false.** G6 says the empty plot currently calls
   `resetView()`. At `0392189`, `_handleDoubleClick` calls
   `toggleMaximizePane()` for any inside-plot point; `_paneAt()` cannot return
   null for a point that `_insidePlot()` just accepted. `resetView()` is
   unreachable on the inside-plot path. G6 also omits the missing **time-axis**
   double-click reset that its own matrix M23 requires.
3. **The kinetic-scaling attribution is wrong.** E9 says the v5 path divides
   kinetic parameters by the **pixel ratio**. In `78312`, the divisor is the
   time scale's **bar spacing** (`fl()` returns `this.hc`), not DPR. The
   mobile-only default and the `.2 / 7 / .997 / 15` constants are correct; the
   scaling denominator is not.

The gap map is also **incomplete against the dossier's own scope and the
execution board**: crosshair lock and the chart-layout splitter have no G row
or matrix row; touch long-press has M35 but no G row; overscroll/spring has
neither. M32 contradicts §3.5 on pane-separator double-click. G17's “partially
consumed” is false at the baseline (chart.ts consumed none), and G3's “no /100
notch model” is too broad (zoom already uses `/100`).

On the positive side, **E1's 5 px click claim is supported for source
selection**: 5 px does not scroll and a 5 px press on a source selects it; 6 px
starts the scroll and the first offset change is at 7 px. The only nuance is
that the *release-click* handler is suppressed at 5–6 px. That is a selection
path distinction, not a reason to reject the 5 px threshold.

**Disposition:** return to the analyst for a focused correction round. No new
capture round is needed; the hashes, REA counts, and live geometry all
reproduce, and this review supplies the press-selection vs release-click
measurement that the dossier was missing. A corrected dossier can be
re-reviewed against the same evidence.

---

## 2. Evidence identity re-checked

### 2.1 Commands

```bash
cd /Users/farmaan/Public/Code/terminal-charts/.parity-evidence/reference-platform/2026-10-24
shasum -a 256 \
  js/22240.69a6062e1d9b14715f04.js \
  js/main_chart.567b79df292f502504e5.js \
  js/chart-widget-gui.1704d20e4e7969de2039.js \
  js/chart-events-service.788f9a98829b3a0d29ec.js \
  js/78312.ea404ad3b43004d1d63d.js
for f in \
  js/22240.69a6062e1d9b14715f04.js \
  js/main_chart.567b79df292f502504e5.js \
  js/chart-widget-gui.1704d20e4e7969de2039.js \
  js/chart-events-service.788f9a98829b3a0d29ec.js \
  js/78312.ea404ad3b43004d1d63d.js; do stat -f '%z %N' "$f"; done

python3 - <<'PY'
import json
d = json.load(open('network.json'))
for row in d:
    if any(k in row['url'] for k in ('22240.', 'main_chart.', 'chart-widget-gui.',
                                     'chart-events-service.', '78312.')):
        print(row['bytes'], row['sha256'], row['file'])
PY

shasum -a 256 /private/var/folders/2w/q21h9bd97xnf4vlvj0w131l00000gn/T/opencode/tvprobe/T07-live-probe-2026-10-24.json
```

### 2.2 Bundle identity

| Artifact | Cited bytes | Computed bytes | SHA-256 (cited = computed) | Match |
| --- | ---: | ---: | --- | --- |
| `js/22240.69a6062e1d9b14715f04.js` | 1,361,155 | **1,361,192** | `5d998c7add3317cb1426f64f11c12306469eb78b5bdbd5c03f12e1a0f0952318` | hash ✓, bytes ✗ |
| `js/main_chart.567b79df292f502504e5.js` | 124,364 | 124,364 | `7f54fb968e55668d78a81428795507dba1ec60ce97c724ed93e5e12c6eb1bf8b` | ✓ |
| `js/chart-widget-gui.1704d20e4e7969de2039.js` | 203,504 | 203,504 | `639d67217868dcb348b5ade03ee9335da5f714cdf8c52c55e330eabec89887ce` | ✓ |
| `js/chart-events-service.788f9a98829b3a0d29ec.js` | 19,750 | 19,750 | `be7de1e78dceb4f3fd81b6d4714872e93da74e5d1a9da4fe0d3c5ce0a565a99e` | ✓ |
| `js/78312.ea404ad3b43004d1d63d.js` | 179,317 | **179,319** | `9220b8e18a335c4a6ff6d09947140c22258ae144603a00deb994e0bd7961ed87` | hash ✓, bytes ✗ |
| live probe `T07-live-probe-2026-10-24.json` | — | 37,005 | `0847685ada36dcf25d4705032f1e23ced135fa59fed88da91644909e5362e0db` | ✓ |

The two byte-count errors are typos, not identity failures: `network.json`
records 1,361,192 and 179,319, and the cited hashes are the captured hashes.
The T00 gate review independently recorded `22240` as 1,361,192. Fix the table
for consistency.

The live probe is present, outside the repository as the dossier says, at the
temp path above. Its `bundles` block repeats the three primary hashes and its
`captured`/`target` fields match the dossier. Because the temp directory is
ephemeral, the analyst should copy the JSON into `.parity-evidence/` (already
git-ignored) if the artifact is meant to outlive the session.

### 2.3 Provenance and role checks

- Every cited filename resolves to exactly one `network.json` entry; the
  entry's `bytes` and `sha256` equal the on-disk values.
- `chart-events-service` contains zero occurrences of `wheel`, `pinch`,
  `crosshair`, `barSpacing`, `pointerdown`, or `gesture`, and does contain
  `economic`/`calendar` hits. The dossier's “inspected, not gesture-related”
  label is supported.
- `chart-widget-gui`'s seven `wheel` hits are middle-click
  `_onWheelClicked`/`remove source` handlers in the object-tree chrome, not
  plot wheel handling. The dossier's pane-chrome/context-menu role is
  supported.
- `main_chart` contains seven `ui-draggable` hits and a generic pointer
  backend with `pointerdown`/`pointercancel`/`lostpointercapture`, consistent
  with the dossier's “generic `ui-draggable` pointer helper.” The dossier's
  “no pointercancel/lostpointercapture/blur in the chart bundle” statement is
  true for `22240`; it is not true of this generic page helper. Keep the
  qualification “in the chart bundle.”

### 2.4 Live geometry

The independent run reproduced the dossier exactly:

| Surface | x | y | w | h |
| --- | ---: | ---: | ---: | ---: |
| pane | 56 | 42 | 970 | 791 |
| price axis | 1026 | 42 | 64 | 791 |
| time axis | 56 | 833 | 970 | 28 |

Viewport 1440×900, DPR 1, en-US, UTC, reduced motion. The analyst's
`T07-live-probe` `geo` block has the same numbers.

---

## 3. REA reproducibility

### 3.1 Calls

Two focused calls were made (the combined call covers three bundles), using the
dossier's directory and exact `source_paths`, with `detail: "summary"`:

| Run | Input | Source paths | Evidence ID | Parent |
| --- | --- | --- | --- | --- |
| Combined 3-file | `.parity-evidence/reference-platform/2026-10-24`, `format: directory` | `js/22240…js`, `js/main_chart…js`, `js/chart-widget-gui…js` | `ev_d8b266b4a31751e7e9dd7039164844b7edd08770381809941965c7419b1e9e5b` | `ev_0520a0c04ee2dafb4d8269c52f631de1d63d89ac5c4d79931553d2860b55a53c` |
| 22240-only | same | `js/22240…js` | `ev_6407ba9cf9522b658470554d2d3bc0d6cb5fbc81dd540978c008a94eb4664ce9` | `ev_c2563bada91a5da8c3d2f66da28bf77e60b5b6ae97e055682294abc5892639f4` |

### 3.2 Counts

| Run | Files | Modules | AST nodes | Findings | Parse failures | Unselected | Root digest |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Combined, reproduced | 3 | **394** | **420,679** | **7,108** | **0** | **364** | `ba1ba1cf9492b1678b7fcc72a48811c2e6f30494e3c806d96667024d0a07ae3f` |
| Combined, dossier | 3 | 394 | 420,679 | 7,108 | 0 | 364 | same |
| 22240-only, reproduced | 1 | 236 | 340,669 | 3,219 | 0 | 366 | same |

The count identity is exact. The dossier's cited Evidence ID
`ev_2561b70c2f6eb59956485e0bfa070f073352c113c31038a423ec2c34816df679` was
**not** reproduced with the same directory, exact `source_paths`, and
`detail: "summary"`; the root digest and statistics reproduce exactly. REA
evidence IDs can depend on retained-view/parameter choices, so the dossier
should record the full call parameters (including node limits and detail) next
to the ID. This is a traceability caveat, not a count failure: the content
identity reproduces.

Both runs report `semantic_graph.coverage.status = partial` and a resource
constraint (“exceeds the parent's remaining result budget”; the 22240-only run
also has zero retained closure relations). That independently supports the
dossier's decision to read constants from digest-pinned **bytes at offsets**
rather than from the semantic graph.

### 3.3 Offset checks

All offsets are byte offsets into `22240.69a6062e1d9b14715f04.js` unless noted.
The short excerpts below are behavior descriptions, not copied assets.

| Dossier location | What is at the offset | Support |
| --- | --- | --- |
| `22240@181,386` (E2/E3) | `we(e,t)`: `deltaX/=100`, `deltaY/=100`, then page ×120 / line ×32; `processWheel`: `timeStamp-prev>100` reset, non-mac Shift swap+negate, accumulate, `|Σx| ≥ 3|Σy|` drops Δy, `|Σy| ≥ 3|Σx|` drops Δx | Confirmed |
| `22240@241,521` (G4) | Price-axis wheel: `n + 15*t` anchor, then `startScalePrice/scalePriceTo/endScalePrice`; `preventDefault`, `stopPropagation` | Confirmed |
| `22240@473,132` (E6) | Price-axis drag: `startScale` stores `H−y`; `scaleTo` uses `(start + .2(H−1))/(now + .2(H−1))`, `Math.max(t,.1)`, `scaleAroundCenter`, `setMode({autoScale:false})` | Confirmed |
| `22240@572,281` (E7) | Time-axis drag: `clamp(W−x)/clamp(W−startX)`, `setBarSpacing(start·ratio)`, percentage right-offset preservation | Confirmed |
| `22240@276,166` (E8) | Pinch start requires no scrolling pane and no pinching pane; `handleScale.pinch`; request `10*(s−prevPinchScale)` at `e.x`; `prevPinchScale=s` | Confirmed |
| `22240@299,637` (E14) | Drag pan: `beginUndoMacro("scroll")`; `startScrollTime`/`startScrollPrice`; `_finishScroll` calls `endScrollTime`, `endScrollPrice`, `endUndoMacro` | Confirmed |
| `22240@257,151` (E14 merge) | `PriceScaleChangeUndoCommand.canMerge` requires same model/pane/scale and `|Δt| < 1,000 ms`; `merge` updates the timestamp; the price **wheel** path passes `tryMergeConsecutiveScales = true` (the price-axis drag call omits the flag, so it does not merge) | **Resolves the merge unknown: 1000 ms for price wheel, not the dossier's suggested 400 ms** |
| `22240@874,504` (E9/E10) | `useKineticScroll: isAnyMobile`; defaults `handleScale {mouseWheel, pinch, axisPressedMouseMove:{time,price}}`, `handleScroll {mouseWheel, pressedMouseMove, horzTouchDrag, vertTouchDrag}` all true | Confirmed |
| `22240@57,821` (E11) | `document` keydown/keyup; active chart; `activeElement === body` (text editor allowed for Tab); `!defaultPrevented`; `moveByBar`; `zoomIn/zoomOut` | Confirmed |
| `22240@176,053` (E11 repeat) | `moveByBar`: `s=300`, step `floor(max(0, elapsed−300)/100)+1`; `stopMove` on keyup | Confirmed |
| `22240@601,200` (E12) | Magnet: nearest OHLC/study plot; weak snap when `|y−candidate| < 50`, strong always; `magnetSnapsToIndicators` | Confirmed |
| `22240@1,087,609` (E12) | Default magnet mode `WeakMagnet` | Confirmed |
| `22240@269,659` (E13) | Cursor map: `pointer`, `ns-resize`, `ew-resize`, `nesw/nwse`, `default`, `grabbing`, `text`, `none`; drag = `grabbing` | Confirmed |
| `22240@519,735`, `702,722`, `816,935` (E14) | Price scale start/end snapshots; undo push only when state changed; model wrappers | Confirmed |
| `22240@341,510` (§3.7) | `ChartCrosshairLockVerticalCursor` action; `ByTime` lock stores `{type: ByTime, time}` | Confirmed |
| `22240@277,607` (§3.6) | Touch double-tap slop `|Δx|+|Δy| < 5` | Confirmed; note this is `<5`, not `≤5` |
| `78312@112,475` (E9) | `new xs(.2/t, 7/t, .997, 15/t)` where `t = s.fl()`; `fl(){return this.hc}` and `Oc/Ms` show `hc` is **bar spacing** | **Contradicts “pixel ratio”** |

**Zero-axis nuance for E3:** the code short-circuits the axis lock when either
accumulated total is exactly zero (`0===Σx || 0===Σy || …`). This is
equivalent to “keep both” for practical events, but the dossier's prose should
say “when both totals are non-zero” for exactness.

**Time-scale wheel merge:** the price-scale `Si` command has the 1000 ms merge
window; the time-scale path (`startScaleTime/endScaleTime`) was not shown to
use the same command. The dossier's “consecutive scale gestures may carry a
merge flag” is safe; generalizing it to all scale gestures is not yet proven.

---

## 4. Live measurement reproduction

### 4.1 Method

Independent Playwright/CDP runs against
`#reference-documentation 1440×900, DPR 1, en-US, UTC,
reduced motion. State was read through the page-exposed
`_exposed_chartWidgetCollection` handle. For the click boundary, the pane
widget's `mouseClickEvent` and internal `_mouseClickOrTapEvent` were wrapped
with counting shims; this only observes dispatch and does not change chart
logic. Raw JSON is local-only under `.parity-evidence/review/t07/`:
`live-raw.json`, `wheel-raw.json`, `click-map-raw.json`,
`click-internal-raw.json`, `click-steps-raw.json`, `selection-volume-raw.json`,
`selection-empty-raw.json`, `volume-hit-raw.json`, and
`drawing-click-raw.json` (the last records that anonymous line-tool creation is
not loaded, so a drawing-level selection test was not possible).

### 4.2 Click / pan / selection — **E1 is supported, with a press-selection nuance**

Two different paths matter. They are not the same thing:

1. **Release-click handler** (`mouseClickEvent` → `_mouseClickOrTapEvent`):
   single 1 px move then release, fresh gesture each time, park and 0.9 s gap:

   | Move | `mouseClickEvent` | internal `_mouseClickOrTapEvent` | `pressedMouseMoveEvent` | `isBeingScrolled` | `rightOffset` |
   | ---: | ---: | ---: | ---: | --- | ---: |
   | 0 | 1 | 1 | 0 | false | 10 |
   | 1 | 1 | 1 | 0 | false | 10 |
   | 2 | 1 | 1 | 0 | false | 10 |
   | 3 | 1 | 1 | 0 | false | 10 |
   | 4 | 1 | 1 | 0 | false | 10 |
   | **5** | **0** | **0** | **1** | **false** | **10** |
   | 6 | 0 | 0 | 1 | **true** | 10 |
   | 7 | — | — | — | true | **9.833** |

   Incremental movement (1 px at a time to the same total) gives the same
   result. The release-click handler is therefore suppressed at 5–6 px, and
   the scroll starts at 6 px; the first offset change is at 7 px.

2. **Press-selection macro** (`_handleSelectionMouseDownAndGetJustDeselectedSource`,
   called from `_mouseDownOrTouchStartEvent`): with the Volume study selected
   or cleared, press on a volume bar at pane-local y≈764 and release. The
   source is selected on **pointerdown**:

   | Move | selection during/after | `isBeingScrolled` |
   | ---: | --- | --- |
   | 0 | Volume selected | false |
   | 4 | Volume selected | false |
   | **5** | **Volume selected** | **false** |
   | 6 | Volume selected | **true** |

   Starting with no selection, 0/4/5/6 px all select the Volume source. At
   6 px the selection and the scroll coexist: the source is selected on press,
   then the pane scrolls.

   Separately, with Volume selected, a 0 px click at the pane center changed
   the selection to the main series (`_seriesId`), not to an empty selection.
   M1's `selection.hasSelection=false` expectation is therefore not what the
   captured main pane does; “empty plot” needs to mean a point with no
   selectable source, and the main series must be accounted for.

**Conclusion:** E1 is **supported for source selection**. A 5 px press is a
click (no scroll, source selected); 6 px is a drag (scroll starts) that also
selects the source on press. The dossier's mistake is not the 5 px threshold
but the claim that “selection happens on click only” and “a drag never changes
selection” (§3.9, §5.3, M7). The release-click handler is skipped at 5–6 px;
press-selection is a separate path that still runs.

**Impact on Atlas:** Atlas selects drawings on **pointerdown** in
`_handlePointerDown` (handle/body), so the 6 px source case matches reference. The
divergence is the plot/main-series click: reference selected `_seriesId` on
pointerdown; Atlas's `_selectAt` on pointerup clears when no drawing is hit.
M1/M7 need to define which selection state is expected. G10/§6.3 must separate
press-selection/clear from release-click; the 5 px pan threshold itself does
not need a tri-state.

### 4.3 Pane threshold trace

The analyst's `scroll_state_threshold` trace is reproduced independently:
1–5 px no scroll; 6 px `isBeingScrolled = true` and offset still 10; 7 px offset
9.833; 8 px 9.667. The first pan is the next move, as claimed.

The live bundle's `threshold_scan_noisy2_with_meta` also contains
`firstMove: 5 -> panPixels: -55`, which contradicts E1's own pan claim. The
bundle notes dismiss out6/out7/out8 as disturbed, but the note does not name
this record or explain the −55 px reading. The clean `scroll_state_threshold`
trace plus the independent release-click measurement reject it as a scroll
artifact: 5 px does not scroll and does not run the release-click handler; it
can still select a source on press (see §4.2). The dossier must disclose and
discard the noisy record explicitly; otherwise a reader can find a 5 px pan in
the same bundle.

### 4.4 Wheel: plain vs modifier, notch cap, 80 px pan, 3:1

| Probe | Before | After | Result |
| --- | --- | --- | --- |
| plain `dy=-100` at cursor | spacing 6.0, offset 9.667, index 219.167 | spacing 6.6, offset 9.667, index 227.348 | +10%, right offset fixed |
| Meta `dy=-100` | spacing 5.94, offset 9.667, index 218.258 | spacing 6.534, offset 1.145, index 218.000 | +10%, cursor bar pinned |
| plain `dy=100` | — | ×0.9 | per-event cap |
| plain `dy=1000` | 5.8806 | 5.2925 | exactly ×0.9, not ×e |
| plain `dy=10` | 5.2925 | 5.2396 | ×0.99 (fractional notch) |
| `dx=100` | offset 10 | offset 23.333 | 13.333 bars × 6 px = **80 px** |
| `dx=120` | offset 23.333 | offset 39.333 | 16 bars × 6 = 96 px |
| `dx=100, dy=20` | offset 39.333, spacing 6 | offset 52.667, spacing 6 | pan only (3:1) |
| `dx=20, dy=100` | spacing 6, offset 52.667 | spacing 5.4, offset 52.667 | zoom only (3:1) |
| `dx=50, dy=50` | spacing 5.4, offset 52.667 | spacing 5.13, offset 60.464 | **both**; spacing ×0.95, pan +7.797 |
| Ctrl `dy=-100` (macOS) | spacing 5.13, offset 60.464 | spacing 5.643, offset 60.464 | +10% but **not** cursor-anchored |

The analyst's `precise_wheel_drag_axis_keys` values match these (its base was
6/10; e.g. `dx=120 → +16`, `dy=1000 → ×0.9`, `dx=50/dy=50 → ×0.95 +7.018`).

The Meta result confirms E5: plain wheel preserves the right offset; Meta
anchors the bar under the cursor (within the `zoomAt` nearest-bar rounding).
The Ctrl result is a new nuance: on macOS, Ctrl+wheel is treated as plain zoom
with the right offset preserved, not as a cursor-anchored Mod wheel. That is
consistent with the dossier's “Modifier is Meta on macOS,” but it means a
trackpad pinch delivered as Ctrl+wheel would not anchor at the pinch midpoint.
The dossier's trackpad-pinch unknown should record this.

### 4.5 Price-axis drag and wheel

- **60 px drag** from pane-local y=396 to y=456: price range
  106.22 → 119.147; observed ratio **1.1217**; formula
  `(startInv+.2(H−1))/(nowInv+.2(H−1))` predicts **1.1217**; auto-scale false.
  The analyst's bundle has 106.298 → 119.235, ×1.1216; same result.
- **Price-axis wheel** `dy=-100`: spacing unchanged; price range
  86.66 → 84.371. With a 15 px/notch anchor and the same damped formula the
  prediction is 0.9736, i.e. 84.37. This directly supports the 15 px/notch
  claim, which the dossier states in prose but does not list as a measured
  claim.

### 4.6 Double-click

| Target | Before | After | Result |
| --- | --- | --- | --- |
| price axis | manual, range 119.147 | auto, range 106.22 | resets the price scale |
| empty plot | spacing 5.2396, offset 10.3274 | spacing 5.2396, offset 10.3274 | viewport unchanged |

The price-axis result confirms the dossier's *inferred* claim and the static
price-axis handler (`_mouseDoubleClickOrDoubleTapEvent` calls `reset()`). The
plot result confirms the dossier's reference claim “double-click on the plot does not
reset the viewport.” It also confirms that Atlas's current `toggleMaximizePane`
is the reference-shaped behavior, not `resetView()` (see G6).

### 4.7 Geometry, cursor, and keyboard

Geometry matches §2.4. The analyst's live cursor observations (`crosshair` on
the pane, `ns-resize` on the price axis, `ew-resize` on the time axis,
`grabbing` mid-drag) were re-read from the bundle and are consistent with the
static cursor map at `269,659`. Keyboard behavior was not re-driven
independently in this round; the static `moveByBar`/`zoomIn` code, the public
shortcut documentation, and the bundle's `ArrowRight → +1`, `Meta+ArrowUp →
6 → 7.35` readings support E11.

---

## 5. Claims confirmed

| Claim | Status | Notes |
| --- | --- | --- |
| E1 pan `>5`; 5 px click | Confirmed for source selection | 5 px no scroll and a press selects the Volume source; 6 px starts the scroll and still selects on press; first offset at 7. The release-click handler is suppressed at 5–6 px — a path nuance, not a threshold error. |
| E2 `/100`, line ×32, page ×120 | Confirmed | Exact normalizer at 181,386; line/page are applied after the division. |
| E3 3:1 on accumulated raw deltas, 100 ms reset | Confirmed | Both live cases and the “both axes” case reproduce; zero-total short-circuit is a wording nuance. |
| E4 10% per-event cap, 80 px/notch | Confirmed | `dy=1000` is ×0.9; `dy=10` is ×0.99; `dx=100` is 80 px. |
| E5 plain preserves right offset; Meta anchors at cursor | Confirmed | Independent live, plus the `rightBarStaysOnScroll` / `zoomTime(..., mod)` code path. |
| E6 damped price-axis drag, clamp 0.1, centre, auto off | Confirmed | Exact formula and exact live ratio 1.1217. |
| E7 time-axis `(W−x)/(W−startX)`, right edge | Confirmed static | Not live-exercised; formula at 572,281 is exact. Note Atlas's current sign is inverted. |
| E8 pinch `10*(scale−prev)` at midpoint x, gated | Confirmed static | Not multi-touch-exercised; code at 276,166. The prose “ratio between current and previous distance” is looser than the code's cumulative-scale delta. |
| E9 mobile-only kinetic defaults `.2/7/.997/15` | Confirmed | `useKineticScroll: isAnyMobile`; `78312` defaults `mouse:false, touch:true`. |
| E10 handleScale/handleScroll defaults all true | Confirmed | Exact at 874,504. |
| E11 document listener, active-chart/body guard, 1 bar, 300/100 ms repeat, Mod zoom | Confirmed | Code plus docs; bundle live values. |
| E12 weak 50 px / strong always, default WeakMagnet | Confirmed | `abs(y−candidate) < 50`; strong always; `magnetSnapsToIndicators`. |
| E13 cursor map | Confirmed | Static map and live pane/axis/drag cursors. |
| E14 snapshot/undo transactions; one command on change; drag macro | Confirmed | Price wheel path exact; pan macro at 299,637; **price-wheel merge window is 1000 ms**; the price-axis drag omits the merge flag. |
| E16 key-code shortcuts, onShortcut, setShortcutsEnabled, host help | Confirmed | Public Shortcuts page matches all four points and the table in §3.8. |

---

## 6. Claims rejected or weakened

### 6.1 Rejected

**§3.9 / §5.3 / M1 / M7 — “selection happens on click only” / “a drag never changes selection” / “empty plot clears selection.”**
Rejected in part. E1's 5 px click is supported for source selection; what fails
is the “selection happens on click only” / “a drag never changes selection”
model. reference runs `_handleSelectionMouseDownAndGetJustDeselectedSource`
on **pointerdown**: a 5 px press on Volume selects it, a 6 px press selects it
*and* starts the scroll, and a main-pane plot click selected the main series
(`_seriesId`) rather than an empty selection. M1's
`selection.hasSelection=false` expectation is therefore not what the live build
does for a main-pane plot click. The release-click handler is suppressed at
5–6 px, but press-selection is a separate path. Atlas selects drawings on
pointerdown; its plot/main-series click path clears on release when no drawing
is hit, which is a different model. Fix M1/M7/§6.3/G10; do not change the 5 px
pan threshold.

**E9 — “scaled by pixel ratio in the v5 path.”**
Rejected. `78312@112,475` divides by `s.fl()`. `fl()` at 65438 returns
`this.hc`; `Oc()` sets `this.hc` from `barSpacing`, and `Ms()`/`Gc()` treat it
as pixel-per-bar spacing (bar spacing). DPR is a separate
`window.devicePixelRatio` value
(e.g. at 40979 and 68461). The kinetic parameters are normalized by **bar
spacing**, not DPR. `22240` constructs `new KineticAnimation(.2,7,.997,15)`
with no divisor. The dossier's role table (“confirms … kinetic scaling by
DPR”) is wrong; the mobile-only claim and the constants are right.

**G6 — “Empty plot → `resetView()`.”**
Rejected at the baseline. `_handleDoubleClick` (2533) handles drawing/study/
price-scale/settings, then:

```ts
const pane = this._paneAt(point);
if (pane) { this.toggleMaximizePane(pane.id); return; }
if (!insidePlot) return;
this.resetView();
```

`_paneAt` (2089) returns the same visible/bounds-matched pane that
`_insidePlot` just accepted, and `pane-layout` additionally guarantees a main
pane (`createMainPane`, `:101`, `:239`). `resetView()` is therefore
unreachable on the inside-plot path. Atlas already toggles maximize; the real
gaps are Mod+double-click collapse and the missing **time-axis** double-click
reset (`_handleDoubleClick` has no `inTimeAxis` branch; M23 has no G row).

### 6.2 Weakened

| Claim | Problem | Correct statement |
| --- | --- | --- |
| G3 “no `/100` notch model” | `zoomFactor` already divides `deltaY` by 100; line/page are converted to px first, so zoom notches are partly correct. The pan path is the one that uses raw px. | “The notch model exists only for zoom; pan uses raw px. Unify both and fix line/page pan scaling.” |
| G17 “partially consumed by `chart.ts`” | At baseline, `chart.ts` has **no** `core/shortcuts` import; the registry is consumed by `demo/ui/ui.js` and `context-menu.js`, not the engine. | “The shell consumes it; the engine consumes none. Make it the single matcher for both.” (The working tree now imports `SHORTCUTS` due to concurrent T00 work; re-check after rebase.) |
| G11 “no pinch gating against axis/handle drags” | The second-pointer block sets `panning`, `_axisDrag`, and `_handleDrag` to null, so pinch **preempts** them. There is no explicit gate, but there is no simultaneous conflict either. | “Pinch preempts axis/handle rather than gating; add the reference-style start guard and price two-point scale.” |
| G15 / M32 pane-separator double-click | §3.5 says reference pane separators have no double-click reset (only chart-layout splitters reset); M32 expects “Equalize neighbours” on the pane splitter. Atlas does equalize. | Either reference supports it (fix §3.5) or it is an Atlas-only divergence (label M32 as such). Do not present both as parity. |
| E6 “price-axis double-click inferred” | Static `reset()` and live reset both confirm it. | Upgrade to observed; keep M22. |
| E15 “no overscroll/rubber/spring” | The negative search is bounded and the dossier labels it inferred, but §3.3 states “There is no vertical rubber band” more strongly, and the execution board still says “Implement: Overscroll/spring.” | “No overscroll found in the captured build by a bounded string search; not a runtime proof. Recommend no spring unless product explicitly asks; reconcile the board bullet.” |
| “up to a 5 px jump” (G1) | Atlas applies the full delta at the crossing: 5 px at the current `>=5` threshold and 6 px at a 6 px crossing. The dossier's “up to 5 px” understates the current 6 px case. | “Up to `threshold` px (6 px after the fix), not 5 px.” |
| M1 / M3 / M7 selection wording | 5 px is a click for source selection (press), 6 px also selects on press before scrolling, and a main-pane plot click selected `_seriesId`, not an empty selection. Only the release-click handler is suppressed at 5–6 px. | “5 px press selects; 6 px press selects and scrolls; a main-pane plot click selected `_seriesId` in the captured build. Define ‘empty’ precisely and split M1/M3/M7 accordingly.” |

### 6.3 Minor identity / labeling issues

- Byte counts for `22240` and `78312` are wrong (§2.2); hashes are right.
- The live probe filename has no durable path in the dossier; the temp path is
  ephemeral. Copy it under `.parity-evidence/` if it must survive.
- E1's authority is `controlled-replay`, confidence `observed`. The scroll
  state and the press-selection are now observed; the release-click handler is
  a separate path and is suppressed at 5–6 px. Split the wording so a reader
  does not conflate the two.
- The 5 px/−55 px noisy record in the live bundle is undisclosed (§4.3).

---

## 7. Atlas code spot-check

Baseline `0392189`, read via `git show 0392189:packages/charts/<path>`. The
current worktree is not used.

| Gap | Cited location | Baseline check | Status | Notes |
| --- | --- | --- | --- | --- |
| G1 | `core/gestures.ts:88` `shouldStartPan` | `abs(dx)+abs(dy) >= threshold` (default 5); pointer-move applies `point.x - panning.x` on crossing | **Confirmed** | Current `>=5` pans at 5; the required `>5` + anchor-at-crossing is right. The 5 px click is press-selection; the release-click handler is a separate path. |
| G2 | `core/gestures.ts:45` `classifyWheel` | Per-event 3:1 on normalized px; Shift pan uses `dx = dy` only when `dx===0`; no accumulator | Confirmed | Add 100 ms totals and non-mac swap/negate. |
| G3 | `core/gestures.ts:32` `normalizeWheelDelta` | Line 32 / page 120 px; no `/100`; `zoomFactor` does `/100` | **Partial** | Pan is raw px; zoom already uses notches. |
| G4 | `chart.ts:2486` `_handleWheel` | Pan `-decision.dx` (1:1); zoom `zoomAt(factor, point.x)`; price wheel `exp(-dy*.0015)` clamp .2–5 | Confirmed | Add 80 px/notch, plain right-offset vs Mod anchor, 15 px price-wheel anchor. |
| G5 | `chart.ts:2766` `_updateAxisDrag` | Price `exp(Δy*.006)` half-range; time `exp(Δx*.006)` then `zoomAt` | Confirmed | reference time formula is inverted in sign; fix and test direction. |
| G6 | `chart.ts:2533` `_handleDoubleClick` | Drawing/study settings; price-scale reset; `toggleMaximizePane` for any inside-plot pane; `resetView` unreachable; no time-axis branch; no Mod variant | **Rejected** | Keep maximize; add Mod+collapse and time-axis reset; delete the resetView claim. |
| G7 | `chart.ts:2788` `_handleKeyDown` | Hardcoded; tag guard; Shift+arrows crosshair; arrows 52 px; `+/-` 1.18; no `matchShortcut` import | Confirmed | Drive from `SHORTCUTS`/`matchShortcut`; 1 bar; repeat; Mod zoom; drawing move. |
| G8 | `chart.ts:2137` `_dataPointAt` | 7 px magnet to OHLC of the x-index bar | Confirmed | Add 50 px weak / strong / study plots. |
| G9 | `chart.ts:2029` `_updateCursor` | `grab`/`grabbing`; alert-trash `pointer`; handle `default`; drawing body `move`; else `crosshair` | Confirmed | Match reference's `pointer`/`ns-resize`/`ew-resize`/`text`/`eraser`/`zoom-in`/`none`. |
| G10 | `chart.ts:2163` `_handlePointerDown` | Separate `panning`/`_axisDrag`/`_handleDrag`/`_pinch`; drawings select on pointerdown; plot click clears on pointerup via `_selectAt` | **Partial** | Introduce one session; separate press-selection/clear from release-click. reference selects `_seriesId` on a main-pane plot click; M1 expects empty. |
| G11 | `chart.ts:2692` `_updatePinch` | Zooms at midpoint and pans by midpoint translation; second pointer clears pan/axis/handle; no price two-point scale; no `handleScale.pinch` option | **Partial** | Preemption exists; explicit gating and price pinch missing. |
| G12 | `chart.ts:2733` `_startInertia` | `momentum` opt-in; `-6..6 px/ms`; 140 ms half-life; reduced-motion guard | Confirmed | Keep opt-in; do not copy a DPR-scaled kinetic model. |
| G13 | `core/drawings.ts:725` `CommandStack` (cited 734) | `run/undo/redo/clear`; unbounded arrays; no begin/commit/abort/merge | Confirmed | Class starts at 725; 734 is inside it. Add transactions and a bound. |
| G14 | `chart.ts:2459` `_cancelInteraction` | Clears pan/axis/handle/pinch; reverts handle; drops pending; pan viewport not reverted | Confirmed | Add transaction cancel semantics; lost-capture armed guard below. |
| G15 | `demo/ui/pane-chrome.js:365` splitter | Host pointer drag; per-move delta; no undo; keyboard ±16; double-click equalize; engine `PANE_MIN_HEIGHT=72` | Confirmed | reference clamps at 30 px; add one undo, Escape/blur cancel, touch select-then-drag. Workspace splitter not covered. |
| G16 | `demo/ui/ui.js:1930/1932` context menu | Shell `app` contextmenu; engine emits nothing; no right-click tool cancel | Confirmed | Engine emits surface+hit; right-click cancels creation/zoom. |
| G17 | `core/shortcuts.ts:383` `SHORTCUTS` | Complete registry; consumed by `demo/ui/ui.js`/`context-menu.js`; baseline `chart.ts` imports none | **Partial** | “Partially” should be “shell consumes, engine does not.” The concurrent worktree now imports `SHORTCUTS` (likely T00); rebase. |
| G18 | `chart.ts:1518` `_bind` | Pointer/wheel/dblclick on overlay canvas; keydown on host; no contextmenu | Confirmed | Bind per surface or route by hit surface. |
| G19 | `chart.ts:2440` cancel paths | `pointercancel`, `lostpointercapture`, `pointerleave`, window `blur`, `beforeunload`; no `visibilitychange` | Confirmed | `_handleLostCapture` returns early when `panning && !moved`, so M46 is not satisfied for an armed drag. |
| G20 | `chart.ts:2712` `_panPriceByPixels` | Writes `_manualRange`, emits pane payload, `_persistStateSoon` every move | Confirmed | Coalesce persistence to gesture end; one undo. |

All twenty cited line numbers resolve at the baseline except G13's 734, which
points inside the class rather than at its `class` line. That is a cosmetic
issue.

---

## 8. Controller and transaction design assessment

### 8.1 Is the split implementable?

**Yes in shape, not yet as written.** The controller decomposition is sound:
a pure wheel classifier, a pointer-session reducer, viewport/axis/splitter
controllers, a keyboard controller, and a cursor resolver behind an
`AtlasChart` facade. It matches the renderer/controller boundary T03 is
establishing and the one-scale direction T02 is chartered to deliver. But the
dossier leaves several ownership seams unresolved, and each can produce a
second history or a conflicting owner if implemented literally.

### 8.2 History ownership (the “one history” requirement)

The dossier puts the transaction API in `core/drawings.ts` (`CommandStack`,
G13) and simultaneously says T08 will replace that stack (§6.4, T08 §5.3).
T07 is sequenced **before** T08. That creates a migration trap:

- If T07 adds `beginTransaction/commitTransaction/abortTransaction` to
  `drawings.ts` now, T08 later replaces the class and T07's viewport commands
  must be migrated.
- If T07 adds a stack inside `interaction/viewport-transaction.ts`, there are
  two histories, violating the design.

**Recommendation:** define a small `core/history.ts` port (`begin`, `commit`,
`abort`, `run`, `mergeKey`, selection snapshot) owned by neither track.
`drawings.ts` re-exports `CommandStack` for compatibility; T08 implements the
drawing commands on the same port. T07's `viewport-transaction` holds only the
snapshot adapter and calls the port. This satisfies “one history” and keeps
T07 from editing T08's command class.

### 8.3 Multi-pane scale snapshots

`ViewportTransaction` is described as snapshotting “`timeScale` +
`priceScale`” (singular). After T02/T06, price scales are per pane and may be
left/right/overlay; a gesture on one price axis must not restore another
pane's scale. The transaction must snapshot a **set** of
`{paneId, scaleId, mode, min, max}` plus the shared time scale, and must
preserve auto/manual mode. This is a required contract before Step 3.

### 8.4 T08 boundary: pointer session vs drawing source

The dossier's `GestureSession` phase union is
`idle|armed|panning|axis|handle|pinch`; §3.11 and §6.2 also list
`source-drag`, `box-select`, `tool-creation`, `tracking`, and `kinetic`. The
union must be reconciled. More importantly, T08 owns drawing source moves and
`DrawingEditSession`; T07's `handle` phase must not open a second drawing
transaction. **Recommendation:** T07 emits `sourceDragStart/Move/End` (and
`toolCreate*`) with the surface/hit; T08 opens and commits the drawing
transaction. T07 owns only the viewport/axis/splitter transactions. This is
consistent with §6.1 (“pointer-session must not own chart models”) but needs
to be stated as the contract.

### 8.5 Selection snapshots

§6.4 says selection before/after is stored by the shared history, not T07.
T08 is later. T07 cannot rely on T08's selection snapshot for viewport undo
unless it implements that part now. Either include selection in T07's
transaction port (small, drawing-agnostic) or explicitly defer selection
restore for viewport undo with a documented behavior. Do not leave “the shared
history will do it” as an unowned dependency.

### 8.6 T02/T03 seams

- **T02** (scales/axes/viewport) is “in progress” and no dossier is present.
  The exact `TimeScale`/`PriceScale` interfaces T07 snapshots cannot be
  verified. T07 should state the required interface (state/restore, per-pane
  scale lookup, auto/manual mode) and gate Step 3 on T02.
- **T03** (render source/invalidation) will replace the string
  `invalidate("data"|"full"|"drawings"|"overlay")` levels with typed masks.
  T07's controllers must emit `ViewportChange`/`InvalidationIntent` values for
  the facade to translate; they must not call string invalidations directly.
  The dossier says “must not own rendering,” but does not name this seam.

### 8.7 Splitter and shell ownership

T07's `splitter-controller` covers the pane splitter **and** the chart-layout
splitter, but Step 4 only edits `demo/ui/pane-chrome.js`. The workspace
splitter is in `demo/ui/workspace.js` (baseline: pointer capture,
pointercancel/lostpointercapture, double-click reset, keyboard; no undo). T09
owns the UI decision and T06 owns pane layout math. T07 should own an engine
splitter controller with a host adapter contract; it should not put a second
splitter implementation in the demo shell. Add a G row/test for the workspace
splitter or explicitly defer it to T09.

### 8.8 Merge and nesting

- Use the observed **1000 ms** price-scale merge window, not the suggested
  400 ms, if parity is the goal. The price wheel passes
  `tryMergeConsecutiveScales = true`; the price-axis drag call omits the flag,
  so the merge policy needs to be explicit per gesture.
- Define nested transaction behavior: a gesture may have a viewport
  transaction and a drawing transaction (e.g. a source move that also pans).
  The port needs “one active transaction per gesture” or a stack with an
  explicit owner. The dossier is silent.
- The dossier's “one undo entry per gesture” should state whether viewport
  commands share the drawing undo stack. If they do, undoing a pan can follow
  a drawing edit; if not, there are two histories. That is a product decision.

### 8.9 T08 conflicts to flag

1. `CommandStack` replacement vs T07 addition (§8.2).
2. `DrawingEditSession` vs T07 `handle` phase (§8.4).
3. Selection snapshots (§8.5).
4. Style coalescing/merge windows: T08's 350 ms style debounce is a separate
   policy from the transaction merge window (T07 suggests 400 ms; the observed
   reference price-scale merge is 1000 ms). Pick one policy per command class; do not
   let each track invent one.
5. `source-drag`/`box-select` phase names and ownership.

**Assessment:** implementable after T02/T03 **if** the history port, multi-pane
snapshot, selection ownership, and T08 source-drag boundary are written down
first. As written, it would likely end with either two histories or a T07/T08
ownership dispute.

---

## 9. Required fixes before implementation

### P0 — blocking

1. **Fix the selection model and M1/M7.** Keep E1's 5 px click (confirmed for
   source selection) and the `>5` pan threshold. Separate press-selection/clear
   from release-click in §3.9, §5.3, M1/M3/M7, and G10. Add tests: 5 px press
   on a source selects; 6 px press selects and starts the scroll; a main-pane
   plot click's selection state (live selected `_seriesId`, not empty);
   release-click suppression. Decide whether Atlas's plot-click clear is a
   deliberate divergence or should select the main series. Update §9
   acceptance to say “5 px press selects” rather than “5 px wobble selects.”
2. **Fix G6.** Delete “Empty plot → `resetView()`.” State that Atlas already
   toggles maximize; add Mod+double-click collapse and a **time-axis**
   double-click reset (currently absent; M23 needs a G row). Add a regression
   test for both.
3. **Fix E9/G12.** Replace “pixel ratio” with “bar spacing” for the 78312
   kinetic divisor; note that 22240 uses unscaled `.2/7/.997/15`. Keep the
   mobile-only and parameter claims.
4. **Complete the gap map.** Add G rows for: crosshair lock (vertical
   `ByTime`), touch long-press/tracking (`trackCrosshairOnlyAfterLongTap`; M35
   exists but no G row), the chart-layout/workspace splitter, and
   overscroll/spring. If a row is deferred, name the owning track and remove it
   from T07's implementation promise. Reconcile M32 with §3.5
   (pane-separator double-click).
5. **Rebase the Atlas gap map.** The worktree changed during this review; G17
   is already stale (chart.ts now imports `SHORTCUTS`). Pin `0392189` for the
   analysis and re-run the line references, or rebase to the current HEAD and
   update every G row.

### P1 — required for a clean implementation

6. Correct the two byte counts and add the live-probe path; disclose the
   `5 px → −55 px` noisy record and why it was discarded.
7. Clarify E1's press-selection vs release-click paths; upgrade price-axis
   double-click from inferred to observed (static + live); add the
   Ctrl+wheel/trackpad-pinch result to §10.
8. Fix G3 (“partial notch model”), G17 (“shell consumes, engine does not”),
   G11 (“preempts, not gates”), and G1's “up to 5 px jump” (6 px).
9. Add the `lostpointercapture` armed-phase guard to G19/M46. `_handleLostCapture`
   returns early when `panning && !panning.moved`; that is not “same as cancel”
   for a pre-threshold drag.
10. Note that `_handlePointerUp` selects at the up point, not the down point;
    the proposed reducer's click semantics should use the down point.
11. Write the history/transaction contract: `core/history.ts` port, multi-pane
    scale snapshots, selection ownership, T08 source-drag boundary, T02/T03
    interfaces, 1000 ms price-scale merge, nested transaction rule.
12. Add tests: 4/5/6 press-selection vs release-click, time-axis double-click,
    crosshair lock, workspace splitter, lost-capture armed, 60 px axis ratio,
    plain vs Mod wheel, price-axis 15 px/notch anchor, and the “one undo
    entry” counts.

### P2 — polish

13. Correct G13's 734 to the class start (725) or cite the method.
14. Clarify E8's “ratio between current and previous distance” as the
    cumulative-scale delta if that is what `s` is.
15. Record the REA call parameters next to the evidence ID so the opaque ID
    can be reproduced.

---

## 10. Residual unknowns: accepted or rejected

| Unknown | Decision | Reason |
| --- | --- | --- |
| Touch long-press timeout/slop | **Accepted** | Static `trackCrosshairOnlyAfterLongTap` and the 5 px tap slop exist; timing was not measured. |
| Kinetic parameter semantics (speed/decay/tick) | **Accepted, narrowed** | `.2/7/.997/15` and mobile-only are confirmed; the divisor is bar spacing, not DPR. Feel still needs a device probe. |
| Crosshair label magnet snap | **Accepted** | The 50 px rule is for tools/measure/moves; label snap is not established. |
| Time-scale wheel undo merge | **Accepted** | Only the price-scale command's 1000 ms merge is proven. |
| Time-axis drag live behavior | **Accepted** | Formula is exact; not live-exercised. Atlas's sign is inverted. |
| Multi-touch pinch live | **Accepted** | Formula and gating are static; single-pointer CDP cannot exercise two touches. |
| Trackpad pinch on macOS | **Accepted, narrowed** | Ctrl+wheel on macOS zooms with right offset fixed, not cursor-anchored; a true pinch may use a different event path. |
| Price-axis double-click | **Rejected as an unknown** | Now observed live and static; treat as confirmed. |
| “5 px is a click” | **Confirmed for source selection** | 5 px press selects the Volume source; 6 px press selects and scrolls. The release-click handler is suppressed at 5–6, a separate path. |
| Empty-plot click clears selection (M1) | **Rejected / needs clarification** | A main-pane plot click selected `_seriesId`, not an empty selection. Define what “empty” means and whether main-series selection counts. |
| “Kinetic scaling by DPR” | **Rejected** | Divisor is bar spacing. |
| 400 ms merge window | **Rejected for parity** | reference's price-wheel command merges within 1000 ms; the price-axis drag does not set the merge flag. Use 1000 ms for the wheel and decide the drag policy separately. |
| “No overscroll/spring” as a hard fact | **Weakened** | Bounded string search only; no runtime clamp-edge probe. Keep it as an inferred negative, not a guarantee. |

**Clean-room:** this review read target bytes and observed target behavior; it
did not copy target code, assets, screenshots, or wording into Atlas. The
review document contains only behavior descriptions and short constants.

---

## 11. Verifier verdict (round 1, superseded)

**Verdict:** **FAIL** (round 1; superseded by the §0 PASS)

**Checked by:** independent verifier, fresh context
**Date:** 2026-10-24
**Artifact SHA-256:** `e4362881bfd7ea10eb3145cd1474ad21b778c07da6af95a0b0d1124f3a8b96b9`

**Material discrepancies:**

1. §3.9/§5.3/M1/M7: reference selects on pointerdown; a 5 px/6 px press on a source
   selects it (6 px also scrolls), and a main-pane plot click selected
   `_seriesId` rather than empty. The dossier's “drag never changes selection”
   and M1's `hasSelection=false` need correction. (The 5 px click itself is
   confirmed.)
2. G6: Atlas already toggles maximize; `resetView()` is unreachable; the
   time-axis double-click reset is missing.
3. E9: the v5 kinetic divisor is bar spacing, not pixel ratio.
4. Gap map omissions: crosshair lock and chart-layout splitter (no G or matrix
   row), touch long-press (M35 exists but no G row), overscroll/spring (neither);
   M32 vs §3.5 contradiction.
5. Design: history ownership, multi-pane scale snapshots, selection snapshots,
   and the T07/T08 source-drag boundary are unspecified.

**Repro commands:** §2.1, §3.1, §4.1. Temporary scripts are under
`.parity-evidence/review/t07/`; the live probe is at the temp path in §2.2.

**Accepted residual risks:** §10 rows marked accepted.

**Round-1 disposition (superseded by §0):** no, not at round 1. The round-1
model was close and the evidence base sound, but the dossier needed the P0
corrections and a focused re-review. No new reference platform capture was required.
The re-check in §0 now records PASS after those corrections and the seven
errata.
