/**
 * Global, import-time contribution registries.
 *
 * Descriptors are keyed by id; re-registering an id replaces the descriptor.
 * Workspaces project the registry when they are constructed and refresh on
 * demand. Registration is never persisted.
 */

import type { DockPanelDescriptor } from "./dock.js";
import type { WidgetActionDescriptor } from "./widget-action.js";

const widgetActions = new Map<string, WidgetActionDescriptor>();
const dockPanels = new Map<string, DockPanelDescriptor>();

export function registerWidgetAction(descriptor: WidgetActionDescriptor): void {
  assertDescriptor(descriptor, "Widget action");
  widgetActions.set(descriptor.id, descriptor);
}

export function registerDockPanel(descriptor: DockPanelDescriptor): void {
  assertDescriptor(descriptor, "Dock panel");
  dockPanels.set(descriptor.id, descriptor);
}

/** Snapshot used by workspace projection. Internal to the package. */
export function registeredWidgetActions(): readonly WidgetActionDescriptor[] {
  return [...widgetActions.values()];
}

/** Snapshot used by workspace projection. Internal to the package. */
export function registeredDockPanels(): readonly DockPanelDescriptor[] {
  return [...dockPanels.values()];
}

/** Test-only reset for the global registries. Not exported from the package entry. */
export function clearContributionRegistries(): void {
  widgetActions.clear();
  dockPanels.clear();
}

function assertDescriptor(
  descriptor: { id?: unknown } | null | undefined,
  kind: string,
): void {
  if (!descriptor || typeof descriptor !== "object") {
    throw new TypeError(`${kind} descriptor must be an object.`);
  }
  if (typeof descriptor.id !== "string" || descriptor.id.trim() === "") {
    throw new TypeError(`${kind} id must be a non-empty string.`);
  }
}
