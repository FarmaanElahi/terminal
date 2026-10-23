# Test strategy and matrix

**Rule:** a capability is not shipped until its behavior, edge cases, and failure modes have an automated test or a documented, owner-approved manual check. Visual snapshots are evidence, not a substitute for behavioral assertions.

**Separate review rule:** tests are inputs to an independent review, not the review itself. Every phase must pass a fresh-context functional and architecture review under `14-independent-review.md`, with a written record in `docs/reviews/phase-N.md`. A green suite cannot close a phase on its own.

---

## 1. Test pyramid

| Layer | Tool | Scope | Speed |
| --- | --- | --- | --- |
| Pure unit | Vitest | scales, math, normalization, resampling, indicators, geometry, serialization, commands | < 5s total |
| Property | fast-check + Vitest | coordinate round trips, invariants, fuzz, integer/fractional ranges | < 30s |
| Component | Vitest + jsdom/happy-dom only where needed | controller state machine, event wiring, input mapping | < 30s |
| Renderer contract | Vitest + mock ctx / headless canvas | paint calls, primitive counts, clipping, labels | < 60s |
| Browser integration | Playwright | mount, data, pan/zoom, drawings, studies, replay, themes | 2–5 min |
| Visual regression | Playwright + pixelmatch | chart types, studies, drawings, themes, DPR, widths | 5–10 min |
| Performance | Playwright + `performance.now` / traces | frame budgets, long tasks, memory, worker throughput | 5–15 min, nightly |
| Accessibility | axe-core + Playwright + manual | landmarks, labels, focus, keyboard, announcements | 1–2 min + manual |
| E2E product | Playwright | host adapter, persistence, alerts, import/export | 10–20 min |

CI split:

- **PR fast lane:** typecheck, lint, unit, property, component, renderer contract. Target < 3 minutes.
- **PR visual lane:** a focused subset of goldens for touched packages; full suite on merge.
- **Nightly:** full visual matrix, performance, cross-browser, fuzz/soak.
- **Pre-release:** canary E2E against staging, migration dry runs, rollback drill.

---

## 2. Determinism rules

- Fixed `TZ=America/New_York` for session tests; separate UTC tests for raw timestamps.
- Fixed fixture seeds and explicit bar arrays; never call `Date.now()` in snapshots.
- Fixed DPR (`deviceScaleFactor: 1` or `2`), viewport size, font stack, and locale.
- Disable animations, transitions, blinking cursors, and time-based toasts in visual tests.
- Paint a known background before screenshots; no transparent edges.
- Use stable IDs, not generated timestamps, in serialized snapshots.
- Retry only for environment failures; every retry is visible in CI and quarantined after repeated flakes.
- Golden diffs include a per-pixel threshold and max-diff ratio; layout shifts fail regardless of color threshold.

---

## 3. Current package tests (implemented)

Commands (from the repository root):

```bash
pnpm --filter @terminal/charts check       # all of the below, in order
pnpm --filter @terminal/charts typecheck
pnpm --filter @terminal/charts test:unit
pnpm --filter @terminal/charts test:integration
pnpm --filter @terminal/charts test
pnpm --filter @terminal/charts demo:check
```

`check` is the authoritative local gate. `demo:verify` opens the built file directly with `file://`; no dev server is required. It uses `CHROMIUM_PATH` when set, otherwise the Chromium executable resolved by `playwright-core`.

### 3.1 Unit tests: 203 passing

#### `tests/unit/scale.test.ts` — 15 tests

| # | Case | Assertion |
| --- | --- | --- |
| S-01 | Linear price mapping | `toY(max)=top`, `toY(min)=bottom`, `fromY` round trips |
| S-02 | Price padding | 10% padding expands both ends and keeps data inside |
| S-03 | Percent mode | Anchored at base 100; 120 → 20%; 50% y → 110; label format |
| S-04 | Log mode | Equal ratios produce equal pixel distances |
| S-05 | Flat range | No NaN; scale collapses to a finite non-zero range |
| S-06 | Nice ticks | Ticks inside domain; step is 1/2/2.5/5×10ⁿ |
| S-07 | Time x/index round trip | Fractional index and x invert exactly |
| S-08 | Zoom anchor | Bar under cursor stays under cursor after 1.8× zoom |
| S-09 | Zoom clamps | Bar spacing clamps at 2 and 42 |
| S-10 | Pan + clamp | Pixel delta maps to bars; edges clamp at the 500-bar past/future limits |
| S-11 | Scroll to latest | Spacing and first bar match the resting margin, `isAtLatest` true |
| S-12 | Time ticks | All ticks inside the plot |
| S-13 | Manual range | Drag range persists until autoscale/clear |
| S-14 | Raw percent labels | Drawdown-valued linear scale labels with `%` |
| S-15 | Coordinate space | Shared x/y/index/price transforms and pane bounds |

#### `tests/unit/data.test.ts` — 14 tests

| # | Case | Assertion |
| --- | --- | --- |
| D-01 | Synthetic OHLC invariants | High/low bracket body; positive volume; strictly increasing time |
| D-02 | Determinism + distinct symbols | Same seed equals itself; different symbol differs |
| D-03 | Weekly resample | First bar open, max high, min low, last close, summed volume |
| D-04 | Monthly resample | Calendar-month grouping and aggregation |
| D-05 | Daily passthrough | `1D` returns the same array |
| D-06 | Store cap + prepend | Keeps the newest 5; prepend adds older bars when room |
| D-07 | Timestamp lookup | Exact, nearest, before, after, first/last |
| D-08 | `updateLast` | Merges patch; earlier bar identity preserved |
| D-09 | 50k fixture | Deterministic 50k generation and resampling snapshots |
| D-10 | Range cache | LRU-style bound and refresh on access |
| D-11 | In-flight dedupe | Same key shares one request; cleanup after settle |
| D-12 | Streaming store | Append cap, last-bar upsert, monotonic timestamps |
| D-13 | Streaming tick | OHLC invariants, time advance, symbol/session metadata |
| D-14 | Normalization | Sort/dedupe/repair OHLC envelope; drop invalid rows |

#### `tests/unit/indicators.test.ts` — 9 tests

| # | Case | Assertion |
| --- | --- | --- |
| I-01 | SMA warm-up/window | `[null, null, 2, 3, 4]` for period 3 |
| I-02 | SMA gap reset | Null clears the rolling window |
| I-03 | EMA seed/smoothing | Seed = SMA; correct recursive values |
| I-04 | EMA flat/descending | Shared values; known descending sequence |
| I-05 | RSI monotonic up/down | 100 / 0 after warm-up |
| I-06 | RSI flat | 50 |
| I-07 | Bollinger symmetry | Middle = SMA; equal band distances; positive deviation |
| I-08 | Stdev window | Hand-computed `sqrt(2/3)` |
| I-09 | Math alignment | Pure RSI/Bollinger/SMA helpers stay aligned for generic definitions |

#### `tests/unit/legacy-indicators.test.ts` — 2 tests

| # | Case | Assertion |
| --- | --- | --- |
| L-01 | Legacy API removal | `setStudy`, `setVolumePane`, `computeStudies`, and `closeSeries` are absent |
| L-02 | Generic pane layout | Layout has generic study panes only, no built-in RSI/volume pane fields |

#### `tests/unit/chart-types.test.ts` — 20 tests

| # | Case | Assertion |
| --- | --- | --- |
| CT-01 | Option registry | Exactly 20 unique IDs; every option resolves back to itself |
| CT-02 | Runtime validation | Known IDs pass; `footprint`, `drawdowns`, null, and non-string values fail |
| CT-03 | Scaling policy | Line-family/baseline/drawdowns are close-only; the remaining types use high/low |
| CT-04 | Heikin Ashi seed | First bar uses `(open + close) / 2` for open and the four-price mean for close |
| CT-05 | Heikin Ashi recurrence | Recursive open, high/low envelope, timestamps, and volume are preserved |
| CT-06 | Display-series contract | Raw charts retain the input reference; Heikin Ashi returns a transformed copy |
| CT-07 | Aligned prepared series | Identity source/study/time mapping and clamped index lookups |
| CT-08 | Heikin Ashi mapping | Display bars remain mapped to their raw source bars |
| CT-09 | Renko bricks | Close-based brick sequence, source indices, timestamps, and split volume |
| CT-10 | Renko default | Default brick size produces a non-empty sequence with a source map |
| CT-11 | Line break | N-line close-break sequence, source indices, times, and display studies |
| CT-12 | Kagi | Reversal amount changes direction at the prior extreme; delayed reversal fixture |
| CT-13 | Point & figure | Box levels, reversal columns, box counts in `v`, and source mapping |
| CT-14 | Sequence mapping | Display bars can map to non-identity source indices |
| CT-15 | Mapping validation | A mismatched display-to-source mapping is rejected |
| CT-16 | Renderer coverage | Exactly one renderer per chart-type option |
| CT-17 | Painter coverage | Exactly one registered price painter per chart-type option |
| CT-18 | Empty input | Transform, prepared-series, and display helpers handle empty input |
| CT-19 | Drawdown transform | Running-peak percent series, mapping, and synthetic OHLC |
| CT-20 | Drawdown option | Percent axis format and close-only policy |

#### `tests/unit/drawings.test.ts` — 14 tests

| # | Case | Assertion |
| --- | --- | --- |
| G-01 | Horizontal hit | Full-width hit within tolerance; outside fails |
| G-02 | Trend hit | Segment distance, not bounding box |
| G-03 | Rectangle hit | Inside and near left edge; outside fails |
| G-04 | IDs/points | Unique IDs; point data copied |
| G-05 | Command stack | Run/undo/redo; new command clears redo; observer called |
| G-06 | Empty stack | Undo/redo no-op |
| G-07 | Tool registry | 14 unique tools and shortcuts |
| G-08 | All-tool hit testing | Every Wave-1 shape has a valid hit result |
| G-09 | Document round trip | Versioned serialize/parse preserves anchors/styles; bad input rejected |
| G-10 | Random shapes | 500 random anchors never throw |
| G-11 | Undo/redo fuzz | 10k mixed operations stay synchronized and round-trip |

#### `tests/unit/render.test.ts` — 4 tests

| # | Case | Assertion |
| --- | --- | --- |
| R-01 | Theme contrast | Text/pane/chip pairs meet WCAG AA |
| R-02 | High-contrast/color-blind | Text contrast and distinct up/down tokens |
| R-03 | Pane stacking | Main plus generic RSI/MACD study panes do not overlap |
| R-04 | Layout matrix | Zero/one/two generic pane layouts at 390/768/1440 widths stay bounded |

#### `tests/unit/studies.test.ts` — 7 tests

| # | Case | Assertion |
| --- | --- | --- |
| ST-01 | Registry completeness | 41 unique built-ins, names, defaults, and pane/profile metadata |
| ST-02 | All-study evaluation | Every study evaluates, aligns plots to bars, and emits finite values |
| ST-03 | Representative formulas | SMA, MACD histogram, RSI bounds, ATR positivity |
| ST-04 | Profile semantics | POC/value area fall inside the profile price range |
| ST-05 | Error isolation | Unknown type and invalid input return typed errors without plots |
| ST-06 | Graph/runtime | Dependency order and native runtime metadata |
| ST-07 | Worker fallback | No-worker execution matches native evaluation |

#### `tests/unit/study-config.test.ts` — 11 tests

| # | Case | Assertion |
| --- | --- | --- |
| SC-01 | Auto placement | `auto` resolves to main for SMA and separate for RSI |
| SC-02 | Incompatible pane/scale | Main + bounded is warned, normalized to separate, and excluded from main autoscale |
| SC-03 | Main autoscale membership | Only visible main + price studies contribute |
| SC-04 | Scale isolation | Bounded/volume/percent/price study scales never mutate a main `PriceScale` |
| SC-05 | Profile axis | Profile panes use a price-labelled axis regardless of output magnitude |
| SC-06 | Duplicate ids | Repeated adds produce unique instance ids |
| SC-07 | Volume audit | Volume resolves to the main-pane band with bar-aligned columns, a private 0..max scale, and no main autoscale participation |
| SC-08 | Volume persistence | Volume config, hidden plot styles, and duplicate instances round trip |
| SC-09 | Unknown plot warning | Unknown style ids warn without dropping the study |
| SC-10 | Generic legend | Values, duplicate labels, errors, warnings, and visibility are present |
| SC-11 | Band geometry | The volume band is anchored inside the main chart pane |

#### `tests/unit/study-plots.test.ts` — 10 tests

| # | Case | Assertion |
| --- | --- | --- |
| SP-01 | Legacy aliases | `band`/`steps`/`markers` normalize to explicit renderers |
| SP-02 | Breaks | Plain line/step/area bridge gaps; break variants split |
| SP-03 | Step geometry | Horizontal-then-vertical coordinates |
| SP-04 | Point glyphs | Cross/circles/step-diamonds emit glyphs without connected paths |
| SP-05 | Bar contract | Columns/histograms do not emit line paths |
| SP-06 | Indicator scope | Precision/labels/values/inputs resolve on the instance, not plot overrides |
| SP-07 | Precision | Indicator-level formatting applies to all values |
| SP-08 | Status metadata | Legend rows expose indicator flags and input summaries |
| SP-09 | Price labels | Labels emit only when enabled and use indicator precision |
| SP-10 | Label collision | Collision layout separates indicator labels from the last-price chip |

#### `tests/unit/study-hit-test.test.ts` — 4 tests

| # | Case | Assertion |
| --- | --- | --- |
| SH-01 | Paths/fills | Line, step, area, bar, cross, circle, and volume-band hits |
| SH-02 | Overlap/hidden/error | Most recently painted study wins; hidden/error ignored |
| SH-03 | Pane bounds | No hit outside the pane |
| SH-04 | Price labels | Indicator axis labels resolve to the owning study |

#### `tests/unit/study-math.test.ts` — 7 tests

| # | Case | Assertion |
| --- | --- | --- |
| SM-01 | Weighted averages | WMA and VWMA hand-computed windows |
| SM-02 | Smoothed averages | DEMA/TEMA/HMA/ALMA alignment and finite values |
| SM-03 | Volatility | True range, ATR, and Keltner band ordering |
| SM-04 | Momentum batch | MACD histogram identity, stochastic, CCI, DMI |
| SM-05 | Volume/breadth | OBV cumulative values, CMF, Chaikin oscillator |
| SM-06 | Momentum transforms | ROC, TSI, Williams %R, composite RSI |
| SM-07 | Price/volume composites | VWAP, SuperTrend, PSAR, profile POC/value area, base detection |

#### `tests/unit/csv.test.ts` — 3 tests

| # | Case | Assertion |
| --- | --- | --- |
| CSV-01 | Round trip | Epoch-ms and ISO import/export preserve OHLCV |
| CSV-02 | Aliases/quotes/seconds | Header aliases, quoted timestamps, and bad-row report |
| CSV-03 | Validation | Missing headers reject; duplicate rows sort/dedupe |

#### `tests/unit/compare.test.ts` — 3 tests

| # | Case | Assertion |
| --- | --- | --- |
| CMP-01 | Normalization | Percent/price/difference from a chosen base |
| CMP-02 | Time alignment | Missing comparison timestamps remain gaps |
| CMP-03 | Price-domain mapping | Visible primary base and compare base produce a stable overlay |

#### `tests/unit/runtime.test.ts` — 9 tests

| # | Case | Assertion |
| --- | --- | --- |
| RT-01 | Replay slicing | Bars after the cursor are hidden |
| RT-02 | Replay seek | Timestamp seek and edge clamping |
| RT-03 | Replay state | Playback stops at the end and speed clamps |
| RT-04 | Alert levels/crosses | Level and crossing alerts fire exactly once |
| RT-05 | Alert lifecycle | Update/remove/reset and disabled alerts |
| RT-06 | Session timezone | DST-safe local parts and session open/closed checks |
| RT-07 | Session grouping | Grouping and previous-session extraction |
| RT-08 | Document round trip | Settings/studies/drawings/compare survive serialization |
| RT-09 | Document migration | Drawing-only v0 migrates; malformed versions reject |

#### `tests/unit/platform.test.ts` — 3 tests

| # | Case | Assertion |
| --- | --- | --- |
| PLT-01 | Localized formatting | Price, number, percent, date, and time formatting |
| PLT-02 | Plugin gate | Safe capabilities register; network capability rejects |
| PLT-03 | Telemetry | Opt-in recording and disable switch |

#### `tests/unit/workspace.test.ts` — 16 tests

| # | Case | Assertion |
| --- | --- | --- |
| WS-01 | Preset counts | Layouts cover 1, 2, 3, 4, 5, 6 and 8 cells; flexible 3×3 selects 5–9 |
| WS-02 | Layout transitions | Existing cells are reused; only the missing tail is created or removed |
| WS-03 | Active fallback | Removing the active cell selects the first surviving cell |
| WS-04 | Flexible counts | 3×3 honors requested counts and transitions back to 2×4 |
| WS-05 | Persistence round trip | Layout/cells/active/sync/viewport serialize and restore |
| WS-06 | Defensive restore | Bad JSON/version, duplicate ids, unknown enums and short cells are repaired or rejected |
| WS-07 | Directional sync | Passive cells never originate a fan-out |
| WS-08 | Flag gating | A disabled flag produces no dispatch |
| WS-09 | Drawing scope | Drawings copy only between identical `symbol-timeframe` keys |
| WS-10 | Time vs viewport | Explicit pan/zoom wins when both flags are on |
| WS-11 | Loop suppression | Nested dispatch and passive origins are rejected |
| WS-12 | Legend collapse | Per-cell collapse state defaults, serializes, restores and survives layout changes |
| WS-13 | Track normalization | Weights sum to one and clamp to a minimum fraction |
| WS-14 | Track movement | A divider moves/clamps while preserving the pair total; invalid indexes are inert |
| WS-15 | Track reset | Double-click pair reset and whole-grid reset return equal tracks |
| WS-16 | Track reconciliation | Leading ratios survive layout changes; new tracks inherit average weight |
| WS-17 | Track persistence | Track weights round trip and malformed/legacy values fall back safely |

#### `tests/unit/chart-chrome.test.ts` — 8 tests

| # | Case | Assertion |
| --- | --- | --- |
| CHR-01 | Toolbar proximity | Bottom-center is revealed; top and side edges are not |
| CHR-02 | Invalid input | Out-of-cell points, NaN and zero-size bounds stay hidden |
| CHR-03 | Custom zones | Edge and center ratios are honored |
| CHR-04 | Collapse state | Persisted values normalize to booleans; labels match state |
| CHR-05 | Collapse affordance | Collapse is offered when rows exist |
| CHR-06 | Identity header | Feed symbol/timeframe/exchange join cleanly; symbol/description modes; no SIM/type |
| CHR-07 | Monogram | Single clean initial fallback for the circular symbol badge |
| CHR-08 | Indicator seams | Missing per-study status flags default visible; explicit flags hide rows |

### 3.2 Integration tests

`tests/integration/` separates cross-module pipelines from unit behavior.

| File | Cases | Coverage |
| --- | --- | --- |
| `pipeline.test.ts` | 2 | Feed → prepared data → multi-study evaluation → compare/replay → chart document |
| `stress.test.ts` | 5 | Malformed 10k data, study stack timing, 1k replay seeks, alert dedupe, document rejection |
| `workspace-persistence.test.ts` | 3 | Workspace layout/cell/active/sync/track round trip, per-cell chart documents, new-cell volume-band persistence, and corrupt storage fallback |

Run them independently with `pnpm --filter @terminal/charts test:integration`.

### 3.3 Browser verification

`scripts/verify.mjs` runs headless Chromium against the built page and asserts:

- no console errors or page errors;
- 4 canvases present;
- initial 2,000 bars with only the generic volume study; SMA/BB/RSI are added from the study library, with no legacy flags or duplicate rows;
- legacy `setStudy`/`setVolumePane`/`studies`/`studiesData` APIs are absent;
- the study library removes and re-adds exactly one generic study instance;
- RSI is a generic separate-pane study and volume is a main-pane band;
- pan changes `firstBar`, zoom changes `barSpacing`, crosshair updates legend;
- trend line creation adds a drawing; undo removes it; redo restores it;
- Bollinger toggle flips state and repaints;
- all twenty chart-type painters switch without errors and keep the legend label in sync;
- Drawdowns switches to the percent-labelled display series and exposes the derived DD legend value;
- Renko, line break, Kagi, and point & figure switch to derived display sequences, map display bars back to source bars, and evaluate studies on the display series;
- a larger `renkoBrickSize` reduces the Renko display length and rebases the right-pinned viewport;
- weekly switch produces 401 bars and keeps keyed drawings isolated;
- all four themes apply, including high-contrast and color-blind-safe palettes;
- volume settings round trip plot color/width/opacity/visibility and can be removed and re-added without a separate pane;
- explicitly moving volume to a generic separate pane works, and returning it to the main pane restores the band;
- chart settings Canvas has no volume up/down/opacity controls; the status line exposes a volume visibility toggle, while volume plot styling stays indicator-owned;
- 2×2 cells keep volume in each main pane, aligned to each cell's time axis;
- EMA cycles through histogram/columns/cross/circles/area/area-breaks/step/line-breaks/step-breaks/step-diamonds with screenshots;
- indicator-level labels/values/inputs/precision apply once, never as per-plot duplicates, and survive reload;
- double-click opens EMA, RSI, MACD, volume, and price-label settings for the exact instance, including duplicate instances;
- drawing settings take precedence over a study under the pointer; empty-chart double-click still resets the view;
- duplicate SMA instances get unique ids and distinct legend labels;
- the settings dialog exposes all five sections with schema-generated rows for SMA/BB/RSI/MACD/volume/VPVR/VWAP;
- bounded/percent scale changes leave the main price scale untouched;
- a generic MACD study adds a separate pane and removes cleanly;
- replay starts behind the latest bar, steps forward, and exits;
- compare overlays build from aligned symbol data;
- a price alert fires on a pushed simulated tick and records history;
- price-axis drag enters manual scale mode and double-click clears it;
- all 14 drawing tools commit, including text/callout dialogs and polyline Enter-to-finish;
- the floating toolbar adapts per tool, stays fixed while the drawing body moves, uses one user-moved position independent of drawing selection/location, persists that position, hides when no drawing is selected, drags within the viewport, previews style, opens only applicable settings tabs, commits coordinate edits as one undo command, and enforces lock/hide;
- anchor hover changes the canvas cursor to `default`, paints a distinct handle state, and returns to `move` over bodies and `grab` over empty space;
- double-clicking a line or text drawing opens the settings dialog without resetting the view;
- keyboard-only trend-line placement and undo; drawings and generic study config (including volume) survive reload;
- quick study toggles stay in sync with persisted instances after reload;
- 500 drawings load and render within the reference frame budget;
- a 2×2 workspace creates four charts with zero grid gap/padding, no per-chart title bar, no numeric or "Active" cell labels, preview-only layout choices and two splitters; chart hosts fill their cells;
- every cell owns an inline, transparent status line and a hidden bottom toolbar; headers use symbol · timeframe · compact metadata exchange with a monogram badge, no chart type/description/SIM duplication; legends survive 1×4, 2×3 and 2×2 layouts and remain inside their cells;
- status-line title mode, logo, OHLC, change, volume and market toggles apply live; title mode is per cell and settings survive reload;
- OHLC/change/volume share the identity line, tabular numerals stay readable and the first indicator row follows directly; typography and overflow pass in 1×1, 2×2 and 320/390/768/1440 viewports;
- indicator rows remain per-cell and update when a study is added/removed on one cell;
- bottom-center hover reveals only that cell's toolbar, its buttons change only that cell's viewport, and it hides after pointer leave/timeout; Tab focus reveals it;
- cell 3's status-line collapse hides only its rows and persists across reload with the workspace;
- status-line settings still hide titles/values, show inputs and apply study-row backgrounds;
- right-clicking cells 2 and 4 activates the correct chart, opens its menu, and chart settings target that chart;
- vertical/horizontal splitter drags resize cells and live charts; every animation frame samples non-blank grid/data canvases, resize counts stay coalesced, redundant `resize()` calls are no-ops, and the viewport is preserved; double-click, Arrow, Home and End resets work and tracks survive reload;
- symbol, interval, chart-type, crosshair, time and pan/zoom sync update linked cells without console errors;
- drawings sync copies within the matching symbol/timeframe bucket and skips a different interval;
- workspace layout, per-cell state, active cell, sync flags, splitter tracks, viewport and drawings survive reload;
- layout transitions preserve the first chart while reconciling 1×1, 2×4, flexible 3×3 and 1×2 counts;
- reset returns to 1×1 with all sync flags off and chart storage cleared;
- responsive smoke at 768/390/320 widths and a 2×2 grid at 1440/768/390/320 have no horizontal overflow; single-column layouts hide splitters;
- screenshots are written for every chart type, theme, volume band, study panes, 2×2 workspace, all-tool state, compare, and responsive breakpoints;
- `dist/visual-manifest.json` records byte counts and SHA-256 hashes for the generated screenshot set.

This is a smoke/integration test, not a replacement for the production Playwright suite. It intentionally exposes `window.__chart` for the harness; the production bundle should expose a typed test hook only under a test flag.

---

## 4. Production test matrix by component

### 4.1 Core model and data

| ID | Test | Type | Phase |
| --- | --- | --- | --- |
| CORE-001 | Bar invariants: high ≥ max(o,c), low ≤ min(o,c) | property | P1 |
| CORE-002 | Reject/repair NaN, Infinity, negative volume with warning | unit | P1 |
| CORE-003 | Strict time ordering; out-of-order input sorted or rejected explicitly | unit/property | P1 |
| CORE-004 | Deduplicate identical timestamps by feed policy | unit | P1 |
| CORE-005 | Cap 50k: evicts correct end; viewport rebase preserves visible bars | property | P1 |
| CORE-006 | Prepend older data rebases indices and drawing anchors | property | P1 |
| CORE-007 | `indexForTime` exact/nearest/edge; binary search correctness | property | P1 |
| CORE-008 | Resample weekly/monthly across year boundaries | unit | P1 |
| CORE-009 | Resample intraday anchored to session open | unit | P1/P4 |
| CORE-010 | DST spring/fall, half-day, holiday, missing bars | unit | P4 |
| CORE-011 | Tick/volume/range bars preserve remainder and ordering | unit | P4 |
| CORE-012 | Range cache dedupes in-flight and returns cached window | unit | P1 |
| CORE-013 | Stale response token cannot apply | integration | P1 |
| CORE-014 | Feed reconnection/backoff and stale marker | integration | P5 |
| CORE-015 | CSV/JSON import handles decimal comma, timezone, duplicates, bad rows | unit/E2E | P5 |

### 4.2 Scales and viewport

| ID | Test | Type | Phase |
| --- | --- | --- | --- |
| SCALE-001 | Linear/log/percent round trips | property | P1 |
| SCALE-002 | Log rejects/handles zero/negative explicitly | property | P1 |
| SCALE-003 | Percent base changes rebase correctly | unit | P1 |
| SCALE-004 | Flat/one-bar/tiny/enormous ranges are finite | property | P1 |
| SCALE-005 | Zoom anchor at arbitrary x/spacing/width | property | P1 |
| SCALE-006 | Zoom clamps and never inverts spacing | property | P1 |
| SCALE-007 | Pan clamps with right offset; no blank beyond edges | property | P1 |
| SCALE-008 | Fit content across 1..50k bars | unit | P1 |
| SCALE-009 | Axis tick density and collision at 240..3840px widths | unit/visual | P2 |
| SCALE-010 | Precision from price span and symbol metadata | unit | P1/P2 |
| SCALE-011 | Percent compare normalization is stable across pan | property | P4 |
| SCALE-012 | Per-pane scales are independent | integration | P4 |

### 4.3 Renderer

| ID | Test | Type | Phase |
| --- | --- | --- | --- |
| REN-001 | Layer stack creates 4/6 canvases with correct DPR sizes | unit | P1 |
| REN-002 | Resize recomputes layout and preserves pane proportions | unit | P1 |
| REN-003 | DPR 1/1.5/2/3 no clipping, no blurry axes | visual | P2 |
| REN-004 | Dirty channels repaint only expected layers | instrumentation | P2 |
| REN-005 | Candle body/wick geometry across spacings 0.3..42 | unit/golden | P2 |
| REN-006 | All 20 chart types transform fixtures correctly | unit/golden | P2 |
| REN-007 | Heikin Ashi seed/recurrence and legend semantics | unit | P2 |
| REN-008 | Renko brick/reversal and partial brick policy | unit | P2 |
| REN-009 | Line break 3-line rule | unit | P2 |
| REN-010 | Kagi reversal/thickness | unit | P2 |
| REN-011 | Point & figure box/reversal/columns | unit | P2 |
| REN-012 | Gap handling: break vs connect for line/area/studies | unit/golden | P2 |
| REN-013 | Volume max percentile vs full max | unit | P2 |
| REN-014 | Axis label collision avoidance | unit | P2 |
| REN-015 | Last-price chip clamps inside pane | unit/visual | P2 |
| REN-016 | Theme switch invalidates all caches | unit/visual | P2 |
| REN-017 | High-contrast tokens meet 4.5:1 for text | unit | P2 |
| REN-018 | Empty/one-bar/NaN series renders empty state, no exceptions | unit | P2 |
| REN-019 | Cull: only visible bars painted (instrument call count) | unit | P2 |
| REN-020 | No shadows/blur in hot path (static grep + trace) | audit | P6 |

### 4.4 Interaction

| ID | Test | Type | Phase |
| --- | --- | --- | --- |
| INT-001 | Mouse drag pans exactly by dx/spacing | unit/E2E | P3 |
| INT-002 | Click without drag does not pan | E2E | P3 |
| INT-003 | Wheel zoom anchor under cursor | property/E2E | P3 |
| INT-004 | Trackpad horizontal scroll pans; ctrl+wheel zooms | E2E | P3 |
| INT-005 | Pinch midpoint/scale | component | P3 |
| INT-006 | Touch pan/pinch/long-press context menu | E2E | P5 |
| INT-007 | Pointer capture lost → drag cancels | E2E | P3 |
| INT-008 | Crosshair snaps to nearest bar; horizontal line pane-local | E2E | P3 |
| INT-009 | Crosshair leave restores last values | E2E | P3 |
| INT-010 | Magnet candidates within radius; Alt disables | unit/E2E | P3 |
| INT-011 | Drag axis changes manual scale; double-click autoscale | E2E | P3 |
| INT-012 | Splitter drag/keyboard resize | E2E | P4 |
| INT-013 | Keyboard pan/zoom/home/end | E2E | P3 |
| INT-014 | Shortcut guard in inputs | E2E | P3 |
| INT-015 | Escape cancels drawing/selection/drag | E2E | P3 |
| INT-016 | Right-click/context menu actions | E2E | P3 |
| INT-017 | Route change/destroy removes listeners and timers | integration | P1/P6 |

### 4.5 Drawings

| ID | Test | Type | Phase |
| --- | --- | --- | --- |
| DRW-001 | Every tool creates with correct anchor count | unit/E2E | P3 |
| DRW-002 | Multi-click completion/cancel rules | unit/E2E | P3 |
| DRW-003 | Hit test per tool: inside/outside/tolerance/degenerate | property | P3 |
| DRW-004 | Handles only when selected and unlocked | E2E | P3 |
| DRW-005 | Move anchor updates data-space anchors | E2E | P3 |
| DRW-006 | Lock/hide exclude from hit-test/render | unit | P3 |
| DRW-007 | Undo/redo one command per drag | unit/E2E | P3 |
| DRW-008 | Serialize/deserialize round trip, schema version | property | P3 |
| DRW-009 | Import unknown type preserves opaque record | unit | P5 |
| DRW-010 | Zoom/pan keeps anchors attached to time/price | property | P3 |
| DRW-011 | Drawing outside visible range clips safely | unit/visual | P3 |
| DRW-012 | 500 drawings pan < 8ms | perf | P3 |
| DRW-013 | Fuzz random anchors/widths/patterns no crash/NaN | fuzz | P6 |
| DRW-014 | Text wrap, max width, pane clamp | unit/visual | P3 |
| DRW-015 | Pattern validation (XABCD/Elliott) rejects invalid sequences | unit | P3 |

### 4.6 Studies

| ID | Test | Type | Phase |
| --- | --- | --- | --- |
| STU-001 | Every study returns aligned series length | unit | P4 |
| STU-002 | Warm-up length and first valid value | unit | P4 |
| STU-003 | Reference values on fixed fixture (per study) | unit | P4 |
| STU-004 | NaN/gap behavior: nulls vs connect | unit | P4 |
| STU-005 | Zero division/constant series defined output | property | P4 |
| STU-006 | Incremental tail equals full recompute | property | P4 |
| STU-007 | Study graph order and dependencies | unit | P4 |
| STU-008 | One throwing study doesn't kill others | component | P4 |
| STU-009 | Pane scale ranges (RSI 0–100, MACD symmetric) | unit | P4 |
| STU-010 | Legend values match crosshair bar | E2E | P4 |
| STU-011 | Input changes invalidate correctly | E2E | P4 |
| STU-012 | VPVR/VPFR/SVP bins, POC, value area | unit | P4 |
| STU-013 | Session resets (VWAP/AVWAP) | unit | P4 |
| STU-014 | Ichimoku displacement beyond last bar | unit/visual | P4 |
| STU-015 | Worker result equals in-process result | integration | P4 |
| STU-016 | 50k bars + 5 studies within budget | perf | P4 |
| STU-017 | Runtime seam runs a fixture runtime | integration | P4 |

### 4.7 Replay, alerts, compare, persistence

| ID | Test | Type | Phase |
| --- | --- | --- | --- |
| REP-001 | Replay hides future bars/studies/legend | E2E | P4 |
| REP-002 | Step forward/back deterministic | unit/E2E | P4 |
| REP-003 | Speed/pause/resume no drift | unit | P4 |
| REP-004 | No look-ahead in any study | property | P4 |
| REP-005 | Session-boundary replay | unit | P4 |
| ALR-001 | Price/indicator/drawing conditions trigger once | unit | P5 |
| ALR-002 | Replay-time evaluation uses cursor clock | unit | P5 |
| ALR-003 | Trigger dedupe/idempotency | unit | P5 |
| ALR-004 | Delivery failure retries and surfaces state | integration | P5 |
| CMP-001 | Normalization modes and axis labels | unit/visual | P4 |
| CMP-002 | Missing bars/session mismatch | unit | P4 |
| PER-001 | Document save/load round trip | property | P5 |
| PER-002 | Legacy schema migration with dry-run | unit/E2E | P5 |
| PER-003 | Corrupt document doesn’t destroy current chart | unit | P5 |
| IMP-001 | CSV/JSON dry-run report | E2E | P5 |
| IMP-002 | Unknown drawing/study preserved or reported | unit | P5 |

### 4.8 UI, accessibility, responsiveness

| ID | Test | Type | Phase |
| --- | --- | --- | --- |
| UI-001 | Top bar, toolrail, legend, status at 1440/1280/768/390 | visual | P2/P5 |
| UI-002 | Dark/light/high-contrast tokens | visual | P2 |
| UI-003 | Popover positioning/clamping/focus | E2E | P3/P5 |
| UI-004 | Modal focus trap/restore | E2E | P3 |
| UI-005 | Toast lifecycle/no duplicate spam | unit | P5 |
| A11Y-001 | Canvas aria-label includes symbol/timeframe/price | E2E | P3 |
| A11Y-002 | Keyboard-only: chart focus, crosshair, read bar, place drawing, undo | E2E | P3 |
| A11Y-003 | axe-core clean on main flows | E2E | P5 |
| A11Y-004 | `aria-live` announcements are concise | manual | P5 |
| A11Y-005 | Contrast/color-blind test | unit | P2 |
| A11Y-006 | Reduced motion disables animations | E2E | P5 |
| RES-001 | No clipping at 320/390 widths; toolbar wraps/collapses | visual | P5 |
| RES-002 | Safe-area insets on mobile | visual | P5 |

### 4.9 Performance and reliability

| ID | Test | Type | Phase |
| --- | --- | --- | --- |
| PERF-001 | 10k candle pan p95 < 8ms | perf | P2/P6 |
| PERF-002 | 50k candle pan p95 < 16.7ms | perf | P2/P6 |
| PERF-003 | Crosshair overlay < 2ms | perf | P2 |
| PERF-004 | 500 drawings < 8ms | perf | P3 |
| PERF-005 | Study recalc budget; worker vs sync | perf | P4 |
| PERF-006 | Memory < 150MB at 50k + 10 studies | perf | P6 |
| PERF-007 | 24h soak, no leak/long-task growth | soak | P6 |
| REL-001 | Fuzz malformed bars no crash | fuzz | P6 |
| REL-002 | Abort/reconnect/slow network | integration | P6 |
| REL-003 | Monitor move/DPR change | E2E | P6 |
| REL-004 | Tab background/foreground | E2E | P6 |
| REL-005 | Rollback drill restores legacy data | manual/E2E | P6 |

---

## 5. Test cases by phase gate

### P0 gate tests

- Matrix completeness: every launch item has an ID, spec, owner, test mapping.
- Unit suite (203) + integration (10) + browser matrix + stress/fuzz green.
- Visual review of the five screenshots; no console errors.
- Clean-room asset scan: no proprietary files in the repo.
- Baseline performance numbers recorded.

### P1 gate tests

- CORE-001..008, 012..014.
- SCALE-001..008, 010.
- REN-001, 002, 018 (skeleton).
- INT-017 (lifecycle).
- Adapter contract tests against the host mock.
- First paint at 50k within budget; memory baseline.

### P2 gate tests

- All REN tests except worker/soak.
- 20 chart types × 3 densities × dark/light = 120 goldens (can group into a contact sheet for review, but per-type failures must be attributable).
- SCALE-009/010.
- Theme contrast.
- DPR 1/2/3 resize and monitor-move simulation.

### P3 gate tests

- All INT tests for mouse/trackpad/keyboard, touch smoke.
- All DRW tests for shipping tools; one full visual per category + per-tool behavioral test.
- 500-drawing performance.
- Undo/redo fuzz (10k operations).
- Keyboard-only drawing placement.
- No stuck state after pointercancel/blur/route change.

### P4 gate tests

- All 41 studies: reference values, warm-up, gaps, config changes.
- Multi-pane, compare, sessions/DST, replay foundation.
- Worker parity and cancellation.
- Study runtime seam fixture.
- Profile performance.
- No look-ahead property.

### P5 gate tests

- Replay/alerts/templates/persistence/import/export E2E.
- Plugin capability/sandbox negative tests.
- Mobile/responsive visual matrix.
- axe + screen-reader walkthrough.
- Telemetry privacy checks.

### P6 gate tests

- Performance, soak, fuzz, cross-browser.
- Canary comparison vs baseline.
- Rollback drill.
- Full visual suite with zero unapproved diffs.
- Legal/clean-room audit.

---

## 6. Fixtures

| Fixture | Contents | Used by |
| --- | --- | --- |
| `bars-2000-nvda` | deterministic daily, 2k | unit, spike, visual |
| `bars-50000` | 50k daily-ish with gaps, spikes | perf, culling, memory |
| `bars-empty` | [] | empty state |
| `bars-one` | one doji | layout/scale edge |
| `bars-flat` | constant close | log/scale/studies |
| `bars-gaps` | random missing days/weeks | line/area/study gaps |
| `bars-dst` | intraday spanning DST + holidays | sessions, resample |
| `bars-negative` | includes zero/negative | scale/validation |
| `drawings-core` | one of each core tool | golden/undo |
| `drawings-fuzz` | seeded random 500 | perf/fuzz |
| `studies-reference` | hand-computed values per study | numerical |
| `replay-script` | cursor/speed sequence | replay |
| `alerts-script` | trigger sequences | alerts |
| `legacy-document` | pre-migration export | migration |

Fixtures are immutable and versioned. When a fixture changes, goldens and reference values must be reviewed in the same PR.

---

## 7. Golden-image policy

- One screenshot per scenario; crop to the chart or UI region under test.
- Store full-page screenshots for layout tests, cropped canvases for series tests.
- Use a per-pixel color threshold (typically 1–2%) and a max-diff ratio (typically 0.1–0.5%), tuned per suite.
- Fail on bounding-box shifts larger than 1px for axes/legends.
- Never auto-update goldens in CI. Updates require a human-reviewed diff and a written reason in the PR.
- Annotate known anti-aliasing-only diffs; do not silently widen thresholds.
- Keep golden artifacts small (WebP/PNG optimized) and prune obsolete ones.

---

## 8. Performance test harness

```ts
// pseudo-code
const chart = await mountAtlas({ fixture: bars50k, width: 1440, height: 900 });
await chart.ready();

const samples: number[] = [];
for (let i = 0; i < 200; i += 1) {
  const t0 = performance.now();
  chart.setViewport({ firstBar: base + i * 10 });
  await chart.nextFrame();
  samples.push(performance.now() - t0);
}
expect(p95(samples)).toBeLessThan(16.7);
```

Rules:

- Warm up for 20 frames, then measure 200.
- Run with CPU throttling (4×) nightly.
- Record p50/p95/p99 and long tasks, not only averages.
- Use production builds with source maps for traces.
- Compare against a stored baseline; regressions >15% fail or require an approved waiver.
- Track memory before/after mount and after 1 hour of streaming.

---

## 9. Accessibility testing

- Automated: axe-core on the shell, popovers, modals, and chart focus state.
- Keyboard walkthrough: focus order, visible focus, no traps, shortcuts don’t fire in inputs, Escape behavior.
- Screen reader: VoiceOver (macOS) and NVDA (Windows) scripts:
  - enter chart, hear summary;
  - arrow to a bar, hear date/O/H/L/C/volume;
  - toggle a study, hear state;
  - place a trend line with the keyboard, hear confirmation;
  - undo, hear confirmation.
- Contrast: text roles ≥ 4.5:1, large text ≥ 3:1, non-text indicators ≥ 3:1 where meaningful.
- Reduced motion: no animation for autoscale, crosshair, toasts.
- Touch targets ≥ 44×44 CSS px on mobile.

---

## 10. Fuzz and invariant testing

Use fast-check for pure code and a seeded random walker for stateful code.

Invariants:

- `xToIndex(indexToX(i)) ≈ i` for all valid i/spacing/width.
- `yToPrice(priceToY(p)) ≈ p` for all valid prices/modes.
- Pan then inverse pan restores the viewport within floating tolerance.
- Zoom in then reciprocal zoom restores spacing (clamped case excepted).
- Any sequence of commands followed by undo-all returns to the initial serialized document.
- Re-serializing a document is idempotent (`serialize(parse(x)) === x` modulo version fields).
- Study incremental tail equals full recompute for random append/update sequences.
- Replay cursor never reveals a bar index > cursor.
- Drawing hit-test is stable under uniform translation/zoom.
- No NaN/Infinity reaches canvas coordinates for valid inputs.

---

## 11. Test data and privacy

- All fixtures are synthetic or anonymized; no customer data in git.
- Performance traces and screenshots from production require a privacy review and must not contain account identifiers.
- Error reporting hashes symbols/IDs where required; no raw tokens or query strings with credentials.
- Test accounts for E2E are dedicated and least-privilege.

---

## 12. Exit criteria for the test workstream

- Every phase gate has automated evidence plus a manual review where judgment is required.
- No critical path (coordinates, data, undo, replay, persistence) is covered only by screenshots.
- Flake rate < 1% per suite, with quarantine ownership.
- Goldens are reviewed, versioned, and explainable.
- Performance and accessibility are regression-tested, not one-off audits.
- The suite runs in CI within the agreed time budget and scales by sharding, not by skipping.
