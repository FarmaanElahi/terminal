import type { EngineOrchestrator } from "../engine/EngineOrchestrator.js";
import type { PaneState } from "../types.js";

const MAIN_PANE_ID = "main";

interface PaneFlags {
  collapsed: boolean;
  maximized: boolean;
}

/**
 * Pane surface. It reflects the renderer's current pane layout and keeps the
 * per-pane chrome state keyed by pane id.
 */
export class PaneController {
  private readonly states = new Map<string, PaneFlags>();

  constructor(private readonly orchestrator: EngineOrchestrator) {}

  list(): readonly PaneState[] {
    return this.paneIds().map((id) => ({
      id,
      ...this.flags(id),
    }));
  }

  collapse(id = MAIN_PANE_ID, collapsed = true): this {
    this.assertPane(id);
    const flags = this.flags(id);
    if (flags.collapsed === collapsed) return this;
    flags.collapsed = collapsed;
    this.changed();
    return this;
  }

  maximize(id = MAIN_PANE_ID, maximized = true): this {
    this.assertPane(id);
    const flags = this.flags(id);
    if (flags.maximized === maximized) return this;
    flags.maximized = maximized;
    this.changed();
    return this;
  }

  reset(id = MAIN_PANE_ID): this {
    this.assertPane(id);
    const flags = this.flags(id);
    if (!flags.collapsed && !flags.maximized) return this;
    flags.collapsed = false;
    flags.maximized = false;
    this.changed();
    return this;
  }

  private paneIds(): string[] {
    const panes = this.orchestrator.rendererLayout()?.panes ?? [];
    return panes.length ? panes.map((pane) => pane.id) : [MAIN_PANE_ID];
  }

  private flags(id: string): PaneFlags {
    const existing = this.states.get(id);
    if (existing) return existing;
    const flags = { collapsed: false, maximized: false };
    this.states.set(id, flags);
    return flags;
  }

  private assertPane(id: string): void {
    if (!this.paneIds().includes(id)) throw new Error(`Unknown pane "${id}"`);
  }

  private changed(): void {
    this.orchestrator.emit("panes:changed", { panes: this.list() });
  }
}
