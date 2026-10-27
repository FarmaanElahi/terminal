# Orchestration handoff

## Preconditions

Implementation starts only when:

- every document in this directory is merged into `main`;
- the orchestrator thread is created from the resulting `main`;
- no unrelated workspace changes are present;
- the implementation branch and integration branch are named explicitly in the thread.

## Roles

### Orchestrator

The orchestrator does not write production code.

It:

- reads the master contract and feature docs;
- creates the integration branch/worktree;
- plans phases and dependencies;
- delegates implementation per phase;
- delegates independent review per phase;
- records findings and decisions;
- ensures every phase passes its gates;
- merges reviewed phases into the integration branch;
- runs the final acceptance suite;
- opens and merges the final PR to `main`;
- escalates contradictions instead of inventing behavior.

### Implementer subagent

- Receives one phase and its feature documents.
- Works in its own worktree/branch created from the current integration branch.
- Implements only the phase scope.
- Adds or updates tests required by the feature docs.
- Runs the phase gates.
- Reports branch, head SHA, commits, commands, results, and open risks.
- Does not change feature docs without approval.

### Reviewer subagent

- Is independent from the implementer.
- Receives the feature docs, diff, branch, and reported test results.
- Reviews contract compliance, state schema, lifecycle, edge cases, tests, and scope.
- Runs the relevant tests independently when practical.
- Does not implement or rewrite the change.
- Returns an explicit `approve` or `reject` with file/line findings.
- A rejection returns to the implementer; the reviewer reviews the revision.

One implementer and one reviewer are used per phase. The orchestrator does not let the implementer review their own phase.

## Branch and worktree policy

- Base: `origin/main` after docs are merged.
- Integration branch: `workspace/integration`.
- Phase branch: `workspace/<phase-slug>`.
- Each phase gets its own worktree.
- Phase branches are created from the latest reviewed integration commit.
- Only the orchestrator merges approved phase branches into `workspace/integration`.
- The final integration PR targets `main`.
- No force-push to `main`.
- No implementation commits are made directly to `main`.

## Phase plan

### Phase 0: Repository and package foundation

Docs: `00`, `01`.

Deliverables:

- `@terminal/charts/workspace` package skeleton and exports;
- public types and constructor;
- loading shell and lifecycle;
- shared feed ownership;
- no feature behavior beyond scaffolding.

### Phase 1: Storage, state, workspace manager

Docs: `01`, `02`, `03`.

Deliverables:

- `AtlasStorage`;
- state schema and validation;
- workspace index and manager;
- async restore;
- workspace picker;
- default/active workspace behavior;
- no migration.

### Phase 2: Grid, layout, cells, sync

Docs: `04`.

Deliverables:

- 4x4 rectangle layout;
- durable cells and dormant state;
- chart mount/unmount lifecycle;
- new-cell inheritance;
- symbol/interval/crosshair/style/time synchronization;
- layout picker in header's right side.

### Phase 3: Header

Docs: `05`.

Deliverables:

- shared header;
- symbol, timeframe, chart type;
- indicators entry point;
- replay entry point;
- undo/redo;
- layout and sync controls;
- active-cell binding;
- header disable option.

### Phase 4: Docks

Docs: `06`.

Deliverables:

- left/right/bottom registrations;
- one panel per placement;
- bottom rail and one active bottom widget;
- resize, pin, maximize;
- geometry persistence;
- panel lifecycle.

### Phase 5: Widget actions and keymap

Docs: `07`, `08`.

Deliverables:

- global topbar action registry;
- live action context;
- workspace-owned keymap;
- remapping and conflict handling;
- per-workspace overrides;
- shortcuts panel;
- one shortcut registry for the whole workspace.

### Phase 6: Indicator persistence

Docs: `09`.

Deliverables:

- native/script indicator instance persistence;
- script id/version/input references;
- external source resolution;
- missing-script warnings;
- workspace-owned add/remove paths and undo integration.

### Phase 7: Theme

Docs: `10`.

Deliverables:

- dark/light only;
- removal of extra engine themes;
- workspace theme option and setter;
- chart and chrome propagation;
- host-owned preference persistence;
- no theme in workspace state.

### Phase 8: Replay

Docs: `11`.

Deliverables:

- workspace replay controller;
- shared clock and cut rule;
- finest-timeframe pacing;
- layout/cell changes during replay;
- single-cell tick replay;
- live suppression;
- header replay control integration.

### Phase 9: Integration and acceptance

Docs: `12`.

Deliverables:

- demo consumes the package;
- old demo header/storage code removed or isolated;
- full unit/integration/visual/performance gates;
- documentation updated for any approved API deviation;
- final acceptance report.

## Phase gate

A phase is complete only when:

1. Implementer reports branch, commits, commands, and tests.
2. Reviewer returns approve with no blocking findings.
3. Orchestrator verifies the diff matches the phase docs.
4. Integration branch typecheck/tests pass.
5. No unknown items are silently deferred.

If reviewer rejects twice for the same root cause, the orchestrator stops and escalates to the user.

## Final merge gate

Before opening the final PR:

- all phase branches are merged into `workspace/integration`;
- full chart suite passes;
- workspace package tests pass;
- demo tests/build/size pass;
- visual smoke and wiring pass;
- no unresolved reviewer blocking findings;
- no undocumented public API or state changes;
- storage keys and state version match `02`;
- theme and replay are absent from persisted workspace state;
- drawing behavior remains unchanged.

The final PR is merged only after the same gate is re-run on the final head.

## Reporting format

Each phase report must include:

```text
phase:
branch:
head SHA:
scope completed:
files changed:
tests run + results:
deviations from docs:
open risks:
review status:
```

## Stop conditions

The orchestrator stops and asks the user when:

- two feature docs conflict;
- implementation needs behavior not covered by the docs;
- a public API shape must change;
- a phase requires touching drawing-model behavior;
- required storage semantics change;
- a reviewer finds a contract violation twice;
- merge conflicts cross phase ownership;
- tests cannot be made deterministic without changing product behavior.

## Final thread prompt requirements

The orchestrator thread must receive:

- repository path and `main` SHA;
- docs path `docs/workspace/`;
- integration branch name;
- phase list above;
- implementer/reviewer role instructions;
- worktree policy;
- acceptance gates;
- stop conditions;
- instruction not to implement production code itself;
- instruction to link and track every PR;
- instruction to return a final acceptance report with branch, head SHA, merged PR URL, and test results.
