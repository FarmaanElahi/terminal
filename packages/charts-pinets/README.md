# @terminal/charts-pinets

AGPL-3.0-only PineTS scripting-engine addon for Atlas charts.

This package is deliberately separate from `@terminal/charts`. It is the only
package that depends on `pinets`. The chart core imports no PineTS code.

```ts
import { AtlasChart } from "@terminal/charts";
import { PineWorkerEngine } from "@terminal/charts-pinets";

const chart = new AtlasChart(host, { feed, symbol: "NVDA", timeframe: "1D" });
chart.registerScriptEngine(
  new PineWorkerEngine({
    sourceResolver: async (ref) => ({
      source: await loadPineSource(ref.scriptId),
      revision: "1",
    }),
    // Optional: source for `import user/library/version`.
    importResolver: async (path) => loadPineLibrary(path),
    // Bundle `@terminal/charts-pinets/worker/entry` to this URL.
    createWorker: () =>
      new Worker(new URL("./pine-worker.js", import.meta.url), { type: "module" }),
  }),
);

await chart.addScriptStudy({
  reference: { engine: "pine", scriptId: "my-pine-script", revision: "1" },
});
```

Source scripts can use `import user/library/version`; provide an
`importResolver` on `PineEngine`/`PineWorkerEngine` and the chart stores only the
script reference. Library sources resolve before input scanning, so imported
enum inputs keep their options in the settings schema.

Implemented: plots/candles, fills/bands/levels, backgrounds/barcolors,
markers/chars, labels/lines/boxes/tables, alerts, strategy fills, context
snapshots, source library, worker execution, persistent streaming sessions,
and `request.security`/`security_lower_tf` round-trips with live secondary-tail
refresh. Force-overlay plots/drawings, curved/arrow polylines, proportional
`plotarrow`, gradient fills, label/table tooltips, and strategy fills are
rendered. Native/Pine overlap parity tests pass for 13 cases.

`PineEngine` and `PineWorkerEngine` have identical streaming semantics. Use
`PineWorkerEngine` (the reference demo does) so chart work never executes Pine
on the main thread; `PineEngine` remains for hosts without worker support.
Atlas always opens the persistent Pine session from the initial load onward;
there is no static chart mode and no tick is required to produce the first
model. The session uses a deduped tail provider; worker sessions hold the
stream in the worker and receive only the changed bar tail. Input changes
restart the stream, viewport-dependent scripts restart it on viewport changes,
and `notifyBars("complete")` restarts it over the full history after backfill.

Native indicators remain the first-class implementation and are not ported to
Pine.

## Testing layers

`tests/interface/` contains real Pine fixtures and a normalized golden contract
for the PineTS → Atlas `StudyOutputDraft` boundary. Those tests cover output schemas,
input metadata, colors, texts, markers, drawings, tables, and merged cells
without asserting pixels. See `tests/interface/README.md`.

Rendering is tested separately: core render-item tests cover the abstraction's
screen-space items and paint calls, `PineChart.test.ts` covers the chart
lifecycle, and the demo Playwright smoke suite covers browser pixels.

## Demo integration

The single Meridian demo package, `@terminal/charts-demo`, owns the Pine
registration UI and source library. Build/run it with:

```bash
pnpm --filter @terminal/charts-demo demo:build
pnpm --filter @terminal/charts-demo serve
```

Open `http://localhost:8125/atlas-chart.html`, then **Indicators → Register
Pine script…**. The chart stores only the returned script reference; source
text lives in the demo source library. The demo registers `PineWorkerEngine`
for scripts and the native `study-worker` bundle for native studies; both worker
bundles are built into the single-file demo and spawned from Blob URLs.
