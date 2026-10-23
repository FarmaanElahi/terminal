import type { AlertCreateInput, AlertDefinition, AlertEvent } from "../src/index.js";
import type { AlertBar, AlertDataSource } from "../src/local/index.js";

export function priceAlert(overrides: Partial<AlertCreateInput> = {}): AlertCreateInput {
  return {
    name: "Cross 100.5",
    symbol: "NVDA",
    alertType: "price",
    display: "priceLine",
    lhs: { kind: "price" },
    rhs: { kind: "constant", value: 100.5 },
    operator: "crossesAbove",
    trigger: "once",
    ...overrides,
  };
}

export function plotAlert(overrides: Partial<AlertCreateInput> = {}): AlertCreateInput {
  return {
    name: "EMA cross",
    symbol: "NVDA",
    timeframe: "1D",
    alertType: "plot",
    display: "marker",
    lhs: {
      kind: "studyPlot",
      studyType: "ema",
      studyName: "EMA",
      plotId: "ema",
      inputs: { length: 20, source: "close" },
      inputsHash: "hash-20",
    },
    rhs: { kind: "constant", value: 100.5 },
    operator: "crossesAbove",
    trigger: "once",
    ...overrides,
  };
}

export class MutableFeed implements AlertDataSource {
  readonly bars = new Map<string, AlertBar[]>();
  loads = 0;

  set(symbol: string, timeframe: string, bars: AlertBar[]): void {
    this.bars.set(`${symbol}|${timeframe}`, bars.map((bar) => ({ ...bar })));
  }

  append(symbol: string, timeframe: string, bar: AlertBar): void {
    const key = `${symbol}|${timeframe}`;
    this.bars.set(key, [...(this.bars.get(key) ?? []), { ...bar }]);
  }

  async load(symbol: string, timeframe: string): Promise<readonly AlertBar[]> {
    this.loads += 1;
    return (this.bars.get(`${symbol}|${timeframe}`) ?? []).map((bar) => ({ ...bar }));
  }
}

export function bar(t: number, c: number, closed = false): AlertBar {
  return { t, o: c, h: c + 0.2, l: c - 0.2, c, v: 1000, closed };
}

export function eventKeys(events: readonly AlertEvent[]): string[] {
  return events.map((event) => event.id);
}

export function definitionNames(definitions: readonly AlertDefinition[]): string[] {
  return definitions.map((definition) => definition.name);
}
