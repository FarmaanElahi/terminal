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
