/**
 * Pure context-menu model: labels, grouping, enablement, and disabled reasons.
 * The reference shell renders this model; a host can reuse it with its own
 * component. Actions are deliberately not executed here.
 */

export type MenuGroupId = "chart" | "drawing" | "drawings" | "studies" | "alerts" | "workspace";

export interface MenuEntry {
  id: string;
  label: string;
  group: MenuGroupId;
  enabled: boolean;
  /** User-facing explanation when `enabled` is false. */
  reason?: string;
  /** Registry key for the keyboard hint, if the action has one. */
  shortcutId?: string;
  checked?: boolean;
  danger?: boolean;
  /** Start a visually separated block inside the group. */
  dividerBefore?: boolean;
  /** Original shell icon name. */
  icon?: string;
  /** Nested menu; must be non-empty when present. */
  submenu?: readonly MenuEntry[];
}

export interface MenuGroup {
  id: MenuGroupId;
  label: string;
  items: readonly MenuEntry[];
}

export interface MenuDrawingState {
  id: string;
  type: string;
  label: string;
  locked: boolean;
  hidden: boolean;
  canMoveForward: boolean;
  canMoveBackward: boolean;
}

export interface MenuStudyOption {
  id: string;
  name: string;
}

export interface MenuStudyState {
  id: string;
  name: string;
  visible: boolean;
  pane: "main" | "separate" | "auto";
}

export interface MenuWorkspaceState {
  available: boolean;
  layout: "single" | "split";
  syncSymbol: boolean;
  syncTimeframe: boolean;
  /** True when the host exposes a command bridge for layout/sync actions. */
  commandBridge: boolean;
}

export interface MenuCapabilities {
  clipboardText: boolean;
  clipboardRead: boolean;
  clipboardImage: boolean;
}

export interface MenuState {
  hasData: boolean;
  drawing: {
    count: number;
    hiddenCount: number;
    selected: MenuDrawingState | null;
    clipboard: boolean;
  };
  studies: {
    active: MenuStudyState | null;
    options: readonly MenuStudyOption[];
  };
  alerts: {
    count: number;
    canCreate: boolean;
  };
  workspace: MenuWorkspaceState | null;
  capabilities: MenuCapabilities;
}

function entry(
  id: string,
  group: MenuGroupId,
  label: string,
  enabled: boolean,
  extra: Omit<Partial<MenuEntry>, "id" | "group" | "label" | "enabled"> = {},
): MenuEntry {
  return { id, group, label, enabled, ...extra };
}

function disabledReason(entryValue: MenuEntry, reason: string): MenuEntry {
  return { ...entryValue, enabled: false, reason };
}

function drawingAction(
  id: string,
  label: string,
  enabled: boolean,
  reason: string,
  extra: Omit<Partial<MenuEntry>, "id" | "group" | "label" | "enabled" | "reason"> = {},
): MenuEntry {
  const item = entry(id, "drawings", label, enabled, extra);
  return enabled ? item : disabledReason(item, reason);
}

function chartViewGroup(state: MenuState): MenuGroup {
  return {
    id: "chart",
    label: "Chart",
    items: [
      entry("chart.reset-view", "chart", "Reset view", state.hasData, {
        icon: "latest",
        shortcutId: "chart.reset-view",
        ...(state.hasData ? {} : { reason: "No bars are loaded" }),
      }),
      entry("chart.fit-content", "chart", "Fit content", state.hasData, {
        icon: "fit",
        shortcutId: "chart.fit-content",
        ...(state.hasData ? {} : { reason: "No bars are loaded" }),
      }),
      entry("chart.auto-scale", "chart", "Auto scale price", state.hasData, {
        icon: "scale",
        ...(state.hasData ? {} : { reason: "No bars are loaded" }),
      }),
      entry("chart.settings", "chart", "Chart settings\u2026", true, {
        icon: "gear",
        shortcutId: "global.chart-settings",
      }),
    ],
  };
}

function chartClipboardGroup(state: MenuState): MenuGroup {
  const textReason = "Clipboard text writes are unavailable in this browser";
  const readReason = "Clipboard text reads are unavailable in this browser";
  const imageReason = "Clipboard image writes are unavailable in this browser";
  return {
    id: "chart",
    label: "Chart",
    items: [
      entry("chart.copy-image", "chart", "Copy image", state.capabilities.clipboardImage, {
        icon: "image",
        dividerBefore: true,
        ...(state.capabilities.clipboardImage ? {} : { reason: imageReason }),
      }),
      entry("chart.copy-data", "chart", "Copy visible data as CSV", state.hasData && state.capabilities.clipboardText, {
        icon: "table",
        ...(state.capabilities.clipboardText
          ? state.hasData
            ? {}
            : { reason: "No bars are loaded" }
          : { reason: textReason }),
      }),
      entry("chart.copy-state", "chart", "Copy chart state", state.capabilities.clipboardText, {
        icon: "braces",
        ...(state.capabilities.clipboardText ? {} : { reason: textReason }),
      }),
      entry("chart.paste-state", "chart", "Paste chart state", state.capabilities.clipboardRead, {
        icon: "clipboard",
        ...(state.capabilities.clipboardRead ? {} : { reason: readReason }),
      }),
      entry("chart.save-template", "chart", "Save template\u2026", true, {
        icon: "save",
        dividerBefore: true,
      }),
      entry("chart.load-template", "chart", "Load template\u2026", true, {
        icon: "folder",
      }),
    ],
  };
}

function drawingsGroup(state: MenuState): MenuGroup {
  const selected = state.drawing.selected;
  const selectionReason = "Select a drawing first";
  const lockedReason = "Unlock the drawing first";
  return {
    id: "drawings",
    label: "Drawings",
    items: [
      drawingAction("drawings.copy", "Copy drawing", !!selected, selectionReason, {
        icon: "copy",
        shortcutId: "drawing.copy",
      }),
      drawingAction("drawings.paste", "Paste drawing", state.drawing.clipboard, "The drawing clipboard is empty", {
        icon: "clipboard",
        shortcutId: "drawing.paste",
        dividerBefore: true,
      }),
      drawingAction("drawings.duplicate", "Duplicate drawing", !!selected, selectionReason, {
        icon: "duplicate",
        shortcutId: "drawing.duplicate",
      }),
      drawingAction("drawings.forward", "Bring forward", !!selected && selected.canMoveForward, selected ? "Already on top" : selectionReason, {
        icon: "bring-forward",
        dividerBefore: true,
      }),
      drawingAction("drawings.backward", "Send backward", !!selected && selected.canMoveBackward, selected ? "Already at the back" : selectionReason, {
        icon: "send-backward",
      }),
      drawingAction("drawings.lock", selected?.locked ? "Unlock drawing" : "Lock drawing", !!selected, selectionReason, {
        icon: selected?.locked ? "unlock" : "lock",
        checked: !!selected?.locked,
        shortcutId: "drawing.lock",
        dividerBefore: true,
      }),
      drawingAction("drawings.hide", selected?.hidden ? "Show drawing" : "Hide drawing", !!selected, selectionReason, {
        icon: selected?.hidden ? "eye" : "eye-off",
        checked: !!selected?.hidden,
        shortcutId: "drawing.hide",
      }),
      drawingAction("drawings.show-all", `Show hidden drawings (${state.drawing.hiddenCount})`, state.drawing.hiddenCount > 0, "No hidden drawings", {
        icon: "eye",
      }),
      drawingAction("drawings.remove-selected", "Remove selected drawing", !!selected && !selected.locked, selected?.locked ? lockedReason : selectionReason, {
        icon: "trash",
        danger: true,
        shortcutId: "drawing.delete",
        dividerBefore: true,
      }),
      drawingAction("drawings.remove-all", "Remove all drawings", state.drawing.count > 0, "There are no drawings to remove", {
        icon: "trash",
        danger: true,
      }),
    ],
  };
}

function studiesGroup(state: MenuState): MenuGroup {
  const study = state.studies.active;
  const noStudy = "Add an indicator first";
  const addChildren: MenuEntry[] = state.studies.options.map((option) =>
    entry(`studies.add.${option.id}`, "studies", option.name, true, { icon: "plus" }),
  );
  const moveChildren: MenuEntry[] = [
    entry("studies.move.main", "studies", "Main pane", !!study, {
      checked: study?.pane === "main",
      ...(study ? {} : { reason: noStudy }),
    }),
    entry("studies.move.separate", "studies", "Separate pane", !!study, {
      checked: study?.pane === "separate",
      ...(study ? {} : { reason: noStudy }),
    }),
    entry("studies.move.auto", "studies", "Auto pane", !!study, {
      checked: study?.pane === "auto",
      ...(study ? {} : { reason: noStudy }),
    }),
  ];
  return {
    id: "studies",
    label: "Studies",
    items: [
      entry("studies.add", "studies", "Add indicator", addChildren.length > 0, {
        icon: "plus",
        ...(addChildren.length ? { submenu: addChildren } : { reason: "The study registry is empty" }),
      }),
      entry(
        "studies.toggle",
        "studies",
        study ? (study.visible ? `Hide ${study.name}` : `Show ${study.name}`) : "Hide or show study",
        !!study,
        {
          icon: study?.visible ? "eye-off" : "eye",
          dividerBefore: true,
          ...(study ? {} : { reason: noStudy }),
        },
      ),
      entry("studies.settings", "studies", study ? `Settings for ${study.name}\u2026` : "Study settings\u2026", !!study, {
        icon: "gear",
        shortcutId: "studies.settings",
        ...(study ? {} : { reason: noStudy }),
      }),
      entry("studies.remove", "studies", study ? `Remove ${study.name}` : "Remove study", !!study, {
        icon: "trash",
        danger: true,
        ...(study ? {} : { reason: noStudy }),
      }),
      entry("studies.move", "studies", "Move to pane", !!study && moveChildren.length > 0, {
        icon: "panes",
        submenu: moveChildren,
        ...(study ? {} : { reason: noStudy }),
      }),
    ],
  };
}

function alertsGroup(state: MenuState): MenuGroup {
  const canCreate = state.hasData && state.alerts.canCreate;
  return {
    id: "alerts",
    label: "Alerts & trading",
    items: [
      entry("alerts.create", "alerts", "Create price alert\u2026", canCreate, {
        icon: "bell",
        ...(canCreate ? {} : { reason: state.hasData ? "Alert creation is unavailable" : "No bars are loaded" }),
      }),
      entry("alerts.manage", "alerts", `Alert manager (${state.alerts.count})`, true, {
        icon: "alerts",
      }),
      entry("trading.buy", "alerts", "Buy\u2026", false, {
        icon: "plus",
        dividerBefore: true,
        reason: "No trading integration is connected to the reference engine",
      }),
      entry("trading.sell", "alerts", "Sell\u2026", false, {
        icon: "minus",
        reason: "No trading integration is connected to the reference engine",
      }),
    ],
  };
}

function workspaceGroup(state: MenuState): MenuGroup | null {
  const workspace = state.workspace;
  if (!workspace?.available) return null;
  const reason = workspace.commandBridge ? undefined : "The workspace command bridge is unavailable";
  const workspaceEntry = (
    id: string,
    label: string,
    checked: boolean | undefined,
    extra: Omit<Partial<MenuEntry>, "id" | "group" | "label" | "enabled"> = {},
  ): MenuEntry => {
    const item = entry(`workspace.${id}`, "workspace", label, !!workspace.commandBridge, {
      checked,
      ...extra,
    });
    return reason ? disabledReason(item, reason) : item;
  };
  return {
    id: "workspace",
    label: "Workspace",
    items: [
      workspaceEntry("layout.single", "Single chart layout", workspace.layout === "single", {
        icon: "layout",
        checked: workspace.layout === "single",
      }),
      workspaceEntry("layout.split", "Split chart layout", workspace.layout === "split", {
        icon: "layout",
        checked: workspace.layout === "split",
      }),
      workspaceEntry("sync.symbol", "Sync symbol across workspace", workspace.syncSymbol, {
        icon: "sync",
        checked: workspace.syncSymbol,
        dividerBefore: true,
      }),
      workspaceEntry("sync.timeframe", "Sync timeframe across workspace", workspace.syncTimeframe, {
        icon: "sync",
        checked: workspace.syncTimeframe,
      }),
    ],
  };
}

function menuGroups(groups: Array<MenuGroup | null>): MenuGroup[] {
  return groups.filter((group): group is MenuGroup => !!group && group.items.length > 0);
}

/** Menu shown when the chart background (not a drawing) is right-clicked. */
export function buildChartMenu(state: MenuState): MenuGroup[] {
  return menuGroups([
    {
      id: "chart",
      label: "Chart",
      items: [...chartViewGroup(state).items, ...chartClipboardGroup(state).items],
    },
    drawingsGroup(state),
    studiesGroup(state),
    alertsGroup(state),
    workspaceGroup(state),
  ]);
}

/** Menu shown when a drawing is right-clicked. */
export function buildDrawingMenu(state: MenuState): MenuGroup[] {
  const selected = state.drawing.selected;
  const drawing: MenuGroup = {
    id: "drawing",
    label: selected ? `Drawing \u00b7 ${selected.label}` : "Drawing",
    items: [
      entry("drawing.style", "drawing", "Style\u2026", !!selected, {
        icon: "sliders",
        ...(selected ? {} : { reason: "Select a drawing first" }),
      }),
      entry("drawing.coordinates", "drawing", "Coordinates\u2026", !!selected, {
        icon: "crosshair",
        ...(selected ? {} : { reason: "Select a drawing first" }),
      }),
      entry(
        "drawing.lock",
        "drawing",
        selected?.locked ? "Unlock drawing" : "Lock drawing",
        !!selected,
        {
          icon: selected?.locked ? "unlock" : "lock",
          checked: !!selected?.locked,
          shortcutId: "drawing.lock",
          dividerBefore: true,
          ...(selected ? {} : { reason: "Select a drawing first" }),
        },
      ),
      entry("drawing.hide", "drawing", "Hide drawing", !!selected && !selected.hidden, {
        icon: "eye-off",
        ...(selected?.hidden ? { reason: "The drawing is already hidden" } : selected ? {} : { reason: "Select a drawing first" }),
      }),
      entry("drawing.copy", "drawing", "Copy drawing", !!selected, {
        icon: "copy",
        shortcutId: "drawing.copy",
        dividerBefore: true,
        ...(selected ? {} : { reason: "Select a drawing first" }),
      }),
      entry("drawing.duplicate", "drawing", "Duplicate drawing", !!selected, {
        icon: "duplicate",
        shortcutId: "drawing.duplicate",
        ...(selected ? {} : { reason: "Select a drawing first" }),
      }),
      entry("drawing.bring-forward", "drawing", "Bring forward", !!selected?.canMoveForward, {
        icon: "bring-forward",
        ...(selected?.canMoveForward ? {} : { reason: selected ? "Already on top" : "Select a drawing first" }),
      }),
      entry("drawing.send-backward", "drawing", "Send backward", !!selected?.canMoveBackward, {
        icon: "send-backward",
        ...(selected?.canMoveBackward ? {} : { reason: selected ? "Already at the back" : "Select a drawing first" }),
      }),
      entry("drawing.remove", "drawing", "Remove drawing", !!selected && !selected.locked, {
        icon: "trash",
        danger: true,
        dividerBefore: true,
        ...(selected?.locked ? { reason: "Unlock the drawing first" } : selected ? {} : { reason: "Select a drawing first" }),
      }),
    ],
  };
  const chartViews = chartViewGroup(state);
  const alerts = alertsGroup(state);
  const workspace = workspaceGroup(state);
  return [drawing, chartViews, alerts, ...(workspace ? [workspace] : [])].filter(
    (group) => group.items.length > 0,
  );
}

/** Convenience for menu tests and hosts that only need one flat disabled lookup. */
export function findMenuEntry(groups: readonly MenuGroup[], id: string): MenuEntry | null {
  const visit = (items: readonly MenuEntry[]): MenuEntry | null => {
    for (const item of items) {
      if (item.id === id) return item;
      if (item.submenu) {
        const nested = visit(item.submenu);
        if (nested) return nested;
      }
    }
    return null;
  };
  for (const group of groups) {
    const found = visit(group.items);
    if (found) return found;
  }
  return null;
}
