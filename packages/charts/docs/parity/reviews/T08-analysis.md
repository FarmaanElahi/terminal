# T08 — Analysis Gate A Review

**Verdict:** **CONDITIONAL PASS (final)** — all P0/P1 correction-round items are
verified; four non-blocking clarifications remain, recorded in “Final Gate A
re-check” below.
**Prior verdict:** **FAIL as written** (first round); superseded by the
correction round.
**Track:** T08 — Drawings, geometry, source, tools, UI
**Artifact reviewed:** `packages/charts/docs/parity/T08-drawings.md`
**Artifact SHA-256:** `1b4de5a34c9e98554fbb1ddcd56bc1e354ac2f9351a4d19aee80380887fb16db`
(corrected revision; first-round review hash `2c4216c0ee27c0a6af664a8600c8453cdf7779077a182a15da2c826c3a2f98ba`)
**Baseline:** `039218970ff4a959203dd70b1c4edfade78d4904` (`0392189`)
**Execution board:** `packages/charts/docs/19-reference-platform-parity-execution.md` (`41320c5df45138cf051fe0497518ec9a2cdd55068306066d6fb93d255b057c36`)
**Baseline evidence doc:** `packages/charts/docs/parity/evidence/reference-platform-baseline.md` (`fa66803476b052ed8bab7c230940f8870e48907a0fe8e15c12d3dfbaaa0532aa`)
**Reviewer:** independent verifier, fresh context
**Date:** 2026-10-24
**Review mode:** initial review + correction-round re-check. No source, test,
config, app, analysis, or execution-board edits. The only durable write is this
review. Temporary live probes and JSON live under git-ignored
`.parity-evidence/reference-platform/2026-10-24-live/`.

> **Workspace integrity note.** While this review ran, another process modified the
> working tree (`packages/charts/src/chart.ts`, `renderer.ts`, `browser.ts`,
> `demo/ui/ui.js`, `demo/ui/workspace.js`, `docs/11-public-api.md`, and new
> `tests/**` files). Those changes are not part of the analysis artifact and were
> not made by this review. Every Atlas citation below was re-read from the
> committed baseline with `git show 0392189:<path>`, not from the moving
> worktree. The current worktree is no longer the baseline; the implementer must
> rebase before Gate B. This is also a process discrepancy: the execution board
> says implementation starts only after Gate A passes, yet T08-adjacent
> implementation changes are already present.

---

## Final Gate A re-check — 2026-10-24 correction round

**Final verdict: CONDITIONAL PASS.** The corrected dossier applies the P0-1
through P0-9 and P1-1 through P1-6 corrections from the first-round review. The
core static geometry/ownership model and the Atlas gap map are supported. T08
may proceed to implementation for the authorized scope below; the live-only
items remain explicitly blocked. No new reference platform capture is required for the
static corrections, and no new REA run was required because the corrections are
textual applications of the already-pinned evidence.

**Corrected artifact:** `packages/charts/docs/parity/T08-drawings.md`
**Corrected SHA-256:** `1b4de5a34c9e98554fbb1ddcd56bc1e354ac2f9351a4d19aee80380887fb16db`
**First-round review:** `2c4216c0ee27c0a6af664a8600c8453cdf7779077a182a15da2c826c3a2f98ba` (FAIL as written)

**Re-check basis.** No new REA run was required; the retained IDs from §2.3
still apply. The correction round re-ran the focused checks that the changed
claims depend on:

- A Python parse of the §2.3 table plus `hashlib.sha256`/`os.path.getsize` over
  every `tools/*.js`: **16/16** rows match byte count and hash.
- A read of `network3.json`: exactly **11** line-tool responses, identical to
  the 11-source REA `source_paths`.
- Focused byte-offset reads in `22240` (`areAnchorsVisible`, the ellipse
  `createLineAnchor` points array, `newLineToolZOrder`/module `978344`),
  `98550` (generic line, polyline, and channel hit tests), `10092`/`97858`
  (`canHasAlert` hierarchy), and the arc/ellipse `migrateVersion` blocks.
- The retained REA IDs (baseline `ev_e8aa27ac…`/view `ev_b48b…`; 11-source
  `ev_bab19bf0…`/view `ev_d5ef1d…`; 13-source rerun `ev_9200244839…`; focused
  `22240` `ev_35fb2236…`; focused `98550` `ev_ce3e57ec…`) are unchanged and
  still match the pinned statistics.

### Corrections verified

| Prior correction | Updated artifact | Status |
| --- | --- | --- |
| **P0-1** alert matrix is per-tool | §3.2 table/notes; §3.11 matrix; §5.3 alert design; §6.1/§6.2 alert tests; Phase 7 | **Verified.** Trendline, hline, vline, channel: alertable. Rectangle: only with the `alerts` feature flag (zone alert). Crossline: not alertable. Ellipse, triangle, arc, polyline, text, callout: non-alertable in the analyzed build. Ray/arrow: unverified, inherited from the uncaptured `LineToolTrendLine` base. Phase 7 is explicitly scoped to the confirmed set. The underlying class hierarchy still matches: base `DataSource.canHasAlert(){return!1}`; `LineDataSource` has no override; no “Yes” override in the ellipse/triangle/arc/polyline/text/callout chunks. |
| **P0-2** ellipse handles | §2.2; §3.2 row/note; §3.6; §4.2 `_selectedHandleAt`; §5.1 handle roles; §6.1/§6.3; Phase 4 | **Verified.** “3 source points, 4 interactive handles: p0, p1, radius p2, opposite-radius p3.” The opposite-radius handle is in the role model, the handle-role test, the hover/selected goldens, and the Phase 4 task list. Radius/opposite-radius resize cursors are required; see the non-blocking cursor-mapping note below. |
| **P0-3** handle visibility | §2.2; §3.4; §3.6; §6.4 | **Verified.** Handles are visible when hovered or selected, not locked, in edit mode; “selection alone is not required.” A hover-only assertion and golden states were added. |
| **P0-4** z-order numeric | §2.2; §3.8; §4.1; §5.3; §6.1/§6.5; Phase 3 | **Verified.** Numeric `zorder`, 10,000-block allocation, 0.001 fractional steps, normalize on load. The contract keeps `zOrder: number`; tests include a fractional value and reload normalization. |
| **P0-5** per-renderer hit bands | §3.5 table/text; §6.1 hit matrix | **Verified.** Generic line/vertical `tolerance + lineWidth/2`; polyline `max(tolerance, ceil(lineWidth/2))`; channel `tolerance` only; ellipse/arc `curve`. The blanket “max” and “about twice as loose” claims are gone; the text now says ≈1.5× for a 2 px generic line and ≈2× where the width term is omitted. |
| **P0-6** v1→v2 migration scope | §3.12; §6.1 persistence migration; Phase 3 | **Verified.** Current-version restore/API validation is separated from legacy migration. Arc/ellipse v1 2-point states are explicitly described as rewritten to 3 points with a synthesized radius/bulge point; the v3 plan requires explicit migration records and no silent parse-time reinterpretation. |
| **P0-7** artifact-status table | §2.3 16-file table and provenance notes | **Verified.** All 16 tool files are pinned by byte count and SHA-256; the table records `network3` capture and 11-source REA status per file. The 11 captured files are exactly the 11 analyzed sources; `37225`, circle, comment, horizontal-ray, and trend-angle are outside both. Ray/arrow counts and alert capability are marked inherited/unverified. All 16 hashes and sizes were independently recomputed and match. |
| **P0-8** live-only claims moved to §9 | §9; Phase 0 live-gate checklist | **Verified.** Hover/selected visuals, settings, object-tree order, lock/hide restore, group pivot/scale, polyline settings-tab absence, ray/arrow alerts, magnet, 45° snap, style coalescing, study-pane assignment, and study/drawing z-order interleaving carry explicit `Live gate`/`Blocked`/`Unverified`/`Accepted static` statuses. Phase 0 maps the principal live probes to the test/golden they unlock. |
| **P0-9** HitTarget precedence | §2.2; §3.4 | **Verified.** Precedence is the highest-priority numeric `HitTarget` enum, not the last-painted renderer; enum values are stated. |
| **P1-1** nested-group flag | §2.2; §3.8 | **Verified.** `nestedDrawingsGroupsEnabled` is named; nesting is feature-gated and the default state is explicitly not captured. |
| **P1-2** rectangle hotkey attribution | §2.2 | **Verified.** Rectangle `⌥⇧R` is attributed to the geometric-shapes menu, not the Trend tools menu. |
| **P1-3** `97858` byte count | §2.3 | **Verified.** 85,332 bytes; hash `a85a6422…` matches the file and `network.json`. |
| **P1-4** `drawings.test.ts` row | §4.2 | **Verified.** The row now says the test round-trips `paneId`/`zOrder`/`groupId`/`owner` without proving authority, inherits the 2-point ellipse from `DRAWING_TOOL_DEFS`, does not assert quadratic arc construction, and has no transaction tests. |
| **P1-5** awaited `createShape` rejection | §2.4 | **Verified.** The dossier cites the awaited `Error: Cannot create "trend_line" shape` and explains that the earlier `getShapeById` error was downstream of the rejected promise. |
| **P1-6** ray/arrow derived | §2.2; §2.3; §3.2; §3.11; §9 | **Verified.** Ray/arrow anchors and alert capability are marked inherited/unverified, not observed. |
| **Scoped disposition** | §10; §7 Phase 0/7 | **Verified.** §10 explicitly authorizes phases 1–3 and the statically confirmed geometry/ownership work, and blocks Phase 4 UI parity, Phase 5 exact interaction parity, and Phase 7 alerts outside the confirmed set, conditioned on a live capture or a recorded product decision. |

### Non-blocking clarifications still open

No P0/P1 correction is unsupported: the alert matrix, ellipse handles, handle
visibility, numeric z-order, per-renderer hit bands, migration scope, artifact
table, live-gate statuses, HitTarget precedence, and all six P1 fixes match the
pinned artifacts. The remaining items are wording/precision issues, not missing
evidence:

1. **Channel §3.6 “virtual price-offset point.”** The row correctly says
   “6: base endpoints, far endpoints, base midpoint, far midpoint” but then adds
   “(plus a virtual price-offset point).” The analyzed channel `getPoint(3/4/5)`
   returns the far endpoint, far midpoint, and base midpoint; the price offset is
   a property, not a seventh handle. Change the parenthetical to “price-offset
   property (not a handle)” or remove it. This does not change the authorized
   6-handle geometry.
2. **Phase 4 exit vs blocked UI goldens.** §6.3’s golden matrix includes
   hover-only and selected states, while Phase 4’s exit says “per-tool goldens
   and hit probes for all 14 tools” and §10 blocks Phase 4 hover/selection/
   settings/lock-hide UI parity. Clarify that Phase 4’s authorized exit covers
   geometry/committed/hit goldens; hover/selected/settings/lock-hide goldens are
   deferred to the live-gated phase. This is a scope-wording issue, not a model
   error.
3. **§2.4 blanket live-capture sentence.** “A logged-in capture must be added
   before the evidence gate can pass” now conflicts with the scoped conditional
   pass. Change it to “before the full parity/live-only gate can pass” (or
   “before the live-only items can be implemented”). §10 already states the
   correct scoped rule.
4. **Ellipse opposite-radius cursor mapping.** The role is present at the
   behavior level (“radius/opposite-radius resize,” “their resize cursors”), but
   the exact `PaneCursorType` outcomes from `anchorResizeCursorType(l, g)` are
   not enumerated. This is a precision clarification, not a missing
   handle/cursor requirement.

### Authorized scope

- **Phase 1** contracts: `DrawingGeometry`/`DrawingSource`, per-tool spec table,
  v3 document shape.
- **Phase 2** geometry unification for the statically confirmed constructions:
  ellipse (3 source points, 4 handles), arc (circular, 3 points), channel
  (3 points/6 handles/7 levels), rectangle (2 points/8 handles), polyline
  (variable/close-fill), and the simple line tools.
- **Phase 3** ownership authority: numeric z-order with 10,000-block/0.001-step
  allocation and normalization, `paneId`/`groupId`/`owner` authority, and
  v1/v2→v3 migration with explicit 2→3 arc/ellipse records.
- **Phase 4 geometry-only** work: per-tool geometry, handle roles, hit probes,
  and committed-state goldens for the confirmed constructions.
- **Phase 7 confirmed-alert subset only:** trendline, hline, vline, channel, and
  rectangle when the `alerts` feature flag is on.

### Blocked scope

- **Phase 4 UI parity:** hover/selected visual states, settings dialog, and
  lock/hide object-tree restore.
- **Phase 5 exact parity:** group transform pivot/scale, marquee, magnet, and
  45° snap math.
- **Phase 7 beyond the confirmed set:** ellipse, triangle, arc, polyline, text,
  callout, and crossline alerts; ray/arrow remain unverified.

**Condition:** each blocked item requires a logged-in live capture or an explicit
product decision recorded in the execution board. Non-alertable tools must remain
non-alertable in the analyzed build.

### Residual unknowns accepted

Hover/selected visual states, settings layout/labels, object-tree visual order,
lock/hide restore UI, exact anchor-handle hit sum, magnet thresholds, exact 45°
snap math, style-coalescing boundaries, study-pane exact clipping, study/drawing
z-order interleaving, the backfill/whitespace behavior, and website-vs-Charting-
Library drift. Group transform pivot/scale, text/callout alerts, ray/arrow
“yes,” integer z-order, 3-handle ellipse, blanket max hit formula, and unscoped
“no silent reinterpretation” remain rejected/blocked.

### Handoff

T08 may proceed to implementation for the authorized scope. The four
non-blocking clarifications should be folded into the implementation notes before
the corresponding phases are coded. The live-only blockers remain as stated; no
new capture is needed to start phases 1–3 and the geometry-only part of Phase 4.

> **Historical note.** §§1–10 below record the initial first-round review and its
> FAIL disposition. The correction-round verdict above supersedes the initial
> dispositions where the artifact changed.

---

## 1. Verdict summary (historical first round)

T08's **core tool model is largely supported** and its **Atlas gap map is
accurate**. The anchor counts, the ellipse/arc/channel/rectangle/polyline
constructions, the mouse/touch tolerance table, the z-order operations, the
group state shape, the pane-ownership model, and the dead-metadata findings all
reproduce against the pinned artifacts and the `0392189` source.

The dossier is nevertheless **FAIL as written**, because three defects are
material to implementation:

1. **The alert matrix is wrong.** The dossier treats `canHasAlert()` as a
   line-tool-wide capability. In the analyzed build it is **per-tool opt-in**.
   `LineToolEllipse`, `LineToolTriangle`, `LineToolArc`, `LineToolPolyline`,
   `LineToolText`, `LineToolCallout`, and `LineToolCircle` do **not** override
   `canHasAlert()` and inherit `false` from the base `DataSource`. The dossier
   marks ellipse, triangle, arc, and polyline as alert-capable ("Yes", or
   "Yes (derived)") and text/callout as merely "Unknown". Phase 7 would build
   alerts for tools that cannot produce alert state.
2. **The ellipse handle count is wrong.** The ellipse has **3 source points but
   4 interactive handles**: p0, p1, the radius point p2, and the derived
   opposite-radius point p3. The dossier says 3 handles. The rectangle,
   channel, and arc handle counts do reproduce.
3. **Several geometry/ordering statements are overgeneralized.** Handles are
   visible on **hover or selection**, not selection only. Z-order is a
   **numeric** value with 10,000-block allocation and 0.001 fractional steps,
   not an integer. Straight-line hit bands are not uniformly
   `max(tolerance, ceil(width/2))`; the generic line renderer uses
   `tolerance + width/2`, polyline uses the `max` form, and the channel uses
   tolerance alone. The "no silent reinterpretation" claim is false for v1
   arc/ellipse migration, which synthesizes a third point.

**Live creation is not needed to confirm the anchor counts or the ellipse/arc/
channel/rectangle/polyline constructions.** It **is** needed to confirm the
live-only subset: group transform pivot/scale, settings layout, hover/selection
visual states, ray/arrow alert capability, text/callout alert capability, and
the object-tree visual-order/restore path. The anonymous paywall is real and was
independently reproduced; no bypass was attempted.

**Disposition:** return to the analyst for a focused P0 correction round. The
static evidence base is sound; no new capture is required to fix the alert
matrix, handle counts, z-order type, hit formulas, migration wording, byte
count, and provenance table. A logged-in capture is still required before the
live-only claims are implemented. After the P0 corrections, a **conditional
PASS** for phases 1–4 geometry/ownership is available, with the live-only items
explicitly blocked.

---

## 2. Evidence re-checked

### 2.1 Commands

```bash
# Artifact hashes and sizes (all files below)
cd /Users/farmaan/Public/Code/terminal-charts
python3 - <<'PY'
import hashlib, os
for p in [...]:
    print(os.path.getsize(p), hashlib.sha256(open(p, 'rb').read()).hexdigest(), p)
PY

# Baseline source claims, not the dirty worktree
git show 0392189:packages/charts/src/core/types.ts
git show 0392189:packages/charts/src/core/drawings.ts
git show 0392189:packages/charts/src/render/renderer.ts
git show 0392189:packages/charts/src/chart.ts
git show 0392189:packages/charts/src/core/document.ts

# Independent live gate (anonymous; no login, no paywall bypass)
cd packages/charts
node /Users/farmaan/Public/Code/terminal-charts/.parity-evidence/reference-platform/2026-10-24-live/verify-live.mjs
node /Users/farmaan/Public/Code/terminal-charts/.parity-evidence/reference-platform/2026-10-24-live/verify-live-api.mjs
```

Raw review outputs:

- `.parity-evidence/reference-platform/2026-10-24-live/verify-live.json`
- `.parity-evidence/reference-platform/2026-10-24-live/verify-live-api.json`
- `.parity-evidence/reference-platform/2026-10-24-live/verify-live.png`
- `.parity-evidence/reference-platform/2026-10-24-live/verify-live.mjs`
- `.parity-evidence/reference-platform/2026-10-24-live/verify-live-api.mjs`

### 2.2 Artifact identity

All cited hashes were recomputed. Every cited SHA-256 matches. The only byte
count that does not match is `97858`, a transcription error in the dossier.

**Baseline bundles (`2026-10-24/js/`)**

| Artifact | Dossier bytes | Recomputed bytes | SHA-256 | Result |
| --- | ---: | ---: | --- | --- |
| `full-toolset.9f5bbf871159992006f1.js` | — | 48,275 | `56ff5eb4fc2f67182fcec24ea43d1728cd2efd5c6caaad87fe8e83e249784bd6` | hash ✓ |
| `drawing-toolbar.814a4cf8e4d25fecc00e.js` | 93K | 94,975 | `ec1b8267a5d89fac0be49940cb2de5077dfc817e510e61d5bb22af8d679569ff` | hash ✓ |
| `drawing-lock-options.97a5025ff5803dd07176.js` | — | 3,979 | `0e01c975b518683bf7ef6b969f478581113838820ed2dafd1482a2d1f8ff04cb` | hash ✓ |
| `line-tools-icons.968f0cc9c384399925db.js` | — | 76,633 | `02f634027e7f038184b0164d6a4b39d01065502371004f0b0446bca3995eb007` | hash ✓ |
| `line-tools-split-adjuster.39dfd9cbfe074564a637.js` | — | 18,731 | `5ba202f7df38ecaf11f6729b656fdedba4fd276574cd4e6f21d788d1280318f4` | hash ✓ |
| `floating-toolbars.abfb9c07627e2279f668.js` | — | 224,868 | `b1e697f3b839e1bfcdcc22c60083c9f5368a1603ac6a2612237efc6f6e530494` | hash ✓ |

**Live bundles (`2026-10-24-live/js/`)**

| Artifact | Dossier bytes | Recomputed bytes | SHA-256 | Result |
| --- | ---: | ---: | --- | --- |
| `22240.69a6062e1d9b14715f04.js` | 1,361,192 | 1,361,192 | `5d998c7add3317cb1426f64f11c12306469eb78b5bdbd5c03f12e1a0f0952318` | hash ✓, bytes ✓ |
| `98550.67192899750491124454.js` | 28,788 | 28,788 | `104c9ea8b7e90c77b5d96c60da5cdb9c4b7b19e9dba74924a42fd85804c20410` | hash ✓, bytes ✓ |
| `59105.a2b87494facb37679f7a.js` | 343,246 | 343,246 | `8c4d2fdcc8338082ee93d9dc61f2f1a77ccc48ce0bae6424c8d7f06a2a38e4e5` | hash ✓, bytes ✓ |
| `10092.70cacd274cf1bfba0c53.js` | 130,907 | 130,907 | `8c3640b9a7c3505441183a3307e0608d53185daa28f634cb28c57b493ded0019` | hash ✓, bytes ✓ |
| `97858.de0dbfc0a641fb184c9f.js` | **18,458** | **85,332** | `a85a6422e208211639d7bba7eff3ba3833b4d3f0c92338a232884f23fdb50baa` | hash ✓, **bytes ✗** |

`network.json` itself records `97858` as 85,332 bytes, so the cited hash and
the capture agree; the dossier's 18,458 is a typo.

**Lazy tool chunks (`2026-10-24-live/tools/`)**

All 13 pinned rows match. The directory actually contains 16 files; the three
unpinned files are `line-tool-comment.51bea5693f3b4b7a33f3.js` (10,290),
`line-tool-horizontal-ray.30d74d62f7e18f142cbb.js` (10,182), and
`line-tool-trend-angle.ce45c871bafcabbcbb4e.js` (9,365).

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| `37225.c9a1fe077e3b633d3b3a.js` | 15,509 | `8cd078a091050e6b3f390e152e74e97191462c0e42c59430255338d6a411c12f` |
| `line-tool-trend-line.ea1c529a421445b852c1.js` | 11,595 | `69856d3400b5d60c51d303d12ab60b5fd214593729c72e5598189e9ad8b62a7c` |
| `line-tool-parallel-channel.04c3e3ffc1bc5b44291c.js` | 23,641 | `96d5a9f663648a0ac1ea5858dafe4fd4eea7b7c9bc923fa36bc8f849c77e22d6` |
| `line-tool-rectangle.e50e06d20504baa526d8.js` | 19,549 | `230c52bc98b17308eb32602a3a856489dd82873adc9943c62ba4d8c6bbf6e3ae` |
| `line-tool-ellipse.c0bb804f4d0b1e9be1d8.js` | 16,172 | `13b5bdd838559353bd93c72eefd9f80a94a23ef8984989ffcfb65b0092fc36f6` |
| `line-tool-triangle.db24d18d9d84ff2e27da.js` | 7,582 | `3860cb219fc8da886590355bfb1f2392df6168409ad814d8b3dd14192e826a56` |
| `line-tool-arc.08728f7e3fb5c0bd1fa3.js` | 12,023 | `30dbfaeb370dbd8d51ad7d3866b34a1951cabf28caade4a1a7ac8c6dff0798a3` |
| `line-tool-poly-line.2ce90cd779b3fe91f558.js` | 9,924 | `5c680cee332c147e48c7c1f91a599f45ad0bb3d79717bf937d99dccaa85c2f13` |
| `line-tool-callout.335da4f997bd97131eb4.js` | 13,497 | `40527df7e41f61d8aaf9a163b4989f9883a1a9f290931094fa3224c608bea7b3` |
| `line-tool-horizontal-line.d1bf724fcbf78bb37a09.js` | 11,624 | `490be8690c9b214e5017b8b580d0cccc054afed36eec99a9ed3dc1967c2c6818` |
| `line-tool-vertical-line.c3665c408343ae1f97e9.js` | 14,761 | `fece37b593d0c11e3d04890c5e14975fc4c0cb232c843dd9a424a7bb2cddfaf8` |
| `line-tool-cross-line.0c3683cdb7d5878c2ea4.js` | 10,057 | `8be081d448e3a3914006f60fb0459af5579ad65ea275820d33998ab5b1602492` |
| `line-tool-circle.07c6f375e6fff6094ab2.js` | 9,371 | `b0a82c3d8e8b306c2c6df6500662d5f3e6e0aa51c4d68bbbf970dab9dd798e9d` |

**Provenance caveat.** `network3.json` contains exactly 11 line-tool responses:
the 11 files analyzed by the focused REA run. `37225` and `line-tool-circle`
are not in that manifest and are not in the 11-source REA run; they were fetched
separately. The dossier's "13 files fetched" and "11 focused sources" are both
true, but the table does not distinguish pinned/captured/analyzed, and the
claims about `37225` and `circle` therefore have weaker provenance than the
other 11. See P0-7.

### 2.3 REA reproducibility

The dossier's retained Evidence IDs exist and their statistics match exactly.

| Analysis | Retained parent | Retained view | Statistics | Re-check |
| --- | --- | --- | --- | --- |
| Baseline 3 bundles | `ev_e8aa27ac959a18bfcb6b0734e827767b0536e0d0d0849dd5cc082ae4705032fb` | `ev_b48b424273e36c53a0882aa47df0dce4407950306420e4c6fa9a39a5916c768b` | 3 sources, 330 modules, 375,019 AST nodes, 3,736 findings | re-read; matches §8 |
| Tool chunks (11) | `ev_bab19bf0b0877a5e5ed06d745023a61810c2345aeac41b0be233a23da506e6dd` | `ev_d5ef1dcd6fc6098517acbc327dbabe757b50da89268298ccb9bb1ef7714386ca` | 11 sources, 59 modules, 42,452 AST nodes, 651 findings | re-read; matches §2.3/§8 |
| Tool chunks (13-file rerun) | `ev_9200244839f471b751df21a094d623e28d9f41290ddc90ca511643e2b5c0e9c3` | `ev_b1144a40a5c3658cf4d798edbd885d3c132d11c575b7b8bbb5073c614f1ef6f2` | 13 sources, 73 modules, 49,305 AST nodes, 784 findings | new run; adds `37225` + circle |
| `22240` focused rerun | `ev_35fb223629280e54ac59321e7d85f304993a784d3654e3cec7e4b96ec9ff2133` | `ev_35a0cbafdde77f1aec778ff01c157e437d3deca6c0db6c03a3ca095d80d6d195` | 1 source, 236 modules, 340,669 AST nodes, 3,219 findings | new run |
| `98550` focused rerun | `ev_ce3e57ec2e419bf47b60e4beda689cecddc78e3f170c3ea9ac56a829c00ddf1c` | `ev_c4b06bce5bd5054a5151c79ca1873586dfb5eb7c4f3c03fa11b23a2168062da9` | 1 source, 12 modules, 10,272 AST nodes, 43 findings | new run |

The baseline parent's root artifact is `ba1ba1cf9492b1678b7fcc72a48811c2e6f30494e3c806d96667024d0a07ae3f`,
matching §2.3. The 11-source tool run's root is the live directory
`0159f91bfd7c4b1a8512839e367ebbbf89c927cc6657a8573ec2e4d71027af04`; the
13-source rerun used the `tools/` subdirectory
`f16e4b6fc6eca710660b1f3edbc7945b332e12065abb7fa1daac2b9efbfe42e7`.
The original `source_paths` are exactly the 11 `tools/line-tool-*` files; `37225`
and circle are not among them.

**Reproduced constants and constructions:**

- Ellipse `pointsCount(){return 3}`; arc `pointsCount(){return 3}`; channel
  `pointsCount(){return 3}`; rectangle `pointsCount(){return 2}`; polyline
  `pointsCount(){return -1}`; crossline/hline/vline/text `1`; callout `2`;
  triangle `3`. Ray and arrow inherit `2` from the uncaptured
  `LineToolTrendLine` base and do not override it; treat their counts as
  high-confidence derived, not directly observed.
- Arc construction uses a transformed circular arc (`ctx.arc` in the renderer),
  not a Bézier control point.
- Channel has 7 coefficients `[-.25, 0, .25, .5, .75, 1, 1.25]`, 6 interactive
  handles, and a price-offset property.
- Rectangle `_addAnchors` appends exactly 8 handles: 4 corners + 4 edge
  midpoints.
- Polyline rejects a new point within `minDistanceBetweenPoints` of the previous
  point, sets `filled=true` and finishes when the first point is within that
  threshold, paints a dot for one point, and hit-tests a filled polygon only
  when `filled && fillBackground`.
- Mouse/touch table from `98550`:
  `common 3/13`, `line 3/13`, `tradingLine 3/16`,
  `minDistanceBetweenPoints 5/10`, `series 2/14`, `curve 3/10`,
  `anchor 2/13`, `esd 0/4`.
- Crossline `canHasAlert(){return!1}`.
- Rectangle `stateForAlert()` returns `shapeType: ShapeType.Rectangle` with a
  `rect` payload and extend flags.

### 2.4 Live gate result

**Result: PASS for the negative gate claim; the paywall is confirmed and no
shape is created. No bypass was used.**

Independent anonymous probe, 2026-10-24T08:38–08:39Z, headless Chromium
1440×1000, DPR 1, en-US, UTC, `#reference-documentation

| Step | Observed |
| --- | --- |
| Before | `selectedLineTool: "cursor"`, `getAllShapes(): []`, `getLineToolsState().sources: {}` |
| Click `[data-name="linetool-group-trend-line"] button[aria-label="Trendline"]` | `selectedLineTool` remains `"cursor"` |
| Click plot (45%/40%, then 70%/60%) | Dialog: “Unlock all drawings for your analysis / Join for free to access trendline and every other drawing tool…” |
| After UI attempt | `getAllShapes(): []`, `getLineToolsState().sources: {}` |
| `await chart.createShape({time, price}, {shape:"trend_line"})` | rejected: `Error: Cannot create "trend_line" shape`; `shapesAfter: []` |
| `await chart.createMultipointShape([p0,p1], {shape:"trend_line"})` | rejected: `Error: Cannot create "trend_line" shape`; `shapesAfter: []` |

Screenshot: `.parity-evidence/reference-platform/2026-10-24-live/verify-live.png`.
The screenshot shows the modal over the live AAPL 1D chart and no trendline.

**Evidence-quality note.** The analyst's `probe-id.json` records
`createShape` as returning `[object Promise]` with `idKeys: []`, and
`probe-shapes.json` records a downstream `getShapeById` error (“There is no
such shape”). That is consistent with a rejected promise but does not prove the
rejection message. The independent awaited probe supplies the exact message.
The dossier should cite the awaited rejection, not the downstream error.

### 2.5 Atlas source method

Because the worktree was dirty, every Atlas line citation below was read from
`git show 0392189:<path>`. The cited line numbers are baseline line numbers.
The `0392189` versions of `core/types.ts`, `core/drawings.ts`,
`render/renderer.ts`, `chart.ts`, `core/document.ts`, `tests/unit/drawings.test.ts`,
`demo/ui/drawing-settings.js`, and `demo/ui/context-menu.js` were inspected.
No source edits were made by this review.

---

## 3. Claims confirmed

- **Tool inventory and mapping.** The runtime shape map has 99 keys; the 14
  Wave-1 Atlas tools map to the cited reference keys and internal class names. The
  live rail has the cited eight groups and quick buttons, and the Trend tools
  menu order matches (Trendline, Ray, Info line, Extended line, Trend angle,
  Horizontal line, Horizontal ray, Vertical line, Crossline; then Channels;
  then Pitchforks).
- **Default hotkey hints.** Trendline `⌥T`, Horizontal line `⌥H`, Horizontal ray
  `⌥J`, Vertical line `⌥V`, Crossline `⌥C` are in the opened Trend tools menu;
  Rectangle `⌥⇧R` is in the geometric-shapes capture. See P1-2 for the
  attribution correction.
- **Anchor counts.** 12/14 are directly supported when the 11 tool chunks are
  combined with the analyzed `22240` text class: trendline 2, hline 1, vline 1,
  cross 1, channel 3, rect 2, ellipse 3, triangle 3, arc 3, polyline variable,
  text 1, callout 2. Ray and arrow inherit 2 from the uncaptured
  `LineToolTrendLine` base; their subclasses do not override, so the count is
  high-confidence derived rather than directly observed.
- **Ellipse geometry.** Three source points: p0/p1 define one axis, p2 sets the
  perpendicular radius; the renderer builds a rotated ellipse by transforming
  into a unit-circle space. The source is not a 2-corner bounding box.
- **Arc geometry.** Three source points; p2 is a bulge/sagitta handle; the
  renderer constructs a circular arc with `ctx.arc`, not a quadratic Bézier.
- **Channel geometry.** Three points, 6 handles, 7 ratio levels, base/far width
  2, middle dashed, inner width 1, all levels `#2962FF`, fill `#2962FF` 20%
  with transparency 80, price-offset property, label defaults.
- **Rectangle geometry.** Two source points, 8 handles, middle-line property,
  `#9C27B0` border/fill, transparency 50, text 14.
- **Polyline behavior.** Variable points; close/fill on first-point proximity;
  min-distance 5/10; one-point dot; filled polygon hit only when filled.
- **Tolerance table.** Exact mouse/touch values reproduce from `98550`; the
  selector is `lastMouseOrTouchEventInfo().isTouch`.
- **Handle rendering data.** `_anchorRadius` is 6 mouse / 13 touch;
  `selectedStrokeWidth` is 3 mouse / 0 touch; locked anchors use
  `HitTarget.Regular`.
- **Typed hit targets.** `MovePointBackground=1`, `Regular=2`, `MovePoint=3`,
  `ChangePoint=4`; the composite picks the highest numeric target, not simply
  the last painted renderer. The dossier's “highest-priority” is right; see
  P0-9 for the “topmost” wording.
- **Z-order operations.** `newLineToolZOrder`, `bringToFront`, `sendToBack`,
  `bringForward`, `sendBackward`, `insertAfter`, `insertBefore` exist; group
  z-order commands are `UndoCommand` subclasses and are macro-wrapped. The
  “fresh above-order” allocation is supported. See P0-4 for the integer claim.
- **Groups.** Group state serializes `{id,name,symbol,currencyId,unitId,
  parentGroupId}`; line-tool state carries `groupId`; group creation asserts
  all selected sources are on the same pane; groups can be nested when
  `nestedDrawingsGroupsEnabled` is on.
- **Alert mechanics (not the matrix).** Base `DataSource.canHasAlert()` is
  false; the line-tool base does not override it; the Trendline tool class,
  horizontal line, vertical line, channel, horizontal ray, and trend angle
  override to true; rectangle returns the `alerts` feature flag; crossline
  returns false. `stateForAlert()` returns points/state/type/id/title/interval/
  text/plots; rectangle adds the zone payload; restore checks
  `canHasAlert`, alerts feature, read-only, and just-cloned chart; the binding
  refuses when the owner source disallows line-tool alerts. See P0-1 for the
  tools the dossier incorrectly marks as alert-capable.
- **Style defaults.** The per-tool colors, widths, text sizes, fill opacities,
  transparency values, and line-end enum (`Normal`, `Arrow`, `Circle`) match
  the cited chunks and the live color constants. The Atlas global default
  (`width 1.5`, `textSize 11`, `fillOpacity 0.1`, theme colors) is confirmed.
- **Pane ownership model.** The docs explicitly say drawings can be applied
  “within separate indicator panels”; the artifact has `paneForSource` and
  pane-specific pane views; group creation rejects cross-pane members. The
  exact projection/clip behavior is marked derived in the dossier and remains
  live-optional.
- **Atlas gap map.** All major rows reproduce at `0392189`: dead
  `paneId`/`zOrder`/`groupId`/`owner`; `DrawingPatch` excludes them; no
  `alertId`/`revision`; duplicated paint/hit; 2-corner ellipse; Bézier arc;
  6 px tolerance; 10 px handles; main-pane-only projection/clip; host-prompt
  text; array-order z-order; loose `ChartDocumentV1` parse; no drawing alert
  type. See §5 for the full table.
- **Public API gating.** `createShape`/`createMultipointShape` call
  `ensureDrawingCreationAllowed(..., "API", "chart_drawing_api")` and reject
  with `Cannot create "<shape>" shape`; the anonymous live probe confirmed
  this. `createShape` returns a promise, so the rejection is asynchronous.

---

## 4. Claims rejected or weakened

### P0 — material

| ID | Severity | Dossier claim | Re-check | Disposition |
| --- | --- | --- | --- | --- |
| **P0-1** | **High** | §3.2 table: ellipse “Yes (derived)”, triangle “Yes”, arc “Yes”, polyline “Yes”; text/callout “Unknown”. §3.11: “`canHasAlert()` defaults false on the base source, is enabled by the line-tool source.” | `LineToolEllipse` extends `InplaceTextLineDataSource` → `LineDataSource` → `DataSource`; ellipse chunk has 0 `canHasAlert`. Same for triangle, arc, polyline, callout, circle, text. `DataSource.canHasAlert(){return!1}` (`10092` @ 9838); `LineDataSource` (`97858` class `$`) has no override (all 4 `canHasAlert` hits in `97858` are calls). Trendline/hline/vline/channel/hray/trend-angle override true; rectangle returns the `alerts` flag; crossline false. | **Rejected for ellipse, triangle, arc, polyline, text, callout.** These are non-alertable in the analyzed build. Ray/arrow are unverified because their `LineToolTrendLine` base is in an uncaptured shared chunk; do not claim them until checked. |
| **P0-2** | **High** | §3.2 ellipse “Handles: 3 anchors”. | `line-tool-ellipse` pane view builds `v = [p0, p1, radiusPoint, oppositeRadiusPoint]` and appends all four to `createLineAnchor({points:v})`; `setPoint` handles indices 0–3. Source points = 3; interactive handles = **4**. | **Rejected.** Change the row to “3 source points; 4 handles (axis p0/p1, radius p2, opposite radius p3).” |
| **P0-3** | **Medium** | §3.4: “Anchor handles … are drawn only when the source is selected and anchors are visible.” | `22240` @ 1047458: `areAnchorsVisible(){return(this.isHoveredSource()&&!this.isLocked()\|\|this.isSelectedSource())&&this.isEditMode()}`. | **Rejected.** Handles are visible on hover **or** selection (and not when locked). Update §3.4/§3.6 and the hover golden. |
| **P0-4** | **Medium** | §3.8: “one integer `zorder` per source.” | `22240` module `978344` (`newLineToolZOrder`) allocates in 10,000 blocks and rounds to 3 decimals; `zOrderStep` can be fractional (`Math.floor(1e3*o)/1e3`). Persisted `zorder` is a number. | **Weakened.** “Numeric zorder; 10,000-block allocation; 0.001 fractional steps; normalize on load.” The proposed `zOrder: number` contract is already right. |
| **P0-5** | **Medium** | §3.5: “Straight tools use `max(line tolerance, ceil(lineWidth/2))`”; “mouse picking is about twice as loose as reference platform's on lines.” | `98550` @ 24519 generic line: `interactionTolerance().line + linewidth/2`; vertical line: `t + linewidth/2`; polyline: `Math.max(line, Math.ceil(linewidth/2))`; channel: `interactionTolerance().line` with no width term. For a 2 px line, reference is ~4 px vs Atlas 6 px (1.5×), not uniformly 2×. | **Weakened.** Replace the blanket formula with the per-renderer table; say “~1.5× on 2 px generic lines, 2× where the renderer omits the width term.” |
| **P0-6** | **Medium** | §3.12: “It does not silently reinterpret a wrong anchor count.” | `line-tool-arc` `migrateVersion(1)` adds a third point to a 2-point v1 arc; `line-tool-ellipse` `migrateVersion(1)` rewrites a 2-point v1 ellipse into 3 points. API creation does validate exact counts (`Wrong points count for ...`). | **Weakened.** Scope the sentence to current-version/API validation; add a v1→v2 migration note and use the same precedent in the Atlas v3 migration plan. |
| **P0-7** | **Medium** | §2.1/§2.3: “eleven lazy-loaded line-tool chunks”; “13 files fetched”; table has 13 rows; claims about `37225` and circle. | `tools/` has 16 files. `network3.json` has exactly 11 line-tool responses (the 11 analyzed). `37225` and circle are not in the 11-source REA run or `network3`; `comment`, `horizontal-ray`, `trend-angle` are unpinned. Text comes from `22240`; ray/arrow counts are inherited from an uncaptured base. | **Weakened provenance.** Add a manifest with captured/pinned/analyzed status; either add capture hashes for the extras or remove/qualify claims that depend on them. |
| **P0-8** | **Medium** | §3.2 polyline “no coordinate tab in settings”; §3.11 text/callout alert support; §3.6 group pivot/rotation. | No live settings capture; text/callout have no `canHasAlert` override (likely false); group transform math/pivot was not traced. | **Live-only; do not present as observed.** Move to §9 with a “live gate” status, not a behavior fact. |
| **P0-9** | **Medium** | §3.4/§3.8: composite returns “the topmost/highest-priority target.” | `98550` composite `hitTest` iterates renderers in reverse but only replaces when `o.target() > n.target()`. Precedence is the numeric `HitTarget` enum, not paint order. | **Weakened.** Say “highest-priority target (target enum), not necessarily the last-painted renderer.” |

### P1 — precision/polish

| ID | Severity | Dossier claim | Re-check | Disposition |
| --- | --- | --- | --- | --- |
| **P1-1** | Low | §3.8: “Groups are … nestable.” | `createGroup` asserts `nestedDrawingsGroupsEnabled \|\| !e.some(isLineToolsGroup)`; `_restoreGroupHierarchy` returns early when the flag is off. | **Weakened.** Note the feature flag and default. |
| **P1-2** | Low | §2.2/§3.1: “opened Trend tools menu: … Rectangle ⌥⇧R.” | The opened Trend tools menu contains Trendline/Hline/Hray/Vline/Crossline; Rectangle is in the geometric-shapes capture. The `⌥ ⇧ R` text exists, but the menu attribution is wrong. | **Correct attribution.** |
| **P1-3** | Low | §2.3 `97858` 18,458 bytes. | File and `network.json` both say 85,332; hash matches. | **Fix the byte count.** |
| **P1-4** | Low | §4.2 test row: “Encodes 2-point ellipse/quadratic arc assumptions; no z/group/pane/transaction tests.” | `tests/unit/drawings.test.ts` uses `DRAWING_TOOL_DEFS[type].anchors` (so ellipse inherits 2) and `hitTest(..., 12)`; it does not assert a quadratic arc. It **does** round-trip `paneId`/`zOrder`/`groupId`/`owner` (lines 143–176); it has no authority or transaction tests. | **Partially confirmed / overstated.** Rewrite as “inherits the 2-point ellipse from the tool spec; does not assert arc construction; round-trips ownership fields but does not prove authority; no transaction tests.” |
| **P1-5** | Low | §2.4: “createShape … rejected the call.” | `probe-id.json` shows `createShape` returned `[object Promise]`; `probe-shapes.json` shows a downstream `getShapeById` error. Awaited probe confirms `Cannot create "trend_line" shape`. | **Confirmed, citation weak.** Cite the awaited rejection (`verify-live-api.json`). |
| **P1-6** | Low | §2.2/§3.2: ray and arrow anchor counts are “observed”. | The ray/arrow subclasses extend the uncaptured `LineToolTrendLine` base and do not declare `pointsCount`; only the captured Trendline class declares 2. | **Weakened.** Mark ray/arrow as high-confidence derived (2) or capture the shared base chunk. |

---

## 5. Atlas code spot-check table

All citations are from `0392189` via `git show`. “Confirmed” means the dossier's
claim matches the baseline source; “Partially” means the claim is directionally
right but overgeneralized; “Overstated” means the wording must change.

| # | File/function (baseline) | Dossier claim | Re-check | Verdict |
| ---: | --- | --- | --- | --- |
| 1 | `src/core/types.ts:90-95` `DrawingAnchor` | anchor-level `paneId` is dead | Only serialization/equality; no projection/hit use. | Confirmed. |
| 2 | `src/core/types.ts:128-150` `Drawing` | `paneId`/`zOrder`/`groupId`/`owner` are dead | Fields exist; `paneId` only parse/equality; `zOrder` is not read for user drawings (the only `zOrder` sort is for separate study-result drawings at `study-renderer.ts:1027`); `groupId`/`owner` only equality/persist. | Confirmed. |
| 3 | `src/core/drawings.ts:18-20` `DrawingPatch` | cannot update ownership | `Pick<Drawing, points, color, width, style, text, locked, hidden, timeframes>`; no `paneId/zOrder/groupId/owner/alertId`. | Confirmed. |
| 4 | `src/core/types.ts:128-150`; `packages/alerts-core/src/types.ts:18` | no `Drawing.alertId`; no drawing alert type | No `alertId` or `revision` on `Drawing`; `AlertType` is `price` or `plot`. | Confirmed. |
| 5 | `src/core/drawings.ts:213-216` `drawingsEqual` | dead fields participate in equality | Compares `paneId`, `zOrder`, `groupId`, `owner`, plus points/style/timeframes. | Confirmed. |
| 6 | `src/render/renderer.ts:846-963` vs `src/core/drawings.ts:470-567` | duplicated paint/hit geometry | Separate `drawDrawingShape` switch and `hitTest` switch with independent approximations. | Confirmed. |
| 7 | `src/core/drawings.ts:523-531`; `src/render/renderer.ts:925-937` | 2-corner ellipse | Center/radii from `points[0]`/`points[1]`, axis-aligned; no third point, no rotation. | Confirmed. |
| 8 | `src/core/drawings.ts:439-451`; `src/render/renderer.ts:948-953` | Bézier arc | 25 quadratic samples for hit; `ctx.quadraticCurveTo(c, b)`. | Confirmed. |
| 9 | `src/core/drawings.ts:475`; `src/chart.ts:2916`/`2665` | 6 px tolerance, 10 px handles | Default `tolerance = 6`; `_drawingAt` uses it; `_selectedHandleAt` uses `<= 10` on raw anchors. | Confirmed. |
| 10 | `src/chart.ts:1885-1887`; `src/core/drawings.ts:353-365` | pane-local projection missing | `screenFor` passes one `this.priceScale`; `screenPoints` maps every anchor through one time/price scale. | Confirmed. |
| 11 | `src/render/renderer.ts:1152-1172` | paint array order; main-pane clip | `for (const drawing of drawings)`; clip rect uses `layout.main`/`plotBottom`. | Confirmed. |
| 12 | `src/chart.ts:2947-2977` `_commitDrawing` | host prompt; no z/pane/group assignment | Calls `options.onTextRequest` before `createDrawing`; `createDrawing(type, points, {text})`; pushes array; no `zOrder`/`paneId`. | Confirmed. |
| 13 | `src/core/drawings.ts:292-301`; `src/chart.ts:3349-3375` | reorder changes array only | `reorderDrawing` splices array; `moveDrawingOrder` stores before/after arrays; `zOrder` untouched. | Confirmed. |
| 14 | `src/core/document.ts:52-55,143-164` | loose `ChartDocumentV1` drawing parse | `isDrawing` checks only `id`/`type`/`points` array; `parseDrawingBucket` does not call `parseDrawingDocument`. | Confirmed. |
| 15 | `tests/unit/drawings.test.ts:100-180` | tests encode 2-point ellipse/quadratic arc; no z/group/pane/transaction tests | Ellipse inherits 2 anchors from the spec; no arc-construction assertion; v2 round-trip covers pane/z/group/owner; no authority/transaction tests. | **Partially / overstated.** |
| 16 | `demo/ui/drawing-settings.js:98-102,409` | 4 tabs, 350 ms debounce, capability-hidden controls | 4 tab buttons; `}, 350);`; `drawingSettingsTabs` hides tabs. | Confirmed. |
| 17 | `demo/ui/context-menu.js:681,835-896` | single clipboard, array-order visual order, no groups | One `drawingClipboard`; `moveDrawingOrder` forward/backward; no group menu. | Confirmed. |
| 18 | `packages/alerts-core/src/types.ts:18`; `demo/ui/ui.js` | alert UI creates price/plot only; Atlas has no drawing alert | `AlertType` is `price` or `plot`; only `alertType: "price"`/`"plot"` at creation sites. | Confirmed. |

**Alert matrix cross-check (reference platform side).** This is the key place where the
Atlas gap map is right but the behavior model is wrong:

| Tool | `canHasAlert` in analyzed chunks | Dossier says | Correct Gate A statement |
| --- | --- | --- | --- |
| Trendline | true (trendline chunk) | Yes | Yes |
| Ray | inherited from uncaptured `LineToolTrendLine` base | Yes | **Unverified** (base not captured) |
| Arrow | inherited from uncaptured `LineToolTrendLine` base | Yes | **Unverified** (base not captured) |
| Hline / Vline | true | Yes | Yes |
| Crossline | false | No | No |
| Channel | true | Yes | Yes |
| Rectangle | feature flag `alerts` | Zone alert | Yes when alerts feature is on |
| Ellipse | **no override → false** | Yes (derived) | **No** in analyzed build |
| Triangle | **no override → false** | Yes | **No** in analyzed build |
| Arc | **no override → false** | Yes | **No** in analyzed build |
| Polyline | **no override → false** | Yes | **No** in analyzed build |
| Text | **no override → false** | Unknown | **No/unknown**; likely no |
| Callout | **no override → false** | Unknown | **No/unknown**; likely no |

The base hierarchy is fully captured for the “No” rows:
`InplaceTextLineDataSource` (`22240` @ 1040335) → `LineDataSource` (`97858` @ 8795)
→ `DataSource` (`10092` @ 652874) with `canHasAlert(){return!1}` (`10092` @ 9838).
No “Yes” override exists in the ellipse/triangle/arc/polyline/callout/text/circle
chunks. This is not a minified-code guess; it is the class hierarchy.

---

## 6. Evidence sufficiency for live-only claims

“Static” means the pinned artifact code plus the public docs. “Live” means a
logged-in creation/edit session on the public chart. The anonymous live gate
cannot supply the latter.

| Live-only claim | Static + public docs | Live evidence mandatory? | Implementation disposition | Test/coverage |
| --- | --- | --- | --- | --- |
| **Handles** (count, roles, cursors, radii, visibility) | Strong: `createLineAnchor` data per tool; 6/13 radius; selected stroke; hovered-or-selected visibility; rectangle 8; channel 6; ellipse 4 | **Partially.** Counts/roles/radii are static-sufficient; exact hit sum and selected/hovered paint are not observed. | Implement code-derived handle model; do not claim pixel parity for hover/selected states until live. | Per-tool handle matrix; ellipse 4-handle probe; rectangle/channel role probes; selected/hover goldens after live. |
| **Hover** | Partial: hovered point index, `areAnchorsVisible`, cursor type, hit target. Exact hover outline/price labels not observed. | **Yes** for visual parity; **no** for hit model. | Implement hover hit model; mark visual parity live-only. | Hover-state golden and a11y announce after live; hit probe now. |
| **Selection** | Strong for single/group model: selection renderer, `selectedStrokeWidth`, group expansion docs, Ctrl/⌘-click/marquee docs. | **Partial** for group outline/marquee visuals. | Implement selection set + group expansion; visual parity live-only. | Selection mutation tests; marquee/group outline goldens after live. |
| **Settings** | Partial: property definitions, tabs, wrap 200, defaults; exact dialog layout/labels/tab order not observed. | **Yes.** | Do not claim reference settings parity; build Atlas settings from the spec table. | Settings transaction tests; live tab/label comparison only after capture. |
| **Z-order** | Strong: numeric allocation, operations, group subtree, object-tree order concept. | **Partial** for object-tree visual order and drag reorder. | Implement numeric authoritative z-order; object-tree parity live-only. | Paint/hit/reload z-order tests; mutation test changes `zOrder` and asserts order. |
| **Lock/hide** | Strong for hit behavior/global modes; object-tree restore path/UI not observed. | **Partial** for restore UI. | Implement locked/hidden behavior; UI restore parity live-only. | Locked/hidden hit matrix; object-tree restore golden after live. |
| **Group transform pivot/scale** | Not established. The group model, same-pane assert, and subtree selection exist; the transform math/pivot does not. | **Yes.** | **Block group transform math** until a live group move or an explicit Atlas product decision. | Group move/scale tests only after the pivot/scale rule is specified; do not guess. |
| **Text/callout alerts** | Static says **no** (no `canHasAlert` override; base false). | **Yes** to confirm the build; not needed to conclude “do not add alerts” for the analyzed build. | Do not add drawing alerts for text/callout; keep `stateForAlert()` null and the alert menu absent. | Alert matrix test asserts null/no menu for text/callout; revisit only with live evidence. |
| **Ray/arrow alerts** | Static says likely yes via uncaptured `LineToolTrendLine`; not proven. | **Yes** (or capture the shared base chunk). | Do not claim ray/arrow alert parity until the base chunk is captured or live-probed. | Alert matrix test pending; mark “unverified” in the spec table. |
| **Pane-local projection** | Medium-strong: docs say indicator panels; `paneForSource` and pane views exist; exact study-pane scale/clip not observed. | **Partial.** | Implement owner/pane projection with the owning pane's price scale; exact clip parity live-only. | Main + 2 study pane projection/clip tests; live RSI-pane probe before final parity. |
| **Multi-select** | Docs: Ctrl/⌘-click, marquee, homogeneous selection. Atlas code: single `selectedId`, no selection set. reference code: selection API exists. | **No** for the model; **partial** for platform modifiers/visuals. | Implement selection set + marquee; platform parity live-optional. | Multi-select/group undo tests; modifier matrix after live. |
| **Magnet / 45° snap** | Static shows availability flags (`snapTo45DegreesAvailable`), not exact screen/price math or magnet thresholds. | **Yes** for exact parity. | Implement Atlas-defined snap/magnet; do not claim exact reference math. | Snap/magnet probes; live thresholds before parity claim. |
| **Style coalescing** | Partial: property applier/undo batching exists; exact window/merge boundaries not observed. | **Yes** for exact undo counts. | Implement one transaction per gesture/style edit; defer exact merge-window parity. | History fuzz; one-undo-per-gesture tests; live undo-count probe. |

**Bottom line:** static code + docs are enough for the **anchor/geometry model,
handle counts/roles, hit-target model, z-order ownership model, group membership,
pane ownership, and the Atlas gap map**. Live evidence is mandatory for
**group transform pivot/scale, settings UI, hover/selection visuals,
object-tree/lock-hide restore UI, ray/arrow alert capability, text/callout alert
capability, magnet thresholds, and exact style-coalescing boundaries**.

---

## 7. Required fixes before implementation

### P0 — blocking

1. **Rewrite the alert matrix** in §3.2 and §3.11. Replace “enabled by the
   line-tool source” with “per-tool opt-in.” Mark ellipse, triangle, arc,
   polyline, text, and callout as **non-alertable in the analyzed build**;
   mark ray/arrow as **unverified** until the shared `LineToolTrendLine` base
   is captured or live-probed. Keep trendline/hline/vline/channel/rectangle as
   confirmed; keep crossline false. Scope Phase 7 to the confirmed tools.
2. **Fix the ellipse handle count** in §3.2 (and any handle matrix): 3 source
   points, **4 interactive handles**; add the opposite-radius handle and its
   resize cursor to the implementation/golden plan.
3. **Fix handle visibility** in §3.4/§3.6: hovered **or** selected, and not
   when locked. Add a hover-state assertion to the test plan.
4. **Fix the z-order type** in §3.8/§5.3: numeric, 10,000-block allocation,
   0.001 fractional steps, normalize on load. Keep `zOrder: number` in the
   contract.
5. **Fix the hit-band description** in §3.5: generic line/vertical
   `tolerance + lineWidth/2`; polyline `max(tolerance, ceil(lineWidth/2))`;
   channel `tolerance` only; remove the unconditional “max” and “about twice
   as loose” wording. Add the per-renderer table to the test plan.
6. **Fix §3.12** to distinguish current-version/API validation from v1→v2
   migration. Note that arc and ellipse v1 migrate 2 points to 3; use that
   precedent in the Atlas v3 migration rules.
7. **Add an artifact-status table** for the 16 tool files: captured in
   `network3` / pinned in §2.3 / analyzed by the 11-source REA run. Cite
   `22240` for the text anchor/handle claims, and mark the ray/arrow counts as
   inherited from the uncaptured `LineToolTrendLine` base rather than directly
   observed. Either add capture hashes for `37225`, circle, comment,
   horizontal-ray, and trend-angle, or remove claims that depend on them.
8. **Label live-only claims** in §3.2/§3.6/§3.11: polyline “no coordinate
   tab,” group pivot/rotation, text/callout alert support. Move them to §9
   with a “live gate” status; do not present them as observed behavior.
9. **Fix the composite precedence wording**: “highest-priority `HitTarget`
   enum,” not “topmost,” unless the renderer order is also stated.
10. **Add the missing live-gate checklist** to Phase 0: group move with two
    differently sized drawings, settings tab/label capture, hover/selected
    states, lock/hide + object-tree restore, ray/arrow + text/callout alert
    menus. Each item must name the test/golden that will cover it.

### P1 — polish

11. Note that nested groups are behind `nestedDrawingsGroupsEnabled`.
12. Correct the Rectangle `⌥⇧R` attribution to the geometric-shapes menu.
13. Correct `97858` to 85,332 bytes.
14. Rewrite the `tests/unit/drawings.test.ts` gap row: it round-trips
    pane/z/group/owner but does not prove authority; it inherits the 2-point
    ellipse from the spec; it does not assert quadratic arc geometry.
15. Cite the awaited `createShape` rejection (`verify-live-api.json`) instead
    of the downstream `getShapeById` error in `probe-shapes.json`.
16. Add the v1 arc/ellipse 2→3 migration examples to the Phase 3 migration
    test plan.

---

## 8. Residual unknowns: accepted or rejected

| Unknown | Decision | Reason |
| --- | --- | --- |
| Exact hover/selected visual states | **Accepted** (deferred) | Static hit/visibility model is enough to implement; visuals need a live capture. |
| Settings layout/labels/tab order | **Accepted** (deferred) | Build Atlas settings from the spec; do not claim reference parity. |
| Object-tree visual order and drag reorder | **Accepted** (deferred) | Z-order model is static; UI order needs live. |
| Lock/hide restore path | **Accepted** (deferred) | Hit/global behavior is static; object-tree UI needs live. |
| Group transform pivot/scale | **Rejected** as an implementation unknown | Must not guess; block group transform math until live or a product decision. |
| Text/callout alert support | **Rejected** as “unknown” for the analyzed build | No override; base false. Treat as non-alertable; live only if the product wants to add it. |
| Ray/arrow alert support | **Accepted** (unverified) | Their `LineToolTrendLine` base is uncaptured; do not claim “Yes” yet. |
| Exact anchor-handle hit sum | **Accepted** (deferred) | Radius 6/13 is static; the anchor renderer’s hit predicate is uncaptured. |
| Magnet thresholds | **Accepted** (deferred) | No exact constants found; implement Atlas-defined magnet, not parity. |
| Exact 45° snap math | **Accepted** (deferred) | Availability is static; screen/price math is not. |
| Exact style-coalescing window | **Accepted** (deferred) | Batching exists; exact undo boundaries need live. |
| Study-pane exact scale/clip | **Accepted** (deferred) | Owner/pane model is docs+code; exact visuals need live. |
| Website build vs Charting Library drift | **Accepted** (documented) | The dossier already separates public docs from the website build; keep the distinction. |
| “Straight tools use max(...)” | **Rejected** | Generic line and channel use different formulas. |
| “Z-order is an integer” | **Rejected** | Numeric with fractional steps. |
| “Handles only when selected” | **Rejected** | Hovered or selected. |
| “Ellipse has 3 handles” | **Rejected** | 4 interactive handles. |
| “Ellipse/triangle/arc/polyline have alerts” | **Rejected** | No `canHasAlert` override; base false. |

---

## 9. Prior verifier verdict (first round)

> **Historical.** This was the first-round FAIL disposition. The correction-round
> verdict above supersedes it where the artifact changed.

**Verdict:** **FAIL (as written; correctable)**

**Checked by:** independent verifier, fresh context
**Date:** 2026-10-24
**Artifact SHA-256:** `2c4216c0ee27c0a6af664a8600c8453cdf7779077a182a15da2c826c3a2f98ba`

**Material discrepancies:**

1. **Alert matrix** — per-tool opt-in, not line-tool-wide. Ellipse, triangle,
   arc, polyline, text, and callout inherit `false`; the dossier says “Yes” or
   “Unknown.” Ray/arrow are unverified.
2. **Ellipse handles** — 4 interactive handles, not 3.
3. **Handle visibility** — hovered or selected, not selected only.
4. **Z-order type** — numeric with 10,000-block/fractional allocation, not an
   integer.
5. **Hit bands** — generic line/vertical `tolerance + lineWidth/2`; polyline
   `max`; channel tolerance only; “about twice” is overstated.
6. **v1 migration** — arc/ellipse v1 2-point states are migrated to 3 points;
   “no silent reinterpretation” is unscoped and false for legacy state.
7. **Provenance** — 16 tool files, 13 pinned, 11 analyzed/captured; `37225`
   and circle are outside the 11-source run.
8. **Byte count** — `97858` is 85,332, not 18,458.

**Repro commands:** §2.1, §2.2, §2.3, §2.4, §2.5.

**Accepted residual risks:** §8 rows marked accepted (hover/selection visuals,
settings, object-tree, lock/hide UI, anchor hit sum, magnet, 45° snap, style
coalescing, study-pane exact clip). **Rejected:** group transform pivot,
text/callout alert support, ray/arrow “yes,” integer z-order, 3-handle ellipse,
blanket max hit formula, “no silent reinterpretation.”

**May T08 proceed to implementation?** **No, not as written.** The core
geometry/ownership model is sound enough for phases 1–4 after the P0
corrections; the live-only items in §6 remain blocked until a logged-in capture
or an explicit product decision. A corrected dossier can receive a **conditional
PASS** scoped to:
- **Authorized:** Phase 1 contracts, Phase 2 geometry unification, Phase 3
  ownership authority with numeric z-order, and the statically confirmed
  ellipse/arc/channel/rectangle/polyline geometry.
- **Blocked:** Phase 4 hover/selection/settings/lock-hide UI parity; Phase 5
  group transform/marquee/magnet/45° snap exact parity; Phase 7 alerts for
  non-alertable tools and text/callout.

---

## 10. Review artifacts and clean-room statement

Temporary probes (git-ignored, not committed):

- `.parity-evidence/reference-platform/2026-10-24-live/verify-live.mjs`
- `.parity-evidence/reference-platform/2026-10-24-live/verify-live-api.mjs`
- `.parity-evidence/reference-platform/2026-10-24-live/verify-live.json`
- `.parity-evidence/reference-platform/2026-10-24-live/verify-live-api.json`
- `.parity-evidence/reference-platform/2026-10-24-live/verify-live.png`

No reference platform code, assets, screenshots, or wording were copied into Atlas or
into this review. The screenshots remain local-only and git-ignored. The only
durable document written by this review is this file. No source, test, config,
`apps/web`, or analysis-document edits were made.

**Correction-round verdict:** see “Final Gate A re-check” at the top. The
first-round dispositions in §§1–10 are historical; the corrected artifact is
`T08-drawings.md` at `1b4de5a3…`, not the first-round revision `2c4216c0…`.
