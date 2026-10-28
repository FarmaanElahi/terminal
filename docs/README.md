# Documentation

This folder is the public documentation surface for the terminal and the chart
engine. The documents here are contracts: code, tests, and UI behavior are
expected to match them. When behavior changes, the document changes in the same
change set.

## Documentation rules

1. **Behavior before implementation.** A feature document defines what the
   feature is, what it owns, and what must remain true before it describes
   files or classes.
2. **One canonical document per concept.** Historical notes and parity dossiers
   are linked, not treated as the current contract.
3. **Explicit state ownership.** Every document states what is persisted, what
   is runtime state, and what is derived.
4. **No hidden special cases.** A special case is either a documented variant
   of the model or it is removed.
5. **Tests are part of the contract.** Each feature document lists acceptance
   cases that must exist in the test suite.
6. **Status labels are mandatory.**
   - `Draft` — under design; not safe to implement against.
   - `Canonical` — the current contract.
   - `Implemented` — contract is implemented and verified.
   - `Superseded` — retained for history only.
7. **Keep feature boundaries.** A shared contract document defines only the
   generic capability. Consumer-specific behavior belongs in the consumer's
   feature document. A scale document may say “hidden overlays exist”; it must
   not define Volume's height policy or Compare's three placements.

## Feature specifications

Feature specifications live under [`features/`](./features/README.md). Each
feature has its own folder with a `README.md` index and, when the contract needs
it, numbered documents.

| Feature | Status | Description |
| --- | --- | --- |
| [Scale](./features/scale/README.md) | Implemented | The scale object, pane/source ownership, placement, autoscale, and axes. |
| [Pane](./features/pane/README.md) | Implemented | Pane ownership, scale slots, source lifecycle, layout, axes, persistence, and interaction. |
| [Indicator](./features/indicator/README.md) | Canonical | Indicator instances and sources, including the special Volume and Compare indicators. |

## Engine and research documents

The chart engine also has historical and parity research under
`packages/charts/docs/`. Those documents remain useful as evidence and
implementation history, but the feature specifications in this folder are the
canonical contract.

| Document | Purpose |
| --- | --- |
| [`../packages/charts/docs/README.md`](../packages/charts/docs/README.md) | Chart engine documentation index. |
| [`../packages/charts/docs/15-panes-scales.md`](../packages/charts/docs/15-panes-scales.md) | Historical pane/scale contract; superseded by the scale feature specification. |
| [`../packages/charts/docs/parity/T02-scales.md`](../packages/charts/docs/parity/T02-scales.md) | Scale/axis research and evidence dossier. |
| [`../packages/charts/docs/parity/T02a-scale-redesign.md`](../packages/charts/docs/parity/T02a-scale-redesign.md) | Scale redesign research note and live verification evidence. |

## Existing operational guides

| Document | Purpose |
| --- | --- |
| [`ALERTS_ARCHITECTURE.md`](./ALERTS_ARCHITECTURE.md) | Alerts architecture. |
| [`PINE_EDITOR.md`](./PINE_EDITOR.md) | Pine Editor side panel, script storage, and API. |
| [`VELA_HEADER_WORKSPACES.md`](./VELA_HEADER_WORKSPACES.md) | Chart header, favorite timeframes, keymap, and named workspaces. |
| [`CLOUDFLARE_QUIRKS_AND_ARCHITECTURAL_GUIDE.md`](./CLOUDFLARE_QUIRKS_AND_ARCHITECTURAL_GUIDE.md) | Cloudflare-specific architecture notes. |
| [`DO_TIMER_REMOVAL_PLAN.md`](./DO_TIMER_REMOVAL_PLAN.md) | Durable Object timer removal plan. |
| [`UPSTOX_V3_INTEGRATION_AND_TIMELINE_GUIDE.md`](./UPSTOX_V3_INTEGRATION_AND_TIMELINE_GUIDE.md) | Upstox v3 integration guide. |
