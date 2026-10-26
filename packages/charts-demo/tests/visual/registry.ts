import type { Page } from "@playwright/test";
import { applyTheme, waitForPaint, type ChartHarness } from "./harness.js";

export type SmokeScenarioId =
  | "initial-dark"
  | "initial-light"
  | "chart-type-switch"
  | "study-overlay"
  | "drawing";

export interface SmokeScenario {
  id: SmokeScenarioId;
  theme: "dark" | "light";
  description: string;
  apply: (page: Page) => Promise<void>;
}

async function noop(): Promise<void> {}

export const SMOKE_SCENARIOS: readonly SmokeScenario[] = [
  {
    id: "initial-dark",
    theme: "dark",
    description: "Default 2k-bar chart, dark theme, no interaction.",
    apply: noop,
  },
  {
    id: "initial-light",
    theme: "light",
    description: "Same chart and viewport with the light canvas and app theme.",
    apply: async (page) => {
      await applyTheme(page, "light");
    },
  },
  {
    id: "chart-type-switch",
    theme: "dark",
    description: "Switch the default candle chart to line through the public chart API.",
    apply: async (page) => {
      await page.evaluate(() => {
        const chart = (window as unknown as { __chart: ChartHarness }).__chart;
        chart.setChartType("line");
      });
      await page.waitForFunction(
        () => (window as unknown as { __chart: ChartHarness }).__chart.getState().chartType === "line",
      );
      await waitForPaint(page);
    },
  },
  {
    id: "study-overlay",
    theme: "dark",
    description: "Add a 20-period SMA overlay through the public chart API.",
    apply: async (page) => {
      await page.evaluate(() => {
        const chart = (window as unknown as { __chart: ChartHarness }).__chart;
        chart.addStudy("sma", { length: 20 });
      });
      await page.waitForFunction(
        () => (window as unknown as { __chart: ChartHarness }).__chart.getStudyEvaluations().length >= 2,
      );
      await waitForPaint(page);
    },
  },
  {
    id: "drawing",
    theme: "dark",
    description: "Create and select a trendline through the public drawing API.",
    apply: async (page) => {
      await page.evaluate(() => {
        const chart = (window as unknown as { __chart: ChartHarness }).__chart;
        const bars = chart.getBars();
        const first = bars[bars.length - 180];
        const last = bars[bars.length - 60];
        if (!first || !last) throw new Error("Drawing scenario requires at least 180 bars");
        const id = chart.addDrawing({
          id: "smoke-trendline",
          type: "trendline",
          points: [
            { t: first.t, price: first.c },
            { t: last.t, price: last.c },
          ],
          color: null,
          width: 1.5,
        });
        chart.selectDrawing(id);
      });
      await page.waitForFunction(
        () => (window as unknown as { __chart: ChartHarness }).__chart.getDrawings().length === 1,
      );
      await waitForPaint(page);
    },
  },
] as const;

export function scenarioById(id: SmokeScenarioId): SmokeScenario {
  const scenario = SMOKE_SCENARIOS.find((candidate) => candidate.id === id);
  if (!scenario) throw new Error(`Unknown smoke scenario: ${id}`);
  return scenario;
}
