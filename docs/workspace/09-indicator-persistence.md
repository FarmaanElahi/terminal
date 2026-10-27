# Indicator persistence

## Stored indicators

Each cell persists its indicator instances in the workspace document.

A stored instance contains:

- instance id;
- native type, or custom script id;
- script version when applicable;
- display name;
- inputs;
- visibility;
- pane and scale assignment;
- per-plot style overrides;
- any native or script-specific instance configuration that is not executable source.

## Not stored

- Custom script source.
- Compiled script output.
- Engine handles.
- Runtime workers or sessions.
- Evaluation results.
- Script manifests.

## Script library boundary

- The host owns the script/source library.
- The workspace stores only the script id, version, and instance state.
- On restore, the workspace asks the host/registry to resolve each script id.
- The host may resolve synchronously or asynchronously before the workspace is ready.

## Restore behavior

- Resolve native indicators directly from the chart engine.
- Resolve custom scripts by id and version.
- If the script id is missing, skip that indicator and emit a warning.
- If the version is missing or incompatible, skip and emit a warning unless the host supplies a compatible resolved script.
- A skipped indicator is not fatal to the cell or workspace.
- Restored indicators do not enter the undo history.
- Restore completes before `whenReady()` resolves when the host can resolve synchronously. Async resolution may complete afterward and emit `state:changed`.

## Adding and removing

- Adding through the header picker or workspace API enters the active cell's undo history.
- Removing through the header/workspace enters undo history.
- Direct chart mutation bypasses workspace undo; the workspace API is the supported path for host chrome.
- The active cell is the target unless an explicit cell is passed to the workspace API.

## Persistence schema

```ts
interface StoredIndicator {
  id: string;
  kind: "native" | "script";
  type?: string;       // native type
  scriptId?: string;   // script reference
  scriptVersion?: string;
  name: string;
  inputs: Record<string, unknown>;
  visible: boolean;
  paneId: string | null;
  scaleId: string | null;
  plots?: Record<string, unknown>;
  config?: Record<string, unknown>;
}
```

The exact chart-engine fields are normalized through the chart's public study/instance APIs.

## Workspace ownership

- Indicator state is stored per cell in the workspace document.
- Standalone chart persistence is not used inside a workspace.
- The workspace does not retain a parallel indicator store that can drift from the chart.
- On layout changes, dormant cells retain their stored indicator state.

## Acceptance

- Native indicators restore with inputs, visibility, pane, scale, and plot styles.
- Script indicators restore by id and version without storing source.
- Missing scripts are skipped with a warning.
- Restored indicators do not pollute undo.
- Removing and re-adding indicators persists correctly.
