# Widget actions

## Scope

V1 supports **topbar actions only**. Actions are global, import-time descriptors registered before workspace construction.

```ts
registerWidgetAction({
  id: "app.screener.open",
  label: "Screener",
  icon: "search",
  iconOnly: true,
  order: 20,
  align: "right",
  when: (ctx) => ctx.activeCell != null,
  run: (ctx) => {
    ctx.openDock("screener");
  },
});
```

## Descriptor

```ts
interface WidgetActionDescriptor {
  id: string;
  label: string;
  icon: string;
  iconOnly?: boolean;
  order?: number;
  align?: "left" | "right";
  when?: (ctx: WidgetActionContext) => boolean;
  run: (ctx: WidgetActionContext) => void;
}
```

Rules:

- `id` is stable and id-keyed; re-registering replaces the descriptor.
- `label` is always required for accessibility and tooltips.
- `icon` names a registered workspace icon.
- `align` controls placement within the contributed-actions area.
- `order` sorts contributed actions deterministically.
- `when` is evaluated before rendering and before invocation.
- `run` receives a fresh live context.
- Built-in header slots cannot be replaced in v1.
- Registration is not persisted.
- Late registration requires `ws.refreshContributions()`.
- Multiple workspace instances project the same global descriptors with their own live contexts.

## Context

```ts
interface WidgetActionContext {
  workspace: AtlasWorkspace;
  activeCell: WorkspaceCell;
  chart: AtlasChart;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  setSymbol(symbol: string): void;
  setTimeframe(timeframe: Timeframe): void;
  setChartType(type: ChartType): void;
  setLayout(layout: { rows: number; cols: number }): void;
  openDock(id: string): void;
  closeDock(placement: "left" | "right" | "bottom"): void;
  openWorkspacePicker(): void;
  replay: WorkspaceReplayController;
  toast(message: string): void;
  requestSave(): void;
  host: HTMLElement;
}
```

All chart- and cell-derived values are getters bound to the active cell at invocation time. Do not copy them into long-lived state.

## Rendering

- Contributed actions render in the header's contributed-actions area.
- `align: "left"` places the action before the right-side cluster.
- `align: "right"` places it in the right-side cluster.
- `order` sorts within the selected alignment.
- `iconOnly` renders a square icon button with an accessible label/tooltip.
- Unknown icons fall back to a text label.
- Header space pressure hides lower-priority actions before built-in controls.

## Lifecycle

- Register at module import time.
- A workspace created afterward sees the current registry.
- Late registration requires `refreshContributions()` on each open workspace.
- Unregistering an action re-renders open headers.
- Destroying a workspace does not remove global registrations.

## Acceptance

- Actions render in deterministic order.
- `when` gates rendering and invocation.
- The context follows active-cell changes.
- Multiple workspaces get independent contexts.
- Re-registering an id replaces the action.
- No action can replace a built-in header control in v1.
