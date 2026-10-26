# Phase 7 review handoff

**Status:** PASS — independent review round 1 (Gemini 3.8 Flash High)  
**Owner:** Chart platform  
**Date:** 2026-10-27  
**Implementation plan:** [11 — Scale integration](./11-scale-integration.md)  
**42-study checklist:** [12 — Native study migration](./12-native-study-migration.md)  
**Scale rationale:** [Scale 08 — StudyOutput consumer integration](../scale/08-study-output-integration.md)

## 1. Review request

Review Phase 7 as a deletion-and-replacement change, not an additive feature:

- the chart must consume only the neutral `StudyOutput` contract;
- native, Pine, and Compare must publish the same output model;
- all previous study result/renderer/model paths must be gone, not bypassed;
- persistence must store configuration only and recompute output;
- the core `PriceScale` / `ScaleSource` contract must remain unchanged.

## 2. What changed

### Native studies

- All 42 built-ins return neutral native series.
- `StudyEngine` normalizes the native series contract and produces a
  `StudyOutputDraft`; `StudyEvaluation.result` no longer exists.
- Worker transport returns neutral output drafts, not native study results.
- Native levels/bands/profile are calculator inputs translated by the adapter
  into `PriceLineOutput`, `BandOutput`, and `ProfileOutput`.

### Pine

- Pine production emits neutral `onOutput` only.
- `ScriptModel` and `onModel` were deleted.
- Pine marker/drawing/table primitives are local to `charts-pinets`.
- Pine candles are internal `CandlePoint`s; there are no parallel OHLC result
  arrays.

### Chart

- Legacy study renderer, scale, and hit-test modules were deleted.
- Chart study paint/hit/scale/legend/alert paths consume `StudyOutput`.
- Price labels and the volume band use neutral output.
- `StudyEvaluation` exposes only `outputDraft` / `output`.
- Old chart-document schemas are rejected.
- Chart documents and workspace cells persist `PersistedStudyInstance`.

## 3. Explicit legacy-elimination evidence

Run:

```bash
rg -n "\bStudyResult\b|\bStudyPlotResult\b|\bScriptModel\b|\bonModel\b" \
  packages/charts/src packages/charts-pinets/src
```

Expected: no matches.

```bash
rg -n "study-renderer|study-scale|study-hit-test" \
  packages/charts/src packages/charts-pinets/src
```

Expected: no matches.

```bash
rg -n "open\?:|high\?:|low\?:|close\?:|bodyColors|wickColors|borderColors" \
  packages/charts/src packages/charts-pinets/src
```

Expected: only forbidden-key validation lists; no result types or result arrays.

```bash
rg -n "version === 0|byKey" packages/charts/src/core/document.ts
```

Expected: no matches.

Reviewer should also verify:

- `packages/charts/src/core/study-types.ts` has no `StudyResult` /
  `StudyPlotResult` / `StudyEvaluation.result`;
- `packages/charts/src/render/` has no legacy study renderer/scale/hit module;
- `packages/charts-pinets/src` has no `onModel`, `ScriptModel`, or public
  study-result type;
- `StudyEvaluation.outputDraft` and `output` are the only evaluation data
  channels;
- `core/scale.ts` and `core/scale-source.ts` have no Phase 7 edits.

## 4. Scale briefing

The scale contract was already implemented on 2026-10-26. Phase 7 did not
redesign it.

What existed before Phase 7:

- `PriceScale` / `ScaleSource` were frozen;
- study scale values were still derived from the legacy result aggregate;
- Compare could cache/inject results into the chart.

What changed:

- element-level sources are generated from neutral output;
- Same % Compare maps raw secondary prices into the primary raw-price domain:
  `primaryBase * price / secondaryReference`;
- Percent projection happens once, in the existing scale;
- volume keeps a hidden overlay domain;
- profile/price-line contributions are element sources;
- no core scale file was edited for this migration.

Reviewer questions:

- Verify `core/scale.ts` and `core/scale-source.ts` are unchanged by Phase 7.
- Verify `createStudyScaleSources()` does not mutate raw output values.
- Verify Same % does not double-project percent.
- Verify hidden volume sources do not enter main autoscale.
- Verify frozen scale tests are unchanged and passing.

Frozen scale verification:

```bash
pnpm --filter @terminal/charts test -- --run \
  tests/unit/scale.test.ts \
  tests/unit/scale-runtime.test.ts \
  tests/unit/scale-model.test.ts \
  tests/unit/scale-ownership.test.ts \
  tests/unit/price-scale.test.ts
```

Current result: **5 files, 58 tests pass**.

## 5. Verification

```bash
pnpm --filter @terminal/charts test -- --run
# 91 files, 713 tests pass

pnpm --filter @terminal/charts-pinets test -- --run
# 14 files, 75 tests pass

pnpm -r --if-present typecheck
# clean
```

Demo:

```bash
pnpm --filter @terminal/charts-demo demo:build
pnpm --filter @terminal/charts-demo demo:verify
pnpm --filter @terminal/charts-demo demo:size
pnpm --filter @terminal/charts-demo serve
# http://localhost:8125
# demo:verify passes; bundle 2531.1 KiB / 2600 KiB
```

## 6. Scope boundaries

- No core scale redesign.
- No compatibility reader for old chart documents.
- No public legacy study result types.
- Native levels/bands/profile remain calculator inputs only and are translated
  to neutral output before publication.
- Pine scene primitives are internal to `charts-pinets`; they are not exported
  from `@terminal/charts/core`.

## 7. Review outcome

**Verdict: PASS**

Round 1 was reviewed independently by Gemini 3.8 Flash High.

Accepted findings:

- `FINDING-01` (info, resolved after review): the test-only `ScriptModel` /
  `onModel` helper was removed. Pine tests now capture neutral
  `StudyOutputDraft` directly; zero `ScriptModel` / `onModel` references remain
  in code.
- `FINDING-02` (info): `scale.ts` / `scale-source.ts` have a working-tree diff
  from the frozen Oct 26 scale redesign. Phase 7 added no edits to either file;
  all 5 frozen scale suites / 58 tests pass unchanged.

Review evidence:

- chart: 91 files, 713 tests pass;
- Pine: 14 files, 75 tests pass;
- monorepo typecheck clean;
- demo verifier passes at desktop/tablet/mobile/small viewports;
- legacy grep audits clean;
- old document schemas rejected.

## 8. Sign-off checklist

- [ ] all 42 native studies reviewed against `12-native-study-migration.md`
- [ ] no legacy result/model/renderer names in production
- [ ] no legacy chart study paint/scale/hit source remains
- [ ] Pine output is neutral-only
- [ ] chart renders/scales/legends/hit-tests/alerts from `StudyOutput`
- [ ] chart/workspace persistence is configuration-only
- [ ] old document schema is rejected
- [ ] frozen scale suite unchanged and passing
- [ ] full chart and Pine suites pass
- [ ] no follow-up compatibility exception requested
