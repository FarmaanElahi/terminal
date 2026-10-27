import { expect, test } from "@playwright/test";
import type { ChartHarness } from "./harness.js";
import { expectNoConsoleErrors, openChart } from "./harness.js";

type IntervalWindow = Window & {
  __chart: ChartHarness;
  __openTimeframePalette?: (seed?: string) => void;
};

async function expectTimeframe(page: import("@playwright/test").Page, timeframe: string) {
  await expect
    .poll(() => page.evaluate(() => (window as unknown as IntervalWindow).__chart.getState().timeframe))
    .toBe(timeframe);
}

test("digits open the interval palette while letters still open symbol search", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(`console: ${message.text()}`); });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.stack ?? error.message}`));

  await openChart(page);
  const palette = page.locator("#timeframe-palette");
  const input = page.locator("#timeframe-palette-input");

  await page.locator("#chart-host").focus();
  await page.keyboard.press("1");
  await expect(palette).toBeVisible();
  await expect(page.locator("#symbol-search")).toBeHidden();
  await expect(input).toHaveValue("1");
  await expect(page.locator(".timeframe-palette__hint")).toHaveText("1 minute");

  await page.keyboard.press("5");
  await expect(input).toHaveValue("15");
  await expect(page.locator(".timeframe-palette__hint")).toHaveText("15 minutes");
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  await expectTimeframe(page, "15m");

  await page.locator("#chart-host").focus();
  await page.keyboard.press("n");
  await expect(page.locator("#symbol-search")).toBeVisible();
  await expect(page.locator("#symbol-search-input")).toHaveValue("n");
  await page.keyboard.press("Escape");

  await page.locator("#help-btn").click();
  await expect(page.locator("#help-modal")).toBeVisible();
  await page.locator("#shortcut-search").focus();
  await page.keyboard.press("1");
  await expect(palette).toBeHidden();
  await page.keyboard.press("Escape");

  await expectNoConsoleErrors(errors);
});

test("applies seconds, hours, and calendar months through the feed validator", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(`console: ${message.text()}`); });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.stack ?? error.message}`));

  await openChart(page);
  const palette = page.locator("#timeframe-palette");
  const input = page.locator("#timeframe-palette-input");

  await page.locator("#chart-host").focus();
  await page.keyboard.press("1");
  await page.keyboard.press("s");
  await expect(page.locator(".timeframe-palette__hint")).toHaveText("1 second");
  await page.keyboard.press("Enter");
  await expectTimeframe(page, "1s");

  await page.locator("#chart-host").focus();
  await page.keyboard.press("1");
  await page.keyboard.press("m");
  await page.keyboard.press("o");
  await expect(input).toHaveValue("1mo");
  await expect(page.locator(".timeframe-palette__hint")).toHaveText("1 month");
  await page.keyboard.press("Enter");
  await expectTimeframe(page, "1M");

  await page.locator("#chart-host").focus();
  await page.keyboard.press("1");
  await input.fill("1M");
  await expect(page.locator(".timeframe-palette__hint")).toHaveText("1 minute · use 1mo for month");
  await page.keyboard.press("Escape");

  await page.locator("#chart-host").focus();
  await page.keyboard.press("1");
  await page.keyboard.press("x");
  await expect(page.locator(".timeframe-palette__hint")).toContainText("Enter an interval");
  await page.keyboard.press("Enter");
  await expect(palette).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe("chart-host");

  await expectNoConsoleErrors(errors);
});
