import { describe, expect, it } from "vitest";
import {
  DEFAULT_SYMBOL,
  VELA_WORKSPACE_OPTIONS,
  buildVelaTheme,
  cssColorToHex,
} from "../config";

const dark = {
  background: "oklch(0.13 0.01 250)",
  foreground: "oklch(0.93 0.01 250)",
  muted: "oklch(0.22 0.01 250)",
  border: "oklch(0.28 0.01 250)",
  fontFamily: '"Inter", ui-sans-serif, system-ui, sans-serif',
};

const light = {
  background: "oklch(0.96 0.005 250)",
  foreground: "oklch(0.15 0.01 250)",
  muted: "oklch(0.94 0.005 250)",
  border: "oklch(0.82 0.005 250)",
  fontFamily: '"Inter", ui-sans-serif, system-ui, sans-serif',
};

describe("chart workspace wiring", () => {
  it("defaults to the local native provider and NSE:RELIANCE", () => {
    expect(DEFAULT_SYMBOL).toBe("NSE:RELIANCE");
    expect(Object.keys(VELA_WORKSPACE_OPTIONS.providers ?? {})).toEqual([
      "native",
      "upstox",
    ]);
  });
});

describe("chart theme mapping", () => {
  it("converts oklch tokens to hex for Vela", () => {
    expect(cssColorToHex("oklch(0.13 0.01 250)")).toBe("#05080b");
    expect(cssColorToHex("oklch(0.96 0.005 250)")).toBe("#eff2f5");
    expect(cssColorToHex("#fff")).toBe("#ffffff");
    expect(cssColorToHex("rgb(255 0 0)")).toBe("#ff0000");
  });

  it("maps the dark terminal theme", () => {
    const theme = buildVelaTheme("dark", dark);
    expect(theme).toMatchObject({
      background: "#05080b",
      textColor: "#e3e8ee",
      gridColor: "#171b1f",
      borderColor: "#25292e",
      upColor: "#089981",
      downColor: "#f23645",
      fontFamily: dark.fontFamily,
    });
  });

  it("maps the light terminal theme", () => {
    const theme = buildVelaTheme("light", light);
    expect(theme).toMatchObject({
      background: "#eff2f5",
      textColor: "#080c0f",
      gridColor: "#e9ebee",
      borderColor: "#c2c4c7",
      upColor: "#089981",
      downColor: "#f23645",
      fontFamily: light.fontFamily,
    });
  });
});
