import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const executablePath = [process.env.CHROMIUM_PATH, chromium.executablePath()].find(
  (candidate) => candidate && existsSync(candidate)
);
if (!executablePath) {
  throw new Error(
    "No Chromium executable found. Run `npx playwright-core install chromium` or set CHROMIUM_PATH to a Chromium binary."
  );
}

const root = fileURLToPath(new URL("../", import.meta.url));
const htmlPath = path.join(root, "dist/atlas-chart.html");
if (!existsSync(htmlPath)) {
  throw new Error("dist/atlas-chart.html is missing. Run `pnpm run demo:build` first.");
}
const url = pathToFileURL(htmlPath).href;

const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 });
const consoleErrors = [];
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text());
});
page.on("pageerror", (error) => consoleErrors.push(error.stack ?? error.message));

await page.goto(url, { waitUntil: "networkidle" });
await page.waitForTimeout(250);

const state = async () =>
  page.evaluate(() => {
    const chart = window.__chart;
    return {
      symbol: chart.symbol,
      timeframe: chart.timeframe,
      chartType: chart.chartType,
      bars: chart.store.length,
      paintBars: chart.paintBars.length,
      displayBars: chart.preparedSeries.bars.length,
      barAligned: chart.preparedSeries.barAligned,
      studies: chart.studies,
      scaleMode: chart.scaleMode,
      drawings: chart.drawings.map((drawing) => drawing.type),
      firstBar: chart.timeScale.firstBar,
      barSpacing: chart.timeScale.barSpacing,
      theme: chart.themeName,
      frameMs: chart.stats.frameMs,
      legend: document.querySelector("#lg-c")?.textContent,
      legendType: document.querySelector("#legend-type")?.textContent,
      status: document.querySelector("#status-bars")?.textContent,
    };
  });

const report = { initial: await state(), errors: consoleErrors };
await page.screenshot({ path: path.join(root, "dist/shot-initial.png"), fullPage: false });

const chartBox = await page.locator("#chart-host").boundingBox();
const centerX = chartBox.x + chartBox.width * 0.55;
const centerY = chartBox.y + chartBox.height * 0.4;

// Pan.
await page.mouse.move(centerX, centerY);
await page.mouse.down();
await page.mouse.move(centerX + 140, centerY, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(80);
report.afterPan = await state();

// Wheel zoom around a point.
await page.mouse.move(centerX, centerY);
await page.mouse.wheel(0, -360);
await page.waitForTimeout(80);
report.afterZoom = await state();

// Crosshair hover.
await page.mouse.move(centerX - 40, centerY - 20);
await page.waitForTimeout(80);
report.hover = await page.evaluate(() => ({
  hover: window.__chart.hover,
  legend: document.querySelector("#legend").innerText,
}));

// Create a trend line.
await page.locator('[data-tool="trendline"]').click();
await page.mouse.click(chartBox.x + chartBox.width * 0.32, chartBox.y + chartBox.height * 0.62);
await page.mouse.move(chartBox.x + chartBox.width * 0.66, chartBox.y + chartBox.height * 0.32);
await page.waitForTimeout(50);
await page.mouse.click(chartBox.x + chartBox.width * 0.66, chartBox.y + chartBox.height * 0.32);
await page.waitForTimeout(100);
report.afterDrawing = await state();
await page.screenshot({ path: path.join(root, "dist/shot-drawing.png"), fullPage: false });

// Undo and redo.
await page.keyboard.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
await page.waitForTimeout(80);
report.afterUndo = await state();
await page.keyboard.press(process.platform === "darwin" ? "Meta+Shift+z" : "Control+Shift+z");
await page.waitForTimeout(80);
report.afterRedo = await state();

// Indicators popover + Bollinger Bands.
await page.locator("#indicators-btn").click();
await page.waitForTimeout(80);
await page.locator('[data-study="bb"]').check({ force: true });
await page.waitForTimeout(150);
await page.screenshot({ path: path.join(root, "dist/shot-popover.png"), fullPage: false });
await page.locator("#close-indicators").click();
await page.waitForTimeout(120);
report.afterBB = await state();
await page.screenshot({ path: path.join(root, "dist/shot-bb.png"), fullPage: false });

// Chart type wave: every implemented painter should render without errors and
// keep the legend label in sync. Heikin Ashi also exercises the transform path.
report.chartTypes = [];
for (const chartType of ["candle-volume", "hollow", "ohlc", "hlc", "classic-hlc", "high-low", "line", "line-markers", "step", "area", "hlc-area", "columns", "baseline", "renko", "line-break", "kagi", "point-figure", "heikin-ashi"]) {
  await page.locator("#chart-type-select").selectOption(chartType);
  await page.waitForTimeout(90);
  report.chartTypes.push({ chartType, state: await state() });
}
await page.screenshot({ path: path.join(root, "dist/shot-heikin-ashi.png"), fullPage: false });

// Per-type options: a larger brick size must reduce the Renko display length.
await page.locator("#chart-type-select").selectOption("renko");
await page.waitForTimeout(90);
const defaultRenko = await state();
await page.evaluate(() => window.__chart.setChartTypeOptions({ renkoBrickSize: 2 }));
await page.waitForTimeout(120);
const coarseRenko = await state();
report.renkoOptions = { default: defaultRenko, coarse: coarseRenko };
if (defaultRenko.barAligned || coarseRenko.barAligned) {
  throw new Error("Renko must report a non-aligned prepared series.");
}
if (coarseRenko.displayBars >= defaultRenko.displayBars) {
  throw new Error("A larger renkoBrickSize must reduce the display bar count.");
}
await page.screenshot({ path: path.join(root, "dist/shot-renko.png"), fullPage: false });
await page.evaluate(() => window.__chart.setChartTypeOptions({ renkoBrickSize: undefined }));
await page.locator("#chart-type-select").selectOption("candle");
await page.waitForTimeout(90);

// Switch timeframe (async loading path).
await page.locator('[data-timeframe="1W"]').click();
await page.waitForTimeout(450);
report.afterWeekly = await state();

// Light theme.
await page.locator("#theme-btn").click();
await page.waitForTimeout(150);
report.afterTheme = await state();
await page.screenshot({ path: path.join(root, "dist/shot-light.png"), fullPage: false });

report.finalErrors = consoleErrors;
console.log(JSON.stringify(report, null, 2));

// Responsive smoke: ensure the shell does not overflow horizontally and
// capture a mobile view of the same build.
for (const [name, width] of [["tablet", 768], ["mobile", 390], ["small", 320]]) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.stack ?? error.message));
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(250);
  const layout = await page.evaluate(() => ({
    viewport: { width: innerWidth, height: innerHeight },
    scroll: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
    canvases: document.querySelectorAll("canvas").length,
    chartWidth: document.querySelector("#chart-host")?.getBoundingClientRect().width,
    chartHeight: document.querySelector("#chart-host")?.getBoundingClientRect().height,
    topbarHeight: document.querySelector(".topbar")?.getBoundingClientRect().height,
  }));
  await page.screenshot({ path: path.join(root, `dist/shot-${name}.png`), fullPage: false });
  console.log(JSON.stringify({ [name]: { layout, errors } }, null, 2));
  await page.close();
}

await browser.close();
