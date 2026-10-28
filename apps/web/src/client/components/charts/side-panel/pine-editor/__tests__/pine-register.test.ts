import { describe, expect, it } from "vitest";
import { sidePanels } from "@luxalgo/vela";
import { registerPineEditorPanel } from "../register";

describe("Pine Editor registration", () => {
  it("registers a resizable, maximizable side panel", () => {
    registerPineEditorPanel();
    const panel = sidePanels().find((entry) => entry.id === "pine-editor");
    expect(panel?.title).toBe("Pine Editor");
    expect(panel?.resizable).toBe(true);
    expect(panel?.maximizable).toBe(true);
    expect(panel?.width).toBe(520);
  });
});
