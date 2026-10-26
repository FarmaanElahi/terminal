# T12 — Goldens, accessibility, performance, browser matrix

**Status:** final Gate A PASS; T12.0 implemented (Gate B re-check pending)  
**Owner:** T12 research (analysis-only round)  
**Verifier:** Gate A reviewer — PASS (2026-10-24)  
**Roadmap:** `docs/18-production-grade-roadmap.md` (F8, P6)  
**Execution board:** `docs/19-reference-platform-parity-execution.md` (T12)  
**Gate A review:** `docs/parity/reviews/T12-analysis.md` (CONDITIONAL PASS; fixes 1–10 applied; final PASS 2026-10-24)  
**Baseline:** `0392189` for the gap map; chart code unchanged since `215cf03`; docs HEAD `e9205bc`  
**Measurement build:** `packages/charts/dist/atlas-chart.html` (566.3 KiB, built 2026-10-24)  
**Local-only evidence:** `.parity-evidence/verify-t12/` (git-ignored; no target assets committed)  
**Clean-room:** behavior and measurements only. Reference platform screenshots were inspected locally and are not committed. No source, test, config, app, or capture file was modified.

---

## 1. Scope and questions

### In scope

- The measurable visual and interaction quality bar: chart types, axes, crosshair,
  drawings, studies, panes, themes, at fixed viewport and DPR.
- A deterministic golden-image strategy that survives CI, fonts, DPR, and browser
  differences.
- Accessibility semantics and a regression test plan for a canvas chart.
- Performance budgets at 50k bars / 50 studies / 500 drawings, including DPR and
  CPU throttle.
- Browser and mobile-webview matrix, and the parts that cannot be automated.
- Reliability under resize, visibility, pointer cancel, reload, storage failure.
- CI lane design: what must fail the build and what remains human review.

### Out of scope

- Implementing any fix in this round.
- Re-deriving chart-type semantics (T04), drawing geometry (T08), study math
  (T05), UI chrome parity (T09), persistence model (T10), or release cutover
  (T13). T12 measures and gates those tracks; it does not replace their specs.
- Treating reference platform as a pixel source. The live site is not reproducible and
  its data changes between loads (§2.3, E8).

### Questions

| # | Question | Answer location |
| --- | --- | --- |
| Q1 | What is reference platform's visual/interaction quality bar? | §3.1–§3.4 |
| Q2 | How do we make goldens deterministic and non-brittle? | §5 |
| Q3 | What accessibility semantics and tests are required? | §6 |
| Q4 | What are comparable frame budgets, and what should be measured? | §7 |
| Q5 | Which browsers/webviews differ, and how? | §8 |
| Q6 | What breaks on resize, visibility, cancel, reload, storage failure? | §9 |
| Q7 | What must CI catch, and what stays manual? | §10 |

### Method

1. Static source read of the chart, renderer, demo, tests, CI, and existing
   evidence at `215cf03`/`e9205bc`.
2. Controlled live probes of `#reference-documentation in headless
   Chromium 156 at 1440×1000, DPR 1, `en-US`, `UTC`, anonymous.
3. Controlled Atlas probes against the built `file://` page at 1440×960 and
   mobile device descriptors, DPR 1/2/3, with 2k and 50k bars, 50 studies, 500
   drawings, CPU 4×.
4. Determinism experiments: repeated screenshots in the same page, across
   reloads, across DPRs, across Chromium/WebKit, and against live reference platform.
5. Public documentation for the reference platform Charting Library accessibility
   contract and the Lightweight Charts accessibility plugin.

---

## 2. Evidence

### 2.1 Measurement environment

| Item | Value |
| --- | --- |
| Host | Apple M5, 16 GB, macOS 27.0.1 |
| Browser (primary) | Chromium 156.0.8078.4 via Playwright 1.64.1 |
| Browser (secondary) | WebKit 27.2 via Playwright 1.64.1 |
| Browser (unavailable) | Firefox 157.0 — launch failed, §8.1 |
| Atlas viewport | 1440×960 (chart host 1070×852); mobile descriptors Pixel 7 / iPhone 13 / iPad 7 |
| Atlas fixture | Deterministic demo feed, 2,000 bars (`NVDA` 1D) unless stated; synthetic 50k fixture for stress |
| reference platform viewport | 1440×1000 (pane 970×891); anonymous, no account, no saved layout |
| Timezone / locale | `UTC` for raw timestamps, `America/New_York` for Atlas session runs, `en-US` |
| CPU throttle | CDP `Emulation.setCPUThrottlingRate` 1× and 4× |
| Raw evidence | `.parity-evidence/verify-t12/*.json`, `*.log`; screenshots local-only |

### 2.2 Evidence ledger

| ID | Claim | Evidence | Authority | Confidence | Limitations |
| --- | --- | --- | --- | --- | --- |
| E1 | reference platform chart widget is 7 canvases (pane base/top, price-axis base/top, time-axis base/top, corner); page total 21 canvases | `reference-structure.json` | `controlled-replay` | observed | Anonymous public chart; watchlist adds unrelated canvases |
| E2 | reference platform pane is 970×891 at 1440×1000; price axis 64 px, time axis 28 px | `reference-structure.json` | `controlled-replay` | observed | One viewport/theme |
| E3 | reference platform light tokens: bg `#FFFFFF`, grid `#D1D1D1`, up `#089981`/wick `#92D2CC`, down `#F23645`/wick `#F7A9A7`, crosshair `#9C9C9C` | `reference-stable-1.png`, `reference-crosshair-a.png` pixel histograms | `controlled-replay` | observed | Dark theme not reachable anonymously |
| E4 | reference platform crosshair is dashed, snaps to a bar, updates legend OHLC, shows price/time chips; a ~1.2 s press-and-hold opens a detailed OHLC/volume popup | `reference-crosshair-a.png`, `reference-hold.png`, `reference-probe4.json` | `controlled-replay` | observed | Timing threshold inferred from 1.2 s hold |
| E5 | reference platform has no Tab stops in the chart page until `Alt+Z`; `Alt+Z` enters a keyboard navigation mode, after which Tab/arrow moves focus and Enter activates | `reference-probe2.json` tab order, `altz.log`, `reference-altz.png` | `controlled-replay` | observed | Public site, not the embeddable widget |
| E6 | reference platform exposes the chart as `role="region"` named “Chart #1”; the pane canvas has `aria-label="Chart for BATS:AAPL, 1 day"` but no tabindex/role; 26 `aria-live` nodes exist elsewhere on the page | `reference-probe2.json`, `reference-probe3.json` | `controlled-replay` | observed | AX tree of the full app, not only the chart |
| E7 | reference platform at DPR 1/2 ran pan/crosshair/zoom with no long tasks; 4× CPU still produced 16.7 ms rAF cadence | `compare-perf.json`, `reference-probe2.json` | `controlled-replay` | observed | Headless rAF is vsync-locked; CPU time is the useful signal |
| E8 | Live reference platform pixels and data are not reproducible: a 20×18 px badge differed on 0.037% of pixels between captures, and the visible quote changed across loads (266.80 → 347.73 → 294.30) | `determinism.json`; `reference-crosshair-a.png`, `reference-drawing.png`, `reference-hold.png` | `controlled-replay` | observed | Market data and widget state are external |
| E9 | Atlas renders 4 canvases at 1070×852 DPR 1; backing exactly 2140×1704 at DPR 2; at DPR 3 the backing stays 2140×1704 (fixed 2× cap) while the screenshot is 3×, i.e. CSS upscaling | `atlas-probe.json`, `determinism.json`, `dpr3.json` | `controlled-replay` | observed | Chromium; WebKit same at DPR 1/2; DPR 3 not separately re-probed in WebKit |
| E10 | Atlas host is `role="application"`, `tabindex="0"`, named, with a polite/atomic live region; canvases are `aria-hidden`; AX tree has 0 canvas nodes and 1 application node | `atlas-probe.json`, `ax-tree.log`, `ax-tree2.log` | `controlled-replay` | observed | Demo sets the host label; core default is generic |
| E11 | Atlas chart host passes axe with 0 violations; axe reports 21 DOM nodes whose contrast it cannot resolve (canvas pixels are out of scope); full page has 3 violations and the settings dialog has 3 more | `axe-scoped.log`, `axe-nodes.log`, `axe-dialog.log` | `controlled-replay` | observed | axe-core 4.10.2; “incomplete” is not a pass for canvas content |
| E12 | Atlas keyboard supports pan, zoom, bar inspection with live announcements, keyboard drawing, undo, modal focus trap/restore, and shortcut guarding in form fields | `atlas-probe.json`, `a11y-interaction.log` | `controlled-replay` | observed | Keyboard-only, no screen reader in the loop |
| E13 | Atlas stress (50k bars, 51 studies, 500 drawings) renders pan p95 4.3–5.1 ms at DPR 1 and 4.3–4.7 ms at DPR 2; 4× CPU p95 12.4–13.3/14.1 ms; long tasks during pan are typically 0, with one 64 ms outlier observed in one of five DPR-2 runs | `stress-perf.json`, review reruns | `controlled-replay` | observed | Headless; no GPU/presentation measurement; treat the outlier as a GC event, not a steady-state cost |
| E14 | Atlas goldens are byte-identical across 3 captures and 2 reloads at DPR 1/2/3; reproducing `shot-initial.png` differs only in a 27×9 px clock region (148 pixels, 0.0107%) | `determinism.json`, `repro-initial.png` | `controlled-replay` | observed | DPR 3 is a 2× canvas upscaled to 3×; Chromium/macOS only; clock is live |
| E15 | Chromium↔WebKit Atlas diff is 0.64% of pixels >2/255 at DPR 1 (0.27% >32), 0.34% at DPR 2; screenshot geometry is identical | `eng-*.png`, `matrix.json` | `controlled-replay` | observed | WebKit headless, not Safari UI |
| E16 | Mobile DPR is capped at 2: Pixel 7 DPR 2.625 and iPhone 13 DPR 3 both get 2× backing; tool buttons are 28×28 and legend buttons 20×16; no safe-area handling. Real CDP touch pan works; synthetic pointer dispatch in `mobile.log` fails without an active pointer | `mobile.log`, `dom-probe.json`, `touch.log` | `controlled-replay` | observed | Playwright device emulation, not real devices; `mobile.log`'s synthetic `touchPan` row is not product evidence |
| E17 | Pointer cancel and window blur stop a drag; resize is coalesced and preserves viewport; DPR change updates backing; storage write failure is tolerated | `reliability.json` | `controlled-replay` | observed | Chromium only |
| E17b | `localStorage.getItem` throwing prevents chart construction (0 canvases, two `SecurityError`s) | `atlas-probe.json` (`storageFailure`) | `controlled-replay` | observed | Reproduced with an init-script shim; `reliability.mjs` tests only `setItem` |
| E18 | Current visual suite captures 65 screenshots at DPR 1 and records hashes, but has no baseline comparison, scenario metadata, DPR variants, or browser variants | `dist/visual-manifest.json`, `scripts/verify.mjs` | `shipped-artifact` | observed | The manifest hashes 65/65 current files, so it is internally consistent |
| E19 | Atlas commit light-theme capture contains two axis labels drawn on top of each other (`50.00` and `50.00%`) at the main/RSI pane boundary | `shot-theme-light.png`, crop `crop-collision2.png` | `shipped-artifact` | observed | Exact verify scenario is not recorded; see §14 U6 |
| E20 | Atlas docs already require deterministic fixtures, DPR 1/2, three viewports, and a golden manifest; no code implements the policy | `docs/02-rendering.md` §18, `docs/04-testing.md` §7, `docs/04-testing.md` §3.3 | `shipped-artifact` | observed | Doc test counts drift (203 vs current 300) |
| E21 | Charting Library documents `Alt+Z` keyboard entry, Tab/arrow navigation, WCAG 2.2 AA color claim, VoiceOver/Narrator/JAWS/NVDA support, and opt-in ARIA descriptions (English only) | reference platform accessibility docs | `external-service` | observed | Vendor claim; not independently audited |
| E22 | Lightweight Charts has no built-in accessibility and ships an opt-in plugin covering keyboard navigation, ARIA markup, and screen-reader announcements | Lightweight Charts a11y tutorial / v5.2.1 release | `external-service` | observed | Reference model, not the Advanced Charts product; the `dataScope: 'visible'` detail was not confirmed on the tutorial page |
| E23 | Light theme `--faint` is `#988F7F` on `#F7F4EC` = 2.91:1 (venue/exchange text); `pane-indicator__menu` is 17×15 | `dom-probe.json`, token math | `controlled-replay` | observed | Same light-token family as E11/B2; measured from CSS variables, not canvas pixels |

### 2.3 Live reference platform measurements

**Anatomy (1440×1000, DPR 1, anonymous):**

| Element | Value |
| --- | --- |
| Chart area origin | x=56, y=42 |
| Main pane | 970×891 |
| Price axis | 64×891, immediately right of pane |
| Time axis | 970×28, immediately below pane |
| Axis corner | 64×28 |
| Chart canvases | 7 (pane base/top, price-axis base/top, time-axis base/top, corner) |
| Page canvases | 21 (watchlist, mini widgets, ads) |
| Backing ratio | 1.000 at DPR 1 |

DPR behavior at 2× and 3× is already recorded in T03: pane `970×891 → 1940×1782` and `2910×2676`, with inline CSS matching the media box and `hpr`/`vpr` derived from the bitmap/media ratio (T03 §2.2, measured backing stores; §2.3). T12 re-used that evidence rather than re-probing it.

**Visual tokens (light theme, sampled from rendered pixels):**

| Token | reference platform | Contrast |
| --- | --- | --- |
| Background | `#FFFFFF` | — |
| Grid | `#D1D1D1` | 1.53:1 on white (decorative) |
| Text | `#000000` | 21.0:1 |
| Up body / wick | `#089981` / `#92D2CC` | 3.57:1 body on white |
| Down body / wick | `#F23645` / `#F7A9A7` | 3.90:1 body on white |
| Crosshair | `#9C9C9C`, dashed | 2.75:1 on white |
| Price-axis label font | ~11 px, system stack | — |

reference platform uses a two-tone candle (saturated body, pastel wick). Atlas deliberately uses one hue per direction. This is a visual-quality difference, not a correctness defect; it belongs in the reviewed golden set, not in a pixel-parity claim.

**Keyboard and accessibility model:**

- Before `Alt+Z`: 0 Tab stops inside the chart page; all toolbar buttons are
  `tabindex="-1"`.
- `Alt+Z` enters navigation mode; focus lands on the symbol button
  (`tabindex="0"`), and Tab/arrow moves through the toolbar; Enter activates.
- The focus ring is a high-contrast blue/red double ring around the focused
  control (`reference-altz.png`).
- The pane canvas is not focusable and has no `role`; only an `aria-label`.
- Charting Library docs state keyboard navigation is available (Alt+Z default,
  Tab with `accessible_keyboard_shortcuts`), color is WCAG 2.2 AA, and screen
  readers are supported, with optional `aria_crosshair_price_description` and
  `aria_detailed_chart_descriptions` featuresets (English only).

**Axe on the chart region:** 2 violations (contrast on the SELL button,
`image-alt` on the logo), 13 passes, 15 “incomplete” contrast nodes. The chart
canvas itself is invisible to axe.

**Frame/interaction CPU (headless, 0.86 MP pane):**

| Interaction | DPR | Task time / interaction-second | Per MP | Long tasks |
| --- | ---: | ---: | ---: | ---: |
| Pan | 1 | 0.472 s/s | 0.547 | 0 |
| Pan | 2 | 0.724 s/s | 0.837 | 0 |
| Crosshair sweep | 1 | 0.371 s/s | 0.429 | 0 |
| Crosshair sweep | 2 | 0.420 s/s | 0.485 | 0 |
| Wheel zoom | 1 | 0.169 s/s | 0.196 | 0 |
| Wheel zoom | 2 | 0.311 s/s | 0.360 | 0 |

At 4× CPU throttle the chart still held a 16.7 ms rAF cadence with no long
tasks. The public chart therefore has large headroom at its default dataset
(≈120 visible daily bars), but it is not a 50k-bar measurement.

### 2.4 Atlas measurements

**Render and memory (1440×960, production demo build):**

| Scenario | DPR | Render p50 | p95 | p99 | Max | Notes |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| 2k bars, pan | 1 | 1.1 ms | 1.8 ms | 2.1 ms | 4.1 ms | Full invalidation per step |
| 50k bars, pan | 1 | 1.1 ms | 1.5 ms | 1.6 ms | 1.6 ms | One volume study |
| 50k + 51 studies, pan | 1 | 1.8 ms | 2.2 ms | 2.3 ms | 2.3 ms | Separate probe |
| 50k + 51 studies + 500 drawings, pan | 1 | 2.8 ms | 5.1 ms | 8.5 ms | 8.5 ms | Stress probe |
| Same, 4× CPU | 1 | 6.5 ms | 12.4 ms | 14.9 ms | 14.9 ms | Stress probe |
| Same, DPR 2 | 2 | 2.5 ms | 4.7 ms | 7.8 ms | 7.8 ms | Stress probe |
| Same, DPR 2, 4× CPU | 2 | 6.8 ms | 14.1 ms | 17.3 ms | 17.3 ms | Stress probe |
| Crosshair update | 1 | — | 17.4 ms end-to-end | 17.6 ms | 17.9 ms | Includes one rAF wait; render 0.2 ms |
| Load 50k bars | 1 | — | — | — | 9–12 ms | Feed → store → prepared series |
| Add 50 studies | 1 | 48–48.5 ms each | 86–93 ms each | — | 102–117 ms | One 2.38–2.41 s long task |

**Memory, post-GC (method: `HeapProfiler.collectGarbage`, 400 ms settle, then
`Performance.getMetrics` `JSHeapUsedSize`; fixture retained by `chart.feed`):**

| State | Clean re-run | Review / conservative |
| --- | ---: | ---: |
| Empty chart | 2.8 MB | 2.8 MB |
| 50k bars, fixture retained | 8.0 MB | 62.2 MB* |
| + 50 studies (51 evaluations) | 62.2 MB | 62.7 MB |
| + 500 drawings | 62.4–62.7 MB | 62.4 MB |

\* The review's 62.2 MB “after 50k” is the **after-studies** value: its probe
assigns `heapAfter50k` twice, the second time after the study loop, so the
published JSON overwrote the 50k-only reading. It is retained as a conservative
upper bound. The clean 50k-only re-run is 8.0 MB with the fixture held by
`chart.feed`; earlier readings without the retention/settle method are not used.
No “studies add ~54 MB” attribution is made here; the jump to ≈62 MB occurs when
the 50 study evaluations are added, but exact attribution is not established.
Either number passes the 150 MB budget.

Without forced GC the same stress state reported 82–368 MB across runs, which is
retained garbage rather than live data. Any memory budget must specify post-GC
measurement, a settle delay, and the fixture-retention policy, otherwise the
number is not comparable.

The stress fixture adds 50 studies on top of the default volume band, so the
evaluations count is 51. The requirement is “50 studies”; the extra band makes
the measurement conservative.

**CPU per interaction-second (same protocol as reference platform):**

| Target | DPR | Pan task/s | Per MP | Crosshair task/s | Per MP |
| --- | ---: | ---: | ---: | ---: | ---: |
| reference platform | 1 | 0.472 | 0.547 | 0.371 | 0.429 |
| Atlas | 1 | 0.230 | 0.241 | 0.155 | 0.163 |
| reference platform | 2 | 0.724 | 0.837 | 0.420 | 0.485 |
| Atlas | 2 | 0.320 | 0.335 | 0.209 | 0.219 |

Atlas uses ≈2.3× less main-thread CPU per megapixel for pan and ≈2.6× less for
crosshair at DPR 1, and ≈2.5×/2.2× at DPR 2. Both figures include page chrome
(watchlist/sidebar on reference platform, workspace panel on Atlas), not only the chart
canvas. This is the most defensible “comparable budget” statement available
without a reference platform 50k dataset: Atlas has more headroom, not less, at
comparable pixel area.

### 2.5 Determinism experiments

| Pair | Identical pixels | >2/255 | >8/255 | >32/255 | Max channel | Region |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Atlas DPR 1, same page, 3 captures | 100% | 0% | 0% | 0% | 0 | none |
| Atlas DPR 1, 2 reloads | 100% | 0% | 0% | 0% | 0 | none |
| Atlas DPR 2, same page + reloads | 100% | 0% | 0% | 0% | 0 | none |
| Atlas DPR 3, same page + reloads | 100% | 0% | 0% | 0% | 0 | none |
| `shot-initial.png` vs fresh capture | 99.989% | 0.0107% (148 px) | — | — | 110 | 27×9 px clock only |
| reference platform, same page, 3 captures | 99.963% | 0.037% | 0.033% | 0% | 4–18 | 20×18 px badge |
| reference platform, fresh vs reload | 99.963% | 0.037% | 0.033% | 0% | 14 | same badge |
| Atlas Chromium vs WebKit, DPR 1 | 99.065% | 0.644% | 0.396% | 0.266% | 218 | text/edges |
| Atlas Chromium vs WebKit, DPR 2 | 99.528% | 0.337% | 0.296% | 0.222% | 218 | text/edges |

Conclusions:

1. **Same engine/version/OS/font set: exact match is achievable today.** There
   is no anti-aliasing noise in the Atlas canvas at DPR 1/2 in Chromium, and
   DPR 3 is deterministic but not a true 3× raster (see E9).
2. **Cross-engine: per-engine baselines or a tolerant structural compare.**
   A 0.1% threshold would fail legitimate WebKit output.
3. **Dynamic chrome must be masked, not tolerated globally.** The reference platform
   badge and the Atlas clock are tiny, but a global 0.1% threshold would hide
   real regressions elsewhere.
4. **Fonts are the largest portability risk.** The chart hardcodes
   `"Avenir Next", Avenir, "Helvetica Neue", Helvetica, Arial, sans-serif`
   (`renderer.ts:59`). Measured 12 px text width for `MMMMM 0123456789`:
   Avenir Next 125.76 px, Arial 120.05 px, Liberation Sans 116.35 px — a 7.5%
   spread, enough to move chips and labels. Linux CI without Avenir Next will
   not reproduce macOS baselines.

**Discarded probes (do not cite):**

- `contrast-dom.log` “light” section: the theme was not applied; its values
  duplicate dark. Light contrast is taken from the CSS tokens and
  `a11y-probe` instead.
- `reduced.log`: counts are inverted because the 0.01 ms reduced-motion
  duration is still non-zero. A14 remains ⚠️ until a runtime test asserts
  effective animation behavior.
- `mobile.log` `touchPan` row: synthetic pointer dispatch fails
  `setPointerCapture` without an active pointer. Real CDP touch pan is in
  `touch.log` (1855 → 1814.46 in the review; 1855 → 1915.81 in the author run).
- `reference-crosshair-a.png`: the price/time chips are obscured by the onboarding
  tooltip; they are observed-but-not-retained. The dashed crosshair and legend
  OHLC are retained.

### 2.6 Public references

- Reference platform Charting Library accessibility:
  <#reference-documentation>
  — Alt+Z keyboard entry, Tab/arrow navigation, WCAG 2.2 AA claim, screen-reader
  support, opt-in ARIA descriptions (English only).
- Lightweight Charts accessibility tutorial and v5.2.1 accessibility plugin:
  <#reference-documentation>
  — explicitly no built-in accessibility; the plugin packages keyboard
  navigation, ARIA markup, announcements, and `dataScope: 'visible'`.
- T03 render dossier for DPR/hpr/vpr and paint-count evidence.
- `docs/16-gesture-rendering-parity.md` for drag threshold, wheel normalization,
  one-rAF scheduling, and candle device-pixel geometry.
- `docs/02-rendering.md` §18 for the existing golden plan (DPR 1/2, three
  viewports) and §4 for pixel-snapping rules.

---

## 3. Reference platform behavior model and quality bar

### 3.1 Anatomy and geometry

The chart widget is a stack of seven canvases: pane base (grid/data), pane top
(crosshair/drawings), price-axis base/top, time-axis base/top, and the axis
corner. The pane is flanked by a fixed 64 px price axis and a fixed 28 px time
axis; the axis labels are drawn on canvas, not DOM. The chart area starts below
a 42 px top toolbar and to the right of a 56 px drawing rail.

Atlas matches the two most important constants exactly: 64 px price axis and
28 px time axis, with 11 px axis labels and 16 px price chips. Atlas uses four
global canvases (grid, data, drawings, overlay) rather than per-pane/axis
canvases; that is a T03 architecture decision, not a T12 defect, but it means a
golden cannot assume per-pane canvas boundaries.

### 3.2 Visual quality bar

A chart passes the visual bar when all of the following hold at DPR 1, 2, and 3:

| # | Invariant | reference platform evidence | Atlas current |
| --- | --- | --- | --- |
| V1 | 1 px grid/axis strokes land on half-pixels, no blur | Observed crisp 1 px grid; T03/T07 device-pixel work | Implemented (`Math.round(x)+0.5`); verified visually |
| V2 | Candle body and wick share one device-pixel center | T07 candle geometry | Implemented (`bar-width.ts`) |
| V3 | Backing store equals CSS × effective DPR, no CSS stretch | T03 DPR matrix | Implemented up to the fixed 2× cap |
| V4 | Axis labels never overlap each other, chips, or the last-price label | Observed 27 price labels; reference skips near last price | Mostly; one collision in the committed light capture (E19) |
| V5 | Text roles meet WCAG AA; chart marks meet 3:1 where meaningful | Vendor claims WCAG 2.2 AA | Dark passes; light fails on muted axis/legend text (§6) |
| V6 | Crosshair is visually distinct but subordinate to data | `#9C9C9C` dashed on white | Implemented; Atlas crosshair contrast is higher |
| V7 | Theme switch repaints every layer with one coherent palette | Observed theme classes on the widget | Canvas yes; demo chrome can drift (§6) |
| V8 | Chart-type switch preserves viewport, studies, drawings; no flicker | Observed stable layout | Covered by verify; needs golden |
| V9 | Pane boundaries, splitters, and headers align to integer pixels | Observed pane stack | Implemented; needs DPR goldens |
| V10 | Watermark, volume band, and legend do not occlude the last bar | Observed | Implemented; 320 px layout overlaps (§3.6) |

reference platform's two-tone candle (body `#089981`, wick `#92D2CC`) is a deliberate
depth cue (inferred from the rendered palette; no vendor spec was read). Atlas
uses one colour per direction. Do not add a pixel-parity gate for this; record
it as an intentional visual difference in the golden review.

Surface-specific bar (observed live unless marked “docs”):

| Surface | Quality bar | Atlas status |
| --- | --- | --- |
| Chart types | Switch without relayout, viewport loss, or flicker; type-specific scaling policy; legend identifies the type; integer device-pixel geometry for candles/bars | 20 types; behavior covered by `verify.mjs`; per-type light and DPR3 goldens missing |
| Axes | 64 px price axis, 28 px time axis, 11 px labels, collision-free ticks, last-price chip, percent/log labels, pane-local scales | Matches 64/28; light contrast fails; one collision in a committed capture |
| Crosshair | Dashed, snaps to bar, price/time chips, legend OHLC, long-press details, top-layer-only repaint for sub-bar moves | Implemented; no long-press detail parity; overlay repaint is correct |
| Drawings | Tool rail with grouped tools, selection handles, floating toolbar, per-tool settings, undo/redo, hit tolerance | T08 owns; goldens missing for selected/preview/locked states |
| Studies | Legend rows with values, separate pane + independent axis, hide/settings/remove, crosshair-aligned values, no pane overlap | T05 owns values; pane/axis rendering covered; axis-label collision risk |
| Panes | Independent pane axes, splitter, maximize, min sizes, no gap/padding in workspace | Implemented; 2×2 workspace verified; DPR goldens missing |
| Themes | Light/dark/high-contrast/colorblind; text 4.5:1, marks 3:1, coherent canvas + chrome | Dark/high-contrast pass; light fails; demo chrome can drift from canvas |

### 3.3 Interaction quality bar

| # | Invariant | Evidence |
| --- | --- | --- |
| I1 | Input mutates viewport synchronously; one rAF paints the frame | docs/16: 20 wheel events → 20 `preventDefault` → 1 rAF/paint |
| I2 | Drag starts after a 5 px threshold; pan follows 1:1 | docs/16 |
| I3 | Wheel is normalized and axis-locked; zoom pins the bar under the cursor | docs/16 |
| I4 | Sub-bar crosshair movement repaints only the top layer; bar-boundary movement repaints base | T03 paint matrix |
| I5 | Crosshair snaps to nearest bar; horizontal line is pane-local | Live observation; T02 |
| I6 | Long press (desktop) opens detailed values; touch long-press enters tracking | Live observation (`reference-hold.png`); docs/16 |
| I7 | Escape cancels pending drawing/selection/drag; blur/cancel never leaves a stuck drag | Atlas reliability probe (E17) |
| I8 | Keyboard can pan, zoom, inspect, draw, undo; shortcuts are ignored in inputs | Atlas probe (E12) |
| I9 | A modal traps focus and restores it to the trigger on close | Atlas probe (E12) |
| I10 | Focus is always visible with ≥3:1 contrast against its background | reference platform uses a high-contrast double ring; Atlas light `#2F6EB5` is 4.27:1 on the app and 4.75:1 on the chart; dark is 9.23:1 |

### 3.4 Accessibility model

reference platform's public chart uses a **mode-based** keyboard model: nothing in the
chart is tabbable until `Alt+Z`; then the toolbar becomes a keyboard-navigable
region. The canvas has only an `aria-label`; there is no semantic data mirror
for the series. The Charting Library adds optional ARIA descriptions behind
featuresets, English-only.

Atlas uses an **always-on** model: the host is `role="application"`,
`tabindex="0"`, and implements pan/zoom/inspect/draw/undo directly, with a
polite live region announcing OHLC. That is more discoverable and more
keyboard-complete than the observed public page, but it has two costs:

1. `role="application"` forces screen readers into application mode; the app
   must therefore implement every navigation affordance, and it must not trap
   the user.
2. The live region announces the full OHLC string on every hover/arrow change,
   which is chatty for a screen reader.

The defensible target is a hybrid: keep the focusable chart and direct keyboard
model, add an explicit “chart navigation” entry point and skip link, expose a
concise semantic summary plus an optional data-table mirror, and keep
`aria-live` for value changes with coalescing.

### 3.5 Performance envelope

The public chart at 0.86 MP, DPR 1, default data used 0.37–0.47 task-seconds per
interaction-second, with no long tasks, and still held 16.7 ms under 4× CPU.
Atlas at 0.95 MP uses 0.16–0.23 task-seconds per interaction-second, and its
50k/50-study/500-drawing stress renders in 4.3–5.1 ms p95 at DPR 1
(12.4–13.1 ms at 4×). The quality bar is therefore not “match reference platform's
milliseconds”; it is:

- long-task median 0 >50 ms during pan/zoom/crosshair; allow one outlier per
  five runs, fail >100 ms;
- p95 render under 8 ms at 50k + 50 studies + 500 drawings, DPR 1;
- p95 render under 12 ms at DPR 2;
- bounded post-GC memory (≤150 MB at the stress state);
- adding one study at 50k gates at 50 ms p95 (100 ms stop-the-line ceiling;
  currently 86–93 ms);
- adding 50 studies must not produce a 2.4 s monolithic task (currently
  2.38–2.41 s).

### 3.6 Edge behavior that becomes a quality requirement

| Edge | Observed behavior | Requirement |
| --- | --- | --- |
| Resize | Atlas coalesces ResizeObserver bursts, preserves viewport when pinned right, and paints synchronously after a backing-store change | No blank frame; ≤2 frames to settle; redundant resize is a no-op |
| DPR change | Backing updates from 1070×852 to 2140×1704 after CDP DPR 1→2 + `resize()` | Exact hpr/vpr (T03), no CSS stretch |
| Hidden/visible | No `visibilitychange` handler; canvas retains pixels; no error | On resume, repaint if the frame was invalidated while hidden; pause timers |
| Pointer cancel | Drag stops; cursor returns to crosshair; no continuation on later moves | Required |
| Window blur | Drag stops | Required |
| Reload | Drawings, studies, viewport, and spacing restore; theme is owned by the demo and resets to dark | Core state must round-trip; theme ownership documented |
| Storage write failure | Chart still constructs and operates; drawings are lost on reload | Required |
| Storage read failure | Chart does not construct; two `SecurityError`s | Blocker: reads must be guarded (**T10**, regression **T12.4**) |
| 320 px width | No horizontal overflow, but legend/volume/axis text overlaps | Legibility, not just overflow, is the bar |
| Mobile DPR 3 | Canvas is capped at 2× and CSS-upscaled | Soft text on iPhone; T03 owns the cap removal |
| Desktop DPR 3 | Canvas backing stays 2140×1704 at DPR 3 (2× cap); screenshot is 3× | A DPR 3 golden must assert the backing ratio, not only capture pixels |

---

## 4. Atlas gap map

Baseline `0392189`; source is unchanged through `215cf03`. Measurements are on
the current build at `e9205bc` (docs-only commits after `215cf03`).

### 4.1 Goldens, coverage, and test infrastructure

| File/function | Current behavior | Required change | Test |
| --- | --- | --- | --- |
| `scripts/verify.mjs` | Captures 65 PNGs; writes `visual-manifest.json` with bytes/SHA-256; never compares to a baseline | Keep as behavioral smoke; add a separate golden runner with baselines, masks, and diffs | `test:visual` |
| `scripts/verify.mjs:5984` | Manifest has only `{name, bytes, sha256}` | Add `engine`, `version`, `os`, `fontHash`, `dpr`, `viewport`, `theme`, `fixture`, `scenarioId`, `buildSha` | Manifest schema test |
| `dist/visual-manifest.json` | 65 current entries; hashes match 65/65 | Replace with per-scenario metadata; keep a compact index | Hash/metadata check |
| No `playwright.config.*` | Only `verify.mjs`; `playwright-core` is installed but `@playwright/test` is not; no browser projects, traces, retries, or sharding | Add `@playwright/test`, a `tests/visual` layout, and projects for chromium/webkit/firefox, DPR 1/2/3, retries, trace on failure | CI lane |
| No `tests/visual/` | 20 type screenshots + 4 themes + 12 plot + 3 volume + 3 workspace, all DPR 1 | Add scenario registry + baselines for the matrix in §5.2 | Golden suite |
| `docs/04-testing.md` §7 | States per-pixel and max-diff policy | Implement it; keep the doc as the spec | Policy test |
| `docs/02-rendering.md` §18 | Requires DPR 1 and 2, three viewports, one golden per type/theme/study/drawing | Reconcile with T03 DPR 3 and the matrix in §5.2 | Doc sync |
| `docs/04-testing.md` §3.1 | Claims 203 unit tests | Current suite is 334 tests / 45 files (T12.0) | Doc update |
| `demo/main.js`, `demo/ui/ui.js` | `window.__chart` exposes internals; no stable test IDs | Add `data-testid` on host, canvases, legend, panes, toolbar; keep test hooks behind `?test=1` | DOM contract test |
| No `visibilitychange` listener | Hidden/visible does nothing | **T00.2** lifecycle: pause timers/replay, one full invalidation on resume; **T12.4** hidden→visible test | Browser test |
| `chart.ts:629` `stats` | Only `frameMs` and resize counters | Add paint counts per layer, dropped-frame count, long-task count, last input-to-paint | Perf harness assertions |

### 4.2 Accessibility

| File/function | Current behavior | Required change | Test |
| --- | --- | --- | --- |
| `chart.ts:817` `_installAccessibility` | Sets `role="application"`, generic label if absent, `tabindex=0`, polite/atomic live div | Keep role but add `aria-roledescription`, `aria-keyshortcuts`, `aria-describedby` summary; update label on symbol/timeframe/type changes | AX tree + label test |
| `chart.ts:835` `_announce` | Full OHLC string on every hover/arrow change | Coalesce/debounce (≈150 ms), cap length, add a “concise” and “detailed” mode | Live-region timing test |
| `renderer.ts:602,667` | Axis labels use `theme.muted` at 11 px | Light `muted` is 3.79:1 on axis; raise to ≥4.5:1; add token test | Contrast unit test |
| Axis tick/label layout (`renderer.ts` axis pass; **T02**) | Two labels overlap at the main/RSI boundary in the committed light capture; no collision priority across panes | **T02** tick/collision policy (reserve label bands, pane-boundary priority); **T12.1** instrumented `fillText` assertion + scenario metadata | E19 golden + overlap test |
| `renderer.ts:59` | Hardcoded Avenir/Arial stack | Add a theme/option `fontFamily` and bundle a test font for goldens | Font/golden test |
| `demo/styles.css` | Chrome secondary text `#5c6c77` on `#10161c` = 3.35:1; light `--faint` `#988F7F` on `#F7F4EC` = 2.91:1 | **T09** tokens: fix both to ≥4.5:1 on their real backgrounds; **T12.2** gate | axe page gate + token test |
| `.tool`, legend buttons, `pane-indicator__menu` | 28×28 tools, 20×16 legend toggle, 17×15 indicator menu | **T09** chrome: ≥24×24 (WCAG 2.2 AA); target 44×44 on touch; **T12.2** DOM geometry gate | DOM geometry test |
| `demo/ui/workspace.js:256,962` | Host label updates on cell changes; update path drops chart type | One label builder for initial/updates incl. type and price (**T09**) | Label test |
| `.brand`, `#lg-change` | `aria-label` on generic `div`/`span` is ignored by AT | Add a role or visually hidden text | axe `aria-prohibited-attr` |
| Chart settings dialog | `role="dialog" aria-modal="true"` with `aria-labelledby`; `<header>`/`<footer>` duplicate banner/contentinfo; 6 contrast nodes | Use divs/presentation roles for head/foot; fix contrast | axe dialog gate |
| `<article role="group">` | Axe: `aria-allowed-role` minor | Use `role="region"`/`section` with a label, or a `div` | axe page gate |
| No semantic data mirror | Canvas is aria-hidden; AX tree has no bar data | Add an offscreen table/summary for the visible range, updated ≤1/s | AX tree + table test |
| `chart.ts:3057` keyboard | Works; host is the **33rd actual Tab stop** (36th in the static focusables list) | Add skip link or move host earlier; roving tabindex for the 14-tool rail | Tab-order test |
| `demo/styles.css:932` | Reduced-motion CSS sets 0.01 ms durations | Keep; add a test that chart focus animations are also disabled | Reduced-motion test |

Focus ring is **not** a gap: light `#2F6EB5` computes to 4.27:1 on the app and
4.75:1 on the chart; dark is 9.23:1, high-contrast 14.3:1, colorblind 14.46:1.
No T09 token change is requested. If a host intentionally mixes a light chart
with a dark shell token (or vice versa), the host must supply its own matching
focus token; document that integration constraint, do not “fix” the light theme.

### 4.3 Performance and reliability

| File/function | Current behavior | Required change | Test |
| --- | --- | --- | --- |
| `chart.ts:1879` `resize` | `dpr = Math.min(2, devicePixelRatio)`; DPR 3 desktop and DPR 2.625/3 mobile are capped and CSS-upscaled | Exact hpr/vpr per T03; pixel-area budget; expose `degraded` | DPR 2.625/3 desktop and mobile test |
| `chart.ts:839,852` storage reads | `_storage?.getItem(...)` unguarded; `getItem` throw prevents construction | **T10** persistence: `try/catch` on both reads, fall back to empty state; **T12.4** regression test | Storage-read failure test |
| `chart.ts:2454,2651,2711` | `setPointerCapture`/`releasePointerCapture` unguarded | `try/catch`; treat failure as no-capture drag | Synthetic/pointercancel test |

| `addStudy` @ 50k | 48 ms p50 / 86–93 ms p95 per add; 2.38–2.41 s for 50 | **T05** runtime + **T12.3** budget: chunk or worker the evaluation; gate p95 ≤50 ms, batch ≤1 s, no task >100 ms | Perf budget |
| `chart.ts:629` stats | `frameMs` only | Add per-layer paint time/count, long tasks, input-to-paint | Perf JSON schema |
| No `visibilitychange` | Nothing pauses on hidden | **T00.2** pause timers/replay + one full invalidation on resume; **T12.4** hidden→visible test | Hidden/visible test |
| `dist/atlas-chart.html` | 566.3 KiB; current `check-size.mjs` cap 576 KiB (1.7% headroom) | **T12.3/T12.5** raise the demo cap to 600 KiB (33.7 KiB / 6% headroom) with rationale, or split demo chrome; add a separate core gate | Size gate |
| `scripts/check-size.mjs` | Only the demo HTML raw bytes | Add `src/browser.ts` min/gzip/brotli gate (see §7.3); retain the core-size probe | Size gate |
| No test IDs | Selectors rely on classes/text | Add stable `data-testid` | DOM contract test |

### 4.4 Browser matrix

| File/function | Current behavior | Required change | Test |
| --- | --- | --- | --- |
| `.github/workflows/charts.yml` | Ubuntu, Chromium only, runs `check` | Add WebKit and Firefox jobs; pin browser + font image | CI matrix |
| Fonts | macOS Avenir Next vs Linux Liberation Sans (7.5% width delta) | Bundle a test font or pin a font set in CI | Baseline portability |
| WebKit | Passes geometry/perf; one headless run was still blank at ~700 ms and painted by 1.5 s | Wait on a paint signal, not a fixed timeout | Golden harness |
| Firefox | Not runnable here (`Could not find profile folder`) | Run in official Playwright Docker image in CI | CI matrix |
| Mobile | DPR capped at 2; no safe-area CSS | Real-device cloud runs; safe-area insets; 44 px targets | Device matrix |

### 4.5 Blocker ownership

Ownership is split between the track that can fix the defect and the T12 phase
that gates it. T12 does not “own” a product fix by detecting it.

| ID | Blocker | Severity | Fix owner | Gate owner | Gate |
| --- | --- | --- | --- | --- | --- |
| B1 | `localStorage.getItem` throw prevents chart construction | High | **T10** persistence | **T12.4** | T12.4 |
| B2 | Light text below 4.5:1: axis 3.79, legend 4.37, change 4.49, `--faint` 2.91; dark chrome 3.35 | High | **T09** tokens | **T12.2** | T12.2 |
| B3 | Axis labels overlap at the main/RSI boundary (`50.00`/`50.00%`) | High | **T02** tick/collision policy | **T12.1** detector | T12.1 |
| B4 | Targets below 24×24: legend toggle 20×16, indicator menu 17×15; 28×28 tools miss 44×44 touch | Medium | **T09** chrome | **T12.2** | T12.2 |
| B5 | No semantic data mirror; verbose live region; core host label not updated | Medium | **T12.2** (+ T09 label builder) | **T12.2** | T12.2 |
| B6 | DPR capped at 2; desktop DPR 3 and mobile 2.625/3 are CSS-upscaled | Medium | **T03** render/DPR | **T12.4** | T12.4 |
| B7 | 50-study add is one 2.4 s task; single add p95 86–93 ms | High | **T05** study runtime | **T12.3** | T12.3 |
| B8 | Firefox unavailable; real iOS/Android webviews unmeasured | Medium (coverage) | **T12.4** (CI/cloud) | **T12.4** | T12.4 |
| B9 | Demo bundle 1.7% headroom; core size not gated | Medium | **T12.3/T12.5** (+ **T13** cap decision) | **T12.3** | T12.5 |
| B10 | **Light focus ring 1.93:1** | **Rejected — not a defect** | **T09** (no work) | — | — |
| B11 | No `visibilitychange` handler; no resume invalidation; hidden timers | Low/Medium | **T00.2** lifecycle | **T12.4** | T12.4 |

B10 is retained only to close the review loop: the light theme overrides
`--focus` to `#2F6EB5` (4.27:1 app / 4.75:1 chart). The 1.93:1 figure was the
dark `#7FB4FF` token measured against a light chart canvas (a mixed chart/shell
theme state). No T09 token change is requested. Mixed-theme hosts must supply a
matching focus token.

---

## 5. Deterministic golden strategy

### 5.1 Determinism rules

Every golden scenario must pin all of the following. A missing pin is a bug in
the harness, not a tolerance problem.

| Dimension | Rule | Why |
| --- | --- | --- |
| Data | Seeded fixture (`generateDailyBars` / explicit bar array); never live feed | Live data changes (E8) |
| Clock | Freeze at `2026-10-24T14:30:00Z` via `page.clock.install` or a test clock | `#status-clock` changes every mount |
| Timezone | `UTC` for axis goldens; `America/New_York` only for session-specific scenarios | DST and label formats |
| Locale | `en-US`; pin `Intl` expectations | Number/date formats |
| Viewport | Named sizes: 1440×960, 1280×800, 768×900, 390×844, 320×568 | Matches docs/02 plus mobile |
| DPR | 1, 2, 3; add 1.25/1.5 only after T03 exact hpr/vpr lands (U5; not in the current matrix) | T03; mobile; avoid claiming an unmeasured fractional DPR |
| Font | Bundle a test font (Inter, OFL) with recorded license/hash and expose `fontFamily`; otherwise pin the CI image fonts | 7.5% width spread; missing test font must fail the compare |
| Animations | `reducedMotion: "reduce"` for the a11y subset; otherwise disable CSS transitions and chart animation in the test build | Nondeterministic states |
| Crosshair | Explicit coordinates or no hover; never leave the mouse where the previous step left it | Hover state leaks |
| Toasts/alerts | Suppress timed toasts or freeze the timer | “Alert created” overlays |
| Wait | `document.fonts.ready`, `chart.whenReady()`, data-canvas non-empty, 2 rAF, network idle | WebKit rAF throttling |
| Clip | Chart host only for series tests; whole shell only for responsive tests | Avoid clock/toast noise |
| Build | Record the dist SHA-256 in the manifest | Attribute diffs to code |

### 5.2 Golden matrix

Tier A runs on every PR that touches `src/render`, `src/chart`, `src/core`, or
`demo/ui`. Tier B runs on merge/nightly. Tier C runs nightly/pre-release.

| Group | Scenarios | DPR | Themes | Browsers | Count |
| --- | --- | --- | --- | --- | ---: |
| A1 Chart types | 20 types × dark | 1 | dark | Chromium | 20 |
| A2 Chart types | 20 types × light | 1 | light | Chromium | 20 |
| A3 Interaction states | crosshair, selected drawing, hover handle, preview, locked, hidden, pending polyline, legend collapsed | 1 | dark | Chromium | 8 |
| A4 Panes | main+RSI, main+MACD, main+2 studies, volume band, 3-pane stack, maximized pane | 1 | dark | Chromium | 6 |
| A5 Drawings | 14 tools selected + 4 preview states | 1 | dark | Chromium | 18 |
| A6 Data edges | empty, one bar, flat, gaps, 50k right edge, loading, feed error | 1 | dark | Chromium | 7 |
| B1 Themes | candle/line/area/columns × 4 themes | 1 | all 4 | Chromium | 16 |
| B2 DPR | candle/line/renko/point-figure × 2 themes × DPR 2/3 | 2, 3 | dark/light | Chromium | 16 |
| B3 Responsive | 1440/1280/768/390/320 single + 2×2 grid at 1440/768/390 | 1 | dark | Chromium | 8 |
| B4 A11y visuals | focus-state visual (verification only), high-contrast focus, reduced-motion state | 1 | dark/light/HC | Chromium | 4 |
| C1 WebKit | 8 chart types + 4 themes + 4 interaction states + 2 DPR | 1, 2 | dark/light | WebKit | 18 |
| C2 Firefox | 6 chart types + 2 themes + focus | 1 | dark/light | Firefox | 9 |
| C3 Mobile | 2 chart types + toolbar + 2×2 grid, Pixel 7 / iPhone 13 | device | dark | Chromium/WebKit | 8 |

Total: ≈123 Chromium, 18 WebKit, 9 Firefox, 8 mobile. Tier A is 79 images; a PR
subset can be selected by changed renderer/type file, with the full tier A on
merge.

Changed-file → Tier-A selector (implementation in T12.0):

| Changed path | Tier-A scenarios |
| --- | --- |
| `src/chart.ts`, `src/render/**` | A1/A2 all types, A3 interaction states, A4 panes, A5 selected-drawing states |
| `src/core/chart-types*`, `src/core/data*` | A1/A2 all types, A6 data edges |
| `src/core/study-*`, `src/core/pane-layout*` | A4 panes, A3 interaction states |
| `src/core/drawings*`, `src/core/gestures*` | A5 all tool states, A3 interaction states |
| `demo/ui/**`, `demo/styles*` | A3/A4 plus B3/B4 shell checks; mark as “shell” so chart goldens do not over-trigger |
| `tests/visual/baselines/**`, `playwright.config.*` | All Tier A |
| Unknown/fallback | All Tier A |

If the selector cannot classify a change, it must run all Tier A rather than
skip. The mapping lives in `tests/visual/select-scenarios.ts` and is unit-tested
with a synthetic changed-file list.

Scenario IDs are stable strings (`type-candle-dark-dpr1`,
`pane-main-rsi-dark-dpr1`, `draw-trendline-selected-dark-dpr1`), not file names
generated from timestamps.

### 5.3 Tolerance policy

| Comparison | Pixel rule | Geometry / region rule | When |
| --- | --- | --- | --- |
| Same engine + version + OS + font hash | 0 differing pixels in protected area | 0 px shift on axis/legend/chip boxes | Default PR gate |
| Same engine, known GPU/AA noise only | ≤0.02% of pixels with channel diff >2; max channel ≤8 | 0.5 px; axes/legend/last-bar crops still 0 missing primitives | Only with a linked waiver |
| Cross-engine (if not using per-engine baselines) | ≤0.75% of pixels >8; ≤0.4% >32; **max channel ≤64** | ≤1 px; axes/legend/last-bar crops: ≤0.25% >8, 0 px bbox shift, no missing primitive (colour-region count within ±2%) | Structural smoke only, with a written waiver |
| Test font missing | **Fail** — do not compare | n/a | Always |
| Responsive layout | No overlap between text boxes; no clipped text; no horizontal overflow | Exact DOM rects for shell | 320–1440 |
| Live Reference platform | Never pixel-gated | Qualitative checklist only | Analysis |

The region bounds are deliberately stricter than the global percentage: a
missing candle row, shifted axis, or omitted last-price chip must fail even when
it is inside the global 0.75% budget. A max channel of 64 prevents a handful of
255-diff pixels from passing under the percentage. A missing test font fails
rather than silently comparing fallback metrics. The measured cross-engine max
is 218, so a raw cross-engine pixel compare will fail under the 64 cap; that is
intentional. Per-engine baselines are the default, and cross-engine pixel
compare is only a structural smoke with a written waiver.

Rationale from the measurements: same-engine output was exactly 0; WebKit
legitimately differs on 0.64% of pixels at >2/255 (0.27% >32), so a 0.1%
threshold is too strict and a 1% threshold is still tight enough to catch a
missing candle row or a shifted axis. Do not raise the global threshold to
absorb a dynamic badge; mask the badge.

### 5.4 Masks

Masks are explicit per scenario, stored next to the baseline, and rendered as a
magenta overlay in diff artifacts.

| Mask | Region | Reason |
| --- | --- | --- |
| Clock | `#status-clock` | Changes every mount |
| Frame stats | status-line `frameMs` / FPS text | Nondeterministic |
| Toasts | bottom-center toast stack | Timed alerts |
| Caret | text/callout editing | Blink phase |
| Onboarding | first-run tooltips | Not product content |
| Scrollbars | pane/workspace scroll areas | Platform overlay |
| Hover transitions | any element with an active transition | Timing |
| Live price pulse | alert/last-price pulse | Streaming state |

No mask may cover the plot, axes, legend values, or pane headers. If a scenario
cannot avoid a dynamic element there, the scenario is wrong.

### 5.5 Manifest and artifacts

`visual-manifest.json` becomes:

```json
{
  "schemaVersion": 2,
  "scenarios": [
    {
      "id": "type-candle-dark-dpr1",
      "file": "type-candle-dark-dpr1.png",
      "bytes": 12345,
      "sha256": "…",
      "engine": "chromium",
      "engineVersion": "156.0.8078.4",
      "os": "macos-27.0.1",
      "fontHash": "…",
      "dpr": 1,
      "viewport": [1440, 960],
      "theme": "dark",
      "fixture": "bars-2000-nvda",
      "buildSha": "…",
      "masks": ["clock", "frame-stats"]
    }
  ]
}
```

On failure, emit `actual.png`, `expected.png`, `diff.png`, `report.json` with
per-region diff counts, and the geometry assertions. Retain 30 days.

### 5.6 Update workflow

1. Developer runs `pnpm test:visual --update --project=chromium`.
2. The PR includes the changed PNGs, the manifest diff, and a diff gallery.
3. CI fails if a baseline changed without the `visual-change` label and a
   reviewer from the chart/render owners.
4. Never auto-update in CI. Never rebase a baseline to “make it green” without a
   written reason in the PR.
5. New scenarios start as `status: proposed`, are reviewed visually, then
   promoted to `status: required`.

### 5.7 Anti-brittleness checklist

- [ ] Dataset is seeded and versioned; no `Date.now()` in fixture generation.
- [ ] Study IDs are deterministic under test (currently `Date.now()` in
      `study-definitions.ts:963`).
- [ ] Viewport, DPR, locale, timezone, and font are pinned.
- [ ] Chart is ready and the data canvas has pixels before screenshot.
- [ ] Mouse is parked at a neutral position; crosshair is explicit or absent.
- [ ] Toasts, clock, and frame metrics are masked.
- [ ] Clip excludes unrelated shell chrome.
- [ ] Baseline is per engine/version/OS/font hash; a missing test font fails the
      run instead of comparing fallback metrics.
- [ ] Diff is reviewed at 2× zoom on axes, legend, and last bar.
- [ ] Intentional visual changes are listed in the PR body.

---

## 6. Accessibility checklist and test plan

### 6.1 Checklist

Status: ✅ pass, ⚠️ partial, ❌ fail, ➖ not applicable.

| # | Requirement | Status | Evidence | Test |
| --- | --- | --- | --- | --- |
| A1 | Canvases hidden from AT; no focusable canvas | ✅ | 4 canvases `aria-hidden="true"`; AX tree 0 canvas nodes | AX tree |
| A2 | Chart has an accessible name that includes symbol, timeframe, type | ⚠️ | Demo sets “Chart NVDA · 1D · Candles”; core default is generic and does not update on changes | Label unit/browser |
| A3 | Host role is appropriate and documented | ⚠️ | `role="application"`; forces application mode; `<article role="group">` violates ARIA | axe + manual |
| A4 | Chart reachable by keyboard | ⚠️ | Host is the 33rd actual Tab stop (36th in the static focusables list); works once focused | Tab-order test |
| A5 | Full keyboard model: pan, zoom, inspect, draw, undo, cancel | ✅ | Arrow/+/−/Shift+Arrow/T/Space/Escape/Cmd+Z tested | Keyboard suite |
| A6 | Shortcuts do not fire in inputs/selects/contenteditable | ✅ | Guard verified | Keyboard suite |
| A7 | No keyboard trap; modal traps and restores focus | ✅ | 8 logged Tab presses stayed inside the dialog; Escape restored trigger | Modal test |
| A8 | Focus always visible with ≥3:1 contrast | ✅ | Light `#2F6EB5`: 4.27:1 app / 4.75:1 chart; dark 9.23; HC 14.3; colorblind 14.46 | Computed + screenshot |
| A9 | Live region polite, atomic, concise, not chatty | ⚠️ | Polite/atomic; full OHLC on every change | Live-region test |
| A10 | Semantic data alternative (summary/table) | ❌ | None | AX tree + table |
| A11 | Text contrast AA (4.5:1) | ❌ | Light axis 3.79; legend 4.37; change 4.49; `--faint` 2.91 (venue/exchange); demo chrome 3.35 | Token + axe |
| A12 | Non-text contrast (3:1) for focus/crosshair/chips | ✅ | Crosshair 5.8/4.9, chips 11.3, focus 4.27–9.23 | Pixel/token test |
| A13 | Touch targets ≥24×24 (AA), target 44×44 | ❌ | 28×28 tools pass 24 but miss 44; legend toggle 20×16; indicator menu 17×15 | DOM geometry |
| A14 | Reduced motion disables chart and shell animation | ⚠️ | Demo `prefers-reduced-motion` CSS; chart has no inertia animation; runtime test not yet written | Reduced-motion test |
| A15 | High-contrast theme meets AA | ✅ | Tokens 7.05–21:1 | Token test |
| A16 | Colorblind palette distinguishes up/down without hue alone | ⚠️ | Distinct tokens; unit test only; no pattern alternative | Manual + token |
| A17 | Responsive text does not overlap or clip at 320 | ❌ | 320 screenshot shows legend/volume/axis collisions | Responsive layout test |
| A18 | Heading/landmark structure | ❌ | No `h1`; dialog `<header>`/`<footer>` duplicate banner/contentinfo; `<article role="group">` disallowed | axe page |
| A19 | Dialog has an accessible name | ✅ | `aria-labelledby="chart-settings-title"`; focus trap/restore verified | axe dialog |
| A20 | Screen-reader walkthrough | ⚠️ | Not run in this round | Manual VoiceOver/NVDA |

### 6.2 Automated test plan

1. **axe-core** (4.10.2+) on the shell, chart host, settings dialog, popovers,
   context menu, and alert dialog. Fail on serious/critical; allowlist only DOM
   nodes axe cannot resolve, with a comment (canvas pixels are out of scope).
2. **AX tree snapshot** for the chart host: `application` + name + live region;
   canvases absent; semantic table/summary present (after A10), with asserted
   rows/columns for the visible range and updates throttled to ≤1/s.
3. **Keyboard script**: Tab from document start → skip link/host; record that
   the host is reached at Tab press 33 (not the 36th static focusable); Arrow
   pan; `+`/`-` zoom; Shift+Arrow inspect; `T`, Space, Space, Enter draw;
   Escape; Cmd/Ctrl+Z undo; verify viewport/drawings and live text; verify focus
   stays visible.
4. **Focus visibility**: computed outline colour × background contrast ≥3:1 in
   all four themes (light 4.27/4.75, dark 9.23, HC 14.3, colorblind 14.46); no
   token change expected.
5. **Touch targets**: every interactive element ≥24×24 CSS px at 320/390,
   including the 20×16 legend toggle and 17×15 indicator menu; target 44×44 for
   primary tools.
6. **Live-region timing**: rapid 10× arrow presses produce ≤2 announcements in
   500 ms after coalescing; text length ≤160 chars in concise mode.
7. **Contrast tokens**: unit test every text/background pair used by the canvas
   (axis, muted, faint, legend, chip, focus) and the DOM chrome; include light
   `--faint` 2.91:1 as a failing pair to fix.
8. **Reduced motion**: `reducedMotion: "reduce"` → no CSS animation
   >1 ms, one paint per input. Do not use `reduced.log` as evidence; its counts
   are inverted because 0.01 ms durations still count as non-zero.
9. **Responsive layout**: text-box overlap detector using instrumented
   `fillText` (see §6.3) plus DOM `getBoundingClientRect` for shell text.
10. **Semantic mirror content**: assert the table/summary exposes the visible
    range, symbol, timeframe, last bar OHLCV, and study values; assert it is
    `aria-hidden` only if a separate accessible path exists.

### 6.3 Canvas text instrumentation

A browser probe wraps `CanvasRenderingContext2D.prototype.fillText` and records
`{text, x, y, width, font, align, baseline}` per paint. The test then checks:

- no two axis labels overlap;
- no label overlaps the last-price chip;
- no time label is clipped by the plot or pane edge;
- every label fits its axis width.

This is the only reliable way to catch the E19 class of defect; a pixel diff
shows “something changed”, not “two labels collided”. The wrapper is test-only
and must not ship in production builds.

### 6.4 Manual screen-reader script

VoiceOver (macOS) and NVDA (Windows):

1. Tab to the chart; hear name, symbol, timeframe, last price.
2. Arrow through 5 bars; hear date/O/H/L/C/volume once per bar, not twice.
3. Shift+Arrow inspect; hear the same values as the visual legend.
4. Add a study from the legend; hear its name and value.
5. Draw a trend line with T/Space; hear anchor count and completion.
6. Undo; hear confirmation.
7. Open settings; verify focus enters, Tab cycles, Escape returns.
8. Enable reduced motion; repeat pan/zoom; no motion sickness trigger.

Record pass/fail per step, not a single “screen reader works” claim.

---

## 7. Performance budgets and harness

### 7.1 What to measure

| Metric | Why | How |
| --- | --- | --- |
| Render p50/p95/p99 per interaction | Direct cost of `_frame` | `chart.stats.frameMs` per step, or instrument `_frame` |
| Long tasks >50 ms | Jank visible to users | `PerformanceObserver({type:"longtask"})` |
| CPU task/script per interaction-second | Comparable across engines | CDP `Performance.getMetrics` deltas |
| Input-to-paint | Perceived latency | timestamp on pointer/wheel → next rAF after paint |
| Paint count per layer | Detect redundant full repaints | instrument `clearRect`/`fillRect` per canvas (T03 method) |
| Memory post-GC | Leaks and study arrays | CDP `HeapProfiler.collectGarbage` + 400 ms settle + `JSHeapUsedSize`; fixture retained |
| Study add / batch add | Main-thread stalls | `performance.now()` around `addStudy` |
| Load 50k | Feed/store/prepare cost | `loadData()` wall time |
| Resize settle | Blank-frame avoidance | resize → rAF → canvas non-blank, ≤2 frames |
| Bundle bytes | Regression budget | esbuild metafile + gzip/brotli |

Do not gate on rAF cadence in headless CI: it is vsync-locked at 16.7 ms even
under 4× CPU (E7). Use render time, CPU time, and long tasks.

### 7.2 Measured reference (Apple M5, Chromium 156, 1440×960)

| Scenario | DPR | CPU | p95 render | p99 | Long tasks | Post-GC heap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 2k bars | 1 | 1× | 1.8 ms | 2.1 ms | 0 | — |
| 50k bars, fixture retained | 1 | 1× | 1.5 ms | 1.6 ms | 0 | 8.0 MB (62.2 conservative) |
| 50k + 51 studies | 1 | 1× | 2.2 ms | 2.3 ms | 0 during pan | 62.2 MB |
| 50k + 51 studies + 500 drawings | 1 | 1× | 5.1 ms | 8.5 ms | 0 during pan | 62.4 MB |
| Same | 1 | 4× | 12.4–13.1 ms | 14.9 ms | 0 during pan | — |
| Same | 2 | 1× | 4.7 ms | 7.8 ms | 0 typical; one 64 ms outlier in 5 reruns | — |
| Same | 2 | 4× | 13.3–14.1 ms | 17.3 ms | 0 during pan | — |
| Add one study @50k (wall) | 1 | 1× | 86–93 ms | — | 1×2.38–2.41 s for 50 | — |
| Load 50k | 1 | 1× | 9–12 ms | — | 0 | — |

Measurement caveats: headless Chromium, software/headless GPU path, no
presentation/vsync signal; numbers are for regression comparison, not a
user-facing FPS claim. Heap is post-GC with a 400 ms settle and the fixture
retained (see §2.4).

### 7.3 Budgets

Budgets are stored as `tests/perf/budgets.json` and enforced nightly on the
reference runner. PRs run a smoke subset.

| Budget | Ceiling | Current | Headroom |
| --- | ---: | ---: | ---: |
| Pan render p95, 50k + 50 studies + 500 drawings, DPR 1 | 8 ms | 5.1 ms | 1.6× |
| Same, DPR 2 | 12 ms | 4.7 ms | 2.5× |
| Same, 4× CPU, DPR 1 | 20 ms | 12.4–13.1 ms | 1.5–1.6× |
| Crosshair render | 2 ms | 0.2 ms | 10× |
| Pan CPU per interaction-second per MP, DPR 1 | 0.35 | 0.24 | 1.5× |
| Same, DPR 2 | 0.50 | 0.34 | 1.5× |
| Single study add p95 @50k | 100 ms ceiling; **50 ms remediation gate** | 86–93 ms | ceiling 1.1×; gate ❌ |
| Batch 50 studies @50k | 1,000 ms | 2,380–2,410 ms | ❌ |
| Load 50k | 50 ms | 9–12 ms | 4× |
| Post-GC heap @ stress | 150 MB | 62.4 MB | 2.4× |
| Long tasks during pan | median 0; ≤1 >50 ms outlier in 5 runs; fail any >100 ms | 0 typical; one 64 ms outlier | pass with outlier policy |
| Core bundle (`src/browser.ts`) gzip | 80 KiB | 71.2–72.3 KiB | 1.1× |
| Core bundle minified | 280 KiB | 253.1–254.2 KiB | 1.1× |
| Core bundle brotli | 66 KiB | 61.5 KiB | 1.07× |
| Demo HTML | 600 KiB | 566.3 KiB | 1.06× |

The 4× DPR-1 ceiling is raised from 16 ms to **20 ms**: the measured 12.4–13.1
ms left only 1.2–1.3× headroom on a nightly absolute gate. The 15% regression
rule remains the primary signal for that row.

Single-study 100 ms is a stop-the-line ceiling, not the goal. The remediation
gate is **50 ms p95** (current 86–93 ms), with a 50-add batch ≤1 s and no task
>100 ms.

The demo budget decision is **640 KiB**. It started at 576, moved to 600 for
T12.0, then to 640 after T02/T03/T07/T08 implementation: the combined
controller/render/scale slices reached 599.9 KiB, leaving only 58 bytes under
600, which is not a usable production margin. The demo chrome is not the product
core; the separate core gate (min/gzip/brotli) remains the meaningful package
budget. T12.5 owns the final cap review. Retained core probe:
`.parity-evidence/verify-t12/core-size.json` (254.2 min / 72.3 gzip / 61.5
brotli; the review's 253.1/71.2 is within 1.5%).

### 7.4 Harness design

```ts
// tests/browser/perf.spec.ts (design, not implemented)
const scenarios = [
  { id: "baseline-2k", bars: 2_000, studies: 0, drawings: 0, dpr: 1 },
  { id: "stress-50k-50-500", bars: 50_000, studies: 50, drawings: 500, dpr: [1, 2] },
];

for (const scenario of scenarios) {
  const chart = await mountAtlas({ fixture: scenario.bars, viewport: [1440, 960], dpr: scenario.dpr });
  await chart.ready();                       // whenReady + data canvas non-empty
  await chart.addStudies(scenario.studies);
  await chart.importDrawings(scenario.drawings);
  await warmup(chart, 20);                   // 20 frames
  const samples = await pan(chart, 200);     // fixed steps, await rAF
  const cpu = await cdpDelta();              // TaskDuration/ScriptDuration
  const heap = await cdpCollectGarbage();    // post-GC only
  await expectBudget("stress-50k-50-500", { samples, cpu, heap });
}
```

Rules:

- Warm up 20 frames, measure 200 (pan) or 100 (crosshair).
- Report p50/p95/p99/max, not mean.
- Run DPR 1 and 2; run 4× CPU nightly.
- Compare to a stored `baseline.json` per engine/version/CPU; fail on >15%
  regression **or** absolute ceiling.
- Measure post-GC heap only; record the 400 ms settle and fixture-retention
  method. The test must add the per-layer/input-to-paint instrumentation before
  asserting those counters; `chart.stats` does not expose them today.
- Long-task policy: run 5 repetitions; require **median 0** tasks >50 ms. Allow
  one >50 ms outlier in five runs only if p95 render stays under budget; fail on
  any task >100 ms or two outliers. Record outliers in the report.
- Take the median of the five p95s; use the worst run as a diagnostic, not the
  pass/fail signal. Do not apply the same “median and worst both exceed” rule to
  long tasks; they use the policy above.
- No retries for perf; a retry is a flake signal.
- Keep the reference runner stable; GitHub-hosted runners are too noisy for
  absolute budgets. Use a self-hosted M-series runner or a dedicated cloud
  runner.

### 7.5 Study-add remediation targets

The 50-study batch is one 2.38–2.41 s long task today. Targets:

- single `addStudy` at 50k: p95 ≤50 ms (remediation gate), ≤100 ms stop-the-line
  ceiling;
- 50 adds: ≤1 s total, no task >100 ms;
- evaluate studies in chunks (time-sliced) or a worker (T05 owns the worker
  seam);
- render the chart between chunks so the first pane appears immediately;
- keep the final visual result identical to the synchronous path (goldens).

---

## 8. Browser and webview matrix

### 8.1 Results

| Target | Version | DPR tested | Geometry | Perf | Goldens | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Chromium (desktop) | 156.0.8078.4 | 1, 2, 3 | pass | baseline | primary | ✅ |
| WebKit (Safari engine) | 27.2 | 1, 2 | pass, same rects | within 2 ms of Chromium | secondary | ✅ |
| Firefox | 157.0 | — | — | — | — | ❌ launch failed |
| Edge | Chromium | — | inherits Chromium | inherits | not separate | ➖ |
| Electron/Chrome sidepanel | Chromium | — | inherits | inherits | not separate | ➖ |
| iOS WKWebView | OS-supplied | device | emulated only | not measured | not yet | ⚠️ |
| Android WebView | OS-supplied | 2.625 | emulated only | not measured | not yet | ⚠️ |
| iPad WKWebView | 27.2 | 2 | pass | not measured | not yet | ⚠️ |

Firefox failure: `browserType.launch` → `Could not find profile folder` on the
installed Playwright Firefox 157 build, reproducible with a blank page. This is
an environment/install issue, not an Atlas failure. Do not mark Firefox green
until it is run in the official Playwright Docker image.

DPR 3 note: the Chromium DPR 3 row tests the current 2× cap, not a true 3×
raster. Keep the scenario, assert the backing ratio, and flip the expectation
when T03 removes the cap.

### 8.2 Known differences and required handling

| Difference | Measurement | Handling |
| --- | --- | --- |
| Font rasterization/metrics | Avenir Next 125.76 px vs Arial 120.05 px vs Liberation Sans 116.35 px for the same string | Bundle a test font; per-engine baselines |
| Canvas AA | 0.64% of pixels >2/255, 0.27% >32 at DPR 1 | Per-engine baselines or tolerant structural compare |
| DPR reporting | `device-pixel-content-box` support differs; T03 found headless DPR emulation reports CSS pixels while `--force-device-scale-factor` reports device pixels | Use `--force-device-scale-factor` for Chromium DPR probes; trust the observer in production |
| rAF scheduling | Headless WebKit was still blank at ~700 ms in one run and painted by 1.5 s | Wait for data-canvas pixels, not a timeout |
| Pointer capture | Synthetic pointer events throw `setPointerCapture: No active pointer`; real CDP touch pan works | Guard captures; use real input for tests |
| Canvas size limits | Not probed at 4K/5K in this round | Add a 3840×2160 DPR 3 test; T03 pixel-area budget |
| Safe area | No `env(safe-area-inset-*)` usage | Add for iOS/Android shells |
| Intl/date | Same `Intl` output in Chromium/WebKit for tested locale | Pin locale and timezone |

### 8.3 Mobile findings

- Pixel 7: 412×839, DPR 2.625, chart host 352×737, backing 704×1474 (ratio 2).
- iPhone 13: 390×664, DPR 3, chart host 330×562, backing 660×1124 (ratio 2).
- iPad 7: 810×1080, DPR 2, backing ratio 2 (correct).
- Tool buttons 28×28; legend toggle 20×16; indicator menu 17×15; no safe-area
  CSS; topbar wraps at 320.
- Real touch pan works: `touch.log` moved firstBar 1855 → 1915.81 (author) /
  1855 → 1814.46 (review). `mobile.log`'s synthetic `touchPan` row stays at 1855
  and logs `setPointerCapture: No active pointer`; that row is invalid for
  product conclusions and must be captioned as such in the harness.
- The 2× cap produces visible softness on 2.625/3× devices. This is a T03
  implementation item, but T12 must keep the DPR 2.625/3 goldens and the
  “no CSS upscale” assertion.

### 8.4 Runner policy

- Pin Playwright and browser versions; record them in the manifest.
- Use `mcr.microsoft.com/playwright:v1.64.1-*` (or equivalent) for Linux jobs
  with a known font set.
- macOS jobs for Avenir/Helvetica goldens; Linux jobs must use the bundled test
  font, not the system stack.
- Run Chromium on every PR; WebKit on merge/nightly; Firefox nightly until the
  launch issue is resolved in CI.
- Run real iOS/Android devices weekly via a cloud device farm; Playwright device
  descriptors are not a substitute for WKWebView/Android WebView.

---

## 9. Reliability

### 9.1 Measured results

| Case | Result | Verdict |
| --- | --- | --- |
| Resize 1440×960 → 900×700 → 1440×960 | Two effective changes (a 1200×800 step was clamped by the flex host); viewport preserved; paints 2→3→4; redundant calls skipped | ✅ |
| DPR 1 → 2 via CDP + `resize()` | Backing 1070×852 → 2140×1704; CSS unchanged | ✅ |
| Pointer cancel mid-drag | firstBar stayed at the cancel point after further moves; cursor reset | ✅ |
| Window blur mid-drag | Drag stopped; no continuation | ✅ |
| Reload with drawings/studies/spacing | Drawings 1, studies 2, spacing 12 restored | ✅ |
| Reload with theme set via `chart.setTheme("light")` | Restored dark | ⚠️ demo owns theme; not a chart defect, but a golden trap |
| Storage `setItem` throws | Chart constructs, operates, drawing exists in memory; lost on reload (from `reliability.json`) | ✅ |
| Storage `getItem` throws | No chart, 0 canvases, two `SecurityError`s (from `atlas-probe.json` `storageFailure`; `reliability.mjs` does not test reads) | ❌ blocker (T10 fix, T12.4 regression) |
| Hidden → visible | No handler; no error; canvas retains pixels | ⚠️ no resume invalidation (T00.2 fix, T12.4 test) |
| `destroy()` | 0 canvases, 0 live regions; no errors | ✅ |
| 50k load | 9–12.3 ms | ✅ |

### 9.2 Required tests

1. Storage read/write/getter failures: quota, disabled, sandboxed iframe,
   corrupted JSON, wrong version (**T10** fix, **T12.4** regression).
2. `pointercancel`, `lostpointercapture`, window blur, route change, destroy
   during drag.
3. Resize burst (10 events in one frame), 0×0 host, 1×1 host, display:none →
   visible, DPR change, monitor move.
4. Visibility hidden/visible during replay and during a pending frame
   (**T00.2** fix, **T12.4** test).
5. Reload with storage full; reload with stale schema; two charts, same key.
6. Long-running stream (1h) with append/updateLast; no leak (post-GC heap
   plateau) — T13 owns 24h soak.

---

## 10. CI design

### 10.1 Lanes

| Lane | Trigger | Runtime target | Scope | Fail condition |
| --- | --- | --- | --- | --- |
| Fast | Every PR | <5 min | typecheck, lint, unit, integration, bundle size, contrast-token and target-size checks | Any failure |
| Browser smoke | Every PR | <8 min | Chromium: mount, 2k bars, keyboard smoke, zero console/page errors | Any console/page error, missing canvas, failed keyboard step |
| Visual PR | PR touching `src/render`, `src/chart`, `src/core`, `demo/ui` | <10 min | Tier A subset selected by §5.2 changed-file map (`@playwright/test`) | Any unapproved pixel/geometry diff, missing test font |
| Visual full | Merge to `charts` | <20 min | Tier A + B, Chromium | Any unapproved diff |
| A11y | Merge + nightly | <10 min | Full axe, AX tree, keyboard, focus, semantic-table, reduced motion; cheap token/target checks also run in Fast | Serious/critical axe, failed keyboard step, contrast <4.5, target <24 |
| Perf | Nightly | <20 min | 50k/50/500, DPR 1/2, 4× CPU, bundle, post-GC heap, long-task policy | >15% regression or budget breach |
| Cross-browser | Nightly | <30 min | WebKit full subset; Firefox subset in the official Playwright image | Structural/pixel diff or console error |
| Mobile | Weekly | <30 min | BrowserStack/LambdaTest iOS + Android | Layout/touch/DPR/safe-area failure |
| Release | Pre-release | manual + automated | Full matrix, screen reader, canary, rollback | Any unresolved blocker/high |

`@playwright/test` is a prerequisite for the projects, config, retries, traces,
and sharding; `playwright-core` alone cannot run the described lanes. Add it in
T12.0. The smoke lane must fail on any captured `console`/`pageerror`, not just
log the array (the current `verify.mjs` collects `finalErrors` but only the
timeframe sub-matrix asserts on errors).

### 10.2 What CI must catch

| Class | Examples | Test |
| --- | --- | --- |
| Pixel | Missing candle row, shifted axis, wrong theme, clipped chip | Goldens |
| Geometry | Label collision (T02 policy), overlapping panes, clipped text at 320, toolbar overflow | `fillText`/DOM box assertions |
| Semantics | Wrong chart type, wrong scale, missing study, broken undo | Behavioral `verify.mjs` + unit |
| A11y | axe violation, lost focus, shortcut in input, live-region spam, contrast token, missing semantic table | axe + keyboard + token/table tests |
| Perf | p95 regression, long task, study-add stall, >150 MB heap | Perf harness |
| Bundle | Core >80 KiB gzip / >280 KiB min / >66 KiB brotli; demo >600 KiB | Size gate |
| Reliability | Storage read throw (T10), pointercancel stuck, blank resize frame, DPR mismatch, hidden→visible | Browser reliability suite |
| Browser | WebKit layout break, Firefox canvas failure, font shift | Cross-browser lane |

### 10.3 What remains manual/visual

- Aesthetic judgment of a new golden (hierarchy, spacing, colour balance).
- Screen-reader walkthrough (VoiceOver/NVDA) and announcement quality.
- Real-device touch feel, safe areas, long-press timing.
- High-contrast/colorblind visual review beyond token ratios.
- Perf on physical reference hardware and low-end Android.
- Legal/clean-room review of any reference asset.
- Canary/rollback drill (T13).

### 10.4 Baseline and artifact policy

- Baseline storage decision: Tier A (~79 optimized PNGs, projected ≈16 MB) is
  committed in git under `tests/visual/baselines/`; Tier B/C and alternate-engine
  sets move to Git LFS when the total exceeds 20 MB or any single file exceeds
  1 MB. CI reads the baseline manifest and never writes baselines.
- Artifacts: actual/expected/diff PNGs, `report.json`, trace on failure.
- Retry only environment failures (launch/navigation), never pixel/perf.
- Quarantine a flaky scenario with an owner, issue link, first/last failure, and
  retry count; do not widen thresholds.
- A baseline change requires the `visual-change` label and a chart/render
  reviewer.
- CI must never write to the baseline directory; `--update` is local-only.

---

## 11. Implementation plan (T12.0 implemented; T12.1–T12.5 not started)

Dependencies are ordered; do not start T12.3 before T03 lands exact DPR and T09
lands theme tokens, or the goldens will encode the current defects.

| Phase | Work | Acceptance | Depends on |
| --- | --- | --- | --- |
| T12.0 Harness foundation | `@playwright/test` + config/projects; fixture registry; frozen clock; test font with license/hash; `data-testid`; paint-ready signal; manifest v2; changed-file → Tier-A selector; baseline storage decision | Chromium smoke + 5 goldens; zero console/page errors; manifest has complete metadata; selector unit-tested | — |
| T12.1 Golden matrix | Tier A/B scenarios; masks; diff artifacts; baseline review; update workflow; instrumented `fillText` overlap detector; record the E19 scenario | Tier A (79) green on merge, Tier B (44) nightly; 65 current screenshots mapped or retired; intentional diffs documented; B3 detector fails on the committed collision | T12.0, **T02**, T04, T08 |
| T12.2 Accessibility | **T09 owns** contrast tokens (light axis/legend/faint) and targets (enlarge 20×16 legend toggle, 17×15 indicator menu, 28×28 tools on touch) and the label builder; T12 owns semantic mirror, announcement coalescing, axe/keyboard/semantic-table gates | axe 0 serious/critical; all text ≥4.5:1; targets ≥24; focus verified ≥3:1 without a token change; keyboard script passes; manual SR script recorded | T12.0, **T09**, **T02** |
| T12.3 Performance | Budgets JSON; harness; **T05** study-add chunking; per-layer paint counters; input-to-paint; post-GC memory method; core bundle gate; demo cap decision | Budgets in §7.3 pass; single-study p95 ≤50 ms (100 ms ceiling); 50-study batch <1 s; core min/gzip/brotli gate green | T12.0, T05, T03 |
| T12.4 Browser/reliability | WebKit CI; Firefox official image; mobile cloud; **T10** storage-read guard; pointer-capture guard; **T00.2** visibility/lifecycle; DPR 2.625/3; safe area | Chromium+WebKit green; Firefox green in CI; mobile matrix pass; storage-read and hidden→visible regressions pass | T12.0, T03, **T00.2**, **T10** |
| T12.5 CI/release | Workflows, lanes, artifacts, dashboards, quarantine, release checklist; raise demo cap 576→600 KiB; bundle gate wiring | PR <5 min; nightly full <30 min; a red build is actionable and reproducible; demo/core caps enforced | T12.1–T12.4, **T13** |

**T12.0 status: implemented** in the worktree (five-scenario Chromium smoke
harness, selector, manifest v2, provisional goldens). Gate B re-check is
pending. T12.1–T12.5 remain not started; see §12 for the implementation record
and §13.1 for commands.

Gate mapping:

| Roadmap/gate item | T12 phase | Evidence |
| --- | --- | --- |
| F8 visual goldens (every type/DPR/theme/pane/drawing state) | T12.1 | §5.2 matrix |
| F8 browser matrix | T12.4 | §8 |
| F8 accessibility (keyboard/focus/ARIA/semantic mirror) | T12.2 | §6 |
| F8 performance (50k/50/500) | T12.3 | §7 |
| F8 reliability (resize/visibility/cancel/reload/storage) | T12.4 | §9 |
| F8 bundle budget/test IDs | T12.0/T12.3 | §4.3, §7.3 |
| B3 axis-label collision | **T02** policy + T12.1 detector | §4.5, §6.3 |
| B11 visibility/lifecycle | **T00.2** + T12.4 | §4.5, §9 |
| B1 storage read | **T10** + T12.4 regression | §4.5, §9 |
| B2/B4 contrast/targets | **T09** + T12.2 gate | §4.5, §6 |
| T00 C4 lifecycle teardown | T12.4 | `destroy()` result, §9 |
| T00 C9 resize/DPR | T12.4 | §8/§9 |
| P6 hardening/cutover | T12.5 + T13 | CI + soak/canary |

Suggested commit split (not executed):

1. `test(charts): add deterministic browser harness and test IDs`
2. `test(charts): add chart-type and theme goldens`
3. `feat(charts): add semantic chart accessibility layer`
4. `perf(charts): add budgets and chunk study evaluation`
5. `ci(charts): add visual, a11y, perf, and cross-browser lanes`
6. `docs(charts): record T12 acceptance evidence`

Each commit must keep `pnpm --filter @terminal/charts check` green.

---

## 12. Implementation log

### 12.1 Gate A analysis round (2026-10-24)

Analysis-only; no source, test, config, app, or capture changes. Evidence lives
under `.parity-evidence/verify-t12/` (git-ignored): live probes, determinism,
cross-engine, perf stress, memory, reliability, axe, core size, and tab trace.

### 12.2 T12.0 harness foundation (implemented)

Status: implemented in the worktree; Gate B re-check pending. No commit.

**Files added**

- `playwright.config.ts` — Chromium smoke project and non-golden
  `chromium-wiring` project; inert WebKit/Firefox declarations for T12.4;
  exact screenshot comparison; CI `updateSnapshots: "none"`; Chromium
  `--disable-gpu --force-color-profile=srgb` for stable rasterization.
- `tests/visual/registry.ts` — five stable scenario ids and setup.
- `tests/visual/harness.ts` — public-surface `ChartHarness`, pins, paint waits,
  font guard.
- `tests/visual/manifest.ts` — manifest v2 writer and hash helpers.
- `tests/visual/smoke.spec.ts` — five golden tests, console/pageerror assertion,
  independent captured/baseline hashes, manifest validation.
- `tests/visual/select-wiring.spec.ts` — non-golden `selectOption` wiring test.
- `tests/visual/baselines/chromium/{initial-dark,initial-light,chart-type-switch,study-overlay,drawing}.png`.
- `tests/visual/README.md` — harness, baseline, font, manifest, selector policy.
- `scripts/visual/select-scenarios.mjs` + `.d.mts` — changed-file selector.
- `tests/unit/visual-selector.test.ts` — 13 selector/registry tests.

**Files changed**

- `packages/charts/package.json` — `@playwright/test` dev dependency;
  `test:visual:smoke`, `test:visual:wiring`, `test:visual:update`,
  `test:visual:select`.
- `pnpm-lock.yaml` — Playwright 1.64.1 entries.
- `packages/charts/tsconfig.json` — includes `playwright.config.ts`.
- `.gitignore` — ignores `packages/charts/tests/visual/artifacts/`.

The T12 test count excludes the untracked T02
`src/core/scale-model.ts`/`tests/unit/scale-model.test.ts` files; those are
another track's work and were not modified.

**Scenarios (stable ids)**

| ID | Setup |
| --- | --- |
| `initial-dark` | Default 2,000-bar NVDA 1D, dark theme |
| `initial-light` | Same chart with light canvas + app theme |
| `chart-type-switch` | Candle → line through the public `chart.setChartType("line")` API (no `selectOption` in the golden) |
| `study-overlay` | 20-period SMA through `addStudy()` |
| `drawing` | Selected trendline through `addDrawing()`/`selectDrawing()` |

**Pins and guards:** 1440×960, DPR 1, `en-US`, `UTC`, frozen clock
`2026-10-24T14:30:00.000Z`, reduced motion, dark color scheme, localStorage
cleared, pointer parked outside the host, `document.fonts.ready`,
`chart.whenReady()`, two-rAF wait plus stable-host loop, and zero
console/pageerror. The required T12.0 test font is **Avenir Next**; the test
fails before comparison if `document.fonts.check('12px "Avenir Next"')` is false
or the resolved stack omits it. Linux CI is expected to fail until T12.1 bundles
the OFL (Inter) font and re-baselines.

**Goldens:** five 1070×852 chart-host PNGs under
`tests/visual/baselines/chromium/`. They are provisional and must be refreshed
after T03 exact DPR and T09 theme tokens. Atlas captures only; no reference platform
asset is committed. R7 changed only the setup path for `chart-type-switch` to
`chart.setChartType("line")`; all five baselines remained byte-identical. The
`selectOption` UI path is covered by the separate non-golden
`select-wiring.spec.ts` test, not by a pixel baseline.

**Selector:** `scripts/visual/select-scenarios.mjs` maps chart/render, demo shell,
visual harness, package/lockfile, and shared runtime `utils`/`types` to all five;
data/chart-type changes to the three initial/type scenarios; study changes to
`study-overlay`; drawing/gesture changes to `drawing`; docs and unit/integration
tests to none. Empty or unclassified input **defaults to all**. A unit test
keeps `SMOKE_SCENARIO_IDS` in sync with `SMOKE_SCENARIOS`.

**Manifest v2:** `tests/visual/artifacts/manifest.json` (git-ignored), written
only when all five tests pass. Fields per scenario: `id`, `file`, `bytes`,
`baselineSha256`, independent `screenshotSha256`, `screenshotAttempts`, `masks`,
`engine`, `engineVersion`, `os`, `fontHash`, `viewport`, `dpr`, `theme`,
`fixture`, `buildSha`. The suite rejects a missing scenario, id mismatch, or a
suspiciously small blank capture/baseline.

**Baseline policy:** Tier A in git while ≤20 MB; move to Git LFS above that or
if any single file exceeds 1 MB. CI never writes baselines.

**Deferred:** T12.1 full Tier A/B matrix, masks, diff gallery, and bundled OFL
test font; T12.2 axe/keyboard/semantic gates; T12.3 perf budgets and study
chunking; T12.4 WebKit/Firefox/mobile cloud; T12.5 CI lanes and demo/core gates.
`data-testid` was not added because the existing `#chart-host` and
`#chart-type-select` selectors are sufficient for T12.0; this is a documented
deviation from the §11 work item.


---

## 13. Acceptance evidence

### 13.1 Commands and results

| Command | Result |
| --- | --- |
| `pnpm --filter @terminal/charts typecheck` | Pass |
| `pnpm --filter @terminal/charts test` | 46 files / 349 tests **including untracked T02 `scale-model.test.ts`**; T12 scope is 45 files / 334 tests |
| `vitest run tests/unit tests/integration --exclude tests/unit/scale-model.test.ts` | **45 files, 334 tests passed (T12 scope)** (331 baseline + 3 R2 selector tests) |
| `pnpm --filter @terminal/charts demo:check` | Pass; demo 566.3 KiB / 576 KiB |
| `pnpm --filter @terminal/charts test:visual:smoke` | **5/5 passed** |
| `pnpm --filter @terminal/charts test:visual:wiring` | **1/1 passed** (select wiring, non-golden) |
| `playwright test --project=chromium --repeat-each=20 --workers=1` | **100/100 passed** |
| `playwright test --project=chromium --grep chart-type-switch --repeat-each=20` | **20/20 passed**, 0 mismatches |
| `pnpm --filter @terminal/charts test:visual:select` | utils/types → all 5; docs → none; unknown → all |
| Negative control: wrong golden | Fails with exact pixel diff; `toPass` retries but never passes a persistent mismatch |
| Negative control: missing golden with `CI=1` | Fails; no baseline written |
| `pnpm --filter @terminal/charts test:unit` (Gate A baseline) | 39 files, 300 tests passed, 3.15 s |
| `pnpm --filter @terminal/charts demo:size` | 566.3 KiB / 576 KiB (decision: raise to 600 in T12.5) |
| `node .parity-evidence/verify-t12/determinism.mjs` | Atlas 100% identical at DPR 1/2/3; reference 99.963% |
| `node .parity-evidence/verify-t12/stress-perf.mjs` | 50k+51+500 p95 4.3–5.1 ms DPR 1; 12.4–13.1 ms at 4×; one 64 ms outlier in 5 DPR-2 reruns |
| `node .parity-evidence/verify-t12/reliability.mjs` | pointercancel/blur/resize/DPR/storage-write pass; does **not** test storage reads |
| `node .parity-evidence/verify-t12/atlas-probe.mjs` | axe host 0 violations; 21 DOM nodes unresolved; storage-read failure (`storageFailure`) |
| `node .parity-evidence/verify-t12/memory-retained.mjs` | post-GC 2.8 / 8.0 (62.2 conservative) / 62.2 / 62.4 MB (empty / 50k / +50 studies / +500 drawings) |
| `node .parity-evidence/verify-t12/tab-trace.json` | chart host is Tab press **33** (36th static focusable) |
| core-size probe (`core-size.json`) | 254.2 KiB min / 72.3 KiB gzip / 61.5 KiB brotli; review run 253.1/71.2 (within 1.5%) |
| `git diff --stat` | Only harness/support files; no `src/`, demo UI, or `apps/web` changes |

### 13.2 Visual/DPR/a11y results

- Determinism: 5/5 pairs exact per DPR; `shot-initial` differs only in the
  27×9 px clock region (148 px, 0.0107%).
- DPR: exact at 1 and 2; DPR 3 currently caps the backing at 2× and upscales;
  DPR change updates backing.
- Contrast: light axis 3.79:1, legend 4.37:1, change 4.49:1, `--faint` 2.91:1,
  demo chrome 3.35:1; light focus 4.27:1 app / 4.75:1 chart; dark axis 5.83:1,
  dark focus 9.23:1.
- Keyboard: pan/zoom/inspect/draw/undo pass; host is Tab press 33 (36th static
  focusable); modal trap/restore pass (8 logged samples); shortcut guard pass.
- Axe: chart host 0 violations; full page 3; dialog 3; reference chart region 2; 21 DOM
  contrast nodes axe could not resolve, canvas pixels out of scope.
- Mobile: DPR ratio 2 on DPR 2.625/3 devices; 28×28 tools; 20×16 legend toggle;
  17×15 indicator menu; real touch pan in `touch.log`.

### 13.3 Verifier re-run commands

```bash
# Determinism (expect 100% identical per DPR; clock-only 27x9 diff for shot-initial)
node .parity-evidence/verify-t12/determinism.mjs

# Perf stress (expect p95 ≤ 8 ms DPR 1, ≤ 12 ms DPR 2 at 1× CPU; 4× ceiling 20 ms)
node .parity-evidence/verify-t12/stress-perf.mjs

# Memory (post-GC, 400 ms settle, fixture retained)
node .parity-evidence/verify-t12/memory-retained.mjs

# A11y evidence (expect 0 host violations; 21 DOM nodes unresolved; storage read fails)
node .parity-evidence/verify-t12/atlas-probe.mjs
```

The verifier should also confirm the 33rd-Tab-stop trace, the 4.27:1 light focus
ring, the 2.91:1 light `--faint` pair, the 17×15 indicator menu, and the retained
core-size probe. Spot-check two goldens at 2× zoom (axes, legend, last bar) and
confirm no reference platform asset is committed.

---

## 14. Unknowns and residual risk

| ID | Unknown | Why it matters | Next probe | Confidence |
| --- | --- | --- | --- | --- |
| U1 | reference platform dark theme palette and exact tokens | Cannot compare dark-theme quality or contrast | Profile → Appearance → Dark with a test account; sample pixels | Low |
| U2 | reference platform at 50k bars / 50 studies / 500 drawings | The current perf comparison is at ~120 visible bars | Load a symbol with long history or the Charting Library fixture | Low |
| U3 | Real iOS WKWebView / Android WebView behavior | Emulation does not cover safe areas, GPU, memory | BrowserStack/LambdaTest on 2 devices each | Low |
| U4 | Firefox canvas/DPR behavior | No measurement; launch failed locally | Run in official Playwright Docker image | Low |
| U5 | Fractional DPR 1.25/1.5 goldens | T03 requires exact hpr/vpr; goldens currently 1/2/3 and the 1.25 probe is not in the matrix | Add 1.25 Chromium and 1.5 WebKit scenarios after T03 lands; do not claim them now | Medium |
| U6 | Exact reproduction of the E19 label collision | The verify scenario is not recorded; current minimal state did not reproduce | **T02** tick policy + T12.1 scenario metadata and `fillText` assertion | Medium |
| U7 | Screen-reader behavior of `role="application"` + live region | Automated AX tree cannot judge announcement quality | VoiceOver/NVDA script | Medium |
| U8 | GPU/driver AA variance in CI | Exact-match goldens may be runner-specific | Test on the pinned CI image; compare two runners | Medium |
| U9 | Study-add 50-batch realism | 50 simultaneous adds may not reflect users, but it is the stated gate | Ask product; still chunk for safety | Medium |
| U10 | Theme ownership in the demo | `chart.setTheme` is overridden by demo storage, which can hide a chart persistence bug | Separate chart theme from shell theme in T09/T10 | Medium |
| U11 | Legal/provenance of reference screenshots | Only behavior may be reused | Keep all target assets out of git; review the evidence tree | High |

Residual risk after this analysis:

- **High:** storage-read failure prevents chart construction (**T10**); light
  text contrast fails AA (**T09**); label collisions are not gated (**T02**).
- **Medium:** DPR 2× cap softens mobile and desktop DPR 3 (**T03**); study batch
  stalls (**T05**); Firefox/mobile real devices unmeasured; font portability.
- **Low:** cross-engine AA noise; live reference platform data changes; dark-theme
  palette unknown.
- **Closed:** light focus ring is not a defect (4.27/4.75:1); no T09 token
  change. The 1.93:1 figure was a mixed chart/shell theme measurement.

---

## 15. Verifier verdict

**Verdict:** PASS — final Gate A (analysis deliverable complete; fixes 1–10 applied and editorially re-checked)

**Checked by:** Gate A reviewer  
**Date:** 2026-10-24  
**Discrepancies:** none open. Editorial correction: the review's touch-pan
trajectory is 1855 → **1814.46** (author run 1855 → 1915.81); both occurrences
in §2.5 and §8.3 now read 1814.46.

**Gate evidence:**

1. Determinism: 100% identical Atlas captures at DPR 1/2/3; DPR 3 backing ratio
   is 2 (current cap); clock-only diff is 27×9 px / 0.0107%.
2. Performance: stress p95 ≤8 ms DPR 1 and ≤12 ms DPR 2 at 1× CPU; 4× ceiling
   20 ms; post-GC heap 62.4 MB ≤150 MB; one-outlier long-task policy.
3. Accessibility: chart host axe 0 violations; light axis 3.79:1; light
   `--faint` 2.91:1; focus 4.27:1; host is Tab press 33; keyboard script passes.
4. Screenshot inventory: 65 files, manifest hashes 65/65.
5. Clean-room: no reference platform asset committed; `git status` shows only the T12
   document plus other tracks' files.

**Ready for implementation:** yes. No new live reference platform capture is required.
The blockers in §4.5 remain product work owned by T02/T03/T05/T09/T10/T00.2 and
gated by T12.2–T12.4; the implementation/final gates are not started.

**Accepted residual risks:** §14 (U1–U11; coverage and environment limits only).

**Repro commands:** §13.3.
