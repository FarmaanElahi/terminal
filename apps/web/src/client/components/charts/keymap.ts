/**
 * Terminal key bindings on top of Vela's workspace keymap.
 *
 * Vela ships the chart/edit/drawing chords (`?`, `alt+t`, `mod+z`, …). The
 * terminal adds the workflow the product needs: direct favorite-timeframe
 * switching, timeframe cycling, workspace switching, and the dialog chords.
 *
 * Rebinds are user-level (`ws.keymap.rebind`) and persisted locally, so a
 * descriptor update in a future Vela release keeps the user's choice.
 */

import type { VelaWorkspace } from "@luxalgo/vela/workspace";
import { DEFAULT_TIMEFRAMES } from "./config";
import { useChartUiStore } from "../../stores/chart-ui-store";
import { useLayoutStore } from "../../stores/layout-store";

export const KEYMAP_OVERRIDES_KEY = "terminal:chart:keymap-overrides";

export type KeySpec = string | string[];
export type KeymapOverrides = Record<string, KeySpec>;

export interface ChordEventLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

const MODIFIER_KEYS = new Set(["Control", "Meta", "Alt", "Shift"]);

const KEY_ALIASES: Record<string, string> = {
  " ": "space",
  "+": "plus",
  "-": "minus",
  Escape: "escape",
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Enter: "enter",
  Backspace: "backspace",
  Delete: "delete",
  Home: "home",
  End: "end",
  PageUp: "pageup",
  PageDown: "pagedown",
  Tab: "tab",
};

function isMac(): boolean {
  return typeof navigator !== "undefined" && /mac|iphone|ipad/i.test(navigator.platform ?? "");
}

/**
 * Turn a keydown into Vela's chord syntax. Returns null while only modifiers are
 * held (the dialog keeps capturing) or for non-bindable keys.
 */
export function normalizeChordFromEvent(ev: ChordEventLike): string | null {
  if (MODIFIER_KEYS.has(ev.key)) return null;
  if (ev.key === "Dead" || ev.key === "Process" || ev.key === "Unidentified") return null;

  const parts: string[] = [];
  const mac = isMac();
  const primary = mac ? ev.metaKey : ev.ctrlKey;
  const secondary = mac ? ev.ctrlKey : ev.metaKey;
  if (primary) parts.push("mod");
  if (secondary) parts.push(mac ? "ctrl" : "meta");
  if (ev.altKey) parts.push("alt");
  if (ev.shiftKey) parts.push("shift");

  const fromCode = /^Key([A-Z])$|^Digit([0-9])$/.exec(ev.code ?? "");
  const codeKey = fromCode ? (fromCode[1] ?? fromCode[2] ?? "").toLowerCase() : "";
  const rawKey = codeKey || ev.key;
  const key = KEY_ALIASES[rawKey] ?? rawKey.toLowerCase();
  if (!key) return null;
  parts.push(key);
  return parts.join("+");
}

function durationOf(timeframe: string): number {
  if (timeframe === "D") return 1440;
  if (timeframe === "W") return 10080;
  if (timeframe === "M") return 43200;
  const match = /^(\d+)([mhDWM]?)$/.exec(timeframe);
  if (!match) return Number.NaN;
  const amount = Number(match[1]);
  const unit = match[2] ?? "m";
  if (!Number.isFinite(amount) || amount <= 0) return Number.NaN;
  if (unit === "m") return amount;
  if (unit === "h") return amount * 60;
  if (unit === "D") return amount * 1440;
  if (unit === "W") return amount * 10080;
  if (unit === "M") return amount * 43200;
  return Number.NaN;
}

/** The same order the topbar chips use: shortest duration first. */
export function orderedFavorites(workspace: VelaWorkspace): string[] {
  const favorites = workspace.getState().timeframeFavorites ?? [];
  return [...favorites].sort((a, b) => {
    const da = durationOf(a);
    const db = durationOf(b);
    const aOk = Number.isFinite(da);
    const bOk = Number.isFinite(db);
    if (aOk && bOk && da !== db) return da - db;
    if (aOk !== bOk) return aOk ? -1 : 1;
    return 0;
  });
}

function switchTimeframe(workspace: VelaWorkspace, timeframe: string | undefined): void {
  if (!timeframe) return;
  workspace.active.setTimeframe(timeframe);
}

function cycleTimeframe(workspace: VelaWorkspace, direction: 1 | -1): void {
  const current = workspace.active.timeframe;
  const list: string[] = [...DEFAULT_TIMEFRAMES];
  const index = list.indexOf(current);
  if (index < 0) {
    switchTimeframe(workspace, list[0]);
    return;
  }
  const next = list[(index + direction + list.length) % list.length];
  switchTimeframe(workspace, next);
}

/** Star/unstar the active cell's timeframe (the dropdown star, from the keyboard). */
export function toggleActiveTimeframeFavorite(workspace: VelaWorkspace): void {
  const timeframe = workspace.active.timeframe;
  const state = workspace.getState();
  const favorites = new Set(state.timeframeFavorites ?? []);
  const on = !favorites.has(timeframe);

  // `setTimeframeFavorite` is the workspace's own star path (topbar + dirty
  // mark). It is public at runtime but not in the 0.9.0 declaration file; fall
  // back to a state document if a future release removes the method.
  const privateApi = workspace as unknown as {
    setTimeframeFavorite?: (tf: string, on: boolean) => void;
  };
  if (typeof privateApi.setTimeframeFavorite === "function") {
    privateApi.setTimeframeFavorite(timeframe, on);
    return;
  }

  if (on) favorites.add(timeframe);
  else favorites.delete(timeframe);
  workspace.applyState({ ...state, timeframeFavorites: [...favorites] });
}

function switchRelativeWorkspace(direction: 1 | -1): void {
  const store = useLayoutStore.getState();
  const collection = store.chartWorkspaces;
  if (!collection || collection.workspaces.length < 2) return;
  const index = collection.workspaces.findIndex((workspace) => workspace.id === collection.activeId);
  if (index < 0) return;
  const next = collection.workspaces[
    (index + direction + collection.workspaces.length) % collection.workspaces.length
  ];
  if (next) store.switchChartWorkspace(next.id);
}

/**
 * Register the terminal's chords on the workspace's keymap. Safe to call once per
 * workspace instance, before {@link applyKeymapOverrides}.
 */
export function registerTerminalKeybindings(workspace: VelaWorkspace): void {
  for (let index = 0; index < 9; index += 1) {
    workspace.keymap.register({
      id: `terminal.timeframe.favorite.${index + 1}`,
      keys: `alt+${index + 1}`,
      label: `Favorite timeframe ${index + 1}`,
      category: "Timeframe",
      when: () => orderedFavorites(workspace)[index] !== undefined,
      run: () => switchTimeframe(workspace, orderedFavorites(workspace)[index]),
    });
  }

  workspace.keymap.register({
    id: "terminal.timeframe.next",
    keys: "alt+]",
    label: "Next timeframe",
    category: "Timeframe",
    run: () => cycleTimeframe(workspace, 1),
  });
  workspace.keymap.register({
    id: "terminal.timeframe.previous",
    keys: "alt+[",
    label: "Previous timeframe",
    category: "Timeframe",
    run: () => cycleTimeframe(workspace, -1),
  });
  workspace.keymap.register({
    id: "terminal.timeframe.toggle-favorite",
    keys: "alt+shift+s",
    label: "Star/unstar current timeframe",
    category: "Timeframe",
    run: () => toggleActiveTimeframeFavorite(workspace),
  });

  workspace.keymap.register({
    id: "drawings.hray",
    keys: "alt+j",
    label: "Horizontal ray",
    category: "Drawings",
    run: () => workspace.active.chart.drawings.setTool("hray"),
  });

  workspace.keymap.register({
    id: "terminal.workspace.open",
    keys: "mod+alt+o",
    label: "Open workspaces",
    category: "Workspace",
    run: () => useChartUiStore.getState().showWorkspaces(),
  });
  workspace.keymap.register({
    id: "terminal.workspace.new",
    keys: "mod+alt+n",
    label: "New workspace",
    category: "Workspace",
    run: () => {
      useLayoutStore.getState().createChartWorkspace();
    },
  });
  workspace.keymap.register({
    id: "terminal.workspace.next",
    keys: "mod+alt+]",
    label: "Next workspace",
    category: "Workspace",
    run: () => switchRelativeWorkspace(1),
  });
  workspace.keymap.register({
    id: "terminal.workspace.previous",
    keys: "mod+alt+[",
    label: "Previous workspace",
    category: "Workspace",
    run: () => switchRelativeWorkspace(-1),
  });
  workspace.keymap.register({
    id: "terminal.keymap.open",
    keys: "mod+alt+k",
    label: "Customize keyboard shortcuts",
    category: "Workspace",
    run: () => useChartUiStore.getState().showKeymap(),
  });
}

function parseOverrides(raw: string | null): KeymapOverrides {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: KeymapOverrides = {};
    for (const [id, value] of Object.entries(parsed)) {
      if (typeof value === "string" && value.trim().length > 0) {
        result[id] = value;
      } else if (
        Array.isArray(value) &&
        value.every((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
      ) {
        result[id] = value;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function readKeymapOverrides(): KeymapOverrides {
  if (typeof localStorage === "undefined") return {};
  return parseOverrides(localStorage.getItem(KEYMAP_OVERRIDES_KEY));
}

function writeKeymapOverrides(overrides: KeymapOverrides): void {
  if (typeof localStorage === "undefined") return;
  try {
    if (Object.keys(overrides).length === 0) {
      localStorage.removeItem(KEYMAP_OVERRIDES_KEY);
    } else {
      localStorage.setItem(KEYMAP_OVERRIDES_KEY, JSON.stringify(overrides));
    }
  } catch {
    // A full/unavailable localStorage must not break the chart.
  }
}

/** Apply saved user rebinds after the descriptors are registered. */
export function applyKeymapOverrides(workspace: VelaWorkspace): void {
  for (const [id, keys] of Object.entries(readKeymapOverrides())) {
    workspace.keymap.rebind(id, keys);
  }
}

export function setKeymapOverride(workspace: VelaWorkspace, id: string, keys: KeySpec | null): void {
  const overrides = readKeymapOverrides();
  if (keys === null) {
    delete overrides[id];
    workspace.keymap.rebind(id, null);
  } else {
    overrides[id] = keys;
    workspace.keymap.rebind(id, keys);
  }
  writeKeymapOverrides(overrides);
}

export function resetAllKeymapOverrides(workspace: VelaWorkspace): void {
  for (const id of Object.keys(readKeymapOverrides())) {
    workspace.keymap.rebind(id, null);
  }
  writeKeymapOverrides({});
}
