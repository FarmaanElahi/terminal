# T14 — Indicator runtime foundation

**Status:** foundation implemented (custom JavaScript, chart-local registry)
**Date:** 2026-10-25  
**Scope:** host-authored JavaScript studies on the current chart series.  
**Non-goals for this slice:** editor UI, persistence of source, multi-symbol/
multi-timeframe data broker, PineTS, remote compute, exact label/table visual
parity.

## 1. What landed

- `AtlasChartOptions.studyRegistry` and `studyRuntime` allow a chart-local
  registry/runtime. The default chart gets its own registry cloned from the
  built-ins, so custom registrations do not mutate the process-wide registry.
- All chart study operations now use the chart-local registry:
  - `addStudy`
  - catalog/capabilities
  - pane reconciliation/layout
  - evaluation
- `AtlasChart.registerStudyDefinition(definition)` registers/replaces a study
  definition on one chart.
- `AtlasChart.registerJavaScriptStudy(spec)` compiles a source body and registers
  it on one chart.
- `getCapabilities().customStudies` becomes true when a chart contains a
  non-built-in definition.
- `StudyDefinition.source` carries host-authored source for worker transport.
- `StudyWorkerRequest` carries `source` and serializable definition metadata
  when a source-backed study is evaluated. The worker compiles the source into a
  definition and evaluates through the normal `StudyEngine`.
- Custom definitions and source use the same `StudyResult` and render-item
  pipeline as native studies.

## 2. JavaScript contract

```ts
chart.registerJavaScriptStudy({
  id: "my-js-study",
  name: "My JS Study",
  shortName: "MYJS",
  category: "custom",
  inputs: [{ id: "length", label: "Length", type: "number", default: 20 }],
  plots: [{ id: "line", title: "Line", type: "line", color: "series" }],
  pane: "main",
  scale: "price",
  warmup: 19,
  source: `
    const length = Number(inputs.length);
    const values = context.bars.map((bar, index) => {
      if (index < length - 1) return null;
      let sum = 0;
      for (let i = index - length + 1; i <= index; i += 1) sum += context.bars[i].c;
      return sum / length;
    });
    return { plots: { line: { values } } };
  `,
});
chart.addStudy("my-js-study", { length: 20 });
```

The source body receives:

- `context.bars`
- `context.symbol`, `context.timeframe`, `context.session`, `context.visible`
- `inputs`

It must return `{ plots: Record<string, StudyPlotResult>, ... }`.

## 3. Worker execution

When `studyWorker` is configured, source and serializable definition metadata are
sent with each request. The worker compiles the source body and evaluates it
through `StudyEngine`. The main thread still keeps the main series, scales, axes,
drawings, crosshair, and paint synchronous.

The worker is an execution boundary, not a complete security sandbox. Authored
code can still consume worker resources and network if the environment permits
it; capability limits and source policy are future work.

## 4. Tests

- `tests/unit/javascript-study.test.ts` covers:
  - source compilation
  - chart-local registration/non-pollution
  - catalog and custom-study capability
  - worker source transport and evaluation
- The normal native study, render-item, tail, cache, and visual suites remain
  green.

## 5. Known gaps

- source is not persisted in the chart document; the host must register the
  definition before restoring/adding the study
- no editor, compile diagnostics panel, source versioning, or script library
- no additional-symbol/timeframe broker
- no PineTS adapter
- no source size/time/memory policy beyond the worker transport
- custom study definition metadata is still host-supplied; source cannot yet
  declare its own inputs/plots/pane
- exact label/table visual/collision parity remains deferred
- bundle budget is at **639.7 KiB / 640 KiB**, so this track needs code
  splitting or a reviewed budget change before adding a full editor/runtime.


## 6. Deepvue source-API research (2026-10-25)

Deepvue's authored indicator artifact is **not** a `calculate()` function.

Observed source contract (captured `deepvue-charts` bundle, SHA-256
`005fd113941deeac18ba5861b2e7c69f175fce5a16770d130dcadb1742f49b45`;
REA parent `ev_aaa100c6108b71c2096f1cdd0f22c6305ebbfba8724a1278bbe0e3764b7dc3c9`,
summary `ev_1eae3edc0fea50a05e9a52b5f681c712578ddc4799632acb11489dbd3868a295`):

```js
globalThis.indicator = {
  name, shortName, panel,
  params,
  outputs,
  requiredHistory: ({ params }) => ...,
  resolve: (params) => ({ /* secondary series requirements */ }),
  // computeWhileResolving?: true,
  compute: (bar) => { /* return per-bar outputs */ },
};
```

The host compiles the source in QuickJS, validates the metadata, and calls
`compute(bar)` once per bar. The old `calculate()` path is explicitly rejected:

> “[CustomIndicatorPlugin] calculate()-based indicators are no longer supported.
> Migrate to the compute(bar) API.”

Observed execution and bridge details:

- `resolve(params)` is separate from compute; the host resolves declared
  symbol/timeframe/gap/history requirements before/as computation proceeds.
- `requiredHistory` is a host request for extra warm-up data.
- `computeWhileResolving` is an optional provisional mode.
- `bar` exposes current OHLCV/index, `bar.ta.*` helpers, `bar.state`,
  `bar.set`/`bar.prev`, resolved `bar.symbol`/`bar.tf` accessors, and imperative
  drawing/table commands.
- Compute is synchronous per bar; QuickJS supplies the sandbox and limits.
- Source metadata declares inputs, outputs, panel, and data requirements.

Atlas current source contract is different:

```js
source: `
  const values = context.bars.map((bar) => ...);
  return { plots: { line: { values } } };
`
```

It is a full-series `calculate(context, inputs)`-style body, with metadata
supplied by `registerJavaScriptStudy(spec)`. It has no `compute(bar)` state,
`bar.ta` helpers, `resolve`, `requiredHistory`, or source-declared metadata.

Decision point:

- Keep the full-series calculate body as the first simple JavaScript authoring
  surface. It fits Atlas's native `StudyResult` and is easier to reason about for
  arbitrary array algorithms.
- If we want Deepvue-like authoring and incremental script behavior, add a
  separate `compute(bar)` adapter with a bar bridge, state snapshots, TA helpers,
  and `resolve`/`requiredHistory`. Do not call the current surface
  Deepvue-compatible or silently pretend it has those capabilities.
- A hybrid can be additive, but it must normalize both forms to the same
  `StudyResult` and render-item pipeline.
