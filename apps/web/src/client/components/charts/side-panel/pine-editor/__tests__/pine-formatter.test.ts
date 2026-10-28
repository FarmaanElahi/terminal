import { describe, expect, it } from "vitest";
import { formatPineSource } from "../editor/pine-formatter";

describe("pine formatter", () => {
  it("normalizes indentation and dedents while preserving structure", () => {
    const input = `indicator("X")
if close > open
  plot(close)
else
  plot(open)
`;
    expect(formatPineSource(input)).toBe(`indicator("X")
if close > open
    plot(close)
else
    plot(open)
`);
  });

  it("preserves strings, comments and function bodies", () => {
    const input = `//@version=6
indicator("My script", overlay=true)   
f(x) =>
    x + 1   
plot(f(close))
`;
    expect(formatPineSource(input)).toBe(`//@version=6
indicator("My script", overlay=true)
f(x) =>
    x + 1
plot(f(close))
`);
  });

  it("converts tabs and collapses blank lines", () => {
    const input = "indicator(\"X\")\n\n\n\n\tplot(close)\n";
    expect(formatPineSource(input)).toBe(`indicator("X")

    plot(close)
`);
  });
});
