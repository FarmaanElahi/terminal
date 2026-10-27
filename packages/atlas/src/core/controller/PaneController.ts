import type { EngineOrchestrator } from "../engine/EngineOrchestrator.js";
import type { PaneState } from "../types.js";

const MAIN_PANE_ID = "main";

/**
 * Pane surface. The current slice has one main pane; split layouts, heights,
 * and per-pane scales arrive with the pane capability.
 */
export class PaneController {
  private collapsed = false;
  private maximized = false;

  constructor(private readonly orchestrator: EngineOrchestrator) {}

  list(): readonly PaneState[] {
    return [
      {
        id: MAIN_PANE_ID,
        collapsed: this.collapsed,
        maximized: this.maximized,
      },
    ];
  }

  collapse(id = MAIN_PANE_ID, collapsed = true): this {
    this.assertPane(id);
    if (this.collapsed === collapsed) return this;
    this.collapsed = collapsed;
    this.changed();
    return this;
  }

  maximize(id = MAIN_PANE_ID, maximized = true): this {
    this.assertPane(id);
    if (this.maximized === maximized) return this;
    this.maximized = maximized;
    this.changed();
    return this;
  }

  reset(id = MAIN_PANE_ID): this {
    this.assertPane(id);
    if (!this.collapsed && !this.maximized) return this;
    this.collapsed = false;
    this.maximized = false;
    this.changed();
    return this;
  }

  private assertPane(id: string): void {
    if (id !== MAIN_PANE_ID) throw new Error(`Unknown pane "${id}"`);
  }

  private changed(): void {
    this.orchestrator.emit("panes:changed", { panes: this.list() });
  }
}
