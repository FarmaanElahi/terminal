# Native study output migration

**Status:** PASS — strict review round 1 (Gemini, 2026-10-27)  
**Owner:** Chart platform  
**Last updated:** 2026-10-27  
**Scope:** All built-in native studies that must migrate from legacy
`StudyResult` / `StudyPlotResult` output to the neutral study output model.

## 0. Implementation progress

Completed:

- all 42 native calculators return `NativeStudyResult` with neutral `series`
  output;
- `StudyEngine`, worker transport, and evaluation results normalize the native
  series contract;
- the native adapter maps result series into time-keyed `StudyOutput` drafts;
- the chart publishes only host-stamped neutral output;
- legacy chart study paint registrations and the legacy renderer/scale/hit
  modules were deleted;
- price labels and volume-band layout use neutral output and local layout
  modules;
- `ScriptModel` and `onModel` were removed from the scripting port, Pine engine,
  worker protocol, chart, and all production code;
- `StudyResult` and `StudyPlotResult` were removed from the public/core API;
- Pine keeps an internal compiler IR with neutral candle points, not parallel
  OHLC arrays;
- chart documents and workspace cells persist `PersistedStudyInstance`
  configuration; old document schemas are rejected;
- `StudyEvaluation.result` was removed; evaluations carry only neutral
  `StudyEvaluation.outputDraft` / `StudyEvaluation.output`;
- Pine marker/drawing/table primitives are local to the Pine scene IR and are no
  longer exported from `@terminal/charts/core`;
- the Pine test-only `ScriptModel` / `onModel` capture shim was removed; tests
  now assert neutral `StudyOutputDraft` directly;
- chart and Pine suites pass.

## 1. Purpose

The chart no longer reads legacy study results for rendering, scale, legend,
hit testing, or alerts. The remaining native calculator API still returns the
legacy per-plot shape, so the old types cannot be deleted until every built-in
is migrated.

This document is the complete reviewer checklist.

## 2. Migration rules

For every study below:

- formulas and numerical behavior must remain unchanged;
- `calculate` must return only neutral output families;
- no study may return `StudyPlotResult`, `StudyResult`, per-plot OHLC arrays,
  result-level markers/levels/bands/drawings/profile, or parallel result arrays;
- the study definition must declare the output/placement policy, not legacy
  output shape;
- tests must compare migrated output against the existing numeric values;
- names/ids/short names must remain unchanged.

## 3. All 42 built-in studies

| # | id | Name | Short | Required output migration |
|---|---|---|---|---|
| 1 | `sma` | Simple Moving Average | SMA | value plot(s) |
| 2 | `ema` | Exponential Moving Average | EMA | value plot(s) |
| 3 | `wma` | Weighted Moving Average | WMA | value plot(s) |
| 4 | `vwma` | Volume Weighted Moving Average | VWMA | value plot(s) |
| 5 | `dema` | Double EMA | DEMA | value plot(s) |
| 6 | `tema` | Triple EMA | TEMA | value plot(s) |
| 7 | `hma` | Hull Moving Average | HMA | value plot(s) |
| 8 | `alma` | Arnaud Legoux Moving Average | ALMA | value plot(s) |
| 9 | `gmma` | Guppy Multiple Moving Average | GMMA | value plot(s) |
| 10 | `bollinger` | Bollinger Bands | BB | value plots + fill |
| 11 | `bbw` | Bollinger Band Width | BBW | value plot(s) |
| 12 | `bbp` | Bollinger Band Percent | BBP | value plot(s) |
| 13 | `keltner` | Keltner Channels | KC | value plots + fill |
| 14 | `supertrend` | SuperTrend | ST | value plot(s) |
| 15 | `psar` | Parabolic SAR | PSAR | value plot(s) |
| 16 | `volume` | Volume | VOL | value plot(s); hidden volume overlay scale |
| 17 | `vwap` | Volume Weighted Average Price | VWAP | value plot(s) |
| 18 | `avwap` | Anchored VWAP | AVWAP | value plot(s) |
| 19 | `vpvr` | Visible Range Volume Profile | VPVR | value plot(s) + profile |
| 20 | `vpfr` | Fixed Range Volume Profile | VPFR | value plot(s) + profile |
| 21 | `svp` | Session Volume Profile | SVP | value plot(s) + profile |
| 22 | `highlow52` | 52 Week High/Low | 52W | value plot(s) |
| 23 | `levels` | Price Levels | LEVELS | value plot(s) + price lines |
| 24 | `obv` | On Balance Volume | OBV | value plot(s) |
| 25 | `cmf` | Chaikin Money Flow | CMF | value plot(s) |
| 26 | `cho` | Chaikin Oscillator | CHO | value plot(s) |
| 27 | `ichimoku` | Ichimoku Cloud | ICHI | value plots + fill |
| 28 | `pivots` | Pivot Points | PIVOT | value plots + price lines |
| 29 | `orb` | Opening Range Breakout | ORB | value plot(s) |
| 30 | `bases` | Base Detection | BASE | value plot(s) |
| 31 | `rsi` | Relative Strength Index | RSI | value plot(s) |
| 32 | `macd` | MACD | MACD | value plots |
| 33 | `stochastic` | Stochastic | STOCH | value plots |
| 34 | `stochrsi` | Stochastic RSI | STOCHRSI | value plots |
| 35 | `cci` | Commodity Channel Index | CCI | value plot(s) |
| 36 | `atr` | Average True Range | ATR | value plot(s) |
| 37 | `dmi` | Directional Movement Index | DMI | value plots |
| 38 | `tsi` | True Strength Index | TSI | value plots |
| 39 | `roc` | Rate of Change | ROC | value plot(s) |
| 40 | `crsi` | Composite RSI | CRSI | value plot(s) |
| 41 | `wpr` | Williams %R | WPR | value plot(s) |
| 42 | `compare` | Compare | CMP | value plot(s), secondary data requirement |

## 4. Grouped migration view

### Value-only studies (34)

`sma`, `ema`, `wma`, `vwma`, `dema`, `tema`, `hma`, `alma`, `gmma`, `bbw`,
`bbp`, `supertrend`, `psar`, `volume`, `vwap`, `avwap`, `highlow52`, `obv`,
`cmf`, `cho`, `orb`, `bases`, `rsi`, `macd`, `stochastic`, `stochrsi`, `cci`,
`atr`, `dmi`, `tsi`, `roc`, `crsi`, `wpr`, `compare`

### Value + fill (3)

- `bollinger`
- `keltner`
- `ichimoku`

### Value + profile (3)

- `vpvr`
- `vpfr`
- `svp`

### Value + price lines (2)

- `levels`
- `pivots`

## 5. Removal order (completed)

```text
native output builder + 42 definitions
  → native StudyEngine/worker return neutral series
  → remove Pine ScriptModel/onModel
  → remove legacy renderer/scale/hit modules and tests
  → delete StudyResult/StudyPlotResult
  → migrate persistence to PersistedStudyInstance
  → strict legacy-elimination review
```

Items intentionally retained as internal calculation contracts:

- Native `levels`, `bands`, and `profile` are calculator data translated by the
  adapter into `PriceLineOutput`, `BandOutput`, and `ProfileOutput`.
- Pine's scene IR carries marker/drawing/table primitives until its neutral
  output builder translates them. Those types are local to `charts-pinets` and
  do not feed chart rendering directly.

## 6. Reviewer checklist

The reviewer must confirm:

- [x] all 42 ids above are migrated;
- [x] no built-in still returns `StudyResult`;
- [x] no built-in still returns `StudyPlotResult`;
- [x] no built-in returns per-plot `open`/`high`/`low`/`close` arrays;
- [x] no built-in returns result-level `markers` or `drawings`;
- [x] native `levels`, `bands`, and `profile` are calculation inputs translated
      by the adapter into `PriceLineOutput`, `BandOutput`, and `ProfileOutput`;
- [x] no built-in returns parallel `colors`, `dashes`, `texts`, `bodyColors`,
      `wickColors`, or `borderColors` result arrays;
- [x] formulas and numerical outputs are unchanged;
- [x] fill anchors use output series IDs;
- [x] profile outputs use `ProfileOutput` (adapter translates the native
      profile calculation);
- [x] levels use `PriceLineOutput` (adapter translates native levels);
- [x] no study returns a private/bespoke output layer;
- [x] tests cover each migrated family;
- [x] the legacy `StudyResult` and `StudyPlotResult` types are deleted;
- [x] no compatibility adapter or legacy fallback remains in production;
      the Pine test helper is test-only;
- [x] `StudyEvaluation.result` is gone; only neutral output drafts/output remain.

## 7. Verification

Minimum verification after migration:

- each of the 42 studies evaluates without error over the standard fixture;
- every expected element family exists and validates;
- numeric values match the pre-migration formulas;
- fills resolve to existing series IDs;
- profile POC/VAH/VAL invariants hold;
- price lines map correctly;
- volume retains its hidden overlay behavior;
- Compare remains raw and uses the normal secondary-series requirement;
- the old result types cannot be imported;
- full chart and Pine suites pass.
