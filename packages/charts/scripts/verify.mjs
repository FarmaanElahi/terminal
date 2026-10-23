import { existsSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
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
const distDir = path.dirname(htmlPath);
for (const name of readdirSync(distDir)) {
  if (name.startsWith("shot-") && name.endsWith(".png")) unlinkSync(path.join(distDir, name));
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
await page.evaluate(() => {
  localStorage.removeItem("meridian:drawings:v1");
  localStorage.removeItem("meridian:drawings:v1:state");
  localStorage.removeItem("meridian:workspace:v1");
  localStorage.removeItem("meridian:workspace:panel");
  localStorage.removeItem("meridian:theme");
});
await page.reload({ waitUntil: "networkidle" });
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
      scaleMode: chart.scaleMode,
      labelMode: chart.priceScale.labelMode,
      manualScale: chart.priceScale.manual,
      replay: chart.getReplay(),
      genericStudies: chart.getStudyEvaluations().map((evaluation) => evaluation.instance.type),
      compareOverlays: chart.compareOverlays.map((overlay) => overlay.symbol),
      layout: {
        main: chart.layout?.main ?? null,
        volume: chart.layout?.volume ?? null,
        rsi: chart.layout?.rsi ?? null,
      },
      a11y: document.querySelector("#chart-host [aria-live]")?.textContent ?? "",
      legend: document.querySelector("#lg-c")?.textContent,
      derived: document.querySelector("#lg-derived")?.hidden ? null : document.querySelector("#lg-derived")?.innerText,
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

// Gesture threshold: a 2px movement must not pan.
const thresholdBefore = await state();
await page.mouse.move(centerX, centerY);
await page.mouse.down();
await page.mouse.move(centerX + 2, centerY);
await page.mouse.up();
await page.waitForTimeout(60);
const thresholdAfter = await state();
if (Math.abs(thresholdAfter.firstBar - thresholdBefore.firstBar) > 0.01) {
  throw new Error("A 2px drag changed the viewport; pan threshold is missing.");
}
report.gestureThreshold = { before: thresholdBefore.firstBar, after: thresholdAfter.firstBar };

// Horizontal trackpad-style wheel pans instead of zooming.
const wheelBefore = await state();
await page.mouse.move(centerX, centerY);
await page.mouse.wheel(180, 0);
await page.waitForTimeout(100);
const wheelAfter = await state();
if (Math.abs(wheelAfter.firstBar - wheelBefore.firstBar) < 1) {
  throw new Error("Horizontal wheel did not pan the viewport.");
}
report.wheelPan = { before: wheelBefore.firstBar, after: wheelAfter.firstBar };

// Vertical drag pans the manual price range.
await page.mouse.move(centerX, centerY);
await page.mouse.down();
await page.mouse.move(centerX, centerY + 70, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(100);
report.verticalPan = await state();
if (!report.verticalPan.manualScale) {
  throw new Error("Vertical drag did not enter manual price scale mode.");
}
await page.evaluate(() => window.__chart.resetView());
await page.waitForTimeout(80);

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

// Body-drag move of a selected drawing, with undo/redo.
const beforeMove = await page.evaluate(() => {
  const chart = window.__chart;
  return chart.drawings[0]?.points.map((point) => ({ ...point })) ?? [];
});
await page.mouse.move(chartBox.x + chartBox.width * 0.49, chartBox.y + chartBox.height * 0.47);
await page.mouse.down();
await page.mouse.move(chartBox.x + chartBox.width * 0.55, chartBox.y + chartBox.height * 0.53, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(100);
const afterMove = await page.evaluate(() => {
  const chart = window.__chart;
  return chart.drawings[0]?.points.map((point) => ({ ...point })) ?? [];
});
if (JSON.stringify(beforeMove) === JSON.stringify(afterMove)) {
  throw new Error("Selected drawing did not move as a body.");
}
await page.keyboard.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
await page.waitForTimeout(80);
const moveUndo = await page.evaluate(() => {
  const chart = window.__chart;
  return chart.drawings[0]?.points.map((point) => ({ ...point })) ?? [];
});
if (JSON.stringify(moveUndo) !== JSON.stringify(beforeMove)) {
  throw new Error("Drawing body move did not undo.");
}
await page.keyboard.press(process.platform === "darwin" ? "Meta+Shift+z" : "Control+Shift+z");
await page.waitForTimeout(80);
report.drawingMove = { beforeMove, afterMove, moveUndo };

// Drawing style panel updates stroke color/width.
await page.evaluate(() => {
  const chart = window.__chart;
  chart.selectDrawing(chart.drawings[0]?.id ?? null);
});
await page.locator("#style-color").evaluate((input) => {
  input.value = "#ff0000";
  input.dispatchEvent(new Event("change", { bubbles: true }));
});
await page.locator("#style-width").evaluate((input) => {
  input.value = "3";
  input.dispatchEvent(new Event("change", { bubbles: true }));
});
await page.waitForTimeout(100);
report.drawingStyle = await page.evaluate(() => {
  const chart = window.__chart;
  const drawing = chart.drawings[0];
  return { style: drawing?.style ?? null, width: drawing?.width ?? null };
});
if (report.drawingStyle.style?.color !== "#ff0000" || report.drawingStyle.style?.width !== 3) {
  throw new Error("Drawing style controls did not persist style overrides.");
}
report.lockedDrawing = await page.evaluate(() => {
  const chart = window.__chart;
  const id = chart.drawings[0]?.id;
  chart.updateDrawing(id, { locked: true });
  chart.deleteSelected();
  const stillThere = chart.drawings.some((drawing) => drawing.id === id);
  chart.updateDrawing(id, { locked: false });
  return { stillThere };
});
if (!report.lockedDrawing.stillThere) throw new Error("Locked drawing was deleted.");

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
for (const chartType of [
  "candle", "candle-volume", "hollow", "ohlc", "hlc", "classic-hlc", "high-low",
  "line", "line-markers", "step", "area", "hlc-area", "columns", "baseline",
  "drawdown", "renko", "line-break", "kagi", "point-figure", "heikin-ashi",
]) {
  await page.locator("#chart-type-select").selectOption(chartType);
  await page.waitForTimeout(90);
  const chartTypeState = await state();
  report.chartTypes.push({ chartType, state: chartTypeState });
  await page.screenshot({ path: path.join(root, `dist/shot-type-${chartType}.png`), fullPage: false });
  if (chartType === "drawdown") {
    if (chartTypeState.labelMode !== "percent" || !chartTypeState.derived?.includes("%")) {
      throw new Error("Drawdowns did not expose its percent axis and derived value.");
    }
    await page.screenshot({ path: path.join(root, "dist/shot-drawdown.png"), fullPage: false });
  }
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

// Separate volume pane.
await page.locator("#indicators-btn").click();
await page.locator("[data-volume-pane]").check({ force: true });
await page.waitForTimeout(160);
report.volumePane = await state();
if (!report.volumePane.layout.volume) {
  throw new Error("Separate volume pane did not reserve layout space.");
}
await page.screenshot({ path: path.join(root, "dist/shot-volume-pane.png"), fullPage: false });
await page.locator("[data-volume-pane]").uncheck({ force: true });
await page.locator("#close-indicators").click();
await page.waitForTimeout(100);

// Generic study framework: add/remove a separate-pane study.
await page.locator("#indicators-btn").click();
await page.locator("#study-select").selectOption("macd");
await page.locator("#add-study-btn").click();
await page.waitForTimeout(180);
report.genericStudy = await page.evaluate(() => {
  const chart = window.__chart;
  const evaluations = chart.getStudyEvaluations();
  const macd = evaluations.find((evaluation) => evaluation.instance.type === "macd");
  return {
    macdId: macd?.instance.id ?? null,
    count: evaluations.length,
    types: evaluations.map((evaluation) => evaluation.instance.type),
    errors: evaluations.map((evaluation) => evaluation.error?.message ?? null),
    panes: chart.layout?.studyPanes ?? [],
  };
});
if (!report.genericStudy.macdId || report.genericStudy.errors.some(Boolean) || report.genericStudy.panes.length < 2) {
  throw new Error("Generic study framework did not add a separate-pane study.");
}
await page.screenshot({ path: path.join(root, "dist/shot-study-macd.png"), fullPage: false });

// Study settings: inputs, plot style, visibility and pane recalculation.
await page.locator('[aria-label="Settings for MACD"]').click();
await page.locator('[data-study-input="fast"]').fill("8");
await page.locator('[data-plot-color="histogram"]').evaluate((input) => {
  input.value = "#ff0000";
});
await page.locator('[data-plot-width="histogram"]').fill("3");
await page.locator("[data-study-visible]").evaluate((input) => {
  input.checked = false;
});
await page.locator("#apply-study-settings").click();
await page.waitForTimeout(180);
report.studySettings = await page.evaluate((macdId) => {
  const chart = window.__chart;
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === macdId);
  return {
    fast: evaluation?.instance.inputs.fast,
    color: evaluation?.instance.plots?.histogram?.color,
    width: evaluation?.instance.plots?.histogram?.width,
    visible: evaluation?.instance.visible,
    panes: chart.layout?.studyPanes.length ?? 0,
  };
}, report.genericStudy.macdId);
if (report.studySettings.fast !== 8 || report.studySettings.color !== "#ff0000" || report.studySettings.width !== 3 || report.studySettings.visible !== false || report.studySettings.panes !== report.genericStudy.panes.length - 1) {
  throw new Error("Study settings did not apply to inputs/style/visibility.");
}
await page.locator("#indicators-btn").click();
await page.waitForTimeout(80);
await page.locator('[aria-label="Settings for MACD"]').click();
await page.locator("[data-study-visible]").evaluate((input) => {
  input.checked = true;
});
await page.locator("#apply-study-settings").click();
await page.waitForTimeout(180);
const studyPaneCount = await page.evaluate(() => window.__chart.layout?.studyPanes.length ?? 0);
if (studyPaneCount !== report.genericStudy.panes.length) throw new Error("Re-enabling a study did not restore its pane.");
await page.locator("#indicators-btn").click();
await page.waitForTimeout(80);
await page.locator('[aria-label="Remove MACD"]').click();
await page.waitForTimeout(120);
const afterStudyRemove = await page.evaluate((macdId) => window.__chart.getStudyEvaluations().some((item) => item.instance.id === macdId), report.genericStudy.macdId);
if (afterStudyRemove) throw new Error("Generic study removal failed.");
await page.locator("#close-indicators").click();
await page.waitForTimeout(100);

// Profile study pane and POC/value-area output.
report.profileStudy = await page.evaluate(async () => {
  const chart = window.__chart;
  const id = chart.addStudy("vpvr", { bins: 12 });
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
  return {
    id,
    bins: evaluation?.result.profile?.bins.length ?? 0,
    poc: evaluation?.result.profile?.pointOfControl ?? null,
    hasPane: chart.layout?.studyPanes.some((pane) => pane.id === id) ?? false,
  };
});
if (report.profileStudy.bins !== 12 || report.profileStudy.poc == null || !report.profileStudy.hasPane) {
  throw new Error("Profile study pane did not render its POC/value area.");
}
await page.screenshot({ path: path.join(root, "dist/shot-study-vpvr.png"), fullPage: false });
await page.evaluate((id) => window.__chart.removeStudy(id), report.profileStudy.id);
await page.waitForTimeout(100);

// Replay foundation and compare overlay.
await page.locator("#replay-btn").click();
await page.waitForTimeout(180);
report.replayStart = await state();
if (!report.replayStart.replay || report.replayStart.replay.cursor >= report.replayStart.replay.length - 1) {
  throw new Error("Replay did not start behind the latest bar.");
}
const replayBeforeStep = report.replayStart.replay.cursor;
await page.locator("#replay-forward").click();
await page.waitForTimeout(100);
const replayAfterStep = await page.evaluate(() => window.__chart.getReplay());
if (!replayAfterStep || replayAfterStep.cursor !== replayBeforeStep + 1) {
  throw new Error("Replay step-forward did not advance the cursor.");
}
await page.locator("#replay-exit").click();
await page.waitForTimeout(120);
if (await page.evaluate(() => window.__chart.getReplay()) !== null) {
  throw new Error("Replay did not exit.");
}

report.compare = await page.evaluate(() => {
  const chart = window.__chart;
  const compareBars = chart.store.bars.map((bar) => ({ ...bar, c: bar.c * 1.1, o: bar.o * 1.1, h: bar.h * 1.1, l: bar.l * 1.1 }));
  chart.setCompareSeries([{ id: "spy", symbol: "SPY", bars: compareBars, normalization: "percent", color: "#7DA9D8" }]);
  chart.invalidate("full");
  return { overlays: chart.compareOverlays.length, points: chart.compareOverlays[0]?.points.length ?? 0 };
});
if (report.compare.overlays !== 1 || report.compare.points === 0) {
  throw new Error("Compare overlay did not build.");
}
await page.screenshot({ path: path.join(root, "dist/shot-compare.png"), fullPage: false });
await page.evaluate(() => window.__chart.setCompareSeries([]));

// Compare controls in the shell.
await page.locator("#indicators-btn").click();
await page.locator("#compare-select").selectOption("SPY");
await page.locator("#add-compare-btn").click();
await page.waitForTimeout(120);
const compareCount = await page.evaluate(() => window.__chart.compareSeries.length);
if (compareCount !== 1) throw new Error("Shell compare control did not add a comparison.");
await page.locator("#clear-compare-btn").click();
await page.locator("#close-indicators").click();
await page.waitForTimeout(80);

// Alert definition, tick evaluation, and history.
await page.locator("#alerts-btn").click();
await page.locator("#alert-price").fill("0");
await page.locator("#alert-comparison").selectOption("above");
await page.locator("#alert-label").fill("Always on");
await page.locator("#add-alert-btn").click();
await page.waitForTimeout(80);
await page.locator("#tick-btn").click();
await page.waitForTimeout(120);
report.alerts = await page.evaluate(() => {
  const chart = window.__chart;
  return {
    alerts: chart.getAlerts().length,
    history: chart.getAlertHistory().length,
    active: chart.getAlerts().filter((alert) => alert.triggeredAt == null).length,
  };
});
if (report.alerts.alerts !== 1 || report.alerts.history < 1) {
  throw new Error("Alert evaluation did not fire on a pushed tick.");
}
await page.locator(".alert-row .icon-btn").first().click();
await page.locator("#close-alerts").click();
await page.waitForTimeout(80);

report.stateRoundtrip = await page.evaluate(() => {
  const chart = window.__chart;
  const raw = chart.exportStateString();
  const imported = chart.importState(raw);
  return { imported, symbol: chart.symbol, timeframe: chart.timeframe, chartType: chart.chartType, bars: chart.store.length };
});
if (!report.stateRoundtrip.imported || report.stateRoundtrip.bars === 0) {
  throw new Error("Chart document round trip failed.");
}

// Drag-to-scale on the price axis, then double-click autoscale.
const priceAxisX = chartBox.x + chartBox.width - 18;
await page.mouse.move(priceAxisX, chartBox.y + chartBox.height * 0.45);
await page.mouse.down();
await page.mouse.move(priceAxisX, chartBox.y + chartBox.height * 0.58, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(100);
report.axisDrag = await state();
if (!report.axisDrag.manualScale) throw new Error("Price-axis drag did not enter manual scale mode.");
await page.mouse.dblclick(chartBox.x + chartBox.width * 0.55, chartBox.y + chartBox.height * 0.45);
await page.waitForTimeout(100);
report.afterAutoscale = await state();
if (report.afterAutoscale.manualScale) throw new Error("Double-click did not clear manual scale mode.");

// Switch timeframe (async loading path).
await page.locator('[data-timeframe="1W"]').click();
await page.waitForTimeout(450);
report.afterWeekly = await state();

// Theme matrix.
report.themes = [];
for (const theme of ["light", "high-contrast", "colorblind", "dark"]) {
  await page.locator("#theme-btn").click();
  await page.waitForTimeout(140);
  const current = await state();
  report.themes.push({ expected: theme, theme: current.theme });
  if (current.theme !== theme) throw new Error(`Theme cycle expected ${theme}, got ${current.theme}`);
  await page.screenshot({ path: path.join(root, `dist/shot-theme-${theme}.png`), fullPage: false });
}

// Appearance settings: candle, background, grid, and reset.
await page.locator("#appearance-btn").click();
await page.locator('[data-setting="candleUp"]').evaluate((input) => {
  input.value = "#ff0000";
  input.dispatchEvent(new Event("change", { bubbles: true }));
});
await page.locator('[data-setting="background"]').evaluate((input) => {
  input.value = "#101820";
  input.dispatchEvent(new Event("change", { bubbles: true }));
});
await page.locator('[data-setting="gridVisible"]').evaluate((input) => {
  input.checked = false;
  input.dispatchEvent(new Event("change", { bubbles: true }));
});
await page.waitForTimeout(160);
report.appearance = await page.evaluate(() => {
  const chart = window.__chart;
  return {
    candleUp: chart.theme.candleUp,
    background: chart.theme.bg,
    grid: chart.theme.grid,
    settings: chart.getSettings().appearance,
  };
});
if (report.appearance.candleUp !== "#ff0000" || report.appearance.background !== "#101820" || report.appearance.grid !== "rgba(0,0,0,0)") {
  throw new Error("Appearance settings did not resolve into the canvas theme.");
}
await page.screenshot({ path: path.join(root, "dist/shot-appearance.png"), fullPage: false });
await page.locator("#reset-appearance").click();
await page.waitForTimeout(120);
await page.locator("#close-appearance").click();
await page.waitForTimeout(100);

// Every Wave-1 drawing tool must commit through the same state machine.
await page.evaluate(() => {
  const chart = window.__chart;
  chart.importDrawings(JSON.stringify({ version: 1, byKey: {} }));
});
page.on("dialog", async (dialog) => {
  await dialog.accept("Note");
});
const point = (rx, ry) => ({
  x: chartBox.x + chartBox.width * rx,
  y: chartBox.y + chartBox.height * ry,
});
const toolAnchors = {
  trendline: [point(0.3, 0.6), point(0.65, 0.35)],
  ray: [point(0.32, 0.62), point(0.58, 0.42)],
  hline: [point(0.5, 0.5)],
  vline: [point(0.46, 0.5)],
  cross: [point(0.48, 0.45)],
  channel: [point(0.28, 0.62), point(0.55, 0.38), point(0.3, 0.4)],
  rect: [point(0.36, 0.62), point(0.6, 0.4)],
  ellipse: [point(0.4, 0.62), point(0.62, 0.4)],
  triangle: [point(0.36, 0.64), point(0.5, 0.34), point(0.62, 0.62)],
  arc: [point(0.35, 0.58), point(0.62, 0.58), point(0.48, 0.32)],
  polyline: [point(0.3, 0.62), point(0.4, 0.45), point(0.52, 0.55)],
  arrow: [point(0.34, 0.62), point(0.62, 0.34)],
  text: [point(0.45, 0.52)],
  callout: [point(0.36, 0.62), point(0.54, 0.43)],
};
report.tools = [];
for (const [tool, anchors] of Object.entries(toolAnchors)) {
  await page.locator(`[data-tool="${tool}"]`).click();
  for (const anchor of anchors) {
    await page.mouse.click(anchor.x, anchor.y);
    await page.waitForTimeout(30);
  }
  if (tool === "polyline") await page.keyboard.press("Enter");
  await page.waitForTimeout(80);
  const current = await state();
  report.tools.push({ tool, drawings: current.drawings });
  if (!current.drawings.includes(tool)) throw new Error(`Drawing tool ${tool} did not commit a drawing.`);
}
await page.screenshot({ path: path.join(root, "dist/shot-all-tools.png"), fullPage: false });

// Keyboard-only placement and undo.
await page.evaluate(() => {
  const chart = window.__chart;
  chart.importDrawings(JSON.stringify({ version: 1, byKey: {} }));
});
await page.locator("#chart-host").focus();
await page.keyboard.press("t");
await page.keyboard.press("Space");
await page.keyboard.press("Shift+ArrowRight");
await page.keyboard.press("Space");
await page.waitForTimeout(100);
report.keyboardDrawing = await state();
if (!report.keyboardDrawing.drawings.includes("trendline")) {
  throw new Error("Keyboard-only trend-line placement failed.");
}
await page.keyboard.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
await page.waitForTimeout(100);
report.keyboardUndo = await state();
if (report.keyboardUndo.drawings.length !== 0) throw new Error("Keyboard undo did not remove the drawing.");

// Persistence across a reload.
await page.keyboard.press("t");
await page.keyboard.press("Space");
await page.keyboard.press("Shift+ArrowRight");
await page.keyboard.press("Space");
await page.waitForTimeout(120);
const beforeReload = await state();
await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(300);
await page.locator('[data-timeframe="1W"]').click();
await page.waitForTimeout(450);
const afterReload = await state();
report.persistence = { beforeReload, afterReload };
if (afterReload.drawings.length === 0 || !afterReload.drawings.includes("trendline")) {
  throw new Error("Drawings did not survive reload.");
}
if (afterReload.genericStudies.filter((type) => type === "sma").length !== 2 || afterReload.genericStudies.filter((type) => type === "rsi").length !== 1) {
  throw new Error("Quick studies were duplicated after reload.");
}

// Public drawing facade: add → update → remove is one command each.
const drawingApi = await page.evaluate(() => {
  const chart = window.__chart;
  const start = chart.drawings.length;
  const first = chart.store.at(0)?.t ?? 0;
  const id = chart.addDrawing({
    id: "api-drawing",
    type: "trendline",
    points: [{ t: first, price: 40 }, { t: chart.store.last()?.t ?? first, price: 60 }],
    color: null,
    width: 1.5,
  });
  const afterAdd = chart.drawings.length;
  chart.updateDrawing(id, { color: "#ff0000" });
  const updated = chart.drawings.find((drawing) => drawing.id === id)?.color;
  chart.removeDrawing(id);
  return { start, afterAdd, updated, afterRemove: chart.drawings.length };
});
report.drawingApi = drawingApi;
if (drawingApi.afterAdd !== drawingApi.start + 1 || drawingApi.afterRemove !== drawingApi.start || drawingApi.updated !== "#ff0000") {
  throw new Error("Public drawing facade add/update/remove failed.");
}

// 500-drawing frame budget (recorded, not a hard hardware assertion).
const stress = await page.evaluate(async () => {
  const chart = window.__chart;
  const key = chart.key();
  const drawings = Array.from({ length: 500 }, (_, index) => ({
    id: `stress-${index}`,
    type: index % 2 === 0 ? "trendline" : "hline",
    points: index % 2 === 0
      ? [
          { t: chart.store.at(0)?.t ?? 0, price: 40 + (index % 20) },
          { t: chart.store.last()?.t ?? 0, price: 60 + (index % 20) },
        ]
      : [{ t: chart.store.at(0)?.t ?? 0, price: 50 + (index % 10) }],
    color: null,
    width: 1.5,
  }));
  chart.importDrawings(JSON.stringify({ version: 1, byKey: { [key]: drawings } }));
  chart.fitContent();
  chart.invalidate("full");
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return { drawings: chart.drawings.length, frameMs: chart.stats.frameMs };
});
report.stress = stress;
if (stress.drawings !== 500) throw new Error("Stress document did not load 500 drawings.");


// Multi-chart workspace: layout, active cell, directional sync, scoped
// drawings, pan/zoom, crosshair, time alignment, and reload persistence.
await page.evaluate(() => window.__chart.setTimeframe("1D"));
await page.waitForFunction(() => window.__chart.timeframe === "1D" && window.__chart.store.length > 0);
await page.waitForTimeout(300);
await page.evaluate(() => {
  window.__workspace.getChart("cell-1").importDrawings(JSON.stringify({ version: 1, byKey: {} }));
  window.__workspace.saveNow();
});
if (await page.locator("#workspace-panel").isHidden()) await page.locator("#workspace-btn").click();
await page.locator('[data-workspace-layout="2x2"]').click();
await page.waitForFunction(() =>
  document.querySelectorAll(".chart-cell").length === 4 &&
  window.__workspace.cells.every((cell) => cell.chart?.preparedSeries.bars.length > 0),
);
await page.waitForTimeout(250);
report.workspaceLayout = await page.evaluate(() => {
  const workspace = window.__workspace;
  return {
    layout: workspace.state.layout,
    active: workspace.activeCellId,
    activeCells: document.querySelectorAll(".chart-cell.is-active").length,
    cells: workspace.cells.map((cell) => ({
      id: cell.id,
      symbol: cell.chart.symbol,
      timeframe: cell.chart.timeframe,
      chartType: cell.chart.chartType,
      bars: cell.chart.store.length,
    })),
  };
});
if (report.workspaceLayout.cells.length !== 4 || report.workspaceLayout.activeCells !== 1) {
  throw new Error("2x2 workspace did not create four cells with one active cell.");
}
if (new Set(report.workspaceLayout.cells.map((cell) => cell.symbol)).size < 2) {
  throw new Error("Workspace cells did not keep independent symbols.");
}
await page.screenshot({ path: path.join(root, "dist/shot-workspace-2x2.png"), fullPage: false });

await page.locator('.chart-cell[data-cell-id="cell-2"] .chart-cell__bar').click();
await page.waitForTimeout(150);
report.workspaceActiveCell = await page.evaluate(() => ({
  active: window.__workspace.activeCellId,
  chartMatches: window.__chart === window.__workspace.getChart("cell-2"),
  summary: document.querySelector("#workspace-active")?.innerText ?? "",
}));
if (report.workspaceActiveCell.active !== "cell-2" || !report.workspaceActiveCell.chartMatches) {
  throw new Error("Clicking a cell did not make it the active chart.");
}
if (!/cell\s*02/i.test(report.workspaceActiveCell.summary)) {
  throw new Error("Workspace panel did not show the active cell.");
}

await page.locator('[data-workspace-sync="symbol"]').check({ force: true });
await page.locator("#symbol-select").selectOption("AAPL");
await page.waitForFunction(
  () => window.__workspace.cells.every((cell) => cell.chart.symbol === "AAPL"),
  null,
  { timeout: 5000 },
);
await page.waitForTimeout(250);
report.workspaceSymbolSync = await page.evaluate(() => ({
  symbols: window.__workspace.cells.map((cell) => cell.chart.symbol),
  lastSync: window.__workspace.lastSync,
}));
if (report.workspaceSymbolSync.symbols.some((symbol) => symbol !== "AAPL")) {
  throw new Error("Symbol sync did not update every linked chart.");
}

await page.locator('[data-workspace-sync="viewport"]').check({ force: true });
const activeHost = await page.locator('.chart-cell[data-cell-id="cell-2"] .chart-host').boundingBox();
const beforePan = await page.evaluate(() => {
  const cell = window.__workspace.getCell("cell-2");
  return { firstBar: cell.chart.timeScale.firstBar, barSpacing: cell.chart.timeScale.barSpacing };
});
await page.mouse.move(activeHost.x + activeHost.width * 0.55, activeHost.y + activeHost.height * 0.45);
await page.mouse.wheel(0, -240);
await page.waitForFunction((previous) => {
  const first = window.__workspace.getCell("cell-1")?.chart;
  const second = window.__workspace.getCell("cell-2")?.chart;
  if (!first || !second) return false;
  const mirrored = Math.abs(first.timeScale.firstBar - second.timeScale.firstBar) <= 0.01
    && Math.abs(first.timeScale.barSpacing - second.timeScale.barSpacing) <= 0.01;
  const moved = Math.abs(second.timeScale.firstBar - previous.firstBar) > 0.01
    || Math.abs(second.timeScale.barSpacing - previous.barSpacing) > 0.01;
  return mirrored && moved;
}, beforePan, { timeout: 5000 });
await page.waitForTimeout(200);
report.workspacePanZoom = await page.evaluate(() => window.__workspace.cells.map((cell) => ({
  id: cell.id,
  firstBar: cell.chart.timeScale.firstBar,
  barSpacing: cell.chart.timeScale.barSpacing,
})));
const panByCell = new Map(report.workspacePanZoom.map((cell) => [cell.id, cell]));
const cellOne = panByCell.get("cell-1");
const cellTwo = panByCell.get("cell-2");
if (!cellOne || !cellTwo || Math.abs(cellOne.firstBar - cellTwo.firstBar) > 0.01 || Math.abs(cellOne.barSpacing - cellTwo.barSpacing) > 0.01) {
  throw new Error(`Pan/zoom sync did not mirror first bar and spacing: ${JSON.stringify({ beforePan, cellOne, cellTwo })}`);
}

await page.locator('[data-workspace-sync="crosshair"]').check({ force: true });
await page.mouse.move(activeHost.x + activeHost.width * 0.4, activeHost.y + activeHost.height * 0.5);
await page.waitForFunction(() => window.__workspace.lastSync?.kind === "crosshair", null, { timeout: 3000 });
await page.waitForTimeout(200);
report.workspaceCrosshair = await page.evaluate(() => window.__workspace.cells.map((cell) => ({
  id: cell.id,
  index: cell.chart.hover?.index ?? null,
  time: cell.chart.hover ? cell.chart.preparedSeries.bars[cell.chart.hover.index]?.t ?? null : null,
})));
const hoverOne = report.workspaceCrosshair.find((cell) => cell.id === "cell-1");
const hoverTwo = report.workspaceCrosshair.find((cell) => cell.id === "cell-2");
if (!hoverOne?.time || !hoverTwo?.time || hoverOne.time !== hoverTwo.time) {
  throw new Error("Crosshair sync did not align the hovered timestamp.");
}

await page.locator('[data-workspace-sync="viewport"]').uncheck({ force: true });
await page.locator('[data-workspace-sync="time"]').check({ force: true });
await page.evaluate(() => window.__chart.setViewport({ firstBar: 500, barSpacing: 8 }));
await page.waitForTimeout(500);
report.workspaceTimeSync = await page.evaluate(() => window.__workspace.cells.map((cell) => ({
  id: cell.id,
  firstBar: cell.chart.timeScale.firstBar,
  time: cell.chart.preparedSeries.bars[Math.max(0, Math.floor(cell.chart.timeScale.firstBar))]?.t ?? null,
})));
const timeOne = report.workspaceTimeSync.find((cell) => cell.id === "cell-1");
const timeThree = report.workspaceTimeSync.find((cell) => cell.id === "cell-3");
if (!timeOne || !timeThree || timeOne.time == null || timeThree.time == null) {
  throw new Error("Time sync did not produce visible timestamps.");
}
if (Math.abs(timeOne.time - timeThree.time) > 8 * 24 * 60 * 60 * 1000) {
  throw new Error("Time sync did not align the visible window.");
}

await page.evaluate(() => {
  for (const cell of window.__workspace.cells) {
    cell.chart.importDrawings(JSON.stringify({ version: 1, byKey: {} }));
  }
});
await page.locator('[data-workspace-sync="drawings"]').check({ force: true });
await page.evaluate(() => {
  const chart = window.__chart;
  const first = chart.store.at(0)?.t ?? 0;
  const last = chart.store.last()?.t ?? first;
  chart.addDrawing({
    id: "workspace-sync-line",
    type: "trendline",
    points: [{ t: first, price: 40 }, { t: last, price: 60 }],
    color: null,
    width: 1.5,
  });
});
await page.waitForFunction(() => window.__workspace.getChart("cell-1").drawings.length === 1, null, { timeout: 3000 });
await page.waitForTimeout(200);
report.workspaceDrawingsSync = await page.evaluate(() => window.__workspace.cells.map((cell) => ({
  id: cell.id,
  key: cell.chart.key(),
  drawings: cell.chart.drawings.length,
})));
const drawingOne = report.workspaceDrawingsSync.find((cell) => cell.id === "cell-1");
const drawingThree = report.workspaceDrawingsSync.find((cell) => cell.id === "cell-3");
if (!drawingOne || drawingOne.drawings !== 1) {
  throw new Error("Drawings sync did not copy to the matching symbol/timeframe bucket.");
}
if (!drawingThree || drawingThree.drawings !== 0) {
  throw new Error("Drawings sync leaked into a different symbol/timeframe bucket.");
}

await page.evaluate(() => window.__workspace.saveNow());
const workspaceBeforeReload = await page.evaluate(() => ({
  layout: window.__workspace.state.layout,
  active: window.__workspace.activeCellId,
  sync: window.__workspace.state.sync,
  cells: window.__workspace.cells.map((cell) => ({
    id: cell.id,
    symbol: cell.chart.symbol,
    timeframe: cell.chart.timeframe,
    chartType: cell.chart.chartType,
    firstBar: cell.chart.timeScale.firstBar,
    barSpacing: cell.chart.timeScale.barSpacing,
    drawings: cell.chart.drawings.length,
  })),
}));
await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(1500);
report.workspacePersistence = {
  before: workspaceBeforeReload,
  after: await page.evaluate(() => ({
    layout: window.__workspace.state.layout,
    active: window.__workspace.activeCellId,
    sync: window.__workspace.state.sync,
    activeChartMatches: window.__chart === window.__workspace.getChart(window.__workspace.activeCellId),
    cells: window.__workspace.cells.map((cell) => ({
      id: cell.id,
      symbol: cell.chart.symbol,
      timeframe: cell.chart.timeframe,
      chartType: cell.chart.chartType,
      firstBar: cell.chart.timeScale.firstBar,
      barSpacing: cell.chart.timeScale.barSpacing,
      drawings: cell.chart.drawings.length,
    })),
  })),
};
const restored = report.workspacePersistence.after;
if (restored.layout !== workspaceBeforeReload.layout || restored.active !== workspaceBeforeReload.active || !restored.activeChartMatches) {
  throw new Error("Workspace layout or active cell did not survive reload.");
}
if (JSON.stringify(restored.sync) !== JSON.stringify(workspaceBeforeReload.sync)) {
  throw new Error("Workspace sync flags did not survive reload.");
}
for (const before of workspaceBeforeReload.cells) {
  const after = restored.cells.find((cell) => cell.id === before.id);
  if (!after || after.symbol !== before.symbol || after.timeframe !== before.timeframe || after.chartType !== before.chartType || after.drawings !== before.drawings) {
    throw new Error(`Workspace cell ${before.id} did not restore its independent state.`);
  }
  if (after.id === "cell-1" || after.id === "cell-2") {
    if (Math.abs(after.firstBar - before.firstBar) > 0.5 || Math.abs(after.barSpacing - before.barSpacing) > 0.1) {
      throw new Error(`Workspace cell ${before.id} viewport did not restore: ${JSON.stringify({ before, after })}`);
    }
  }
}

if (await page.locator("#workspace-panel").isHidden()) await page.locator("#workspace-btn").click();
await page.locator('[data-workspace-sync="interval"]').check({ force: true });
await page.locator('[data-timeframe="1W"]').click();
await page.waitForFunction(
  () => window.__workspace.cells.every((cell) => cell.chart.timeframe === "1W"),
  null,
  { timeout: 5000 },
);
report.workspaceIntervalSync = await page.evaluate(() => window.__workspace.cells.map((cell) => cell.chart.timeframe));
if (report.workspaceIntervalSync.some((timeframe) => timeframe !== "1W")) {
  throw new Error("Interval sync did not update every linked chart.");
}

await page.locator('[data-workspace-sync="chartType"]').check({ force: true });
await page.locator("#chart-type-select").selectOption("area");
await page.waitForFunction(
  () => window.__workspace.cells.every((cell) => cell.chart.chartType === "area"),
  null,
  { timeout: 5000 },
);
report.workspaceChartTypeSync = await page.evaluate(() => window.__workspace.cells.map((cell) => cell.chart.chartType));
if (report.workspaceChartTypeSync.some((chartType) => chartType !== "area")) {
  throw new Error("Chart-type sync did not update every linked chart.");
}
await page.locator('[data-workspace-sync="interval"]').uncheck({ force: true });
await page.locator('[data-workspace-sync="chartType"]').uncheck({ force: true });

report.workspaceTransitions = [];
await page.evaluate(() => {
  window.__workspace.getChart("cell-1").__preserved = "yes";
});
for (const [layout, count] of [["1x1", undefined], ["2x4", undefined], ["3x3", 5], ["3x3", 8], ["1x2", undefined]]) {
  const result = await page.evaluate(([nextLayout, nextCount]) => window.__workspace.setLayout(nextLayout, nextCount), [layout, count]);
  await page.waitForTimeout(350);
  const snapshot = await page.evaluate(() => ({
    layout: window.__workspace.state.layout,
    cells: window.__workspace.cells.length,
    domCells: document.querySelectorAll(".chart-cell").length,
    active: window.__workspace.activeCellId,
    preserved: window.__workspace.getChart("cell-1")?.__preserved ?? null,
  }));
  report.workspaceTransitions.push({ requested: layout, count: count ?? null, result, snapshot });
  if (snapshot.layout !== layout || snapshot.cells !== snapshot.domCells) {
    throw new Error(`Workspace layout ${layout} did not reconcile state and DOM.`);
  }
  if (snapshot.preserved !== "yes") {
    throw new Error(`Workspace layout ${layout} did not preserve the existing first chart.`);
  }
}
if (report.workspaceTransitions.find((item) => item.requested === "2x4")?.snapshot.cells !== 8) {
  throw new Error("2x4 layout did not create eight cells.");
}
if (report.workspaceTransitions.filter((item) => item.requested === "3x3").some((item) => item.snapshot.cells !== item.count)) {
  throw new Error("Flexible 3x3 layout did not honor its cell count.");
}
await page.screenshot({ path: path.join(root, "dist/shot-workspace-final.png"), fullPage: false });

if (await page.locator("#workspace-panel").isHidden()) await page.locator("#workspace-btn").click();
await page.locator("#reset-workspace").click();
await page.waitForTimeout(800);
report.workspaceReset = await page.evaluate(() => ({
  layout: window.__workspace.state.layout,
  cells: window.__workspace.cells.length,
  active: window.__workspace.activeCellId,
  sync: window.__workspace.state.sync,
  symbol: window.__chart.symbol,
  drawings: window.__chart.drawings.length,
  domCells: document.querySelectorAll(".chart-cell").length,
}));
if (report.workspaceReset.layout !== "1x1" || report.workspaceReset.cells !== 1 || report.workspaceReset.active !== "cell-1" || report.workspaceReset.domCells !== 1) {
  throw new Error("Workspace reset did not return to a single default cell.");
}
if (Object.values(report.workspaceReset.sync).some(Boolean)) {
  throw new Error("Workspace reset did not clear synchronization flags.");
}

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
  if (layout.scroll.width > layout.viewport.width) {
    throw new Error(`${name} single-chart shell overflows horizontally: ${layout.scroll.width} > ${layout.viewport.width}`);
  }
  if (await page.locator("#workspace-panel").isHidden()) await page.locator("#workspace-btn").click();
  await page.locator('[data-workspace-layout="2x2"]').click();
  await page.waitForFunction(
    () => document.querySelectorAll(".chart-cell").length === 4 &&
      window.__workspace.cells.every((cell) => cell.chart?.preparedSeries.bars.length > 0),
    null,
    { timeout: 5000 },
  );
  await page.waitForTimeout(350);
  await page.locator("#close-workspace").click();
  await page.waitForTimeout(250);
  const workspaceLayout = await page.evaluate(() => {
    const grid = document.querySelector("#workspace-grid");
    const cells = [...document.querySelectorAll(".chart-cell")];
    return {
      scrollWidth: document.documentElement.scrollWidth,
      viewportWidth: innerWidth,
      gridScrollWidth: grid?.scrollWidth ?? 0,
      gridClientWidth: grid?.clientWidth ?? 0,
      cells: cells.length,
      minCellWidth: Math.min(...cells.map((cell) => cell.getBoundingClientRect().width)),
      minCellHeight: Math.min(...cells.map((cell) => cell.getBoundingClientRect().height)),
      maxCellRight: Math.max(...cells.map((cell) => cell.getBoundingClientRect().right)),
      canvases: document.querySelectorAll("canvas").length,
    };
  });
  if (workspaceLayout.scrollWidth > workspaceLayout.viewportWidth || workspaceLayout.gridScrollWidth > workspaceLayout.gridClientWidth + 1) {
    throw new Error(`${name} workspace grid overflows horizontally.`);
  }
  if (workspaceLayout.cells !== 4 || workspaceLayout.minCellWidth < 200 || workspaceLayout.minCellHeight < 265 || workspaceLayout.maxCellRight > workspaceLayout.viewportWidth + 0.5) {
    throw new Error(`${name} workspace cells did not fit the viewport or minimum chart size.`);
  }
  await page.screenshot({ path: path.join(root, `dist/shot-${name}.png`), fullPage: false });
  console.log(JSON.stringify({ [name]: { layout, workspaceLayout, errors } }, null, 2));
  await page.close();
}

await browser.close();

const screenshots = readdirSync(distDir)
  .filter((name) => name.startsWith("shot-") && name.endsWith(".png"))
  .sort()
  .map((name) => {
    const bytes = readFileSync(path.join(distDir, name));
    return {
      name,
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
  });
writeFileSync(path.join(distDir, "visual-manifest.json"), `${JSON.stringify({ screenshots }, null, 2)}\n`);
