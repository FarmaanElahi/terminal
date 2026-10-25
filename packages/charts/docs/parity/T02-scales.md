# T02 — Scales, axes, viewport

**Status:** Gate A PASS; Step 1 Gate B PASS; Step 2 Gate B PASS; Step 4 gated
**Owner:** research sub-agent (T02 analyst)  
**Verifier:** independent Gate A review (`docs/parity/reviews/T02-analysis.md`); Step 1 Gate B review (`docs/parity/reviews/T02-step1-gate-b.md`)
**Roadmap:** `docs/18-production-grade-roadmap.md` (F2, P2 axes)  
**Execution board:** `docs/19-tradingview-parity-execution.md`  
**Behavior baseline:** `0392189`; line numbers checked at `c04a8e9`

## 1. Scope and questions

### In scope

- Price-scale value spaces: normal, logarithmic, percentage, indexed-to-100.
- Separation of **transform** (how price maps to the axis) from **format** (how a value is printed).
- Autoscale inputs, margins, flat/empty handling, manual range, reset, lock, inversion, label alignment, precision.
- Time scale: index→x, bar spacing, right offset, zoom anchoring, pan clamp, `fitContent`, time-axis drag/reset.
- Tick selection and label collision on both axes; left/right gutters; last-price chip; session separators.
- Per-scale A/L controls and pane/scale assignment.
- Edge cases: empty, one bar, flat, zero/negative in log, extreme ranges, fractional prices, DPR.

### Out of scope

- Render-source registry, invalidation masks, and canvas layering (T03).
- Study mathematics and study definitions (T05).
- Document persistence implementation and migration plumbing (T10); this track defines the scale state that T10 must persist.
- Public API freeze (T00); this track recommends the scale surface, but T00 owns the export decision.
- TradingView's drawing tools, alerts, replay, and order UI.

### Questions this track must answer

1. Exact price-scale modes and semantics: normal/log/percent/indexed-to-100; transform vs display format.
2. Autoscale rules, margins, manual range, reset policy, lock behavior, invert, label alignment, precision.
3. Time scale: index to x, bar spacing, right offset, zoom anchor, pan clamp, `fitContent`.
4. Tick selection and label collision, left/right gutters, last-price chip, session separators.
5. Per-scale A/L controls and pane scale assignment.
6. Edge cases: flat, one bar, zero/negative in log, huge/tiny ranges, fractional prices, DPR.

## 2. Evidence

### 2.1 Shipped artifacts

All paths are relative to `.parity-evidence/tradingview/2026-10-24/` (local-only, git-ignored). SHA-256 values are from `network.json` and were re-checked with `shasum -a 256` before use.

| Artifact | Bytes | SHA-256 | Use in this track |
| --- | ---: | --- | --- |
| `js/22240.69a6062e1d9b14715f04.js` | 1,361,192 | `5d998c7add3317cb1426f64f11c12306469eb78b5bdbd5c03f12e1a0f0952318` | Price/time scale engine, ticks, align-labels, A/L buttons, context menu actions |
| `js/39352.3680b0534170e40db4e9.js` | 172,871 | `ec7ab16cf38f5d3fc9e575c6b7c1c2324a1e4a5ed83132488bc81244c619204a` | Transform module 42890: percent/indexed/log formulas |
| `js/23411.1dafe2a1509b5cfddfda.js` | 76,048 | `8035e96270ebc3045da1907359edea17872c36713c0efb1db2b19b05bafc5539` | Product defaults: margins, axis properties, fonts, session-break style |
| `js/78312.ea404ad3b43004d1d63d.js` | 179,319 | `9220b8e18a335c4a6ff6d09947140c22258ae144603a00deb994e0bd7961ed87` | Chart API surface (`fitContent`, visible logical range) |
| `js/chart-renderer.76c284d6bf44b2659fc0.js` | 52,749 | `86d7944456dbccbd61fb15ec18b932c06efd8224292f9b64448167eb83979725` | Renderer/snapshot context |
| `js/main_chart.567b79df292f502504e5.js` | 124,364 | `7f54fb968e55668d78a81428795507dba1ec60ce97c724ed93e5e12c6eb1bf8b` | Chart bootstrap/widget |
| `js/price-scale-mode-buttons-renderer.21606e41802b8bcfb486.js` | 4,288 | `cf450424c4ca6dc82f68f9b2ece6ae6b808e78def80306153830c026e94dacdf` | A/L button renderer bootstrap (mostly React shell) |

Capture root artifact SHA-256: **qualified**. The original analysis run recorded `ba1ba1cf9492b1678b7fcc72a48811c2e6f30494e3c806d96667024d0a07ae3f` as the REA directory-artifact digest. Current REA runs over the same capture return `598ae20e7e9d9394e7fb210dd8c690cb1c5d51dfa6dfbd2afd151eb9d497a0a9`. Treat the directory digest as a capture-time/analysis-session identity, not a reproducible bundle hash; the per-bundle SHA-256 values above are authoritative for content.

**Identity note:** the earlier draft cited `8c4d2fdcc8338082ee93d9dc61f2f1a77ccc48ce0bae6424c8d7f06a2a38e4e5` for `39352`. That hash belongs to `js/59105.a2b87494facb37679f7a.js` (343,246 bytes), a different bundle cited by T03/T08. The correct 39352 hash is `ec7ab16cf38f5d3fc9e575c6b7c1c2324a1e4a5ed83132488bc81244c619204a`; the 39352 transform module is still module 42890.

**Locator convention:** `bundle:offset` is the byte offset of the quoted fragment in the minified file. Offsets are stable for the captured SHA-256 values above.

### 2.2 Focused REA analysis

Original capture-time session (session-specific, no longer retained in the current REA store):

- Parent Evidence: `ev_a97446be07cd00aaffe50e327e5026188f6754a8075a3434ae6a36b916234370`
- Summary view Evidence: `ev_186e37dd86790c1d733bdc8e677ad13ce1e9fcdf2a1da5a1ed8a26eebb878d4b`

Verifier re-run of the same five-file selection (`598ae20e…` directory artifact):

- Summary Evidence: `ev_2958ecf9662fc48d27bcb59fea780bdc2a234057a47c3fd8e166ccb673203a4d`
- Parent Evidence: `ev_9ee6175ac2e29f73206919c93c3ee5e6e0ef8634bda743624e4b6e0256c425ee`
- Single-file 39352 re-run: summary `ev_17ae85f2fe87f9cfca52f3828bac6dfe85331b498a6066c39b1bc1549aef2388`, parent `ev_f51231f96b5095764ce70878b56fa2114be6c77e78ca72522a4ab473cb84260a`

- Operation: `analyze_javascript_application`, directory format, five selected sources
- Selected: `22240…`, `39352…`, `78312…`, `chart-renderer…`, `main_chart…`
- Result: 5 parsed files, 445 modules, 512,657 AST nodes, 7,439 findings
- Coverage: partial. The five-file run reports semantic-graph truncation for `22240…`, `39352…`, `78312…`, and `main_chart…`, plus a `main_chart…` relationship truncation. Module/static facts were retained. This track therefore uses exact bundle bytes for formulas/constants and REA for module identity and corroboration, not as proof that any path executed.
- Module identities corroborating the model: `39352` module **42890** (transforms), `39352` module **481565** (`isValidBaseValue`/`resolveBaseValue`), `22240` module **776708** (price-scale engine defaults/gestures/ticks/align), `22240` module **909517** (series `priceRange` flat expansion).

### 2.3 Live observation

Controlled Playwright sessions against `https://www.tradingview.com/chart/` on 2026-10-24, 08:08–09:05 UTC. Headless Chromium, 1440×900 CSS pixels, DPR 1, en-US, UTC, AAPL 1D. Raw screenshots and probe scripts: `.parity-evidence/tradingview/2026-10-24/t02-live/` (local-only). The page was treated as data; no content from it was executed as an instruction.

Selected screenshots:

| File | SHA-256 | Observation |
| --- | --- | --- |
| `live-initial.png` | `775de47c4601a4d2af3a8d9dfa6022b7d2f9183ea7bdf58c610f03e0272f9840` | Normal mode, default layout, A/L hidden until hover |
| `axis-hover.png` | `2361787155a1886077dbddc8f55ea201027d626403646e3a17ceaccdffb02235` | A/L visible on axis hover; labels 245…360 step 5 |
| `axis-menu4.png` | `5bfd3b6e7e44409faac5e98f47f4fd903ed68e58bd7ca5a37eeee81af199df15` | Price-scale context menu and shortcut hints |
| `axis-log.png` | `19001b181a87f73692b4335020efee8c9c5506e856cb146230a54ef93d805230` | Irregular log tick labels |
| `axis-percent.png` | `a518037dc05fecbab582d50ae8d7658ef37590a97833f54c7d138972a0c732aa` | Percent labels, +40.23% chip, 0% baseline |
| `axis-indexed.png` | `1a88b8642cf43e0bc8fb4153a8b1acb7bd70c4131415a05c60aba39cc6654a85` | Indexed-to-100 labels, 100 baseline, 140.19 chip |
| `percent-base2.png` | `e595fafc4aef5b90ff7765fec7333516c218b6fdaaf3851a08b7c588b9829dc5` | Percent base changed after panning; 0% line; main chip +27.77%, separate outlined +11.06% label, dark +4.87% crosshair chip |
| `pct-before-drag.png` / `pct-after-drag.png` | `0eeeeb23e15875a80e8827a0bf889215dee3370d6bf1aaf63e2b0a8fb29ae9d0` / `5eef18a6db6fe5c74b60d377878d7a1eb96639f0c526a618c67e546cc09971da` | Scale unchanged by percent-axis drag; the byte difference is hover chrome covering edge labels |
| `price-drag.png` / `price-dblclick.png` | `a3a7ce6e916fefdbf75cf855d1862bf228c2e04eb73a45cd8a57422ae6c848ff` / `2ec7d6bc3ad7cd0d5871ed2c3c8330d3f83a4333c7617f69f7dbd65fdd9323da` | Drag disables auto; double-click restores auto |
| `td-zoomed.png` / `td-dblclick.png` | `2ce05f9157e404da46559d6a7d0e9e45ea7bfb120773138715bed58a9afb78c3` / `794dba0966be0ad66964de39836db6ec9def81c4db36a1e323e29bddc6ac69fe` | Time-axis drag zooms out; double-click resets |
| `invert-price.png` / `invert-percent.png` | `79cc1b5b85172775f9a2a88e9c40bf2d3cbbc997d4c53af84f46ea402bcc29d3` / `857028234651c19a1ef092f6fe15d718119ede129f22895d17c20b929cc8d323` | Inverted axis; volume band flips; 0% line |
| `scale-left.png` | `9500a58763b002df545cf6efb272a484fd0561208cd5c960be15d9d697888db6` | Left gutter and left-side chip; chart origin/chrome shifted (vertical toolbar itself stays at x≈27) |
| `wheel-zoom.png` | `5a532929027659a3d5dcb07681c0d017ba0d253864049a38370dadf3b5b93a10` | Cursor-anchored wheel zoom; Cmd preserves position |
| `reload-before.png` / `reload-after.png` | `70f4a48f5f4cd541b1670a9c92811565017024788e92b9278143af251cb52690` / `6c6961361064e71925fb01d09423084d997083700606572c211c6b6106e293c1` | Unsaved log + manual range reset on reload |
| `range-all.png` | `3bda4bcfa00ceb2631b207b26f6d9593cb7574ae4cb969d588559316a846e533` | Fit-all preset; countdown line under chip |

Measured layout at 1440×900:

- chart container 1034×819 at (56, 42)
- plot/pane 970×791
- right price axis 64×791 at x=1026
- time axis 970×28 at y=833; right time corner 64×28
- A/L buttons 20×22 at x=1036/1060, y=807; aria labels `Toggle auto scale` / `Toggle log scale`
- A/L buttons hidden until axis hover (default public-chart behavior)

### 2.4 Public documentation

| Topic | URL |
| --- | --- |
| `PriceScaleMode` enum (Normal=0, Log=1, Percentage=2, IndexedTo100=3) | https://www.tradingview.com/charting-library-docs/latest/api/enums/Charting_Library.PriceScaleMode |
| `IPriceScaleApi` (`getMode`, `setMode`, `setAutoScale`, `isAutoScale`, `setInverted`, `setLocked`, `setVisiblePriceRange`) | https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.IPriceScaleApi |
| `ITimeScaleApi` (`barSpacing`, `rightOffset`, `defaultRightOffset`, `setRightOffset`, `width`) | https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.ITimeScaleApi |
| Price-axis property overrides (`alignLabels`, `indexedTo100`, `isInverted`, `log`, `percentage`) | https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.ChartPropertiesOverrides |
| Widget options (`tickMarkFormatter`, `dateFormat`, `timeScale`) | https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.ChartingLibraryWidgetOptions |
| Symbol price format (`format`, `minmov`, `pricescale`, `minmove2`, `fractional`, `variableMinTick`) | https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.LibrarySymbolInfo |
| Lightweight Charts `PriceScaleMode` semantics (“first visible value is 0%”, indexed “first value moved to 100”) | https://tradingview.github.io/lightweight-charts/docs/api/enumerations/PriceScaleMode |
| Lightweight Charts `PriceScaleOptions` (`autoScale`, `mode`, `invertScale`, `alignLabels`, `scaleMargins` defaults `{top:0.2,bottom:0.1}`) | https://tradingview.github.io/lightweight-charts/docs/api/interfaces/PriceScaleOptions |
| Lightweight Charts `TimeScaleOptions` (`rightOffset`, `barSpacing` 6, `minBarSpacing` 0.5, `fixLeftEdge`, `fixRightEdge`, `rightBarStaysOnScroll`, `lockVisibleTimeRangeOnResize`) | https://tradingview.github.io/lightweight-charts/docs/api/interfaces/TimeScaleOptions |
| Lightweight Charts `ITimeScaleApi.fitContent` (“fit all data from all series”), `resetTimeScale` | https://tradingview.github.io/lightweight-charts/docs/api/interfaces/ITimeScaleApi |
| Chart widget API (`getVisibleRange`, `setVisibleRange`, `getPanes`) | https://www.tradingview.com/charting-library-docs/latest/api/interfaces/Charting_Library.IChartWidgetApi |

### 2.5 Claim ledger

| Claim | Evidence | Authority | Confidence | Limitations |
| --- | --- | --- | --- | --- |
| Modes are Normal, Log, Percentage, IndexedTo100 (0–3). | Docs `PriceScaleMode`; bundle `22240:451975` shows independent `percentage`, `indexedTo100`, `log` booleans. | `external-service` + `shipped-artifact` | observed | Public product exposes booleans; API enum is the stable semantic contract |
| Defaults: autoScale on, lock off, percent off, indexed off, log off, alignLabels on, inverted off; margins 10% top / 8% bottom; font 12. | `23411:29639`, `23411:30334`; `22240:451975`. | `shipped-artifact` | observed | Defaults are for the captured web build; Charting Library host overrides may differ |
| Percent mode makes the first visible value 0%; indexed-to-100 makes it 100. The base is resolved rightward to the first valid value. | Docs `PriceScaleMode`; module 481565 `resolveBaseValue`; live percent/indexed; `axis-percent.png`, `axis-indexed.png`. | `external-service` + `shipped-artifact` + `controlled-replay` | observed | Docs wording simplifies the rightward search; negative-base convention is not documented on that page |
| Percent transform is `100·(p−b)/\|b\|`; indexed is `100·p/\|b\|`; both preserve sign for negative `b`. | `39352:41554` module 42890 (`toPercent`, `toIndexedTo100`, inverse functions). | `shipped-artifact` | derived | Formula read from minified code; module locally named by REA, semantics inferred |
| Percent base is the first valid value at or to the right of the first visible bar (`resolveBaseValue`) and changes while panning. | `39352` formulas and module 481565 `resolveBaseValue`; `22240:1196347` `firstValue()`; live `+40.23%` before pan, `+27.77%` and `+26.57%` after pans. | `shipped-artifact` + `controlled-replay` | observed | Exact base bar not printed by the UI |
| Percent/indexed axes cannot be manually scaled. | `22240:473132` `startScale` early-returns for percentage/indexed; `pct-after-drag.png` shows unchanged labels and A active; cursor `default`. | `shipped-artifact` + `controlled-replay` | observed | Touch pinch path not observed; screenshot byte diff is hover chrome only |
| Log transform is sign-preserving and offset-based, not `ln(max(p,ε))`. `toLog(0)=0`; negative values are mirrored. | `39352:42407` `toLog`/`fromLog`; default formula `{logicalOffset:4, coordOffset:1e-4}`. | `shipped-artifact` | derived | UI presentation of negative values not exercised live |
| Autoscale includes finite zero prices in log (via `toLog(0)=0`); percent/indexed skip a source only when no valid base value exists. | `22240:480537`; `39352` `isValidBaseValue` (`v!==0 && finite`) and `resolveBaseValue`. | `shipped-artifact` | derived | Per-source `autoScaleInfo` overrides (e.g., fixed-range studies) were not exhaustively enumerated |
| Series flat range expands by 5 price ticks: `±5/pricescale` (default pricescale 100 → ±0.05); scale-level flat range expands ±0.5 logical. | `22240:480537` and series `priceRange` at `22240:1201817`; code quoted in §3.3. | `shipped-artifact` | derived | `pricescale` defaults to 100 when symbol info omits it |
| Margins are fractions of pane height, with per-source pixel extras clamped to 70% of free height. | `22240:480537`, `22240:480148`; defaults `23411:29639`. | `shipped-artifact` | derived | Live public chart's effective margins appeared asymmetric; volume band and source extras can perturb them |
| Price ticks are chosen at a minimum pixel gap `ceil(2.5·fontSize)`; font 12 → 30 px. | `22240:449648` `tickSpan`, `_tickMarkHeight`. | `shipped-artifact` | derived | Captured build's axis labels measured ~30–33 px apart |
| Log price ticks are selected in log space, producing irregular price labels. | Live `axis-log.png`: 246, 251, 256, 261, 267, … 355; `22240:450311` re-runs `tickSpan` after each log mark. | `controlled-replay` + `shipped-artifact` | observed | Exact candidate divisor chosen per step not logged |
| `alignLabels` stacks/clamps axis labels around the main source label; default true. | `22240:230692`; docs defaults; live percent hides the 40% label under the chip. | `shipped-artifact` + `controlled-replay` | derived | Toggle effect on study labels was not conclusively observed |
| Time scale min spacing 0.5 px, max = width (low-density feature) or width/2; minimum visible bars = 1 or 2. | `22240:554967`, `22240:570028`; docs lightweight `minBarSpacing` 0.5. | `shipped-artifact` + `external-service` | observed | “Low density bars” is a feature flag in this build |
| Default bar spacing 6 px, right offset 10 bars, percentage right offset 5% (disabled by default). | `22240:574461` `defaultBarSpacing`, `22240:577855`; docs `TimeScaleOptions.barSpacing` 6. | `shipped-artifact` + `external-service` | observed | Style-specific default spacing exists (e.g., Vol Footprint 82) |
| Wheel zoom changes spacing by 10% steps (`new = old·(1+delta/10)`); cursor anchoring is optional; right-offset-percentage is preserved when enabled. | `22240:568106`; Atlas `gestures.ts:57` already uses ±10%. | `shipped-artifact` | derived | Event-to-delta mapping is UI-layer |
| Time-axis drag zooms by `startSpacing·(width−x)/(width−startX)`, right edge anchored; dragging right zooms out. | `22240:572281`; live `td-zoomed.png` after +200 px. | `shipped-artifact` + `controlled-replay` | observed | Right-edge anchoring inferred from formula and screenshot |
| Right-offset clamps keep at least `minVisibleBarCount` bars visible; max offset is about one viewport. | `22240:567052` (`minRightOffset`), `22240:567357` (`maxRightOffset`), `22240:571594` (`correctOffset`). | `shipped-artifact` | derived | Future-content boundary can extend max offset |
| Fit-content zooms to a bar range with at least minimum visible bars and no fixed 500-bar limit. | `22240:568664` `zoomToBarsRange`; docs lightweight `fitContent`; live `range-all.png`. | `shipped-artifact` + `external-service` + `controlled-replay` | derived | Public “All” preset also changed interval to 1M, so it is not a pure fitContent probe |
| Double-clicking the price axis restores autoscale; double-clicking the time axis restores default spacing/right offset. | Live `price-dblclick.png`, `td-dblclick.png`. | `controlled-replay` | observed | Double-click on time axis was verified after a time-axis zoom |
| An unsaved public-chart layout resets mode/manual range on reload. | `reload-before.png` / `reload-after.png`; A/L state changed from log+manual to auto+regular. | `controlled-replay` | observed | Charting Library hosts can persist via save/load adapters |
| A/L controls are per price axis, appear on hover/tap, and are 20×22 px in this build. | `22240:249517` creates one `_scaleModeButtons` per axis; live `axis-hover.png`. | `shipped-artifact` + `controlled-replay` | observed | Touch/tablet reveal policy not exercised |
| Mode conversion is asymmetric: entering percent/indexed forces autoscale, clears log/lock, and discards a manual range; leaving percent/indexed converts the current (auto) range back to prices, so the discarded manual range is not restored. Normal↔log converts the range; invalid log conversion enables autoscale. | `22240:454530` `setMode`; `22240:479192` percent/indexed setters; `22240:478533` `_setAutoScaleValueWithDependentProperties`. | `shipped-artifact` | derived | Live manual-range + mode-switch combination not isolated; exact range values after leaving percent not captured |
| Compare/drawdown interaction: raw-price compare or study sources must not share a percent/drawdown axis by mapping through a near-zero primary base; they must be excluded or converted into the scale's value domain. | `chart.ts:2001` drawdown/compare autoscale path; `core/compare.ts:71` `buildCompareOverlay` maps through `primaryBase`. | `analyst-inference` | inferred | Atlas-specific bug; no TradingView equivalent for the Atlas drawdown type |
| `variableMinTick` is a space-separated alternating `<tick> <priceLimit>` schedule; `1/32/2` sets `minMove2`; fractional formats skip it. | `4272:980473` (`makeVariableMinTickData`/`getMinTickData`); `LibrarySymbolInfo` docs; documented example `0.01 10 0.02 25 0.05`. | `shipped-artifact` + `external-service` | observed | No live bond quote captured; symbol-field placement (`variable_tick_size`) still needs Step 2/T00 mapping |
| Last-price chip masks/blocks the nearest axis label. | Live percent: 40.00% missing between 42.00% and 38.00% under +40.23% chip. | `controlled-replay` | observed | Precise collision threshold not measured |
| `percent-base2.png` contains two separate axis chips, not a two-line chip: filled main `+27.77%` at its last-price coordinate, outlined `+11.06%` at a different coordinate, plus a dark `+4.87%` crosshair chip. | `percent-base2.png`; artifact `seriesLastValueMode` multi-line fields at `22240:1131173`; axis-label menu state (previous-close and high/low unchecked). | `controlled-replay` + `shipped-artifact` | observed (two chips) / inferred (secondary source) | Exact source of the +11.06% secondary label unresolved; no pinning evidence |
| Lock-price-to-bar ratio uses a fixed price-per-bar ratio and recomputes the price range from internal height, bar spacing, and ratio. | `22240:529645` (`priceRangeByScaleRatio`), `22240:526368` (locked-scale ratio path), lock UI value 0.9826 observed in `axis-menu4.png`. | `shipped-artifact` + `controlled-replay` | inferred | Full gesture semantics (drag while locked) unresolved |
| Session breaks are available with color `#4985e7`, dotted style, width 1, default hidden, disabled for D/W/M timeframes. | `23411:50716`; `22240` session-break action disables on `isDWM`. | `shipped-artifact` | observed | Intraday live rendering not captured |
| Percent/indexed modes paint a reference line at 0/100. | `invert-percent.png` (0.00% line), `axis-indexed.png` (100 line). | `controlled-replay` | observed | Line color/width not measured |

## 3. TradingView behavior model

The model below separates **observed UI behavior**, **artifact-derived formulas**, and **inference**. The formulas are read from the captured bytes and are therefore exact for this build even though the controlling minified identifiers are opaque.

### 3.1 Price-scale modes and transforms

There are four mutually exclusive modes:

| Mode | Logical value `L(p)` | Inverse `p(L)` | Axis format | Manual scaling |
| --- | --- | --- | --- | --- |
| Normal | `p` | `L` | Symbol price format | Yes |
| Log | sign-preserving `log10` with offsets | inverse of the same | Symbol price format | Yes, unless locked/PnF |
| Percentage | `100·(p−b)/\|b\|` | `b + (\|b\|/100)·L` | Percent, 2 decimals, signed | **No** |
| Indexed to 100 | `100·p/\|b\|` | `(\|b\|/100)·L` | Plain number, 2 decimals | **No** |

`b` is the **first valid value at or to the right of the first visible bar** of the main source, not the first bar of the dataset and not the symbol's previous close. `firstValue()` delegates to `resolveBaseValue`, which searches right until it finds a finite non-zero value. The base is updated whenever the visible range changes; live percent readings changed from `+40.23%` to `+27.77%` to `+26.57%` after pans while the last price stayed `347.73`. Implied bases: `347.73 / 1.4023 ≈ 247.97` before panning, `347.73 / 1.2777 ≈ 272.15` after the first pan — both plausible left-edge closes in the captured views.

Exact artifact formulas (`39352:41554`, module 42890):

```text
toPercent(p, b)       = 100 * (p - b) / (b || 1)        // negate result when b < 0
fromPercent(L, b)     = (L / 100) * b + b               // negate L first when b < 0
toIndexedTo100(p, b)  = 100 * (p - b) / b + 100         // negate result when b < 0
fromIndexedTo100(L,b) = ((L - 100) / 100) * b + b       // negate L first when b < 0
```

The sign handling collapses to the simpler forms:

```text
percent(p, b)      = 100 * (p - b) / |b|
percentInverse(L,b)= b + (|b| / 100) * L
indexed100(p, b)   = 100 * p / |b|
indexedInverse(L,b)= (|b| / 100) * L
```

Consequences worth encoding in tests:

- At `p = b`, percent is 0 and indexed is `100` for positive bases.
- For a negative base, indexed at the base is `−100`, not `+100`; the axis still uses the same linear map. This is a TradingView sign convention, not a conventional index.
- `b` is invalid only when no finite non-zero value exists at or to the right of the first visible bar. Autoscale skips that source; the UI does not silently substitute `1`. The raw `toPercent` uses `(b || 1)` defensively, but invalid bases are normally prevented upstream by `resolveBaseValue`/`isValidBaseValue`.

Log formulas (`39352:42407`):

```text
default formula f = { logicalOffset: 4, coordOffset: 1e-4 }

toLog(p, f):
    a = min(1e305 - f.coordOffset, abs(p))
    if (a < 1e-25) return 0
    s = log10(a + f.coordOffset) + f.logicalOffset
    return p < 0 ? -s : s

fromLog(L, f):
    a = abs(L)
    if (a < 1e-15) return 0
    v = 10^min(a - f.logicalOffset, 305) - f.coordOffset
    return L < 0 ? -v : v
```

`logFormulaForBase(b)` uses the default unless `0 < 1/b < 1e-4` and `1/b ≥ 1e-15`, in which case it uses `logicalOffset = |log10(b)|` and `coordOffset = 10^-logicalOffset`. This adapts precision to very large positive price bases; negative bases use the default formula. Log is sign-preserving: negative prices map below zero rather than being clamped to the bottom.

**Transform vs format is real in TradingView.** The mode chooses both the value space and the default axis format. Atlas already has a separate `labelMode`, which is correct for percent-valued series such as drawdown, but the mode must not be inferred from the label format.

**Mode-conversion policy.** The conversion is asymmetric (`22240:454530` `setMode`, `22240:479192` percent/indexed setters, `22240:478533` auto setter):

- **Entering percent or indexed** from normal or log forces `autoScale=true`, clears `log`, `lockScale`, and the other non-normal mode, and invalidates the range. A manual range is **discarded**, not converted.
- **Leaving percent or indexed** converts the current range back to prices via `fromPercent`/`fromIndexedTo100`. Autoscale remains enabled, so the previously discarded manual range is not restored.
- **Normal ↔ log** converts the range with `toLog`/`fromLog`. If the log range cannot be converted to finite prices, autoscale is enabled.
- **Percent/indexed → log** converts through the price domain (`fromPercent`/`fromIndexedTo100`, then `toLog`); the existing autoscale state is kept (normally still auto), so a discarded manual range is not restored.
- **Percent ↔ indexed** also forces autoscale and discards the current range.

Tests must cover a manual range through normal → percent → normal and normal → indexed → normal, not just log → normal.

Live log evidence (`axis-log.png`) shows the expected irregular labels: 246, 251, 256, 261, 267, 273, 279, 285, 290, 295, 303, 311, 319, 327, 335, 345, 355. Equal price deltas do not produce equal pixel gaps, and equal pixel gaps do not produce round prices.

Percent and indexed modes also paint a reference line at their origin: 0 for percent, 100 for indexed. Live `invert-percent.png` shows the 0.00% line and `axis-indexed.png` shows the 100 line. Atlas currently paints a zero line only for the drawdown chart type.

### 3.2 Axis geometry and label rendering

Artifact-derived price mapping (`22240:458847`, `_logicalToCoordinate`):

```text
internalHeight = min(height, max(2, height - topPixelMargin - bottomPixelMargin))
y0 = bottomPixelMargin + (internalHeight - 1) * (L - minLogical) / (maxLogical - minLogical)
y  = inverted ? y0 : height - 1 - y0
```

Pixel margins:

```text
topPixel    = topMargin * height + requestedTopExtra
bottomPixel = bottomMargin * height + requestedBottomExtra
requested extras are scaled down together so their sum <= 0.7 * (height - (topMargin+bottomMargin)*height)
defaults: topMargin = 0.10, bottomMargin = 0.08
```

The `setMargins` API rejects values outside `0..30` percent. Margins are **fractions of pane height**, not fractions of the price range.

Label rendering constants from `22240`:

- font size default 12 (`23411:30334`)
- horizontal label padding `9·fontSize/12` = 9 px
- top/bottom padding `3·fontSize/12` = 3 px
- axis renderer offset 5 px
- border width 1 px
- live axis width 64 px; time-axis height 28 px

At DPR 1 the live canvas backing store equals CSS pixels (970×791 for the pane, 64×791 for the price axis). At higher DPR the build uses separate horizontal/vertical pixel ratios (`horizontalPixelRatio` / `verticalPixelRatio` in `22240`); this track did not capture a DPR>1 session.

### 3.3 Autoscale

Artifact-derived range construction (`22240:480537`):

1. For each visible source, ask its `autoScaleInfo` for a range and optional pixel margins.
2. If the source is a series, scan visible bars for low/high (or the configured price source). If `min === max`, expand by `5 / pricescale` (default `pricescale = 100`, so ±0.05).
3. Convert the source range into the scale's logical space:
   - log: `toLog(min)`, `toLog(max)`
   - percent: `toPercentRange(range, sourceFirstValue)`
   - indexed: `toIndexedTo100Range(range, sourceFirstValue)`
4. Skip a source only when the mode is percent/indexed and no valid base value exists (`resolveBaseValue` found no finite non-zero value). Log accepts finite zero (`toLog(0)=0`); NaN/Infinity values are excluded from the source range.
5. Merge all ranges by min/max.
6. If the merged range is empty, keep an existing range if one exists; otherwise use `−0.5..0.5`.
7. If merged `min === max`, expand to ±0.5 logical units.
8. Set the scale range. Margins are applied at coordinate time, not baked into the range.

Other autoscale rules:

- `autoScale` is a per-axis property. `autoScaleDisabled` can prevent the A button from enabling it.
- Overlay price scales are always auto-scaled.
- Study sources contribute through `autoScaleInfo`; “scale price chart only” excludes studies/overlays from the main series axis autoscale.
- Lock scale overrides the normal series range; see §3.6.
- Percent/indexed autoscale uses **each source's** first valid value, not one global base.
- **Zero-log policy:** `toLog(0)=0` is a valid transform and is included in autoscale. Zero is *not* skipped for log. For percent/indexed, zero is invalid only as a **base**; a price of zero inside the range is still a valid data point, but a base of zero causes the source to be skipped (or resolved rightward). NaN/Infinity are always excluded and reported.
- Log cutoffs are explicit: `toLog` returns 0 for `|p| < 1e-25`; `fromLog` returns 0 for `|L| < 1e-15`; the coordinate cap is `1e305`. This is not a general epsilon clamp.

Live check: the normal-mode axis showed 245…360 in steps of 5 over a 791 px pane. With font 12, `tickMarkHeight = ceil(2.5·12) = 30 px`; the chosen 5-point step rendered at roughly 32 px. This matches the artifact model.

### 3.4 Manual range, reset, invert, align labels

- Axis drag on a normal/log price axis:
  - snapshot the range and the start coordinate;
  - `factor = (startPoint + 0.2·(height−1)) / (currentPoint + 0.2·(height−1))`, clamped to `≥ 0.1`;
  - `range.scaleAroundCenter(factor)`;
  - disable autoscale (`autoScale:false`) when scaling begins.
- The `0.2·(height−1)` term prevents division by zero at the bottom edge and softens the gesture near the edge. This is not an exponential; it is a distance-from-bottom ratio.
- Percent and indexed axes refuse to start a manual scale. Live: dragging the percent axis left the labels and A state unchanged.
- Double-click on the price axis clears the manual range and re-enables autoscale. Live: A became active again and labels returned to step 5.
- Double-click on the time axis restores default bar spacing and right offset. Live: after a time-axis zoom-out, double-click returned the chart to the default eight-month view.
- `invertScale` flips the coordinate mapping (`y = inverted ? y0 : height−1−y0`). It flips the price axis, the series, and volume baseline together. Live `invert-price.png` shows descending labels and the volume band moved to the top.
- `alignLabels` (default true) prevents axis labels from overlapping:
  - collect visible labels plus the main source label set;
  - treat labels above/below the main source's first label separately;
  - sort outward from the center/main label, then stack by each label's top/bottom/total height;
  - clamp the first/last label to the top/bottom edge.
- The last-price chip participates as a reserved label region. In live percent mode, the 40.00% tick was omitted beneath the +40.23% chip.

### 3.5 Price tick selection

Artifact-derived (`22240:449648`, `22240:450311`):

```text
tickMarkHeight = ceil(2.5 * fontSize)                  // 30 px at font 12
desiredStep    = (highLogical - lowLogical) * tickMarkHeight / height
step           = smallest candidate > desiredStep
```

Candidates are generated from six divisor sequences — `[2,2.5,2]`, `[2,2,2.5]`, and `[2.5,2,2]`, each in integral and non-integral variants — applied to powers of ten. The mark builder then:

1. starts at `high - (high mod step)`;
2. walks down while `value > low`;
3. skips a mark when `|y − previousY| < tickMarkHeight`;
4. in log mode recomputes `tickSpan` after each mark, which is why log labels are not a fixed price step;
5. marks “round” values bold using `base = 10^-ceil(log10(step))`.

The live normal axis (step 5 over 115 points) and live log axis (irregular sequence) are consistent with this algorithm. Atlas currently uses a fixed target count and a single 1/2/2.5/5 step rule, so it cannot reproduce either the 30 px minimum gap or the log sequence.

### 3.6 Lock, invert, and reset policy

**Lock price to bar ratio.** The context menu showed `Lock price to bar ratio 0.9826` in `axis-menu4.png`. Artifact-derived behavior:

- the pane holds a `currentPriceScaleRatio`;
- for the locked main pane, the series price range is computed around the midpoint of the visible high/low with
  `halfRange = 0.5 · internalHeight / (barSpacing / ratio)`;
- min/max price ranges are derived from `priceRangeByScaleRatio(scale, minBarSpacing|maxBarSpacing, ratio)`;
- mode switches are disabled while the main scale is locked or the style is Point & Figure (`_updateScalesActions` at `22240:248269`);
- the exact gesture semantics while locked (whether axis drag changes the ratio or unlocks) were not isolated live.

**Reset policy in the captured web build.** There is no single “reset” that covers every state:

- price axis double-click → autoscale on, manual range cleared, time unchanged;
- time axis double-click → default spacing/right offset, price unchanged;
- context menu “Reset scales” exists separately;
- reload of an unsaved public chart → mode and manual range reset (the capture did not isolate inverted state);
- entering percent/indexed discards the manual range and forces autoscale; leaving does not restore it (see §3.1);
- Charting Library hosts can persist `PriceScale.state()`, which includes manual range, mode flags, margins, alignLabels, log formula, and `hasCalculatedPriceRange`.

Atlas must choose one documented policy rather than inherit this split.

### 3.7 Tick/format precision

TradingView prints prices through the symbol's `priceFormat`:

- `format`: `price`, `volume`, or `percent`;
- `minmov`, `pricescale`, `minmove2`, `fractional`, `variableMinTick` determine tick size and decimal count;
- percentage/indexed modes use their own formatters (`getPercentageFormatter`, and a `PriceFormatter({priceScale:100,minMove:1})` for indexed);
- time-axis labels use `tickMarkFormatter(date, tickMarkType)` and must use UTC, not the host-local timezone.

**`variableMinTick` grammar** (public `variable_tick_size`; artifact module 980473):

```text
<tick> <priceLimit> <tick> <priceLimit> ... <tick>
"0.01 10 0.02 25 0.05"
```

- Tokens alternate tick and price limit; the token count must be odd, with the final tick unbounded.
- `0.01` applies below price `10`, `0.02` below `25`, and `0.05` at/above `25`. Bounds are exclusive in the documented example; the artifact formatter has an optional equality mode.
- A tick token may be decimal (`0.01`) or fractional (`1/32`). A three-part fraction (`1/32/2`) sets `minMove2 = 2` for fractional display; its base tick is still `1/32`.
- The public contract skips `variableMinTick` for `fractional` formats. A malformed schedule falls back to the base `tickSize`/minTick; it does not become a list of tick candidates.

Atlas Step 1 models this as `VariableMinTickEntry[]` plus `tickForPrice(format, price, inclusive?)`; it does **not** reduce the schedule to one preferred tick.

Live examples: normal labels `245.00`, `250.00`; percent `46.00%`, `0.00%`; indexed `140.19`; last chips `347.73`, `+40.23%`, `140.19`.

This is materially different from Atlas's `decimalsForSpan` heuristic, which changes precision based on the visible price span rather than the instrument's tick size. Step 1 derives decimals from `tickSize` with a 15-decimal JS safety cap; the artifact's `calculateDecimal` has no cap.

### 3.8 Time scale

Artifact-derived x mapping (`22240:561124`):

```text
baseIndex = last data bar index (0 when empty)
x(i) = width - (baseIndex + rightOffset + 0.5 - i) * barSpacing
```

For uniform index weights, `coordinateToFloatIndex` is the exact inverse, rounded to six decimals; `coordinateToIndex` rounds to an integer.

Constants and defaults:

| Item | Value | Source |
| --- | --- | --- |
| Minimum bar spacing | 0.5 px | `22240:554967`; docs |
| Maximum bar spacing | `width` with low-density feature, else `width/2` | `22240:570028` |
| Minimum visible bars | 1 (low density), else 2 | `22240:554967` |
| Default bar spacing | 6 px; style-specific overrides (e.g. 82) | `22240:574461` |
| Default right offset | 10 bars | `22240:577855`, docs `defaultRightOffset` |
| Default right offset percentage | 5%, `usePercentageRightOffset=false` | `22240:578008` |
| Wheel/step zoom | `new = old · (1 + delta/10)` | `22240:568106` |
| Time-axis drag | `new = start · (width−x)/(width−startX)` | `22240:572281` |
| Resize policy | `lockVisibleTimeRangeOnResize=false`, `rightBarStaysOnScroll=true` | `22240:554967` |
| `preserveBarSpacing` | false | `22240:554967` |

Time-axis marks are thinned by a measured pixel budget:

```text
markGapPx = 5 * (fontSize + 4)        // 80 px at font 12
markStepBars = round(markGapPx / barSpacing)
```

Only marks within the visible strict range (plus a small tail window) are emitted. This is a **label-width budget**, not a fixed calendar gap; the calendar layer chooses the unit (minute/hour/day/week/month/year) inside that budget.

Pan clamp (`correctOffset`, `minRightOffset`, `maxRightOffset`):

```text
minRightOffset = firstIndex - baseIndex - 1 + minVisibleBarCount
maxRightOffset = width/barSpacing - minVisibleBarCount
                 (or futureContentBoundary.index - baseIndex + boundaryPx/barSpacing)
rightOffset is clamped into [minRightOffset, maxRightOffset]
```

This guarantees at least `minVisibleBarCount` data bars remain visible at either extreme. It is **viewport-relative**, not a fixed number of bars.

Zoom:

- `zoom(x, delta)` changes spacing by 10% per notch; cursor anchoring is optional.
- With `rightBarStaysOnScroll=true`, the right bar stays fixed during ordinary scrolling; the UI passes the opposite mode when it wants a cursor-anchored zoom.
- Live wheel zoom at x=400 kept content under the cursor; a toast said “Press and hold ⌘ while zooming to maintain the chart position”, so the public chart offers a modifier that preserves the right-edge position instead of the cursor anchor.
- Atlas already uses ±10% steps (`gestures.ts:57`), which is parity. The anchor and modifier behavior are not parity.

Time-axis drag:

- right edge stays fixed;
- drag right → smaller spacing → zoom out;
- live +200 px drag changed the view from roughly 8 months to 14 months.

Fit content:

- `zoomToBarsRange(first, last)` sets `rightOffset = last − baseIndex`, then `barSpacing = width / max(weighted span, minVisibleBarCount)`, then clamps the offset;
- it does not add a fixed 10-bar gutter;
- the public “All” preset additionally changed the interval to 1M, so `range-all.png` is evidence for fit-all intent, not a pure `fitContent` pixel oracle.

### 3.9 Layout, gutters, last-price chip, session separators

- Live default: 970 px plot, 64 px right price gutter, 28 px time-axis strip, 12 px font, 1034 px chart container.
- Price labels are right-aligned? No: on the right gutter they are left-aligned at `plotRight + 8`; on the left gutter they are right-aligned at `plotLeft − 8`. Each chip is gutter-width minus a 5 px inset.
- Multiple scales on the same side are separate axis widgets in TradingView; they do not overprint. **Inferred** from per-axis widget creation (`22240:249517`), not observed with two same-side scales live.
- **Chip model.** There is one main last-price chip per main source, painted at the last value coordinate. It can carry a second line (opposite-mode text) and a third line (countdown) *inside the same chip* via `seriesLastValueMode`/`countdownText` (`22240:1131173`). Other enabled axis views — previous close, high/low, pre/post/night price, study last values — are **separate chips** and participate in label layout independently.
- `percent-base2.png` shows the main filled `+27.77%` chip, a separate outlined `+11.06%` label at a different coordinate, and a dark `+4.87%` crosshair chip. This is **two separate axis chips plus crosshair**, not a two-line chip. The exact source of the `+11.06%` secondary label is unresolved; previous-close and high/low labels are unchecked in the captured menu, so a different enabled axis view (likely pre/post/night or an auxiliary label) is responsible.
- **Off-screen chip policy is unresolved.** The earlier “pinned to pane edge” reading of `percent-base2.png` was wrong: `+27.77%` is inside the 30% top band at its true percent coordinate. No capture places the main chip outside the pane. Atlas currently clamps the chip to the pane; do not encode that as TradingView parity until a probe exists. Gate Step 4 on this probe.
- A countdown line can appear under/inside the last-price chip (`6d 12h` in `range-all.png`); the captured build enables countdown for the price axis but the public page may hide it depending on settings.
- Session separators: available, color `#4985e7`, dotted, width 1, default hidden, disabled for D/W/M timeframes. Daily charts therefore show only ordinary time-grid lines; intraday charts can add session boundaries.
- The time-axis corner shows the current clock (`08:08:34 UTC` live) and adjustment state (`ADJ`); this is chrome, not part of the scale math.

### 3.10 A/L controls and scale assignment

- Each price axis creates its own A/L button pair (`22240:249517`).
- A toggles `autoScale`; L toggles `log`.
- Buttons are hidden by default and revealed on hover or tap; “always on” is a user setting.
- For the main-series axis, Regular/Percent/Indexed/Log are disabled when `lockScale` is on or the style is Point & Figure. Auto is disabled when `autoScaleDisabled` is set (`22240:248269`).
- The scale context menu contains: Auto (fits data to screen), Lock price to bar ratio, Scale price chart only, Invert scale (`⌥I`), Regular, Percent (`⌥P`), Indexed to 100, Logarithmic (`⌥L`), Move scale to left, Labels, Lines, Plus button, More settings….
- The Labels submenu contains: Symbol name label, Symbol last price label, Symbol previous day close price label, Pre/post/night market price label, High and low price labels, Bid and ask labels, Indicators and financials name labels, Indicators and financials value labels, Countdown to bar close, No overlapping labels. “No overlapping labels” is the `alignLabels` toggle.
- Moving a scale to the left moves the gutter, chart origin, last-value chip, and adjacent chrome; live `scale-left.png` shows the axis on the left and the chart origin/chrome shifted right (the vertical toolbar itself stays at x≈27).
- Per-axis mode state is independent: one pane can have a percent study axis while another has a normal or log axis.

### 3.11 Cancel, error, resize, and stale input

- **Axis-drag cancel.** TradingView snapshots the range at `startScale` and commits through `endScale`; no rollback path is visible. Atlas clears `_axisDrag` on pointer cancel/lost capture/window blur but does not restore the pre-drag range, so a cancelled drag leaves a partial manual scale. Recommended: make the gesture a transaction with explicit commit/cancel, even if the commit policy is “keep partial”.
- **Wheel zoom.** Immediate, not transactional; each event is a discrete ±10% step.
- **Resize.** Captured options are `lockVisibleTimeRangeOnResize=false` and `rightBarStaysOnScroll=true`. A width change keeps bar spacing and clamps the offset; it should not silently change the zoom level. Atlas keeps `firstBar` when the view is panned into history and only pins the right edge when already at latest; therefore a width change shifts the visible content for a panned view.
- **Reload.** See §3.6.
- **Stale feed response.** Atlas uses a monotonically increasing `loadToken`; a stale response is dropped. The previous scale remains until a successful load and `_updateScales` pass. A failed load emits `error` and leaves the previous chart/scale intact; it does not reset to an empty scale.
- **Missing bars inside the viewport.** Percent/indexed base resolution must search forward for the first finite non-zero main-source value; otherwise an empty margin makes the base `undefined` and the transform meaningless.

### 3.12 Edge-case behavior

| Case | Captured behavior | Basis |
| --- | --- | --- |
| Empty data | No marks; price range falls back to `−0.5..0.5` only if no previous range | artifact |
| One bar | Series range expands by `5/pricescale` then scale-level ±0.5 if still flat | artifact |
| Flat series | Same as one bar; expands each side by 0.05 for default pricescale 100 | artifact |
| Zero/negative price in log | Transform: `toLog(0)=0`, negative sign-preserved. Autoscale: finite zero included; NaN/Infinity excluded. No `1e-9` clamp. | artifact |
| Negative percent base | Sign-aware formulas; indexed base maps to −100 | artifact |
| Huge price base | Base-specific log offsets; `1e305` coordinate cap | artifact |
| Tiny price base | `toLog` cutoff `1e-25`; `fromLog` cutoff `1e-15`; no general epsilon clamp | artifact |
| Fractional prices | Rendered from `minmov/pricescale`, not from visible span | docs + artifact |
| Percent/indexed + resize | Spacing still clamps; manual scaling refused | artifact + live |
| DPR > 1 | Separate horizontal/vertical pixel ratios; axis drawn in bitmap space | artifact |
| Reload, unsaved public chart | Mode and manual range reset | live |

## 4. Atlas gap map

Behavior baseline `0392189`. Line numbers were verified against the working tree at `c04a8e9`; the only scale-path change since the baseline is the host-lifecycle addition in `chart.ts` (no logic in the functions cited below).

### 4.0 Constant comparison

| Constant | TradingView (captured) | Atlas (baseline) | Atlas source |
| --- | --- | --- | --- |
| Price axis width | 64 px (56 compact) | 64 px (56 compact) | `renderer.ts:244`, `pane-layout.ts:42` |
| Time axis height | 28 px | 28 px | `renderer.ts:300` |
| Axis font | 12 px | 11 px fixed | `renderer.ts` draw calls |
| Price tick gap | `ceil(2.5·fontSize)` = 30 px | `pane.height/48` target count | `scale.ts:133`, `renderer.ts:558` |
| Time tick gap | 80 px mark budget (`5·(fontSize+4)`) | 96 px generation, 72 px label guard | `scale.ts:537`, `renderer.ts:666` |
| Price margins | 10% top / 8% bottom of height | 20% / 20% of range | `chart-settings.ts:259`, `scale.ts:74` |
| Flat source range | ±5/pricescale | max(2%·\|lo\|, 0.5) | `scale.ts:88` |
| Flat scale range | ±0.5 logical | same (different units) | `scale.ts:88` |
| Min bar spacing | 0.5 px | 0.5 px | `scale.ts:151` |
| Max bar spacing | width or width/2 | width or width/2 | `scale.ts:154` |
| Default bar spacing | 6 px | plotWidth / 150 bars | `chart.ts:1429`, `timeframe.ts:241` |
| Default right offset | 10 bars | 5 bars | `scale.ts:166`, `chart-settings.ts:263` |
| Pan clamp | viewport-relative, ≥2 bars visible | fixed ±500 bars | `scale.ts:208` |
| DPR | hpr/vpr, no observed cap | capped at 2 | `chart.ts:1885` |

### 4.1 `src/core/scale.ts`

| File/function | Current behavior | Required change | Test |
| --- | --- | --- | --- |
| `PriceScale.project` / `unproject` (`scale.ts:47`, `:56`) | `log` clamps any non-positive price to `1e-9`; `percent` falls back to the price itself when `base` is null (all values become 0); no indexed mode | Implement TV sign-preserving log with offsets; reject invalid percent base instead of substituting; add indexed-100; return a typed result for invalid inputs | Unit: −100/0 in log; base null/0; negative base; round-trip linear/log/percent/indexed |
| `PriceScale.setPriceRangeWithMargins` (`scale.ts:74`) | Margins are percentages of the price range; default 20/20; clamp 0..100; flat expansion `max(2%·\|lo\|, 0.5)` | Margins are fractions of pane height; defaults 10/8; clamp 0..30; flat expansion `±5/pricescale` at source level then `±0.5` logical at scale level | Unit: pixel positions of data high/low; flat 0.0001-tick instrument; one bar; margin clamp |
| `PriceScale.label` (`scale.ts:125`) | Format is selected by mode percent **or** `labelMode` percent; precision from `decimalsForSpan` (4 below 0.5, 2 below 1000, 0 above) | Keep transform and format orthogonal (mode never decides format); precision from symbol `priceFormat` (`pricescale`, `minmov`, `minmove2`, `fractional`); distinct percent/indexed/volume formatters | Unit: 0.0001 tick; 10,000+ price; percent/indexed labels; drawdown |
| `PriceScale.ticks` (`scale.ts:133`) | Target count `pane.height/48`; `niceTicks` with 1/2/2.5/5; fixed logical step in log; no label-height collision; no bold ticks | Use `ceil(2.5·fontSize)` gap and divisor-sequence candidate steps; log-aware recomputation; bold round marks; skip/stack by measured label height | Unit: 791 px/font 12 yields 30 px gap; log sequence; dense axis |
| `PriceScale.setMode` (`scale.ts:42`) | `base` is null for all non-percent modes; no mode-change conversion; no indexed/invert | Represent `normal/log/percent/indexed100` + `invert`, `alignLabels`, `autoScale`, `lockScale` explicitly; match TV conversion (entering percent/indexed → auto, discard manual; leaving → convert current range; log↔normal convert; invalid log → auto) | Unit: normal→log→normal; normal→percent/indexed manual discarded; leaving percent does not restore manual |
| `TimeScale` (`scale.ts:159`) | `marginRight=5`; `limitLeft/Right=500` fixed bars; `scrollToLatest` sets spacing from visibleBars (function default 160; chart passes 150 for daily); no percentage right offset | `rightOffset` default 10; viewport-relative clamp preserving 2 visible bars; default spacing 6; optional percentage right offset; no fixed 500-bar blank views | Unit: right offset 10; pan clamp leaves 2 bars visible; default spacing 6; percentage mode |
| `TimeScale.zoomAt` (`scale.ts:223`) | Rounds anchor to nearest bar center; no fractional anchor; public `chart.zoom` passes `plotWidth/2` instead of `plotLeft + plotWidth/2` | Fractional index anchor: `indexForX(anchorX)` preserved exactly; optional right-edge anchor; fix public zoom origin | Unit: no sub-bar drift after repeated zoom; anchor invariant; left-gutter center |
| `TimeScale.scrollToLatest` (`scale.ts:235`) | Sets spacing to `plotWidth/visibleBars`; uses margin 5 | Reset to default spacing 6 (style-aware) and right offset 10; separate “scroll to realtime” from “reset time scale” | Unit: reset state; follow-latest state |
| `timeTicks` (`scale.ts:537`) | Fixed `minPixelGap=96`; bounds are `x >= 0 && x <= scale.plotWidth`, which ignores `plotLeft` when a left gutter exists; fallback ignores left margins | Use measured label gap (TV: `5·(fontSize+4)` ≈ 80 px) and text width; compare against `plotLeft/plotRight`; include projected margins | Unit: left-gutter case; long labels; projected-margin ticks |
| `TimeScale.xForIndex` / `indexForX` | Good round-trip in the no-gutter case | Keep, but verify with non-zero `plotLeft` and fractional indices | Unit: round-trip ±1e-9 with left axis |

### 4.2 `src/chart.ts`

| File/function | Current behavior | Required change | Test |
| --- | --- | --- | --- |
| `_updateScales` (`chart.ts:2001`) | Percent base is `bars[round(firstBar)]?.c ?? 1`; includes ±1 overscan; returns early on empty range leaving stale scale; `labelMode` overwritten every frame | Resolve base by scanning visible main-source values (first finite non-zero; then right); autoscale over strict visible range; reset to a defined empty range; derive `labelMode` from the scale's format, not chart type each frame | Unit/integration: pan into margins; empty range; drawdown + studies |
| `_updateScales` manual branch (`chart.ts:2068`) | Pane `min/max` (projected) wins over `_manualRange`; `_manualRange` can hold raw or projected values depending on caller | One raw manual range per scale; project only on demand; never persist projected min/max; apply the mode-conversion policy from §3.1 | Unit: log/percent manual range round-trip; no double projection; normal→percent manual discarded |
| `_updateScales` drawdown (`chart.ts:2001`) | Drawdown uses linear transform + percent format (the right choice), but autoscale still includes raw-price studies/compare, flattening the percent axis; when the primary is drawdown, `primaryBase` is near zero and mapped compare values collapse | Exclude incompatible raw-price sources from drawdown autoscale, or convert them into the drawdown percent domain. Never map a compare series through a near-zero drawdown `primaryBase` | Integration: drawdown + price study + percent compare; assert y-range does not collapse |
| `buildCompareOverlay` (`core/compare.ts:71`) | Maps compare into the primary price domain using `visible.from` (includes overscan) and `primaryBase`; percent/drawdown primary makes the base semantics unsafe | Use strict first visible bar for the primary base and timestamp alignment; define compare mapping for normal/percent/drawdown: same-domain conversion or exclusion, never absolute-price mapping through a percent base | Unit: normal percent compare; drawdown compare; panned viewport |
| `_updatePaneScales` (`chart.ts:1954`) | Main scale is found only as `side==="right" && mode==="price"`; the scale state cannot distinguish percent **transform** from percent **format**; `log` wins over percent; mode is rewritten every layout pass | Look up main scale by identity/pane flag, not side; per-scale full mode; separate transform from format; don't rewrite mode during layout. Percent-valued study plots may legitimately use linear transform + percent format | Unit: main scale moved left; percent-transform vs percent-format study; log+percent rejection |
| `_persistPaneScale` (`chart.ts:2383`) | Writes projected `scale.min/max` to pane layout; sometimes writes `_manualRange` | Persist raw price range only; one writer | Unit: save/load in log/percent; inspect document |
| `getPaneScaleControls` / `togglePaneAutoScale` / `togglePaneLogScale` (`chart.ts:1617`, `:1638`, `:1662`) | One A/L per pane, primary right scale only; log is a boolean; no percent/indexed/invert; main L changes global `scaleMode` | One A/L state per scale id; full mode menu; left scales; per-scale auto/manual; no primary-only shortcut | Browser/unit: two scales per pane; left scale; study percent/volume/bounded |
| `setScaleMode` (`chart.ts:4025`) | Clears manual range and pane range unconditionally; only supports linear/log/percent | Accept indexed; implement TV policy (entering percent/indexed forces auto and discards manual; leaving converts current range but does not restore manual; log↔normal convert); keep mode across symbol/timeframe; expose per-scale variant | Integration: manual range + normal→percent/indexed→normal; log→normal |
| `_updateAxisDrag` (`chart.ts:3035`) | Price: exponential `exp(Δy·0.006)` around center; Time: exponential `exp(Δx·0.006)` and `zoomAt` anchors cursor; cancel leaves partial range | Price: TV ratio formula with 0.2·height softening and 0.1 floor; Time: `startSpacing·(width−x)/(width−startX)` with right edge anchored (drag right = zoom out); refuse percent/indexed price drag; make drag transactional (commit/cancel) | Browser gesture: direction/sensitivity; percent no-op; right-edge anchor; pointercancel |
| `_handleDoubleClick` (`chart.ts:2802`) | Price-axis hit resets scale; time-axis hit is ignored | Price-axis double-click → auto; time-axis double-click → reset default spacing/right offset | Browser: both axes |
| `_handleWheel` (`chart.ts:2755`) | Axis wheel zooms with `exp(−Δy·0.0015)`; plot wheel uses ±10% steps | Axis wheel should follow the axis scale gesture rules; plot wheel keep ±10% and fractional anchor; decide Cmd modifier policy | Browser: wheel over axis; wheel over plot; Cmd |
| `setSymbol` / `setTimeframe` / `setChartType` (`chart.ts:4262`, `:4280`, `:3963`) | Clear `_manualRange` and `priceScale.manual`, but leave pane-layout `min/max` intact | Clear the same single manual range on symbol/timeframe/chart-type change (unless explicit lock/restore); do not leave a stale range | Integration: manual range then symbol switch; chart-type switch; timeframe switch |
| `resetSettings` / `importState` (`chart.ts`) | `_manualRange` cleared; pane ranges may survive; import accepts pane ranges for a different symbol | Validate ranges against the loaded symbol/format; clear incompatible manual state or migrate explicitly | Integration: import doc with manual range then switch symbol |
| `fitContent` (`chart.ts:4326`) | Includes configured left/right empty bars (default 5 + 5); clears manual price range | Fit bars with no fixed gutter (or documented gutter), keep price autoscale unless reset requested | Unit: first/last bar at plot edges |
| `resize` (`chart.ts:1879`) | `dpr = min(2, devicePixelRatio)`; CSS size floored; 0.5 px grid snapping in CSS space | Preserve true DPR (at least 3) and fractional CSS size; snap hairlines in device space | Visual DPR 1/1.5/2/3; axis line crispness |
| `resize` viewport (`chart.ts:1879`) | If not at latest, keeps `firstBar` on width change, so content shifts; if at latest, pins right edge | Preserve right-edge anchor by default (`rightBarStaysOnScroll`-like), keep bar spacing, clamp offset; no zoom change on resize | Browser: width change while panned; width change at latest |
| `_manualRange` (`chart.ts:642`) | Second copy of manual scale state, mixed raw/projected | Delete; replace with per-scale raw range | Grep/architecture test: no second range |

### 4.3 `src/render/renderer.ts`

| File/function | Current behavior | Required change | Test |
| --- | --- | --- | --- |
| `computePaneLayout` (`renderer.ts:293`) | One fixed 64/56 px gutter per side; all same-side scales share it and overprint | Measure each scale's label width; allocate per-scale columns or merge scales; keep min 64 | Visual: two right scales; long labels; left+right |
| `drawGrid` price labels (`renderer.ts:592`) | Fixed x offset 8; skips ticks within 12 px of last chip for main right only; no `alignLabels`; no edge clamping; no bold; reference line only for drawdown | Shared label layout: reserve main/last labels, stack by measured height, clamp edges, support alignLabels toggle, bold marks; paint 0/100 origin line for percent/indexed | Visual/unit: chip + ticks; study labels; axis edges; percent/indexed baseline |
| `drawOverlay` last price (`renderer.ts:1330`) | Main chip width `max(46, axisW−10)`, height 18, 5 px inset; clamps y; hides when no last bar. No second-line opposite-mode text, no countdown, no last-visible-bar/off-screen policy, no secondary-chip layout | Keep basic geometry; add multi-line main chip (opposite-mode second line, countdown third line), distinguish main/secondary/crosshair chips, reserve both in label layout; off-screen policy is **unresolved** (Atlas currently clamps; do not claim TV pinning) | Visual: main+secondary labels; off-screen probe; countdown; crosshair |
| `drawGrid` time labels (`renderer.ts:638`) | Fixed 96 px generation gap and 72 px label gap; no text measurement; no session separators; no current-time marker | Use measured text widths and TV mark spacing; add session-break painter (available flag, not hard-disabled); optional clock/countdown | Visual: long date labels; session breaks on/off; DST |
| Layout gutters (`renderer.ts:504`) | Axis background paints full height, including panes; separator lines per pane | Keep; add per-scale segments/columns and axis hover highlight if parity requires | Visual: multi-pane, left axis |

**T02/T03 ownership:** T02 owns scale state, transform/format, tick selection, label layout, and chip policy. T03 owns render targets, paint order, canvas/layer splitting, and the render-source registry. T02 may add pure helper functions (`selectPriceTicks`, `layoutAxisLabels`, `chipGeometry`) and minimal call-through wiring; T03 owns the `drawGrid`/`drawOverlay` split and must not have a second implementation of the same policies. See §5.4.

### 4.4 Settings, types, persistence

| File/function | Current behavior | Required change | Test |
| --- | --- | --- | --- |
| `types.ts:19` `PriceScaleMode` | `"linear" \| "log" \| "percent"` | Add `"indexed100"` (and decide whether to rename `linear`→`normal` with a migration alias) | Type test |
| `types.ts` `SymbolInfo` | No `pricescale`/`minmov`/`format`/`minmove2`/`fractional` | Add `priceFormat` to the symbol contract and feed resolution | Feed/type tests |
| Public formatter hooks | No `tickMarkFormatter` / `priceFormatterFactory` equivalent | Add explicit seams for time-tick and price formatting; keep default formatters as the implementation (T00 owns naming) | Type/API contract test |
| `chart-settings.ts:77` | `lockPriceToBarRatio` present but marked unimplemented; no `alignLabels`/`invertScale`/`sessionBreaks`/`countdown` behavior | Add real scale settings and implement or clearly disable them; remove dead flags | Settings round-trip + behavior |
| `chart-settings.ts:729` | Top/bottom margins clamp 0..100 | Clamp 0..30 as TV does; document height semantics | Settings validation |
| `pane-layout.ts:14` `PaneScaleState` | `log: boolean`, projected `min/max` | `mode`, `autoScale`, `invertScale`, `alignLabels`, `lock`, raw `manualRange`, margins/format | Pane persistence/migration |
| `document.ts:21` `ChartDocumentV1` | No viewport; scale range embedded in pane layout | Add scale state + viewport (or a separate owned section); bump version; validate on load | Round-trip/migration |
| `core/menu.ts` | Only “Auto scale price”; no price-scale menu | Add per-axis context menu items and shortcuts with collision handling (`Alt+L` is already drawing lock in Atlas) | Menu/keyboard tests |
| `demo/ui/pane-chrome.js` | A/L always visible; primary scale only | Reveal on hover/tap; render per-scale controls; full mode menu | Browser matrix |

## 5. Recommended single-source-of-truth scale model

The target is one persisted state object per scale and one runtime projection derived from it. Nothing else may store a price range.

### 5.1 State

```ts
type ScaleMode = "normal" | "log" | "percent" | "indexed100";

interface PriceScaleState {
  id: string;
  paneId: string;
  side: "left" | "right";
  mode: ScaleMode;
  autoScale: boolean;
  /** TV `autoScaleDisabled`: prevents the A control from enabling autoscale. */
  autoScaleDisabled: boolean;
  /** TV "Scale price chart only": exclude studies/overlays from this axis autoscale. */
  scaleSeriesOnly: boolean;
  invertScale: boolean;
  alignLabels: boolean;
  lockPriceToBarRatio: boolean;
  /** Capability flags; lock/PnF force auto and disable these modes on the main axis. */
  capabilities: {
    log: boolean;
    percent: boolean;
    indexed100: boolean;
    lock: boolean;
  };
  /** Fractions of pane height, 0..0.30. */
  margins: { top: number; bottom: number };
  /** Raw price units. null = autoscale. Never projected. */
  manualRange: { min: number; max: number } | null;
  /** Formatting is independent of the transform. */
  format: PriceFormat;
}

interface PriceFormat {
  kind: "price" | "percent" | "volume";
  pricescale: number;      // 100 => 2 decimals for minmov 1
  minmov: number;          // 1
  minmove2?: number;
  fractional?: boolean;
  /** "0.01 10 0.02 25 0.05" (space-separated tick/limit schedule). */
  variableMinTick?: string;
}

interface VariableMinTickEntry {
  tickSize: number;
  priceScale: number;
  minMove: number;
  minMove2: number;
  /** Exclusive upper price bound; Infinity for the final entry. */
  price: number;
}

interface TimeScaleState {
  barSpacing: number;      // default 6, clamp 0.5..width/2
  rightOffset: number;     // bars after last bar; default 10
  rightOffsetPercent?: number; // 5, only when usePercentageRightOffset
}
```

### 5.2 Runtime projection

```ts
interface ScaleView {
  state: PriceScaleState;
  bounds: { top: number; height: number };
  logicalRange: { min: number; max: number }; // derived, never persisted
  toY(price: number): number;
  fromY(y: number): number;
  base: number | null;                         // resolved first valid value
  ticks(targetPx: number): PriceTick[];
  label(price: number): string;
  labels(): AxisLabelView[];                   // main chip + secondary + crosshair
}

interface AxisLabelView {
  kind: "last" | "secondary" | "crosshair";
  y: number;
  lines: string[];                             // main may have 1-3 lines
  offscreen: boolean;                          // policy unresolved; see §5.4
  sourceId?: string;
}
```

Invariants:

1. `manualRange` is the only manual price state. It is stored in raw price units.
2. `logicalRange` is recomputed from state + visible sources + margins on every frame that needs it.
3. The percent/indexed base for drawing is resolved once per visible-range revision:
   - start at the first visible index of the main source;
   - search right for the first finite, non-zero value;
   - if none, percent/indexed is invalid: disable the mode for that frame and surface a warning rather than using `1`.
   Autoscale converts each contributing source's own range with that source's first valid value (TV behavior); the drawing transform still uses the main source base.
4. `mode` and `format` are orthogonal. `percent` mode means “percent transform”; `format.kind === "percent"` means “print with `%`”. Drawdown uses normal transform + percent format.
5. Invert is a coordinate-space operation applied after the transform; it never changes the stored range or margins.
6. Margins are fractions of height. Autoscale range excludes margins; coordinate mapping includes them.
7. `lockPriceToBarRatio` is an invariant on `priceRange / barSpacing`; changing spacing/height recomputes the range rather than changing the ratio.
8. Log policy is split:
   - **Transform:** `toLog(0)=0`; finite negative values are sign-preserved; `toLog`/`fromLog` use the explicit `1e-25`/`1e-15` cutoffs.
   - **Autoscale:** finite zero is a valid input and is included; NaN/Infinity are excluded and reported. Percent/indexed skip a source only when no valid base value exists. No silent `1e-9` clamp.
9. Time-scale `rightOffset` is the only time viewport state persisted; `firstBar` is derived.
10. Pan clamp keeps at least two data bars visible and is expressed in viewport units, not a fixed 500-bar allowance.
11. Mode conversion follows §3.1: entering percent/indexed forces auto and discards manual; leaving converts the current range but does not restore manual; normal↔log converts; percent/indexed→log converts through prices and keeps auto state; invalid log conversion falls back to auto.
12. Main last-price chip and secondary axis labels are distinct `AxisLabelView`s. Off-screen placement is a T02 decision that is **not yet made**; do not encode Atlas's clamp as TV parity before the Step 4 probe.
13. Compare and study sources on a percent/drawdown axis must be in the same value domain. Never map absolute prices through a percent-valued primary base; drawdown excludes or converts raw-price sources.

### 5.3 Reset policy (recommended)

| Event | Mode | Manual price range | Time viewport |
| --- | --- | --- | --- |
| Price-axis drag | unchanged | set manual | unchanged |
| Price-axis double-click | unchanged | clear (auto) | unchanged |
| Time-axis drag | unchanged | unchanged | change spacing, right edge anchored |
| Time-axis double-click | unchanged | unchanged | reset to default spacing/right offset |
| A/L | auto or log toggle for that scale | auto→manual captures current; manual→auto clears | unchanged |
| Symbol change | keep mode | **clear** | reset unless `resetOnSymbolChange=false` |
| Timeframe change | keep mode | **clear** | reset |
| Chart-type change | keep mode unless type forbids it (e.g. PnF log) | **clear** | keep if bar count allows |
| Enter percent/indexed | new mode | **discard**; force auto | unchanged |
| Leave percent/indexed | new mode | convert current range to prices; **do not restore** discarded manual | unchanged |
| Percent/indexed → log | new mode | convert through prices; keep autoscale state; manually discarded range stays discarded | unchanged |
| Normal ↔ log | new mode | convert range; invalid log conversion → auto | unchanged |
| Reload | restore persisted mode | restore only if validated for the loaded symbol/format; otherwise clear | restore persisted spacing/right offset |
| Import document | use document | validate/migrate; clear incompatible ranges | use document viewport if present |

### 5.4 T02/T03 ownership and chip gate

**Ownership boundary.** T02 owns:

- `PriceScaleState` / `TimeScaleState`, transform and format;
- per-scale base resolution, autoscale inputs, margins, manual range;
- tick selection, `alignLabels` label layout, main/secondary/crosshair chip policy;
- pure helpers that T03 can call or move: `selectPriceTicks`, `selectTimeTicks`, `layoutAxisLabels`, `chipGeometry`.

T03 owns:

- render targets, canvas/layer stack, paint order, invalidation;
- the `drawGrid`/`drawOverlay` split into render sources;
- moving T02's pure helpers into axis render sources without reimplementing the policy.

T02 implementation may add call-through wiring in `renderer.ts`, but no second `drawGrid`/`drawOverlay` implementation and no paint-order ownership. If T03 rebases after T02, T03 takes the helpers as-is.

**Chip gate.** Step 4 is blocked until:

1. a controlled probe determines the source of the `+11.06%` secondary label in `percent-base2.png` (pre/post/night vs auxiliary label);
2. the main-chip off-screen policy is defined (clamp, hide, or edge-pin) and tested;
3. the main chip's second/third lines (`seriesLastValueMode`, countdown) and secondary-label collision reservation are specified;
4. the T02/T03 boundary above is accepted.

## 6. Implementation plan (do not implement in this round)

### 6.0 Gate status

| Step | Gate | Status after this P0 pass |
| --- | --- | --- |
| 1 — pure scale model/transforms/tests | Corrected evidence + model text | **IMPLEMENTED — Gate B PASS**; see §7.1 |
| 2 — autoscale/range ownership | Mode-conversion decision + one raw owner | **IMPLEMENTED — Gate B PASS**; see §7.2. Step 2b/T10 migration remains |
| 3 — axis interaction | Step 1 Gate B PASS; Step 2 Gate B PASS | May start after Step 2 |
| 4 — ticks/labels/gutters/chip | Chip model probe + T02/T03 boundary accepted | **BLOCKED**; see §5.4 |
| 5 — time-scale viewport | Step 1/2 | Can proceed after Step 2 |
| 6 — verification | Steps 1–5 | Later |

### Step 1 — Pure scale model and tests

- Extract `core/scale-model.ts` (or rewrite `scale.ts`) with the state/view split above.
- Add pure functions for the four transforms and inverses, including negative-base, zero-log, and sign-preserving log cases.
- Add `PriceFormat` parsing and decimal/tick derivation.
- Add unit tests for round-trip, base resolution, flat/empty, extreme values, and precision.

**Gate:** all transform tests pass without DOM/canvas. **Gate B PASS**; see §7.1.

### Step 2 — Autoscale and range ownership

- Replace `_manualRange` and pane `min/max` with one raw `manualRange` per scale.
- Implement source ranges, invalid-base skipping (percent/indexed only), finite-zero log inclusion, `scaleSeriesOnly`, drawdown/compare source filtering, and height-based margins.
- Make symbol/timeframe/chart-type resets clear the same range.
- Implement the §3.1 mode-conversion policy: entering percent/indexed discards manual and forces auto; leaving converts current range; log↔normal converts.
- Use the existing pane-layout/document shape for now; do **not** bump the document version. T10 owns the final projected→raw migration and explicit height-margin fields.

**Gate:** grep proves one manual-range representation; symbol/timeframe and mode-conversion integration tests pass. **PASSED**; see §7.2. Study panes retain legacy range padding and indexed runtime remains Step 2b.

### Step 3 — Axis interaction

- Price-axis drag: TV ratio formula, 0.1 floor, no drag in percent/indexed, lock handling.
- Time-axis drag: TV ratio formula, right-edge anchor, direction test.
- Double-click policy for both axes.
- Wheel policy: ±10% plot zoom with fractional anchor; axis wheel behavior; Cmd modifier decision.
- A/L controls per scale, per-side; hover/tap reveal.
- Scale context menu and shortcuts (resolve `Alt+L` collision with drawing lock).

**Gate:** gesture matrix passes; percent drag is a no-op; right-edge time drag moves in the correct direction.

### Step 4 — Ticks, labels, gutters, chip

- New tick selector with `ceil(2.5·fontSize)` and divisor sequences; log recomputation; bold marks.
- `alignLabels` stacking and edge clamping.
- Per-scale gutter width measurement and columns; left-axis correctness.
- Main chip: multi-line opposite-mode/countdown text; secondary labels and crosshair are distinct; collision reservation.
- Off-screen policy: probe, decide, test; do not encode Atlas's current clamp as TV parity.
- Session-separator painter and optional clock.
- Time-label text measurement and dynamic gap; fix left-gutter bounds.
- Keep all of the above as pure helpers; T03 owns the final `drawGrid`/`drawOverlay` split and paint order (§5.4).

**Gate:** chip probe + T02/T03 boundary accepted, then DPR 1/1.5/2/3 screenshots match captured label gaps and collision behavior. **Held until §5.4 is satisfied.**

### Step 5 — Time-scale viewport

- `rightOffset` default 10; bar spacing default 6 (style-aware); percentage option.
- Viewport-relative pan clamp preserving two bars.
- `fitContent` without fixed 5+5 gutter; separate reset.
- Persist spacing/rightOffset in the document.

**Gate:** property tests over widths, spacings, lengths; no blank viewport at clamp extremes.

### Step 6 — Verification

- Add the matrix in §8 to CI (unit + browser).
- Capture new goldens at DPR 1/2/3 with a fixed fixture, not the live public chart.
- Compare against the T02 live observations for label count/gap, chip behavior, and mode transforms.

## 7. Implementation log

- **Commit(s):** none.
- **Source/test changes:** Step 1 added `src/core/scale-model.ts` and `tests/unit/scale-model.test.ts`; no existing source file was modified.
- **Created/updated docs:** this document only.
- **P0 documentation correction pass (2026-10-24):** corrected 39352 identity and byte counts, qualified the directory digest, scoped mode conversion, split zero-log transform/autoscale policy, removed the unsupported chip-pinning claim, added compare/drawdown interaction, added the T02/T03 boundary, and updated gates. Review: `docs/parity/reviews/T02-analysis.md`.
- **Local-only evidence:** `.parity-evidence/tradingview/2026-10-24/t02-live/` (screenshots and Playwright probes; git-ignored).
- **REA:** focused five-file analysis; capture-time and verifier re-run Evidence IDs in §2.2.

### 7.1 Step 1 implementation — pure scale model (2026-10-24)

**Files added**

- `packages/charts/src/core/scale-model.ts`
- `packages/charts/tests/unit/scale-model.test.ts`

**API implemented**

- `ScaleMode = "normal" | "log" | "percent" | "indexed100"`.
- `PriceFormat`, `ResolvedPriceFormat`, `PriceScaleState`, `TimeScaleState`, `ScaleCapabilities`, `ScaleMargins`, `ScaleRange`, `ScaleView`, `ScaleTick`, `AxisLabelView`.
- Pure transforms and inverses: `toLog`/`fromLog`, `toPercent`/`fromPercent`, `toIndexed100`/`fromIndexed100`, `priceToLogical`/`logicalToPrice`.
- `logFormulaForBase` with the adaptive `logicalOffset`/`coordOffset` formula.
- `isValidBaseValue` and `resolveBaseValue` (first valid value at/right of the first visible; `null` when none; never substitutes 1).
- `parsePriceFormat`, `parseVariableMinTickSchedule`, `tickForPrice`, `decimalsForTickSize`; `ResolvedPriceFormat` exposes `tickSize`, `decimals`, and `variableMinTickSchedule` (no single preferred tick).
- `VariableMinTickEntry` models the space-separated alternating tick/price-limit schedule; `1/32/2` carries `minMove2 = 2`.
- `MAX_PRICE_DECIMALS = 15` is the JS Number safety cap for decimal derivation.
- Empty/flat helpers: `normalizeScaleRange`, `emptyScaleRange`, `isFlatRange`, `expandFlatPriceRange`, `expandFlatLogicalRange`, `finalizeScaleRange`.
- `modeChangeEffect` encodes the documented asymmetric conversion policy. It is metadata only; no chart wiring.

**Deliberate boundaries**

- Existing `PriceScale`/`TimeScale` classes are untouched; their public API is unchanged.
- No edits to `src/chart.ts`, `src/render/*`, `src/core/document.ts`, `src/core/pane-layout.ts`, demo UI, or `apps/web`.
- No autoscale ownership, mode-change wiring, renderer, or persistence changes.
- `scale-model.ts` is not exported from `core/index.ts` yet. This avoids changing the public `@terminal/charts/core` surface before Step 2/T00 decides the export contract; Step 2 can import it by relative path.
- `ScaleMode.normal` intentionally replaces the legacy `"linear"` name; Step 2 owns the mapping and migration.

**Verification**

```bash
pnpm --filter @terminal/charts typecheck
# pass

pnpm --filter @terminal/charts test
# dirty tree: 46 files / 349 tests (includes 13 committed T12.0 visual-selector tests)
# Step 1-only: 45 files / 336 tests (321 pre-existing + 15 scale-model tests)

pnpm --filter @terminal/charts demo:check
# pass; demo bundle 566.3 KiB (budget 576 KiB)
```

**Step 1 matrix coverage (narrowed)**

- S01/S02: logical transform round-trip and equal-ratio deltas; `toY`/`fromY` are not implemented in Step 1.
- S03–S06: covered, including non-identity indexed bases and rightward base resolution.
- S07/S08: **not integration-tested**; S08 is only the array-level resolver.
- S09: transform only (`toLog(0)=0`, sign preservation); autoscale inclusion is Step 2.
- S10: partial — huge/tiny values and cutoff edges, no tick selection.
- S11/S12: flat/one-bar ranges at multiple pricescales; S13 is only the empty range, not last-chip behavior.
- S14/S15: **not implemented** (margins/clamp belong to a later step).
- Format tests: `variableMinTick` schedule boundaries/fractions, `1e9`/`1e10` decimals, fractional skip, malformed fallback.

**Gate B fixes applied:** corrected `variableMinTick` grammar/schedule, fixed sub-nano `decimalsForTickSize`, added mutation-resistant indexed/log/adaptive-formula/flat-price/cutoff assertions, and narrowed the coverage/count claims.

**API/type conflicts**

None. No existing symbol was redefined; `PriceFormat`/`ScaleMode`/`ScaleView` are new names. The only naming decision to carry into Step 2 is `ScaleMode.normal` ↔ legacy `PriceScaleMode.linear`.

### 7.2 Step 2 implementation — runtime autoscale and raw range ownership (2026-10-24)

**Files changed**

- `packages/charts/src/core/scale.ts` — added `PriceScale.setPriceRangeWithHeightMargins`.
- `packages/charts/src/core/pane-layout.ts` — `PaneScaleState.min/max` are raw price units; added optional `scaleSeriesOnly` and `setPaneScaleSeriesOnly`.
- `packages/charts/src/chart.ts` — one raw main range, strict-visible autoscale, mode conversion, resets, drawdown/compare filtering.
- `packages/charts/tests/unit/scale-runtime.test.ts` — Step 2 runtime matrix.
- `packages/charts/tests/unit/scale-ownership.test.ts` — one-owner architecture guard.
- `packages/charts/tests/unit/scale.test.ts` — height-margin mapping test.

**Ownership**

- Deleted `AtlasChart._manualRange`; the only persisted manual range is `PaneScaleState.min/max`, stored in **raw price units**.
- `PriceScale.min/max` remain the runtime projected view; they are derived from the raw pane range each update.
- `_persistPaneScale`, axis drag, wheel-axis scaling, and price pan all write raw `unproject` values to the pane scale.
- `getPaneScaleControls().auto` is derived from the same raw pane range.

**Autoscale**

- Strict visible range: bar centers inside the plot (`ceil(firstBar-0.5)..floor(firstBar+visibleCount-0.5)`); the old ±1 overscan remains only for study evaluation/rendering.
- Default margins are height-based 10% top / 8% bottom; explicit non-default legacy settings retain range-percentage meaning until T09/T10 add dedicated height fields. Values clamp to 0..30.
- Finite zero is included in log autoscale; percent/indexed resolve the base rightward and fall back to linear for a frame if no base exists.
- `scaleSeriesOnly` excludes compare/study sources from the main axis.
- Drawdown excludes raw-price compare and studies entirely; percent-mode compare/studies stay in the primary price domain and are transformed once.
- Study panes retain their pre-Step-2 range padding (0.08) so their painters/hit-test geometry stay stable. Height margins for study panes are Step 2b.
- Flat source ranges use `expandFlatPriceRange(..., pricescale=100)`; empty ranges use −0.5..0.5 unless a raw manual range exists.

**Mode conversion**

- Entering percent/indexed forces autoscale and discards the raw manual range.
- Leaving percent/indexed clears manual and autoscales; the discarded range is not restored.
- Normal↔log keeps the raw manual range and projects it in the new mode; invalid log conversion falls back to autoscale.
- The same policy is applied by `setScaleMode` and `setSettings({scales:{mode}})`.
- Symbol, timeframe, chart-type, and chart-type-option changes clear the same raw main range.

**Persistence / migration TODO**

- The existing pane-layout/document shape is reused; **no document version bump**.
- Legacy documents stored projected `min/max`; Step 2 treats them as raw. `importState` carries an explicit `TODO(T10)` to convert old projected values using the persisted mode and to add dedicated height-margin fields.
- T10 owns the final migration, validation, and any schema change.

**Verification**

```bash
pnpm --filter @terminal/charts typecheck
# pass

pnpm --filter @terminal/charts test
# 54 files / 381 tests passed
# (includes T05/T12 tests; Step 2 added 10 tests plus the B1 regression)

pnpm --filter @terminal/charts demo:check
# pass; demo bundle 572.3 KiB / 576 KiB

pnpm --filter @terminal/charts test:visual:smoke
# 5/5 passed after the intentional 10/8 height-margin golden refresh
# repeat-each=5: 25/25 passed
```

**Remaining Step 2b / T10 work**

- Indexed-to-100 runtime/public mode wiring (Step 1 has the pure transform; legacy `PriceScaleMode` has no indexed value).
- Height margins for study panes and a proper per-scale margin field.
- T10 migration of projected pane ranges to raw and document validation/versioning.
- T12 intentional golden update completed for the 10/8 default margins.

## 8. Acceptance evidence and test matrix

### 8.1 Commands executed

```bash
# Step 2 verification
pnpm --filter @terminal/charts typecheck
pnpm --filter @terminal/charts test          # 54 files, 381 tests
pnpm --filter @terminal/charts demo:check    # pass; 572.3 KiB / 576 KiB
pnpm --filter @terminal/charts test:visual:smoke
# 5/5 passed; goldens refreshed for the intentional 10/8 margins

# Step 1 verification at the Step 1 commit
pnpm --filter @terminal/charts typecheck
pnpm --filter @terminal/charts test          # 46 files, 349 tests
                                             # Step 1-only: 45 files, 336 tests
pnpm --filter @terminal/charts demo:check    # pass; 566.3 KiB / 576 KiB

# baseline scale/time/pane tests
pnpm --filter @terminal/charts exec vitest run \
  tests/unit/scale.test.ts tests/unit/time-axis.test.ts tests/unit/pane-layout.test.ts
# 3 files, 31 tests passed

# live observation (local-only, not committed)
node .parity-evidence/tradingview/2026-10-24/t02-live/probe.mjs
node .parity-evidence/tradingview/2026-10-24/t02-live/menu5.mjs
node .parity-evidence/tradingview/2026-10-24/t02-live/drag.mjs
node .parity-evidence/tradingview/2026-10-24/t02-live/pctdrag.mjs
node .parity-evidence/tradingview/2026-10-24/t02-live/timedbl.mjs
node .parity-evidence/tradingview/2026-10-24/t02-live/reload.mjs
```

Perf numbers: not measured in this round. The scale work is pure arithmetic; the relevant budget is T03 frame time and T12 perf.

### 8.2 Test matrix

| ID | Scenario | Oracle | Type |
| --- | --- | --- | --- |
| S01 | `toY/fromY` round-trip, normal mode, several ranges | exact within 1e-9 | unit |
| S02 | `toY/fromY` round-trip, log, ratios 10→20→40→80 | equal pixel deltas | unit |
| S03 | Percent round-trip with positive base | `p=b → 0`, `p=2b → 100` | unit |
| S04 | Percent round-trip with negative base | TV sign convention; base→0 | unit |
| S05 | Indexed round-trip positive/negative base | base→100 / base→−100 | unit |
| S06 | Invalid base 0/NaN | mode disabled or explicit warning; never collapse to 0%/1 | unit |
| S07 | Percent base after pan | first valid value at/right of first visible; changes with viewport | integration |
| S08 | Percent base when viewport is in empty margin | search right; no `?? 1` | integration |
| S09 | Log zero/negative | `toLog(0)=0`; negative sign-preserved; finite zero included in autoscale; no `1e-9` clamp | unit |
| S10 | Huge/tiny values (`1e-12`, `1e12`, `1e305`) | finite ticks and labels; explicit `1e-25`/`1e-15` cutoffs; no overflow/duplicate ticks | unit |
| S11 | Flat series, pricescale 100 | source ±0.05; scale ±0.5 if still flat | unit |
| S12 | One bar | finite range; center label; no NaN | unit |
| S13 | Empty data | defined empty range; no last chip | unit/browser |
| S14 | Margins 10/8 | data high/low at expected pixel offsets | unit/screenshot |
| S15 | Margin clamp 30 | values >30 rejected/clamped | unit |
| S16 | Axis drag down/up | TV ratio formula; center fixed; 0.1 floor | browser |
| S17 | Percent/indexed axis drag | no-op; A stays on; cursor default | browser |
| S18 | Price-axis double-click | auto restored; time unchanged | browser |
| S19 | Time-axis drag right | spacing decreases; right edge fixed | browser |
| S20 | Time-axis double-click | default spacing/right offset restored | browser |
| S21 | Wheel at x | fractional anchor preserved; ±10% | browser |
| S22 | Manual range + reload | one state restored; no stale dual copy | browser/unit |
| S23 | Manual range + symbol switch | cleared, mode preserved | integration |
| S24 | Manual range + timeframe/chart type | cleared | integration |
| S25 | Manual range + normal→log→normal | range converted both ways, not lost | unit |
| S25b | Manual range + normal→percent→normal | manual discarded on entry; leaving converts current auto range; manual not restored | unit |
| S25c | Manual range + normal→indexed→normal | same as S25b | unit |
| S25d | Manual range + percent→indexed | auto forced; manual discarded | unit |
| S26 | A/L on second scale/left scale | per-scale state changes | browser |
| S27 | Study percent/volume/bounded scale | correct transform vs format; L disabled when required | unit |
| S28 | Two right scales | gutters do not overprint | screenshot |
| S29 | Long price/percent labels | axis widens or clips predictably; no overlap | screenshot |
| S30 | `alignLabels` off/on | overlap allowed/avoided | screenshot |
| S31 | Main chip near tick | nearest label suppressed/stacked; main chip reserved | screenshot |
| S32 | Main chip off-screen | probe decides clamp/hide/edge-pin; test the chosen policy | screenshot |
| S33 | Time tick gap at width 600/1000/1440 | no overlap; dynamic step | unit/screenshot |
| S34 | Left gutter | time ticks cover full plot; bounds compare to plotLeft/plotRight, not `0..plotWidth` | unit |
| S35 | Pan clamp | at least two bars visible at both extremes | property test |
| S36 | Fit content | first/last bar at edges; bar spacing within limits | unit |
| S37 | DPR 1/1.5/2/3 | hairline crispness; text sharp; chip aligned | screenshot |
| S38 | Fractional price (0.00012) | 5 decimals per pricescale, not span heuristic | unit |
| S39 | Session breaks on intraday | separator at session boundary; hidden on D/W/M | screenshot |
| S40 | Countdown on last chip | correct duration/clock; optional off | screenshot |
| S41 | Percent/indexed origin line | 0% / 100 line at correct coordinate; hidden if outside pane | screenshot |
| S42 | Pointer cancel during axis drag | explicit commit or rollback; never a half-applied gesture | browser |
| S43 | Resize while panned | right edge/anchoring policy preserved; no zoom jump | browser |
| S44 | Stale feed response | old response cannot overwrite newer scale/data | integration |
| S45 | Load error | previous chart/scale remains, error surfaced; no NaN/empty-scale corruption | integration |
| S46 | Drawdown + raw-price study + percent compare | no flattening through near-zero drawdown base; incompatible sources excluded or converted | integration |
| S46b | Percent mode + percent-normalized/raw compare | compare mapped in percent domain once; no double transform; autoscale stable | integration |
| S47 | Main + secondary axis chips | two separate chips; opposite-mode/countdown lines stay inside main chip; collision reservation covers both | screenshot |
| S48 | Secondary chip source probe | identify `+11.06%` label source; disable it and confirm disappearance | screenshot/probe |
| S49 | Mode-change conversion matrix | normal↔log, normal→percent/indexed, percent↔indexed, leave percent/indexed | integration |

## 9. Unknowns and residual risk

**Confidence summary**

- **High:** transform formulas, constants/defaults, tick-gap model, time-scale x mapping, spacing limits, right-offset clamp shape, A/L ownership, layout measurements.
- **Medium:** exact live margins, manual-range mode conversion under live interaction, `alignLabels` toggle effect, lock gesture behavior, reload policy for hosted Charting Library, secondary-chip source/off-screen policy.
- **Low:** negative-base/negative-price live presentation, DPR>1 axis appearance, intraday session-break rendering, public-page behavior drift.

1. **Exact live margins.** Artifact defaults are 10% top / 8% bottom of height, but the public chart's measured data-to-edge gap looked asymmetric (about 12% top, 2% bottom at one snapshot). Volume-band layout, source pixel extras, or a build-specific override could explain it. Next probe: pin a fixture and measure high/low pixel positions with volume hidden.
2. **Negative-base live presentation.** The artifact formulas are clear, but the UI behavior for a negative-price symbol in percent/indexed modes was not exercised. Next probe: a synthetic negative-price symbol in a Charting Library test page, not the public chart.
3. **`alignLabels` toggle effect.** The menu item exists and is checked by default; clicking it did not visibly change the main-axis labels in the available capture. Next probe: multiple studies with overlapping labels, toggle on/off, measure.
4. **Lock-price-to-bar gesture semantics.** The ratio formula and disabled mode switches are artifact-derived; whether dragging the axis while locked changes the ratio or unlocks is unresolved.
5. **Mode conversion with a manual range.** The artifact policy is implemented and unit-tested (entering percent/indexed forces auto; leaving does not restore manual). Live interaction was not isolated; the runtime follows the artifact policy.
6. **Reload policy for hosts.** The public unsaved chart resets; a Charting Library host with `saveChartToServer` can persist `PriceScale.state()`. Atlas must state which policy it implements.
7. **Session-break rendering.** Default hidden and disabled on D/W/M; no intraday live capture. Next probe: 5m chart with session breaks enabled.
8. **DPR > 1.** Only DPR 1 was captured. The artifact uses `horizontalPixelRatio`/`verticalPixelRatio`; Atlas caps at 2 and snaps in CSS space. T03 owns the render path, but T02 needs the axis-specific goldens.
9. **Secondary-chip source and off-screen policy.** `percent-base2.png` proves at least two separate chips, but the `+11.06%` source and main-chip off-screen behavior are unresolved. Step 4 is gated on a probe.
10. **REA coverage and root digest.** The five-file run truncates semantic graphs for `22240`, `39352`, `78312`, and `main_chart` (four of five; `chart-renderer` is not named in the limitation). Formulas were read directly from bytes and module 42890 was independently confirmed. The directory digest `ba1ba1…` is capture-time/qualified; current runs return `598ae20e…`. Bundle hashes are authoritative.
11. **T10 projected→raw migration.** Step 2 reuses pane `min/max` as raw price units without a version bump. Legacy documents contain projected values in log/percent modes; T10 must migrate them using the persisted mode and add dedicated height-margin fields.
12. **Study panes and visual goldens.** Study panes retain legacy range padding in Step 2; height margins there are Step 2b. The main 10/8 default changed `initial-dark` from `70/44` to `68/46`; the five provisional T12 goldens were refreshed and are stable (25/25).
13. **Public page volatility.** The live chart is a continuously changing product. Observations are pinned to 2026-10-24 and the listed screenshots; they are not a stable oracle for future builds.

### 9.0 Compare model evidence (REA, 2026-10-25; implementation removed)

> Atlas compare rendering/API was removed on 2026-10-25 to avoid maintaining a
divergent source. The evidence below is retained for the planned study/indicator
reimplementation.


REA analyzed the captured TradingView bundles (`ev_81af3f8006170d91083f681ad32021a7d3a722f26d62eb874fa79f89700268ae`,
parent `ev_a6b2bb5ae8b42fc7ce6620b3e483b8e5556a0ada24896597adc70d7079b3cb34`).
The semantic graph hit a result-budget limit for the large bundles, but the
selected-file static facts and the literal bytes were retained.

Confirmed:

- `studies.6e4807d695c2b31d2cde.js:77178` maps
  `Compare@tv-basicstudies` → `STD;Compare` in the study implementation table.
- `22240.69a6062e1d9b14715f04.js:670557` handles the standard
  `Compare@tv-basicstudies` insertion as a study. The generic insertion path
  places `is_price_study` sources in the main pane and creates a separate pane
  otherwise; the Compare branch forces the main series price scale to percentage.
- `22240.69a6062e1d9b14715f04.js:901040` implements compare-as-overlay with a
  forced `Overlay@tv-basicstudies` study, `setPreferredPriceScale("as-series")`,
  and percentage target-scale mode.
- `22240.69a6062e1d9b14715f04.js:121216` moves a pasted compare source to the
  main price scale and sets percentage mode.
- `59000.b41d687c9d2c6a87c495.js:98023` explicitly treats
  `Compare@tv-basicstudies` as a study in study visibility/value logic.

Conclusion: **TradingView models Compare as a study/indicator**, not as Atlas's
separate `CompareSeries` source. Standard Compare is a price study placed on the
main pane by default; compare-as-overlay is a distinct Overlay study with an
`as-series` price scale. Independent pane/scale UI for standard Compare was not
observed in this capture.

### 9.0a Compare placement UI evidence (historical, 2026-10-25)

A user-provided TradingView screenshot shows the compare symbol row exposing
three explicit actions:

- **Same % scale**
- **New price scale**
- **New pane**

This is runtime/UI evidence for the three compare placement modes (not a static
REA claim). Atlas Meridian now exposes **Same % scale**, **New price scale**, and **New pane**
through the compare row. Compare-only panes are represented by
`PaneState.compareIds`; removing/moving the compare prunes the empty pane and
restores the main pane. `createComparePane()` provides the engine seam, and
`paneId`/`scaleId`/`compareIds` round-trip through chart and workspace documents.

### 9.0b Architectural divergence note (historical, 2026-10-25)

The compare placement behavior now matches the observed TradingView modes, but
the implementation is **not architecture-parity yet**:

- TradingView models Compare as `Compare@tv-basicstudies` → `STD;Compare`.
- Atlas still models it as `CompareSeries`, `PaneState.compareIds`, and a
  pane-scoped `pane:<id>:compare` render target.
- The pane target currently shares the stage-A `data` layer; it is a bridge, not
  TradingView’s pane-view model.
- Do not extend this custom compare source further.
- The Compare-as-study migration is **deferred** until the study/indicator
  implementation is ready. Current compare placement/rendering remains a
  transitional Atlas divergence, not architectural parity.

### 9.1 Compare scale capability blocker (historical, 2026-10-25)

Verified current behavior against the compare/scale code and targeted tests
(`compare.test.ts`, `scale-runtime.test.ts`, `pipeline.test.ts`):

- **Same main price scale:** implemented. Percent/difference normalization maps
  the compare series into the primary price domain; raw `price` normalization
  also remains on the main scale. Main autoscale includes compare overlays unless
  `scaleSeriesOnly` or drawdown filtering excludes them.
- **Independent scale on the same pane:** implemented for `CompareSeries.scaleId`.
  Values are kept in the target domain (price/percent/difference), the target
  pane scale autoscales compare bars, and the renderer resolves `paneScales`.
  Covered by `compare.test.ts` and `scale-runtime.test.ts` (same-pane and study-pane cases).
- **Independent compare pane:** implemented with `PaneState.compareIds`,
  `createComparePane()`, per-pane clipping, target-scale autoscale, and a
  pane-scoped compare render source/target (`pane:<id>:compare`). The target still
  uses the shared stage-A data layer; physical pane-local canvases remain T03c.

Studies are different: `StudyInstance` carries `paneId`/`scaleId`, and the study
renderer resolves per-pane scales. Compare is not modeled as a study, so it
cannot use that path yet.

**Blocker:** compare placement and pane-scoped source ownership now work on the
shared stage-A data layer. Physical pane-local canvases and the Compare-as-study
model migration remain T03c/T06 work.

## 10. Verifier verdict

**Verdict:** Gate A PASS; Step 1 Gate B PASS; Step 2 Gate B PASS. Step 4 remains gated as described in §6.0.
**Checked by:** independent Gate A review (`docs/parity/reviews/T02-analysis.md`); Step 1 Gate B review (`docs/parity/reviews/T02-step1-gate-b.md`)  
**Date:** 2026-10-24  
**Discrepancies:** None for Step 2; B1 empty-viewport manual-range regression fixed and tested. Visual smoke 5/5 and repeat 25/25 after intentional golden refresh. Outstanding: secondary-chip source/off-screen probe; T02/T03 boundary sign-off; T10 projected→raw migration.
**Repro commands:** see §8.1  
**Accepted residual risks:** see §9

Verifier checklist:

- [x] Artifact identities corrected and re-hashed.
- [x] Directory digest qualified; current REA digest recorded.
- [x] Mode conversion scoped (enter percent/indexed discards manual; leaving does not restore).
- [x] Zero-log transform and autoscale policies separated.
- [x] Unsupported chip-pinning claim removed; two-chip observation recorded.
- [x] Compare/drawdown percent interaction added to gap map and tests.
- [x] T02/T03 ownership boundary recorded.
- [x] Stale line refs corrected (`_manualRange:642`, `drawOverlay:1330`, manual branch `:2068`).
- [x] Step 1 implemented (`src/core/scale-model.ts`, `tests/unit/scale-model.test.ts`); Gate B PASS.
- [x] Step 2 implemented: one raw pane range, strict autoscale, mode conversion, resets, drawdown/compare filtering.
- [x] Step 2 tests added (10 new tests across runtime, ownership, and scale-height margins).
- [x] Suite: 54 files / 381 tests; demo:check pass 572.3 KiB; visual smoke 5/5; repeat 25/25.
- [x] B1 empty-viewport manual-range regression fixed with a persistence test.
- [x] Step 4 held for chip/boundary; T10 migration TODO recorded.
- [ ] Every accepted behavior in §3 has an evidence row in §2.5.
- [x] §5 has exactly one manual price range and one percent-base rule.
- [ ] §8 includes round-trip, drag, A/L, reload, DPR, flat/one-bar/zero/negative, fractional, and mode-conversion cases.
- [x] No source/test/app change outside the Step 2 allowed files.
- [x] Raw evidence remains local-only and git-ignored.
