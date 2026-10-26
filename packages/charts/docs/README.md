# Documentation index

This folder documents the chart engine and its standalone reference shell. The implementation is intentionally provider-neutral: the same contracts can be embedded in a host application later without importing host code here.

The canonical feature specifications live in the repository-level
[`docs/features/`](../../../docs/features/README.md). The documents here are
engine history, implementation notes, and evidence.

For indicator outputs, start with
[`docs/features/indicator/00-first-principles.md`](../../../docs/features/indicator/00-first-principles.md).
`07-study-runtime.md` and `11-public-api.md` describe the runtime seam and the
current surface; their optional-OHLC descriptions are removed, not carried
forward.

Internal codenames used by older documents are historical labels only. The canonical handoff documents are `09-requirement-implementation-map.md`, `10-final-audit.md`, and `11-public-api.md`; they describe the requirement, implementation, and test evidence without relying on a product name.

| Document | Purpose |
| --- | --- |
| `01-architecture.md` | Package boundaries, data/scale/layout/interaction contracts, rendering and persistence ownership. |
| `02-rendering.md` | Chart-type transforms, painters, layers, axes, themes, and visual edge cases. |
| `03-phases.md` | Delivery plan, current implementation status, and remaining production work. |
| `04-testing.md` | Test pyramid, fixture strategy, browser matrix, fuzz/stress policy. |
| `05-ui.md` | Reference-shell interaction and visual specification. |
| `06-migration-cleanroom-risks.md` | Provenance rules, migration risks, and clean-room guardrails. |
| `07-study-runtime.md` | Runtime seam and the deferred scripting-engine decision. |
| `08-capability-matrix.md` | Observed inventory and implementation coverage. |
| `09-requirement-implementation-map.md` | Requirement → implementation → test evidence map for the current slice. |
| `10-final-audit.md` | Final architecture, contract, and test audit for the standalone slice. |
| `11-public-api.md` | Facade, events, core contracts, and test commands for future integration. |
| `12-alignment-audit.md` | Phase/architecture alignment audit covering drawings, settings, gestures, indicators, and remaining gaps. |
| `13-workspace.md` | Multi-chart layouts, flush grid, splitter tracks, per-cell ownership, directional sync semantics, persistence, responsive behavior, and verification. |
| `14-independent-review.md` | Mandatory fresh-context phase review gate: functional behavior, architecture conformance, test adequacy, evidence, findings, and sign-off. |
| `15-panes-scales.md` | Frozen pane/scale contract: internal pane ids, arbitrary left/right pane scales, No scale, volume band↔pane, interactions, persistence, limitations, and evidence. |
| `20-market-data-providers.md` | Feed/provider split, registration and routing rules, native and live-bar contracts, Binance sample, and conformance matrix. |
| `reviews/TEMPLATE.md` | Per-phase independent review record template. |

## Test layout

- `tests/unit/` contains deterministic, DOM-free tests for data, scales, chart types, drawings, studies, compare, documents, replay, alerts, plugins, locale, and telemetry.
- `tests/integration/` contains cross-module tests for the data → studies → compare/replay → document pipeline and stress/fuzz scenarios.
- `scripts/verify.mjs` is the browser integration suite. It drives the built artifact and fails on console/page errors.
- `scripts/check-size.mjs` enforces the demo bundle budget.

Commands:

```bash
pnpm --filter @terminal/charts test:unit
pnpm --filter @terminal/charts test:integration
pnpm --filter @terminal/charts demo:check
pnpm --filter @terminal/charts check
```

## Status language

- **Implemented** means the code path exists in the standalone package or reference shell.
- **Tested** means unit/integration/browser evidence exists for that path.
- **Production deferred** means the item needs host integration, legal/security sign-off, production data, or operational infrastructure that is intentionally not part of this slice.
