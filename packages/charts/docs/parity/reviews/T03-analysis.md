# T03 — Render Source, Invalidation, DPR: Gate A Review

**Verdict:** **PASS** (correction round; Round 1 verdict was FAIL)
**Track:** T03 — Render source, invalidation, DPR
**Artifact reviewed:** `packages/charts/docs/parity/T03-render.md`
**Artifact SHA-256:** `d735d3472fa9b6e6382a9522995284521b990acfdadc216f76fe30dfa6f3d2dc`
**Previous artifact SHA-256:** `03958d65c3a7d27447c3c38a4a177af57109eeaf699e3ccc61085d4508f4b7d6`
**Correction round:** F1–F11 applied; final re-check in §12.
**Baseline:** `0392189` (`039218970ff4a959203dd70b1c4edfade78d4904`)
**Execution board:** `packages/charts/docs/19-reference-platform-parity-execution.md` (`41320c5df45138cf051fe0497518ec9a2cdd55068306066d6fb93d255b057c36`)
**Baseline evidence:** `packages/charts/docs/parity/evidence/reference-platform-baseline.md` (`fa66803476b052ed8bab7c230940f8870e48907a0fe8e15c12d3dfbaaa0532aa`)
**Reviewer:** independent verifier, fresh context
**Date:** 2026-10-24
**Review mode:** read-only. No source, test, config, app, or analysis-document edits.
The only durable write is this review.

> **Document status:** §1–§11 are the Round 1 review (verdict FAIL) and are
> retained as the audit trail. §12 is the correction-round re-check and final
> Gate A verdict. Where they differ, §12 governs.

---

## 1. Verdict summary (Round 1, historical)

> Superseded by §12. This section records the original FAIL and the reasons the
> Round 1 artifact was rejected.

The analysis is strong on identity, REA reproducibility, DPR, and the Atlas gap map.
It fails Gate A for two reasons:

1. **The central crosshair measurement is overgeneralized.** The same live build
   produces **zero** base-canvas operations for sub-bar cursor movement, but a
   **full base repaint** when the crosshair crosses a bar boundary or leaves the
   plot. The document's "0 operations for 1 + 6 cursor moves and a cursor-leave"
   is not reproducible. The base paint guard is real; these frames pass the
   guard (at least `Light`), so the invalidation is not always `Cursor`.
2. **The proposed seam contains three material contradictions.** The item cache
   is said to survive pan/zoom while the target's item arrays are built for the
   visible strict bar range; hit testing is described as "first non-null in
   reverse z-order" in one place and "highest `target()` priority" in another;
   and the "no pane-canvas refactor required" first implementation is described
   with pane/axis targets but no target/clear contract or stage-A mapping.

These are **documentation/design corrections**, not a failed direction and not a
reason to recapture the target. F1–F5 in §8 must land before implementation;
F6–F10 can land in the same pass. After that, the evidence is sufficient for a
quick second Gate A check.

What is not in doubt:

- 10/10 cited bundle hashes and byte sizes are exact.
- The capture root digest is exact: `ba1ba1cf9492b1678b7fcc72a48811c2e6f30494e3c806d96667024d0a07ae3f`
  is REA's directory-artifact digest.
- Four focused REA re-runs reproduce the cited module/AST/finding counts; the
  cited evidence IDs are retained and resolve to the same artifact.
- The DPR matrix reproduces exactly, including the headless
  `device-pixel-content-box` quirk and the 1.25 non-uniform `hpr/vpr`.
- 19/19 Atlas spot-checks point at real code at `0392189`.

---

## 2. Evidence re-checked

### 2.1 Commands

```bash
cd /Users/farmaan/Public/Code/terminal-charts
git rev-parse HEAD
shasum -a 256 packages/charts/docs/parity/T03-render.md \
  packages/charts/docs/19-reference-platform-parity-execution.md \
  packages/charts/docs/parity/evidence/reference-platform-baseline.md

cd .parity-evidence/reference-platform/2026-10-24/js
shasum -a 256 22240.69a6062e1d9b14715f04.js \
  10092.70cacd274cf1bfba0c53.js 61048.b8723c3821cd58e57010.js \
  39352.3680b0534170e40db4e9.js 59105.a2b87494facb37679f7a.js \
  86500.81454376bfc04254a64c.js 59000.b41d687c9d2c6a87c495.js \
  studies.6e4807d695c2b31d2cde.js \
  chart-renderer.76c284d6bf44b2659fc0.js \
  main_chart.567b79df292f502504e5.js
stat -f '%z %N' <the same files>
```

### 2.2 Ten cited bundles

Every path, byte size, and SHA-256 matches the dossier's §2.1 table. All ten are
also present in `network.json` with the same `bytes` and `sha256` and HTTP 200.

| Bundle | Bytes (cited = computed) | SHA-256 (cited = computed) |
| --- | ---: | --- |
| `22240.69a6062e1d9b14715f04.js` | 1,361,192 ✓ | `5d998c7add3317cb1426f64f11c12306469eb78b5bdbd5c03f12e1a0f0952318` ✓ |
| `10092.70cacd274cf1bfba0c53.js` | 130,907 ✓ | `8c3640b9a7c3505441183a3307e0608d53185daa28f634cb28c57b493ded0019` ✓ |
| `61048.b8723c3821cd58e57010.js` | 9,572 ✓ | `e564c00c58b6b1300106460cd9d08a3b290e727519daa3c5022d94a42f025621` ✓ |
| `39352.3680b0534170e40db4e9.js` | 172,871 ✓ | `ec7ab16cf38f5d3fc9e575c6b7c1c2324a1e4a5ed83132488bc81244c619204a` ✓ |
| `59105.a2b87494facb37679f7a.js` | 343,246 ✓ | `8c4d2fdcc8338082ee93d9dc61f2f1a77ccc48ce0bae6424c8d7f06a2a38e4e5` ✓ |
| `86500.81454376bfc04254a64c.js` | 20,229 ✓ | `da4e3e04f6d7f2738a88beea305cdeab4d96a62277339cfba70aacc896cfec56` ✓ |
| `59000.b41d687c9d2c6a87c495.js` | 177,990 ✓ | `805ff089fc1db4cf1c3b5022a05d8c0f52d436e10cfad2f1e34bbfc5f35b029e` ✓ |
| `studies.6e4807d695c2b31d2cde.js` | 213,162 ✓ | `28667ffbc2872e01593f09ce74d0f1c08abaa00d21d143379a4f0de4de1acd99` ✓ |
| `chart-renderer.76c284d6bf44b2659fc0.js` | 52,749 ✓ | `86d7944456dbccbd61fb15ec18b932c06efd8224292f9b64448167eb83979725` ✓ |
| `main_chart.567b79df292f502504e5.js` | 124,364 ✓ | `7f54fb968e55668d78a81428795507dba1ec60ce97c724ed93e5e12c6eb1bf8b` ✓ |

`network.json` has 365 entries, all HTTP 200, 365 unique files/URLs, and
**15,921,052 bytes** of JavaScript — the same total as the baseline evidence doc.

### 2.3 Capture root digest

The dossier's "capture root digest (directory artifact)" is
`ba1ba1cf9492b1678b7fcc72a48811c2e6f30494e3c806d96667024d0a07ae3f`.
This is **REA's directory-artifact subject digest**, not a recipe the dossier
states. Re-running
`analyze_javascript_application(input_path=<capture>, format="directory")`
returns exactly that digest in `subject.digest.sha256`. Confirmed.

### 2.4 REA re-runs

All four calls used `format: "directory"`, `detail: "summary"`, and one exact
`source_paths` entry per call.

| Bundle | Cited evidence ID | Re-run view / parent | Modules | AST nodes | Findings | Match |
| --- | --- | --- | ---: | ---: | ---: | --- |
| `22240` | `ev_e41e06ba…213bd2` | `ev_da40d53c…f937894` / `ev_f9d0f75c…31a87` | **236** | **340,669** | 3,219 | exact |
| `10092` | `ev_e0fd0129…aa1e383` | `ev_d6e2ef2d…0c5539e2` / `ev_25cfe65c…92d28` | 94 | 33,707 | 501 | exact |
| `61048` | `ev_d4c600c0…0713532` | `ev_e0777390…5c05e16be3` / `ev_ddf17360…53e84a` | 2 | 2,090 | 9 | exact |
| `39352` | `ev_4d74417f…9f4cae03` | `ev_399049c9…9e48ab2` / `ev_ab29dbaf…4f415` | 107 | 49,718 | 442 | exact |

The dossier's 22240 line — **236 modules, 340,669 AST nodes** — reproduces
exactly. All four reported root digests were
`ba1ba1cf…7ae3f`. Coverage is `partial` in every case, with the 366-unselected-
file limitation and dynamic-call/object-flow unknowns; this matches the
dossier's stated limitation class.

The four **cited** evidence IDs were also retained in this session's ledger:
`get_evidence_bundle` found one matching record for each, all over the same
directory digest. They are `inspect_analysis_view` records (derived views), not
the parent analyses; the parent stats above are the fresh re-runs.

Exact IDs (cited, then re-run view / parent):

```text
22240 cited   ev_e41e06ba4c6beb927064f10e666cbb3b3261f7b51927d37b7114561653213bd2
22240 rerun   ev_da40d53cd17ab04e42ea5cc0a53261725488f1fef87298f3c705ce694f937894
22240 parent  ev_f9d0f75cb3c17236f167f21d3bfd544180744542a93252d26ed3134c70731a87
10092 cited   ev_e0fd0129c5236c88c09516f2825f216f020ddd92205518d8fdb03d030aa1e383
10092 rerun   ev_d6e2ef2d7a119aaeebef4f10c6fa302dde0baca0d799e5f48a8bbddc0c5539e2
10092 parent  ev_25cfe65c8a7124fe96b67d2322d8bb10f095bc3fa8518ca4a277273b26b92d28
61048 cited   ev_d4c600c0ae1cd73cf80e63c069c3a031d455a5b1e8f33ee433641bdda0713532
61048 rerun   ev_e077739030ea8903332795de230f66c9196140ffed9bfd122c18c75c05e16be3
61048 parent  ev_ddf173604e23b1b8db83e5a62f661a9b04fdc0b3f9c70c4d79e1eeab6e53e84a
39352 cited   ev_4d74417f299cbdf104186a3b9f82ef94c390d96fcbce470e011a2cdc9f4cae03
39352 rerun   ev_399049c9a1da8a5a911991c06c3d9e8f8a5827975c038cc816d07a0649e48ab2
39352 parent  ev_ab29dbaf2c9771f1ca79c63b9b28d82e78f7bd1cc7a1264d5ae374dd2eb4f415
```

### 2.5 Semantic identity checks

REA's recovered module exports confirm the cited symbols, not just the byte
strings:

| Bundle | Module | Exports observed |
| --- | --- | --- |
| `10092` | `945911` | `InvalidationLevel`, `InvalidationMask`, `TimeScaleAnimationInvalidationType` |
| `61048` | `135433` | `CanvasRenderingTarget2D`, `bindCanvasElementBitmapSizeTo`, `equalSizes`, `size`, `tryCreateCanvasRenderingTarget2D` |
| `39352` | `604609` | `SeriesBarCandlesPaneView`, `baseBarCandlesUpdater` |

Literal byte reads at the cited offsets also reproduce the enum, the
`> InvalidationLevel.Cursor` guard, `_drawSources`, `createBoundCanvas`,
`getBindingRenderingInfo`, `sortSources`, the candle-width helper,
`_createViews`, and `StudyPaneViewInplaceUpdatable`.

### 2.7 Pinned open-source reference

The pinned `reference-platform/lightweight-charts@b2ce010e4ad59f6556c9ed60e2b2b30feccdd2d1`
files were fetched and read:

- `src/model/invalidate-mask.ts` has the same `None=0, Cursor=1, Light=2,
  Full=3` enum, `PaneInvalidation { level; autoScale? }`, typed
  `TimeScaleInvalidationType` (`FitContent`, `ApplyRange`, `ApplyBarSpacing`,
  `ApplyRightOffset`, `Reset`, `Animation`, `StopAnimation`), and max-merge.
- `src/gui/pane-widget.ts` has `paint(type)` with
  `if (type > InvalidationLevel.Cursor)` for the base target and a separate top
  target.

The open-source top-target order is `clear → crosshair → top views`; the product
`22240` order is `clear → top views → crosshair → active line tools`. The
dossier's product claim (C9) uses the product order and is correct; the pinned
reference is a subset, not an exact order match.

This supports the dossier's historical-reference claim. It also explains R3:
the product's `10092` mask is a **different shape** from the open-source mask;
the dossier's mask row mixes the two.

### 2.6 Repository state note

`git status` shows a dirty `packages/charts/src/chart.ts` (+448/−24 at the time of
this review) from concurrent T00/API work. The T03 dossier is labelled against
`0392189`, and every T03 line citation was checked against
`git show HEAD:packages/charts/src/chart.ts` (3,981 lines); the cited line
numbers match HEAD exactly. This is not a T03 defect, but anyone re-running the
spot-checks must use the committed blob, not the dirty working tree.

No source, test, config, app, or analysis document was modified by this review.

---

## 3. Live measurement reproduction

### 3.1 Environment and build identity

- Playwright 1.64.1, headless Chromium 1248, macOS arm64.
- Viewport 1440×1000, locale en-US, timezone UTC, 2026-10-24.
- The live page loaded the same URLs (hence the same content-hashed
  filenames) for the four core bundles:
  `22240.69a6062e1d9b14715f04.js`, `10092.70cacd274cf1bfba0c53.js`,
  `61048.b8723c3821cd58e57010.js`, `39352.3680b0534170e40db4e9.js`.
  This is not a different deployment for the bundles this review measures.
- Local scripts and JSON: `.parity-evidence/verify-t03/` (git-ignored).
  No screenshots or target assets are committed.

### 3.2 Canvas topology (reproduced)

The live page has **21 canvases**; the main chart surface is **7**:

| Element | CSS box | Backing at DPR 1 | z-index |
| --- | --- | --- | --- |
| `canvas[data-name="pane-canvas"]` | 970×891 | 970×891 | auto |
| `canvas[data-qa-id="pane-top-canvas"]` | 970×891 | 970×891 | auto |
| right price-axis base | 64×891 | 64×891 | 1 |
| right price-axis top | 64×891 | 64×891 | 2 |
| time-axis base | 970×28 | 970×28 | 1 |
| time-axis top | 970×28 | 970×28 | 2 |
| corner | 64×28 | 64×28 | auto |

The pane base is `data-name="pane-canvas"`; the top is
`data-qa-id="pane-top-canvas"`. `document.elementFromPoint` at the plot center
returns the top canvas. Both pane canvases are absolutely positioned at the same
box; axis canvases use z-index 1/2. This matches §3.1 exactly.

### 3.3 Cursor/paint matrix (the key discrepancy)

At DPR 1, array: 970×891, bar slot between 8 and 16 CSS px. Counts are deltas
over one interaction; "base" is `pane-canvas`, "top" is `pane-top-canvas`.

| Interaction | Base `fillRect` | Base full composite fills | Base `clearRect` | Top clears | Result |
| --- | ---: | ---: | ---: | ---: | --- |
| +1 px (same bar) | **0** | 0 | 0 | 1 | top only |
| +2 px (same bar) | **0** | 0 | 0 | 1 | top only |
| +4 px (same bar) | **0** | 0 | 0 | 1 | top only |
| +8 px (same bar) | **0** | 0 | 0 | 1 | top only |
| +16 px (bar boundary) | **1,173** | 1 | 0 | 2 | **base full repaint** |
| +32 px (bar boundary) | **1,173** | 1 | 0 | 2 | **base full repaint** |
| leave to header | **1,173** | 1 | 0 | 1 | **base full repaint** |
| leave to price axis | **1,173** | 1 | 0 | 1 | **base full repaint** |
| leave to time axis | **1,173** | 1 | 0 | 1 | **base full repaint** |
| re-enter | **1,173** | 1 | 0 | 2 | **base full repaint** |
| pan drag (8 steps) | **11,232** | 10 | 0 | 14 | full base clear-and-redraw |
| pan drag (analyst) | 10,085 | 9 | 0 | 13 | same behavior, frame-count dependent |

The base clear is a `globalCompositeOperation="copy"` full-canvas `fillRect`, so
`clearRect` is 0 and a naive clear-count would miss it. The base repaint includes
`SeriesBarCandlesPaneView`, volume bars, and the background.

**Pixel check:** across the same cursor move, the base canvas changed **0**
pixels; the top canvas changed 1,283 pixels (crosshair lines/labels). The base
repaint is therefore **redundant work with identical output**, not a visible
data redraw. But it is a real operation-level repaint, and it happens on every
bar-boundary/leave interaction.

**Interpretation:** the code-level model is right — the base is guarded by
`level > Cursor` — but these frames pass the guard (at least `Light`) when the
crosshair crosses a bar or leaves the plot. The exact mask producer was not
instrumented; the base repaint correlates with the hovered-bar/source change.
The dossier's `Cursor` row ("hover highlight", base "no") and its Q2 answer ("0
base-canvas operations for cursor movement") are too broad. The dossier's
first/six-move numbers could be reproduced only for sub-bar moves; its
"cursor-leave 0" could not.

### 3.4 Axis behavior

- Sub-bar cursor move: only `price-axis-2`, `pane-top`, and `time-axis-2`
  repaint. `price-axis-1` (base) and `time-axis-1` (base) are untouched. This
  supports "axis base only for `> Cursor`".
- Bar-boundary/leave: `price-axis-1` repaints 27 text labels (plus 2 fills), and
  `pane-base` repaints 1,173 fills. `time-axis-1` repaints 8 labels on leave.
  This supports the same guard: those frames are `Light`, not `Cursor`.
- The dossier's footnote "small number of ops on the price-axis base during
  cursor movement" is accurate for the bar-boundary case; its main table's
  "axis base no" is only true for sub-bar movement.

### 3.5 DPR matrix (reproduced exactly)

| Launch | `window.devicePixelRatio` | Pane CSS | Pane backing | Device box | hpr / vpr |
| --- | ---: | --- | --- | --- | --- |
| default | 1 | 970×891 | 970×891 | 970×891 | 1 / 1 |
| `--force-device-scale-factor=1.25` | 1.0000000149 | 970×892 | **1213×1115** | 1213×1115 | **1.250515 / 1.25** |
| `--force-device-scale-factor=2` | 1 | 970×891 | **1940×1782** | 1940×1782 | 2 / 2 |
| `--force-device-scale-factor=3` | 1.0000000298 | 970×892 | **2910×2676** | 2910×2676 | 3 / 3 |
| Playwright `deviceScaleFactor: 2` (no force) | 2 | 970×891 | **970×891** | **970×891 (CSS px)** | 1 / 1 |

The last row is the important quirk: Playwright DPR emulation reports
`devicePixelContentBoxSize` in CSS pixels, and reference platform follows the observer,
producing a 1× backing store despite `devicePixelRatio === 2`. The
`--force-device-scale-factor` path reports true device pixels. This confirms the
dossier's explanation and its "binding trusts the observer, not
`window.devicePixelRatio`" conclusion.

Resize round-trips:

- DPR 2: 970×891 → 1940×1782; 730×791 → 1460×1582; restore → 1940×1782.
- DPR 1.25: 970×892 → 1213×1115; 730×792 → 913×990; restore → 1213×1115.

Inline styles always matched the CSS box exactly (`970px`×`891px`, etc.). No CSS
stretch. The dossier's 1940×1782, 1213×1115, and 2910×2676 numbers are exact.

---

## 4. Claims confirmed

| # | Claim | Evidence |
| --- | --- | --- |
| C1 | Per pane: base `pane-canvas` + top `pane-top-canvas`; per axis: z1 base + z2 top; corner canvas | Live topology; `22240@352713`; `page.html` |
| C2 | `InvalidationLevel` is exactly `None=0, Cursor=1, Light=2, Full=3` | `10092@565`; REA module `945911`; literal enum |
| C3 | Mask is per pane/per price scale; the product class carries time-scale level + animation records + `invalidateStubs`, `panesOrderChanged`, `keepVisibleTimeRangeOnResize`, legend-layout flag, validation actions; merge is max per level. The pinned open-source reference additionally has `PaneInvalidation.autoScale` and typed time-scale ops | `10092` class `l` (mask) and `s` (pane); open-source `src/model/invalidate-mask.ts` at `b2ce010e…`; literal |
| C4 | One rAF merge; `visible.when(...)` gates scheduling; `document.hidden`/`screen.isShown()` feed only the timings meter | `22240@941743`, `@962908`; literal handler |
| C5 | Base paint only when `level > Cursor`; top clears/repaints whenever pane has state; collapsed pane requires `Full` | `22240@283540`, `@283797`, `@284075` |
| C6 | Axis base only for `> Cursor`; axis top clears/repaints for cursor changes | `22240@219379`, `@362452`; live axis matrix |
| C7 | Base group order: grid, watermark, Back/Fore/phantom/trading/Topmost in multiple passes; ascending `zorder()` in each pass; multipane comparator special-cases above-series/pane index | `22240@304586`; `39352@38371` |
| C8 | Custom layers Background/Foreground/Topmost; reserved label/event/line-tool/alert bands at 10,000,001+ | `39352@38371` |
| C9 | Crosshair on top after `topPaneViews`; active line tools above crosshair | `22240@284075`, `@303935` |
| C10 | Bitmap binding prefers `ResizeObserver({box:"device-pixel-content-box"})`; fallback `matchMedia` + edge-snapped rect math; transform `max(bitmap, client)`; explicit CSS sizes; `hpr=max(1, bitmap/client)` | `61048`; `59105@318512`, `@320247` |
| C11 | Media scope = identity + `scale(hpr,vpr)`; bitmap scope = identity; hpr/vpr from bitmap/media, not window DPR | `61048` `CanvasRenderingTarget2D` |
| C12 | Disconnected canvas DPR = `max(1, window.devicePixelRatio)` | `59105` module `348514` |
| C13 | Candle body/wick width formulas, integer shared center, parity, 3×hpr band, wick 1/3/5 CSS px clamped; line widths `floor(ratio)` | `39352@70129`; `studies@22088`, `@22446`; Atlas `bar-width.ts` |
| C14 | Series view caches `_bars` behind `_invalidated`; rebuilds lazily from visible strict range; bar-style memo via `firstColoredBar` | `39352@90472`, `@90932` |
| C15 | Study update ignores `HoverChange`; merges `{firstIndex, clearData}`; patches items from `firstIndex`; full rebuild on shape change | `86500@11789`, `@12621`, `@12828` |
| C16 | Renderer owns `draw` + `hitTest` over the same items; composite hit iterates in reverse and keeps the highest `target()`, not the first non-null | `studies@19992` (`for (i = renderers.length-1; …) { … r.target() > s.target() … }`); `39352@70129`; code read |
| C17 | Atlas has four chart-global layers, fixed painter sequence, DPR cap 2, uniform `setTransform(dpr)`, no registry/mask/item cache | `renderer.ts:384`, `chart.ts:1616/1659/1817`; `git grep HEAD` |
| C18 | Atlas gap rows for drawData/drawOverlay/drawDrawings/study paint+hit/pushBar/updateLast/scales/_prepareSeries/drawGrid/price labels are real | §6 spot-check table below |
| C19 | Baseline `pnpm test` = 41 files / 308 tests; `pnpm typecheck` exit 0 | At the time of the re-run, the then-current tree produced 41/308 and typecheck 0, matching the dossier. The tree has since acquired T00 tests, so Gate B must re-run this on the frozen artifact. |

---

## 5. Claims rejected or weakened (Round 1, historical)

> Superseded by §12. The Round 1 status of each item is preserved below; §12
> records which are now resolved.

| # | Claim | Assessment | Severity |
| --- | --- | --- | --- |
| R1 | "Cursor movement produced **zero** drawing operations on the pane base canvas"; "0 for 1 + 6 cursor moves and a cursor-leave" | **Rejected as a general claim.** Sub-bar moves: 0. Bar-boundary moves and leave: 1,173 base `fillRect` + 1 full composite clear, identical pixels. The frame passes the `> Cursor` guard (at least `Light`); it is not always `Cursor`. The base guard is real; the measurement is sample-dependent and the leave number is wrong. | **High** |
| R2 | §3.3 presents a single linear base paint order (`grid → Background → general → Foreground → phantom → trading → Topmost`) | **Weakened.** `_drawSources` runs several passes over these groups with different phase args (`Ui,Hi` → `Ui,zi` → `Ui,qi`), draws the watermark after grid, and interleaves selection/hover. The document's own "exact interleaving omitted" caveat should govern the whole bullet. | Medium |
| R3 | Mask carries time-scale operations `fit`, `apply range`, `bar spacing`, `right offset`, `reset`; per-pane override carries an `autoScale` flag | **Partially supported, but misattributed to `10092`.** The pinned open-source `invalidate-mask.ts` does have `PaneInvalidation.autoScale` and `TimeScaleInvalidationType` (`FitContent`, `ApplyRange`, `ApplyBarSpacing`, `ApplyRightOffset`, `Reset`, `Animation`, `StopAnimation`). The proprietary `10092` mask class cited for the row only carries `{level, animations, invalidateStubs}` and per-pane `{level, legendWidgetInvalidated}`; it does not show `autoScale` or the typed ops. The table conflates the open-source reference with the product build. | Medium |
| R4 | §4.7: "Pan / zoom → item cache: keep" while §2.2/Q4/§3.7 say the item identity includes the visible strict bar range | **Unresolved contradiction / high implementation risk.** The observed series view builds `_bars` for `visibleBarsStrictRange`; the study view patches a visible window. If the proposed item cache mirrors that window, "keep on pan" is wrong. If it is an all-series data-space cache, the document must say so and account for the memory tradeoff. | **High (implementation correctness)** |
| R5 | §3.8: composite hit test "keeps the highest `target()` priority"; §4.4: hit test "returns the first non-null hit" in reverse z-order | **Contradiction.** The observed composite (`studies@19992`) keeps the highest `target()`, not the first non-null. Choose one comparator; do not silently switch between first-hit and priority. | Medium |
| R6 | `RenderSource`/`PaneView`/`PaneRenderer` contract is ready to implement | **Incomplete.** `SourceInvalidation` and `RenderItem` are referenced but undefined; `register(source, views)` does not say which target each view belongs to; axis scopes and clear ownership are unspecified. | Medium |
| R7 | "First implementation (no pane-canvas refactor required)" with pane/axis targets | **Tension, not yet resolved.** Stage A can map targets to the four global layers, but the contract's `paint(paneId, target)` and target names imply pane-local canvases. Without an explicit `RenderTarget` + clear policy, step 3 either needs an early pane refactor or will clear/erase shared layers. | Medium |
| R8 | "`updateLast` mutates the last bar without bumping `revision`" | **Correct but overstated in impact.** `updateLast` is unused in `src` (only `tests/unit/data.test.ts:128`); `pushBar` uses `upsertLast`, which does bump. The revision gap is real but latent. | Low |
| R9 | Exact pan counts 9 full clears / 10,085 ops / 13 top clears | **Frame-count dependent.** Verifier: 10 / 11,232 / 14 with 8 steps. Same behavior; report step/frame counts, not a single universal number. | Low |
| R10 | "Crosshair movement does not repaint data" as the execution-board gate | **Needs qualification.** Atlas's current overlay-only invalidation does avoid data repaints; the target does not always at the operation level (pixels are unchanged, but the base is fully redrawn). Either state "sub-bar cursor movement" or make "suppress hover-driven base repaints" an explicit Atlas design choice. | **High (gate wording)** |

No claim was found to be fabricated. The enum, guard, DPR, cache, and Atlas gap
claims are grounded in the pinned bytes and source.

---

## 6. Atlas code spot-check

All rows checked against `0392189` (`git show HEAD:...` where the working tree
was dirty). No source was modified.

| # | Dossier claim | Verified location / behavior at HEAD | Result |
| --- | --- | --- | --- |
| 1 | Four chart-global canvases; `grid → data → drawings → overlay`; only overlay receives pointer events | `renderer.ts:377` `LayerName`; `:384` `LayerStack`; `:390–393` four `createLayer`; `:441–457` CSS `width/height:100%`, overlay `pointer-events:auto` | Confirmed |
| 2 | Resize caps DPR at 2, rounds backing store, synchronously paints | `chart.ts:1616–1622` (`Math.min(2, …)`); `layers.resize`; `_frame()` in the same task | Confirmed |
| 3 | `LayerStack.resize` uses `round(css×dpr)` and uniform `setTransform(dpr)`; clearRect is in CSS units | `renderer.ts:409–433`; `clear()` at `:435` | Confirmed |
| 4 | `invalidate()` has five string levels; `"data"`/`"grid"` dirty all four layers; 43 full / 10 data / 44 drawings / 14 overlay call sites | `chart.ts:1659–1674`; exact regex counts at HEAD | Confirmed |
| 5 | `_frame` has fixed painter calls; resets dirty flags after paint with no `try/finally` | `chart.ts:1817–1842` | Confirmed |
| 6 | `drawData` fixed sequence: study backgrounds → bands → synthetic series → price series → compare → study evaluations; clears whole layer | `renderer.ts:793–837` | Confirmed |
| 7 | `drawOverlay` clears whole overlay, then last-price line+label, study price labels, alert lines/chips, markers, crosshair | `renderer.ts:1323–1553` | Confirmed |
| 8 | `drawDrawings` clears the drawings layer and redraws every drawing; clips to main pane only | `renderer.ts:1152–1230` | Confirmed |
| 9 | Drawing hit uses the same projected `screenPoints` but a second shape/tolerance implementation | `chart.ts:2916` `_drawingAt`; `core/drawings.ts:353` `screenPoints`; `:470` `hitTest`; `renderer.ts:846` `drawDrawingShape` | Confirmed |
| 10 | Study paint recomputes values/scales/paths/glyphs for every visible point; no item array | `study-renderer.ts:1115` `drawStudy`; `:1505` `drawStudyEvaluations` loops all evaluations | Confirmed |
| 11 | Study hit reimplements marker positions, column widths, band normalization, plot loop; only scales/path helpers shared | `study-hit-test.ts:95–190`; `studyBandRect` import | Confirmed |
| 12 | `studyBandRect` and the hit band branch recompute `max` independently | `study-renderer.ts:1367`; `study-hit-test.ts` band branch | Confirmed |
| 13 | `pushBar` calls `_prepareSeries`, `_evaluateStudies`, `_updateScales`, then `invalidate("full")` | `chart.ts:3891–3899` | Confirmed |
| 14 | `updateLast` mutates the last bar without bumping `revision` | `core/data.ts:643–647`; unused in `src`; `upsertLast` at `:601` does bump | Confirmed (latent) |
| 15 | `PriceScale`/`TimeScale` have no revision counters | `core/scale.ts:25`, `:159` | Confirmed |
| 16 | `_prepareSeries` key is a global string with chart type, store revision, endpoints, replay cursor, `JSON.stringify(options)` | `chart.ts:1227–1240` | Confirmed |
| 17 | `drawGrid` couples axis ticks/labels/watermark/separators in one grid layer | `renderer.ts:484–589` | Confirmed |
| 18 | `resolvedStudyPriceLabels` recomputes labels (22 px last-price collision) and is used by overlay paint and hit test | `renderer.ts:1300–1320`, used at `:1381` and `study-hit-test.ts:71` | Confirmed |
| 19 | Render tests cover themes/layout only; bar-width covers `hpr` 1/1.5/2/3; no canvas-binding/transform test | `tests/unit/render.test.ts`; `tests/unit/bar-width.test.ts:55,89` | Confirmed |

Additional reproduction: at the time of the re-run, `pnpm test` → **41 files,
308 tests passed**; `pnpm typecheck` → exit 0. These match §6 of the dossier.
The tree has since acquired T00 tests, so this is a snapshot, not a stable HEAD
assertion; Gate B must re-run it on the frozen artifact.

---

## 7. Design and migration assessment

### 7.1 What is sound

- **Source → view → renderer → items** mirrors the observed split without copying
  implementation. The source owns identity/data; the view owns derived geometry;
  the renderer owns the item list and both paint/hit. This is the right seam.
- The **typed mask** is a clear improvement over five string levels. The
  `forPane`/`forScale` shape matches the observed per-pane/per-scale map, and the
  event union covers the execution board's required events (except hover; see
  R1/R10).
- **DPR** is the strongest part of the analysis: exact `hpr/vpr`, explicit CSS
  sizes, observer-driven bitmap, fallback math, and bitmap-space geometry. The
  proposed `BoundCanvas` is implementable as an isolated helper.
- **Caches** are the right long-term direction: data-space items, a projection
  cache keyed by viewport/scale/ratio, and one shared projected object for paint
  and hit.
- **Staging**: steps 0–5 can land incrementally without a pane-canvas rewrite if
  the target abstraction is explicit. Step 6 adds revisions and item caches.
  Step 7 (pane-local canvases) is genuinely optional for the first gate.

### 7.2 The unresolved tension

The document says both:

- the first implementation needs **no pane-canvas refactor** and maps sources to
  the existing `grid`/`data`/`drawings`/`overlay` layers; and
- the registry paints `paneId` + `RenderTargetKind` `"base" | "top" | "axis-base"
  | "axis-top"`, and §4.5 says "cross-target order is fixed: pane base < pane
  top; axis base < axis top."

Those are compatible only if "target" is an abstraction whose stage-A mapping is
explicitly `base → data`, `top → overlay`, `axis-base → grid`,
`axis-top → overlay` (or a split overlay), and if the registry owns clearing.
The document never states that mapping or a clear phase. As written, an
implementer can reasonably conclude that pane-local canvases are required in
step 3, which would be the big-bang rewrite the plan says it avoids.

**Required:** define a `RenderTarget` descriptor and a `beginFrame(target, mask)`
clear policy before step 3. Cursor frames must clear only the top target; `Light`/
`Full` frames clear base+top; sources must never clear a shared target. Stage A
must also define cross-target order when several target kinds share a layer
(for example, axis-top and pane-top both mapping to `overlay`).

### 7.3 Missing implementation seams

1. **Target/clear ownership.** `RenderSource.paint(ctx, scope)` has no target
   identity and no clear rule. A shared `data` layer cannot be cleared by each
   source. Add `RenderTarget` and a registry-owned clear.
2. **Multi-target views.** Observed sources expose pane, top-pane, label, price-
   axis, and time-axis views. `register(source, views)` has no target on
   `PaneView`. Add `registerView(sourceId, target, view)` or `PaneView.target`.
3. **Undefined types.** `SourceInvalidation` and `RenderItem` are referenced but
   never defined. `ViewportSnapshot`, `PaneRect`, `Size`, and `Point` need exact
   aliases to the existing Atlas types.
4. **Revision granularity.** A single `RenderSource.revision` cannot feed
   `dataRevision`, `styleRevision`, `themeRevision`, and `chartTypeRevision` in
   §4.7. Use a `revisions` object or separate counters. The `itemKey` template
   also always includes `t${themeRevision}`, contradicting "themeRevision in the
   item key only when colors are baked"; make it conditional or drop the rule.
5. **Hit comparator.** Resolve first-hit vs highest-priority (R5). The observed
   axis path tracks the highest hit target; the design should use a single
   comparator for paint and hit, with `priority` as a cross-source tie-breaker,
   not an afterthought.
6. **Z-order band invariant.** If "a study cannot outrank a drawing" is a hard
   rule, `usePlotsZOrder` overrides must be clamped to the 10–99 study band;
   otherwise the stated invariant and the override escape hatch conflict.
7. **Cache viewport key.** Resolve R4. Either the item array is full-series and
   pan keeps it, or it is a visible window and the item key includes the window.
   The current §4.7 table says both.
8. **Error boundary.** The registry-level try/catch is right, but the document
   should say the dirty flags are reset in `finally` and a failing source is
   marked clean for the frame without poisoning the next frame.
9. **DPR budget.** Removing the cap is right for parity, but 4K/5K/3× displays
   can exceed browser canvas limits. Add a pixel-area budget/clamp with a
   documented policy and a test; the dossier currently lists this as an unknown.

### 7.4 Implementability verdict

The direction is implementable and incremental. It is **not** implementable
"as written" because the target/clear contract, multi-target registration, hit
comparator, cache key, and undefined types would force the implementer to invent
semantics that the document elsewhere contradicts. These are design fixes, not a
new evidence round.

---

## 8. Required fixes before implementation (Round 1, historical)

> All of F1–F11 have been applied in the corrected artifact; see §12 for the
> verification status and the non-blocking clarifications that remain.

### Blocking

**F1 — Correct the crosshair model and the Q2/gate wording.**
Add a `source-hover`/`hover` event that is `Light` on the owning pane (or state
explicitly that Atlas will suppress the target's redundant base repaint as an
intentional improvement). Replace "0 base operations for cursor movement" with
the measured matrix: sub-bar 0; bar-boundary/leave 1,173 ops + 1 full clear,
0 changed pixels. Update §3.0 (Q2), §3.4's `Cursor` row, §3.5, §2.3, and §4.11.

**F2 — Resolve the item-cache/viewport contradiction.**
Either make the item array full-series and document the memory tradeoff, or add
the visible window (`firstBar`, `visibleCount`) to the item key. Remove "pan
keeps the item cache" from §4.7 unless the item array really is viewport-free.
Update U4 accordingly.

**F3 — Define `RenderTarget` and the clear contract.**
Specify stage-A target mapping (`base→data`, `top→overlay`, `axis-base→grid`,
`axis-top→overlay` or a split overlay), stage-B pane/axis canvases, and a
registry-owned `beginFrame` that clears only the targets whose mask level is
met. State that sources never clear. This resolves the "no pane-canvas refactor"
tension. Also state whether `usePlotsZOrder` overrides are clamped to the study
band or may outrank drawings.

**F4 — Fix the hit-test comparator.**
Pick one rule. Recommended: paint ascending `(zOrder, seq)`, hit descending
`(zOrder, seq)` with `priority` compared across sources (highest wins), matching
the observed axis `target()` behavior. Remove the "first non-null" wording or
change §3.8 to match it.

**F5 — Complete the view/registry contract.**
Add target to view registration; define `SourceInvalidation`, `RenderItem`, and
axis scopes; define revision granularity; state that `applyMask` is called once
per frame and `paint` does not re-apply it. Without this, the registry cannot
represent the observed source→multiple-view-targets model.

### Non-blocking (same documentation pass)

**F6 — Correct the mask attribution.** The typed time-scale ops and `autoScale`
are present in the pinned open-source `invalidate-mask.ts`, but not in the
proprietary `10092` mask class cited for them. Attribute the fields to the
open-source reference or verify them in the product build; keep the product
fields (`panesOrder`, `keepVisibleTimeRangeOnResize`, legend layout, validation
actions) separate.

**F7 — Correct the z-order description.** Replace the single linear sequence with
"multiple passes over the groups; exact phase interleaving not resolved"; keep
the observed `sortSources` comparator and the multipane caveat.

**F8 — Scope the `updateLast` impact.** Note that it is unused in `src` and that
`pushBar` uses `upsertLast`; keep the revision fix but do not imply a live bug in
the streaming path.

**F9 — Retain the probe evidence and correct the pan counts.** Store the local
probe scripts/JSON under `.parity-evidence/verify/` (git-ignored) so Gate B can
re-run them. Report step/frame counts for the pan measurement rather than a
single universal number.

**F10 — Add a DPR pixel budget.** Document the maximum bitmap area policy and a
test for it; this is a real risk once the 2× cap is removed.

**F11 — Note the dirty baseline.** The working tree contains concurrent T00/API
changes to `chart.ts`; T03 line references are valid against `0392189` only.
Anyone re-running must use `git show HEAD:...`.

---

## 9. Residual unknowns

| Unknown | Verdict | Reason |
| --- | --- | --- |
| Exact line-tool item caching/hit geometry | **Accept** | The renderer chunk is not captured; the dossier labels it inferred. T08 owns the geometry detail. |
| Full `Light` vs `Full` caller matrix | **Accept** | The observed hover case is a new data point, but the matrix is not exhaustive. F1 covers the missing row. |
| Study `usePlotsZOrder` visual order | **Accept** | Code shows slots; visual mapping not exercised. Design policy does not depend on it. |
| Maximum canvas bitmap area / vendor cap | **Accept, with F10** | Genuinely unknown; must have a policy before removing the cap. |
| Safari/Firefox `device-pixel-content-box` behavior | **Accept** | Not tested; fallback path is documented. |
| Atlas runtime perf baseline | **Accept** | Structural gap map only; Gate B/perf round owns p50/p95. |
| Text hinting/blur at 1.25 | **Accept** | Visual fidelity risk; E1 screenshot review. |
| Alert/price-line base vs top in the product | **Accept** | Not exercised; affects cursor cost but not the seam. |
| Collapsed/hidden pane cursor behavior | **Accept** | Not exercised; multi-pane step B owns it. |
| "Crosshair never repaints base" | **Reject as unknown** | Now known false for bar-boundary/leave; F1 must fix the model. |
| "Pan keeps the item cache" | **Reject as unknown** | Contradicts the visible-window identity; F2 must decide. |
| Mask time-scale operations/autoScale | **Reject as unknown** | The mask class is readable; these are not present. F6 must correct. |
| Hit order first-hit vs priority | **Reject as unknown** | The dossier contradicts itself; F4 must decide. |
| No pane-canvas refactor required | **Reject as "accepted"** | Only true with an explicit target abstraction; F3 must land. |

---

## 10. Gate A checklist

| Gate A item | Result |
| --- | --- |
| Read analysis doc and source plan | Done |
| Re-run at least three key evidence checks | Done: 10 hashes, 4 REA analyses, live topology/cursor/DPR, 19 code rows, tests |
| Live behavior where observable | Done: same live bundle hashes as capture; canvas/axis/cursor/DPR measured |
| REA static check on the pinned artifact with exact `source_paths` | Done for `22240`, `10092`, `61048`, `39352`; exact stats and root |
| Claims labelled observed/inferred/unknown | Mostly; R1/R2/R3/R5/R10 need relabelling/correction |
| Atlas gap map points at real code | Yes: 19/19 at `0392189` |
| Proposed model implementable | Direction yes; not as written; F2–F5 required |
| No copied assets/screenshots committed | This review added none; `.parity-evidence/` is git-ignored. No target asset was found in the T03 analysis doc. |
| No source/test/config edits by reviewer | Verified by this reviewer: only `.parity-evidence/verify-t03/` and this review. The working tree also contains concurrent T00 changes, which this review did not make. |
| Baseline green | At re-run time: `pnpm test` 41/308; `pnpm typecheck` exit 0. Tree has since changed under T00; re-run at Gate B. |

---

## 11. Handoff (Round 1, historical)

> Superseded by §12: the corrected artifact passes Gate A and T03 may proceed.
> This section is retained for audit.

- **Verdict:** **FAIL** on the artifact as written.
- **Doc path:** `packages/charts/docs/parity/reviews/T03-analysis.md`.
- **Key discrepancies:** the blanket "0 base operations" crosshair claim (R1),
  the item-cache/pan contradiction (R4), the hit-comparator contradiction (R5),
  and the pane-local-target/no-refactor gap (R7/F3).
- **May T03 proceed to implementation?** **Round 1 answer: No, not until F1–F5
  land.** (See §12: the corrected artifact now passes and T03 may proceed.)
  F1–F5 are documentation/design corrections; no new capture, REA run, or source
  change is required. After they land, a second Gate A check should be quick and
  the direction can proceed. F6–F10 can land in the same pass.
- **Gate B must re-check:** the sub-bar vs bar-boundary/leave cursor matrix; the
  DPR 1/1.25/2/3 matrix (including the emulated-DPR quirk); the item-cache key
  under pan; the target clear/skip behavior; paint/hit identity; and the
  dirty-flag `finally` path.

### Reproduction commands used by this review

```bash
# 1. Identity
cd /Users/farmaan/Public/Code/terminal-charts
git rev-parse HEAD
shasum -a 256 packages/charts/docs/parity/T03-render.md
cd .parity-evidence/reference-platform/2026-10-24
shasum -a 256 js/{22240,10092,61048,39352,59105,86500,59000,studies,chart-renderer,main_chart}*.js
python3 - <<'PY'
import json, hashlib
n = json.load(open('network.json'))
print(len(n), sum(e['bytes'] for e in n), sorted({e['status'] for e in n}))
PY

# 2. REA (four calls; exact source_paths, detail=summary)
# tools.rea.analyze_javascript_application(input_path=<capture>, format="directory",
#   source_paths=["js/<bundle>"], detail="summary")

# 3. Live probes (local-only, git-ignored)
node .parity-evidence/verify-t03/probe.mjs
node .parity-evidence/verify-t03/hover-matrix.mjs
node .parity-evidence/verify-t03/axis-matrix.mjs
node .parity-evidence/verify-t03/leave-matrix.mjs
node .parity-evidence/verify-t03/dpr.mjs 1.25
node .parity-evidence/verify-t03/dpr.mjs 2
node .parity-evidence/verify-t03/dpr-mode.mjs force3
node .parity-evidence/verify-t03/dpr-mode.mjs emul2

# 4. Atlas
cd packages/charts
pnpm test
pnpm typecheck
git show HEAD:src/chart.ts > /tmp/chart-head.ts
rg -n 'resize\(\): void|invalidate\(level|private _frame|pushBar\(' /tmp/chart-head.ts
```

---

## 12. Correction-round re-check (final Gate A)

**Artifact:** `packages/charts/docs/parity/T03-render.md`
**SHA-256:** `d735d3472fa9b6e6382a9522995284521b990acfdadc216f76fe30dfa6f3d2dc` (884 lines)
**Baseline:** `0392189`; working tree still has concurrent T00 edits, so Atlas
line citations were checked against `git show HEAD:...`.
**Scope:** re-checked only the F1–F11 changes and their interactions with the
previous R1–R10 findings. No new live probe or REA run was required: the
corrected claims either cite the retained verifier JSON (which this review
already produced) or are design documentation. The prior REA results and bundle
hashes remain valid.

### 12.1 F1–F11 status

| Fix | Status | Evidence in the corrected artifact |
| --- | --- | --- |
| **F1** crosshair/gate | **PASS, with a wording nuance** | §2.3 table and pixel diff; §3.0 Q2; §3.4 `Cursor`/`Light` rows; §3.5; §4.6 `hover`; §4.11. The table records sub-bar 0, bar-boundary/leave 1,173 + 1 full composite clear, 0 changed base pixels, and "0 or 1,173" for header/far-outside leave depending on prior state. §3.5's bullet still says "Bar-boundary, leave and re-enter: 1,173"; the §2.3 table and limitation column qualify it. The hover event has `affectsBase`, and Atlas's top-only default is explicitly a design choice. |
| **F2** item cache/viewport | **PASS** | §4.7 family policy: main series full-series/data-space (viewport-free, `itemBudget` fallback), studies windowed with `firstBar/visibleCount/overscan`, drawings full-source; U4 says pan keeps only the main-series item key and changes study/projection keys. "Pan keeps the item cache" is explicitly no longer blanket. |
| **F3** target/clear | **PASS, with one minor ID clarification** | §4.3 `RenderTarget` with `kind`, `layer`, `clearLevel`; §4.4 `registerTarget`, `beginFrame`, `FramePlan`, rule 5 "sources never clear", stage-A table, overlay rank order; §4.5 `usePlotsZOrder` clamp `[10,99]` and shared-layer order. The stage-A table has a "pane drawings" target but `RenderTargetKind` has no `"drawings"` member; define it as `kind:"base"` + `layer:"drawings"` (or add a kind). Non-blocking. |
| **F4** hit comparator | **PASS, with a scope note** | §3.8 and §4.4 rule 3: one stack `(layerRank, zOrder, seq)`; paint ascending; hit descending plus interactive `priority` (handle/anchor/marker/body). No first-hit rule; "not the first non-null" remains only as an explicit negation. Priority is **layer-scoped** (layer rank first), which is a documented refinement of the observed `target()` behavior; if the acceptance criterion requires global priority across layers, clarify it. Non-blocking. |
| **F5** view/registry/types | **PASS, with one minor registration clarification** | §4.3 defines `RenderTarget`, `RenderRevisions`, `SourceInvalidation`, `RenderItem`, `RenderScope`, `AxisScope`, `FrameScope`, `PaneView`, `PaneRenderer`; §4.4 has `registerView`, `FramePlan`, one `beginFrame` as the only mask consumer, and rule 8 error boundary. `registerSource` vs `views()` auto-registration is not spelled out; state that `registerSource` registers `views()` or require explicit `registerView` calls. Non-blocking. |
| **F6** mask attribution | **PASS** | §2.2 and §3.4 now separate the product `10092` mask (global, per-pane `{level, legendWidgetInvalidated}`, left/right scale levels, time-scale `{level, animations, invalidateStubs}`, pane order, resize lock, actions) from the pinned open-source mask (`autoScale`, typed time-scale ops). §4.6 repeats the synthesis caveat. |
| **F7** multipass z-order | **PASS** | §2.2 row and §3.3 now describe multiple passes, watermark after grid, label/selection/hover late, and "exact phase interleaving unresolved"; §3.10 marks it observed with the unresolved caveat. |
| **F8** `updateLast` scope | **PASS** | §4.2 row says unused in `src` (tests only), latent; §4.7 bullet says `pushBar` uses `upsertLast`, which bumps. No live streaming-bug claim remains. |
| **F9** probe retention/pan counts | **PASS** | §2.3 and §6 cite `.parity-evidence/verify-t03/` and the new `analyst/` subdirectory; both analyst `10,085 / 9 / 13` and verifier `11,232 / 10 / 14` pan counts are recorded as frame/step dependent. The `analyst/` scripts/JSON are present and auditable. |
| **F10** DPR budget | **PASS, with a definitional note** | §4.8 items 8–9 define `64 * 1024 * 1024` device px (~67.1M) per target, floor 16M, `sqrt(budget/(cssW*cssH))` uniform clamp, `degraded` telemetry, 4K/5K examples. This is 64 **Mi**px, not decimal 64,000,000; if the acceptance criterion is decimal, change the constant or rename it. Non-blocking. |
| **F11** dirty baseline | **PASS** | Front matter and §6 explicitly say T03 line references are against `0392189` and the working tree has concurrent T00 edits; reviewers must use `git show HEAD:...`. |

### 12.2 What remains unsupported

No prior blocker remains. The only residual issues are **non-blocking
clarifications**:

1. **Drawing target kind/id (F3).** The stage-A table's "pane drawings" target
   should be named explicitly, e.g. `pane:main:drawings` with
   `kind:"base"`, `layer:"drawings"`, or add a `"drawings"` target kind.
2. **Priority scope (F4).** The comparator is layer-scoped. If "priority
   highest-wins" is intended to cross layer ranks, the rule needs one sentence;
   the current rule is internally consistent and matches the visual stack.
3. **`registerSource`/`views()` (F5).** State whether `registerSource`
   auto-registers `views()` or whether every view must be registered with
   `registerView`.
4. **`FramePlan.views` inclusion (F3/F5).** State that `beginFrame` includes only
   views on cleared targets (or views whose target level meets the mask);
   otherwise a Cursor frame could repaint base views. The stage-A table makes
   this inferable, but the rule is not written.
5. **64 Mi vs 64 M (F10).** The budget is `67,108,864` device px, not decimal
   `64,000,000`. The policy is safe and explicit either way.
6. **F1 leave wording.** §3.5's "leave and re-enter: 1,173" should carry the
   same "header/far-outside can be 0 depending on prior hover state" qualifier
   that §2.3 already has.

None of these changes the architecture, the Gate A evidence, or the migration
path. They can land in the implementation PR or the next documentation touch.

### 12.3 Final Gate A verdict

**PASS.**

The corrected artifact resolves the Round 1 blockers:

- The crosshair model now matches the measured sub-bar/bar-boundary/leave
  behavior and makes Atlas's hover suppression an explicit design choice.
- The item-cache policy is explicit per family: viewport-free main series,
  windowed studies, full-source drawings.
- `RenderTarget`, `beginFrame`, stage-A mapping, registry-owned clears, shared
  overlay ordering, and the `usePlotsZOrder` clamp are defined.
- One hit comparator is documented; the first-hit rule is gone.
- The view/registry types, revision granularity, multi-target registration,
  single mask application, and error boundary are defined.
- The mask attribution, multipass z-order, `updateLast` scope, probe retention,
  DPR budget, and dirty-baseline note are corrected.

### 12.4 May T03 proceed to implementation?

**Yes.** T03 may proceed to implementation. The remaining items are
clarifications, not Gate A blockers. Gate B must verify the implementation, not
the dossier:

- sub-bar and bar-boundary cursor frames: data/base target paints = 0 in Atlas;
  top/overlay paints > 0; intentional hover suppression;
- `beginFrame` clears each shared layer once and never paints a view below its
  target level;
- main-series item key survives pan while study window/projection keys change;
- one hit comparator, including the documented priority override;
- DPR 1/1.25/2/3 and the 4K/5K budget clamp, with `degraded` telemetry;
- error-boundary `finally` path and next-frame re-arm.

### 12.5 Residual unknowns accepted

The §7 unknowns remain accepted for implementation/Gate B, not Gate A:
line-tool item caching/hit geometry, the full `Light`/`Full` caller matrix, the
exact producer of the product's bar-boundary hover `Light` frame,
`usePlotsZOrder` visual order, vendor canvas caps, Safari/Firefox
`device-pixel-content-box`, Atlas runtime perf, text hinting at 1.25,
alert/price-line base-vs-top, and collapsed/hidden pane cursor behavior.

The design's hover suppression is explicitly **not** observed product behavior;
it is an Atlas improvement and must be verified in T03 implementation.

### 12.6 Re-check commands

```bash
cd /Users/farmaan/Public/Code/terminal-charts
shasum -a 256 packages/charts/docs/parity/T03-render.md   # d735d347…f3d2dc
git rev-parse HEAD                                        # 0392189…
# Retained evidence used for F1/F9:
ls .parity-evidence/verify-t03/ .parity-evidence/verify-t03/analyst/
# Source scan for the corrected policy:
rg -n "affectsBase|beginFrame|clearLevel|viewport-free|windowKey|priority|64 \\* 1024" \
  packages/charts/docs/parity/T03-render.md
```
