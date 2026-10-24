/**
 * Static keyboard-shortcut registry and matcher.
 *
 * The registry is intentionally plain data so a host can later remap bindings,
 * render per-platform help, or persist user overrides without changing input
 * handling. Keys use a small canonical grammar:
 *
 *   mod+shift+z   platform primary modifier (Meta on macOS, Control elsewhere)
 *   alt+h         Option/Alt, resolved from `KeyboardEvent.code` when needed
 *   shift+f10     named keys are lower-case ("f10", "arrowleft", "escape")
 *   ?             a shifted symbol matches without requiring Shift separately
 */

import { DRAWING_TOOLS } from "./drawings.js";

export type ShortcutArea =
  | "global"
  | "chart-navigation"
  | "drawing"
  | "studies"
  | "workspace"
  | "dialogs"
  | "accessibility";

/** Where a binding applies. `global` bindings apply in every non-typing scope. */
export type ShortcutScope = "global" | "chart" | "dialog";

/** Which layer implements the binding today. */
export type ShortcutOwner = "engine" | "shell";

export interface ShortcutDefinition {
  id: string;
  area: ShortcutArea;
  label: string;
  description?: string;
  /** One or more canonical chords. The first is used for hints. */
  keys: readonly string[];
  scope: ShortcutScope;
  owner: ShortcutOwner;
  /** Registry entries are data; hosts can make these user-editable later. */
  configurable?: boolean;
  /** Allow the binding while focus is in a text field. Off by default. */
  allowInInput?: boolean;
}

export interface ShortcutEventLike {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

export interface ShortcutMatchOptions {
  /** Active scopes. Global bindings are always eligible. */
  scope?: ShortcutScope | readonly ShortcutScope[];
  /** True when the event target is an input, select, textarea, or contenteditable. */
  typing?: boolean;
  definitions?: readonly ShortcutDefinition[];
}

export interface ShortcutConflict {
  keys: string;
  ids: readonly string[];
  scopes: readonly ShortcutScope[];
}

export interface TypingTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  getAttribute?: (name: string) => string | null;
}

export const SHORTCUT_AREA_LABELS: Record<ShortcutArea, string> = {
  global: "Global",
  "chart-navigation": "Chart navigation",
  drawing: "Drawings",
  studies: "Studies",
  workspace: "Workspace",
  dialogs: "Dialogs",
  accessibility: "Accessibility",
};

const MODIFIERS = ["mod", "ctrl", "alt", "shift"] as const;
type Modifier = (typeof MODIFIERS)[number];

const KEY_ALIASES: Record<string, string> = {
  esc: "escape",
  escape: "escape",
  del: "delete",
  delete: "delete",
  backspace: "backspace",
  space: "space",
  spacebar: "space",
  enter: "enter",
  return: "enter",
  tab: "tab",
  contextmenu: "contextmenu",
  up: "arrowup",
  down: "arrowdown",
  left: "arrowleft",
  right: "arrowright",
  arrowup: "arrowup",
  arrowdown: "arrowdown",
  arrowleft: "arrowleft",
  arrowright: "arrowright",
  pageup: "pageup",
  pagedown: "pagedown",
  home: "home",
  end: "end",
  insert: "insert",
  plus: "+",
};

const NAMED_KEYS = new Set([
  "escape",
  "delete",
  "backspace",
  "space",
  "enter",
  "tab",
  "contextmenu",
  "arrowup",
  "arrowdown",
  "arrowleft",
  "arrowright",
  "pageup",
  "pagedown",
  "home",
  "end",
  "insert",
]);

function canonicalKey(raw: string): string {
  // A real Space keydown reports key " "; registry bindings use "space".
  if (raw === " ") return "space";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();
  if (KEY_ALIASES[lower]) return KEY_ALIASES[lower] ?? lower;
  if (/^f\d{1,2}$/.test(lower)) return lower;
  return lower;
}

/**
 * Normalize a human-authored chord to the registry's canonical form.
 * Control/Meta collapse to `mod` because the engine treats them as the
 * platform primary modifier; this also makes conflict detection meaningful.
 */
export function normalizeShortcut(value: string): string {
  const input = value.trim();
  if (!input) return "";
  if (input === "+") return "+";
  const parts = input.split("+");
  let key = parts.pop() ?? "";
  if (!key.trim() && parts[parts.length - 1] === "") {
    // "mod++" is not a supported binding; keep the parser deterministic.
    key = "+";
    parts.pop();
  }
  const modifiers = new Set<Modifier>();
  for (const part of parts) {
    const lower = part.trim().toLowerCase();
    if (!lower) continue;
    if (lower === "cmd" || lower === "command" || lower === "meta" || lower === "ctrl" || lower === "control" || lower === "mod") {
      modifiers.add("mod");
    } else if (lower === "alt" || lower === "option" || lower === "opt") {
      modifiers.add("alt");
    } else if (lower === "shift") {
      modifiers.add("shift");
    }
  }
  return [...MODIFIERS.filter((modifier) => modifiers.has(modifier)), canonicalKey(key)]
    .filter(Boolean)
    .join("+");
}

/** Keys where Shift changes the printed symbol rather than the intent. */
const SHIFT_SYMBOLS = new Set(["!", "@", "#", "$", "%", "^", "&", "*", "(", ")", "_", "+", "{", "}", "|", ":", '"', "<", ">", "?", "~"]);

function isLetterKey(key: string): boolean {
  return /^[a-z]$/.test(key);
}

function isNamedKey(key: string): boolean {
  return NAMED_KEYS.has(key) || /^f\d{1,2}$/.test(key);
}

/** Read the layout-independent key when Option/Alt rewrites `event.key` on macOS. */
function eventKey(event: ShortcutEventLike): string {
  let key = event.key;
  if (event.altKey && event.code) {
    if (/^Key[A-Z]$/.test(event.code)) key = event.code.slice(3).toLowerCase();
    else if (/^Digit\d$/.test(event.code)) key = event.code.slice(5);
    else if (event.code === "Minus") key = "-";
    else if (event.code === "Equal") key = "=";
    else if (event.code === "BracketLeft") key = "[";
    else if (event.code === "BracketRight") key = "]";
  }
  return canonicalKey(key);
}

/** Convert a keyboard event-like object to a canonical chord. */
export function shortcutFromEvent(event: ShortcutEventLike): string {
  const key = eventKey(event);
  if (!key) return "";
  const modifiers: Modifier[] = [];
  if (event.ctrlKey || event.metaKey) modifiers.push("mod");
  if (event.altKey) modifiers.push("alt");
  const shiftedSymbol = SHIFT_SYMBOLS.has(key);
  if (event.shiftKey && (isLetterKey(key) || isNamedKey(key) || !shiftedSymbol)) {
    modifiers.push("shift");
  }
  return [...new Set(modifiers), key].join("+");
}

/** True for controls that must keep their native typing behavior. */
export function isTypingTarget(target: TypingTargetLike | null | undefined): boolean {
  if (!target) return false;
  const tag = target.tagName?.toUpperCase() ?? "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  if (target.getAttribute?.("role") === "textbox") return true;
  return false;
}

function scopeList(scope: ShortcutMatchOptions["scope"]): readonly ShortcutScope[] | null {
  if (scope === undefined) return null;
  return typeof scope === "string" ? [scope] : scope;
}

function scopeEligible(definition: ShortcutDefinition, scopes: readonly ShortcutScope[] | null): boolean {
  if (!scopes) return true;
  if (definition.scope === "global") return true;
  return scopes.includes(definition.scope);
}

/** Find the first matching binding for an event. */
export function matchShortcut(
  event: ShortcutEventLike,
  options: ShortcutMatchOptions = {},
): ShortcutDefinition | null {
  const chord = shortcutFromEvent(event);
  if (!chord) return null;
  const scopes = scopeList(options.scope);
  const definitions = options.definitions ?? SHORTCUTS;
  for (const definition of definitions) {
    if (options.typing && !definition.allowInInput) continue;
    if (!scopeEligible(definition, scopes)) continue;
    if (definition.keys.some((key) => normalizeShortcut(key) === chord)) return definition;
  }
  return null;
}

/** Resolve one registry id, or null when a stale menu hint references a removed binding. */
export function shortcutById(id: string, definitions: readonly ShortcutDefinition[] = SHORTCUTS): ShortcutDefinition | null {
  return definitions.find((definition) => definition.id === id) ?? null;
}

function scopesOverlap(a: ShortcutDefinition, b: ShortcutDefinition): boolean {
  return a.scope === "global" || b.scope === "global" || a.scope === b.scope;
}

/**
 * Detect duplicate chords whose scopes can be active together. Chart and
 * dialog scopes are mutually exclusive, so Escape may legitimately mean
 * "cancel drawing" in one and "close dialog" in the other.
 */
export function findShortcutConflicts(
  definitions: readonly ShortcutDefinition[] = SHORTCUTS,
): ShortcutConflict[] {
  const byChord = new Map<string, ShortcutDefinition[]>();
  for (const definition of definitions) {
    const seen = new Set<string>();
    for (const raw of definition.keys) {
      const chord = normalizeShortcut(raw);
      if (!chord || seen.has(chord)) continue;
      seen.add(chord);
      const list = byChord.get(chord) ?? [];
      list.push(definition);
      byChord.set(chord, list);
    }
  }
  const conflicts: ShortcutConflict[] = [];
  for (const [keys, list] of byChord) {
    if (list.length < 2) continue;
    const ids = new Set<string>();
    const scopes = new Set<ShortcutScope>();
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const a = list[i];
        const b = list[j];
        if (!a || !b || !scopesOverlap(a, b)) continue;
        ids.add(a.id);
        ids.add(b.id);
        scopes.add(a.scope);
        scopes.add(b.scope);
      }
    }
    if (ids.size) conflicts.push({ keys, ids: [...ids].sort(), scopes: [...scopes].sort() });
  }
  return conflicts.sort((a, b) => a.keys.localeCompare(b.keys));
}

export type ShortcutPlatform = "mac" | "other";

const MAC_SYMBOLS: Record<Modifier, string> = { mod: "\u2318", ctrl: "\u2303", alt: "\u2325", shift: "\u21e7" };
const OTHER_SYMBOLS: Record<Modifier, string> = { mod: "Ctrl", ctrl: "Ctrl", alt: "Alt", shift: "Shift" };
const KEY_LABELS: Record<string, string> = {
  escape: "Esc",
  delete: "Del",
  backspace: "Backspace",
  space: "Space",
  enter: "Enter",
  tab: "Tab",
  contextmenu: "Menu",
  arrowup: "\u2191",
  arrowdown: "\u2193",
  arrowleft: "\u2190",
  arrowright: "\u2192",
  pageup: "PgUp",
  pagedown: "PgDn",
  home: "Home",
  end: "End",
  insert: "Ins",
  "+": "+",
};

/** Render a chord for labels; macOS uses glyphs, other platforms use words. */
export function formatShortcut(value: string, platform: ShortcutPlatform = "other"): string {
  const normalized = normalizeShortcut(value);
  if (!normalized) return "";
  const parts = normalized.split("+");
  const key = parts.pop() ?? "";
  const labels = platform === "mac" ? MAC_SYMBOLS : OTHER_SYMBOLS;
  const macRank = (part: string): number => {
    if (part === "ctrl") return 0;
    if (part === "alt") return 1;
    if (part === "shift") return 2;
    return 3;
  };
  const ordered = platform === "mac"
    ? [...parts].sort((a, b) => macRank(a) - macRank(b))
    : parts;
  const modifierText = ordered
    .map((part) => labels[part as Modifier] ?? part)
    .join(platform === "mac" ? "" : "+");
  const keyLabel = KEY_LABELS[key] ?? (key.length === 1 ? key.toUpperCase() : key.toUpperCase());
  return platform === "mac" ? `${modifierText}${keyLabel}` : [modifierText, keyLabel].filter(Boolean).join("+");
}

/** Short hint for a registry id (first binding). */
export function shortcutHint(
  id: string,
  options: { platform?: ShortcutPlatform; definitions?: readonly ShortcutDefinition[] } = {},
): string {
  const definition = shortcutById(id, options.definitions);
  const first = definition?.keys[0];
  return first ? formatShortcut(first, options.platform ?? "other") : "";
}

/** All displayable hints for a registry id, joined for help rows. */
export function shortcutHints(
  id: string,
  options: { platform?: ShortcutPlatform; definitions?: readonly ShortcutDefinition[] } = {},
): string[] {
  const definition = shortcutById(id, options.definitions);
  if (!definition) return [];
  return definition.keys.map((key) => formatShortcut(key, options.platform ?? "other"));
}

const TOOL_SHORTCUTS: readonly ShortcutDefinition[] = DRAWING_TOOLS.map((tool) => ({
  id: `tool.${tool.type}`,
  area: "drawing",
  label: tool.label,
  description: "Arm the drawing tool",
  keys: [tool.shortcut],
  scope: "chart",
  owner: "engine",
  configurable: true,
}));

/** The complete static map. Keep this the single source for menus and help. */
export const SHORTCUTS: readonly ShortcutDefinition[] = [
  // Global shell actions.
  {
    id: "global.help",
    area: "global",
    label: "Keyboard shortcuts",
    description: "Open the searchable shortcut map",
    keys: ["?"],
    scope: "global",
    owner: "shell",
  },
  {
    id: "global.chart-settings",
    area: "global",
    label: "Chart settings",
    description: "Open appearance and interaction settings",
    keys: ["mod+,"],
    scope: "global",
    owner: "shell",
  },
  {
    id: "global.context-menu",
    area: "global",
    label: "Context menu",
    description: "Open the chart or drawing menu",
    keys: ["shift+f10", "contextmenu"],
    scope: "chart",
    owner: "shell",
    configurable: true,
  },
  {
    id: "edit.undo",
    area: "global",
    label: "Undo",
    description: "Undo the last drawing or study edit",
    keys: ["mod+z"],
    scope: "chart",
    owner: "engine",
  },
  {
    id: "edit.redo",
    area: "global",
    label: "Redo",
    description: "Redo the last undone drawing edit",
    keys: ["mod+shift+z", "mod+y"],
    scope: "chart",
    owner: "engine",
  },

  // Chart navigation.
  {
    id: "chart.pan-left",
    area: "chart-navigation",
    label: "Pan left",
    keys: ["arrowleft"],
    scope: "chart",
    owner: "engine",
  },
  {
    id: "chart.pan-right",
    area: "chart-navigation",
    label: "Pan right",
    keys: ["arrowright"],
    scope: "chart",
    owner: "engine",
  },
  {
    id: "chart.zoom-in",
    area: "chart-navigation",
    label: "Zoom in",
    keys: ["+", "=", "mod+arrowup"],
    scope: "chart",
    owner: "engine",
  },
  {
    id: "chart.zoom-out",
    area: "chart-navigation",
    label: "Zoom out",
    keys: ["-", "_", "mod+arrowdown"],
    scope: "chart",
    owner: "engine",
  },
  {
    id: "chart.reset-view",
    area: "chart-navigation",
    label: "Scroll to latest",
    description: "Return to the newest bars and clear the manual scale",
    keys: ["0"],
    scope: "chart",
    owner: "engine",
  },
  {
    id: "chart.fit-content",
    area: "chart-navigation",
    label: "Fit all bars",
    keys: ["f"],
    scope: "chart",
    owner: "engine",
  },

  // Drawings.
  {
    id: "tool.cursor",
    area: "drawing",
    label: "Cursor",
    description: "Stop drawing and return to selection",
    keys: ["v"],
    scope: "chart",
    owner: "engine",
    configurable: true,
  },
  ...TOOL_SHORTCUTS,
  {
    id: "drawing.delete",
    area: "drawing",
    label: "Remove selected drawing",
    keys: ["delete", "backspace"],
    scope: "chart",
    owner: "engine",
  },
  {
    id: "drawing.copy",
    area: "drawing",
    label: "Copy drawing",
    keys: ["mod+c"],
    scope: "chart",
    owner: "shell",
  },
  {
    id: "drawing.paste",
    area: "drawing",
    label: "Paste drawing",
    keys: ["mod+v"],
    scope: "chart",
    owner: "shell",
  },
  {
    id: "drawing.duplicate",
    area: "drawing",
    label: "Duplicate drawing",
    keys: ["mod+d"],
    scope: "chart",
    owner: "shell",
  },
  {
    id: "drawing.lock",
    area: "drawing",
    label: "Lock or unlock drawing",
    keys: ["alt+l"],
    scope: "chart",
    owner: "shell",
  },
  {
    id: "drawing.hide",
    area: "drawing",
    label: "Hide or show drawing",
    keys: ["alt+h"],
    scope: "chart",
    owner: "shell",
  },

  // Studies.
  {
    id: "studies.settings",
    area: "studies",
    label: "Study settings",
    description: "Edit the most recently added study",
    keys: ["alt+s"],
    scope: "chart",
    owner: "shell",
  },

  // Workspace.
  {
    id: "workspace.focus-chart",
    area: "workspace",
    label: "Focus chart",
    keys: ["alt+1"],
    scope: "global",
    owner: "shell",
  },
  {
    id: "workspace.focus-tools",
    area: "workspace",
    label: "Focus drawing tools",
    keys: ["alt+2"],
    scope: "global",
    owner: "shell",
  },
  {
    id: "workspace.focus-studies",
    area: "workspace",
    label: "Focus studies",
    keys: ["alt+3"],
    scope: "global",
    owner: "shell",
  },

  // Dialogs.
  {
    id: "dialog.confirm",
    area: "dialogs",
    label: "Confirm dialog",
    description: "Apply the focused dialog",
    keys: ["enter"],
    scope: "dialog",
    owner: "shell",
  },
  {
    id: "dialog.cancel",
    area: "dialogs",
    label: "Cancel dialog",
    keys: ["escape"],
    scope: "dialog",
    owner: "shell",
  },

  // Accessibility / chart focus.
  {
    id: "a11y.inspect-bars",
    area: "accessibility",
    label: "Inspect bars",
    description: "Move the keyboard crosshair by one bar or eight pixels",
    keys: ["shift+arrowleft", "shift+arrowright", "shift+arrowup", "shift+arrowdown"],
    scope: "chart",
    owner: "engine",
  },
  {
    id: "a11y.announce",
    area: "accessibility",
    label: "Announce values",
    description: "Repeat the live OHLC announcement",
    keys: ["enter"],
    scope: "chart",
    owner: "engine",
  },
  {
    id: "a11y.place-anchor",
    area: "accessibility",
    label: "Place drawing anchor",
    description: "Place the next anchor with the keyboard",
    keys: ["space"],
    scope: "chart",
    owner: "engine",
  },
  {
    id: "a11y.cancel",
    area: "accessibility",
    label: "Cancel drawing or tool",
    keys: ["escape"],
    scope: "chart",
    owner: "engine",
  },
];

function areaOrder(area: ShortcutArea): number {
  return [
    "global",
    "chart-navigation",
    "drawing",
    "studies",
    "workspace",
    "dialogs",
    "accessibility",
  ].indexOf(area);
}

/** Registry entries grouped for help rendering, in stable area order. */
export function groupShortcuts(
  definitions: readonly ShortcutDefinition[] = SHORTCUTS,
): Array<{ area: ShortcutArea; label: string; items: ShortcutDefinition[] }> {
  const groups = new Map<ShortcutArea, ShortcutDefinition[]>();
  for (const definition of definitions) {
    const list = groups.get(definition.area) ?? [];
    list.push(definition);
    groups.set(definition.area, list);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => areaOrder(a) - areaOrder(b))
    .map(([area, items]) => ({ area, label: SHORTCUT_AREA_LABELS[area], items }));
}
