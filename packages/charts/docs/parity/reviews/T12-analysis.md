# T12 — Analysis Gate A Review

**Final verdict:** **PASS** — Gate A final
**Round-1 verdict:** CONDITIONAL PASS (superseded by §0)
**Track:** T12 — Goldens, accessibility, performance, browser matrix
**Artifact reviewed:** `packages/charts/docs/parity/T12-quality.md`
**Artifact SHA-256:** `ae3aada9516efdd952e8ee2ac4468504c003ec7f09323c0dc8930c8bd6608c74` (85,752 bytes; supersedes `ff698f14219c97bc4844421661e2dd4a602f32ef43611be6b278faabadfc78d3`, 70,639 bytes)
**Baseline:** `039218970ffa4a959203dd70b1c4edfade78d4904` (`0392189`); source unchanged since `215cf03`; docs HEAD `e9205bc5acd2d7d07a2ebd47cb44b32551030b66`
**Execution board:** `packages/charts/docs/19-reference-platform-parity-execution.md`
**Reviewer:** independent verifier, fresh context
**Date:** 2026-10-24
**Re-check scope:** only the changed sections and corrected numbers were re-read. Memory, touch-pan, Tab-order, contrast, and core-bundle probes were re-run or re-derived; the unchanged round-1 measurements below still stand.
**Review mode:** read-only. No source, test, config, app, or analysis-document edits. The only durable repository write is this review; temporary probes and raw JSON live under git-ignored `.parity-evidence/t12-review/`.

> **Baseline note.** The task brief names `c04a8e9` as HEAD. The worktree is actually at `e9205bc`; `c04a8e9..e9205bc` changes three docs files only (`README.md`, `T07-gestures.md`, `T07-analysis.md`). No source or build input differs, so the measurements are unaffected. `packages/charts/docs/parity/README.md` is modified in the worktree (T12 status set to `complete`), and `T02-scales.md` is an untracked other-track dossier; neither is T12 evidence.

---

## 0. Final Gate A re-check (2026-10-24)

**PASS.** All ten round-1 conditions are applied and verified. The quality baseline, blocker map, ownership, tolerance policy, budgets, bundle gate, and CI plan are internally consistent and supported by retained evidence. No blocker remains.

### 0.1 Corrections verified

| # | Correction | Status | Re-check |
| --- | --- | --- | --- |
| 1 | Remove false light focus-ring blocker; record 4.27:1 app / 4.75:1 chart; A8/I10 pass; no T12.2 focus work | **Verified** | §3.3/I10, §4.2, §4.5/B10, A8, A12, T12.2 scope. Live computed outline is `#2F6EB5` (4.27:1 app, 4.75:1 chart); dark 9.23, HC 14.3, colorblind 14.46. T12.2 keeps only a verification assertion, no token change. |
| 2 | Re-run 50k-only heap; record method; retain dual clean/conservative record; drop unsupported study-delta claim | **Verified; round-1 finding withdrawn** | §2.4, §7.1, §7.2, §7.4, §13.1, `memory-retained.mjs/.json`. Clean re-run reproduces **8.0 MB** after 50k (fixture retained, post-GC, 400 ms settle); stress 62.2–62.4 MB. My earlier 62.2 MB “50k-only” value was the after-studies measurement because my probe assigned `heapAfter50k` twice; the dossier's explanation is correct. The dual record is acceptable and conservative. |
| 3 | Assign owners: B1→T10/T12.4, B2/B4→T09/T12.2, B3→T02/T12.1, B7→T05/T12.3, B11→T00.2/T12.4, B6→T03/T12.4; add T02/T00.2/T10 dependencies | **Verified** | §4.5 full map; §11 T12.1 (T02), T12.2 (T09/T02), T12.4 (T00.2/T10), T12.5 (T13). No blocker is left to T12 alone. |
| 4 | Counts: Tab press 33 vs 36 static focusables; clock 27×9 / 0.0107%; dialog 8 samples | **Verified** | §2.5/E14, §4.2, A4, A7, §13.2. 60-press Tab trace reaches the host at press 33; the static list is 36. Current `shot-initial` diff is 27×9, 148 px, 0.0107%. Dialog log has 8 samples. |
| 5 | Evidence: storage read from `atlas-probe` `storageFailure`; `touch.log` vs `mobile.log`; discard `contrast-dom`/`reduced.log` | **Verified** | §2.2/E17b, §2.5 discarded probes, §8.3, §9.1. The dossier now states `reliability.mjs` tests only `setItem`; real touch pan is `touch.log`; the invalid synthetic-pointer and reduced-motion logs are explicitly discarded. |
| 6 | Light contrast: add `--faint` 2.91:1 and 17×15 menu; correct axe wording | **Verified** | §4.2, A11, A13, E11, E23, §13.2. Token math confirms `#988F7F` on `#F7F4EC` = 2.91:1; menu is 17×15; axe text now says 21 DOM nodes unresolved with canvas pixels out of scope. |
| 7 | Harness: `@playwright/test`, baseline storage, changed-file selector, remove 1.25 DPR claim, zero-console assertions | **Verified** | §4.1, §5.1, §5.2, §10.1–§10.2, §10.4, §11 T12.0. The changed-file → Tier-A map and fallback-all rule exist; Tier A committed in git with LFS threshold; 1.25 is deferred to T03/U5; smoke lane fails on console/pageerror. |
| 8 | Tolerance: max channel ≤64, region bounds, missing-font fail | **Verified** | §5.3. Cross-engine max channel ≤64 with axes/legend/last-bar region caps (≤0.25% >8, 0 px bbox, no missing primitive); missing test font fails rather than comparing fallback metrics. |
| 9 | Budgets: 4× DPR-1 20 ms; single-study 100 ms ceiling / 50 ms target; long-task policy | **Verified** | §7.2, §7.3, §7.4, §7.5. 4× ceiling is 20 ms (measured 12.4–13.1); single-study remediation gate 50 ms with 100 ms stop-the-line; median-0 / one-outlier-in-five / fail >100 ms policy recorded. |
| 10 | Bundle: 600 KiB demo cap; core min/gzip/brotli gate | **Verified** | §4.3, §7.3, §10.2, §11 T12.5; `core-size.json` retained (254.16 min / 72.28 gzip / 61.5 brotli). Demo cap decision 576→600 KiB with rationale. |

### 0.2 Remaining blocker

**No remaining Gate A blocker.** The implementation blockers B1–B9 and B11 remain real and are owned by T10/T09/T02/T05/T03/T00.2/T12.4; they are product fixes gated by T12, not evidence-gate defects.

One **non-blocking editorial** item remains: §2.5 and §8.3 cite the review's touch run as `1855 → 1914.46`. The actual review probe is `1855 → 1814.46` (re-run twice; the author run is `1915.81`). The substantive finding — real touch pan works, `mobile.log`'s synthetic row is invalid — is verified. Correct the digit in the next editorial pass; no re-analysis or new probe is needed.

### 0.3 May T12 proceed to implementation?

**Yes.** The analysis gate is PASS.

- **T12.0** (harness foundation) may start immediately.
- **T12.1** waits on T12.0, T02, T04, T08.
- **T12.2** waits on T12.0, T09, T02.
- **T12.3** waits on T12.0, T03, T05.
- **T12.4** waits on T12.0, T03, T00.2, T10.
- **T12.5** waits on T12.1–T12.4 and T13.

The B1–B11 fixes stay with their named owners; T12 owns the gates and detectors, not the product fixes.

### 0.4 Residual unknowns accepted

Accepted: U1 (reference dark palette), U2 (reference 50k dataset — order-of-magnitude only), U3 (real iOS/Android webviews — cloud device farm), U4 (Firefox — official Playwright image), U5 (fractional DPR 1.25/1.5 — after T03), U6 (exact E19 scenario — T02 policy + T12.1 detector), U7 (screen reader — manual script), U8 (GPU AA — per-engine baselines/waiver), U9 (50-study realism — chunk regardless), U10 (demo theme ownership — T09/T10), U11 (legal/provenance — no target assets committed). These bound the claims; none is a Gate A blocker.

### 0.5 Round-1 measurement table (unchanged and still valid)

| Claim | Artifact says | Independent result | Status |
| --- | --- | --- | --- |
| Unit suite | 39 files / 300 tests | 39 / 300, 3.17 s | ✅ |
| Demo bundle | 566.3 KiB / 576 KiB (decision: 600 in T12.5) | 579,866 bytes = 566.3 KiB | ✅ |
| Visual inventory | 65 screenshots, hashes 65/65 | 65 files, 65/65 hashes and byte counts match | ✅ |
| Comparison gate | none; capture/hash only | confirmed; manifest keys are only `name/bytes/sha256` | ✅ |
| Atlas determinism | 100% at DPR 1/2/3 | byte-identical SHA-256 for stable and reload captures at all three DPRs | ✅ |
| Chromium↔WebKit | 0.644%/0.266% at DPR 1; 0.337%/0.222% at DPR 2 | exactly those values, max channel 218 | ✅ |
| Font spread | 125.76 / 120.05 / 116.35 px | exactly those `measureText` widths | ✅ |
| Firefox | launch failed | same `Could not find profile folder` failure | ✅ |
| DPR cap | 2× at DPR 3 and 2.625/3 mobile | 1070×852 CSS → 2140×1704 backing, ratio 2 | ✅ |
| Storage read throw | no chart, 0 canvases, 2 SecurityErrors | identical | ✅ |
| Stress pan p95 | 5.1 ms DPR 1; 4.7 ms DPR 2 | 4.3–5.1 ms; 4.3–4.6 ms | ✅ |
| Stress 4× p95 | 12.4–13.1 ms DPR 1; 13.3–14.1 ms DPR 2 | 13.1 ms; 13.3 ms | ✅ |
| Post-GC heap | 8.0 MB @50k; 62.2–62.4 MB @stress | 8.0 MB; 62.4 MB | ✅ |
| Study adds | 48.2 p50 / 86–93 p95 / 2.38–2.41 s batch | 48.0–48.5 / 86.3–93.1 / 2.38–2.41 s | ✅ |
| reference platform anatomy | 7 canvases; 970×891; 64/28 axes | structure JSON matches | ✅ |
| reference platform tokens | grid/up/down/crosshair | pixel histograms match | ✅ |
| Alt+Z keyboard | no Tab stops, then navigation | `altz.log` matches | ✅ |
| reference axe | 2 violations | `reference-probe3.json` matches | ✅ |
| Core bundle | 254.2 min / 72.3 gzip / 61.5 brotli | 253.1 / 71.2 / 61.5 (within ~1.5%) | ✅ |
| Demo cap | 600 KiB decision | 566.3 KiB current; 33.7 KiB headroom | ✅ |

---

## 1. Commands and results

All probes were run on the same host class the dossier cites: Apple M5, 16 GB, macOS 27.0.1, Chromium 156.0.8078.4, WebKit 27.2, Playwright 1.64.1, axe-core 4.10.2. To avoid overwriting the author's evidence I copied the author's scripts to `.parity-evidence/t12-review/` and redirected their output there.

| # | Command | Result |
| --- | --- | --- |
| 1 | `pnpm --filter @terminal/charts test:unit` | **39 files, 300 tests passed**, 3.17 s. Matches. |
| 2 | `pnpm --filter @terminal/charts demo:size` | **566.3 KiB (budget 576 KiB)**, 579,866 bytes. Matches. |
| 3 | `pnpm --filter @terminal/charts demo:check` | **exit 0**; build + 65 screenshots + size; manifest has 65 entries; 65/65 SHA-256 verified. Build-to-manifest ≈2 min 11 s. |
| 4 | `node .parity-evidence/t12-review/stress-perf-rerun.mjs` (copy of `verify-t12/stress-perf.mjs`) | DPR 1 1×: p50 2.3 / p95 4.3 / p99 6.8 ms; DPR 1 4×: 6.7/13.1/14.1; DPR 2 1×: 2.3/6.9/63.8 with **one 64 ms long task**; DPR 2 4×: 7.0/13.3/14.4. Study batch 2.42 s / 7.74 s at 4×. |
| 5 | `node .parity-evidence/t12-review/stress-dpr2-repeat.mjs` ×3 | DPR 2 1× p95 **4.6 / 4.3 / 4.4 ms**, p99 6.7/6.9/6.6, **0 long tasks** each run. The 64 ms task in #4 was a one-off. |
| 6 | `node .parity-evidence/t12-review/atlas-probe-rerun.mjs` | Full-page axe identical (3 violations: `aria-allowed-role` 1, `color-contrast` 17, `page-has-heading-one` 1; incomplete `aria-prohibited-attr` 2, `color-contrast` 21). Storage failure identical. DPR 1/2 geometry identical. Resize/visibility identical. Stress p95 2.7 ms. |
| 7 | `node .parity-evidence/t12-review/a11y-probe.mjs` | Focus ring: dark 9.23, **light 4.27**, HC 14.3, colorblind 14.46. Host is the **33rd** real Tab stop. Tools 28×28 at 320; legend toggle 20×16; indicator menu 17×15. DPR 3 backing ratio 2. No semantic table. |
| 8 | `node .parity-evidence/t12-review/memory-probe.mjs` (corrected: one `heapAfter50k` assignment) | Post-GC: baseline 2.8 MB; **50k 8.0 MB** (fixture retained); +50 studies 62.8 MB; +500 drawings 62.4 MB. Load 50k 9–12.3 ms; 50 adds p50 48 / p95 86–93 / max 102–119 ms / total 2.38–2.41 s. The earlier 62.2 MB “50k” was the after-studies value; see §3.4. |
| 9 | `node .parity-evidence/t12-review/touch-probe.mjs` | Real CDP touch pan on Pixel-7 emulation: firstBar 1855 → 1814.46, no errors. |
| 10 | Firefox `browserType.launch` | Same failure: `Could not find profile folder`, Nightly 157 build. |
| 11 | Pixel diff (`PIL`) on retained captures | Atlas DPR 1/2/3 stable vs reload: 0 differing pixels. Chromium↔WebKit: 0.644%/0.396%/0.266% (>2/>8/>32) at DPR 1; 0.337/0.296/0.222 at DPR 2; max 218. reference badge bbox 20×18. |
| 12 | JS `measureText('MMMMM 0123456789')` at 12 px | Avenir Next 125.76, Arial 120.05, Liberation Sans 116.35, Helvetica Neue 122.32. |
| 13 | Scoped axe on `#chart-host` (dark + light) | 0 violations; incomplete: 1 `aria-prohibited-attr`, 21 `color-contrast`; 16 passes. |
| 14 | Core bundle probe (`esbuild src/browser.ts`) | 253.1 KiB minified / 71.2 KiB gzip; dossier 254.2/72.3. Within ~1.5%; exact probe not retained. |

Not re-run: `determinism.mjs` (it re-probes live reference platform), the live-reference platform portions of `compare-perf.mjs`, and the screen-reader script. Their retained JSON/screenshots were inspected; the Atlas halves were re-derived from byte hashes/pixels. See §8.

---

## 2. Claims confirmed

### 2.1 Goldens and test infrastructure

- **300 unit tests / 39 files.** Exact.
- **65 PNGs.** Exact. The suite covers 20 chart types, 4 themes, 12 plot cases, 3 volume cases, 3 workspaces, plus alerts/settings/help/popover/context-menu/responsive/initial.
- **Hashes 65/65.** Every manifest entry's byte count and SHA-256 matches the current `dist/shot-*.png`. The manifest is internally consistent.
- **No comparison gate.** `scripts/verify.mjs` reads/writes screenshots and emits `visual-manifest.json`; there is no baseline read, diff, threshold, or failure path. The only `baseline`/`diff` grep hits are unrelated identifiers.
- **No scenario metadata.** Manifest entries are exactly `{name, bytes, sha256}`; no engine, version, DPR, viewport, theme, fixture, build SHA, or masks.
- **Chromium/DPR 1 only.** `verify.mjs` launches only Chromium and creates every context with `deviceScaleFactor: 1`.
- **`demo:check` is feasible.** It completes successfully in a couple of minutes and leaves 65 captured images plus the manifest. The 65 current screenshots have no mapped scenarios, exactly as the dossier says.

### 2.2 Determinism, DPR, cross-engine, fonts

- **Atlas determinism is exact at DPR 1/2/3.** `sha256` equality for `atlas-dpr{1,2,3}-stable-{1,2,3}` and reloads; pixel diff is 0 at every threshold.
- **Clock-only diff holds.** `shot-initial.png` vs `repro-initial.png` differs only at the status clock, bottom-right. The conclusion is right; the size/percentage are wrong (§3.3).
- **DPR cap is real.** `src/chart.ts:1885` is `Math.min(2, window.devicePixelRatio || 1)`. At DPR 3 the backing stays 2140×1704 for 1070×852 CSS (ratio 2); the 2700×1800 DPR-3 screenshot of a 900×600 clip is therefore an upscaled 2× raster. Pixel 7 (2.625) and iPhone 13 (3) both report backing ratio 2. iPad 7 (2) is correct.
- **Cross-engine numbers are exact.** Recomputing from `eng-*.png` gives 0.644% >2 / 0.396% >8 / 0.266% >32 at DPR 1 and 0.337/0.296/0.222 at DPR 2, max 218. The dossier's 0.64/0.27 and 0.34/0.22 round correctly. A 0.1% threshold would indeed fail legitimate WebKit output.
- **Font spread is exact.** 125.76 / 120.05 / 116.35 px for `MMMMM 0123456789` at 12 px; 7.5% spread. The hardcoded Avenir stack is at `renderer.ts:59`. Linux CI without Avenir cannot reproduce macOS baselines.
- **WebKit is a real secondary engine.** `matrix.json` shows the same 4-canvas/1070×852 geometry, the same live text, keyboard pan, and p95 1–2 ms; screenshots are 900×600 and 1800×1200 like Chromium.
- **Firefox is not runnable here.** Reproduced the same launch failure with a blank launch, not an Atlas load. This is correctly classified as environment/install, not an Atlas failure.

### 2.3 reference platform quality bar

- **Anatomy.** First 7 canvases are pane base/top (970×891), price base/top (64×891), time base/top (970×28), corner (64×28); chart origin x=56, y=42; 21 canvases in the page. Exact.
- **Tokens.** Pixel histograms contain `#FFFFFF` background, `#D1D1D1` grid, `#089981`/`#92D2CC` up body/wick, `#F23645`/`#F7A9A7` down body/wick, `#9C9C9C` crosshair. Contrast ratios 1.53/3.57/3.90/2.75 are correct.
- **Crosshair and long-press.** `reference-crosshair-a.png` shows a dashed crosshair; `reference-hold.png` shows the floating Open/High/Low/Close/Change/Vol popup. The 1.2 s threshold is correctly labelled inferred.
- **Keyboard model.** `altz.log`: before Alt+Z the active element is `BODY`; after Alt+Z it is the `AAPL` button with `tabindex="0"`, and Tab/ArrowRight/ArrowDown/Enter move/activate. `reference-probe2.json` has `chartTab: null`, `chartRole: null`.
- **AX/ARIA.** `reference-probe2.json`: one `region` named “Chart #1”, pane canvas `aria-label="Chart for BATS:AAPL, 1 day"`, 26 `aria-live` nodes; no chart canvas role/tabindex.
- **Axe.** `reference-probe3.json`: 2 violations (`color-contrast` on the SELL button, `image-alt` on the logo), 13 passes, 15 incomplete contrast nodes. Exact.
- **reference performance.** `reference-probe2.json` `perf4x` still shows 16.7 ms rAF cadence, 0 frames over 33 ms, taskDuration 0.653 s; `compare-perf.json` reproduces 0.472/0.724 pan task/s and 0.371/0.420 crosshair task/s at DPR 1/2.
- **reference non-determinism.** 20×18 badge diff, 0.037% of pixels, max channel 4–18; the dossier's exact bbox and percentage reproduce.
- **Public docs.** Re-fetched the Charting Library accessibility page: Alt+Z default, Tab with `accessible_keyboard_shortcuts`, Tab/arrow navigation, WCAG 2.2 AA claim, VoiceOver/Narrator/JAWS/NVDA, opt-in `aria_crosshair_price_description` / `aria_detailed_chart_descriptions`, English only. E21 is supported. The Lightweight Charts tutorial page confirms no built-in accessibility and a ready-made plugin covering keyboard navigation, ARIA markup, and announcements; the dossier's specific `dataScope: 'visible'` detail was not on that page and remains unverified.

### 2.4 Atlas performance

- **2k baseline.** Re-run p95 2.3 ms; dossier 1.8 ms. Same order, under any budget.
- **50k pan.** Re-run p95 2.6 ms (atlas-probe) / 4.3 ms (stress); dossier 1.5/5.1 ms. All well under 8 ms.
- **50k + 51 studies.** Re-run p95 2.8 ms; dossier 2.2 ms.
- **Stress 50k + 51 + 500.** Re-run p95 4.3 ms at DPR 1, 4.3–4.6 ms at DPR 2; dossier 5.1/4.7 ms. Confirmed.
- **4× CPU.** Re-run p95 13.1 ms (DPR 1) / 13.3 ms (DPR 2); dossier 12.4/14.1. Confirmed within noise.
- **Long tasks during pan.** 3 of 4 DPR-2 runs and both DPR-1 runs recorded 0 long tasks; one DPR-2 run saw a single 64 ms task. See §3.5.
- **Study add.** Re-run p50 48.0–48.5 ms, p95 86.3–93.1 ms, max 102–117 ms, 50-add total 2.38–2.41 s. The dossier's 48.2/90.7/2.38 s is accurate. The 2.4 s monolithic task is real and unavoidable in the current synchronous loop.
- **Load 50k.** 9–12.3 ms. Exact.
- **Post-GC stress heap.** 62.4 MB; dossier 61.9. Confirmed. Non-GC heap is unstable (82–368 MB across runs), so the dossier's insistence on post-GC measurement is correct.
- **CPU per interaction-second.** `compare-perf.json` reproduces 0.230/0.320 pan task/s and 0.155/0.209 crosshair task/s for Atlas, 0.472/0.724 and 0.371/0.420 for reference. The per-MP ratios (≈2.3×/2.6×) calculate correctly.

### 2.5 Accessibility failures (excluding the false focus-ring item)

- **Light text contrast.** Axis `#6E797F` on `#F1ECE1` = **3.79:1**; legend `#68747B` on `#F7F4EC` = **4.37:1**; change `#177F63` = **4.49:1**; demo chrome `#5C6C77` on `#10161C` = **3.35:1**. All exact. The light `--faint` `#988F7F` on `#F7F4EC` is **2.91:1** — an additional failure the dossier does not list.
- **Target sizes.** `chart-legend__toggle` is **20×16**; `pane-indicator__menu` is **17×15**; tools are 28×28 at 320 (32×29 at 1440). The 24×24 AA failure and 44×44 touch shortfall are real; the 17×15 menu is another example.
- **Focus order.** The chart host is focusable and deep in the shell; it is the **33rd actual Tab stop** (the static focusables list places it 36th; three preceding entries are skipped or not tabbable). A skip link or earlier position is still justified.
- **Live-region verbosity.** `_announce` writes a full OHLC string on every value change; `atlas-probe.keyboard` shows the text changing on each arrow press. No coalescing.
- **Missing semantic mirror.** 0 `<table>` elements in the host; canvases are `aria-hidden`; no `aria-roledescription`, `aria-describedby`, or `aria-keyshortcuts`; `role="application"` with a generic core label. A10 is real.
- **Axe.** Scoped host: 0 violations, 21 contrast + 1 ARIA incomplete. Full page: 3 violations (`aria-allowed-role` minor, `color-contrast` 17 nodes, `page-has-heading-one` moderate), 21 contrast incomplete. Dialog: 3 violations (6 contrast nodes, duplicate banner, duplicate contentinfo). The dossier's counts are right.
- **Keyboard model.** Pan/zoom/inspect/draw/undo, Escape, modal trap/restore, and the form-field guard all reproduce. The “20 Tabs” figure is 8 logged samples (§3.7).

### 2.6 Reliability

- **Pointer cancel** stops the drag (firstBar stays at 1902.14; cursor returns to crosshair). **Window blur** likewise (1897.49).
- **Resize** coalesces: 1200×800 is a no-op (resizeCount stays 2), 900×700 increments to 3, 1440×960 to 4; right-edge pinning preserves the visible end (firstBar shifts by the width delta, 50350 → 50294.83).
- **DPR change** updates backing 1070×852 → 2140×1704 with CSS unchanged.
- **Reload** restores drawings/studies/spacing; theme resets to dark because the demo owns it. Correctly labelled.
- **Storage write failure** is tolerated (`try/catch` at `chart.ts:884–898`); chart constructs, drawing exists in memory, lost on reload.
- **Storage read failure** is reproduced: `localStorage.getItem` throwing prevents construction (0 chart, 0 canvases, two `SecurityError`s). The unguarded reads are at `chart.ts:840,853`. This is the dossier's most important reliability blocker and it is real.
- **Destroy** leaves 0 canvases/0 live regions, no errors.
- **Touch.** Real CDP touch pan works (1855 → 1814.46); the `setPointerCapture` “No active pointer” errors come from synthetic pointer dispatch, not real touch.

---

## 3. Round-1 claims rejected or weakened (all resolved by the revision)

The round-1 findings below are retained for audit. The revised artifact corrects each; the only residual is the `1914.46`/`1814.46` typo noted in §0.2.

### 3.1 Resolved: light focus ring 1.93:1

The round-1 dossier stated “Focus ring | Fixed `#7FB4FF` 2 px inset | Light background contrast is 1.93:1” and marked A8 ❌ / I10 ❌. The revised dossier records the actual theme-aware token: light `#2F6EB5` = **4.27:1** on the app and **4.75:1** on the chart, dark 9.23, HC 14.3, colorblind 14.46; A8/I10 are ✅ and T12.2 has no focus-ring fix. Verified live.

### 3.2 Resolved: chart host is the “36th tab stop”

The revised dossier states the host is **Tab press 33** and the 36th entry in the static focusables list; this matches the 60-press trace and the static query. The finding (too deep, no skip link) stands.

### 3.3 Resolved: clock diff “12×9 px / 0.006%”

The revised dossier records the **27×9** bounding box at (1373, 941), **148 pixels = 0.0107%** of the 1440×960 frame. Verified from the current `shot-initial.png` vs `repro-initial.png`. The clock-only conclusion is unchanged.

### 3.4 Withdrawn: 50k-only post-GC heap “7.5 MB”

**This round-1 finding was wrong and is withdrawn.** My review probe assigned `result.heapAfter50k = await heap()` twice; the second assignment ran after the 50-study loop and overwrote the 50k-only reading, so the published 62.2 MB was the **after-studies** value. A corrected probe (single assignment, same post-GC / 400 ms settle / fixture-retained method) reproduces **8.0 MB** after 50k bars, matching the revised dossier's clean re-run. The same corrected run gives 62.8 MB after 50 studies and 62.4 MB after 500 drawings; the dossier's 62.2–62.4 MB stress figures match within noise.

The revised dossier's dual record — clean 8.0 MB and conservative/after-studies 62.2 MB with a footnote explaining the probe bug — is **acceptable**. It states the method, keeps a conservative bound, and makes no unsupported “studies add ~54 MB” claim. The 150 MB budget passes on either number.

### 3.5 Resolved: “no long tasks during pan”

The revised dossier records the typical zero and the single 64 ms DPR-2 outlier, and defines a policy: median 0 tasks >50 ms across five runs, one >50 ms outlier allowed only if p95 render stays in budget, fail on any task >100 ms or two outliers. That matches the observed distribution and removes the round-1 ambiguity.

### 3.6 Resolved: evidence citations

- Storage-read failure is now cited to `atlas-probe.json` (`storageFailure`) as E17b, with the explicit note that `reliability.mjs` tests only `setItem`.
- Real touch-pan success is `touch.log`; `mobile.log`'s synthetic `touchPan` row is explicitly discarded/captioned.
- The dialog trap is recorded as **8** logged samples.

All three corrections are present in §2.2, §2.5, §8.3, §9.1, and A7.

### 3.7 Resolved: discarded logs, faint, menu, axe wording

- `contrast-dom.log` and `reduced.log` are explicitly listed as discarded probes in §2.5; A14 remains ⚠️.
- Light `--faint` 2.91:1 and the 17×15 `pane-indicator__menu` are now in §4.2, A11, A13, E23, and §13.2.
- The axe text now says 21 DOM nodes whose contrast axe cannot resolve, with canvas pixels out of scope.

### 3.8 Confirmed but environment-specific

- Firefox is an environment failure, not an Atlas defect. It must be run in the official Playwright image before the browser matrix can be called green.
- Real iOS/Android webviews, GPU/driver AA variance, fractional DPR (1.25/1.5), and screen-reader quality remain unverified. These do not invalidate the blockers; they bound the claims.

---

## 4. Blocker table with owning track

Severity reflects the effect on the T12 quality gate, not on the analysis.

| ID | Blocker | Reproduced by verifier? | Severity | Owning track | Required fix | Gate |
| --- | --- | --- | --- | --- | --- | --- |
| B1 | `localStorage.getItem` throw prevents chart construction (two `SecurityError`s, 0 canvases) | **Yes**, `atlas-probe` rerun | High | **T10** persistence + **T12.4** regression test | Wrap both reads in `try/catch`; fall back to empty document; test quota/disabled/sandboxed/corrupt/wrong-version | T12.4 |
| B2 | Light-theme canvas/DOM text below 4.5:1: axis 3.79, legend 4.37, change 4.49, light faint 2.91; dark chrome 3.35 also fails | **Yes**, token math + pixels | High | **T09** theme tokens + **T12.2** gate | Raise muted/faint/up/down to ≥4.5 on their real backgrounds; token test per pair; axe page gate | T12.2 |
| B3 | Two axis labels overlap at the main/RSI boundary in the committed light capture (`50.00`/`50.00%`) | **Yes** in `shot-theme-light.png`; not in the minimal probe | High | **T02** scale/tick policy + **T12.1** detector | Tick-collision/priority policy in the scale model; instrumented `fillText` overlap assertion; record the exact verify scenario | T12.1 |
| B4 | Touch targets below 24×24: legend toggle 20×16, indicator menu 17×15; 28×28 tools miss 44×44 touch | **Yes** | Medium | **T09** chrome + **T12.2** gate | Enlarge or add hit slop to ≥24; 44 on touch; DOM geometry test at 320/390 | T12.2 |
| B5 | No semantic data mirror; `role="application"`; verbose live region; host label not updated in core | **Yes** | Medium | **T12.2** (+ T09 label builder) | Offscreen table/summary for the visible range; coalesce announcements (~150 ms); label builder for symbol/timeframe/type/price; skip link | T12.2 |
| B6 | DPR capped at 2; desktop DPR 3 and mobile 2.625/3 are CSS-upscaled | **Yes** | Medium | **T03** render/DPR | Exact hpr/vpr per T03; pixel-area budget; expose `degraded`; flip DPR-3 golden expectation when fixed | T12.4 |
| B7 | 50-study add is one 2.4 s task; single add p95 86–93 ms vs 100 ms budget | **Yes** | High | **T05** study runtime + **T12.3** budget | Chunk/time-slice or worker the evaluation; first pane immediately; p95 ≤50 ms, batch ≤1 s, no task >100 ms; identical final goldens | T12.3 |
| B8 | Firefox unavailable; real iOS/Android webviews unmeasured | **Environment reproduced** | Medium (coverage) | **T12.4** | Official Playwright image for Firefox; BrowserStack/LambdaTest for 2 devices each; safe-area + 44 px | T12.4 |
| B9 | Demo bundle leaves 9.7 KiB (1.7%) headroom; core gzip budget not enforced by `check-size.mjs` | **Yes** | Medium | **T12.3** + **T13** | Raise to 600 KiB with a written cap or split demo chrome; add `src/browser.ts` min/gzip/brotli gate | T12.5 |
| B10 | **Light focus ring 1.93:1** | **No — rejected** | None | **T09** (no work) | Remove from A8/I10/gap map; keep a mixed-theme note only if hosts may override the shell token | — |
| B11 | No `visibilitychange` handler; no resume invalidation; hidden timers keep running | **Yes** (source + probe) | Low/Medium | **T00.2** lifecycle + **T12.4** | Pause timers/replay when hidden; one full invalidation on resume; hidden→visible test | T12.4 |

**Round-1 plan risks closed by the revision:** `@playwright/test` and a `tests/visual` layout are now a T12.0 prerequisite; the changed-file → Tier-A selector and fallback rule are in §5.2; baseline storage is decided in §10.4; the 1.25 DPR claim is deferred to T03/U5; single-study uses a 50 ms remediation gate with a 100 ms ceiling; the 4× DPR-1 ceiling is 20 ms. **Remaining implementation risk:** the selector, budgets, and bundle gate must actually be built and exercised in T12.0/T12.3/T12.5.

---

## 5. CI, golden, accessibility, and performance plan assessment

### 5.1 Golden strategy — sound, needs harness plumbing

**Strengths.**

- Pins every nondeterminism source: seeded fixture, frozen clock, timezone, locale, viewport, DPR, font, animations, crosshair, toasts, wait signal, clip, build SHA.
- Per-engine baselines (`<engine>/<dpr>/`) with `engineVersion`, OS, and `fontHash` — the only defensible way to use exact matching.
- Explicit masks for clock/frame stats/toasts/caret/onboarding/scrollbars/transitions/pulse, with a hard rule that no mask covers plot/axes/legend values/pane headers.
- Manifest v2 includes the metadata the current manifest lacks; diff artifacts (`actual/expected/diff/report.json`) and 30-day retention are specified.
- Update workflow requires the `visual-change` label and a chart/render reviewer; CI never writes baselines. This is the right governance.
- Matrix math is consistent: A 79 + B 44 = 123 Chromium; C 18 WebKit + 9 Firefox + 8 mobile = 158 total.
- Scenario IDs are stable strings, not timestamps.

**Round-1 gaps — resolved in the revision.**

- `@playwright/test`, the `tests/visual` layout, and projects are now explicit T12.0 prerequisites; `playwright-core` is acknowledged as insufficient.
- The changed-file → Tier-A selector is defined in §5.2 with an unknown-change fallback to all Tier A and a unit test.
- Baseline storage is decided in §10.4 (Tier A committed, Tier B/C and alternate engines to LFS above 20 MB or 1 MB/file).
- The contradictory 1.25 DPR claim is removed from the matrix and explicitly deferred to T03/U5.
- The test font now carries an OFL license/hash requirement, and a missing font fails the compare.
- The smoke lane now fails on any console/pageerror rather than only collecting `finalErrors`.

### 5.2 Tolerance policy — defined and mostly justified

- Same-engine exact (0 pixels, 0 px geometry) is supported by the byte-identical captures.
- Cross-engine 0.75% >8 / 0.4% >32 is supported by measured 0.396%/0.266% (DPR 1) and 0.296%/0.222% (DPR 2); the dossier's rejection of a 0.1% threshold is correct.
- Responsive overlap/clipping rules and the “never pixel-gate live reference platform” rule are right.
- **Round-1 weakness resolved:** the cross-engine row now caps max channel at **64** and adds axes/legend/last-bar region bounds (≤0.25% >8, 0 px bbox shift, no missing primitive), so a handful of 255-diff pixels or a missing candle row cannot hide under the global percentage. The measured cross-engine max is 218; a raw cross-engine compare therefore fails the cap by design, and per-engine baselines remain the default.
- **Round-1 weakness resolved:** a missing test font now **fails** the comparison rather than comparing fallback metrics.

### 5.3 Accessibility plan — comprehensive; round-1 issues resolved

- The A1–A20 checklist and the ten-test plan (axe, AX snapshot, keyboard, focus, targets, live-region, contrast tokens, reduced motion, responsive overlap, semantic mirror) are a credible regression suite; the `fillText` instrumentation in §6.3 is the right way to catch the E19 class.
- **Round-1 issues resolved:** the focus-ring blocker is removed; T12.2 keeps only a verification assertion (4.27/4.75, no token change). Light `--faint` 2.91:1 and the 17×15 `pane-indicator__menu` are now in the target/contrast tests. The Tab-order test records press 33. The semantic-table test asserts visible-range rows/columns and ≤1/s updates. A14 remains ⚠️ until a real reduced-motion runtime test exists, and the false `reduced.log` is discarded.

### 5.4 Performance plan — method and budgets now aligned

- Warm-up 20, measure 200 (pan) / 100 (crosshair), p50/p95/p99/max, DPR 1/2, 4× nightly, post-GC only, no retries, median of 5, self-hosted reference runner: this is the correct shape for a noisy browser metric.
- The dossier correctly refuses to gate on headless rAF cadence (vsync-locked at 16.7 ms even at 4×) and uses render/CPU/long tasks instead.
- The budget table is internally consistent with the measurements (8 ms vs 5.1; 12 ms vs 4.7; 150 MB vs 62.4).
- **Round-1 adjustments resolved:** the 4× DPR-1 ceiling is now 20 ms (measured 12.4–13.1); single-study uses a 50 ms remediation gate with a 100 ms stop-the-line ceiling; the long-task policy is median 0 across five runs, one >50 ms outlier allowed only if p95 stays in budget, fail on >100 ms or two outliers. The memory method (post-GC, 400 ms settle, fixture retained) is recorded.
- **Remaining implementation dependency:** `input-to-paint` and per-layer paint counters are listed but not exposed by `chart.stats` today; T12.3 must add the instrumentation before asserting them.

### 5.5 CI lanes — plausible and correctly tiered

- Fast (<5 min): typecheck/lint/unit/integration/bundle size. Unit is 3.2 s; `demo:check` is ~2 min; the target is credible.
- Browser smoke (<8 min), Visual PR (<10), Visual full (<20), A11y (<10), Perf (<20, nightly), Cross-browser (<30), Mobile (weekly), Release (manual + automated). The allocation matches the measured runtimes.
- Browser pins, manifest engine/version, Linux font image, macOS goldens, and “real devices weekly” are all specified.
- The “A11y” lane is merge + nightly, but the contrast/target/keyboard items are cheap enough for the PR lane; consider moving the token and target checks to the Fast lane to avoid landing regressions for a day.
- **Resolved:** §10.4 now records the quarantine owner, issue link, first/last failure, and retry count, and the baseline storage/LFS rule.

---

## 6. Six-phase implementation plan assessment

The plan is T12.0–T12.5, ordered with dependencies and gate mapping. It is implementable and correctly refuses to encode current defects (do not start T12.3 before T03 exact DPR and T09 tokens). The round-1 ownership gaps are closed.

| Phase | Work | Depends on | Ownership check |
| --- | --- | --- | --- |
| T12.0 Harness foundation | `@playwright/test` + config/projects; fixture registry; frozen clock; test font with license/hash; `data-testid`; paint-ready; manifest v2; changed-file selector; baseline storage | — | **Resolved:** `@playwright/test`, `tests/visual`, selector, and baseline decision are explicit; zero-console acceptance |
| T12.1 Golden matrix | Tier A/B, masks, diffs, baselines, update workflow, `fillText` detector, E19 scenario | T12.0, **T02**, T04, T08 | **Resolved:** T02 added for tick/collision policy; T12.1 owns the detector and scenario metadata |
| T12.2 Accessibility | T09 contrast/targets/labels; T12 semantic mirror, coalescing, axe/keyboard/semantic-table gates | T12.0, **T09**, **T02** | **Resolved:** focus-ring work removed; T09 owns tokens/targets/labels; T12 owns the gates |
| T12.3 Performance | Budgets JSON, harness, T05 study chunking, paint counters, input-to-paint, post-GC memory, core bundle gate | T12.0, **T05**, **T03** | **Resolved:** T05 owns the worker seam; heap method recorded; budgets aligned |
| T12.4 Browser/reliability | WebKit/Firefox CI, mobile cloud, T10 storage-read guard, pointer-capture, T00.2 visibility, DPR 2.625/3, safe area | T12.0, T03, **T00.2**, **T10** | **Resolved:** T00.2/T10 added; Firefox is a CI-image task |
| T12.5 CI/release | Workflows, lanes, artifacts, dashboards, quarantine, release checklist, demo/core caps | T12.1–T12.4, **T13** | **Resolved:** T13 named; demo/core caps decided |

**Tolerance policy:** present and specific (§5.3). It answers “what passes” and “when”, is tied to measured noise, and now includes max channel ≤64, region bounds, and a missing-font failure.

**Proprietary assets:** the plan is clean. It explicitly says reference platform screenshots are inspected locally and not committed; all captures live under git-ignored `.parity-evidence/`; no target asset appears in `git status` or `git ls-files`. The only committed reference material is behavioral prose/constants.

**Phase-ownership verdict:** compliant with the requested **T00.2/T02/T03/T09/T12/T13** mapping. B1→T10/T12.4, B2/B4→T09/T12.2, B3→T02/T12.1, B7→T05/T12.3, B11→T00.2/T12.4, B6→T03/T12.4. Implementation may proceed subject to the phase dependencies in §0.3.

---

## 7. Round-1 required fixes — status

All ten fixes are applied and verified in §0.1. No further analysis changes are required.

| # | Fix | Status |
| --- | --- | --- |
| 1 | Focus ring | Applied. 4.27/4.75 recorded; A8/I10 pass; T12.2 has no token work. |
| 2 | Memory | Applied. Clean 50k-only **8.0 MB** reproduced with the corrected probe; stress 62.2–62.4 MB; method recorded; dual record accepted. The round-1 “not reproducible” finding is withdrawn. |
| 3 | Owners | Applied. B1→T10/T12.4, B2/B4→T09/T12.2, B3→T02/T12.1, B7→T05/T12.3, B11→T00.2/T12.4, B6→T03/T12.4; T02/T00.2/T10 dependencies added. |
| 4 | Counts | Applied. Tab 33 / static 36; clock 27×9 / 0.0107%; dialog 8 samples. |
| 5 | Evidence attribution | Applied. `atlas-probe` `storageFailure`; `touch.log` vs `mobile.log`; `contrast-dom`/`reduced.log` discarded. |
| 6 | Light contrast / axe | Applied. `--faint` 2.91 and 17×15 menu added; 21 DOM-node wording. |
| 7 | Harness | Applied. `@playwright/test`, baseline storage, selector, 1.25 removed, zero-console. |
| 8 | Tolerance | Applied. Max channel ≤64, region bounds, missing-font fail. |
| 9 | Budgets | Applied. 4× 20 ms; 50 ms target / 100 ms ceiling; long-task policy. |
| 10 | Bundle | Applied. 600 KiB demo cap; core min/gzip/brotli gate; `core-size.json` retained. |

**Only residual:** the editorial `1914.46` → `1814.46` touch value in §2.5/§8.3 (§0.2). Non-blocking.

---

## 8. Residual unknowns: accepted, narrowed, or rejected

| ID | Unknown | Decision | Reason |
| --- | --- | --- | --- |
| U1 | reference platform dark palette | **Accepted** | Not needed for the light-theme quality bar; do not claim dark parity. |
| U2 | reference platform 50k/50/500 | **Accepted, narrowed** | The comparison is at ~120 visible bars; use it for order-of-magnitude headroom only, not parity. |
| U3 | Real iOS/Android webviews | **Accepted as a coverage gap** | Emulation reproduced the DPR cap and targets but not safe areas/momentum/GPU. Keep B8 open. |
| U4 | Firefox canvas/DPR | **Accepted as environment** | Launch failure reproduced; must be green in the official Playwright image before the matrix is called green. |
| U5 | Fractional DPR 1.25/1.5 | **Accepted** | T03 owns exact hpr/vpr; add the scenarios when T03 lands. The contradictory §5.1 mention is fixed in this revision. |
| U6 | Exact E19 reproduction | **Accepted, but the detector is required** | The committed capture is reproducible; the minimal probe is not. T12.1 must record the scenario and add the `fillText` overlap assertion. |
| U7 | Screen-reader behavior of `role="application"` + live region | **Accepted** | Automated AX cannot judge announcement quality; the manual script is the gate. |
| U8 | GPU/driver AA variance | **Accepted** | Per-engine/version/OS/font baselines and a waiver path are the correct mitigation; verify on the pinned CI image. |
| U9 | 50-study batch realism | **Accepted** | The batch is the stated gate; chunk it regardless. |
| U10 | Theme ownership in the demo | **Accepted, narrowed** | Demo storage owns theme; chart `setTheme` is not persisted. Separate in T09/T10. |
| U11 | Legal/provenance | **Accepted** | No target asset is tracked; keep the evidence tree git-ignored and review before any baseline is committed. |

Additional accepted limitations of this review: no live reference platform re-probe (retained captures/structure JSON inspected), no screen reader, no real mobile devices, no Firefox run, no independent `determinism.mjs` (Atlas byte hashes and pixel diffs were recomputed instead). None of these changes the Gate A verdict.

---

## 9. Clean-room and workspace

- `git status` shows only `docs/parity/README.md` modified and `T02-scales.md` / `T12-quality.md` / this `T12-analysis.md` untracked. No source, test, config, or app file was touched.
- No `.png` is tracked under `docs/`; `.parity-evidence/` and `dist/` are git-ignored. No reference platform screenshot or asset is committed.
- `demo:check` regenerated ignored `dist/` screenshots and the manifest. That is a build artifact, not a source change; the diff against `repro-initial.png` uses the regenerated capture.
- Temporary probes and JSON are under `.parity-evidence/t12-review/`; the author's evidence under `.parity-evidence/verify-t12/` was not overwritten.
- This review contains behavior descriptions and short constants only; no target code, screenshot, or wording was copied into Atlas.

---

## 10. Final disposition

**PASS — Gate A final.**

The analysis establishes a real, reproducible quality baseline and a credible CI/golden/a11y/perf design. The high-severity blockers — storage-read crash, light-theme contrast, axis-label collision, 50-study stall, missing semantic mirror, sub-24 px targets, 2× DPR cap — are independently confirmed and correctly owned. The determinism, cross-engine, font, performance, browser-matrix, tolerance, budget, and bundle measurements are accurate to the stated environment.

The round-1 conditions are closed: the false focus-ring blocker is removed, the 50k heap row is reproduced at 8.0 MB (my earlier 62.2 MB was the after-studies value from a probe bug), T02/T00.2/T10 ownership and dependencies are present, and the count/citation/tolerance/harness/bundle corrections are applied.

**Remaining Gate A blockers:** none. The implementation blockers B1–B9 and B11 remain real and are owned by T10/T09/T02/T05/T03/T00.2/T12.4; T12 gates them. One editorial typo (`1914.46` → `1814.46` in §2.5/§8.3) is non-blocking.

**May T12 proceed?** **Yes.** T12.0 may start immediately; T12.1–T12.5 follow the dependencies in §0.3. The product fixes remain with T10, T09, T02, T05, T03, T00.2, and T12.4/T12.5 gate them. No new live reference platform capture is required.

**Residual unknowns:** §8 and §0.4; all are accepted as bounds on the claims (reference dark palette, reference 50k dataset, real devices, Firefox until the CI image is green, fractional DPR after T03, exact E19 scenario, screen-reader quality, GPU AA, 50-study realism, demo theme ownership, legal/provenance).

**Repro commands.** Author's: §13.3 of `T12-quality.md`. Verifier's: `.parity-evidence/t12-review/{stress-perf-rerun,stress-dpr2-repeat,atlas-probe-rerun,a11y-probe,memory-probe,touch-probe,tab-trace}.mjs`; raw results in the same directory. `pnpm --filter @terminal/charts test:unit`, `demo:size`, and `demo:check` were run directly.
