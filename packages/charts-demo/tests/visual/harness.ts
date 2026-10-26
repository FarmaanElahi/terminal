import { expect, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { AtlasChartState, Bar, Drawing } from "../../../charts/src/index.js";
import { sha256 } from "./manifest.js";

export const SMOKE_VIEWPORT = { width: 1440, height: 960 } as const;
export const SMOKE_DPR = 1;
export const SMOKE_LOCALE = "en-US";
export const SMOKE_TIMEZONE = "UTC";
export const SMOKE_REDUCED_MOTION = "reduce" as const;
export const SMOKE_CLOCK = "2026-10-24T14:30:00.000Z";
export const SMOKE_FIXTURE = "bars-2000-nvda";
export const REQUIRED_TEST_FONT = "Avenir Next";

export const PACKAGE_ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const CHART_HTML = path.join(PACKAGE_ROOT, "dist/atlas-chart.html");
export const CHART_URL = pathToFileURL(CHART_HTML).href;

export interface ChartHarness {
  whenReady(): Promise<void>;
  getState(): AtlasChartState;
  getBars(): readonly Bar[];
  getDrawings(): readonly Drawing[];
  getStudyEvaluations(): readonly unknown[];
  setTheme(theme: string): void;
  setChartType(chartType: string): void;
  addStudy(type: string, inputs?: Record<string, string | number | boolean | null>): string;
  addDrawing(drawing: Drawing): string;
  selectDrawing(id: string | null): void;
}

export async function openChart(page: Page): Promise<void> {
  await page.addInitScript(() => {
    try {
      localStorage.clear();
    } catch {
      // Storage can be unavailable in a sandboxed context; the smoke page does
      // not require persistence.
    }
  });
  await page.clock.setFixedTime(new Date(SMOKE_CLOCK));
  await page.goto(CHART_URL, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => (window as unknown as { __chart: ChartHarness }).__chart.whenReady());
  await waitForPaint(page);
}

/** Wait for two animation frames after the caller's state change. */
export async function waitForPaint(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
  });
}

/**
 * Capture until two consecutive frames are byte-identical. This absorbs a
 * scheduled chart frame that is one rAF behind the setup action without adding
 * a fixed timeout.
 */
export async function waitForStableHost(page: Page, host: Locator): Promise<void> {
  let previous = await host.screenshot({ animations: "disabled", caret: "hide" });
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await waitForPaint(page);
    const next = await host.screenshot({ animations: "disabled", caret: "hide" });
    if (next.equals(previous)) return;
    previous = next;
  }
  throw new Error("Chart host did not stabilize within 4 animation frames");
}

export async function applyTheme(page: Page, theme: "dark" | "light"): Promise<void> {
  await page.evaluate((nextTheme) => {
    const chart = (window as unknown as { __chart: ChartHarness }).__chart;
    const app = document.querySelector(".app");
    if (app instanceof HTMLElement) app.dataset.theme = nextTheme;
    document.documentElement.style.colorScheme = nextTheme === "light" ? "light" : "dark";
    chart.setTheme(nextTheme);
  }, theme);
  await page.waitForFunction(
    (nextTheme) => (window as unknown as { __chart: ChartHarness }).__chart.getState().theme === nextTheme,
    theme,
  );
  await waitForPaint(page);
}

export async function readFontProbe(page: Page): Promise<{ stack: string; available: Record<string, boolean> }> {
  const probe = await page.evaluate(() => {
    const families = [
      "Avenir Next",
      "Avenir",
      "Helvetica Neue",
      "Helvetica",
      "Arial",
      "Liberation Sans",
      "sans-serif",
    ];
    const available: Record<string, boolean> = {};
    for (const family of families) {
      available[family] = document.fonts.check(`12px "${family}"`);
    }
    return {
      stack: getComputedStyle(document.body).fontFamily,
      available,
    };
  });
  return probe;
}

/**
 * T12.0 requires the host test font. A missing family fails before pixel
 * comparison; Linux CI is expected to fail until T12.1 ships the OFL font.
 */
export function assertRequiredTestFont(probe: { stack: string; available: Record<string, boolean> }): void {
  expect(
    probe.available[REQUIRED_TEST_FONT],
    `Required test font "${REQUIRED_TEST_FONT}" is not available; see tests/visual/README.md`,
  ).toBe(true);
  expect(probe.stack, `Resolved body font stack does not contain "${REQUIRED_TEST_FONT}"`).toContain(REQUIRED_TEST_FONT);
}

export function readBuildSha(): string {
  return sha256(readFileSync(CHART_HTML));
}

export async function expectNoConsoleErrors(errors: readonly string[]): Promise<void> {
  expect(errors, `console/page errors:\n${errors.join("\n")}`).toEqual([]);
}
