/**
 * Global widget registry — `registerWidget({ type, title, component, … })`
 * at boot, then `getWidget(type)` / `getAllWidgets()` for the layout engine.
 *
 * Port of terminal-data/src/web/src/lib/widget-registry.ts
 */

import type { WidgetDefinition } from "../types/layout.js";

const registry = new Map<string, WidgetDefinition>();

export function registerWidget(def: WidgetDefinition): void {
  registry.set(def.type, def);
}

export function getWidget(type: string): WidgetDefinition | undefined {
  return registry.get(type);
}

export function getAllWidgets(): WidgetDefinition[] {
  return [...registry.values()];
}
