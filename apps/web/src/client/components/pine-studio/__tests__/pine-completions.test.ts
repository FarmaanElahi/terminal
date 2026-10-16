import { describe, it, expect } from "vitest";
import {
  pineCompletions,
  pineCompletionSource,
  pineAutocomplete,
} from "../pine-completions.js";
import type { CompletionContext } from "@codemirror/autocomplete";

describe("pine-completions", () => {
  it("contains essential Pine Script v5/v6 built-ins and keywords", () => {
    const labels = new Set(pineCompletions.map((c) => c.label));

    // Core declarations
    expect(labels.has("//@version=6")).toBe(true);
    expect(labels.has("indicator")).toBe(true);
    expect(labels.has("strategy")).toBe(true);
    expect(labels.has("plot")).toBe(true);

    // ta.* namespace
    expect(labels.has("ta.sma")).toBe(true);
    expect(labels.has("ta.ema")).toBe(true);
    expect(labels.has("ta.rsi")).toBe(true);
    expect(labels.has("ta.macd")).toBe(true);
    expect(labels.has("ta.crossover")).toBe(true);

    // input.* namespace
    expect(labels.has("input")).toBe(true);
    expect(labels.has("input.int")).toBe(true);
    expect(labels.has("input.float")).toBe(true);

    // strategy.* namespace
    expect(labels.has("strategy.entry")).toBe(true);
    expect(labels.has("strategy.exit")).toBe(true);
    expect(labels.has("strategy.position_size")).toBe(true);

    // Built-in variables
    expect(labels.has("close")).toBe(true);
    expect(labels.has("open")).toBe(true);
    expect(labels.has("high")).toBe(true);
    expect(labels.has("low")).toBe(true);
    expect(labels.has("volume")).toBe(true);
    expect(labels.has("bar_index")).toBe(true);

    // Keywords
    expect(labels.has("if")).toBe(true);
    expect(labels.has("else")).toBe(true);
    expect(labels.has("var")).toBe(true);
  });

  it("filters completions for matching prefix", () => {
    const mockContext = {
      matchBefore: () => ({ from: 0, to: 3, text: "sma" }),
      explicit: false,
    } as unknown as CompletionContext;

    const result = pineCompletionSource(mockContext);
    expect(result).not.toBeNull();
    expect(result?.from).toBe(0);
    expect(result?.options.some((o) => o.label === "ta.sma")).toBe(true);
  });

  it("handles dotted namespace prefixes like ta.", () => {
    const mockContext = {
      matchBefore: () => ({ from: 0, to: 3, text: "ta." }),
      explicit: false,
    } as unknown as CompletionContext;

    const result = pineCompletionSource(mockContext);
    expect(result).not.toBeNull();
    const taLabels = result?.options.map((o) => o.label) ?? [];
    expect(taLabels).toContain("ta.sma");
    expect(taLabels).toContain("ta.rsi");
    expect(taLabels.every((l) => l.startsWith("ta."))).toBe(true);
  });

  it("returns null when no completions match query", () => {
    const mockContext = {
      matchBefore: () => ({ from: 0, to: 10, text: "nonexistentquery" }),
      explicit: false,
    } as unknown as CompletionContext;

    const result = pineCompletionSource(mockContext);
    expect(result).toBeNull();
  });

  it("returns null when cursor is at empty word and not explicit", () => {
    const mockContext = {
      matchBefore: () => ({ from: 5, to: 5, text: "" }),
      explicit: false,
    } as unknown as CompletionContext;

    const result = pineCompletionSource(mockContext);
    expect(result).toBeNull();
  });

  it("creates a valid CodeMirror extension", () => {
    const ext = pineAutocomplete();
    expect(ext).toBeDefined();
  });
});
