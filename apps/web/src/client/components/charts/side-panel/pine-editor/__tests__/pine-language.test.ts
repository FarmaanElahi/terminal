import { describe, expect, it } from "vitest";
import { StringStream } from "@codemirror/language";
import { pineParser } from "../editor/pine-language";

function tokenize(line: string): Array<string | null> {
  const state = pineParser.startState?.(4) as any;
  const stream = new StringStream(line, 4, 4);
  const tokens: Array<string | null> = [];
  while (!stream.eol()) {
    const style = pineParser.token(stream, state);
    if (style) tokens.push(style);
  }
  return tokens;
}

describe("pine language", () => {
  it("styles comments, strings, numbers and keywords", () => {
    expect(tokenize("// hello")).toContain("comment");
    expect(tokenize('indicator("EMA", overlay=true)')).toContain("keyword");
    expect(tokenize('indicator("EMA", overlay=true)')).toContain("string");
    expect(tokenize("length = 14")).toContain("number");
    expect(tokenize("length = 14")).toContain("variableName");
  });

  it("styles namespaces and called functions", () => {
    expect(tokenize("ta.ema(close, 20)")).toContain("namespace");
    expect(tokenize("plot(ta.ema(close, 20))")).toContain("function(variableName)");
  });

  it("opens a block after if and dedents else", () => {
    const state = pineParser.startState?.(4) as any;
    const stream = new StringStream("if close > open", 4, 4);
    while (!stream.eol()) pineParser.token(stream, state);
    expect(pineParser.indent?.(state, "plot(close)", {} as any)).toBe(4);
    expect(pineParser.indent?.(state, "else", {} as any)).toBe(0);
  });
});
