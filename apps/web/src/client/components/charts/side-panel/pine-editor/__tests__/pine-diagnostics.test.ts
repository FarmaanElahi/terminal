import { describe, expect, it } from "vitest";
import {
  declarationTitle,
  lintPineSource,
  parsePineErrorPosition,
  versionOf,
} from "../editor/pine-diagnostics";

describe("pine diagnostics", () => {
  it("reads the version and declaration title", () => {
    const source = `//@version=6
indicator("EMA Cross", overlay=true)
plot(close)
`;
    expect(versionOf(source)).toBe(6);
    expect(declarationTitle(source)).toBe("EMA Cross");
  });

  it("flags a missing declaration", () => {
    const diagnostics = lintPineSource(`//@version=6\nplot(close)\n`);
    expect(diagnostics.some((item) => item.message.includes("must declare"))).toBe(true);
  });

  it("accepts a valid indicator", () => {
    const diagnostics = lintPineSource(`//@version=6\nindicator("X", overlay=true)\nplot(close)\n`);
    expect(diagnostics.filter((item) => item.severity === "error")).toHaveLength(0);
  });

  it("parses PineTS error positions", () => {
    expect(parsePineErrorPosition("Unexpected token at 3:14")).toEqual({ line: 3, column: 14 });
    expect(parsePineErrorPosition("Error on line 7, column 4")).toEqual({ line: 7, column: 4 });
    expect(parsePineErrorPosition("line 9")).toEqual({ line: 9, column: undefined });
  });
});
