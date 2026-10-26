import { expect, test } from "@playwright/test";
import type { ChartHarness } from "./harness.js";
import { expectNoConsoleErrors, openChart } from "./harness.js";

type SymbolSearchWindow = Window & {
  __chart: ChartHarness;
  __openSymbolSearch?: (seed?: string) => void;
};

test("auto-opens from the first printable key, filters, and closes cleanly", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.stack ?? error.message}`));

  await openChart(page);

  // Typing in an existing form/dialog keeps its native behavior.
  await page.locator("#help-btn").click();
  await expect(page.locator("#help-modal")).toBeVisible();
  await page.locator("#shortcut-search").fill("x");
  await expect(page.locator("#symbol-search")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.locator("#help-modal")).toBeHidden();

  await page.locator("#chart-host").focus();
  await page.keyboard.press("t");

  const search = page.locator("#symbol-search");
  const input = page.locator("#symbol-search-input");
  await expect(search).toBeVisible();
  await expect(input).toHaveValue("t");
  expect(await page.evaluate(() => (window as unknown as { __chart: { tool: string } }).__chart.tool)).toBe("cursor");

  // Only populated categories render; the demo catalog has stocks, ETFs, and crypto.
  await expect(page.getByRole("button", { name: "All", exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Stocks", exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "ETFs", exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Crypto", exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Futures", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Forex", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Commodities", exact: true })).toHaveCount(0);

  await input.fill("");
  await page.getByRole("button", { name: "Crypto", exact: true }).click();
  await expect(page.locator(".symbol-search__ticker")).toHaveText(["BTCUSD", "ETHUSD"]);

  await input.fill("zzzz");
  await expect(page.locator(".symbol-search__row")).toHaveCount(0);
  await expect(page.locator(".symbol-search__empty-title")).toContainText("No matches");

  await page.getByRole("button", { name: "Clear filters", exact: true }).click();
  await expect(page.getByRole("button", { name: "All", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".symbol-search__row")).toHaveCount(8);

  await page.keyboard.press("Escape");
  await expect(search).toBeHidden();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe("chart-host");
  await expectNoConsoleErrors(errors);
});

test("supports Tab trapping, arrow selection, Enter, and chart symbol switching", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.stack ?? error.message}`));

  await openChart(page);
  await page.locator("#chart-host").focus();
  await page.keyboard.press("b");

  const search = page.locator("#symbol-search");
  const input = page.locator("#symbol-search-input");
  await expect(search).toBeVisible();
  await expect(input).toHaveValue("b");

  // Focus is trapped: Shift+Tab from the first stop wraps to the last chip;
  // Tab from the last stop wraps back to the search field.
  await page.keyboard.press("Shift+Tab");
  expect(await page.evaluate(() => document.activeElement?.getAttribute("data-category"))).toBe("crypto");
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.id)).toBe("symbol-search-input");

  const firstTicker = await page.locator(".symbol-search__row.is-active .symbol-search__ticker").textContent();
  await page.keyboard.press("ArrowDown");
  const secondTicker = await page.locator(".symbol-search__row.is-active .symbol-search__ticker").textContent();
  expect(secondTicker).not.toBe(firstTicker);
  expect(secondTicker).toBeTruthy();

  await page.keyboard.press("Enter");
  await expect(search).toBeHidden();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as SymbolSearchWindow).__chart.getState().symbol,
      ),
    )
    .toBe(secondTicker);
  await expect(page.locator("#symbol-select")).toHaveValue(secondTicker!);
  await expect(page.locator("#symbol-select option", { hasText: secondTicker! })).toHaveCount(1);
  await expectNoConsoleErrors(errors);
});

test("uses theme tokens in every app theme", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.stack ?? error.message}`));

  await openChart(page);
  const search = page.locator("#symbol-search");
  const card = page.locator(".symbol-search__card");
  const colors: string[] = [];
  const themes = ["dark", "light", "high-contrast", "colorblind"] as const;

  for (let index = 0; index < themes.length; index += 1) {
    if (index > 0) await page.locator("#theme-btn").click();
    await expect(page.locator(".app")).toHaveAttribute("data-theme", themes[index]);
    await page.evaluate(() => {
      (window as unknown as SymbolSearchWindow).__openSymbolSearch?.("btc");
    });
    await expect(search).toBeVisible();
    colors.push(
      await card.evaluate((element) => {
        const style = getComputedStyle(element);
        return `${style.backgroundColor}|${style.color}|${style.borderColor}`;
      }),
    );
    await page.keyboard.press("Escape");
    await expect(search).toBeHidden();
  }

  expect(new Set(colors).size).toBe(themes.length);
  await expectNoConsoleErrors(errors);
});
