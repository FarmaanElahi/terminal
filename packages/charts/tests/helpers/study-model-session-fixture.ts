import { readFileSync } from "node:fs";

import type { Bar } from "../../src/core/types.js";
import type { PreparedScript } from "../../src/core/script-engine.js";
import type { StudyOutputDraft, StudyRun } from "../../src/core/study-model/types.js";

export function mixedRunFixture(): StudyRun {
  return JSON.parse(
    readFileSync(new URL("../fixtures/study-model/mixed-run.json", import.meta.url), "utf8"),
  ) as StudyRun;
}

export function mixedDraftFixture(): StudyOutputDraft {
  const draft = structuredClone(mixedRunFixture().output) as unknown as Record<string, unknown>;
  delete draft["instanceId"];
  delete draft["revision"];
  const barSpace = draft["barSpace"] as Record<string, unknown>;
  delete barSpace["startIndex"];
  delete barSpace["endIndex"];
  delete barSpace["chartBarCount"];
  return draft as unknown as StudyOutputDraft;
}

export function mixedBars(): Bar[] {
  const run = mixedRunFixture();
  const { startTime, intervalMs } = run.output.barSpace;
  return Array.from({ length: 4 }, (_, index) => ({
    t: startTime + index * intervalMs,
    o: 100 + index,
    h: 102 + index,
    l: 99 + index,
    c: 101 + index,
    v: 1_000 + index,
  }));
}

export const fakePrepared: PreparedScript = {
  language: "fake",
  reference: { engine: "fake", scriptId: "fake-session" },
  inputs: [],
  meta: { title: "Fake session", shorttitle: "FAKE", overlay: false },
  reactsToViewport: true,
  token: { serializable: true },
  study: {
    id: "fake-session",
    name: "Fake session",
    shortName: "FAKE",
    category: "custom",
    inputs: [],
    plots: [],
    pane: "main",
    scale: "price",
    warmup: 0,
  },
};

export const fakeMarket = {
  symbol: "NVDA",
  timeframe: "1D" as const,
  symbolInfo: {
    symbol: "NVDA",
    name: "NVIDIA",
    exchange: "NASDAQ",
    currency: "USD",
    type: "equity" as const,
  },
};
