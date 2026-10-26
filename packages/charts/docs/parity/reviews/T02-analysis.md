# T02 — Analysis Gate A Review

**Verdict:** **PASS** — Gate A final. The P0 corrections are verified; the
scale/axis behavior model and implementation plan are supported. Step 1 may
start. Step 2 is unblocked by acceptance of the §3.1 mode-conversion policy;
Step 4 remains gated on the chip probe and T02/T03 boundary sign-off.
**Prior verdict:** CONDITIONAL PASS (superseded by §0; retained in §1–§9 for audit)  
**Track:** T02 — Scales, axes, viewport  
**Artifact reviewed:** `packages/charts/docs/parity/T02-scales.md`  
**Artifact SHA-256:** `43a706582d8ff682acf7919b502724f7f2048319f6f33efd8247dbb1ef3f8d78`  
**Prior artifact SHA-256:** `115f734cb4930c81c467af4a63bda3017246a4537aaf0d3a342b0cd798bbd135` (pre-correction)  
**Execution board SHA-256:** `41320c5df45138cf051fe0497518ec9a2cdd55068306066d6fb93d255b057c36`  
**Baseline evidence SHA-256:** `fa66803476b052ed8bab7c230940f8870e48907a0fe8e15c12d3dfbaaa0532aa`  
**Atlas reference commit for line checks:** `c04a8e922f3a5f249bbf448542bd8bd1c38a89a8` (`c04a8e9`)  
**Current HEAD at review time:** `61d5da4f95284ba954719ff64041ca22725d7cfc`  
**Reviewer:** independent verifier, fresh context  
**Date:** 2026-10-24  
**Review mode:** read-only. No source, test, config, app, or analysis edits. The
only durable write is this review. Raw screenshots and probe scripts remain
local-only under `.parity-evidence/` or the harness temp directory.

> **Scope note.** Per the T02 clarification, Atlas line references are checked
> against `c04a8e9` (the commit the dossier rechecked against after T00.1),
> not `0392189`. A line offset alone is not a semantic failure. The scale path
> is unchanged by T00.1: `core/scale.ts` has no diff between `0392189` and
> `c04a8e9`; `renderer.ts` gained only `LayerStack.destroy()` (+7 lines,
> outside the scale/axis painters); `chart.ts` changes are host lifecycle and
> public-API payload additions. No scale semantics drifted.
>
> **Workspace note.** During this review the worktree gained unrelated changes
> (`.gitignore`, `package.json`, `tsconfig.json`, `pnpm-lock.yaml`,
> `scripts/visual/`, `tests/visual/`). They are not from this review; every
> Atlas check below uses committed `c04a8e9`/`HEAD` content. This review file
> is the only write made by the verifier.

---

## 0. Final Gate A re-check (P0 corrections applied)

**Final verdict: PASS.** The 2026-10-24 correction pass fixes every P0 item
from the conditional review. The behavior model, identities, gap map, and
implementation plan are now supported. Step 1 is ready; Step 2 is unblocked by
acceptance of the revised mode-conversion policy; Step 4 remains gated on a
chip probe and the T02/T03 boundary sign-off. §1–§9 below are the
pre-correction audit trail; where they say “CONDITIONAL PASS” or list a P0
fix, §0 supersedes them.

### 0.1 P0 corrections verified

| P0 item | Status | Re-check |
| --- | --- | --- |
| §2.1 identities | **Verified** | `stat`/`network.json`: 22240 **1,361,192**; 39352 **172,871** / `ec7ab16c…`; 78312 **179,319** / `9220b8e1…`. The dossier now records the corrected values and notes that `8c4d2fdc…` is `js/59105…` (343,246 bytes). The 39352 transform content is still module 42890. |
| Capture root digest | **Verified as qualified** | `ba1ba1…` is labelled capture-time/analysis-session identity; current REA directory digest `598ae20e…` is recorded. The per-bundle hashes are correctly declared authoritative. |
| Mode conversion | **Verified** | §3.1 now says entering percent/indexed forces autoscale, clears log/lock, invalidates the range, and **discards** a manual range; leaving converts the current range back but does not restore the manual range; normal↔log converts; percent/indexed→log converts through prices; percent↔indexed forces auto. This matches `22240:454530`, `22240:479192`, and `22240:478533`. Tests S25b–S25d were added. |
| Zero-log policy | **Verified** | §3.3, §3.11, §5.2 invariant 8, and S09 now agree: `toLog(0)=0`, finite zero is included in log autoscale, NaN/Infinity are excluded/reported, and percent/indexed skip only when no valid base exists. The explicit `1e-25`/`1e-15` cutoffs are stated; no general epsilon clamp remains claimed. |
| Last-price chip model | **Verified and scoped** | §3.9/claim row now describe the filled main `+27.77%` chip, the outlined secondary `+11.06%` label at a different coordinate, and the dark `+4.87%` crosshair chip. The unsupported “pinned to pane edge” claim is removed; off-screen policy is explicitly unresolved. Step 4 is gated on identifying the secondary source, deciding off-screen behavior, specifying second/third lines and collision reservation, and accepting the T02/T03 boundary (§5.4). |
| Compare/drawdown | **Verified** | Claim row added (labelled `analyst-inference`), gap-map rows cover drawdown autoscale and `buildCompareOverlay`’s `primaryBase`, and S46/S46b test raw-price study/compare on percent/drawdown axes. The Atlas-specific nature (no reference equivalent) is stated. |
| T02/T03 boundary | **Verified** | §5.4: T02 owns scale state, transform/format, tick/label/chip policy, and pure helpers (`selectPriceTicks`, `selectTimeTicks`, `layoutAxisLabels`, `chipGeometry`); T03 owns render targets, paint order, layer splitting, and the `drawGrid`/`drawOverlay` render-source split. No second painter policy. |
| Stale line refs | **Verified** | `_manualRange` is now `chart.ts:642`, `drawOverlay` is `renderer.ts:1330`, the manual branch is `chart.ts:2068`, and `drawGrid` price labels are `renderer.ts:592`. These match `c04a8e9`/current HEAD; no scale-semantic drift from T00.1. |

### 0.2 Step readiness

| Step | Status | Gate |
| --- | --- | --- |
| **1 — pure scale model/transforms/formats/tests** | **READY** | May start immediately. Pure arithmetic, no DOM/canvas, no T03 dependency. |
| **2 — autoscale/range ownership** | **Unblocked by this PASS** | The §3.1/§5.3 mode-conversion policy is accepted; start after Step 1 and the mode-conversion tests exist. |
| **3 — axis interaction** | Starts after Step 1 | Mode-specific range behavior waits for Step 2. |
| **4 — ticks/labels/gutters/chip** | **BLOCKED** | Chip probe (source of `+11.06%`, off-screen policy, second/third lines, secondary collision) and T02/T03 boundary sign-off (§5.4). |
| **5 — time-scale viewport** | Starts after Step 2 | Depends on the single raw-range and reset model. |

### 0.3 Remaining gates and residuals

These are implementation gates, not Gate A blockers:

1. **Step 4 chip probe.** The `+11.06%` secondary label source is unresolved;
   the main chip’s off-screen policy is not yet chosen; second/third lines and
   secondary-label collision reservation must be specified. The dossier gates
   Step 4 on these and the T02/T03 boundary.
2. **Step 2 acceptance.** This review accepts the revised mode-conversion
   policy. The Step 2 implementation must add the S25b–S25d tests before
   replacing the dual manual-range state.
3. **Documentation residuals (non-blocking).** The §10 checklist still shows
   three unchecked boxes: “every accepted behavior in §3 has an evidence row
   in §2.5,” “§5 has exactly one manual price range and one percent-base
   rule,” and “§8 includes ... mode-conversion cases.” The §8 cases are now
   present (S25b–S25d, S46/S46b, S47/S48); the §5 invariants 1 and 3 satisfy
   the single-range/single-base rule; the ledger-completeness box remains
   partial for some §3.2/§3.5/§3.8 formulas and should be finished before
   Step 4. These do not block Step 1.

**Clean-room:** the review read target bytes and observed target behavior; it
did not copy target code, assets, screenshots, or wording into Atlas. No
source, test, config, app, or analysis document was modified; this review is
the only durable write.

---

## 1. Evidence re-checked

### 1.1 Commands

```bash
cd /Users/farmaan/Public/Code/terminal-charts
git rev-parse c04a8e9 HEAD
git diff --stat 0392189..c04a8e9 -- \
  packages/charts/src/core/scale.ts packages/charts/src/render/renderer.ts
git diff 0392189..c04a8e9 -- packages/charts/src/chart.ts | \
  grep -E '^[+-].*(scale|Scale|manual|Manual|margin|Margin|tick|Tick|axis|Axis|viewport|Viewport|barSpacing|rightOffset)'

cd .parity-evidence/reference-platform/2026-10-24/js
stat -f '%z %N' 22240* 39352* 23411* 78312* \
  chart-renderer* main_chart* price-scale-mode-buttons*
shasum -a 256 22240* 39352* 23411* 78312* \
  chart-renderer* main_chart* price-scale-mode-buttons*
node -e '<network.json cross-check>'
shasum -a 256 ../t02-live/*.png
```

`git diff --stat` reports `scale.ts` unchanged and `renderer.ts` +7 lines only.
The `chart.ts` grep prints host-contract payload fields (`scale`, `viewport`,
`scaleControls`, `scaleMode`) and imports, not scale-path logic. The T02 §4
behavior rows are therefore still valid at `c04a8e9`; only line refs need
normalizing.

### 1.2 Seven cited bundles (pre-correction audit)

> **Status:** this is the audit of the pre-correction artifact. The current
> dossier’s §2.1 table matches `network.json` for all seven bundles; see §0.1.
> The table below is retained to document what was wrong and how it was found.

`network.json` and the on-disk bytes agree with each other in every row. The
pre-correction dossier table did not always agree with them.

| Bundle | Cited bytes | Actual bytes | Cited SHA-256 | Actual SHA-256 | Result |
| --- | ---: | ---: | --- | --- | --- |
| `js/22240.69a6062e1d9b14715f04.js` | 1,361,142 | **1,361,192** | `5d998c7a…52318` | `5d998c7a…52318` | hash ✓, bytes ✗ (50-byte error) |
| `js/39352.3680b0534170e40db4e9.js` | 172,871 | 172,871 | `8c4d2fdc…8e4e5` | **`ec7ab16c…e204a`** | hash ✗ (cited hash is `59105`), bytes ✓ |
| `js/23411.1dafe2a1509b5cfddfda.js` | 76,048 | 76,048 | `8035e962…c5539` | same | ✓ |
| `js/78312.ea404ad3b43004d1d63d.js` | 179,317 | **179,319** | `9220b8e1…61ed87` | same | hash ✓, bytes ✗ (UTF-16 length, not bytes) |
| `js/chart-renderer.76c284d6bf44b2659fc0.js` | 52,749 | 52,749 | `86d79444…399725` | same | ✓ |
| `js/main_chart.567b79df292f502504e5.js` | 124,364 | 124,364 | `7f54fb96…b1bf8b` | same | ✓ |
| `js/price-scale-mode-buttons-renderer.21606e41802b8bcfb486.js` | 4,288 | 4,288 | `cf450424…94dacdf` | same | ✓ |

**39352 is the material error.** `8c4d2fdcc8338082ee93d9dc61f2f1a77ccc48ce0bae6424c8d7f06a2a38e4e5`
is the SHA-256 of `js/59105.a2b87494facb37679f7a.js` (343,246 bytes), which
T03/T08 cite separately. The actual 39352 hash is
`ec7ab16cf38f5d3fc9e575c6b7c1c2324a1e4a5ed83132488bc81244c619204a`.
The formulas do exist in 39352, so the content is valid; the identity
citation is not. The dossier’s sentence “SHA-256 values are from
`network.json` and were re-checked with `shasum -a 256`” is false for this row.

The 22240 byte count is also contradicted by both `stat` and `network.json`
(1,361,192). 1,361,142 is neither the byte length nor the UTF-16 length
(1,361,155). 78312’s 179,317 is the UTF-16 length; the file is 179,319 bytes.

### 1.3 Capture root digest

The dossier cites `ba1ba1cf9492b1678b7fcc72a48811c2e6f30494e3c806d96667024d0a07ae3f`.
The current directory artifact returned by REA is
`598ae20e7e9d9394e7fb210dd8c690cb1c5d51dfa6dfbd2afd151eb9d497a0a9` for every
selected-source run in this review. `ba1ba1` is not reproducible from the
selected bundle hashes or from the current directory. The T07 re-check treats
`ba1ba1…` as the **capture-time** digest and `598ae2…` as the current shared
digest; that is a consistent explanation, but T02 does not state it. Mark this
as **qualified/unverified**, not a behavior blocker. It should not be used as
the sole evidence identity.

### 1.4 REA re-runs

All runs used `format: "directory"`, `detail: "summary"`, and exact
`source_paths`.

| Run | Evidence IDs (summary / parent) | Modules | AST nodes | Findings | Root |
| --- | --- | ---: | ---: | ---: | --- |
| `22240` only | `ev_ed2086d22fac5257c3a20de709bc75736b6bdfb39e64acf3c8b6542d60585a6e` / `ev_3143be5ca3f77969c70d3b2e96dbce184bdbb024de08c52dfb74022f7e6c61f8` | 236 | 340,669 | 3,219 | `598ae20e…` |
| `39352` only | `ev_17ae85f2fe87f9cfca52f3828bac6dfe85331b498a6066c39b1bc1549aef2388` / `ev_f51231f96b5095764ce70878b56fa2114be6c77e78ca72522a4ab473cb84260a` | 107 | 49,718 | 442 | `598ae20e…` |
| five-file T02 selection | `ev_2958ecf9662fc48d27bcb59fea780bdc2a234057a47c3fd8e166ccb673203a4d` / `ev_9ee6175ac2e29f73206919c93c3ee5e6e0ef8634bda743624e4b6e0256c425ee` | 445 | 512,657 | 7,439 | `598ae20e…` |

The five-file run reproduces the dossier’s §2.2 statistics exactly. The cited
`ev_a974…`/`ev_186e…` were not retained in this session, so they remain
session-specific; the fresh counts are identical. The five-file run’s
limitations name `22240`, `39352`, `78312`, and `main_chart` semantic-graph
truncations, plus a `main_chart` relationship truncation. The dossier says
`78312`, `chart-renderer`, `main_chart`, omitting 22240/39352 and not mentioning
chart-renderer. This is a limitation-accuracy error, conservative in direction.

REA module identities corroborate the formulas:

- `39352` module **42890** exports `toPercent`, `fromPercent`,
  `toIndexedTo100`, `fromIndexedTo100`, `toPercentRange`,
  `toIndexedTo100Range`, `toLog`, `fromLog`, `logFormulaForBase`,
  `isFinitePriceRange`, `getCurrentModePriceText`, `getOppositeModePriceText`.
- `39352` module **481565** exports `isValidBaseValue` and `resolveBaseValue`.
- `22240` module **776708** contains the price-scale engine (`Sl` defaults,
  `startScale`/`scaleTo`, `_recalculatePriceRangeImpl`, `tickSpan`,
  `_alignLabels`, `setMode`). Module **909517** contains the series
  `priceRange` flat expansion at offset 1,201,817.

### 1.5 Screenshots

All 20 SHA-256 values in the dossier’s screenshot table match the files on
disk; 25 PNGs in `t02-live/` were checked. Examples: `live-initial.png`
`775de47c…`, `axis-hover.png` `23617871…`, `axis-percent.png` `a518037d…`,
`percent-base2.png` `e595fafc…`, `pct-before-drag.png` `0eeeeb23…`,
`pct-after-drag.png` `5eef18a6…`, `price-drag.png` `a3a7ce6e…`,
`price-dblclick.png` `2ec7d6bc…`, `td-zoomed.png` `2ce05f91…`,
`td-dblclick.png` `794dba09…`, `reload-before.png` `70f4a48f…`,
`reload-after.png` `6c696136…`. This is the strongest part of the dossier:
the observation set is real and pinned.

---

## 2. Live measurement reproduction

A fresh controlled Chromium session on 2026-10-24 (09:38–09:43 UTC,
1440×900, DPR 1, en-US, UTC, AAPL 1D) reproduced these claims:

| Claim | Fresh result |
| --- | --- |
| A/L appear on axis hover, 20×22 at x=1036/1060, y=807 | `[{aria:"Toggle auto scale",x:1036,y:807,w:20,h:22},{aria:"Toggle log scale",x:1060,y:807,w:20,h:22}]` |
| Price-axis drag disables auto; double-click restores it | A background `rgba(0,0,0,0)` after drag; `rgb(26,26,26)` after double-click (same as raw `drag.json`) |
| Percent-axis drag is a scale no-op | A stays active, cursor `default`; only hover chrome changed. Candle pixels and interior labels are identical; the diff is confined to the top/bottom axis rows where the USD selector and A/L buttons appear. No scale/range change. |
| Percent base changes while panning | `+40.23%` before pan, `+27.77%` after panning into history (fresh screenshots); raw evidence also shows `+26.57%` in `scale-left.png` |
| Time-axis drag zooms out; double-click resets | ~14 months after a +200 px drag, ~8 months after double-click (fresh); raw `td-zoomed`/`td-dblclick` agree |
| Reload of unsaved public chart resets log+manual | Raw `reload.json`: before L active/A transparent; after A active/L transparent; screenshots agree |

The percent-drag screenshots are **not byte-identical**, but the difference is
hover chrome (USD dropdown top, A/L buttons bottom) covering edge labels, not a
range change. The dossier’s “unchanged” conclusion is correct at the scale
level; it should say “scale unchanged; hover chrome covers the edge labels” to
avoid a false impression.

The layout measurements in §2.3 are exact against `rects.json`: chart
container 1034×819 at (56,42); pane 970×791; right axis 64×791 at x=1026; time
axis 970×28 at y=833; right corner 64×28.

---

## 3. Claims confirmed

- Percent/indexed/log transforms and inverses in module 42890 are exact:
  `toPercent = 100(p−b)/(b||1)` with negation for `b<0`;
  `fromPercent = (L/100)b+b`; `toIndexedTo100 = 100(p−b)/b+100`;
  `fromIndexedTo100 = ((L−100)/100)b+b`; log uses
  `{logicalOffset:4, coordOffset:1e-4}` and the `1e305`/`1e-25`/`1e-15`
  guards. The simplifications to `100(p−b)/|b|`, `b+(|b|/100)L`,
  `100p/|b|`, `(|b|/100)L` are algebraically correct.
- Autoscale at 480537 merges per-source visible ranges, converts each source
  with its own first value for percent/indexed, skips invalid bases, uses
  `-0.5..0.5` only when no prior range exists, and expands a flat merged range
  by ±0.5 logical. Series flat range expands by `5/pricescale` at 1,201,817.
- Margins are fractions of pane height; defaults are 10% top / 8% bottom
  (`23411:29639`); `setMargins` rejects outside 0..30; per-source pixel extras
  are scaled so their sum ≤ 70% of free height (`480148`); `internalHeight =
  min(height, max(2, height−topPixel−bottomPixel))`; the coordinate map is
  `bottomPixel + (internalHeight−1)·t`, then `inverted ? y : height−1−y`.
- Price ticks use `ceil(2.5·fontSize)` (30 px at font 12), six divisor
  sequences, smallest candidate above the desired step, skip marks closer than
  `tickMarkHeight`, and re-run `tickSpan` after each log mark. Live normal
  labels 245…360 step 5 (~32 px) and the irregular log sequence 246…355 agree.
- Time scale: min spacing 0.5, max width or width/2, min visible bars 1/2,
  default spacing 6 (Vol Footprint 82), default right offset 10, percentage
  right offset 5% with `usePercentageRightOffset=false`,
  `lockVisibleTimeRangeOnResize=false`, `rightBarStaysOnScroll=true`,
  `preserveBarSpacing=false`. The x map and inverse match the uniform-weight
  formula; `coordinateToFloatIndex` rounds to 1e-6.
- Wheel zoom is `old·(1+delta/10)`; time-axis drag is
  `startSpacing·(width−x)/(width−startX)` with the right edge anchored; drag
  right zooms out; pan clamps preserve `minVisibleBarCount`; `zoomToBarsRange`
  uses the weighted span and no fixed 500-bar gutter.
- Price-axis double-click restores auto; time-axis double-click resets spacing
  and right offset. A/L are per axis and hover-revealed; the context menu and
  Labels submenu text match the live menu; lock ratio 0.9826 is visible;
  session-break defaults (`#4985e7`, dotted, width 1, hidden, disabled on
  D/W/M) are exact; invert flips the axis, series, and volume band.
- Last-price chip masks the nearest axis label: the 40.00% label is absent
  under the +40.23% chip. Percent base changes while panning; `b` is the main
  source’s first value (with a rightward search when invalid; see §4).

---

## 4. Claims rejected or weakened

### 4.1 P0 — artifact identity

Reject the §2.1 table as written:

1. **22240 bytes** are 1,361,192, not 1,361,142.
2. **39352 SHA-256** is `ec7ab16c…`, not `8c4d2fdc…`; the cited hash belongs to
   `js/59105…`. The formulas are still in 39352 at module 42890, so this is an
   identity-citation error, not a formula error.
3. **78312 bytes** are 179,319, not 179,317.
4. The root digest `ba1ba1…` is not reproducible in this review; qualify it as
   capture-time or replace it with the current `598ae20e…`.

The first two are material under the board’s evidence rules. Do not mark the
dossier PASS until §2.1 is corrected.

### 4.2 P0 — mode conversion with a manual range

The claim “Switching modes preserves the visible price range where conversion
is possible” is too broad. `setMode` (454530) converts **from** percent/indexed
when leaving those modes, and converts both ways for log. But
`_setPercentageValueWithDependentProperties(e)` (479192) and the indexed
equivalent force `autoScale=true`, clear log/lock/indexed, and invalidate the
range when entering percent/indexed. A manual price range is therefore
**discarded** on normal→percent and normal→indexed; it is not converted.
Entering log converts the range; leaving log converts back or enables auto if
the log range is not finite.

This matters for the dossier’s reset table (§5.3) and the gap-map requirement
“preserve/convert range on mode change.” Either match reference (force autoscale on
entering percent/indexed) or record an intentional Atlas departure. Add a test
for manual range → percent/indexed → normal.

### 4.3 P0 — zero in log

The behavior model and test matrix disagree with the design invariant:

- §3.11 correctly says zero maps to 0 logical; `toLog(0)=0`.
- S09 says “sign-preserving, finite; no `1e-9` clamp,” which matches reference.
- §5.2 invariant 8 says “zero/NaN are skipped from autoscale and reported.”

reference’s autoscale includes `toLog(0)=0` in the source range; it does not skip a
zero price. Pick one policy and apply it to the model, the gap map, and S09:
implement reference’s `toLog(0)=0`, or document an Atlas-only skip and change the
claim/test. This is a real semantic contradiction, not a line offset.

### 4.4 P0/P1 — last-price chip

The claim “the chip is pinned to the pane edge when the last price is outside
the viewport” is **not supported** by `percent-base2.png`. The pane top is
y=42; the 30.00% label is at ~y=65; the +27.77% chip is at ~y=103, i.e. inside
the visible 30% top, not at the edge. The screenshot also shows a second
colored chip at +11.06% (~y=389) and a dark +4.87% crosshair chip (~y=502).
The dossier models one chip and does not explain the second chip.

The artifact supports a multi-line last-value view: `seriesLastValueMode =
LastPriceAndPercentageValue` produces a second line (opposite-mode text), and
`countdownText` produces a third line (1131173). The Atlas gap row already
notes the missing countdown and “last bar visible” distinction, but the
behavior model and `ScaleView` have no multi-line/offscreen chip contract.
Remove the unsupported pinning claim or add a probe that puts the last price
outside the visible price range; define the second/last-visible-bar chip and
its label-collision reservation.

### 4.5 P1 — percent-base wording

`firstValue()` (1196347) does not simply return the first visible price; it
calls `resolveBaseValue` (module 481565), which searches right for the first
finite non-zero value. The autoscale guard then skips the source only if no
valid base exists. `toPercent` itself uses `(b||1)`, but invalid bases are
normally prevented upstream. The dossier’s §3.1 “first visible value” and §3.3
“skip sources with invalid base” should be reconciled to: “first valid value
at or to the right of the first visible bar; if none, the source is invalid.”
The design invariant 3 already states the right rule; the behavior model
should match it.

### 4.6 P1 — reload/invert and chrome claims

- `reload-before.png`/`reload-after.png` prove log + manual range reset. They
  do **not** prove inverted state reset; the dossier’s “mode, manual range, and
  inverted state reset” should drop invert or add a probe.
- `scale-left.png` confirms the left gutter, left chip, and shifted chart
  origin. It does not clearly show the left toolbar moving; the vertical
  toolbar remains at x≈27. Weaken “toolbar moved” to “chart origin/chrome
  shifted.”
- “Multiple scales on the same side are separate axis widgets and do not
  overprint” is inferred from the artifact’s per-axis widget creation, not
  observed live. Keep it as inferred.
- “No fixed epsilon” for tiny log prices is imprecise: `toLog` has a `1e-25`
  cutoff and `fromLog` a `1e-15` cutoff. Say “tiny explicit cutoffs, not a
  clamp.”
- The `alignLabels` toggle’s live effect remains unverified (the dossier
  admits this); the artifact algorithm is real.

### 4.7 P2 — gap-map wording

- `timeTicks` bounds are `x >= 0 && x <= scale.plotWidth`, not `x > plotWidth`.
  The direction of the defect (ignores a left gutter) is right; the quoted
  condition is not.
- The last-price gap row overstates the work: current Atlas already uses
  `chipW = max(46, axisW−10)` with a 5 px inset, `chipH=18`, clamps `y` to the
  pane, and hides when there is no last bar. The real gaps are countdown,
  multi-line/opposite-mode text, last-visible-bar distinction, and
  offscreen/second-chip policy—not basic width/inset.
- “Study `percent` is relabeled linear” is not inherently wrong: for a
  percent-valued study, linear transform + percent format is the correct
  split. The actual gap is that the scale state does not distinguish a
  percent **transform** from a percent **format**, and the mode is rewritten
  every layout pass.

---

## 5. Atlas code spot-check (`c04a8e9` / current HEAD)

| Row | Checked at | Result |
| --- | --- | --- |
| `PriceScale.project` / `unproject` | `core/scale.ts:47`, `:56` | ✓ log clamps `max(price,1e-9)`; percent falls back to the price when base is null (all values 0); no indexed |
| `setPriceRangeWithMargins` | `core/scale.ts:74` | ✓ margins are % of price range; default 20/20; clamp 0..100; flat `max(2%·abs(lo),0.5)` |
| `PriceScale.label` / `decimalsForSpan` | `core/scale.ts:125`; `core/utils.ts:33` | ✓ precision from visible **price span** (<0.5→4, <1000→2, ≥1000→0), not `priceFormat` |
| `PriceScale.ticks` / renderer target | `core/scale.ts:133`; `render/renderer.ts:558` | ✓ target count `max(3,floor(pane.height/48))`; `niceTicks` 1/2/2.5/5/10; no label-height collision or bold |
| `TimeScale` constants | `core/scale.ts:159` | ✓ `marginRight=5`, `limitLeft/Right=500`, `scrollToLatest` spacing from visible bars, no percentage offset |
| `TimeScale.zoomAt` | `core/scale.ts:223` | ✓ rounds anchor to nearest bar; no fractional anchor |
| `TimeScale.scrollToLatest` | `core/scale.ts:235` | ✓ spacing `plotWidth/visibleBars`; margin 5 |
| `timeTicks` | `core/scale.ts:537` | ✓ fixed 96 px gap; bounds use `0..plotWidth` (ignores `plotLeft`); fallback ignores left margin. Doc’s `x > plotWidth` wording is wrong; behavior direction right |
| `_updateScales` | `chart.ts:2001` (manual branch `:2068`; doc says 2064) | ✓ base `bars[round(firstBar)]?.c ?? 1`; ±1 overscan; early return leaves stale scale; `labelMode` overwritten each frame |
| `_updatePaneScales` | `chart.ts:1954` | ✓ main scale only `side==="right" && mode==="price"`; study percent becomes linear+percent label; log wins; mode rewritten each pass |
| `_persistPaneScale` / `_manualRange` | `chart.ts:2383`; `:642` (doc says 491) | ✓ writes projected `scale.min/max`; `_manualRange` is a second copy and is raw in `_panPriceByPixels`, projected in the fallback path. Line ref stale by baseline; behavior matches |
| A/L controls | `chart.ts:1617`, `:1638`, `:1662` | ✓ one A/L per pane, primary right scale only; log boolean; main L changes global `scaleMode` |
| `setScaleMode` | `chart.ts:4025` | ✓ clears `_manualRange`, clears live manual, resets main pane range; only linear/log/percent |
| `_updateAxisDrag` | `chart.ts:3035` | ✓ price uses `exp(Δy·0.006)` around center; time uses `exp(Δx·0.006)` + `zoomAt` at cursor. Time direction is inverted vs reference (drag right zooms in) |
| `_handleDoubleClick` | `chart.ts:2802` | ✓ price-axis hit resets/auto; time-axis hit ignored |
| `_handleWheel` | `chart.ts:2755` | ✓ axis wheel `exp(−Δy·0.0015)`; plot wheel 10% steps via `classifyWheel` |
| `fitContent` | `chart.ts:4326` | ✓ includes `marginLeft+marginRight` (5+5); clears manual range |
| `resize` | `chart.ts:1879` | ✓ `dpr=min(2,devicePixelRatio)`; CSS size floored; hairlines snapped in CSS space |
| `setSymbol` / `setTimeframe` / `setChartType` | `chart.ts:4262`, `:4280`, `:3963` | ✓ clears `_manualRange` and live manual, leaves pane-layout min/max intact |
| `importState` / `resetSettings` | `chart.ts:936`, `:4232` | ✓ `_manualRange` cleared; pane ranges can survive; import accepts pane ranges for a different symbol |
| `computePaneLayout` | `render/renderer.ts:293` | ✓ fixed 64/56 px gutter; same-side scales share/overprint; min 64 |
| `drawGrid` price labels | `render/renderer.ts:491`, loop ~`:592` (doc says 585) | ✓ x offset 8; skip within 12 px of last chip for main right only; no alignLabels/edge clamp/bold |
| `drawOverlay` last price | `render/renderer.ts:1330` (doc says 1323) | ✓ `chipW=max(46,axisW−10)`, `chipH=18`, `y=clamp(...)`, hidden when no last bar; no countdown/last-visible distinction. Doc’s required “full gutter minus 5 px” is already approximately satisfied; the real gaps are multi-line/countdown/offscreen |
| `types.ts:19 PriceScaleMode` | `core/types.ts:19` | ✓ `"linear" \| "log" \| "percent"`; no `indexed100` |
| `SymbolInfo` | `core/types.ts:69` | ✓ no `priceFormat`/`pricescale`/`minmov` |
| Settings/persistence | `core/chart-settings.ts:77`, `:730`; `core/pane-layout.ts:14`; `core/document.ts:21` | ✓ lock flag disabled; margins clamp 0..100; pane range is “projected scale units”; document has no viewport |
| Menu/demo | `core/menu.ts:131`; `demo/ui/pane-chrome.js:94` | ✓ only “Auto scale price”; A/L always visible, primary only; `Alt+L` is `drawing.lock` |

The Atlas behavior rows are accurate. The line-ref errata are
`_manualRange:642` (doc 491), `drawOverlay:1330` (doc 1323), manual branch
`:2068` (doc 2064), and the approximate `drawGrid` 585; these are not semantic
failures under the clarification.

---

## 6. Design/migration assessment

### 6.1 One raw manual range

**Yes, in the proposed model.** `PriceScaleState.manualRange` is raw price
units, `ScaleView.logicalRange` is derived on demand, and the reset table
covers the writers. This is the right correction to the current two-copy state
(`_manualRange` plus pane `min/max`, with raw/projected mixing). The migration
must be mode-aware: existing pane values are projected, so converting them to
raw requires the persisted mode and log formula; a plain copy is wrong.

### 6.2 One percent-base rule and transform/format split

**Mostly yes.** The design has one base rule (first visible index, search
right, invalid if none) and separates `mode` from `format`; drawdown is normal
transform + percent format, which is correct. Fix the behavior-model wording
(§3.1/§3.3) to match the design and accommodate `resolveBaseValue`. The
`PriceFormat` interface is a good contract; keep `kind:"price"|"percent"|"volume"`
and treat indexed as a plain-number formatter.

### 6.3 A/L and scale state

**Direction correct, state incomplete.** The model has one A/L state per scale,
full mode, left/right, margins, lock, align, invert—good. It omits reference’s
`scaleSeriesOnly`, `autoScaleDisabled`, and percentage/log-disabled capability
flags, and does not state that lock/PnF force autoScale off and disable
percent/indexed/log. Add these or explicitly declare them out of scope; the
gap map’s “per-scale A/L” cannot be implemented faithfully without them.

### 6.4 Time scale

**Good.** `rightOffset` default 10, spacing 6, viewport-relative clamp,
`fitContent` without the 5+5 fixed gutter, and persisted spacing/rightOffset
are the right targets. Migrate the current `firstBar`/`limitLeft=500` model
carefully: `rightOffset` is derived from length and `firstBar`; do not persist
both.

### 6.5 T02/T03 ownership

**Conflict risk, needs an explicit boundary.** T02 owns the scale/label/chip
state and label layout; T03 owns render targets, layer splitting, and paint.
Both plans edit `renderer.ts` `drawGrid`/`drawOverlay` and `chart.ts` frame
paths. T02 Step 4 (ticks, alignLabels, gutters, chip, session separators,
time-label measurement) overlaps T03’s render-source registry and
`drawOverlay`/`drawGrid` split. Per the execution board, T02 lands first and
T03 rebases, but the dossier should say so and confine T02’s renderer edits to
pure helpers (tick selection, label layout, chip geometry) that T03 can move
into axis sources. Otherwise two tracks will rewrite the same painters.

### 6.6 T00.1

No semantic drift. `core/scale.ts` is unchanged `0392189..c04a8e9`;
`renderer.ts` adds only `LayerStack.destroy()`; `chart.ts` adds host lifecycle
and public-API payload fields. T02 may rebase line refs at `c04a8e9`/current
HEAD without re-reading the scale model.

---

## 7. Required fixes before implementation

> **Status: applied and verified in §0.1.** The P0 items below are the
> pre-correction list; the P1/P2 documentation items remain non-blocking for
> Step 1. Use §0.2 for the final step gates.

### P0 — evidence and semantics

1. **Correct §2.1:** 22240→1,361,192; 39352→`ec7ab16c…` (and note 59105 is a
   different bundle); 78312→179,319. Qualify or replace the `ba1ba1…` root
   digest. Re-run `stat`/`shasum` and state that the 39352 formulas are at
   module 42890 in the corrected bundle.
2. **Scope mode conversion:** state that entering percent/indexed forces
   autoscale and discards a manual range; only leaving percent/indexed and
   log↔normal convert. Update §3.1, §3.6, §4.2, §5.3, S25, and add a
   normal→percent/indexed manual-range test.
3. **Resolve the zero-log policy:** align §3.11, S09, and invariant 8. Either
   implement reference’s `toLog(0)=0` (recommended) or document an Atlas-only skip;
   do not claim both.
4. **Fix the last-price chip model:** remove or prove “pinned to the pane
   edge”; model the second/last-visible-bar chip, multi-line opposite-mode
   text, countdown, and offscreen placement. Update §3.9, §4.3, S31/S32.
5. **Add the compare/drawdown percent interaction** to the gap map and tests.
   `buildCompareOverlay` maps a compare series into the primary price domain
   using `primaryBase`; when the primary is drawdown, `primaryBase` is a
   percent value near zero. The dossier must state how compare normalization
   is projected on a normal/percent/drawdown scale and test it.

### P1 — design completeness

6. Align the percent-base wording with `resolveBaseValue` (search right) and
   add tests for first-visible zero, all-invalid, and negative base.
7. Add `scaleSeriesOnly`, `autoScaleDisabled`, percentage/log capability flags
   and lock/PnF restrictions to `PriceScaleState`, or explicitly scope them
   out. Define migration from `labelMode` and the global `scaleMode`.
8. Add the T02/T03 ownership boundary in §6/§5: T02 owns scale/label/chip state
   and label layout; T03 owns render targets/paint. Confine T02’s
   `renderer.ts` edits; rebase line refs at `c04a8e9`.
9. Complete the §2.5 ledger for the §3.2/3.5/3.8 formulas (mapping, label
   padding, divisor sequences/bold, time map/mark gap, chip geometry) or mark
   those sections as artifact appendices with offsets. The dossier’s own
   checklist requires an evidence row for every accepted behavior.

### P2 — errata

10. Fix line refs: `_manualRange:642` (not 491), `drawOverlay:1330` (not
    1323), manual branch `:2068` (not 2064), and the `timeTicks`
    `x <= plotWidth` wording.
11. Weaken “toolbar moved” in `scale-left.png`; mark “multiple scales do not
    overprint” as inferred; drop “inverted state resets on reload” unless
    probed; replace “no fixed epsilon” with the explicit `1e-25`/`1e-15`
    cutoffs.
12. Clarify that the percent-drag screenshots differ only by hover chrome; the
    scale is unchanged.

---

## 8. Residual unknowns: accepted or rejected

| Unknown | Decision | Reason |
| --- | --- | --- |
| Exact live margins (10/8 default vs measured asymmetry) | **Accepted** | Artifact defaults and 70% clamp are exact; volume/source extras can explain the live gap. A fixture with volume hidden would close it. |
| Negative-base live presentation | **Accepted** | Formulas are exact; no negative-price symbol was exercised. |
| `alignLabels` toggle effect | **Accepted** | Artifact algorithm is exact; live toggle did not visibly move main-axis labels. |
| Lock gesture semantics (drag while locked) | **Accepted** | Ratio formula and disabled modes are exact; the drag policy is unresolved and must be documented as Atlas behavior. |
| Session breaks intraday | **Accepted** | Defaults and D/W/M disable are exact; no 5m capture. |
| DPR > 1 | **Accepted** | Artifact hpr/vpr behavior is exact; T03 owns the render path; T02 needs axis goldens. |
| Public page volatility | **Accepted** | Pinned screenshots/hashes; not a stable future oracle. |
| REA partial coverage | **Accepted** | 22240/39352 semantic graphs truncate; formulas were read from bytes and module 42890 was independently confirmed. |
| Root digest `ba1ba1…` | **Qualified** | Treat as capture-time or replace with `598ae20e…`; not a behavior blocker. |
| Multiple scales same side do not overprint | **Accepted as inferred** | Per-axis widgets exist in the artifact; no live two-scale capture. |
| Last-chip offscreen pinning | **Rejected as unproven** | `percent-base2.png` shows the chip inside the 30% top; add a probe or remove. |
| Manual-range mode conversion | **Rejected as stated** | Entering percent/indexed forces autoscale; update the claim and add a test. |

---

## 9. May T02 proceed to implementation?

> **Final status: see §0.2.** **Step 1 is READY. Step 2 is unblocked by this
> PASS. Step 4 is BLOCKED on the chip probe and the T02/T03 boundary sign-off.**
> The sequencing below is retained as the pre-correction plan.

**Yes for Step 1; gated for Steps 2 and 4.** The core scale model, transforms,
autoscale, tick logic, time mapping, and gesture semantics are supported by
reproducible artifact and live evidence. T00.1 did not change them. No new
reference platform capture is required for the core; a small fixture/probe for the
offscreen/secondary chip and the Step 2 mode-conversion tests close the
remaining live gaps.

Recommended sequencing:

1. Fix §2.1 identities and the P0 semantic claims (one documentation pass).
2. Start **Step 1** (pure scale model, transforms, formats, tests) immediately
   after that pass; it is independent of T03 and safe under T00.1.
3. Hold **Step 2** (autoscale/range ownership) until the mode-conversion policy
   and zero-log decision are written into §5.
4. Hold **Step 4** (ticks/labels/gutters/chip) until the chip model and the
   T02/T03 ownership boundary are agreed; otherwise T02 and T03 will collide in
   `renderer.ts`.
5. Re-run this gate after the documentation pass; no new analysis round is
   needed unless the mode-conversion or zero-log decisions change the model.

**Clean-room:** this review read target bytes and observed target behavior; it
did not copy target code, assets, screenshots, or wording into Atlas. The
review contains only behavior descriptions and short constants. No source,
test, config, app, or analysis document was modified; this review is the only
durable write.
