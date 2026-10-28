import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { CompletionContext } from "@codemirror/autocomplete";
import { pineCompletionSource } from "../editor/pine-completions";

function complete(doc: string, pos = doc.length, explicit = false) {
  const state = EditorState.create({ doc, selection: { anchor: pos } });
  return pineCompletionSource(new CompletionContext(state, pos, explicit));
}

describe("pine completions", () => {
  it("completes ta members", () => {
    const result = complete("ta.");
    expect(result?.from).toBe(3);
    expect(result?.options.some((option) => option.label === "sma")).toBe(true);
    expect(result?.options.some((option) => option.label === "ema")).toBe(true);
  });

  it("completes input members", () => {
    const result = complete("input.");
    expect(result?.options.some((option) => option.label === "int")).toBe(true);
    expect(result?.options.some((option) => option.label === "source")).toBe(true);
  });

  it("completes color constants", () => {
    const result = complete("color.");
    expect(result?.options.some((option) => option.label === "orange")).toBe(true);
  });

  it("includes document variables and snippets", () => {
    const doc = "length = 14\n";
    const result = complete(doc, doc.length, true);
    expect(result?.options.some((option) => option.label === "length")).toBe(true);
    expect(result?.options.some((option) => option.label === "indicator")).toBe(true);
  });
});
