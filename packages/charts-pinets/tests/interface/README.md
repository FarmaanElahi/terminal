# Pine-to-Atlas interface fixtures

These tests exercise the **contract** between PineTS and Atlas, not PineTS
arithmetic and not pixel rendering.

Each `.pine` fixture is executed by the real `PineEngine`. The test captures
the emitted neutral `StudyOutputDraft` and compares it with a Vitest snapshot:

- study identity, inputs, pane, scale, and output element schemas;
- series, point colors/text, candle points, price lines, fills, and markers;
- drawing payloads, including labels, lines, boxes, tables, and merges;
- warnings from the Pine-to-study mapping.

A failure means the interface changed: a Pine construct now maps to different
Atlas data, disappears, or changes type/position/format. It does not by itself
mean PineTS calculated the wrong indicator value.

## Rendering is a separate layer

The chart consumes `StudyEvaluation` data produced from these models. Rendering
is covered separately by:

- `packages/charts/tests/unit/study-render-items.test.ts` — study model to
  screen-space items and paint calls;
- `packages/charts-pinets/tests/PineChart.test.ts` — engine model through the
  real Atlas chart lifecycle;
- `@terminal/charts-demo` Playwright smoke tests — actual browser pixels with
  committed baselines.

That separation is intentional. A failed contract snapshot points at mapping;
a failed render-item test points at layout/paint; a failed visual smoke test
points at browser rendering or a baseline change.

## Updating snapshots

```bash
pnpm --filter @terminal/charts-pinets test -- -u tests/PineInterface.test.ts
```

Review the snapshot diff before accepting it. Updating a snapshot is only
appropriate when the interface change is intentional.
