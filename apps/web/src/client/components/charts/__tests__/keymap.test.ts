import { describe, expect, it, vi } from "vitest";
import type { VelaWorkspace } from "@luxalgo/vela/workspace";
import { normalizeChordFromEvent, registerTerminalKeybindings } from "../keymap.js";

const base = {
  key: "",
  code: "",
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
};

describe("normalizeChordFromEvent", () => {
  const platform = typeof navigator !== "undefined" ? navigator.platform ?? "" : "";
  const mac = /mac|iphone|ipad/i.test(platform);

  it("ignores modifier-only presses", () => {
    expect(normalizeChordFromEvent({ ...base, key: "Shift", shiftKey: true })).toBeNull();
  });

  it("maps named keys to Vela aliases", () => {
    expect(normalizeChordFromEvent({ ...base, key: "ArrowUp", altKey: true })).toBe("alt+up");
    expect(normalizeChordFromEvent({ ...base, key: " ", altKey: true })).toBe("alt+space");
    expect(normalizeChordFromEvent({ ...base, key: "+", altKey: true })).toBe("alt+plus");
  });

  it("uses the physical code for letters and digits", () => {
    expect(normalizeChordFromEvent({ ...base, key: "K", code: "KeyK", shiftKey: true })).toBe(
      "shift+k",
    );
    expect(normalizeChordFromEvent({ ...base, key: "1", code: "Digit1", altKey: true })).toBe(
      "alt+1",
    );
  });

  it("turns the platform primary modifier into mod", () => {
    const primary = mac ? { metaKey: true } : { ctrlKey: true };
    expect(normalizeChordFromEvent({ ...base, ...primary, key: "K", code: "KeyK" })).toBe("mod+k");
  });

  it("binds Option+J to the horizontal ray tool", () => {
    const setTool = vi.fn();
    const registrations: Array<{
      id: string;
      keys: string | string[];
      run: () => void;
    }> = [];
    const fakeWorkspace = {
      keymap: {
        register: (descriptor: { id: string; keys: string | string[]; run: () => void }) => {
          registrations.push(descriptor);
          return () => undefined;
        },
      },
      active: {
        timeframe: "D",
        chart: { drawings: { setTool } },
      },
      getState: () => ({ timeframeFavorites: [] }),
    } as unknown as VelaWorkspace;

    registerTerminalKeybindings(fakeWorkspace);
    const binding = registrations.find((entry) => entry.id === "drawings.hray");
    expect(binding?.keys).toBe("alt+j");
    binding?.run();
    expect(setTool).toHaveBeenCalledWith("hray");
  });
});
