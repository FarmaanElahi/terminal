import { describe, expect, it } from "vitest";
import { sidePanels } from "@luxalgo/vela";
import { registerScreenerPanel } from "../register";

describe("Screener side panel registration", () => {
  it("registers the dashboard screener as a resizable side panel", () => {
    registerScreenerPanel();
    const panel = sidePanels().find((entry) => entry.id === "screener");
    expect(panel?.title).toBe("Screener");
    expect(panel?.resizable).toBe(true);
    expect(panel?.maximizable).toBe(true);
    expect(panel?.width).toBe(480);
    expect(panel?.minWidth).toBe(320);
  });
});
