# T02 Step 1 — Gate B independent verification (round 2, final)

**Verdict:** **PASS** — the round-1 format and test blockers are fixed. The
`variableMinTick` model now matches the documented tick/price-limit schedule,
`decimalsForTickSize` handles sub-nano ticks, and the tests kill the indexed,
log-calibration, adaptive-formula, flat-pricescale, cutoff, and schedule
mutants that previously passed. No code or test blocker remains.

**Prior verdict:** **FAIL** (round 1; superseded by this re-check and retained
in §0)  
**Track:** T02 — Scales, axes, viewport  
**Slice:** Step 1 — pure scale model, transforms, formats, tests  
**Baseline:** `99940bd` (`test(charts): add deterministic visual quality
harness`) plus uncommitted Step 1/T02 changes  
**Implementation under review:** `packages/charts/src/core/scale-model.ts`
(SHA-256 `4c9c356eb34eb79b593532b2cdcacf3e43a1e7346b666e5d4ccc994168066aa2`)  
**Tests under review:** `packages/charts/tests/unit/scale-model.test.ts`
(SHA-256 `e9f15b3ee750099e79a123f852f33c7144b6ce5f6452ff22292d7b309ad05f4b`)  
**Analysis/model:** `packages/charts/docs/parity/T02-scales.md` §3.1, §3.7,
§5.1–5.2, §6 Step 1, §8.2 (current SHA-256
`47e6c291dabbcb436ca56955e76a7f982617b594c23f183c13d5ae6f7ee0e182`)  
**Gate A review:** `packages/charts/docs/parity/reviews/T02-analysis.md`  
**Prior Gate B review:** round-1 findings are summarized in §0; this document
is the final round-2 review.  
**Reviewer:** independent verifier, fresh context  
**Date:** 2026-10-24  
**Review mode:** read-only. No source, test, config, demo, `apps/web`, or
analysis edits. Temporary probes and mutation copies live under git-ignored
`.parity-evidence/t02-step1/`. This review is the only durable repository write.

---

## 0. Final re-check

Round 1's blockers are resolved:

| Round-1 blocker | Resolution | Evidence |
| --- | --- | --- |
| `variableMinTick` was parsed as a comma/space-separated list of tick candidates | **Fixed.** `parseVariableMinTickSchedule` now parses the documented odd-token, space-separated alternating `<tick> <priceLimit>` schedule, appends an unbounded final entry, supports `1/32` and `1/32/2`, and falls back to the base tick on malformed input. `tickForPrice` selects by price with exclusive bounds by default and optional inclusive equality. | §3.1; direct probe; tests `288-346` |
| `decimalsForTickSize` returned `0` for tick sizes ≤ `1e-9` | **Fixed.** `1e-9 → 9`, `1e-10 → 10`, `1e-8 → 8`, ordinary values unchanged, and `MAX_PRICE_DECIMALS = 15` is exported and documented. | §3.2; direct probe; tests `265-270`, `360-366` |
| Tests could not detect indexed identity, natural-log, ignored adaptive formula, hardcoded flat delta, or moved cutoffs | **Fixed.** S02 now asserts absolute base-10 values and adaptive application; S05 uses non-identity bases `±50`; S10 pins both cutoff edges and `toLog(1e305)=309`; S11 uses `pricescale` 10000/32/1000 and a custom logical delta; schedule tests cover the documented example and malformed cases. | §3.3; mutation table |
| Docs overclaimed S01–S15 and the test count | **Narrowed.** §7.1 now states S01/S02 are logical transforms (not `toY`/`fromY`), S07/S08 are not integration-tested, S13 is only the empty range, S14/S15 are not implemented, and records Step 1-only **45 files / 336 tests** vs raw **46 / 349**. | §3.4 |

Two documentation status/qualifier lines remain stale after this PASS and
should be corrected by the owner in the Step 1 commit (§3.4). They do not
affect the model or tests.

---

## 1. Commands and results

| Command | Result |
| --- | --- |
| `pnpm --filter @terminal/charts typecheck` | **Pass**, exit 0, no diagnostics |
| `pnpm --filter @terminal/charts exec vitest run tests/unit/scale-model.test.ts --reporter=verbose` | **Pass**, 15/15 |
| `pnpm --filter @terminal/charts test` | **Pass**, 46 files / **349 tests**, 3.76 s |
| `pnpm --filter @terminal/charts exec vitest run --exclude tests/unit/visual-selector.test.ts` | **Pass**, 45 files / **336 tests** (Step 1-only tree) |
| `pnpm --filter @terminal/charts demo:check` | **Pass**, exit 0; every state block reports `"errors": []`; demo bundle **566.3 KiB** / 576 KiB budget |
| `pnpm --filter @terminal/charts exec vitest run tests/unit/scale.test.ts tests/unit/time-axis.test.ts tests/unit/pane-layout.test.ts` | **Pass**, 3 files / 31 tests (legacy baseline) |

The full-suite and Step 1-only counts are now reproducible:

- full suite: 46 files / 349 tests, including 13 `visual-selector.test.ts`
  tests from T12.0;
- Step 1-only: 45 files / 336 tests (321 pre-existing + 15 scale-model).

T12.0 was committed separately at `99940bd`; `git diff --name-only HEAD` shows
no T12.0 path changed by this fix. The T12.0 suite contributes 13 tests, which
is exactly the difference between the two counts.

`demo:check` was re-run with a captured log; the final line is
`demo bundle: 566.3 KiB (budget 576 KiB)` and the process exits 0.

---

## 2. Scope

**Step 1 additions:**

- `packages/charts/src/core/scale-model.ts`
- `packages/charts/tests/unit/scale-model.test.ts`

**T02 documentation changes:**

- `packages/charts/docs/parity/T02-scales.md`
- `packages/charts/docs/parity/README.md`

**Review document:**

- `packages/charts/docs/parity/reviews/T02-step1-gate-b.md` (this file)

`git status --short` shows the Step 1/T02 paths plus one unrelated untracked
`packages/charts/docs/parity/T09-ui.md` (created at 18:41 by the T09 track
while this review was running). It is not part of this fix and must be
excluded from the Step 1 commit. No T12.0 path is modified. The T12.0 paths
committed at `99940bd` (Playwright config, visual harness, baselines, selector
test, package/tsconfig/lockfile/.gitignore changes, T12 docs) are untouched:

```text
git diff --name-only HEAD -- \
  packages/charts/playwright.config.ts \
  packages/charts/tests/visual \
  packages/charts/tests/unit/visual-selector.test.ts \
  packages/charts/scripts/visual \
  packages/charts/package.json \
  packages/charts/tsconfig.json \
  .gitignore pnpm-lock.yaml
# (no output)
```

**Confirmed unchanged in the working tree:**

- `packages/charts/src/chart.ts`
- `packages/charts/src/render/renderer.ts`
- `packages/charts/src/core/document.ts`
- `packages/charts/src/core/pane-layout.ts`
- `packages/charts/src/core/scale.ts`
- `packages/charts/src/core/types.ts`
- `packages/charts/src/core/index.ts`
- all of `apps/web`
- demo UI files

`core/index.ts` still does not export `scale-model.js`; the package `exports`
map is unchanged. The legacy `PriceScale`/`TimeScale` classes and their 31-test
baseline are untouched.

---

## 3. Fix verification

### 3.1 `variableMinTick` schedule

**Parser.** `parseVariableMinTickSchedule` now:

- splits on whitespace and requires an **odd** token count;
- reads alternating `<tick> <priceLimit>` tokens;
- assigns the final tick an unbounded `price: Infinity`;
- requires strictly increasing, finite, non-negative limits;
- parses decimal ticks and `numerator/denominator[/minMove2]` fractions;
- returns `[]` on malformed input, so `tickForPrice` falls back to the base
  `tickSize`;
- returns `[]` for `fractional` formats in `parsePriceFormat`, matching the
  public contract's "variable ticks are skipped for fractional" rule.

Direct probe of the documented example:

```text
"0.01 10 0.02 25 0.05"
→ [{tickSize:0.01, price:10},
   {tickSize:0.02, price:25},
   {tickSize:0.05, price:Infinity}]
```

**Selection.** `tickForPrice`:

- price `5` → `0.01`; `10` → `0.02`; `15` → `0.02`; `25` → `0.05`;
  `100` → `0.05` (exclusive upper bounds, final tick unbounded);
- `tickForPrice(..., 10, true)` → `0.01` and
  `tickForPrice(..., 25, true)` → `0.02` (inclusive equality mode);
- malformed schedule or no schedule → base `tickSize`;
- non-finite price → base `tickSize` (defensive; no formatter should call it
  with a non-finite price).

**Fractions.**

- `"1/32 100 1/64"` → tick `1/32` below `100`, `1/64` at/above `100`;
- `"1/32/2 100 1/64"` → first entry
  `{priceScale:32, minMove:1, minMove2:2, tickSize:1/32}`, second entry
  `minMove2:0`;
- `"0.05 1 0.01"` → `0.05` below `1`, `0.01` at/above `1`.

**Malformed inputs.** Even token counts, non-numeric ticks, non-numeric limits,
decreasing limits, empty/null input, and comma-separated legacy lists all
return `[]`; `parsePriceFormat` then exposes an empty schedule and
`tickForPrice` uses the base tick. The tests cover each case.

**Residual (non-blocking):** the parser rejects negative price limits, while
the artifact's `makeVariableMinTickData` only rejects `NaN` limits; a
negative-price variable-tick instrument would fall back. No live negative-price
variable-tick symbol was captured. The parser also rejects an explicit
`Infinity` limit token; unboundedness is expressed by omitting the final limit,
which is the documented form.

### 3.2 `decimalsForTickSize`

The updated function loops 0..`MAX_PRICE_DECIMALS` and only accepts a digit
count when `Math.round(scaled) > 0` and the relative error is within
`1e-9 * nearest`. This removes the old absolute-tolerance false positive.

Direct probe:

| Tick size | Decimals |
| ---: | ---: |
| `0.01` | 2 |
| `0.25` | 2 |
| `1` | 0 |
| `0.00012` | 5 |
| `1e-8` | 8 |
| `1e-9` | 9 |
| `1e-10` | 10 |
| `1e-12` | 12 |
| `1e-15` | 15 |
| `1e-16` | 15 (cap) |

`parsePriceFormat({pricescale: 1e9, minmov: 1})` reports `decimals: 9`;
`1e10` reports `10`. `MAX_PRICE_DECIMALS = 15` is exported and documented in
the source and T02 §3.7. The cap is an intentional JS-Number safety limit; the
artifact's `calculateDecimal` has no cap, so symbols beyond 15 decimals remain
a documented limitation.

No zero false positive remains: a tick of `1e-9` is no longer accepted as an
integer at zero digits.

### 3.3 Mutation-resistant tests

I copied the current implementation and test into
`.parity-evidence/t02-step1/mutation-r2/`, adjusted the import, and ran the
copied 15-test suite against each mutant. The repository source was untouched.

| Mutant | Result |
| --- | --- |
| Indexed transforms return `price`/`logical` for valid bases (identity) | **Killed**: 1 failed / 14 passed |
| Replace `Math.log10` with `Math.log` in `toLog` | **Killed**: 2 failed / 13 passed |
| `priceToLogical` ignores `base` for the log formula | **Killed**: 1 failed / 14 passed |
| `expandFlatPriceRange` hardcodes `delta = 0.05` | **Killed**: 1 failed / 14 passed |
| Move `toLog` cutoff `1e-25 → 1e-26` | **Killed**: 1 failed / 14 passed |
| Move `fromLog` cutoff `1e-15 → 1e-14` | **Killed**: 1 failed / 14 passed |
| Restore the old absolute-tolerance decimals rule | **Killed**: 2 failed / 13 passed |
| Ignore `tickForPrice`'s `inclusive` argument | **Killed**: 1 failed / 14 passed |
| Accept an even token count in the schedule | **Killed**: 1 failed / 14 passed |
| Parse the schedule as a comma/space list | **Killed**: 1 failed / 14 passed |
| Return the base tick from the final-entry fallback | **Survived**: 15 passed |

The surviving mutant targets the defensive `last` fallback in `tickForPrice`.
Parsed schedules always end in an `Infinity` entry, so the loop matches before
that fallback; the branch is only reachable from a manually constructed
`ResolvedPriceFormat` whose schedule lacks an unbounded final entry. This is a
minor optional test gap, not a behavior defect in the parser path. A future
test can either construct such a schedule explicitly or the dead fallback can
be simplified.

The killed mutants cover the round-1 blind spots:

- S02 now asserts `toLog(100) ≈ 6`, `fromLog(6) ≈ 100`, `toLog(1e5) ≈ 9`,
  adaptive `toLog(1e5, logFormulaForBase(1e5)) ≈ 10`, and
  `priceToLogical(1e5, "log", 1e5) ≈ 10`;
- S05 uses bases `50`/`-50` with non-identity values (`75 → 150`,
  `-75 → -150`, inverses);
- S10 pins `toLog(1e-26, zeroFormula) = 0`,
  `toLog(1e-25, zeroFormula) ≈ -25`, `fromLog(9e-16) = 0`,
  `fromLog(1e-15) > 0`, and `toLog(1e305) = 309`;
- S11 uses `pricescale` 10000, 32, and 1000, a custom logical delta, and
  inverted inputs;
- schedule tests cover the documented example, both fraction forms, malformed
  fallback, fractional skip, and inclusive/exclusive selection.

### 3.4 Documentation claims

**Correct in T02 §7.1:**

- S01/S02 are logical transform tests; `toY`/`fromY` are **not implemented**
  in Step 1.
- S03–S06 are covered, including non-identity indexed bases and rightward base
  resolution.
- S07/S08 are **not integration-tested**; S08 is the array-level resolver only.
- S09 is transform-only; autoscale inclusion is Step 2.
- S10 is partial: huge/tiny values and cutoff edges, no tick selection.
- S11/S12 are flat/one-bar at multiple pricescales; S13 is only the empty
  range, not last-chip behavior.
- S14/S15 are **not implemented** (margins/clamp belong to a later step).
- Step 1-only count is **45 files / 336 tests**; the raw full-suite count is
  **46 files / 349 tests**.

**Correct in T02 §3.7/§5.1:**

- the alternating tick/price-limit grammar and documented example;
- odd token count and unbounded final tick;
- `1/32/2` → `minMove2`;
- fractional-format skip;
- malformed fallback to the base tick;
- `VariableMinTickEntry[]` plus `tickForPrice`, with no single
  `preferredTick`;
- `MAX_PRICE_DECIMALS = 15` and the artifact's uncapped `calculateDecimal` as
  a documented divergence.

**Stale documentation lines (owner cleanup, non-blocking):**

1. T02 §7.1 line 855 calls the 13 T12.0 tests **"uncommitted."** T12.0 is now
   committed at `99940bd`; change this to "committed T12.0" or simply "full
   suite includes 13 T12.0 tests." The 46/349 and 45/336 counts themselves are
   correct.
2. T02 §3, §6.0, §7.1, and §10 still say **"re-review pending"** /
   "awaiting re-review." This review is that re-review; update the status to
   Gate B **PASS**. The parity README note "Step 1 Gate B re-check" should
   likewise become "Step 1 Gate B PASS." These are status-line updates, not
   model/test changes.

The §8.2 matrix still describes S01/S02 as `toY/fromY`; that is the future full
matrix, not the Step 1 coverage claim. §7.1 correctly narrows Step 1.

---

## 4. Transform, format, and range checklist

### 4.1 Transforms

- **Normal:** identity and non-finite rejection — **PASS**.
- **Log:** exact sign-preserving `log10` formula, default/adaptive offsets,
  `toLog(0)=0`, explicit `1e-25`/`1e-15` cutoffs, huge/tiny values, and
  absolute base-10 calibration — **PASS**.
- **Percent:** positive/negative base, sign convention, inverse, invalid-base
  null — **PASS**.
- **Indexed:** positive/negative base, non-identity bases `±50`, inverse,
  base → `±100` — **PASS**.
- **Invalid base:** `0`, `-0`, NaN, ±Infinity, null/undefined rejected; no `1`
  substitution — **PASS**.
- **Base resolution:** rightward scan, first valid, null when none, start
  clamp — **PASS**.
- **Mode conversion metadata:** all asymmetric policy branches — **PASS**.
  `convert-log` remains metadata; Step 2 owns the invalid-log fallback.

### 4.2 Format

- **`pricescale`/`minmov`/tickSize:** ordinary decimal and fractional values
  — **PASS**.
- **`minmove2`:** parsed/exposed, fractional display-only; Step 4 owns the
  fractional-length calculation — **PASS for Step 1**.
- **`fractional`:** exact tick size, `decimals: 0`, variable schedule skipped
  per public contract — **PASS**.
- **`variableMinTick`:** grammar, schedule, selection, fractions, malformed
  fallback, inclusive/exclusive — **PASS**.
- **Decimals:** ordinary, sub-nano, no zero false positive, 15-decimal cap —
  **PASS**.
- **`kind`:** `price`/`percent`/`volume` preserved; invalid kind falls back to
  price — **PASS**. Volume-specific precision 2 is still a Step 4 formatting
  concern; `parsePriceFormat` currently derives volume decimals from the tick
  size. This is a residual, not a Step 1 blocker.

### 4.3 Ranges

- Flat price `±5/pricescale` at 100, 10000, 32, 1000 — **PASS**.
- Flat logical `±0.5`, custom delta — **PASS**.
- One-bar, empty, non-flat, inverted input, normalize/swap, finalize —
  **PASS**.
- Extreme `1e305` flat expansion still loses the absolute delta to floating
  precision; the artifact has the same limitation. Residual.

### 4.4 Tests

15 tests, all passing; the substantive paths above are asserted rather than
tautological. The one surviving mutant is the defensive final-entry fallback
described in §3.3. The suite no longer passes when indexed becomes identity,
`log10` becomes `ln`, the adaptive formula is ignored, the flat delta is
hardcoded, the cutoffs move, the old decimals tolerance returns, or the
schedule grammar/inclusive behavior changes.

---

## 5. API and type assessment

**PASS.**

- `ResolvedPriceFormat` now exposes `variableMinTickSchedule` and no longer
  exposes `variableTicks`/`preferredTick`; `VariableMinTickEntry` carries
  `tickSize`, `priceScale`, `minMove`, `minMove2`, and an exclusive upper
  `price`.
- `tickForPrice(format, price, inclusive?)` accepts either `PriceFormat` or
  `ResolvedPriceFormat`; `parsePriceFormat` is the single construction path.
- `MAX_PRICE_DECIMALS = 15` is exported and documented.
- `PriceScaleState`, `TimeScaleState`, `ScaleView`, `ScaleTick`,
  `AxisLabelView`, `ScaleRange`, `ScaleMargins`, and `ScaleCapabilities` still
  match §5.1/§5.2.
- No export was added to `core/index.ts`; the package `exports` map is
  unchanged. `scale-model.ts` remains reachable by relative import for Step 2.
- No naming collision with `PriceScaleMode` (`"linear" | "log" | "percent"`),
  `PaneScaleMode`, `PriceScaleTick`, or `TimeScale`.
- Legacy `PriceScale`/`TimeScale` are untouched; the 31-test baseline passes.
- `scale-model.ts` is the only new source file; no chart, renderer, document,
  pane-layout, demo, or `apps/web` changes exist.

One API-contract note: the public `LibrarySymbolInfo` field is
`variable_tick_size` at the symbol level, while the Step 1 model puts
`variableMinTick` inside `PriceFormat`. The grammar is now correct, but Step
2/T00 must map the real symbol field into this model. The T02 doc records this
as an open mapping item.

---

## 6. Remaining non-blocking items

1. **Doc status/qualifier cleanup.** T02 §3/§6.0/§7.1/§10 say "re-review
   pending"; update to Gate B PASS. T02 §7.1 calls the 13 T12.0 tests
   "uncommitted"; T12.0 is committed at `99940bd`. Counts are correct.
2. **Volume precision.** `kind: "volume"` currently derives decimals from the
   tick size; the artifact's `VolumeFormatter` uses precision 2. This belongs
   to Step 4 formatting, not the Step 1 model.
3. **Negative/explicit-Infinity limits.** The schedule parser rejects negative
   price limits and an explicit `Infinity` token; the documented omission form
   and positive limits work. No live negative-price variable-tick instrument
   was captured.
4. **15-decimal cap.** Symbols with more than 15 decimal places lose precision
   by design; documented as a JS Number safety cap.
5. **Final-entry fallback and raw-format path.** The `tickForPrice` `last`
   fallback is not exercised by parser-created schedules; optional test or
   dead-code cleanup. Valid schedules are also tested through
   `ResolvedPriceFormat` rather than a raw `PriceFormat` with
   `variableMinTick`; the direct probe confirms the raw path works, but a
   one-line test would pin it.
6. **Negative zero.** `toIndexed100(0, negativeBase)` returns `-0`; no
   formatter test yet. Numerically zero.
7. **`minmov` validation.** Non-integer `minmov` is accepted; the artifact
   expects integer units. Over-permissive, not currently wrong for real
   symbols.
8. **`toY`/`fromY`, margins, tick selection, DPR, and visual axis behavior**
   remain later-step work. Step 1 is pure arithmetic and does not claim them.

---

## 7. Commit decision

**Step 1 may be committed.** The code, tests, and requested documentation
claims are correct; the remaining items in §6 are non-blocking and mostly
later-step work or status-line cleanup.

Commit the Step 1 slice:

- `packages/charts/src/core/scale-model.ts`
- `packages/charts/tests/unit/scale-model.test.ts`
- `packages/charts/docs/parity/T02-scales.md` (including the PASS status and
  the "committed T12.0" qualifier cleanup)
- `packages/charts/docs/parity/README.md`
- `packages/charts/docs/parity/reviews/T02-step1-gate-b.md` (this review)

Do not include or alter the T12.0 files: they are already committed at
`99940bd`, and this fix did not change them. Do not include the unrelated
untracked `packages/charts/docs/parity/T09-ui.md`; it belongs to the T09 track.
A Step 1-only commit remains 45 files / 336 tests; the full suite with T12.0 is
46 files / 349 tests.

---

**Clean-room:** this review read the captured artifact bytes and public
`LibrarySymbolInfo` documentation to verify the schedule grammar and
`decimals` behavior; it did not copy target code, assets, screenshots, or
wording into Atlas. The only durable repository write is this review.
Temporary mutation copies and probe scripts remain under git-ignored
`.parity-evidence/t02-step1/`.
