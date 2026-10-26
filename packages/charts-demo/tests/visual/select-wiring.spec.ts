import { expect, test } from "@playwright/test";
import { expectNoConsoleErrors, openChart } from "./harness.js";
import type { ChartHarness } from "./harness.js";

test("chart-type select wires to the public chart state", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => {
    errors.push(`pageerror: ${error.stack ?? error.message}`);
  });

  await openChart(page);
  await page.locator("#chart-type-select").selectOption("line");

  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __chart: ChartHarness }).__chart.getState().chartType,
      ),
    )
    .toBe("line");
  await expect(page.locator("#chart-type-select")).toHaveValue("line");
  await expectNoConsoleErrors(errors);
});
