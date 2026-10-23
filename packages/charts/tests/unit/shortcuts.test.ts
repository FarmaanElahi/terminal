import { describe, expect, it } from "vitest";

import {
  SHORTCUTS,
  SHORTCUT_AREA_LABELS,
  findShortcutConflicts,
  formatShortcut,
  groupShortcuts,
  isTypingTarget,
  matchShortcut,
  normalizeShortcut,
  shortcutFromEvent,
  shortcutHint,
} from "../../src/core/shortcuts.js";
import type { ShortcutDefinition } from "../../src/core/shortcuts.js";

describe("shortcut registry", () => {
  it("has unique ids and covers every documented area", () => {
    const ids = SHORTCUTS.map((shortcut) => shortcut.id);
    expect(new Set(ids).size).toBe(ids.length);
    const areas = new Set(SHORTCUTS.map((shortcut) => shortcut.area));
    for (const area of Object.keys(SHORTCUT_AREA_LABELS)) {
      expect(areas.has(area as keyof typeof SHORTCUT_AREA_LABELS)).toBe(true);
    }
    for (const shortcut of SHORTCUTS) {
      expect(shortcut.keys.length).toBeGreaterThan(0);
      expect(shortcut.label.trim().length).toBeGreaterThan(0);
    }
  });

  it("contains no conflicting bindings for overlapping scopes", () => {
    expect(findShortcutConflicts()).toEqual([]);
  });

  it("detects deliberate conflicts but allows chart/dialog Escape aliases", () => {
    const definitions: ShortcutDefinition[] = [
      { id: "a", area: "global", label: "A", keys: ["mod+k"], scope: "global", owner: "shell" },
      { id: "b", area: "drawing", label: "B", keys: ["mod+k"], scope: "chart", owner: "shell" },
      { id: "c", area: "dialogs", label: "C", keys: ["escape"], scope: "dialog", owner: "shell" },
      { id: "d", area: "accessibility", label: "D", keys: ["escape"], scope: "chart", owner: "engine" },
    ];
    const conflicts = findShortcutConflicts(definitions);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.keys).toBe("mod+k");
    expect(conflicts[0]?.ids).toEqual(["a", "b"]);
  });

  it("normalizes modifier aliases and key names", () => {
    expect(normalizeShortcut("Shift+Cmd+Z")).toBe("mod+shift+z");
    expect(normalizeShortcut("ctrl+alt+Delete")).toBe("mod+alt+delete");
    expect(normalizeShortcut("Option+ArrowLeft")).toBe("alt+arrowleft");
    expect(normalizeShortcut("Spacebar")).toBe("space");
    expect(normalizeShortcut("+")).toBe("+");
  });

  it("matches canonical chords and shifted symbols", () => {
    expect(shortcutFromEvent({ key: "z", metaKey: true, shiftKey: true })).toBe("mod+shift+z");
    expect(shortcutFromEvent({ key: "?", shiftKey: true })).toBe("?");
    expect(shortcutFromEvent({ key: "+", shiftKey: true })).toBe("+");
    expect(shortcutFromEvent({ key: "ArrowRight", shiftKey: true })).toBe("shift+arrowright");
    const help = matchShortcut({ key: "?", shiftKey: true }, { scope: "global" });
    expect(help?.id).toBe("global.help");
    const redo = matchShortcut({ key: "z", ctrlKey: true, shiftKey: true }, { scope: "chart" });
    expect(redo?.id).toBe("edit.redo");
  });

  it("resolves macOS Option-rewritten keys from KeyboardEvent.code", () => {
    expect(shortcutFromEvent({ key: "\u00ac", code: "KeyL", altKey: true })).toBe("alt+l");
    expect(shortcutFromEvent({ key: "\u00a1", code: "Digit1", altKey: true })).toBe("alt+1");
    expect(matchShortcut({ key: "\u00ac", code: "KeyL", altKey: true }, { scope: "chart" })?.id).toBe(
      "drawing.lock",
    );
  });

  it("respects typing guards and scopes", () => {
    const lock = { key: "l", code: "KeyL", altKey: true };
    expect(matchShortcut(lock, { scope: "chart", typing: true })).toBeNull();
    expect(matchShortcut(lock, { scope: "chart" })?.id).toBe("drawing.lock");
    expect(matchShortcut({ key: "Enter" }, { scope: "chart" })?.id).toBe("a11y.announce");
    expect(matchShortcut({ key: "Enter" }, { scope: "dialog" })?.id).toBe("dialog.confirm");
    expect(matchShortcut({ key: "Enter" }, { scope: "global" })).toBeNull();
    expect(matchShortcut({ key: "k", metaKey: true }, { scope: "chart" })).toBeNull();
  });

  it("identifies typing targets without DOM globals", () => {
    expect(isTypingTarget({ tagName: "INPUT" })).toBe(true);
    expect(isTypingTarget({ tagName: "select" })).toBe(true);
    expect(isTypingTarget({ tagName: "TEXTAREA" })).toBe(true);
    expect(isTypingTarget({ tagName: "div", isContentEditable: true })).toBe(true);
    expect(isTypingTarget({ tagName: "div", getAttribute: () => "textbox" })).toBe(true);
    expect(isTypingTarget({ tagName: "BUTTON" })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });

  it("formats platform hints and groups them for help", () => {
    expect(formatShortcut("mod+shift+z", "mac")).toBe("\u21e7\u2318Z");
    expect(formatShortcut("mod+shift+z", "other")).toBe("Ctrl+Shift+Z");
    expect(formatShortcut("alt+arrowleft", "mac")).toBe("\u2325\u2190");
    expect(formatShortcut("shift+f10", "other")).toBe("Shift+F10");
    expect(shortcutHint("global.help")).toBe("?");
    const groups = groupShortcuts();
    expect(groups.map((group) => group.area)).toEqual([
      "global",
      "chart-navigation",
      "drawing",
      "studies",
      "workspace",
      "dialogs",
      "accessibility",
    ]);
    expect(groups.every((group) => group.items.length > 0)).toBe(true);
  });
});
