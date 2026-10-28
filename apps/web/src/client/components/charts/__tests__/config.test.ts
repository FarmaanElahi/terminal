import { describe, expect, it } from "vitest";
import { DARK_THEME } from "@luxalgo/vela";
import { DEFAULT_SYMBOL, VELA_WORKSPACE_OPTIONS } from "../config";

describe("chart workspace wiring", () => {
  it("defaults to the native provider and NSE:RELIANCE", () => {
    expect(DEFAULT_SYMBOL).toBe("NSE:RELIANCE");
    expect(Object.keys(VELA_WORKSPACE_OPTIONS.providers ?? {})).toEqual([
      "native",
      "upstox",
    ]);
  });

  it("keeps one fixed Vela dark theme instead of reading app CSS tokens", () => {
    expect(VELA_WORKSPACE_OPTIONS.theme).toMatchObject({
      background: DARK_THEME.background,
      textColor: DARK_THEME.textColor,
      gridColor: DARK_THEME.gridColor,
      borderColor: DARK_THEME.borderColor,
    });
  });
});
