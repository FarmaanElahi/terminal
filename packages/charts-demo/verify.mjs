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

const root = fileURLToPath(new URL("./", import.meta.url));
const htmlPath = path.join(root, "dist/atlas-chart.html");
if (!existsSync(htmlPath)) {
  throw new Error("dist/atlas-chart.html is missing. Run `pnpm run demo:build` first.");
}
const distDir = path.dirname(htmlPath);
for (const name of readdirSync(distDir)) {
  if (name.startsWith("shot-") && name.endsWith(".png")) unlinkSync(path.join(distDir, name));
}
const url = pathToFileURL(htmlPath).href;
const workspaceHtmlPath = path.join(root, "dist/atlas-workspace.html");
if (!existsSync(workspaceHtmlPath)) throw new Error("dist/atlas-workspace.html is missing. Run `pnpm run demo:build` first.");
const workspaceUrl = pathToFileURL(workspaceHtmlPath).href;

const browser = await chromium.launch({ executablePath, headless: true });
const installStudyHelpers = () => {
  window.__studySeries = (evaluation, key) => {
    const series = evaluation?.outputDraft?.series.find((item) => item.family === "value" && item.key === key);
    return series?.family === "value" ? series.points.map((point) => point.value) : [];
  };
  window.__studyProfile = (evaluation) => evaluation?.outputDraft?.profiles?.[0] ?? null;
};
const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 });
await page.addInitScript(installStudyHelpers);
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
  localStorage.removeItem("meridian:drawing-toolbar-position:v1");
  localStorage.removeItem("terminal.alerts.v1:definitions");
  localStorage.removeItem("terminal.alerts.v1:events");
  localStorage.removeItem("terminal.alerts.v1:states");
  localStorage.removeItem("terminal.alerts.v1:leader");
});
await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(250);

async function selectStudyTab(target, tab) {
  await target.locator(`[data-study-tab="${tab}"]`).click();
  await target.waitForTimeout(40);
}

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
      legacyApi: {
        setStudy: typeof chart.setStudy,
        setVolumePane: typeof chart.setVolumePane,
        studies: "studies" in chart ? typeof chart.studies : "missing",
        studiesData: "studiesData" in chart ? typeof chart.studiesData : "missing",
      },
      layout: {
        main: chart.layout?.main ?? null,
        studyPanes: chart.layout?.studyPanes ?? [],
        volumeBand: chart.layout
          ? {
              top: chart.layout.main.bottom - chart.layout.volumeHeight,
              bottom: chart.layout.main.bottom,
              height: chart.layout.volumeHeight,
            }
          : null,
      },
      appearanceVolumeKeys: Object.keys(chart.getSettings().appearance).filter((key) => /volume/i.test(key)),
      a11y: document.querySelector("#chart-host [aria-live]")?.textContent ?? "",
      legend: document.querySelector("#lg-c")?.textContent,
      derived: document.querySelector("#lg-derived")?.hidden ? null : document.querySelector("#lg-derived")?.innerText,
      legendHeader: (() => {
        const root = document.querySelector("#legend");
        if (!root) return null;
        const title = root.querySelector(".chart-legend__title");
        const timeframe = root.querySelector(".chart-legend__timeframe");
        const exchange = root.querySelector(".chart-legend__exchange");
        const logo = root.querySelector(".chart-legend__logo");
        const head = root.querySelector(".chart-legend__head");
        const primary = root.querySelector(".chart-legend__primary");
        const values = root.querySelector(".chart-legend__values");
        const headRect = head?.getBoundingClientRect();
        const primaryRect = primary?.getBoundingClientRect();
        const valuesRect = values?.getBoundingClientRect();
        const rootRect = root.getBoundingClientRect();
        const hostRect = document.querySelector("#chart-host")?.getBoundingClientRect();
        const clearPriceAxis = !!hostRect && rootRect.right <= hostRect.right - (window.__chart.layout?.priceAxisW ?? 0) - 2;
        const style = getComputedStyle(root);
        return {
          title: title?.textContent ?? null,
          timeframe: timeframe?.textContent ?? null,
          exchange: exchange?.textContent ?? null,
          logo: logo?.textContent ?? null,
          text: [title?.textContent, timeframe?.textContent, exchange?.textContent].filter(Boolean).join(" · "),
          titleMode: root.dataset.titleMode ?? null,
          currency: root.dataset.currency ?? null,
          hasChartType: !!head?.querySelector(".chart-legend__type"),
          hasDescription: !!head?.querySelector(".chart-legend__description"),
          hasSim: head?.innerText.includes("SIM") ?? false,
          hasDayRow: !!root.querySelector(".chart-legend__day, #lg-lastday"),
          sameLine: !!headRect && !!primaryRect && Math.abs(headRect.top - primaryRect.top) <= 2,
          clearPriceAxis,
          fontSize: style.fontSize,
          lineHeight: style.lineHeight,
          overflowFree: root.scrollWidth <= root.clientWidth + 1,
        };
      })(),
      legendValues: (() => {
        const root = document.querySelector("#legend");
        const primary = root?.querySelector(".chart-legend__primary");
        return {
          text: primary?.innerText ?? "",
          volume: root?.querySelector(".chart-legend__volume")?.innerText ?? null,
          change: root?.querySelector(".chart-legend__change-group")?.innerText ?? null,
        };
      })(),
      status: document.querySelector("#status-bars")?.textContent,
      legendStudies: [...document.querySelectorAll(".pane-chrome__indicators .legend__study")].map((node) => ({
        text: node.innerText,
        title: node.getAttribute("title"),
        hidden: node.classList.contains("is-hidden"),
        error: node.classList.contains("is-error"),
        warning: node.classList.contains("is-warning"),
      })),
    };
  });

const report = { initial: await state(), errors: consoleErrors };
if (!report.initial.genericStudies.includes("volume")) {
  throw new Error("The default chart did not include the generic volume study.");
}
if (report.initial.genericStudies.some((type) => type === "sma" || type === "rsi" || type === "bollinger")) {
  throw new Error(`Legacy default studies are still seeded: ${report.initial.genericStudies.join(",")}`);
}
if (report.initial.layout.studyPanes.some((pane) => pane.title === "RSI")) {
  throw new Error("The default chart still reserves a legacy RSI pane.");
}
if (report.initial.layout.studyPanes.some((pane) => pane.title === "VOL")) {
  throw new Error("The default volume study incorrectly reserved a separate pane.");
}
for (const [name, value] of Object.entries(report.initial.legacyApi)) {
  if (value !== "undefined" && value !== "missing") {
    throw new Error(`Legacy indicator API still exists: ${name}=${value}`);
  }
}
if (!report.initial.layout.volumeBand || report.initial.layout.volumeBand.bottom !== report.initial.layout.main.bottom) {
  throw new Error("The default volume study did not resolve to a main-pane band.");
}
if (report.initial.appearanceVolumeKeys.length) {
  throw new Error(`Chart settings still own volume fields: ${report.initial.appearanceVolumeKeys.join(",")}`);
}
if (!report.initial.legendStudies.some((row) => row.text.includes("VOL"))) {
  throw new Error("The generic volume study is missing from the legend.");
}
if (report.initial.legendStudies.length !== 1) {
  throw new Error(`The default legend should contain only volume: ${JSON.stringify(report.initial.legendStudies)}`);
}
const initialHeader = report.initial.legendHeader;
if (
  !initialHeader ||
  initialHeader.text !== "NVDA · 1D · NASDAQ" ||
  initialHeader.title !== "NVDA" ||
  initialHeader.timeframe !== "1D" ||
  initialHeader.exchange !== "NASDAQ" ||
  initialHeader.logo !== "N" ||
  initialHeader.titleMode !== "symbol" ||
  initialHeader.hasChartType ||
  initialHeader.hasDescription ||
  initialHeader.hasSim ||
  initialHeader.hasDayRow ||
  !initialHeader.sameLine ||
  !initialHeader.clearPriceAxis ||
  !initialHeader.overflowFree
) {
  throw new Error(`Status-line identity header is not clean: ${JSON.stringify(initialHeader)}`);
}
if (Number.parseFloat(initialHeader.fontSize) < 11 || Number.parseFloat(initialHeader.lineHeight) <= Number.parseFloat(initialHeader.fontSize)) {
  throw new Error(`Status-line typography is too small or cramped: ${JSON.stringify(initialHeader)}`);
}
if (!/O[\s\S]*H[\s\S]*L[\s\S]*C[\s\S]*[+-][\s\S]*\([\s\S]*%\)[\s\S]*Vol/.test(report.initial.legendValues.text)) {
  throw new Error(`Status-line value order is wrong: ${JSON.stringify(report.initial.legendValues)}`);
}
await page.screenshot({ path: path.join(root, "dist/shot-initial.png"), fullPage: false });

// Status-line identity/toggle behavior.
const statusLineBefore = await page.evaluate(() => window.__chart.getSettings().statusLine);
await page.evaluate(() => window.__chart.setSettings({
  statusLine: {
    titleMode: "description",
    logo: false,
    chartValues: false,
    barChange: false,
    volume: false,
  },
}));
await page.waitForTimeout(160);
report.statusLineToggles = await page.evaluate(() => {
  const root = document.querySelector("#legend");
  return {
    title: root.querySelector(".chart-legend__title")?.textContent ?? null,
    titleHidden: root.querySelector(".chart-legend__title")?.hidden ?? null,
    logoHidden: root.querySelector(".chart-legend__logo")?.hidden ?? null,
    exchange: root.querySelector(".chart-legend__exchange")?.textContent ?? null,
    ohlcHidden: root.querySelector(".chart-legend__ohlc")?.hidden ?? null,
    changeHidden: root.querySelector(".chart-legend__change-group")?.hidden ?? null,
    volumeHidden: root.querySelector(".chart-legend__volume")?.hidden ?? null,
    hasDayRow: !!root.querySelector(".chart-legend__day, #lg-lastday"),
    mode: root.dataset.titleMode ?? null,
  };
});
if (
  report.statusLineToggles.title !== "NVIDIA Corp." ||
  report.statusLineToggles.titleHidden ||
  !report.statusLineToggles.logoHidden ||
  report.statusLineToggles.exchange !== "NASDAQ" ||
  !report.statusLineToggles.ohlcHidden ||
  !report.statusLineToggles.changeHidden ||
  !report.statusLineToggles.volumeHidden ||
  report.statusLineToggles.hasDayRow ||
  report.statusLineToggles.mode !== "description"
) {
  throw new Error(`Status-line toggles/title mode did not apply: ${JSON.stringify(report.statusLineToggles)}`);
}
await page.evaluate((statusLine) => window.__chart.setSettings({ statusLine }), statusLineBefore);
await page.waitForTimeout(120);
await page.evaluate(() => window.__chart.setSettings({ statusLine: { marketStatus: false } }));
await page.waitForTimeout(100);
report.statusLineExchangeToggle = await page.evaluate(() => {
  const root = document.querySelector("#legend");
  return {
    exchangeHidden: root.querySelector(".chart-legend__exchange")?.hidden ?? null,
    separatorHidden: root.querySelectorAll(".chart-legend__separator")[1]?.hidden ?? null,
  };
});
if (!report.statusLineExchangeToggle.exchangeHidden || !report.statusLineExchangeToggle.separatorHidden) {
  throw new Error(`Market/exchange toggle did not hide the venue: ${JSON.stringify(report.statusLineExchangeToggle)}`);
}
await page.evaluate((statusLine) => window.__chart.setSettings({ statusLine }), statusLineBefore);
await page.waitForTimeout(120);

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

// Selected drawing toolbar: floating, adaptive, and draggable.
await page.evaluate(() => {
  const chart = window.__chart;
  chart.selectDrawing(chart.drawings[0]?.id ?? null);
});
await page.waitForTimeout(120);
const toolbarBox = await page.locator("#drawing-toolbar").boundingBox();
if (!toolbarBox) throw new Error("Selected drawing toolbar is not visible.");
if (
  toolbarBox.x < chartBox.x - 1 ||
  toolbarBox.y < chartBox.y - 1 ||
  toolbarBox.x + toolbarBox.width > chartBox.x + chartBox.width + 1 ||
  toolbarBox.y + toolbarBox.height > chartBox.y + chartBox.height + 1
) {
  throw new Error("Drawing toolbar escaped the chart viewport.");
}
report.toolbar = await page.evaluate(() => {
  const ids = ["dtb-handle", "dtb-color", "dtb-width", "dtb-dash", "dtb-send-back", "dtb-bring-forward", "dtb-settings", "dtb-hide", "dtb-lock", "dtb-more", "dtb-delete"];
  return {
    controls: Object.fromEntries(ids.map((id) => [id, !!document.getElementById(id)])),
    textHidden: document.getElementById("dtb-text-size").getClientRects().length === 0,
    fillHidden: document.getElementById("dtb-fill").getClientRects().length === 0,
    arrowHidden: document.getElementById("dtb-arrow-size").getClientRects().length === 0,
  };
});
if (Object.values(report.toolbar.controls).some((present) => !present)) {
  throw new Error("Drawing toolbar is missing required controls.");
}
if (report.toolbar.textHidden !== true || report.toolbar.fillHidden !== true || report.toolbar.arrowHidden !== true) {
  throw new Error("Drawing toolbar did not adapt to the trend-line tool.");
}

// The toolbar is placed once; moving the drawing must not drag it along.
const toolbarPositionBeforeMove = await page.locator("#drawing-toolbar").boundingBox();
const bodyMidpoint = await page.evaluate(() => {
  const chart = window.__chart;
  const points = chart.drawings[0]?.points ?? [];
  const a = points[0] ? chart._screenForPoint(points[0]) : { x: 0, y: 0 };
  const b = points[1] ? chart._screenForPoint(points[1]) : a;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
});
await page.mouse.move(chartBox.x + bodyMidpoint.x, chartBox.y + bodyMidpoint.y);
await page.mouse.down();
await page.mouse.move(chartBox.x + bodyMidpoint.x + 48, chartBox.y + bodyMidpoint.y + 30, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(140);
const toolbarPositionAfterMove = await page.locator("#drawing-toolbar").boundingBox();
if (
  Math.abs(toolbarPositionAfterMove.x - toolbarPositionBeforeMove.x) > 0.5 ||
  Math.abs(toolbarPositionAfterMove.y - toolbarPositionBeforeMove.y) > 0.5
) {
  throw new Error("Drawing toolbar followed the drawing body instead of staying put.");
}
report.toolbarIndependence = { before: toolbarPositionBeforeMove, after: toolbarPositionAfterMove };

// Canvas anchor hover: cursor, hit state, and painted highlight.
const hoverAnchor = await page.evaluate(() => {
  const chart = window.__chart;
  const point = chart.drawings[0]?.points[0];
  return point ? chart._screenForPoint(point) : null;
});
if (!hoverAnchor) throw new Error("Missing drawing anchor for hover verification.");
const handlePixel = async (x, y) =>
  page.evaluate(({ x, y }) => {
    const chart = window.__chart;
    const canvas = document.querySelector(".atlas-canvas--drawings");
    const dpr = canvas.width / Math.max(1, chart.layout.width);
    const data = canvas.getContext("2d").getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data;
    return [...data];
  }, { x, y });
await page.mouse.move(chartBox.x + chartBox.width * 0.08, chartBox.y + chartBox.height * 0.12);
await page.waitForTimeout(100);
const normalHandlePixel = await handlePixel(hoverAnchor.x, hoverAnchor.y);
await page.mouse.move(chartBox.x + hoverAnchor.x, chartBox.y + hoverAnchor.y);
await page.waitForTimeout(120);
report.handleHover = await page.evaluate(() => ({
  hovered: window.__chart.hoveredHandle,
  cursor: getComputedStyle(document.querySelector(".atlas-canvas--overlay")).cursor,
}));
const hoveredHandlePixel = await handlePixel(hoverAnchor.x, hoverAnchor.y);
const pixelEnergy = (pixel) => (pixel?.[0] ?? 0) + (pixel?.[1] ?? 0) + (pixel?.[2] ?? 0);
if (!report.handleHover.hovered || report.handleHover.hovered.index !== 0) {
  throw new Error("Selected anchor was not hit-tested for hover.");
}
if (report.handleHover.cursor !== "default") {
  throw new Error(`Anchor hover cursor was ${report.handleHover.cursor}, expected default.`);
}
if (pixelEnergy(hoveredHandlePixel) <= pixelEnergy(normalHandlePixel) + 80) {
  throw new Error("Hovered anchor did not paint a distinct highlight.");
}
report.handleHover.normalPixel = normalHandlePixel;
report.handleHover.hoveredPixel = hoveredHandlePixel;
const bodyMidpointAfterMove = await page.evaluate(() => {
  const chart = window.__chart;
  const points = chart.drawings[0]?.points ?? [];
  const a = points[0] ? chart._screenForPoint(points[0]) : { x: 0, y: 0 };
  const b = points[1] ? chart._screenForPoint(points[1]) : a;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
});
await page.mouse.move(chartBox.x + bodyMidpointAfterMove.x, chartBox.y + bodyMidpointAfterMove.y);
await page.waitForTimeout(80);
const bodyCursor = await page.evaluate(() => getComputedStyle(document.querySelector(".atlas-canvas--overlay")).cursor);
if (bodyCursor !== "move") throw new Error(`Drawing body cursor was ${bodyCursor}, expected move.`);
await page.mouse.move(chartBox.x + chartBox.width * 0.08, chartBox.y + chartBox.height * 0.12);
await page.waitForTimeout(80);
const emptyHover = await page.evaluate(() => ({
  handle: window.__chart.hoveredHandle,
  cursor: getComputedStyle(document.querySelector(".atlas-canvas--overlay")).cursor,
}));
if (emptyHover.handle !== null || emptyHover.cursor !== "crosshair") {
  throw new Error("Empty-chart hover did not clear the anchor and restore the crosshair cursor.");
}

const handleBox = await page.locator("#dtb-handle").boundingBox();
await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
await page.mouse.down();
await page.mouse.move(handleBox.x + handleBox.width / 2 + 54, handleBox.y + handleBox.height / 2 + 36, { steps: 5 });
await page.mouse.up();
await page.waitForTimeout(80);
const draggedToolbarBox = await page.locator("#drawing-toolbar").boundingBox();
if (!draggedToolbarBox) throw new Error("Drawing toolbar disappeared after dragging.");
if (Math.abs(draggedToolbarBox.x - toolbarBox.x) < 20 && Math.abs(draggedToolbarBox.y - toolbarBox.y) < 20) {
  throw new Error("Drawing toolbar did not move when dragged by its handle.");
}
if (draggedToolbarBox.x < chartBox.x - 1 || draggedToolbarBox.y < chartBox.y - 1) {
  throw new Error("Dragged drawing toolbar left the chart viewport.");
}
report.toolbarDrag = { before: toolbarBox, after: draggedToolbarBox };

// The toolbar position is user-owned, not drawing-owned. Selecting another
// drawing must not place it near that drawing, and the position is persisted.
const toolbarPersistence = await page.evaluate(() => {
  const chart = window.__chart;
  const first = chart.drawings[0];
  if (!first) return null;
  const shellRect = document.querySelector(".chart-shell").getBoundingClientRect();
  const position = JSON.parse(localStorage.getItem("meridian:drawing-toolbar-position:v1") || "null");
  const secondId = chart.addDrawing({
    ...JSON.parse(JSON.stringify(first)),
    id: "toolbar-fixed-position-second",
  });
  return {
    firstId: first.id,
    secondId,
    shell: { left: shellRect.left, top: shellRect.top },
    position,
  };
});
if (!toolbarPersistence?.position) throw new Error("Drawing toolbar position was not persisted after dragging.");
await page.waitForTimeout(140);
const toolbarAfterSecondSelection = await page.locator("#drawing-toolbar").boundingBox();
if (!toolbarAfterSecondSelection) throw new Error("Drawing toolbar disappeared when selecting a second drawing.");
if (
  Math.abs(toolbarAfterSecondSelection.x - draggedToolbarBox.x) > 1 ||
  Math.abs(toolbarAfterSecondSelection.y - draggedToolbarBox.y) > 1
) {
  throw new Error(`Drawing toolbar moved with the newly selected drawing: ${JSON.stringify({ before: draggedToolbarBox, after: toolbarAfterSecondSelection })}`);
}
if (
  Math.abs(toolbarPersistence.position.left - (draggedToolbarBox.x - toolbarPersistence.shell.left)) > 2 ||
  Math.abs(toolbarPersistence.position.top - (draggedToolbarBox.y - toolbarPersistence.shell.top)) > 2
) {
  throw new Error(`Drawing toolbar saved position is wrong: ${JSON.stringify(toolbarPersistence)}`);
}
await page.evaluate(({ secondId, firstId }) => {
  const chart = window.__chart;
  chart.removeDrawing(secondId);
  chart.selectDrawing(firstId);
}, toolbarPersistence);
await page.waitForTimeout(100);
await page.evaluate(() => window.__chart.selectDrawing(null));
await page.waitForTimeout(100);
const toolbarHiddenWithoutSelection = await page.locator("#drawing-toolbar").isHidden();
if (!toolbarHiddenWithoutSelection) throw new Error("Drawing toolbar stayed visible without an active drawing.");
await page.evaluate((firstId) => window.__chart.selectDrawing(firstId), toolbarPersistence.firstId);
await page.waitForTimeout(120);
const toolbarAfterReselect = await page.locator("#drawing-toolbar").boundingBox();
if (!toolbarAfterReselect ||
    Math.abs(toolbarAfterReselect.x - draggedToolbarBox.x) > 1 ||
    Math.abs(toolbarAfterReselect.y - draggedToolbarBox.y) > 1) {
  throw new Error(`Drawing toolbar lost its fixed position after reselection: ${JSON.stringify({ before: draggedToolbarBox, after: toolbarAfterReselect })}`);
}
report.toolbarFixedPosition = {
  ...toolbarPersistence,
  box: toolbarAfterSecondSelection,
  hiddenWithoutSelection: toolbarHiddenWithoutSelection,
  afterReselect: toolbarAfterReselect,
};

// Toolbar style controls update live and coalesce to single commands.
await page.locator("#dtb-color").evaluate((input) => {
  input.value = "#ff0000";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
});
await page.locator("#dtb-width").selectOption("3");
await page.waitForTimeout(100);
report.drawingStyle = await page.evaluate(() => {
  const chart = window.__chart;
  const drawing = chart.drawings[0];
  return { style: drawing?.style ?? null, width: drawing?.style?.width ?? drawing?.width ?? null };
});
if (report.drawingStyle.style?.color !== "#ff0000" || report.drawingStyle.width !== 3) {
  throw new Error("Drawing toolbar style controls did not persist overrides.");
}
await page.locator("#chart-host").focus();
await page.keyboard.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
await page.waitForTimeout(80);
const widthUndo = await page.evaluate(() => window.__chart.drawings[0]?.style?.width ?? window.__chart.drawings[0]?.width ?? null);
if (widthUndo === 3) throw new Error("A toolbar style change did not undo as one command.");
await page.keyboard.press(process.platform === "darwin" ? "Meta+Shift+z" : "Control+Shift+z");
await page.waitForTimeout(80);

// Expanded settings dialog: applicable tabs only, live coordinate preview, one undo.
await page.evaluate(() => {
  const chart = window.__chart;
  chart.selectDrawing(chart.drawings[0]?.id ?? null);
});
await page.locator("#dtb-settings").click();
await page.waitForTimeout(100);
report.trendlineTabs = await page.evaluate(() => ({
  visible: [...document.querySelectorAll("#drawing-settings-dialog [data-dtab]")]
    .filter((button) => button.getClientRects().length > 0)
    .map((button) => button.dataset.dtab),
  textHidden: document.querySelector('[data-dtab="text"]')?.hidden,
  fillHidden: document.getElementById("ds-fill")?.getClientRects().length === 0,
  arrowHidden: document.getElementById("ds-arrow")?.getClientRects().length === 0,
  statsVisible: (document.querySelector("#ds-middle")?.getClientRects().length ?? 0) > 0,
  endpointsVisible: (document.querySelector("#ds-endpoint-start")?.getClientRects().length ?? 0) > 0,
}));
if (
  report.trendlineTabs.textHidden !== true ||
  report.trendlineTabs.visible.join(",") !== "style,coordinates,visibility" ||
  !report.trendlineTabs.fillHidden ||
  !report.trendlineTabs.arrowHidden ||
  !report.trendlineTabs.statsVisible ||
  !report.trendlineTabs.endpointsVisible
) {
  throw new Error("Trend-line settings exposed irrelevant tabs or fields.");
}
await page.locator('[data-dtab="coordinates"]').click();
const coordinateBefore = await page.evaluate(() => {
  const drawing = window.__chart.drawings[0];
  return { t: drawing.points[0].t, price: drawing.points[0].price };
});
const nextTime = new Date(coordinateBefore.t + 86_400_000).toISOString().slice(0, 16);
await page.locator('[data-anchor-time="0"]').fill(nextTime);
await page.locator('[data-anchor-price="0"]').fill(String(coordinateBefore.price + 5));
await page.waitForTimeout(120);
const coordinatePreview = await page.evaluate(() => {
  const drawing = window.__chart.drawings[0];
  return { t: drawing.points[0].t, price: drawing.points[0].price };
});
if (coordinatePreview.t === coordinateBefore.t || coordinatePreview.price === coordinateBefore.price) {
  throw new Error("Coordinate edits did not preview before commit.");
}
await page.locator("#ds-done").click();
await page.waitForTimeout(100);
const coordinateCommitted = await page.evaluate(() => {
  const drawing = window.__chart.drawings[0];
  return { t: drawing.points[0].t, price: drawing.points[0].price };
});
if (coordinateCommitted.t !== Date.parse(`${nextTime}:00Z`) || coordinateCommitted.price !== coordinateBefore.price + 5) {
  throw new Error("Coordinate edits did not commit to the drawing.");
}
await page.locator("#chart-host").focus();
await page.keyboard.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
await page.waitForTimeout(100);
const coordinateUndo = await page.evaluate(() => {
  const drawing = window.__chart.drawings[0];
  return { t: drawing.points[0].t, price: drawing.points[0].price };
});
if (coordinateUndo.t !== coordinateBefore.t || coordinateUndo.price !== coordinateBefore.price) {
  throw new Error("Coordinate edits did not undo as one coalesced command.");
}
await page.keyboard.press(process.platform === "darwin" ? "Meta+Shift+z" : "Control+Shift+z");
await page.waitForTimeout(100);

// Locked drawings cannot be edited or deleted from the toolbar.
await page.evaluate(() => {
  const chart = window.__chart;
  chart.selectDrawing(chart.drawings[0]?.id ?? null);
});
await page.locator("#dtb-lock").click();
await page.waitForTimeout(80);
report.lockedDrawing = await page.evaluate(() => {
  const chart = window.__chart;
  const id = chart.drawings[0]?.id;
  const drawing = chart.drawings[0];
  const editRejected = chart.previewDrawing(id, { style: { width: 6 } }) === false;
  chart.deleteSelected();
  const stillThere = chart.drawings.some((item) => item.id === id);
  return { locked: drawing.locked === true, editRejected, stillThere, deleteDisabled: document.getElementById("dtb-delete")?.disabled };
});
if (!report.lockedDrawing.locked || !report.lockedDrawing.editRejected || !report.lockedDrawing.stillThere || !report.lockedDrawing.deleteDisabled) {
  throw new Error("Locked drawing could be edited or deleted.");
}
await page.locator("#dtb-lock").click();
await page.waitForTimeout(80);

// Hidden drawings are skipped by canvas hit testing.
await page.locator("#dtb-hide").click();
await page.waitForTimeout(80);
report.hiddenDrawing = await page.evaluate(() => {
  const chart = window.__chart;
  const drawing = chart.drawings[0];
  const point = chart._screenForPoint(drawing.points[0]);
  chart.selectDrawing(null);
  return { hidden: drawing.hidden === true, point };
});
if (!report.hiddenDrawing.hidden) throw new Error("Drawing toolbar did not hide the drawing.");
await page.mouse.click(chartBox.x + report.hiddenDrawing.point.x, chartBox.y + report.hiddenDrawing.point.y);
await page.waitForTimeout(100);
const hiddenSelection = await page.evaluate(() => window.__chart.selectedId);
if (hiddenSelection !== null) throw new Error("A hidden drawing was hit-testable.");
await page.evaluate(() => {
  const chart = window.__chart;
  chart.updateDrawing(chart.drawings[0].id, { hidden: false });
});

// Chart context menu and searchable shortcuts help.
await page.locator("#chart-host").focus();
await page.mouse.click(centerX, centerY, { button: "right" });
await page.waitForTimeout(120);
report.contextChart = await page.evaluate(() => ({
  open: !!document.querySelector(".context-menu"),
  groups: [...document.querySelectorAll(".context-menu .context-menu__group-title")].map((node) => node.textContent),
  labels: [...document.querySelectorAll(".context-menu .context-menu__label")].map((node) => node.textContent),
  hints: [...document.querySelectorAll(".context-menu .context-menu__hint")].map((node) => node.textContent).filter(Boolean),
}));
if (!report.contextChart.open || !report.contextChart.groups.includes("Chart")) {
  throw new Error("Right-click did not open the chart context menu.");
}
for (const label of ["Reset view", "Chart settings…", "Single chart layout"]) {
  if (!report.contextChart.labels.includes(label)) throw new Error(`Chart context menu is missing "${label}".`);
}
if (report.contextChart.groups.includes("Studies") || report.contextChart.groups.includes("Indicator pane") ||
    report.contextChart.labels.some((label) => label === "Add indicator" || label === "Move to" || label === "Pin to scale" || label.startsWith("Settings for "))) {
  throw new Error(`Chart context menu leaked indicator actions: ${JSON.stringify(report.contextChart)}`);
}
await page.screenshot({ path: path.join(root, "dist/shot-context-menu.png"), fullPage: false });
await page.keyboard.press("Escape");
await page.waitForTimeout(80);
if (await page.evaluate(() => !!document.querySelector(".context-menu"))) throw new Error("Escape did not close the context menu.");

await page.locator("#chart-host").focus();
await page.keyboard.press("?");
await page.waitForTimeout(140);
report.helpOverlay = await page.evaluate(() => ({
  open: !document.querySelector("#help-modal").hidden,
  focused: document.activeElement?.id ?? null,
  count: document.querySelector("#shortcut-count")?.textContent,
  rows: document.querySelectorAll(".shortcut-row").length,
}));
if (!report.helpOverlay.open || report.helpOverlay.focused !== "shortcut-search") {
  throw new Error("Keyboard help did not open with the search field focused.");
}
if (!report.helpOverlay.count?.includes("of") || report.helpOverlay.rows < 40) {
  throw new Error("Keyboard help did not render the full shortcut map.");
}
await page.locator("#shortcut-search").fill("zoom");
await page.waitForTimeout(80);
report.helpFilter = await page.evaluate(() => ({
  labels: [...document.querySelectorAll(".shortcut-row__label")].map((node) => node.textContent),
  tool: window.__chart.tool,
}));
if (!report.helpFilter.labels.includes("Zoom in") || !report.helpFilter.labels.includes("Zoom out")) {
  throw new Error("Shortcut search did not filter to the zoom bindings.");
}
if (report.helpFilter.tool !== "cursor") throw new Error("Typing in shortcut search triggered a chart tool.");
await page.screenshot({ path: path.join(root, "dist/shot-help.png"), fullPage: false });
await page.keyboard.press("Escape");
await page.waitForTimeout(80);
if (!(await page.evaluate(() => document.querySelector("#help-modal").hidden))) {
  throw new Error("Escape did not close the shortcut help.");
}

// Study library: add and remove Bollinger Bands through generic instances.
await page.locator("#indicators-btn").click();
await page.waitForTimeout(80);
await page.locator("#study-select").selectOption("bollinger");
await page.locator("#add-study-btn").click();
await page.waitForTimeout(150);
await page.screenshot({ path: path.join(root, "dist/shot-popover.png"), fullPage: false });
report.afterBB = await state();
await page.screenshot({ path: path.join(root, "dist/shot-bb.png"), fullPage: false });
const bbId = await page.evaluate(() =>
  window.__chart.getStudyEvaluations().find((item) => item.instance.type === "bollinger")?.instance.id ?? null,
);
if (!bbId) throw new Error("Study library did not add Bollinger Bands.");
await page.locator(`[data-study-remove="${bbId}"]`).click();
await page.waitForTimeout(140);
const afterLibraryOff = await page.evaluate(() => ({
  bollinger: window.__chart.getStudyEvaluations().filter((item) => item.instance.type === "bollinger").length,
  legacyStudies: "studies" in window.__chart ? typeof window.__chart.studies : "missing",
}));
await page.locator("#study-select").selectOption("bollinger");
await page.locator("#add-study-btn").click();
await page.waitForTimeout(160);
const afterLibraryOn = await page.evaluate(() => ({
  bollinger: window.__chart.getStudyEvaluations().filter((item) => item.instance.type === "bollinger").length,
  rows: [...document.querySelectorAll(".pane-chrome__indicators .legend__study")]
    .filter((node) => node.innerText.includes("BB")).length,
}));
report.studyLibraryToggle = { afterLibraryOff, afterLibraryOn };
if (afterLibraryOff.bollinger !== 0 || afterLibraryOff.legacyStudies !== "missing" ||
    afterLibraryOn.bollinger !== 1 || afterLibraryOn.rows !== 1) {
  throw new Error(`Study library did not remove/add exactly one study: ${JSON.stringify(report.studyLibraryToggle)}`);
}
await page.locator("#close-indicators").click();
await page.waitForTimeout(80);

// Bollinger fill overrides are per plot and survive apply.
await page.locator("#indicators-btn").click();
await page.locator('[aria-label="Settings for Bollinger Bands"]').click();
await selectStudyTab(page, "style");
await page.locator('[data-plot-fill-color="upper"]').evaluate((input) => { input.value = "#123456"; });
await page.locator('[data-plot-fill-opacity="upper"]').fill("0.35");
await page.locator("#apply-study-settings").click();
await page.waitForTimeout(160);
report.bollingerFill = await page.evaluate(() => {
  const chart = window.__chart;
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.type === "bollinger");
  return evaluation?.instance.plots?.upper ?? null;
});
if (report.bollingerFill?.fillColor !== "#123456" || report.bollingerFill?.fillOpacity !== 0.35) {
  throw new Error("Per-plot fill overrides did not apply to Bollinger Bands.");
}

// Reset restores schema defaults in the draft; Cancel leaves the live instance alone.
await page.locator("#indicators-btn").click();
await page.locator('[aria-label="Settings for Bollinger Bands"]').click();
await page.locator('[data-study-input="length"]').fill("30");
await page.locator("#reset-study-settings").click();
if (await page.locator('[data-study-input="length"]').inputValue() !== "20") {
  throw new Error("Study settings reset did not restore schema defaults.");
}
await page.locator("#cancel-study-settings").click();
await page.waitForTimeout(80);
report.bollingerCancel = await page.evaluate(() => {
  const chart = window.__chart;
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.type === "bollinger");
  return {
    length: evaluation?.instance.inputs.length,
    fillColor: evaluation?.instance.plots?.upper?.fillColor,
  };
});
if (report.bollingerCancel.length !== 20 || report.bollingerCancel.fillColor !== "#123456") {
  throw new Error("Cancel or Reset mutated the live study instance.");
}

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

// Volume is a generic study instance, but it renders in the main chart's
// lower band with its own normalization rather than a separate pane.
report.volumeStudy = await page.evaluate(() => {
  const chart = window.__chart;
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.type === "volume");
  const main = chart.layout?.main ?? null;
  return {
    id: evaluation?.instance.id ?? null,
    pane: evaluation?.instance.pane ?? evaluation?.definition.pane ?? null,
    scale: evaluation?.instance.scale ?? evaluation?.definition.scale ?? null,
    bandDefinition: evaluation?.definition.band ?? false,
    slotWidth: evaluation?.definition.plots[0]?.slotWidth ?? null,
    slotGap: evaluation?.definition.plots[0]?.slotGap ?? null,
    inputs: evaluation?.instance.inputs ?? null,
    hasStudyPane: evaluation ? chart.layout?.studyPanes.some((pane) => pane.id === evaluation.instance.id) ?? false : false,
    band: main && chart.layout
      ? {
          top: main.bottom - chart.layout.volumeHeight,
          bottom: main.bottom,
          height: chart.layout.volumeHeight,
          mainTop: main.top,
          mainBottom: main.bottom,
        }
      : null,
  };
});
if (!report.volumeStudy.id || report.volumeStudy.pane !== "main" || report.volumeStudy.scale !== "volume" ||
    !report.volumeStudy.bandDefinition || report.volumeStudy.hasStudyPane ||
    report.volumeStudy.slotWidth !== true || report.volumeStudy.slotGap !== 1) {
  throw new Error(`Volume did not resolve to the main chart band: ${JSON.stringify(report.volumeStudy)}`);
}
if (!report.volumeStudy.band || report.volumeStudy.band.top <= report.volumeStudy.band.mainTop ||
    report.volumeStudy.band.bottom !== report.volumeStudy.band.mainBottom) {
  throw new Error("Volume band geometry is not inside the main chart pane.");
}
await page.locator("#indicators-btn").click();
await page.locator(`[data-study-id="${report.volumeStudy.id}"] [data-study-settings]`).click();
if (await page.locator('[data-settings-section="inputs"]').count() !== 1 ||
    await page.locator('[data-settings-section="style"]').count() !== 1 ||
    await page.locator('[data-settings-section="output"]').count() !== 1 ||
    await page.locator('[data-settings-section="visibility"]').count() !== 1 ||
    await page.locator('[data-settings-section="pane"]').count() !== 1 ||
    await page.locator('[data-settings-section="scale"]').count() !== 1 ||
    await page.locator("[data-study-tab]").count() !== 3) {
  throw new Error("Study settings dialog is missing its three tabs or generated sections.");
}
await selectStudyTab(page, "visibility");
if (!(await page.locator("[data-study-scale]").isDisabled())) {
  throw new Error("Volume's band scale should be locked to its internal normalization.");
}
// Applying style without touching the color keeps direction coloring active.
await selectStudyTab(page, "style");
await page.locator('[data-plot-opacity="volume"]').fill("0.8");
await page.locator("#apply-study-settings").click();
await page.waitForTimeout(140);
report.volumeDirectional = await page.evaluate((id) => {
  const chart = window.__chart;
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
  return {
    color: evaluation?.instance.plots?.volume?.color,
    colorByDirection: evaluation?.instance.inputs.colorByDirection,
    opacity: evaluation?.instance.plots?.volume?.opacity,
  };
}, report.volumeStudy.id);
if (report.volumeDirectional.color !== undefined || report.volumeDirectional.colorByDirection !== true ||
    report.volumeDirectional.opacity !== 0.8) {
  throw new Error("Applying volume style without a color change disabled direction colors.");
}
await page.screenshot({ path: path.join(root, "dist/shot-volume-band-directional.png"), fullPage: false });
await page.locator("#indicators-btn").click();
await page.locator(`[data-study-id="${report.volumeStudy.id}"] [data-study-settings]`).click();
await selectStudyTab(page, "style");
await page.locator('[data-plot-color="volume"]').evaluate((input) => { input.value = "#ff0000"; });
await page.locator('[data-plot-width="volume"]').fill("4");
await page.locator('[data-plot-opacity="volume"]').fill("0.6");
await page.locator('[data-plot-visible="volume"]').uncheck({ force: true });
await page.locator("#apply-study-settings").click();
await page.waitForTimeout(160);
report.volumeStyle = await page.evaluate((id) => {
  const chart = window.__chart;
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
  return {
    color: evaluation?.instance.plots?.volume?.color,
    width: evaluation?.instance.plots?.volume?.width,
    opacity: evaluation?.instance.plots?.volume?.opacity,
    plotVisible: evaluation?.instance.plots?.volume?.visible,
    legend: [...document.querySelectorAll(".pane-chrome__indicators .legend__study")].find((node) => node.dataset.studyId === id)?.innerText ?? null,
    hiddenLegendPlots: document.querySelectorAll(".pane-chrome__indicators .legend__study-plot.is-hidden").length,
  };
}, report.volumeStudy.id);
if (report.volumeStyle.color !== "#ff0000" || report.volumeStyle.width !== 4 ||
    report.volumeStyle.opacity !== 0.6 || report.volumeStyle.plotVisible !== false) {
  throw new Error("Volume plot style did not round trip through the settings dialog.");
}
if (!report.volumeStyle.legend?.includes("VOL") || report.volumeStyle.hiddenLegendPlots !== 1) {
  throw new Error("Hidden volume plot lost its legend row/state.");
}
await page.screenshot({ path: path.join(root, "dist/shot-volume-band-hidden-plot.png"), fullPage: false });

// The generic system still supports separate panes for volume when explicitly
// requested, but the default and restored contract is the main-pane band.
await page.locator("#indicators-btn").click();
await page.locator(`[data-study-id="${report.volumeStudy.id}"] [data-study-settings]`).click();
await selectStudyTab(page, "visibility");
await page.locator("[data-study-pane]").selectOption("separate");
await page.locator("#apply-study-settings").click();
await page.waitForTimeout(180);
const separateVolume = await page.evaluate((id) => {
  const chart = window.__chart;
  return {
    hasPane: chart.layout?.studyPanes.some((pane) => pane.id === id) ?? false,
    bandHeight: chart.layout?.volumeHeight ?? 0,
  };
}, report.volumeStudy.id);
if (!separateVolume.hasPane) {
  throw new Error("Explicit separate volume placement did not create a generic study pane.");
}
await page.locator("#indicators-btn").click();
await page.locator(`[data-study-id="${report.volumeStudy.id}"] [data-study-settings]`).click();
await selectStudyTab(page, "visibility");
await page.locator("[data-study-pane]").selectOption("main");
await selectStudyTab(page, "style");
await page.locator('[data-plot-visible="volume"]').check({ force: true });
await page.locator("#apply-study-settings").click();
await page.waitForTimeout(180);
const restoredBand = await page.evaluate((id) => {
  const chart = window.__chart;
  const main = chart.layout?.main;
  return {
    hasStudyPane: chart.layout?.studyPanes.some((pane) => pane.id === id) ?? false,
    bandInsideMain: !!main && !!chart.layout && chart.layout.main.bottom - chart.layout.volumeHeight > main.top,
  };
}, report.volumeStudy.id);
if (restoredBand.hasStudyPane || !restoredBand.bandInsideMain) {
  throw new Error("Returning volume to the main pane did not restore the band.");
}
await page.screenshot({ path: path.join(root, "dist/shot-volume-band.png"), fullPage: false });

// Bounded/percent/volume scales must never change the main price autoscale.
await page.evaluate(() => {
  if (!window.__chart.getStudyEvaluations().some((item) => item.instance.type === "rsi")) {
    window.__chart.addStudy("rsi");
  }
});
await page.waitForTimeout(140);
report.scaleIsolation = await page.evaluate(async () => {
  const chart = window.__chart;
  const rsi = chart.getStudyEvaluations().find((item) => item.instance.type === "rsi");
  const before = { min: chart.priceScale.min, max: chart.priceScale.max };
  const warnings = chart.updateStudyConfig(rsi.instance.id, { pane: "main", scale: "bounded" });
  const isolated = chart.getStudyEvaluations().find((item) => item.instance.id === rsi.instance.id);
  const isolatedPane = isolated?.instance.pane;
  const isolatedScale = isolated?.instance.scale;
  chart.updateStudyConfig(rsi.instance.id, { pane: "separate", scale: "percent" });
  chart.invalidate("full");
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const after = { min: chart.priceScale.min, max: chart.priceScale.max };
  return {
    warnings,
    pane: isolatedPane,
    scale: isolatedScale,
    hasPane: chart.layout?.studyPanes.some((pane) => pane.id === rsi.instance.id) ?? false,
    before,
    after,
  };
});
if (!report.scaleIsolation.warnings.some((warning) => warning.includes("main price scale")) ||
    report.scaleIsolation.pane !== "separate" ||
    report.scaleIsolation.scale !== "bounded" ||
    !report.scaleIsolation.hasPane) {
  throw new Error("Incompatible main-pane scale was not isolated with a warning.");
}
if (Math.abs(report.scaleIsolation.before.min - report.scaleIsolation.after.min) > 1e-6 ||
    Math.abs(report.scaleIsolation.before.max - report.scaleIsolation.after.max) > 1e-6) {
  throw new Error("A separate-pane scale change corrupted the main price scale.");
}

// Remove the default volume study, then add it back from the library.
const mainScaleBeforeVolumeRemoval = await page.evaluate(() => ({
  min: window.__chart.priceScale.min,
  max: window.__chart.priceScale.max,
}));
await page.locator("#indicators-btn").click();
await page.locator(`[data-study-remove="${report.volumeStudy.id}"]`).click();
await page.waitForTimeout(140);
const removedVolume = await page.evaluate(() => ({
  hasVolume: window.__chart.getStudyEvaluations().some((item) => item.instance.type === "volume"),
  hasPane: window.__chart.layout?.studyPanes.some((pane) => pane.title === "VOL") ?? false,
  hasBand: (window.__chart.layout?.volumeHeight ?? 0) > 0 && window.__chart.getStudyEvaluations().every((item) => item.instance.type !== "volume"),
}));
if (removedVolume.hasVolume || removedVolume.hasPane) throw new Error("Generic volume study could not be removed.");
await page.locator("#study-select").selectOption("volume");
await page.locator("#add-study-btn").click();
await page.waitForTimeout(180);
report.reAddedVolume = await page.evaluate(() => {
  const chart = window.__chart;
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.type === "volume");
  return {
    id: evaluation?.instance.id ?? null,
    pane: evaluation?.instance.pane ?? evaluation?.definition.pane ?? null,
    scale: evaluation?.instance.scale ?? evaluation?.definition.scale ?? null,
    hasStudyPane: evaluation ? chart.layout?.studyPanes.some((pane) => pane.id === evaluation.instance.id) ?? false : false,
    legend: [...document.querySelectorAll(".pane-chrome__indicators .legend__study")].find((node) => node.dataset.studyId === evaluation?.instance.id)?.innerText ?? null,
  };
});
if (!report.reAddedVolume.id || report.reAddedVolume.pane !== "main" || report.reAddedVolume.scale !== "volume" ||
    report.reAddedVolume.hasStudyPane || !report.reAddedVolume.legend?.includes("VOL")) {
  throw new Error("Re-added volume did not restore the main-pane band and legend row.");
}
await page.locator(`[data-study-id="${report.reAddedVolume.id}"] [data-study-settings]`).click();
await selectStudyTab(page, "style");
await page.locator('[data-plot-color="volume"]').evaluate((input) => { input.value = "#00ff00"; });
await page.locator('[data-plot-width="volume"]').fill("2");
await page.locator('[data-plot-opacity="volume"]').fill("0.75");
await page.locator("#apply-study-settings").click();
await page.waitForTimeout(180);
report.volumeAutoscale = await page.evaluate((before) => {
  const after = { min: window.__chart.priceScale.min, max: window.__chart.priceScale.max };
  return {
    before,
    after,
    unchanged: Math.abs(before.min - after.min) <= 1e-6 && Math.abs(before.max - after.max) <= 1e-6,
  };
}, mainScaleBeforeVolumeRemoval);
if (!report.volumeAutoscale.unchanged) {
  throw new Error(`Volume add/remove changed the main price autoscale: ${JSON.stringify(report.volumeAutoscale)}`);
}
report.reAddedVolume.plots = await page.evaluate((id) => {
  const chart = window.__chart;
  return chart.getStudyEvaluations().find((item) => item.instance.id === id)?.instance.plots ?? null;
}, report.reAddedVolume.id);
if (report.reAddedVolume.plots?.volume?.color !== "#00ff00" ||
    report.reAddedVolume.plots?.volume?.width !== 2 ||
    report.reAddedVolume.plots?.volume?.opacity !== 0.75) {
  throw new Error("Re-added volume style did not persist to the instance.");
}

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
await selectStudyTab(page, "inputs");
await page.locator('[data-study-input="fast"]').fill("8");
await selectStudyTab(page, "style");
await page.locator('[data-plot-color="histogram"]').evaluate((input) => {
  input.value = "#ff0000";
});
await page.locator('[data-plot-width="histogram"]').fill("3");
await page.locator('[data-plot-type="macd"]').selectOption("columns");
await page.locator('[data-plot-type="signal"]').selectOption("line-breaks");
await page.locator('[data-plot-type="histogram"]').selectOption("columns");
await selectStudyTab(page, "visibility");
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
    types: {
      macd: evaluation?.instance.plots?.macd?.type,
      signal: evaluation?.instance.plots?.signal?.type,
      histogram: evaluation?.instance.plots?.histogram?.type,
    },
    visible: evaluation?.instance.visible,
    panes: chart.layout?.studyPanes.length ?? 0,
  };
}, report.genericStudy.macdId);
if (report.studySettings.fast !== 8 || report.studySettings.color !== "#ff0000" || report.studySettings.width !== 3 ||
    report.studySettings.types.macd !== "columns" || report.studySettings.types.signal !== "line-breaks" ||
    report.studySettings.types.histogram !== "columns" ||
    report.studySettings.visible !== false || report.studySettings.panes !== report.genericStudy.panes.length) {
  throw new Error(`Study settings did not apply to inputs/style/visibility/types: ${JSON.stringify(report.studySettings)}`);
}
await page.locator("#indicators-btn").click();
await page.waitForTimeout(80);
await page.locator('[aria-label="Settings for MACD"]').click();
await selectStudyTab(page, "visibility");
await page.locator("[data-study-visible]").evaluate((input) => {
  input.checked = true;
});
await page.locator("#apply-study-settings").click();
await page.waitForTimeout(180);
const studyPaneCount = await page.evaluate(() => window.__chart.layout?.studyPanes.length ?? 0);
if (studyPaneCount !== report.genericStudy.panes.length) throw new Error("Hiding/re-enabling a study changed its pane ownership.");
await expectStudySettingsAt(await studyPoint(report.genericStudy.macdId, "pane"), "MACD");
report.macdDoubleClick = true;
await page.locator("#indicators-btn").click();
await page.waitForTimeout(80);
await page.locator('[aria-label="Remove MACD"]').click();
await page.waitForTimeout(120);
const afterStudyRemove = await page.evaluate((macdId) => window.__chart.getStudyEvaluations().some((item) => item.instance.id === macdId), report.genericStudy.macdId);
if (afterStudyRemove) throw new Error("Generic study removal failed.");
await page.locator("#close-indicators").click();
await page.waitForTimeout(100);

// Duplicate instances of one type get distinct legend rows and settings targets.
await page.locator("#indicators-btn").click();
await page.locator("#study-select").selectOption("sma");
await page.locator("#add-study-btn").click();
await page.waitForTimeout(140);
report.duplicateStudy = await page.evaluate(() => {
  const chart = window.__chart;
  const smas = chart.getStudyEvaluations().filter((item) => item.instance.type === "sma");
  const labels = [...document.querySelectorAll(".pane-chrome__indicators .legend__study")]
    .filter((node) => smas.some((item) => item.instance.id === node.dataset.studyId))
    .map((node) => node.innerText);
  return { ids: smas.map((item) => item.instance.id), labels, panes: chart.layout?.studyPanes.length ?? 0 };
});
if (new Set(report.duplicateStudy.ids).size !== report.duplicateStudy.ids.length) {
  throw new Error("Duplicate study instances collided on id.");
}
if (new Set(report.duplicateStudy.labels).size !== report.duplicateStudy.labels.length) {
  throw new Error("Duplicate study instances shared a legend label.");
}
await page.locator(`[data-study-remove="${report.duplicateStudy.ids.at(-1)}"]`).click();
await page.waitForTimeout(100);
await page.locator("#close-indicators").click();
await page.waitForTimeout(80);

// The schema-generated settings surface is consistent for the common studies.
report.settingsCoverage = [];
for (const type of ["sma", "bollinger", "rsi", "macd", "volume", "vpvr", "vwap"]) {
  await page.locator("#indicators-btn").click();
  await page.locator("#study-select").selectOption(type);
  await page.locator("#add-study-btn").click();
  await page.waitForTimeout(120);
  const id = await page.evaluate((studyType) => {
    const chart = window.__chart;
    const matches = chart.getStudyEvaluations().filter((item) => item.instance.type === studyType);
    return matches.at(-1)?.instance.id ?? null;
  }, type);
  if (!id) throw new Error(`Could not add ${type} for settings coverage.`);
  await page.locator(`[data-study-id="${id}"] [data-study-settings]`).click();
  const coverage = await page.evaluate((studyId) => {
    const chart = window.__chart;
    const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === studyId);
    return {
      tabs: [...document.querySelectorAll("[data-study-tab]")].map((node) => node.dataset.studyTab),
      sections: [...document.querySelectorAll("[data-settings-section]")].map((node) => node.dataset.settingsSection),
      inputs: document.querySelectorAll("[data-study-input]").length,
      expectedInputs: evaluation?.definition.inputs.length ?? -1,
      plots: document.querySelectorAll("[data-plot-id]").length,
      expectedPlots: evaluation?.definition.plots.length ?? -1,
      fillControls: document.querySelectorAll("[data-plot-fill-color]").length,
      expectedFills: evaluation?.definition.fills?.length ?? 0,
    };
  }, id);
  if (coverage.tabs.join(",") !== "inputs,style,visibility" ||
      coverage.sections.join(",") !== "inputs,style,output,visibility,pane,scale" ||
      coverage.inputs !== coverage.expectedInputs ||
      coverage.plots !== coverage.expectedPlots ||
      coverage.fillControls !== coverage.expectedFills) {
    throw new Error(`Settings coverage mismatch for ${type}: ${JSON.stringify(coverage)}`);
  }
  report.settingsCoverage.push({ type, ...coverage });
  await page.locator("#cancel-study-settings").click();
  await page.waitForTimeout(60);
  await page.locator("#indicators-btn").click();
  await page.locator(`[data-study-remove="${id}"]`).click();
  await page.waitForTimeout(80);
  await page.locator("#close-indicators").click();
  await page.waitForTimeout(60);
}

// Explicit per-plot renderer contract: one EMA plot cycles through every
// user-facing type while the indicator-level output settings stay shared.
await page.locator("#indicators-btn").click();
await page.locator("#study-select").selectOption("ema");
await page.locator("#add-study-btn").click();
await page.waitForTimeout(140);
const emaId = await page.evaluate(() => {
  const chart = window.__chart;
  return chart.getStudyEvaluations().find((item) => item.instance.type === "ema")?.instance.id ?? null;
});
if (!emaId) throw new Error("Could not add EMA for plot renderer coverage.");

// A streaming bar update must recalculate studies before the next frame.
report.pushBar = await page.evaluate((id) => {
  const chart = window.__chart;
  const last = chart.store.last();
  const before = window.__studySeries(chart.getStudyEvaluations().find((item) => item.instance.id === id), "ema").at(-1) ?? null;
  if (!last) return { before, after: null, restored: null };
  const next = {
    ...last,
    o: last.c,
    c: last.c + 5,
    h: Math.max(last.h, last.c + 5),
    l: Math.min(last.l, last.c),
  };
  chart.pushBar(next);
  const after = window.__studySeries(chart.getStudyEvaluations().find((item) => item.instance.id === id), "ema").at(-1) ?? null;
  chart.pushBar(last);
  const restored = window.__studySeries(chart.getStudyEvaluations().find((item) => item.instance.id === id), "ema").at(-1) ?? null;
  return { before, after, restored };
}, emaId);
if (report.pushBar.before == null || report.pushBar.after == null ||
    report.pushBar.after === report.pushBar.before || report.pushBar.restored !== report.pushBar.before) {
  throw new Error(`Streaming bar push did not recalculate/restore studies: ${JSON.stringify(report.pushBar)}`);
}

async function studyPoint(id, region = "auto") {
  return page.evaluate(({ studyId, region: area }) => {
    const chart = window.__chart;
    const layout = chart.layout;
    if (!layout) return null;
    const rect = chart.host.getBoundingClientRect();
    const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === studyId);
    if (!evaluation) return null;
    const local = (x, y) => ({
      x: rect.left + x,
      y: rect.top + y,
      localX: x,
      localY: y,
      hit: chart.hitTestStudy({ x, y }),
    });
    if (area === "axis") {
      const label = chart.getStudyPriceLabels().find((item) => item.studyId === studyId);
      if (!label) return null;
      return local(Math.min(layout.plotRight + 18, layout.width - 8), label.y);
    }
    if (area === "pane" || area === "band") {
      const pane = area === "pane"
        ? layout.studyPanes.find((item) => item.id === studyId)
        : { top: layout.main.bottom - layout.volumeHeight, bottom: layout.main.bottom };
      if (!pane) return null;
      for (let y = pane.top + 32; y <= pane.bottom - 2; y += 2) {
        for (let x = 4; x <= layout.plotRight - 4; x += 6) {
          const point = local(x, y);
          if (point.hit?.studyId === studyId) return point;
        }
      }
      return null;
    }
    const plot = evaluation.definition.plots[0];
    if (!plot || evaluation.error) return null;
    const values = window.__studySeries(evaluation, plot.id);
    let index = Math.max(0, Math.floor((chart.visible.from + chart.visible.to) / 2));
    let value = values[chart.preparedSeries.studyIndexAt(index)] ?? null;
    while (value == null && index > chart.visible.from) {
      index -= 1;
      value = values[chart.preparedSeries.studyIndexAt(index)] ?? null;
    }
    if (value == null) return null;
    const x = chart.timeScale.xForIndex(index);
    const y = plot.type === "columns" || plot.type === "histogram"
      ? (chart.priceScale.toY(value) + chart.priceScale.toY(0)) / 2
      : chart.priceScale.toY(value);
    return local(x, y);
  }, { studyId: id, region });
}

async function expectStudySettingsAt(point, expectedTitle) {
  if (!point?.hit) throw new Error(`No study hit point for ${expectedTitle}`);
  await page.mouse.dblclick(point.x, point.y);
  await page.waitForTimeout(160);
  const state = await page.evaluate(() => ({
    open: !document.querySelector("#study-settings")?.hidden,
    title: document.querySelector("#study-settings-title")?.textContent ?? "",
  }));
  if (!state.open || state.title !== expectedTitle) {
    throw new Error(`Double-click did not open ${expectedTitle} settings: ${JSON.stringify(state)}`);
  }
  await page.locator("#cancel-study-settings").click();
  await page.waitForTimeout(80);
}

// Baseline double-click: EMA line, RSI separate pane, and volume band.
const emaLinePoint = await studyPoint(emaId, "auto");
if (emaLinePoint?.hit?.plotId !== "ema") {
  throw new Error(`EMA line hit-test missed: ${JSON.stringify(emaLinePoint?.hit ?? null)}`);
}
await expectStudySettingsAt(emaLinePoint, "Exponential Moving Average");
report.doubleClick = { ema: emaLinePoint.hit };
const rsiId = await page.evaluate(() =>
  window.__chart.getStudyEvaluations().find((item) => item.instance.type === "rsi")?.instance.id ?? null,
);
await expectStudySettingsAt(await studyPoint(rsiId, "pane"), "Relative Strength Index");
const volumeId = await page.evaluate(() =>
  window.__chart.getStudyEvaluations().find((item) => item.instance.type === "volume")?.instance.id ?? null,
);
await expectStudySettingsAt(await studyPoint(volumeId, "band"), "Volume");
// A single click must not open study settings.
const singlePoint = await studyPoint(emaId, "auto");
await page.mouse.click(singlePoint.x, singlePoint.y);
await page.waitForTimeout(80);
if (await page.locator("#study-settings").isVisible()) {
  throw new Error("Single click opened study settings.");
}

report.plotTypes = [];
for (const plotType of ["histogram", "columns", "cross", "circles", "area", "area-breaks", "stepline", "line-breaks", "step-breaks", "step-diamonds"]) {
  await page.locator("#indicators-btn").click();
  await page.locator(`[data-study-id="${emaId}"] [data-study-settings]`).click();
  await selectStudyTab(page, "style");
  await page.locator(`[data-plot-type="ema"]`).selectOption(plotType);
  await page.locator("#apply-study-settings").click();
  await page.waitForTimeout(120);
  const current = await page.evaluate((id) => {
    const chart = window.__chart;
    const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
    return {
      type: evaluation?.instance.plots?.ema?.type,
      errors: chart.getStudyEvaluations().filter((item) => item.error).length,
      frameMs: chart.stats.frameMs,
    };
  }, emaId);
  report.plotTypes.push({ plotType, ...current });
  if (current.type !== plotType || current.errors !== 0) {
    throw new Error(`Plot type ${plotType} did not apply cleanly: ${JSON.stringify(current)}`);
  }
  await page.screenshot({ path: path.join(root, `dist/shot-plot-${plotType}.png`), fullPage: false });
}

// A scalar plot may switch to marker/chars but not to OHLC/candle or
// source-color outputs. Marker shape/location/size/offset persist.
await page.locator("#indicators-btn").click();
await page.locator(`[data-study-id="${emaId}"] [data-study-settings]`).click();
await selectStudyTab(page, "style");
const emaTypeOptions = await page.locator('[data-plot-type="ema"] option').evaluateAll((options) =>
  options.map((option) => option.value)
);
if (emaTypeOptions.includes("candle") || emaTypeOptions.includes("ohlc") ||
    emaTypeOptions.includes("bgcolor") || emaTypeOptions.includes("barcolor") ||
    !emaTypeOptions.includes("marker") || !emaTypeOptions.includes("chars")) {
  throw new Error(`Scalar plot exposed incompatible renderers: ${JSON.stringify(emaTypeOptions)}`);
}
await page.locator('[data-plot-type="ema"]').selectOption("marker");
if (!(await page.locator('[data-plot-marker-shape="ema"]').isVisible()) ||
    !(await page.locator('[data-plot-marker-location="ema"]').isVisible())) {
  throw new Error("Marker renderer did not expose shape/location controls.");
}
await page.locator('[data-plot-marker-shape="ema"]').selectOption("arrow_up");
await page.locator('[data-plot-marker-location="ema"]').selectOption("below_bar");
await page.locator('[data-plot-size="ema"]').fill("9");
await page.locator('[data-plot-offset="ema"]').fill("2");
await page.locator("#apply-study-settings").click();
await page.waitForTimeout(160);
report.emaMarker = await page.evaluate((id) => {
  const chart = window.__chart;
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
  return {
    plot: evaluation?.instance.plots?.ema ?? null,
    errors: chart.getStudyEvaluations().filter((item) => item.error).length,
  };
}, emaId);
if (report.emaMarker.plot?.type !== "marker" ||
    report.emaMarker.plot?.markerShape !== "arrow_up" ||
    report.emaMarker.plot?.markerLocation !== "below_bar" ||
    report.emaMarker.plot?.size !== 9 ||
    report.emaMarker.plot?.offset !== 2 ||
    report.emaMarker.plot?.textColor !== undefined ||
    report.emaMarker.plot?.backgroundColor !== undefined ||
    report.emaMarker.errors !== 0) {
  throw new Error(`Marker style did not round trip: ${JSON.stringify(report.emaMarker)}`);
}
await page.locator("#indicators-btn").click();
await page.locator(`[data-study-id="${emaId}"] [data-study-settings]`).click();
await selectStudyTab(page, "style");
await page.locator('[data-plot-type="ema"]').selectOption("marker");
await page.locator('[data-plot-text-color="ema"]').evaluate((input) => { input.value = "#ffeeaa"; });
await page.locator('[data-plot-background-color="ema"]').evaluate((input) => { input.value = "#223344"; });
await page.locator("#apply-study-settings").click();
await page.waitForTimeout(160);
report.emaMarkerColors = await page.evaluate((id) => {
  const chart = window.__chart;
  return chart.getStudyEvaluations().find((item) => item.instance.id === id)?.instance.plots?.ema ?? null;
}, emaId);
if (report.emaMarkerColors?.textColor !== "#ffeeaa" ||
    report.emaMarkerColors?.backgroundColor !== "#223344") {
  throw new Error(`Marker text colors did not apply: ${JSON.stringify(report.emaMarkerColors)}`);
}
await page.screenshot({ path: path.join(root, "dist/shot-plot-marker.png"), fullPage: false });

// Indicator-level output settings: one area plot, labels, precision, and
// status-line values/inputs. These are not repeated per plot.
await page.locator("#indicators-btn").click();
await page.locator(`[data-study-id="${emaId}"] [data-study-settings]`).click();
await selectStudyTab(page, "style");
await page.locator(`[data-plot-type="ema"]`).selectOption("area");
await page.locator("[data-study-labels-on-price-scale]").check({ force: true });
await page.locator("[data-study-values-in-status-line]").check({ force: true });
await page.locator("[data-study-inputs-in-status-line]").check({ force: true });
await page.locator("[data-study-precision]").selectOption("2");
report.emaOutputSettings = await page.evaluate((id) => {
  const chart = window.__chart;
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
  return {
    plotType: evaluation?.instance.plots?.ema?.type,
    precision: evaluation?.instance.precision,
    labelsOnPriceScale: evaluation?.instance.labelsOnPriceScale,
    valuesInStatusLine: evaluation?.instance.valuesInStatusLine,
    inputsInStatusLine: evaluation?.instance.inputsInStatusLine,
    perPlotPrecision: evaluation?.instance.plots?.ema?.precision,
    perPlotLabels: evaluation?.instance.plots?.ema?.labelsOnPriceScale,
    priceLabels: chart.getStudyPriceLabels().filter((label) => label.studyId === id).map((label) => label.text),
  };
}, emaId);
await page.locator("#apply-study-settings").click();
await page.waitForTimeout(180);
report.emaOutputSettings.priceLabels = await page.evaluate((id) =>
  window.__chart.getStudyPriceLabels().filter((label) => label.studyId === id).map((label) => label.text),
  emaId,
);
report.emaLegend = await page.evaluate((id) => {
  const row = document.querySelector(`.pane-chrome__indicators .legend__study[data-study-id="${id}"]`);
  return {
    text: row?.innerText ?? "",
    inputs: row?.querySelector(".legend__study-inputs")?.textContent ?? null,
    values: row?.querySelectorAll(".legend__study-plot").length ?? 0,
  };
}, emaId);
const emaConfig = await page.evaluate((id) => {
  const evaluation = window.__chart.getStudyEvaluations().find((item) => item.instance.id === id);
  return {
    precision: evaluation?.instance.precision,
    labelsOnPriceScale: evaluation?.instance.labelsOnPriceScale,
    valuesInStatusLine: evaluation?.instance.valuesInStatusLine,
    inputsInStatusLine: evaluation?.instance.inputsInStatusLine,
    perPlotPrecision: evaluation?.instance.plots?.ema?.precision,
    perPlotLabels: evaluation?.instance.plots?.ema?.labelsOnPriceScale,
    perPlotValues: evaluation?.instance.plots?.ema?.valuesInStatusLine,
    perPlotInputs: evaluation?.instance.plots?.ema?.inputsInStatusLine,
  };
}, emaId);
report.emaOutputSettings = { ...emaConfig, priceLabels: report.emaOutputSettings.priceLabels };
if (emaConfig.perPlotPrecision !== undefined || emaConfig.perPlotLabels !== undefined ||
    emaConfig.perPlotValues !== undefined || emaConfig.perPlotInputs !== undefined) {
  throw new Error(`Indicator-level output settings leaked into plot overrides: ${JSON.stringify(emaConfig)}`);
}
if (emaConfig.precision !== 2 || emaConfig.labelsOnPriceScale !== true ||
    emaConfig.valuesInStatusLine !== true || emaConfig.inputsInStatusLine !== true) {
  throw new Error(`Indicator output settings did not apply: ${JSON.stringify(emaConfig)}`);
}
if (!report.emaOutputSettings.priceLabels.length || !/^\d+\.\d{2}$/.test(report.emaOutputSettings.priceLabels[0])) {
  throw new Error(`Indicator price labels did not appear with precision: ${JSON.stringify(report.emaOutputSettings.priceLabels)}`);
}
if (!report.emaLegend.inputs?.includes("20") || report.emaLegend.values < 1) {
  throw new Error(`Indicator status-line values/inputs did not appear: ${JSON.stringify(report.emaLegend)}`);
}
await page.screenshot({ path: path.join(root, "dist/shot-plot-price-labels.png"), fullPage: false });

// Turning values/inputs off at indicator level hides them without hiding the row.
await page.locator("#indicators-btn").click();
await page.locator(`[data-study-id="${emaId}"] [data-study-settings]`).click();
await selectStudyTab(page, "style");
await page.locator("[data-study-values-in-status-line]").uncheck({ force: true });
await page.locator("[data-study-inputs-in-status-line]").uncheck({ force: true });
await page.locator("#apply-study-settings").click();
await page.waitForTimeout(160);
const emaHiddenStatus = await page.evaluate((id) => {
  const row = document.querySelector(`.pane-chrome__indicators .legend__study[data-study-id="${id}"]`);
  return {
    text: row?.innerText ?? "",
    inputs: row?.querySelector(".legend__study-inputs")?.textContent ?? null,
    values: row?.querySelectorAll(".legend__study-plot").length ?? 0,
  };
}, emaId);
if (emaHiddenStatus.inputs !== null || emaHiddenStatus.values !== 0) {
  throw new Error(`Status-line flags did not hide indicator values/inputs: ${JSON.stringify(emaHiddenStatus)}`);
}
// Restore values/inputs for the reload check below.
await page.locator("#indicators-btn").click();
await page.locator(`[data-study-id="${emaId}"] [data-study-settings]`).click();
await selectStudyTab(page, "style");
await page.locator("[data-study-values-in-status-line]").check({ force: true });
await page.locator("[data-study-inputs-in-status-line]").check({ force: true });
await page.locator("#apply-study-settings").click();
await page.waitForTimeout(160);

// Indicator price label resolves to its owning study.
await expectStudySettingsAt(await studyPoint(emaId, "axis"), "Exponential Moving Average");

// Drawing hit-testing wins over a study plot underneath it.
await page.evaluate(() => {
  const chart = window.__chart;
  const drawing = chart.drawings[0];
  if (drawing) chart.removeDrawing(drawing.id);
});
const drawingPrecedencePoint = await studyPoint(emaId, "auto");
if (!drawingPrecedencePoint) throw new Error("EMA point missing for drawing precedence.");
await page.evaluate((point) => {
  const chart = window.__chart;
  const y = point.localY;
  const price = chart.priceScale.fromY(y);
  const first = chart.store.at(chart.visible.from)?.t ?? 0;
  chart.addDrawing({
    id: "double-click-precedence",
    type: "hline",
    points: [{ t: first, price }],
    color: null,
    width: 1,
  });
}, drawingPrecedencePoint);
await page.mouse.dblclick(drawingPrecedencePoint.x, drawingPrecedencePoint.y);
await page.waitForTimeout(150);
const precedence = await page.evaluate(() => ({
  drawingSettings: !document.querySelector("#drawing-settings-dialog")?.hidden,
  studySettings: !document.querySelector("#study-settings")?.hidden,
}));
if (!precedence.drawingSettings || precedence.studySettings) {
  throw new Error(`Drawing did not take precedence on double-click: ${JSON.stringify(precedence)}`);
}
await page.locator("#ds-close").click();
await page.waitForTimeout(60);
await page.evaluate(() => window.__chart.removeDrawing("double-click-precedence"));

// Duplicate instances resolve to the exact instance id, not the last settings target.
const duplicateEmaId = await page.evaluate(async () => {
  const chart = window.__chart;
  const id = chart.addStudy("ema", { length: 30 });
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return id;
});
const duplicatePoint = await studyPoint(duplicateEmaId, "auto");
if (duplicatePoint?.hit?.studyId !== duplicateEmaId) {
  throw new Error(`Duplicate EMA hit resolved the wrong instance: ${JSON.stringify(duplicatePoint?.hit ?? null)}`);
}
await page.mouse.dblclick(duplicatePoint.x, duplicatePoint.y);
await page.waitForTimeout(150);
const duplicateSettings = await page.evaluate(() => ({
  open: !document.querySelector("#study-settings")?.hidden,
  title: document.querySelector("#study-settings-title")?.textContent ?? "",
  length: document.querySelector('[data-study-input="length"]')?.value ?? null,
}));
if (!duplicateSettings.open || duplicateSettings.title !== "Exponential Moving Average" || duplicateSettings.length !== "30") {
  throw new Error(`Duplicate instance settings did not target the exact id: ${JSON.stringify(duplicateSettings)}`);
}
await page.locator("#cancel-study-settings").click();
await page.evaluate((id) => window.__chart.removeStudy(id), duplicateEmaId);

// Double-clicking empty pane space maximizes that pane; Escape restores it.
await page.evaluate(() => {
  const chart = window.__chart;
  chart.importDrawings(JSON.stringify({ version: 1, byKey: {} }));
  chart.setViewport({ firstBar: 200, barSpacing: 8 });
});
await page.waitForTimeout(100);
const emptyPoint = await page.evaluate(() => {
  const chart = window.__chart;
  const layout = chart.layout;
  const rect = chart.host.getBoundingClientRect();
  for (const ratio of [0.05, 0.1, 0.15]) {
    const x = layout.plotRight * 0.9;
    const y = layout.main.top + layout.main.height * ratio;
    if (!chart.hitTestStudy({ x, y })) {
      const pane = chart.layout.panes?.find((item) => item.visible && y >= item.top && y <= item.bottom);
      return { x: rect.left + x, y: rect.top + y, firstBar: chart.timeScale.firstBar, paneId: pane?.id ?? null };
    }
  }
  return null;
});
if (!emptyPoint) throw new Error("Could not find an empty chart point for pane maximize.");
await page.mouse.dblclick(emptyPoint.x, emptyPoint.y);
await page.waitForTimeout(160);
const maximizeAfterDoubleClick = await page.evaluate(() => ({
  maximizedPaneId: window.__chart.maximizedPaneId,
  visiblePanes: window.__chart.layout?.panes?.filter((pane) => pane.visible).map((pane) => pane.id) ?? [],
  firstBar: window.__chart.timeScale.firstBar,
}));
if (!emptyPoint.paneId || maximizeAfterDoubleClick.maximizedPaneId !== emptyPoint.paneId ||
    maximizeAfterDoubleClick.visiblePanes.length !== 1 ||
    maximizeAfterDoubleClick.visiblePanes[0] !== emptyPoint.paneId) {
  throw new Error(`Empty double-click did not maximize the pane: ${JSON.stringify({ point: emptyPoint, state: maximizeAfterDoubleClick })}`);
}
await page.evaluate(() => window.__chart.host.focus());
await page.keyboard.press("Escape");
await page.waitForTimeout(120);
const restoredAfterEscape = await page.evaluate(() => ({
  maximizedPaneId: window.__chart.maximizedPaneId,
  paneCount: window.__chart.layout?.panes?.filter((pane) => pane.visible).length ?? 0,
}));
if (restoredAfterEscape.maximizedPaneId !== null || restoredAfterEscape.paneCount < 2) {
  throw new Error(`Escape did not restore the pane stack: ${JSON.stringify(restoredAfterEscape)}`);
}
report.doubleClickPrecedence = precedence;
report.duplicateDoubleClick = duplicateSettings;
report.paneMaximize = { point: emptyPoint, maximized: maximizeAfterDoubleClick, restored: restoredAfterEscape };

// Profile study pane and POC/value-area output.
report.profileStudy = await page.evaluate(async () => {
  const chart = window.__chart;
  const id = chart.addStudy("vpvr", { bins: 12 });
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
  return {
    id,
    bins: window.__studyProfile(evaluation)?.bins.length ?? 0,
    poc: window.__studyProfile(evaluation)?.pointOfControl ?? null,
    hasPane: chart.layout?.studyPanes.some((pane) => pane.id === id) ?? false,
  };
});
if (report.profileStudy.bins !== 12 || report.profileStudy.poc == null || !report.profileStudy.hasPane) {
  throw new Error("Profile study pane did not render its POC/value area.");
}
await page.screenshot({ path: path.join(root, "dist/shot-study-vpvr.png"), fullPage: false });
await page.evaluate((id) => window.__chart.removeStudy(id), report.profileStudy.id);
await page.waitForTimeout(100);

// Replay foundation.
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

// Alerts are host-level: provider CRUD, one price-line render cache per chart,
// explicit trigger delivery, and an event-only crossing evaluator.
await page.evaluate(() => document.querySelector("#toasts")?.replaceChildren());
const alertScope = await page.evaluate(async () => {
  const chart = window.__chart;
  const timeframe = document.querySelector("#timeframe-select")?.value || "1D";
  const last = await window.__alerts.last(chart.symbol, "1m");
  return { symbol: chart.symbol, timeframe, close: last?.c ?? chart.store.last()?.c ?? 100 };
});
await page.locator("#alerts-btn").click();
await page.locator("#new-price-alert-btn").click();
await page.locator("#alert-name").fill("Price cross");
await page.locator("#alert-price").fill((alertScope.close + 1).toFixed(2));
await page.locator("#alert-operator").selectOption("crossesAbove");
await page.locator("#alert-trigger").selectOption("once");
await page.locator("#save-alert-dialog").click();
await page.waitForTimeout(250);
const createdPrice = await page.evaluate(() => {
  const definition = window.__alertProvider.list()[0];
  const chart = window.__chart;
  return {
    count: window.__alertProvider.list().length,
    name: definition?.name,
    display: definition?.display,
    alertType: definition?.alertType,
    chartAlerts: chart.getAlerts().length,
    chartDisplay: chart.getAlerts()[0]?.display,
    id: definition?.id,
  };
});
if (createdPrice.count !== 1 || createdPrice.chartAlerts !== 1 ||
    createdPrice.display !== "priceLine" || createdPrice.chartDisplay !== "priceLine") {
  throw new Error(`Price alert creation did not reach the chart cache: ${JSON.stringify(createdPrice)}`);
}
if (await page.locator("#alert-popover").isHidden()) await page.locator("#alerts-btn").click();
await page.locator(`.alert-row[data-alert-id="${createdPrice.id}"] .alert-edit`).click();
await page.locator("#alert-name").fill("Price cross edited");
await page.locator("#alert-price").fill((alertScope.close + 2).toFixed(2));
await page.locator("#save-alert-dialog").click();
await page.waitForTimeout(180);
const editedPrice = await page.evaluate((id) => window.__alertProvider.get(id), createdPrice.id);
if (editedPrice?.name !== "Price cross edited" || editedPrice?.rhs.value !== Number((alertScope.close + 2).toFixed(2))) {
  throw new Error(`Price alert edit did not persist: ${JSON.stringify(editedPrice)}`);
}
if (await page.locator("#alert-popover").isHidden()) await page.locator("#alerts-btn").click();
await page.evaluate(() => document.querySelector("#toasts")?.replaceChildren());
await page.evaluate(async ({ symbol, close }) => {
  await window.__alerts.pushTick({ symbol, timeframe: "1m", close: close + 6 });
}, alertScope);
await page.waitForTimeout(300);
report.alerts = await page.evaluate((id) => {
  const chart = window.__chart;
  const definition = window.__alertProvider.get(id);
  const history = window.__alertProvider.history();
  return {
    alerts: chart.getAlerts().length,
    chips: chart.getAlertLineChips().length,
    history: history.length,
    chartHistory: chart.getAlertHistory().length,
    triggeredName: history.at(-1)?.alertName,
    direction: history.at(-1)?.direction,
    toast: [...document.querySelectorAll("#toasts .toast")].map((node) => node.textContent).join(" | "),
    status: document.querySelector(`.alert-row[data-alert-id="${id}"]`)?.dataset.alertStatus ?? null,
    historyRows: document.querySelectorAll("#alert-history .alert-history__item").length,
    lastTriggeredAt: definition?.lastTriggeredAt ?? null,
  };
}, createdPrice.id);
if (report.alerts.history !== 1 || report.alerts.chartHistory !== 1 ||
    report.alerts.direction !== "above" || !report.alerts.toast.includes("Alert:") ||
    report.alerts.historyRows < 1 || report.alerts.lastTriggeredAt == null ||
    report.alerts.alerts !== 0 || report.alerts.chips !== 0) {
  throw new Error(`Price alert crossing did not deliver exactly once: ${JSON.stringify(report.alerts)}`);
}
await page.screenshot({ path: path.join(root, "dist/shot-alert-price.png"), fullPage: false });

// A price alert line is a centered price chip with a trash affordance, not a
// symbol/alert-name label. Clicking the trash deletes through the provider.
const trashTarget = await page.evaluate(async (price) => {
  const chart = window.__chart;
  const definition = await window.__alertProvider.create({
    name: "Trash target",
    symbol: chart.symbol,
    alertType: "price",
    display: "priceLine",
    lhs: { kind: "price" },
    rhs: { kind: "constant", value: price },
    operator: "crossesAbove",
    trigger: "oncePerMinute",
    enabled: true,
  });
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const chip = chart.getAlertLineChips().find((item) => item.alertId === definition.id) ?? null;
  const rect = chart.host.getBoundingClientRect();
  return {
    id: definition.id,
    chip,
    host: { left: rect.left, top: rect.top },
  };
}, alertScope.close + 0.5);
if (!trashTarget.chip) throw new Error("Price alert line chip was not rendered.");
if (trashTarget.chip.text !== Number((alertScope.close + 0.5).toFixed(2)).toFixed(2)) {
  throw new Error(`Alert line chip did not show the price level: ${JSON.stringify(trashTarget.chip)}`);
}
await page.mouse.move(
  trashTarget.host.left + trashTarget.chip.x + trashTarget.chip.width / 2,
  trashTarget.host.top + trashTarget.chip.lineY,
);
await page.waitForTimeout(140);
await page.screenshot({ path: path.join(root, "dist/shot-alert-line-chip.png"), fullPage: false });
await page.mouse.click(
  trashTarget.host.left + trashTarget.chip.trash.x + trashTarget.chip.trash.width / 2,
  trashTarget.host.top + trashTarget.chip.trash.y + trashTarget.chip.trash.height / 2,
);
await page.waitForTimeout(220);
report.alertTrash = await page.evaluate((id) => {
  const chart = window.__chart;
  return {
    provider: window.__alertProvider.get(id),
    alerts: chart.getAlerts().length,
    chips: chart.getAlertLineChips().length,
  };
}, trashTarget.id);
if (report.alertTrash.provider != null || report.alertTrash.alerts !== 0 || report.alertTrash.chips !== 0) {
  throw new Error(`Alert-line trash did not remove the alert: ${JSON.stringify(report.alertTrash)}`);
}

// Plot alert from an indicator row context menu. The marker must render from
// provider history, not from a chart-owned evaluator.
const plotSetup = await page.evaluate(async () => {
  const chart = window.__chart;
  let evaluation = chart.getStudyEvaluations().find((item) => item.instance.type === "ema");
  if (!evaluation) {
    chart.addStudy("ema", { length: 20, source: "close" });
    evaluation = chart.getStudyEvaluations().find((item) => item.instance.type === "ema");
  }
  if (!evaluation) return null;
  const values = window.__studySeries(evaluation, "ema");
  const emaValue = values[values.length - 1];
  const close = chart.store.last()?.c;
  const timeframe = document.querySelector("#timeframe-select")?.value || "1D";
  if (emaValue == null || close == null) return null;
  return {
    instanceId: evaluation.instance.id,
    emaValue,
    close,
    timeframe,
    symbol: chart.symbol,
    operator: emaValue < close ? "crossesAbove" : "crossesBelow",
    extreme: emaValue < close ? close * 0.1 : close * 10,
  };
});
if (!plotSetup) throw new Error("Could not resolve an EMA study for the plot alert.");
const emaStudyId = plotSetup.instanceId;
await page.evaluate((studyId) => {
  const row = document.querySelector(`.chart-legend__study[data-study-id="${studyId}"]`);
  if (!row) throw new Error("EMA legend row is missing");
  const rect = row.getBoundingClientRect();
  row.dispatchEvent(new MouseEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
    button: 2,
    clientX: rect.left + rect.width / 2,
    clientY: rect.top + rect.height / 2,
  }));
}, emaStudyId);
await page.waitForTimeout(120);
await page.getByRole("menuitem", { name: /Create alert for/ }).click();
await page.locator("#alert-name").fill("EMA price cross");
await page.locator("#alert-operator").selectOption(plotSetup.operator);
await page.locator("#alert-trigger").selectOption("oncePerBar");
await page.locator("#save-alert-dialog").click();
await page.waitForTimeout(220);
const createdPlot = await page.evaluate(() => {
  const definition = window.__alertProvider.list().find((item) => item.alertType === "plot");
  return definition
    ? {
        id: definition.id,
        alertType: definition.alertType,
        display: definition.display,
        timeframe: definition.timeframe,
        studyType: definition.lhs.kind === "studyPlot" ? definition.lhs.studyType : null,
        studyName: definition.lhs.kind === "studyPlot" ? definition.lhs.studyName : null,
      }
    : null;
});
if (!createdPlot || createdPlot.alertType !== "plot" || createdPlot.display !== "marker" ||
    createdPlot.timeframe !== plotSetup.timeframe || createdPlot.studyType !== "ema") {
  throw new Error(`Plot alert context creation was not explicit: ${JSON.stringify(createdPlot)}`);
}
await page.evaluate(async (setup) => {
  await window.__alerts.pushTick({ symbol: setup.symbol, timeframe: setup.timeframe, close: setup.extreme });
}, plotSetup);
await page.waitForTimeout(320);
report.plotAlert = await page.evaluate((id) => {
  const chart = window.__chart;
  const definition = window.__alertProvider.get(id);
  const event = window.__alertProvider.history({ alertId: id }).at(-1);
  return {
    enabled: definition?.enabled,
    markers: chart.getAlertMarkers().filter((marker) => marker.alertId === id).length,
    chartHistory: chart.getAlertHistory().filter((item) => item.alertId === id).length,
    eventValue: event?.value ?? null,
    eventMarkerPrice: event?.markerPrice ?? null,
    timeframe: definition?.timeframe,
  };
}, createdPlot.id);
if (report.plotAlert.markers < 1 || report.plotAlert.chartHistory !== 1 || report.plotAlert.eventValue == null) {
  throw new Error(`Plot alert did not render a marker from provider history: ${JSON.stringify(report.plotAlert)}`);
}
await page.screenshot({ path: path.join(root, "dist/shot-alert-marker.png"), fullPage: false });

// Stale indicator inputs disable evaluation instead of using different math.
const rsiSetup = await page.evaluate(() => {
  const chart = window.__chart;
  let evaluation = chart.getStudyEvaluations().find((item) => item.instance.type === "rsi");
  if (!evaluation) {
    chart.addStudy("rsi", { length: 14, source: "close" });
    evaluation = chart.getStudyEvaluations().find((item) => item.instance.type === "rsi");
  }
  return evaluation ? { instanceId: evaluation.instance.id } : null;
});
if (!rsiSetup) throw new Error("Could not resolve an RSI study for the stale alert test.");
await page.evaluate((instanceId) => window.__alerts.openCreatePlot(instanceId, "rsi"), rsiSetup.instanceId);
await page.locator("#alert-name").fill("RSI stale test");
await page.locator("#alert-rhs-mode").selectOption("constant");
await page.locator("#alert-price").fill("30");
await page.locator("#save-alert-dialog").click();
await page.waitForTimeout(180);
const staleId = await page.evaluate(() => window.__alertProvider.list().find((item) => item.name === "RSI stale test")?.id ?? null);
if (!staleId) throw new Error("RSI plot alert was not created.");
await page.evaluate((instanceId) => {
  window.__chart.updateStudy(instanceId, { length: 21 });
  window.__alerts.syncStudies();
}, rsiSetup.instanceId);
await page.waitForTimeout(180);
report.staleAlert = await page.evaluate((id) => {
  const definition = window.__alertProvider.get(id);
  return {
    stale: definition?.stale ?? false,
    enabled: definition?.enabled ?? true,
    error: definition?.error ?? null,
    rowStatus: document.querySelector(`.alert-row[data-alert-id="${id}"]`)?.dataset.alertStatus ?? null,
  };
}, staleId);
if (!report.staleAlert.stale || report.staleAlert.enabled || !report.staleAlert.error) {
  throw new Error(`Stale study inputs did not disable the alert: ${JSON.stringify(report.staleAlert)}`);
}

// Deleting through the provider removes chart lines/markers.
await page.evaluate(async ({ priceId, plotId, stale }) => {
  await window.__alertProvider.delete(priceId);
  await window.__alertProvider.delete(plotId);
  await window.__alertProvider.delete(stale);
}, { priceId: createdPrice.id, plotId: createdPlot.id, stale: staleId });
await page.waitForTimeout(120);
report.alertDelete = await page.evaluate(() => ({
  definitions: window.__alertProvider.list().length,
  chartAlerts: window.__chart.getAlerts().length,
  chartMarkers: window.__chart.getAlertMarkers().length,
}));
if (report.alertDelete.definitions !== 0 || report.alertDelete.chartAlerts !== 0 || report.alertDelete.chartMarkers !== 0) {
  throw new Error(`Deleting alerts did not clear provider/chart rendering: ${JSON.stringify(report.alertDelete)}`);
}
if (!(await page.locator("#alert-popover").isHidden())) await page.locator("#close-alerts").click();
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

// Drag-to-scale on the price axis, then double-click that axis to reset it.
const priceAxisX = chartBox.x + chartBox.width - 18;
await page.mouse.move(priceAxisX, chartBox.y + chartBox.height * 0.45);
await page.mouse.down();
await page.mouse.move(priceAxisX, chartBox.y + chartBox.height * 0.58, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(100);
report.axisDrag = await state();
if (!report.axisDrag.manualScale) throw new Error("Price-axis drag did not enter manual scale mode.");
const autoscalePoint = await page.evaluate(() => {
  const chart = window.__chart;
  const layout = chart.layout;
  const rect = chart.host.getBoundingClientRect();
  const pane = layout.panes?.find((item) => item.main && item.visible);
  if (!pane) return null;
  return {
    x: rect.left + layout.plotRight + Math.max(10, (layout.rightAxisW ?? layout.priceAxisW) / 2),
    y: rect.top + pane.top + pane.height * 0.5,
  };
});
if (!autoscalePoint) throw new Error("Could not find the main price axis for autoscale reset.");
await page.mouse.dblclick(autoscalePoint.x, autoscalePoint.y);
await page.waitForTimeout(100);
report.afterAutoscale = await state();
if (report.afterAutoscale.manualScale) throw new Error("Double-click on the price axis did not clear manual scale mode.");

// Switch timeframe (async loading path).
await page.locator("#timeframe-select").selectOption("1W");
await page.waitForFunction(() => window.__chart.timeframe === "1W" && window.__chart.store.length > 0);
await page.waitForTimeout(250);
report.afterWeekly = await state();

// Theme matrix.
report.themes = [];
for (const theme of ["light", "dark"]) {
  await page.locator("#theme-btn").click();
  await page.waitForTimeout(140);
  const current = await state();
  report.themes.push({ expected: theme, theme: current.theme });
  if (current.theme !== theme) throw new Error(`Theme cycle expected ${theme}, got ${current.theme}`);
  await page.screenshot({ path: path.join(root, `dist/shot-theme-${theme}.png`), fullPage: false });
}

// Chart settings modal: navigation, chart-type-specific symbol controls,
// staged apply/cancel, reset, status-line switches, and autosave.
const setSetting = async (path, value) => {
  await page.locator(`[data-setting-path="${path}"]`).evaluate((input, next) => {
    if (input.type === "checkbox") input.checked = Boolean(next);
    else input.value = String(next);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
};

await page.locator("#appearance-btn").click();
await page.waitForTimeout(140);
report.chartSettings = await page.evaluate(() => ({
  open: !document.querySelector("#chart-settings")?.hidden,
  nav: [...document.querySelectorAll("#chart-settings [data-section]")].map((button) => button.textContent.trim()),
  title: document.querySelector("#chart-settings-title")?.textContent,
  templateMenu: !!document.querySelector("#chart-settings-template-menu"),
  volumeControls: ["appearance.volumeUp", "appearance.volumeDown", "appearance.volumeOpacity"]
    .filter((path) => !!document.querySelector(`[data-setting-path="${path}"]`)),
  appearanceVolumeKeys: Object.keys(window.__chart.getSettings().appearance).filter((key) => /volume/i.test(key)),
  candleControls: {
    body: !!document.querySelector('[data-setting-path="symbol.bodyVisible"]'),
    border: !!document.querySelector('[data-setting-path="symbol.borderVisible"]'),
    borderWidth: !!document.querySelector('[data-setting-path="symbol.borderWidth"]'),
    wick: !!document.querySelector('[data-setting-path="symbol.wickVisible"]'),
    hollowUp: !!document.querySelector('[data-setting-path="symbol.hollowUp"]'),
    barWidth: !!document.querySelector('[data-setting-path="symbol.barWidth"]'),
  },
}));
if (!report.chartSettings.open || report.chartSettings.nav.length !== 7) {
  throw new Error("Chart settings modal did not expose all seven sections.");
}
if (
  report.chartSettings.title !== "Symbol" ||
  !report.chartSettings.templateMenu ||
  report.chartSettings.volumeControls.length !== 0 ||
  report.chartSettings.appearanceVolumeKeys.length !== 0 ||
  !report.chartSettings.candleControls.body ||
  !report.chartSettings.candleControls.border ||
  !report.chartSettings.candleControls.borderWidth ||
  !report.chartSettings.candleControls.wick ||
  !report.chartSettings.candleControls.hollowUp ||
  report.chartSettings.candleControls.barWidth
) {
  throw new Error("Chart settings Symbol pane did not expose the candle-specific controls.");
}
await page.evaluate(() => document.querySelector("#toasts")?.replaceChildren());
await page.screenshot({ path: path.join(root, "dist/shot-chart-settings.png"), fullPage: false });

await setSetting("symbol.up", "#ff0000");
await setSetting("symbol.down", "#00ff00");
await setSetting("symbol.borderWidth", 2);
await setSetting("symbol.borderVisible", true);
await setSetting("symbol.wickVisible", false);
await page.locator('[data-section="canvas"]').click();
await page.waitForTimeout(60);
const canvasVolumeControls = await page.evaluate(() =>
  [...document.querySelectorAll("#chart-settings [data-setting-path]")]
    .map((node) => node.getAttribute("data-setting-path"))
    .filter((path) => path && /volume/i.test(path)),
);
if (canvasVolumeControls.length) {
  throw new Error(`Chart settings Canvas section still exposes volume controls: ${canvasVolumeControls.join(",")}`);
}
await page.screenshot({ path: path.join(root, "dist/shot-chart-settings-canvas.png"), fullPage: false });
await setSetting("appearance.background", "#101820");
await page.locator('[data-section="scales"]').click();
await page.waitForTimeout(60);
await setSetting("scales.gridVertical", false);
await setSetting("scales.mode", "log");
await page.locator('[data-section="status"]').click();
await page.waitForTimeout(60);
report.statusLineControls = await page.evaluate(() => {
  const volume = document.querySelector('[data-setting-path="statusLine.volume"]');
  const titleMode = document.querySelector('[data-setting-path="statusLine.titleMode"]');
  return {
    volume: !!volume,
    volumeType: volume?.type ?? null,
    titleMode: !!titleMode,
    titleModeOptions: titleMode ? [...titleMode.options].map((option) => ({ value: option.value, label: option.textContent })) : [],
    description: !!document.querySelector('[data-setting-path="statusLine.description"]'),
    lastDayChange: !!document.querySelector('[data-setting-path="statusLine.lastDayChange"]'),
  };
});
if (!report.statusLineControls.volume || report.statusLineControls.volumeType !== "checkbox") {
  throw new Error("Status line settings must expose a volume toggle.");
}
if (
  !report.statusLineControls.titleMode ||
  JSON.stringify(report.statusLineControls.titleModeOptions) !== JSON.stringify([
    { value: "symbol", label: "Symbol" },
    { value: "description", label: "Description" },
  ]) ||
  report.statusLineControls.description ||
  report.statusLineControls.lastDayChange
) {
  throw new Error(`Status line title mode is missing or malformed: ${JSON.stringify(report.statusLineControls)}`);
}
await setSetting("statusLine.title", false);
await setSetting("statusLine.indicatorInputs", true);
await page.locator('[data-section="trading"]').click();
await page.waitForTimeout(60);
const tradingDisabled = await page.locator('[data-setting-path="trading.showOrders"]').isDisabled();
await page.locator('[data-section="events"]').click();
await page.waitForTimeout(60);
const eventsDisabled = await page.locator('[data-setting-path="events.showDividends"]').isDisabled();
if (!tradingDisabled || !eventsDisabled) {
  throw new Error("Unsupported trading/event controls must be clearly disabled.");
}
await page.locator("#apply-chart-settings").click();
await page.waitForTimeout(320);
report.chartSettingsApplied = await page.evaluate(() => {
  const chart = window.__chart;
  const settings = chart.getSettings();
  let autosaved = null;
  try {
    autosaved = JSON.parse(localStorage.getItem("meridian:drawings:v1:state") ?? "null");
  } catch {
    autosaved = null;
  }
  return {
    symbolUp: chart.theme.symbolUp,
    symbolDown: chart.theme.symbolDown,
    bodyVisible: chart.theme.candleBodyVisible,
    borderVisible: chart.theme.candleBorderVisible,
    wickVisible: chart.theme.candleWickVisible,
    borderWidth: chart.theme.candleBorderWidth,
    background: chart.theme.bg,
    gridVertical: chart.theme.gridVerticalVisible,
    scaleMode: chart.scaleMode,
    settingsUp: settings.symbol.up,
    settingsMode: settings.scales.mode,
    titleHidden: document.querySelector("#legend-symbol")?.hidden,
    autosavedUp: autosaved?.settings?.symbol?.up ?? null,
    autosavedMode: autosaved?.settings?.scales?.mode ?? null,
  };
});
if (
  report.chartSettingsApplied.symbolUp !== "#ff0000" ||
  report.chartSettingsApplied.symbolDown !== "#00ff00" ||
  report.chartSettingsApplied.borderVisible !== true ||
  report.chartSettingsApplied.wickVisible !== false ||
  report.chartSettingsApplied.borderWidth !== 2 ||
  report.chartSettingsApplied.background !== "#101820" ||
  report.chartSettingsApplied.gridVertical !== false ||
  report.chartSettingsApplied.scaleMode !== "log" ||
  report.chartSettingsApplied.settingsUp !== "#ff0000" ||
  report.chartSettingsApplied.settingsMode !== "log" ||
  report.chartSettingsApplied.titleHidden !== true ||
  report.chartSettingsApplied.autosavedUp !== "#ff0000" ||
  report.chartSettingsApplied.autosavedMode !== "log"
) {
  throw new Error("Chart settings did not resolve, persist, or apply to the status line.");
}
await page.screenshot({ path: path.join(root, "dist/shot-chart-settings-applied.png"), fullPage: false });

// Cancel must discard draft changes.
await page.locator("#appearance-btn").click();
await page.waitForTimeout(80);
await setSetting("symbol.down", "#123456");
await page.locator("#cancel-chart-settings").click();
await page.waitForTimeout(120);
const cancelCheck = await page.evaluate(() => window.__chart.theme.symbolDown);
if (cancelCheck !== "#00ff00") throw new Error("Cancel applied staged chart settings.");

// Reset defaults: symbol overrides return to the theme, scale mode returns to linear.
await page.locator("#appearance-btn").click();
await page.waitForTimeout(80);
await page.locator("#reset-chart-settings").click();
await page.waitForTimeout(60);
await page.locator("#apply-chart-settings").click();
await page.waitForTimeout(220);
report.chartSettingsReset = await page.evaluate(() => {
  const chart = window.__chart;
  const settings = chart.getSettings();
  return {
    symbolUp: settings.symbol.up,
    scaleMode: chart.scaleMode,
    titleVisible: !document.querySelector("#legend-symbol")?.hidden,
    themeUp: chart.theme.symbolUp,
    defaultUp: chart.theme.up,
  };
});
if (
  report.chartSettingsReset.symbolUp !== null ||
  report.chartSettingsReset.scaleMode !== "linear" ||
  !report.chartSettingsReset.titleVisible ||
  report.chartSettingsReset.themeUp !== report.chartSettingsReset.defaultUp
) {
  throw new Error("Reset defaults did not restore chart settings.");
}

// Bars expose body/border width controls instead of candle anatomy.
await page.locator("#chart-type-select").selectOption("ohlc");
await page.waitForTimeout(120);
await page.locator("#appearance-btn").click();
await page.waitForTimeout(100);
report.chartSettingsBars = await page.evaluate(() => ({
  familyControls: {
    body: !!document.querySelector('[data-setting-path="symbol.bodyVisible"]'),
    wick: !!document.querySelector('[data-setting-path="symbol.wickVisible"]'),
    barWidth: !!document.querySelector('[data-setting-path="symbol.barWidth"]'),
    opacity: !!document.querySelector('[data-setting-path="symbol.barOpacity"]'),
  },
}));
if (
  report.chartSettingsBars.familyControls.body ||
  report.chartSettingsBars.familyControls.wick ||
  !report.chartSettingsBars.familyControls.barWidth ||
  !report.chartSettingsBars.familyControls.opacity
) {
  throw new Error("Bar settings did not swap to bar-specific controls.");
}
await setSetting("symbol.barWidth", "thick");
await setSetting("symbol.up", "#abcdef");
await page.locator("#apply-chart-settings").click();
await page.waitForTimeout(200);
report.chartSettingsBarsApplied = await page.evaluate(() => ({
  barWidth: window.__chart.theme.barWidth,
  symbolUp: window.__chart.theme.symbolUp,
  chartType: window.__chart.chartType,
}));
if (
  report.chartSettingsBarsApplied.barWidth !== "thick" ||
  report.chartSettingsBarsApplied.symbolUp !== "#abcdef" ||
  report.chartSettingsBarsApplied.chartType !== "ohlc"
) {
  throw new Error("Bar-specific chart settings did not apply.");
}
await page.screenshot({ path: path.join(root, "dist/shot-chart-settings-bars.png"), fullPage: false });
await page.evaluate(() => window.__chart.resetSettings());
await page.locator("#chart-type-select").selectOption("candle");
await page.waitForTimeout(120);

// Tool hints must follow the tool definition's anchor count, not a hardcoded
// two/three-point list (ellipse is three, hline/vline/cross are one).
const expectedAnchorHints = {
  trendline: 2, ray: 2, hline: 1, vline: 1, cross: 1, channel: 3, rect: 2,
  ellipse: 3, triangle: 3, arc: 3, arrow: 2, callout: 2,
};
for (const [tool, anchors] of Object.entries(expectedAnchorHints)) {
  await page.locator(`[data-tool="${tool}"]`).click();
  const hint = await page.locator("#tool-hint").innerText();
  if (!hint.includes(`click ${anchors} point`)) {
    throw new Error(`Drawing hint for ${tool} does not state ${anchors} anchors: ${hint}`);
  }
}
await page.locator('[data-tool="polyline"]').click();
if (!(await page.locator("#tool-hint").innerText()).includes("click points")) {
  throw new Error("Polyline hint does not describe variable points.");
}
await page.locator('[data-tool="text"]').click();
if (!(await page.locator("#tool-hint").innerText()).includes("click to place")) {
  throw new Error("Text hint does not describe placement.");
}
await page.locator('[data-tool="cursor"]').click();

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
  ellipse: [point(0.4, 0.62), point(0.62, 0.4), point(0.5, 0.28)],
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

// Toolbar controls adapt to text, shape, and arrow tools.
report.toolbarAdaptive = await page.evaluate(() => {
  const chart = window.__chart;
  const visible = (id) => document.getElementById(id)?.getClientRects().length > 0;
  const read = () => ({
    text: visible("dtb-text-size"),
    width: visible("dtb-width"),
    dash: visible("dtb-dash"),
    fill: visible("dtb-fill"),
    arrow: visible("dtb-arrow-size"),
  });
  const select = (type) => {
    const drawing = chart.drawings.find((item) => item.type === type);
    chart.selectDrawing(drawing?.id ?? null);
    return read();
  };
  return { text: select("text"), rect: select("rect"), arrow: select("arrow") };
});
if (
  !report.toolbarAdaptive.text.text ||
  report.toolbarAdaptive.text.width ||
  report.toolbarAdaptive.text.dash ||
  report.toolbarAdaptive.text.fill ||
  !report.toolbarAdaptive.rect.fill ||
  report.toolbarAdaptive.rect.text ||
  !report.toolbarAdaptive.arrow.arrow
) {
  throw new Error("Drawing toolbar capabilities did not adapt per tool.");
}

// Settings tabs and fields follow the same capability metadata.
const openDrawingSettings = async (type) => {
  await page.evaluate((drawingType) => {
    const chart = window.__chart;
    const drawing = chart.drawings.find((item) => item.type === drawingType);
    chart.selectDrawing(drawing?.id ?? null);
  }, type);
  await page.locator("#dtb-settings").click();
  await page.waitForTimeout(80);
  if (type === "text") {
    await page.locator('[data-dtab="text"]').click();
    await page.waitForTimeout(40);
  }
  const result = await page.evaluate(() => {
    const visible = (id) => document.getElementById(id)?.getClientRects().length > 0;
    const tabs = [...document.querySelectorAll("#drawing-settings-dialog [data-dtab]")]
      .filter((button) => button.getClientRects().length > 0)
      .map((button) => button.dataset.dtab);
    return {
      tabs,
      width: visible("ds-width"),
      dash: visible("ds-dash"),
      fill: visible("ds-fill"),
      arrow: visible("ds-arrow"),
      stats: visible("ds-middle"),
      endpoints: visible("ds-endpoint-start"),
      text: visible("ds-text"),
    };
  });
  await page.locator("#ds-cancel").click();
  await page.waitForTimeout(70);
  return result;
};
report.settingsVisibility = {
  text: await openDrawingSettings("text"),
  trendline: await openDrawingSettings("trendline"),
  rect: await openDrawingSettings("rect"),
  arrow: await openDrawingSettings("arrow"),
  hline: await openDrawingSettings("hline"),
};
if (
  report.settingsVisibility.text.tabs.join(",") !== "style,text,coordinates,visibility" ||
  report.settingsVisibility.text.width ||
  report.settingsVisibility.text.dash ||
  report.settingsVisibility.text.stats ||
  !report.settingsVisibility.text.text ||
  report.settingsVisibility.trendline.tabs.includes("text") ||
  !report.settingsVisibility.trendline.stats ||
  !report.settingsVisibility.trendline.endpoints ||
  report.settingsVisibility.rect.tabs.includes("text") ||
  !report.settingsVisibility.rect.fill ||
  !report.settingsVisibility.arrow.arrow ||
  report.settingsVisibility.hline.stats
) {
  throw new Error("Drawing settings did not hide irrelevant tabs or fields.");
}

// An unavailable active tab falls back to Style when the selection changes.
await page.evaluate(() => {
  const chart = window.__chart;
  const drawing = chart.drawings.find((item) => item.type === "text");
  chart.selectDrawing(drawing?.id ?? null);
});
await page.locator("#dtb-settings").click();
await page.waitForTimeout(80);
await page.locator('[data-dtab="text"]').click();
await page.waitForTimeout(40);
await page.evaluate(() => {
  const chart = window.__chart;
  const drawing = chart.drawings.find((item) => item.type === "trendline");
  chart.selectDrawing(drawing?.id ?? null);
});
await page.waitForTimeout(100);
report.tabFallback = await page.evaluate(() => document.querySelector("[data-dtab].is-active")?.dataset.dtab);
if (report.tabFallback !== "style") {
  throw new Error(`Unavailable active tab did not fall back to Style (got ${report.tabFallback}).`);
}
await page.locator("#ds-cancel").click();
await page.waitForTimeout(70);

// Double-click any drawing opens the expanded settings dialog.
await page.evaluate(() => {
  const chart = window.__chart;
  const bars = chart.store.bars;
  const first = Math.min(bars.length - 1, Math.max(0, Math.round(chart.timeScale.firstBar) + 20));
  const second = Math.min(bars.length - 1, first + 90);
  chart.importDrawings(JSON.stringify({ version: 1, byKey: {} }));
  chart.addDrawing({
    id: "double-click-line",
    type: "trendline",
    points: [
      { t: bars[first].t, price: bars[first].c },
      { t: bars[second].t, price: bars[second].c },
    ],
    color: null,
    width: 1.5,
  });
  chart.selectDrawing(null);
});
const lineDoubleClickPoint = await page.evaluate(() => {
  const chart = window.__chart;
  const drawing = chart.drawings[0];
  const a = chart._screenForPoint(drawing.points[0]);
  const b = chart._screenForPoint(drawing.points[1]);
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
});
await page.mouse.dblclick(chartBox.x + lineDoubleClickPoint.x, chartBox.y + lineDoubleClickPoint.y);
await page.waitForTimeout(120);
report.doubleClickLine = await page.evaluate(() => ({
  open: !document.getElementById("drawing-settings-dialog").hidden,
  active: document.querySelector("[data-dtab].is-active")?.dataset.dtab,
  selected: window.__chart.drawings.find((item) => item.id === window.__chart.selectedId)?.type,
}));
if (!report.doubleClickLine.open || report.doubleClickLine.active !== "style" || report.doubleClickLine.selected !== "trendline") {
  throw new Error("Double-clicking a line did not open its settings dialog.");
}
await page.locator("#ds-cancel").click();
await page.waitForTimeout(80);

await page.evaluate(() => {
  const chart = window.__chart;
  const bars = chart.store.bars;
  const index = Math.min(bars.length - 1, Math.max(0, Math.round(chart.timeScale.firstBar) + 40));
  chart.importDrawings(JSON.stringify({ version: 1, byKey: {} }));
  chart.addDrawing({
    id: "double-click-text",
    type: "text",
    points: [{ t: bars[index].t, price: bars[index].c }],
    color: null,
    width: 1.5,
    text: "Hello",
  });
  chart.selectDrawing(null);
});
const textDoubleClickPoint = await page.evaluate(() => {
  const chart = window.__chart;
  const point = chart._screenForPoint(chart.drawings[0].points[0]);
  return { x: point.x + 20, y: point.y };
});
await page.mouse.dblclick(chartBox.x + textDoubleClickPoint.x, chartBox.y + textDoubleClickPoint.y);
await page.waitForTimeout(120);
report.doubleClickText = await page.evaluate(() => ({
  open: !document.getElementById("drawing-settings-dialog").hidden,
  active: document.querySelector("[data-dtab].is-active")?.dataset.dtab,
  textVisible: (document.getElementById("ds-text")?.getClientRects().length ?? 0) > 0,
  textValue: document.getElementById("ds-text")?.value,
  selected: window.__chart.drawings.find((item) => item.id === window.__chart.selectedId)?.type,
}));
if (
  !report.doubleClickText.open ||
  report.doubleClickText.active !== "text" ||
  !report.doubleClickText.textVisible ||
  report.doubleClickText.textValue !== "Hello" ||
  report.doubleClickText.selected !== "text"
) {
  throw new Error("Double-clicking a text drawing did not open its text settings.");
}
await page.locator("#ds-cancel").click();
await page.waitForTimeout(80);

// Keyboard-only placement and undo.
await page.evaluate(() => {
  const chart = window.__chart;
  chart.importDrawings(JSON.stringify({ version: 1, byKey: {} }));
});
await page.locator('[data-tool="trendline"]').focus();
await page.keyboard.press("Enter");
await page.locator("#chart-host").focus();
await page.keyboard.press("Space");
await page.keyboard.press("Shift+ArrowLeft");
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
await page.locator('[data-tool="trendline"]').focus();
await page.keyboard.press("Enter");
await page.locator("#chart-host").focus();
await page.keyboard.press("Space");
await page.keyboard.press("Shift+ArrowLeft");
await page.keyboard.press("Space");
await page.waitForTimeout(120);
const studyConfigOf = () =>
  page.evaluate(() =>
    window.__chart.getStudyEvaluations().map((evaluation) => ({
      id: evaluation.instance.id,
      type: evaluation.instance.type,
      inputs: evaluation.instance.inputs,
      visible: evaluation.instance.visible ?? true,
      pane: evaluation.instance.pane ?? evaluation.definition.pane,
      scale: evaluation.instance.scale ?? evaluation.definition.scale,
      precision: evaluation.instance.precision ?? null,
      labelsOnPriceScale: evaluation.instance.labelsOnPriceScale ?? false,
      valuesInStatusLine: evaluation.instance.valuesInStatusLine ?? true,
      inputsInStatusLine: evaluation.instance.inputsInStatusLine ?? false,
      plots: evaluation.instance.plots ?? {},
      outputStyles: evaluation.instance.outputStyles ?? {},
    })),
  );
const beforeStudyConfig = await studyConfigOf();
await page.evaluate(() => window.__chart.setSettings({
  appearance: { background: "#101820" },
  statusLine: { title: false, titleMode: "description", volume: false },
}));
const persistedAlert = await page.evaluate(async () => {
  const chart = window.__chart;
  const definition = await window.__alertProvider.create({
    name: "Persisted alert",
    symbol: chart.symbol,
    alertType: "price",
    display: "priceLine",
    lhs: { kind: "price" },
    rhs: { kind: "constant", value: 999_999 },
    operator: "crossesAbove",
    trigger: "once",
  });
  return { id: definition.id, symbol: definition.symbol };
});
await page.waitForTimeout(260);
const beforeReload = await state();
await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(300);
const persistedAfterReload = await page.evaluate((id) => ({
  definitions: window.__alertProvider.list().length,
  definition: window.__alertProvider.get(id),
  chartAlerts: window.__chart.getAlerts().some((definition) => definition.id === id),
}), persistedAlert.id);
if (!persistedAfterReload.definition || persistedAfterReload.definition.name !== "Persisted alert" ||
    !persistedAfterReload.chartAlerts) {
  throw new Error(`Alerts did not survive reload: ${JSON.stringify(persistedAfterReload)}`);
}
await page.evaluate((id) => window.__alertProvider.delete(id), persistedAlert.id);
await page.locator("#timeframe-select").selectOption("1W");
await page.waitForFunction(() => window.__chart.timeframe === "1W" && window.__chart.store.length > 0);
await page.waitForTimeout(250);
const afterReload = await state();
const afterStudyConfig = await studyConfigOf();
report.persistence = { beforeReload, afterReload, beforeStudyConfig, afterStudyConfig };
report.settingsPersistence = await page.evaluate(() => ({
  background: window.__chart.theme.bg,
  settingsBackground: window.__chart.getSettings().appearance.background,
  titleHidden: document.querySelector("#legend-symbol")?.hidden ?? null,
  titleMode: window.__chart.getSettings().statusLine.titleMode,
  volume: window.__chart.getSettings().statusLine.volume,
}));
if (afterReload.drawings.length === 0 || !afterReload.drawings.includes("trendline")) {
  throw new Error("Drawings did not survive reload.");
}
if (!afterReload.genericStudies.includes("volume")) {
  throw new Error("The default volume study did not survive reload.");
}
if (!afterStudyConfig.some((study) => study.type === "volume" && study.pane === "main" && study.scale === "volume")) {
  throw new Error("The generic volume band study did not survive reload.");
}
const persistedShape = (studies) => studies.map(({ outputStyles: _styles, ...study }) => study);
if (JSON.stringify(persistedShape(afterStudyConfig)) !== JSON.stringify(persistedShape(beforeStudyConfig))) {
  throw new Error("Study instance config did not survive reload.");
}
const reloadedEma = afterStudyConfig.find((study) => study.type === "ema");
if (!reloadedEma || reloadedEma.plots?.ema?.type !== "area" ||
    reloadedEma.precision !== 2 || reloadedEma.labelsOnPriceScale !== true ||
    reloadedEma.valuesInStatusLine !== true || reloadedEma.inputsInStatusLine !== true) {
  throw new Error(`Indicator output settings did not survive reload: ${JSON.stringify(reloadedEma)}`);
}
if (
  report.settingsPersistence.background !== "#101820" ||
  report.settingsPersistence.settingsBackground !== "#101820" ||
  report.settingsPersistence.titleHidden !== true ||
  report.settingsPersistence.titleMode !== "description" ||
  report.settingsPersistence.volume !== false
) {
  throw new Error("Chart settings did not survive reload from autosave.");
}
await page.evaluate(() => window.__chart.resetSettings());
await page.waitForTimeout(100);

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


// Pane/scale contract: pane headers, splitters, maximize, move/pin menus,
// independent scale axes, volume band/pane conversion, and stack scrolling.
const paneContext = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 });
await paneContext.addInitScript(installStudyHelpers);
const panePage = await paneContext.newPage();
const paneErrors = [];
panePage.on("console", (message) => {
  if (message.type() === "error") paneErrors.push(message.text());
});
panePage.on("pageerror", (error) => paneErrors.push(error.stack ?? error.message));
await panePage.goto(url, { waitUntil: "networkidle" });
await panePage.evaluate(() => localStorage.clear());
await panePage.reload({ waitUntil: "networkidle" });
await panePage.waitForTimeout(300);

async function openIndicatorPopover() {
  if (await panePage.locator("#indicator-popover").isHidden()) {
    await panePage.locator("#indicators-btn").click();
    await panePage.waitForTimeout(80);
  }
}
async function addStudyViaUi(type) {
  await openIndicatorPopover();
  await panePage.locator("#study-select").selectOption(type);
  await panePage.locator("#add-study-btn").click();
  await panePage.waitForTimeout(240);
  return panePage.evaluate((studyType) => {
    const evaluations = window.__chart.getStudyEvaluations().filter((item) => item.instance.type === studyType);
    return evaluations.at(-1)?.instance.id ?? null;
  }, type);
}
async function paneHeaderButton(paneId, action) {
  const position = await panePage.evaluate((id) => {
    const chart = window.__chart;
    const pane = chart.layout?.panes?.find((item) => item.id === id);
    const rect = chart.host.getBoundingClientRect();
    if (!pane) return null;
    return { x: rect.left + pane.plotRight - 56, y: rect.top + pane.top + 10 };
  }, paneId);
  if (!position) throw new Error(`Pane header ${paneId} is missing.`);
  await panePage.mouse.move(position.x, position.y);
  await panePage.waitForTimeout(90);
  return panePage.locator(`.pane-chrome__pane[data-pane-id="${paneId}"] [data-pane-action="${action}"]`);
}
async function openStudySettings(label) {
  await openIndicatorPopover();
  await panePage.locator(`[aria-label="Settings for ${label}"]`).last().click();
  await selectStudyTab(panePage, "visibility");
  await panePage.waitForTimeout(100);
}
async function applyStudySettings() {
  await panePage.locator("#apply-study-settings").click();
  await panePage.waitForTimeout(280);
}

async function openIndicatorMoveMenu(studyId) {
  const row = panePage.locator(`.pane-chrome__indicators .chart-legend__study[data-study-id="${studyId}"]`);
  await row.click({ button: "right" });
  await panePage.waitForTimeout(120);
  await panePage.locator(".context-menu__item", { hasText: "Move to" }).hover();
  await panePage.waitForTimeout(90);
  const labels = await panePage.evaluate(() =>
    [...document.querySelectorAll(".context-menu--sub .context-menu__label")].map((node) => node.textContent),
  );
  return {
    labels,
    async choose(label) {
      await panePage.locator(".context-menu--sub .context-menu__item", { hasText: label }).click();
      await panePage.waitForTimeout(280);
      return panePage.evaluate(() => !!document.querySelector(".context-menu"));
    },
    async close() {
      await panePage.keyboard.press("Escape");
      await panePage.waitForTimeout(80);
    },
  };
}

const singlePaneVolumeId = await panePage.evaluate(
  () => window.__chart.getStudyEvaluations().find((item) => item.instance.type === "volume")?.instance.id ?? null,
);
if (!singlePaneVolumeId) throw new Error("The default volume study is missing.");
const singlePaneMove = await openIndicatorMoveMenu(singlePaneVolumeId);
if (JSON.stringify(singlePaneMove.labels) !== JSON.stringify(["New pane above", "New pane below"])) {
  throw new Error(`Single-pane Move to exposed a nonexistent adjacent pane: ${JSON.stringify(singlePaneMove.labels)}`);
}
await singlePaneMove.close();
report.singlePaneMove = singlePaneMove.labels;

const paneEmaId = await addStudyViaUi("ema");
if (!paneEmaId) throw new Error("Could not add EMA for pane coverage.");
await panePage.evaluate((id) => window.__chart.updateStudyConfig(id, { pane: "separate", scale: "price" }), paneEmaId);
await panePage.waitForTimeout(280);
let paneEmaPaneId = await panePage.evaluate((id) => {
  return window.__chart.getStudyEvaluations().find((item) => item.instance.id === id)?.instance.paneId ?? null;
}, paneEmaId);
if (!paneEmaPaneId || paneEmaPaneId === "main") throw new Error("EMA did not create a separate pane.");
report.paneInitial = await panePage.evaluate((emaId) => {
  const chart = window.__chart;
  const rows = [...document.querySelectorAll(".pane-chrome__indicators .chart-legend__study")];
  return {
    panes: chart.getPaneLayout().panes.map((pane) => ({
      id: pane.id,
      main: pane.main,
      height: pane.height,
      collapsed: pane.collapsed,
      studyIds: pane.studyIds,
      scales: pane.scales.map((scale) => ({ side: scale.side, mode: scale.mode })),
    })),
    headers: document.querySelectorAll(".pane-chrome__pane").length,
    headerText: [...document.querySelectorAll(".pane-chrome__header")].map((header) => header.innerText.trim()),
    mainDeleteHidden: document.querySelector('.pane-chrome__pane[data-pane-main="true"] [data-pane-action="delete"]')?.hidden ?? null,
    mainCollapseHidden: document.querySelector('.pane-chrome__pane[data-pane-main="true"] [data-pane-action="collapse"]')?.hidden ?? null,
    emaRowPane: rows.find((row) => row.dataset.studyId === emaId)?.closest(".pane-chrome__pane")?.dataset.paneId ?? null,
    volumeRowPane: rows.find((row) => row.dataset.studyId === "volume-default")?.closest(".pane-chrome__pane")?.dataset.paneId ?? null,
    statusStudies: document.querySelectorAll("[data-cell-legend] .chart-legend__study").length,
    rowIds: rows.map((row) => row.dataset.studyId),
  };
}, paneEmaId);
if (report.paneInitial.panes.length !== 2 || report.paneInitial.headers !== 2 ||
    report.paneInitial.headerText.some((text) => text !== "") ||
    report.paneInitial.mainDeleteHidden !== true ||
    report.paneInitial.mainCollapseHidden !== true ||
    report.paneInitial.emaRowPane !== paneEmaPaneId ||
    report.paneInitial.volumeRowPane !== "main" ||
    report.paneInitial.statusStudies !== 0 ||
    !report.paneInitial.rowIds.includes(paneEmaId)) {
  throw new Error(`Pane chrome/legend ownership is wrong: ${JSON.stringify(report.paneInitial)}`);
}

report.paneBackgrounds = await panePage.evaluate(() => {
  const chart = window.__chart;
  const layout = chart.layout;
  const layer = chart.layers.layers.grid;
  const canvas = layer.canvas;
  const ctx = layer.ctx;
  const host = chart.host.getBoundingClientRect();
  const dpr = canvas.width / Math.max(1, host.width);
  const rgb = (color) => {
    const probe = document.createElement("canvas").getContext("2d");
    probe.fillStyle = color;
    probe.fillRect(0, 0, 1, 1);
    return [...probe.getImageData(0, 0, 1, 1).data];
  };
  const whole = (value, fallback = 0) => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(0, Math.round(number)) : fallback;
  };
  const dominant = (x, y, width, height) => {
    const left = whole(x * dpr);
    const top = whole(y * dpr);
    const w = Math.max(1, whole(width * dpr, 1));
    const h = Math.max(1, whole(height * dpr, 1));
    const data = ctx.getImageData(left, top, w, h).data;
    const counts = new Map();
    for (let index = 0; index < data.length; index += 16) {
      const key = `${data[index]},${data[index + 1]},${data[index + 2]},${data[index + 3]}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    let best = [0, 0, 0, 0];
    let bestCount = -1;
    for (const [key, count] of counts) {
      if (count <= bestCount) continue;
      bestCount = count;
      best = key.split(",").map(Number);
    }
    return best;
  };
  const close = (a, b, tolerance = 2) =>
    a.length === b.length && a.every((value, index) => Math.abs(value - b[index]) <= tolerance);
  const main = layout.panes.find((pane) => pane.main && pane.visible);
  const study = layout.panes.find((pane) => !pane.main && pane.visible);
  if (!main || !study) return null;
  const bg = rgb(chart.theme.bg);
  const axis = rgb(chart.theme.axis);
  const rightAxisW = layout.rightAxisW ?? layout.priceAxisW ?? 0;
  const volumeHeight = layout.volumeHeight ?? 0;
  const mainBody = dominant(layout.plotLeft + 24, main.top + 18, Math.max(20, layout.plotWidth * 0.5), Math.max(20, main.height - volumeHeight - 32));
  const studyBody = dominant(layout.plotLeft + 24, study.top + 18, Math.max(20, layout.plotWidth * 0.5), Math.max(20, study.height - 28));
  const margin = dominant(layout.plotLeft + 24, 1, 80, 5);
  const mainGutter = dominant(layout.plotRight + 2, main.top + 4, Math.max(1, rightAxisW - 4), Math.max(8, main.height - 8));
  const studyGutter = dominant(layout.plotRight + 2, study.top + 4, Math.max(1, rightAxisW - 4), Math.max(8, study.height - 8));
  return { bg, axis, mainBody, studyBody, margin, mainGutter, studyGutter };
});
const paneBackgrounds = report.paneBackgrounds;
const sameColor = (a, b) => !!a && !!b && a.every((value, index) => Math.abs(value - b[index]) <= 2);
if (!paneBackgrounds || !sameColor(paneBackgrounds.mainBody, paneBackgrounds.bg) ||
    !sameColor(paneBackgrounds.studyBody, paneBackgrounds.bg) ||
    !sameColor(paneBackgrounds.margin, paneBackgrounds.bg) ||
    !sameColor(paneBackgrounds.mainGutter, paneBackgrounds.axis) ||
    !sameColor(paneBackgrounds.studyGutter, paneBackgrounds.axis) ||
    paneBackgrounds.mainGutter[3] !== 255 || paneBackgrounds.studyGutter[3] !== 255) {
  throw new Error(`Pane bodies/scales do not share opaque chart backgrounds: ${JSON.stringify(paneBackgrounds)}`);
}

const paneHover = async (paneId, offset = 10) => {
  const position = await panePage.evaluate(({ id, offset: yOffset }) => {
    const chart = window.__chart;
    const pane = chart.layout?.panes?.find((item) => item.id === id);
    const rect = chart.host.getBoundingClientRect();
    if (!pane) return null;
    return { x: rect.left + pane.plotLeft + 24, y: rect.top + pane.top + yOffset };
  }, { id: paneId, offset });
  if (!position) throw new Error(`Pane ${paneId} is missing for hover coverage.`);
  await panePage.mouse.move(position.x, position.y);
  await panePage.waitForTimeout(110);
  return panePage.evaluate(() => [...document.querySelectorAll(".pane-chrome__pane")].map((node) => ({
    id: node.dataset.paneId,
    hovered: node.classList.contains("is-hovered"),
    collapseHidden: node.querySelector('[data-pane-action="collapse"]')?.hidden ?? null,
    deleteHidden: node.querySelector('[data-pane-action="delete"]')?.hidden ?? null,
  })));
};
report.paneHover = {
  main: await paneHover("main"),
  ema: await paneHover(paneEmaPaneId),
  empty: await paneHover("main", 120),
};
const mainHover = report.paneHover.main.find((pane) => pane.id === "main");
const emaHover = report.paneHover.ema.find((pane) => pane.id === paneEmaPaneId);
if (
  !mainHover?.hovered || mainHover.collapseHidden !== true || mainHover.deleteHidden !== true ||
  report.paneHover.main.filter((pane) => pane.hovered).length !== 1 ||
  !emaHover?.hovered || report.paneHover.ema.filter((pane) => pane.hovered).length !== 1 ||
  report.paneHover.ema.find((pane) => pane.id === "main")?.hovered ||
  report.paneHover.empty.some((pane) => pane.hovered)
) {
  throw new Error(`Pane hover controls are not scoped to the hovered pane: ${JSON.stringify(report.paneHover)}`);
}

const paneEmaRow = panePage.locator(`.pane-chrome__indicators .chart-legend__study[data-study-id="${paneEmaId}"]`);
await paneEmaRow.dblclick();
await panePage.waitForTimeout(140);
const rowDoubleClick = await panePage.evaluate(() => ({
  open: !document.querySelector("#study-settings")?.hidden,
  title: document.querySelector("#study-settings-title")?.textContent ?? "",
  length: document.querySelector('[data-study-input="length"]')?.value ?? null,
}));
if (!rowDoubleClick.open || rowDoubleClick.title !== "Exponential Moving Average" || rowDoubleClick.length !== "20") {
  throw new Error(`Indicator row double-click did not target its instance: ${JSON.stringify(rowDoubleClick)}`);
}
await panePage.locator("#cancel-study-settings").click();
await panePage.waitForTimeout(100);

await paneEmaRow.click({ button: "right" });
await panePage.waitForTimeout(140);
const rowMenu = await panePage.evaluate(() => ({
  label: document.querySelector(".context-menu")?.getAttribute("aria-label") ?? null,
  group: document.querySelector(".context-menu .context-menu__group-title")?.textContent ?? null,
  labels: [...document.querySelectorAll(".context-menu__label")].map((node) => node.textContent),
}));
if (rowMenu.label !== "Indicator actions" || rowMenu.group !== "Exponential Moving Average" ||
    !rowMenu.labels.includes("Hide Exponential Moving Average") ||
    !rowMenu.labels.includes("Settings for Exponential Moving Average…") ||
    !rowMenu.labels.includes("Duplicate Exponential Moving Average") ||
    !rowMenu.labels.includes("Move to") ||
    !rowMenu.labels.includes("Pin to scale") ||
    !rowMenu.labels.includes("Remove Exponential Moving Average") ||
    rowMenu.labels.includes("Reset view") || rowMenu.labels.includes("Chart settings…")) {
  throw new Error(`Indicator context menu is not instance-specific: ${JSON.stringify(rowMenu)}`);
}
await panePage.locator(".context-menu__item", { hasText: "Move to" }).hover();
await panePage.waitForTimeout(100);
const rowMoveSubmenu = await panePage.evaluate(() =>
  [...document.querySelectorAll(".context-menu--sub .context-menu__label")].map((node) => node.textContent),
);
if (JSON.stringify(rowMoveSubmenu) !== JSON.stringify(["New pane above", "Existing pane above", "New pane below"])) {
  throw new Error(`Indicator Move to submenu is wrong: ${JSON.stringify(rowMoveSubmenu)}`);
}
await panePage.locator(".context-menu--sub .context-menu__item", { hasText: "New pane above" }).click();
await panePage.waitForTimeout(300);
const rowMoved = await panePage.evaluate((id) => {
  const chart = window.__chart;
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
  const row = document.querySelector(`.pane-chrome__indicators .chart-legend__study[data-study-id="${id}"]`);
  return {
    paneId: evaluation?.instance.paneId ?? null,
    rowPaneId: row?.closest(".pane-chrome__pane")?.dataset.paneId ?? null,
    paneIds: chart.getPaneLayout().panes.map((pane) => pane.id),
  };
}, paneEmaId);
if (!rowMoved.paneId || rowMoved.paneId === paneEmaPaneId || rowMoved.rowPaneId !== rowMoved.paneId ||
    rowMoved.paneIds.includes(paneEmaPaneId)) {
  throw new Error(`Moving an indicator did not move its row/auto-remove the old pane: ${JSON.stringify({ before: paneEmaPaneId, ...rowMoved })}`);
}
paneEmaPaneId = rowMoved.paneId;
report.indicatorRowOwnership = { initial: report.paneInitial, hover: report.paneHover, doubleClick: rowDoubleClick, menu: rowMenu, moved: rowMoved };

await (await paneHeaderButton(paneEmaPaneId, "up")).click();
await panePage.waitForTimeout(220);
let paneOrder = await panePage.evaluate(() => window.__chart.getPaneLayout().panes.map((pane) => pane.id));
if (paneOrder[0] !== paneEmaPaneId) throw new Error(`Pane up did not reorder the stack: ${JSON.stringify(paneOrder)}`);
await (await paneHeaderButton(paneEmaPaneId, "down")).click();
await panePage.waitForTimeout(220);
paneOrder = await panePage.evaluate(() => window.__chart.getPaneLayout().panes.map((pane) => pane.id));
if (paneOrder.at(-1) !== paneEmaPaneId) throw new Error(`Pane down did not reorder the stack: ${JSON.stringify(paneOrder)}`);

const paneHeightBeforeCollapse = await panePage.evaluate((id) => {
  return window.__chart.getPaneLayout().panes.find((pane) => pane.studyIds.includes(id))?.height ?? 0;
}, paneEmaId);
await (await paneHeaderButton(paneEmaPaneId, "collapse")).click();
await panePage.waitForTimeout(220);
let collapsedState = await panePage.evaluate((id) => {
  const pane = window.__chart.getPaneLayout().panes.find((item) => item.studyIds.includes(id));
  return {
    collapsed: pane?.collapsed ?? null,
    header: document.querySelectorAll(`.pane-chrome__pane[data-pane-id="${pane?.id}"]`).length,
    visible: window.__chart.layout?.panes?.find((item) => item.id === pane?.id)?.visible ?? null,
  };
}, paneEmaId);
if (!collapsedState.collapsed || collapsedState.header !== 1 || collapsedState.visible !== false) {
  throw new Error(`Collapsed pane header did not remain available: ${JSON.stringify(collapsedState)}`);
}
await (await paneHeaderButton(paneEmaPaneId, "collapse")).click();
await panePage.waitForTimeout(220);
const paneHeightAfterExpand = await panePage.evaluate((id) => {
  return window.__chart.getPaneLayout().panes.find((pane) => pane.studyIds.includes(id))?.height ?? 0;
}, paneEmaId);
if (paneHeightAfterExpand < 72 || Math.abs(paneHeightAfterExpand - paneHeightBeforeCollapse) > 2) {
  throw new Error(`Pane expand did not restore its height: ${JSON.stringify({ before: paneHeightBeforeCollapse, after: paneHeightAfterExpand })}`);
}

const splitter = panePage.locator(".pane-chrome__splitter").first();
const splitterBox = await splitter.boundingBox();
if (!splitterBox) throw new Error("Pane splitter is missing.");
const splitBefore = await panePage.evaluate(() => window.__chart.getPaneLayout().panes.map((pane) => pane.height));
await panePage.mouse.move(splitterBox.x + splitterBox.width / 2, splitterBox.y + splitterBox.height / 2);
await panePage.mouse.down();
await panePage.mouse.move(splitterBox.x + splitterBox.width / 2, splitterBox.y + splitterBox.height / 2 - 44, { steps: 6 });
await panePage.mouse.up();
await panePage.waitForTimeout(260);
const splitAfter = await panePage.evaluate(() => window.__chart.getPaneLayout().panes.map((pane) => pane.height));
if (Math.abs(splitAfter[0] - splitBefore[0]) < 20 || Math.abs(splitAfter[1] - splitBefore[1]) < 20) {
  throw new Error(`Pane splitter did not resize heights: ${JSON.stringify({ splitBefore, splitAfter })}`);
}

const paneIdentityBefore = await panePage.evaluate(() => window.__chart.getPaneLayout().panes.map((pane) => ({
  id: pane.id,
  main: pane.main,
  height: pane.height,
  collapsed: pane.collapsed,
  studyIds: pane.studyIds,
  scales: pane.scales.map((scale) => ({ side: scale.side, mode: scale.mode })),
})));
await panePage.evaluate(() => window.__chart.setSymbol("AAPL"));
await panePage.waitForFunction(() => window.__chart.symbol === "AAPL");
await panePage.waitForTimeout(350);
await panePage.evaluate(() => window.__chart.setTimeframe("1W"));
await panePage.waitForFunction(() => window.__chart.timeframe === "1W");
await panePage.waitForTimeout(450);
const paneIdentityAfter = await panePage.evaluate(() => window.__chart.getPaneLayout().panes.map((pane) => ({
  id: pane.id,
  main: pane.main,
  height: pane.height,
  collapsed: pane.collapsed,
  studyIds: pane.studyIds,
  scales: pane.scales.map((scale) => ({ side: scale.side, mode: scale.mode })),
})));
if (JSON.stringify(paneIdentityAfter) !== JSON.stringify(paneIdentityBefore)) {
  throw new Error(`Pane order/heights/studies/scales changed across symbol/timeframe: ${JSON.stringify({ before: paneIdentityBefore, after: paneIdentityAfter })}`);
}

await (await paneHeaderButton(paneEmaPaneId, "maximize")).click();
await panePage.waitForTimeout(220);
const maximized = await panePage.evaluate(() => ({
  id: window.__chart.maximizedPaneId,
  visible: window.__chart.layout?.panes?.filter((pane) => pane.visible).map((pane) => pane.id) ?? [],
}));
if (maximized.id !== paneEmaPaneId || maximized.visible.length !== 1 || maximized.visible[0] !== paneEmaPaneId) {
  throw new Error(`Pane header maximize did not isolate the pane: ${JSON.stringify(maximized)}`);
}
await panePage.evaluate(() => window.__chart.host.focus());
await panePage.keyboard.press("Escape");
await panePage.waitForTimeout(200);
const restoredPaneStack = await panePage.evaluate(() => ({
  maximized: window.__chart.maximizedPaneId,
  panes: window.__chart.layout?.panes?.filter((pane) => pane.visible).length ?? 0,
}));
if (restoredPaneStack.maximized !== null || restoredPaneStack.panes < 2) {
  throw new Error(`Escape did not restore the pane stack: ${JSON.stringify(restoredPaneStack)}`);
}

const emaScaleId = await panePage.evaluate((id) => {
  return window.__chart.getStudyEvaluations().find((item) => item.instance.id === id)?.instance.scaleId ?? null;
}, paneEmaId);
if (!emaScaleId) throw new Error("EMA pane did not expose a pane scale.");
const paneAxis = await panePage.evaluate(({ id, scaleId }) => {
  const chart = window.__chart;
  const pane = chart.layout?.panes?.find((item) => item.studyIds.includes(id));
  const scale = pane?.scales.find((item) => item.id === scaleId);
  const rect = chart.host.getBoundingClientRect();
  if (!pane || !scale) return null;
  return {
    x: rect.left + scale.axisX + scale.axisWidth / 2,
    y: rect.top + pane.top + pane.height / 2,
  };
}, { id: paneEmaId, scaleId: emaScaleId });
if (!paneAxis) throw new Error("EMA pane axis is missing.");
await panePage.mouse.move(paneAxis.x, paneAxis.y);
await panePage.mouse.wheel(0, -120);
await panePage.waitForTimeout(160);
const scaleAfterWheel = await panePage.evaluate(({ id, scaleId }) => {
  const chart = window.__chart;
  const pane = chart.getPaneLayout().panes.find((item) => item.studyIds.includes(id));
  const scale = pane?.scales.find((item) => item.id === scaleId);
  const runtime = chart.paneScales.get(scaleId);
  return { state: scale, manual: runtime?.manual ?? null };
}, { id: paneEmaId, scaleId: emaScaleId });
if (scaleAfterWheel.state?.manualRange?.min == null || scaleAfterWheel.state?.manualRange?.max == null || !scaleAfterWheel.manual) {
  throw new Error(`Wheel over a pane axis did not zoom that scale: ${JSON.stringify(scaleAfterWheel)}`);
}
await panePage.mouse.move(paneAxis.x, paneAxis.y);
await panePage.mouse.down();
await panePage.mouse.move(paneAxis.x, paneAxis.y + 36, { steps: 5 });
await panePage.mouse.up();
await panePage.waitForTimeout(160);
const scaleAfterDrag = await panePage.evaluate(({ id, scaleId }) => {
  const chart = window.__chart;
  const pane = chart.getPaneLayout().panes.find((item) => item.studyIds.includes(id));
  return pane?.scales.find((item) => item.id === scaleId) ?? null;
}, { id: paneEmaId, scaleId: emaScaleId });
if (scaleAfterDrag?.manualRange?.min == null || scaleAfterDrag?.manualRange?.max == null) {
  throw new Error("Dragging a pane axis did not set its manual range.");
}
await panePage.mouse.dblclick(paneAxis.x, paneAxis.y);
await panePage.waitForTimeout(160);
const scaleAfterAxisReset = await panePage.evaluate(({ id, scaleId }) => {
  const chart = window.__chart;
  const pane = chart.getPaneLayout().panes.find((item) => item.studyIds.includes(id));
  return pane?.scales.find((item) => item.id === scaleId) ?? null;
}, { id: paneEmaId, scaleId: emaScaleId });
if (scaleAfterAxisReset?.manualRange != null) {
  throw new Error("Double-clicking a pane axis did not reset only that scale.");
}
report.hiddenPlotScale = await panePage.evaluate(async ({ id, scaleId }) => {
  const chart = window.__chart;
  const read = () => {
    const scale = chart.paneScales.get(scaleId);
    return scale ? { min: scale.min, max: scale.max } : null;
  };
  const before = read();
  chart.updateStudyConfig(id, { plots: { ema: { visible: false, type: "line" } } });
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const hidden = read();
  chart.updateStudyConfig(id, { plots: { ema: { visible: true, type: "line" } } });
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const restored = read();
  return { before, hidden, restored };
}, { id: paneEmaId, scaleId: emaScaleId });
if (!report.hiddenPlotScale.before || !report.hiddenPlotScale.hidden ||
    report.hiddenPlotScale.before.min === report.hiddenPlotScale.hidden.min &&
    report.hiddenPlotScale.before.max === report.hiddenPlotScale.hidden.max) {
  throw new Error(`Hidden study plot still contributed to its pane scale: ${JSON.stringify(report.hiddenPlotScale)}`);
}

// Pane-level A/L controls: auto-scale and log are independent per pane.
async function revealScaleControls(paneId) {
  const position = await panePage.evaluate((id) => {
    const chart = window.__chart;
    const pane = chart.layout?.panes?.find((item) => item.id === id);
    if (!pane) return null;
    const rect = chart.host.getBoundingClientRect();
    return {
      x: rect.left + chart.layout.plotRight + (chart.layout.priceAxisW ?? 0) / 2,
      y: rect.top + (pane.top + pane.bottom) / 2,
    };
  }, paneId);
  if (!position) throw new Error(`Cannot reveal scale controls for pane ${paneId}.`);
  await panePage.mouse.move(position.x, position.y);
  await panePage.waitForTimeout(100);
}

const paneControlIds = await panePage.evaluate((emaId) => {
  const chart = window.__chart;
  const panes = chart.getPaneLayout().panes;
  return {
    main: panes.find((pane) => pane.main)?.id ?? null,
    ema: panes.find((pane) => pane.studyIds.includes(emaId))?.id ?? null,
    controls: chart.getPaneScaleControls(),
  };
}, paneEmaId);
if (!paneControlIds.main || !paneControlIds.ema) {
  throw new Error(`Pane A/L controls could not resolve panes: ${JSON.stringify(paneControlIds)}`);
}
const emaAutoButton = panePage.locator(
  `.pane-chrome__pane[data-pane-id="${paneControlIds.ema}"] [data-pane-scale-action="auto"]`,
);
const emaLogButton = panePage.locator(
  `.pane-chrome__pane[data-pane-id="${paneControlIds.ema}"] [data-pane-scale-action="log"]`,
);
const mainLogButton = panePage.locator(
  `.pane-chrome__pane[data-pane-id="${paneControlIds.main}"] [data-pane-scale-action="log"]`,
);
const initialPaneControls = await panePage.evaluate((emaId) => {
  const chart = window.__chart;
  const pane = chart.getPaneLayout().panes.find((item) => item.studyIds.includes(emaId));
  return {
    auto: pane?.scales[0]?.manualRange == null,
    log: pane?.scales[0]?.mode === "log",
    mainMode: chart.scaleMode,
    autoPressed: document.querySelector(
      `.pane-chrome__pane[data-pane-id="${pane?.id}"] [data-pane-scale-action="auto"]`,
    )?.getAttribute("aria-pressed"),
    logPressed: document.querySelector(
      `.pane-chrome__pane[data-pane-id="${pane?.id}"] [data-pane-scale-action="log"]`,
    )?.getAttribute("aria-pressed"),
  };
}, paneEmaId);
if (!initialPaneControls.auto || initialPaneControls.log !== false ||
    initialPaneControls.mainMode !== "linear" ||
    initialPaneControls.autoPressed !== "true" || initialPaneControls.logPressed !== "false") {
  throw new Error(`Initial pane A/L state is wrong: ${JSON.stringify(initialPaneControls)}`);
}

await revealScaleControls(paneControlIds.ema);
await emaAutoButton.click();
await panePage.waitForTimeout(180);
const emaManual = await panePage.evaluate(({ emaId, paneId }) => {
  const chart = window.__chart;
  const pane = chart.getPaneLayout().panes.find((item) => item.id === paneId);
  const scale = pane?.scales[0];
  const live = scale ? chart.paneScales.get(scale.id) : null;
  return {
    min: live?.min ?? null,
    max: live?.max ?? null,
    manualRange: scale?.manualRange ?? null,
    control: chart.getPaneScaleControls().find((item) => item.paneId === paneId) ?? null,
    pressed: document.querySelector(
      `.pane-chrome__pane[data-pane-id="${paneId}"] [data-pane-scale-action="auto"]`,
    )?.getAttribute("aria-pressed"),
    emaPane: chart.getStudyEvaluations().find((item) => item.instance.id === emaId)?.instance.paneId ?? null,
  };
}, { emaId: paneEmaId, paneId: paneControlIds.ema });
if (emaManual.manualRange == null || emaManual.min == null || emaManual.max == null ||
    emaManual.control?.auto !== false || emaManual.pressed !== "false") {
  throw new Error(`Pane A did not switch to manual scale: ${JSON.stringify(emaManual)}`);
}
await revealScaleControls(paneControlIds.ema);
await emaAutoButton.click();
await panePage.waitForTimeout(180);
const emaAuto = await panePage.evaluate((paneId) => {
  const chart = window.__chart;
  const pane = chart.getPaneLayout().panes.find((item) => item.id === paneId);
  return {
    manualRange: pane?.scales[0]?.manualRange ?? null,
    control: chart.getPaneScaleControls().find((item) => item.paneId === paneId) ?? null,
    pressed: document.querySelector(
      `.pane-chrome__pane[data-pane-id="${paneId}"] [data-pane-scale-action="auto"]`,
    )?.getAttribute("aria-pressed"),
  };
}, paneControlIds.ema);
if (emaAuto.manualRange != null || emaAuto.control?.auto !== true || emaAuto.pressed !== "true") {
  throw new Error(`Pane A did not return to automatic scale: ${JSON.stringify(emaAuto)}`);
}

await panePage.mouse.move(paneAxis.x, paneAxis.y);
await panePage.mouse.wheel(0, -120);
await panePage.waitForTimeout(180);
const autoAfterManualWheel = await panePage.evaluate((paneId) => ({
  control: window.__chart.getPaneScaleControls().find((item) => item.paneId === paneId) ?? null,
  pressed: document.querySelector(
    `.pane-chrome__pane[data-pane-id="${paneId}"] [data-pane-scale-action="auto"]`,
  )?.getAttribute("aria-pressed"),
}), paneControlIds.ema);
if (autoAfterManualWheel.control?.auto !== false || autoAfterManualWheel.pressed !== "false") {
  throw new Error(`Manual pane zoom did not switch A off: ${JSON.stringify(autoAfterManualWheel)}`);
}
await panePage.mouse.dblclick(paneAxis.x, paneAxis.y);
await panePage.waitForTimeout(180);
const autoAfterAxisResetAgain = await panePage.evaluate((paneId) => ({
  control: window.__chart.getPaneScaleControls().find((item) => item.paneId === paneId) ?? null,
  pressed: document.querySelector(
    `.pane-chrome__pane[data-pane-id="${paneId}"] [data-pane-scale-action="auto"]`,
  )?.getAttribute("aria-pressed"),
}), paneControlIds.ema);
if (autoAfterAxisResetAgain.control?.auto !== true || autoAfterAxisResetAgain.pressed !== "true") {
  throw new Error(`Pane-axis reset did not switch A on: ${JSON.stringify(autoAfterAxisResetAgain)}`);
}
report.paneAutoManualWheel = { autoAfterManualWheel, autoAfterAxisResetAgain };

await revealScaleControls(paneControlIds.ema);
await emaLogButton.click();
await panePage.waitForTimeout(180);
const emaLog = await panePage.evaluate(({ emaId, paneId }) => {
  const chart = window.__chart;
  const pane = chart.getPaneLayout().panes.find((item) => item.id === paneId);
  return {
    log: pane?.scales[0]?.mode === "log",
    mode: chart.paneScales.get(pane?.scales[0]?.id)?.mode ?? null,
    control: chart.getPaneScaleControls().find((item) => item.paneId === paneId) ?? null,
    mainMode: chart.scaleMode,
    pressed: document.querySelector(
      `.pane-chrome__pane[data-pane-id="${paneId}"] [data-pane-scale-action="log"]`,
    )?.getAttribute("aria-pressed"),
    emaPane: chart.getStudyEvaluations().find((item) => item.instance.id === emaId)?.instance.paneId ?? null,
  };
}, { emaId: paneEmaId, paneId: paneControlIds.ema });
if (emaLog.log !== true || emaLog.mode !== "log" || emaLog.control?.log !== true ||
    emaLog.mainMode !== "linear" || emaLog.pressed !== "true") {
  throw new Error(`Pane L was not isolated to its pane: ${JSON.stringify(emaLog)}`);
}
await revealScaleControls(paneControlIds.ema);
await emaLogButton.click();
await panePage.waitForTimeout(160);

await revealScaleControls(paneControlIds.main);
await mainLogButton.click();
await panePage.waitForTimeout(180);
const mainLog = await panePage.evaluate(({ emaPaneId, mainPaneId }) => {
  const chart = window.__chart;
  const emaPane = chart.getPaneLayout().panes.find((item) => item.id === emaPaneId);
  return {
    mainMode: chart.scaleMode,
    settingsMode: chart.getSettings().scales.mode,
    mainControl: chart.getPaneScaleControls().find((item) => item.paneId === mainPaneId) ?? null,
    emaControl: chart.getPaneScaleControls().find((item) => item.paneId === emaPaneId) ?? null,
    emaLog: emaPane?.scales[0]?.mode === "log",
    pressed: document.querySelector(
      `.pane-chrome__pane[data-pane-id="${mainPaneId}"] [data-pane-scale-action="log"]`,
    )?.getAttribute("aria-pressed"),
  };
}, { emaPaneId: paneControlIds.ema, mainPaneId: paneControlIds.main });
if (mainLog.mainMode !== "log" || mainLog.settingsMode !== "log" ||
    mainLog.mainControl?.log !== true || mainLog.emaControl?.log !== false ||
    mainLog.emaLog !== false || mainLog.pressed !== "true") {
  throw new Error(`Main pane L was not isolated from the study pane: ${JSON.stringify(mainLog)}`);
}
await revealScaleControls(paneControlIds.main);
await mainLogButton.click();
await panePage.waitForTimeout(160);
report.paneScaleControls = { initialPaneControls, emaManual, emaAuto, emaLog, mainLog };

await openStudySettings("Exponential Moving Average");
await panePage.locator('[data-study-scale-pin]').selectOption("new-left");
await applyStudySettings();
const pinnedLeft = await panePage.evaluate((id) => {
  const chart = window.__chart;
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
  const pane = chart.getPaneLayout().panes.find((item) => item.id === evaluation?.instance.paneId);
  return {
    instance: evaluation?.instance,
    scales: pane?.scales ?? [],
    leftAxisW: chart.layout?.leftAxisW ?? 0,
    rightAxisW: chart.layout?.rightAxisW ?? 0,
  };
}, paneEmaId);
if (pinnedLeft.instance?.scaleId == null || !pinnedLeft.scales.some((scale) => scale.id === pinnedLeft.instance.scaleId && scale.side === "left") ||
    pinnedLeft.leftAxisW <= 0 || pinnedLeft.rightAxisW <= 0) {
  throw new Error(`New left scale was not pinned/rendered: ${JSON.stringify(pinnedLeft)}`);
}
report.paneLeftGutter = await panePage.evaluate(() => {
  const chart = window.__chart;
  const layout = chart.layout;
  const layer = chart.layers.layers.grid;
  const host = chart.host.getBoundingClientRect();
  const dpr = layer.canvas.width / Math.max(1, host.width);
  const rgb = (color) => {
    const probe = document.createElement("canvas").getContext("2d");
    probe.fillStyle = color;
    probe.fillRect(0, 0, 1, 1);
    return [...probe.getImageData(0, 0, 1, 1).data];
  };
  const pixel = (pane) => [...layer.ctx.getImageData(
    Math.max(2, Math.round(4 * dpr)),
    Math.round((pane.top + pane.height / 2) * dpr),
    1,
    1,
  ).data];
  const main = layout.panes.find((pane) => pane.main && pane.visible);
  const study = layout.panes.find((pane) => !pane.main && pane.visible);
  return { axis: rgb(chart.theme.axis), main: main ? pixel(main) : null, study: study ? pixel(study) : null };
});
const leftGutter = report.paneLeftGutter;
const sameLeftAxis = (value) => leftGutter && value && value.every((channel, index) => Math.abs(channel - leftGutter.axis[index]) <= 2);
if (!sameLeftAxis(leftGutter.main) || !sameLeftAxis(leftGutter.study) || leftGutter.main[3] !== 255 || leftGutter.study[3] !== 255) {
  throw new Error(`Left pane scale gutters are not opaque axis segments: ${JSON.stringify(leftGutter)}`);
}

await openStudySettings("Exponential Moving Average");
await panePage.locator('[data-study-scale-pin]').selectOption("no-scale");
await applyStudySettings();
const pinnedNoScale = await panePage.evaluate((id) => {
  const chart = window.__chart;
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
  return { scaleId: evaluation?.instance.scaleId ?? null, hasHit: !!chart.hitTestStudy({ x: 120, y: chart.layout.main.top + 20 }) };
}, paneEmaId);
if (pinnedNoScale.scaleId !== null) {
  throw new Error(`No-scale pinning did not clear the scale assignment: ${JSON.stringify(pinnedNoScale)}`);
}

await openStudySettings("Exponential Moving Average");
await panePage.locator('[data-study-move]').selectOption("new-below");
await applyStudySettings();
const movedBelow = await panePage.evaluate((id) => {
  const chart = window.__chart;
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
  return {
    paneId: evaluation?.instance.paneId ?? null,
    panes: chart.getPaneLayout().panes.map((pane) => ({ id: pane.id, studyIds: pane.studyIds })),
  };
}, paneEmaId);
if (!movedBelow.paneId || movedBelow.paneId === paneEmaPaneId || !movedBelow.panes.some((pane) => pane.studyIds.includes(paneEmaId))) {
  throw new Error(`Move to new pane below failed: ${JSON.stringify(movedBelow)}`);
}
paneEmaPaneId = movedBelow.paneId;

const paneRsiId = await addStudyViaUi("rsi");
if (!paneRsiId) throw new Error("Could not add RSI for relative pane move coverage.");
await panePage.evaluate((id) => window.__chart.updateStudyConfig(id, { pane: "separate", scale: "bounded" }), paneRsiId);
await panePage.waitForTimeout(260);
const paneRsiPaneId = await panePage.evaluate((id) => {
  return window.__chart.getStudyEvaluations().find((item) => item.instance.id === id)?.instance.paneId ?? null;
}, paneRsiId);
if (!paneRsiPaneId) throw new Error("RSI pane did not resolve for A/L coverage.");
const rsiScaleControl = await panePage.evaluate((paneId) => {
  const chart = window.__chart;
  const control = chart.getPaneScaleControls().find((item) => item.paneId === paneId) ?? null;
  const log = document.querySelector(
    `.pane-chrome__pane[data-pane-id="${paneId}"] [data-pane-scale-action="log"]`,
  );
  return {
    control,
    hidden: log?.hidden ?? null,
    disabled: log?.disabled ?? null,
  };
}, paneRsiPaneId);
if (rsiScaleControl.control?.canLog !== false || rsiScaleControl.hidden !== true || rsiScaleControl.disabled !== true) {
  throw new Error(`Bounded RSI pane exposed an invalid log control: ${JSON.stringify(rsiScaleControl)}`);
}
report.rsiScaleControl = rsiScaleControl;
await openStudySettings("Exponential Moving Average");
await panePage.locator('[data-study-move]').selectOption("existing-below");
await applyStudySettings();
const movedExisting = await panePage.evaluate(({ id, targetId }) => {
  const chart = window.__chart;
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
  const target = chart.getStudyEvaluations().find((item) => item.instance.id === targetId);
  return {
    paneId: evaluation?.instance.paneId ?? null,
    targetPaneId: target?.instance.paneId ?? null,
    panes: chart.getPaneLayout().panes.map((pane) => ({ id: pane.id, studyIds: pane.studyIds })),
  };
}, { id: paneEmaId, targetId: paneRsiId });
if (!movedExisting.paneId || movedExisting.paneId !== movedExisting.targetPaneId ||
    movedExisting.panes.filter((pane) => pane.studyIds.includes(paneEmaId)).length !== 1 ||
    movedExisting.panes.some((pane) => pane.id === paneEmaPaneId)) {
  throw new Error(`Move to existing pane below did not merge/auto-remove: ${JSON.stringify(movedExisting)}`);
}

const sharedRows = await panePage.evaluate(({ emaId, rsiId }) => {
  const rows = [...document.querySelectorAll(".pane-chrome__indicators .chart-legend__study")];
  return {
    emaPane: rows.find((row) => row.dataset.studyId === emaId)?.closest(".pane-chrome__pane")?.dataset.paneId ?? null,
    rsiPane: rows.find((row) => row.dataset.studyId === rsiId)?.closest(".pane-chrome__pane")?.dataset.paneId ?? null,
    emaRow: !!rows.find((row) => row.dataset.studyId === emaId),
    rsiRow: !!rows.find((row) => row.dataset.studyId === rsiId),
    paneRowCount: rows.filter((row) => row.closest(".pane-chrome__pane")?.dataset.paneId === rows.find((item) => item.dataset.studyId === emaId)?.closest(".pane-chrome__pane")?.dataset.paneId).length,
  };
}, { emaId: paneEmaId, rsiId: paneRsiId });
if (sharedRows.emaPane !== sharedRows.rsiPane || !sharedRows.emaRow || !sharedRows.rsiRow || sharedRows.paneRowCount !== 2) {
  throw new Error(`Multiple indicators in one pane did not expose both pane-owned rows: ${JSON.stringify(sharedRows)}`);
}

const sharedEmaRow = panePage.locator(`.pane-chrome__indicators .chart-legend__study[data-study-id="${paneEmaId}"]`);
await sharedEmaRow.click({ button: "right" });
await panePage.waitForTimeout(120);
const exactMenu = await panePage.evaluate(() => ({
  label: document.querySelector(".context-menu")?.getAttribute("aria-label") ?? null,
  group: document.querySelector(".context-menu .context-menu__group-title")?.textContent ?? null,
  labels: [...document.querySelectorAll(".context-menu__label")].map((node) => node.textContent),
}));
if (exactMenu.group !== "Exponential Moving Average" || exactMenu.labels.some((label) => label.includes("Relative Strength Index"))) {
  throw new Error(`Indicator menu targeted an unrelated instance: ${JSON.stringify({ exactMenu, sharedRows })}`);
}
await panePage.locator(".context-menu__item", { hasText: "Hide Exponential Moving Average" }).click();
await panePage.waitForTimeout(260);
const hiddenExact = await panePage.evaluate(({ emaId, rsiId }) => {
  const chart = window.__chart;
  const ema = chart.getStudyEvaluations().find((item) => item.instance.id === emaId);
  const rsi = chart.getStudyEvaluations().find((item) => item.instance.id === rsiId);
  const row = document.querySelector(`.pane-chrome__indicators .chart-legend__study[data-study-id="${emaId}"]`);
  return {
    emaVisible: ema?.instance.visible,
    rsiVisible: rsi?.instance.visible !== false,
    rowHidden: row?.classList.contains("is-hidden") ?? false,
    paneCount: chart.getPaneLayout().panes.length,
  };
}, { emaId: paneEmaId, rsiId: paneRsiId });
if (hiddenExact.emaVisible !== false || hiddenExact.rsiVisible !== true || !hiddenExact.rowHidden || hiddenExact.paneCount !== 2) {
  throw new Error(`Hiding one indicator corrupted its pane/neighbour: ${JSON.stringify(hiddenExact)}`);
}
await sharedEmaRow.click({ button: "right" });
await panePage.waitForTimeout(120);
await panePage.locator(".context-menu__item", { hasText: "Show Exponential Moving Average" }).click();
await panePage.waitForTimeout(260);

const sharedEmaMenuButton = sharedEmaRow.locator(".pane-indicator__menu");
const menuButtonBox = await sharedEmaMenuButton.boundingBox();
await sharedEmaMenuButton.click();
await panePage.waitForTimeout(120);
const ellipsisMenu = await panePage.evaluate(() => {
  const panel = document.querySelector(".context-menu");
  return {
    label: panel?.getAttribute("aria-label") ?? null,
    group: panel?.querySelector(".context-menu__group-title")?.textContent ?? null,
    rect: panel?.getBoundingClientRect().toJSON() ?? null,
  };
});
if (ellipsisMenu.label !== "Indicator actions" || ellipsisMenu.group !== "Exponential Moving Average" ||
    !menuButtonBox || !ellipsisMenu.rect ||
    Math.abs(ellipsisMenu.rect.left - menuButtonBox.x) > 2 ||
    ellipsisMenu.rect.top < 0 ||
    ellipsisMenu.rect.bottom > 953) {
  throw new Error(`Indicator ellipsis did not open its anchored menu: ${JSON.stringify({ menuButtonBox, ellipsisMenu })}`);
}
await panePage.keyboard.press("Escape");
await panePage.waitForTimeout(80);
report.indicatorRowActions = { sharedRows, exactMenu, hiddenExact, ellipsisMenu };

const sharedPaneId = movedExisting.targetPaneId;
await (await paneHeaderButton(sharedPaneId, "delete")).click();
await panePage.waitForTimeout(260);
const deletedPane = await panePage.evaluate(({ emaId, rsiId }) => ({
  paneIds: window.__chart.getPaneLayout().panes.map((pane) => pane.id),
  studyIds: window.__chart.getStudyEvaluations().map((item) => item.instance.id),
  emaStillThere: window.__chart.getStudyEvaluations().some((item) => item.instance.id === emaId),
  rsiStillThere: window.__chart.getStudyEvaluations().some((item) => item.instance.id === rsiId),
}), { emaId: paneEmaId, rsiId: paneRsiId });
if (deletedPane.paneIds.includes(sharedPaneId) || deletedPane.emaStillThere || deletedPane.rsiStillThere) {
  throw new Error(`Deleting a pane did not remove its indicators: ${JSON.stringify(deletedPane)}`);
}

const lastPaneStudyId = await addStudyViaUi("sma");
if (!lastPaneStudyId) throw new Error("Could not add SMA for row-delete coverage.");
await panePage.evaluate((id) => window.__chart.updateStudyConfig(id, { pane: "separate", scale: "price" }), lastPaneStudyId);
await panePage.waitForTimeout(280);
const lastPaneId = await panePage.evaluate((id) => window.__chart.getStudyEvaluations().find((item) => item.instance.id === id)?.instance.paneId ?? null, lastPaneStudyId);
const lastPaneRow = panePage.locator(`.pane-chrome__indicators .chart-legend__study[data-study-id="${lastPaneStudyId}"]`);
await lastPaneRow.click({ button: "right" });
await panePage.waitForTimeout(120);
await panePage.locator(".context-menu__item", { hasText: "Pin to scale" }).hover();
await panePage.waitForTimeout(100);
const menuScaleOptions = await panePage.evaluate(() =>
  [...document.querySelectorAll(".context-menu--sub .context-menu__label")].map((node) => node.textContent),
);
if (!menuScaleOptions.includes("Right price scale") || !menuScaleOptions.includes("New left scale") ||
    !menuScaleOptions.includes("New right scale") || !menuScaleOptions.includes("No scale (fullscreen)")) {
  throw new Error(`Indicator scale menu is incomplete: ${JSON.stringify(menuScaleOptions)}`);
}
await panePage.locator(".context-menu--sub .context-menu__item", { hasText: "New left scale" }).click();
await panePage.waitForTimeout(260);
const menuPinnedLeft = await panePage.evaluate((id) => {
  const chart = window.__chart;
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
  const pane = chart.getPaneLayout().panes.find((item) => item.id === evaluation?.instance.paneId);
  return {
    scaleId: evaluation?.instance.scaleId ?? null,
    side: pane?.scales.find((scale) => scale.id === evaluation?.instance.scaleId)?.side ?? null,
    rowPane: document.querySelector(`.pane-chrome__indicators .chart-legend__study[data-study-id="${id}"]`)?.closest(".pane-chrome__pane")?.dataset.paneId ?? null,
  };
}, lastPaneStudyId);
if (menuPinnedLeft.side !== "left" || menuPinnedLeft.rowPane !== lastPaneId) {
  throw new Error(`Indicator menu scale pin failed: ${JSON.stringify(menuPinnedLeft)}`);
}
await lastPaneRow.click({ button: "right" });
await panePage.waitForTimeout(120);
await panePage.locator(".context-menu__item", { hasText: "Duplicate Simple Moving Average" }).click();
await panePage.waitForTimeout(300);
const duplicatedRows = await panePage.evaluate(({ sourceId, paneId }) => {
  const chart = window.__chart;
  const studies = chart.getStudyEvaluations().filter((item) => item.instance.type === "sma");
  return {
    ids: studies.map((item) => item.instance.id),
    paneIds: studies.map((item) => item.instance.paneId),
    rowCount: [...document.querySelectorAll(".pane-chrome__indicators .chart-legend__study")].filter((row) => row.closest(".pane-chrome__pane")?.dataset.paneId === paneId).length,
    sourceStillThere: studies.some((item) => item.instance.id === sourceId),
  };
}, { sourceId: lastPaneStudyId, paneId: lastPaneId });
const duplicateId = duplicatedRows.ids.find((id) => id !== lastPaneStudyId);
if (!duplicateId || duplicatedRows.paneIds.some((id) => id !== lastPaneId) || duplicatedRows.rowCount !== 2 || !duplicatedRows.sourceStillThere) {
  throw new Error(`Indicator duplicate did not stay in its authoritative pane: ${JSON.stringify(duplicatedRows)}`);
}
const duplicateRow = panePage.locator(`.pane-chrome__indicators .chart-legend__study[data-study-id="${duplicateId}"]`);
await duplicateRow.click({ button: "right" });
await panePage.waitForTimeout(120);
await panePage.locator(".context-menu__item", { hasText: "Remove Simple Moving Average" }).click();
await panePage.waitForTimeout(280);
const afterExactRowDelete = await panePage.evaluate(({ sourceId, removedId, paneId }) => {
  const chart = window.__chart;
  return {
    sourceThere: chart.getStudyEvaluations().some((item) => item.instance.id === sourceId),
    removedThere: chart.getStudyEvaluations().some((item) => item.instance.id === removedId),
    paneThere: chart.getPaneLayout().panes.some((pane) => pane.id === paneId),
  };
}, { sourceId: lastPaneStudyId, removedId: duplicateId, paneId: lastPaneId });
if (!afterExactRowDelete.sourceThere || afterExactRowDelete.removedThere || !afterExactRowDelete.paneThere) {
  throw new Error(`Deleting one indicator row removed the wrong study/pane: ${JSON.stringify(afterExactRowDelete)}`);
}
const survivingRow = panePage.locator(`.pane-chrome__indicators .chart-legend__study[data-study-id="${lastPaneStudyId}"]`);
await survivingRow.click({ button: "right" });
await panePage.waitForTimeout(120);
await panePage.locator(".context-menu__item", { hasText: "Remove Simple Moving Average" }).click();
await panePage.waitForTimeout(280);
const afterLastRowDelete = await panePage.evaluate(({ id, paneId }) => {
  const chart = window.__chart;
  return {
    studyThere: chart.getStudyEvaluations().some((item) => item.instance.id === id),
    paneThere: chart.getPaneLayout().panes.some((pane) => pane.id === paneId),
    rowThere: !!document.querySelector(`.pane-chrome__indicators .chart-legend__study[data-study-id="${id}"]`),
  };
}, { id: lastPaneStudyId, paneId: lastPaneId });
if (afterLastRowDelete.studyThere || afterLastRowDelete.paneThere || afterLastRowDelete.rowThere) {
  throw new Error(`Deleting the last indicator row did not remove its pane: ${JSON.stringify(afterLastRowDelete)}`);
}
report.indicatorRowDelete = { lastPaneId, menuScaleOptions, menuPinnedLeft, duplicatedRows, duplicateId, afterExactRowDelete, afterLastRowDelete };

const moveEmaId = await panePage.evaluate(async () => {
  const chart = window.__chart;
  const id = chart.addStudy("ema", { length: 17 });
  chart.updateStudyConfig(id, { pane: "separate", scale: "price" });
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return id;
});
await panePage.waitForTimeout(240);
const moveState = async (id) => panePage.evaluate((studyId) => {
  const chart = window.__chart;
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === studyId);
  const row = document.querySelector(`.pane-chrome__indicators .chart-legend__study[data-study-id="${studyId}"]`);
  return {
    paneId: evaluation?.instance.paneId ?? null,
    rowPaneId: row?.closest(".pane-chrome__pane")?.dataset.paneId ?? null,
    paneIds: chart.getPaneLayout().panes.map((pane) => pane.id),
    paneCount: chart.getPaneLayout().panes.length,
  };
}, id);
const moveReports = [];
let moveMenu = await openIndicatorMoveMenu(moveEmaId);
moveReports.push({ position: "bottom", options: [...moveMenu.labels] });
if (JSON.stringify(moveMenu.labels) !== JSON.stringify(["New pane above", "Existing pane above", "New pane below"])) {
  throw new Error(`Bottom-pane Move to menu is invalid: ${JSON.stringify(moveMenu.labels)}`);
}
let menuStillOpen = await moveMenu.choose("Existing pane above");
let moveAfter = await moveState(moveEmaId);
if (menuStillOpen || moveAfter.paneId !== "main" || moveAfter.rowPaneId !== "main" || moveAfter.paneCount !== 1) {
  throw new Error(`Existing-above move failed at the bottom edge: ${JSON.stringify({ moveAfter, menuStillOpen })}`);
}
moveMenu = await openIndicatorMoveMenu(moveEmaId);
moveReports.push({ position: "top-only", options: [...moveMenu.labels] });
if (JSON.stringify(moveMenu.labels) !== JSON.stringify(["New pane above", "New pane below"])) {
  throw new Error(`Single-pane Move to menu exposed ghost adjacency: ${JSON.stringify(moveMenu.labels)}`);
}
menuStillOpen = await moveMenu.choose("New pane below");
moveAfter = await moveState(moveEmaId);
if (menuStillOpen || moveAfter.paneId === "main" || moveAfter.rowPaneId !== moveAfter.paneId || moveAfter.paneCount !== 2) {
  throw new Error(`New-pane-below move failed: ${JSON.stringify({ moveAfter, menuStillOpen })}`);
}
moveMenu = await openIndicatorMoveMenu(moveEmaId);
moveReports.push({ position: "bottom-again", options: [...moveMenu.labels] });
if (JSON.stringify(moveMenu.labels) !== JSON.stringify(["New pane above", "Existing pane above", "New pane below"])) {
  throw new Error(`Move to menu did not refresh after a prior move: ${JSON.stringify(moveMenu.labels)}`);
}
await moveMenu.choose("Existing pane above");
moveAfter = await moveState(moveEmaId);
if (moveAfter.paneId !== "main" || moveAfter.rowPaneId !== "main" || moveAfter.paneCount !== 1) {
  throw new Error(`Existing-above move after prior moves failed: ${JSON.stringify(moveAfter)}`);
}
moveMenu = await openIndicatorMoveMenu(moveEmaId);
moveReports.push({ position: "top-only-again", options: [...moveMenu.labels] });
await moveMenu.choose("New pane above");
moveAfter = await moveState(moveEmaId);
if (moveAfter.paneId === "main" || moveAfter.rowPaneId !== moveAfter.paneId || moveAfter.paneCount !== 2 ||
    moveAfter.paneIds[0] !== moveAfter.paneId) {
  throw new Error(`New-pane-above move failed at the top edge: ${JSON.stringify(moveAfter)}`);
}
moveMenu = await openIndicatorMoveMenu(moveEmaId);
moveReports.push({ position: "top", options: [...moveMenu.labels] });
if (JSON.stringify(moveMenu.labels) !== JSON.stringify(["New pane above", "Existing pane below", "New pane below"])) {
  throw new Error(`Top-pane Move to menu is invalid: ${JSON.stringify(moveMenu.labels)}`);
}
menuStillOpen = await moveMenu.choose("Existing pane below");
moveAfter = await moveState(moveEmaId);
if (menuStillOpen || moveAfter.paneId !== "main" || moveAfter.rowPaneId !== "main" || moveAfter.paneCount !== 1) {
  throw new Error(`Existing-below move failed at the top edge: ${JSON.stringify({ moveAfter, menuStillOpen })}`);
}
const moveRsiId = await panePage.evaluate(async () => {
  const chart = window.__chart;
  const id = chart.addStudy("rsi", { length: 14 });
  chart.updateStudyConfig(id, { pane: "separate", scale: "bounded" });
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return id;
});
await panePage.waitForTimeout(240);
await panePage.evaluate(async (id) => {
  const chart = window.__chart;
  chart.moveStudyToNewPane(id, "below");
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}, moveEmaId);
await panePage.waitForTimeout(240);
const middlePaneBefore = await moveState(moveEmaId);
moveMenu = await openIndicatorMoveMenu(moveEmaId);
moveReports.push({ position: "middle", options: [...moveMenu.labels] });
if (JSON.stringify(moveMenu.labels) !== JSON.stringify(["New pane above", "Existing pane above", "Existing pane below", "New pane below"])) {
  throw new Error(`Middle-pane Move to menu is invalid: ${JSON.stringify(moveMenu.labels)}`);
}
await moveMenu.choose("Existing pane below");
const middleMove = await moveState(moveEmaId);
const rsiMoveState = await moveState(moveRsiId);
if (middleMove.paneId !== rsiMoveState.paneId || middleMove.rowPaneId !== rsiMoveState.paneId ||
    middleMove.paneCount !== 2 || middleMove.paneIds.includes(middlePaneBefore.paneId)) {
  throw new Error(`Existing-below move from a middle pane failed: ${JSON.stringify({ middleMove, rsiMoveState })}`);
}
await panePage.evaluate(({ emaId, rsiId }) => {
  const chart = window.__chart;
  chart.removeStudy(emaId);
  chart.removeStudy(rsiId);
}, { emaId: moveEmaId, rsiId: moveRsiId });
await panePage.waitForTimeout(240);
report.moveMenuValidation = { reports: moveReports, middleMove, rsiPaneId: rsiMoveState.paneId };

report.volumePaneConversion = await panePage.evaluate(async () => {
  const chart = window.__chart;
  const volume = chart.getStudyEvaluations().find((item) => item.instance.type === "volume");
  if (!volume) return null;
  const rowPane = () => document.querySelector(`.pane-chrome__indicators .chart-legend__study[data-study-id="${volume.instance.id}"]`)?.closest(".pane-chrome__pane")?.dataset.paneId ?? null;
  const beforeRowPane = rowPane();
  chart.updateStudyConfig(volume.instance.id, { pane: "separate", scale: "volume" });
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const separate = chart.getStudyEvaluations().find((item) => item.instance.id === volume.instance.id);
  const separateInstance = separate?.instance ? { ...separate.instance } : null;
  const separatePane = chart.getPaneLayout().panes.find((pane) => pane.id === separate?.instance.paneId);
  const separateScale = separatePane?.scales.find((scale) => scale.id === separate?.instance.scaleId);
  const separateVolumeHeight = chart.layout?.volumeHeight ?? null;
  const separateRowPane = rowPane();
  const back = chart.moveStudyToPane(volume.instance.id, "main");
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const restored = chart.getStudyEvaluations().find((item) => item.instance.id === volume.instance.id);
  return {
    separate: {
      instance: separateInstance,
      pane: separatePane,
      scale: separateScale,
      volumeHeight: separateVolumeHeight,
      rowPane: separateRowPane,
      beforeRowPane,
    },
    back: {
      moved: back,
      instance: restored?.instance,
      volumeHeight: chart.layout?.volumeHeight ?? null,
      volumePane: chart.getPaneLayout().panes.some((pane) => !pane.main && pane.studyIds.includes(volume.instance.id)),
      rowPane: rowPane(),
    },
  };
});
if (!report.volumePaneConversion?.separate.pane ||
    report.volumePaneConversion.separate.scale?.domain !== "volume" ||
    report.volumePaneConversion.separate.scale?.format !== "volume" ||
    report.volumePaneConversion.separate.volumeHeight !== 0 ||
    report.volumePaneConversion.separate.beforeRowPane !== "main" ||
    report.volumePaneConversion.separate.rowPane !== report.volumePaneConversion.separate.pane.id ||
    !report.volumePaneConversion.back.moved || report.volumePaneConversion.back.volumeHeight <= 0 ||
    report.volumePaneConversion.back.volumePane || report.volumePaneConversion.back.rowPane !== "main") {
  throw new Error(`Volume band/pane conversion failed: ${JSON.stringify(report.volumePaneConversion)}`);
}

report.comparePlacements = await panePage.evaluate(async () => {
  const chart = window.__chart;
  const waitForValue = async (id) => {
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
      if (window.__studySeries(evaluation, "compare").some((value) => value != null)) return evaluation;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    return chart.getStudyEvaluations().find((item) => item.instance.id === id) ?? null;
  };
  const priorMode = chart.scaleMode;
  const sameId = chart.addCompare("SPY", "same-percent");
  const sameEvaluation = sameId ? await waitForValue(sameId) : null;
  const same = {
    id: sameId,
    mode: chart.scaleMode,
    priceMode: chart.priceScale.mode,
    finite: window.__studySeries(sameEvaluation, "compare").filter((value) => value != null).length,
    study: chart.getStudies().find((item) => item.id === sameId) ?? null,
  };
  if (sameId) chart.removeStudy(sameId);
  const restored = chart.scaleMode;

  const scaleId = chart.addCompare("SPY", "new-scale");
  const scaleEvaluation = scaleId ? await waitForValue(scaleId) : null;
  const mainAfterScale = chart.getPaneLayout().panes.find((pane) => pane.main);
  const newScale = {
    id: scaleId,
    study: chart.getStudies().find((item) => item.id === scaleId) ?? null,
    scales: mainAfterScale?.scales.length ?? 0,
    mainMode: chart.scaleMode,
    finite: window.__studySeries(scaleEvaluation, "compare").filter((value) => value != null).length,
  };
  if (scaleId) chart.removeStudy(scaleId);
  const scaleCleanup = chart.getPaneLayout().panes.find((pane) => pane.main)?.scales.length ?? 0;

  const panesBefore = chart.getPaneLayout().panes.length;
  const paneId = chart.addCompare("SPY", "new-pane");
  const paneEvaluation = paneId ? await waitForValue(paneId) : null;
  const paneStudy = chart.getStudies().find((item) => item.id === paneId) ?? null;
  const newPane = {
    id: paneId,
    study: paneStudy,
    panes: chart.getPaneLayout().panes.length,
    finite: window.__studySeries(paneEvaluation, "compare").filter((value) => value != null).length,
  };
  if (paneId) chart.removeStudy(paneId);
  const paneCleanup = chart.getPaneLayout().panes.length;
  return { priorMode, same, restored, newScale, scaleCleanup, panesBefore, newPane, paneCleanup };
});
const compareReport = report.comparePlacements;
if (!compareReport ||
    compareReport.same.mode !== "percent" || compareReport.same.priceMode !== "percent" ||
    compareReport.same.finite <= 0 || compareReport.same.study?.scaleId !== "scale-main-price" ||
    compareReport.restored !== compareReport.priorMode ||
    compareReport.newScale.study?.scaleId === "scale-main-price" ||
    compareReport.newScale.scales <= 1 || compareReport.newScale.mainMode !== compareReport.priorMode ||
    compareReport.newScale.finite <= 0 || compareReport.scaleCleanup !== 1 ||
    compareReport.newPane.panes !== compareReport.panesBefore + 1 ||
    !compareReport.newPane.study?.paneId || compareReport.newPane.study.paneId === "main" ||
    compareReport.newPane.finite <= 0 || compareReport.paneCleanup !== compareReport.panesBefore) {
  throw new Error(`Compare placements failed: ${JSON.stringify(compareReport)}`);
}

const manyPaneIds = await panePage.evaluate(async () => {
  const chart = window.__chart;
  const ids = [];
  for (let index = 0; index < 12; index += 1) {
    const id = chart.addStudy("ema", { length: 8 + index });
    chart.updateStudyConfig(id, { pane: "separate", scale: "price" });
    ids.push(id);
  }
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return ids;
});
await panePage.waitForTimeout(260);
const paneOverflow = await panePage.evaluate(() => ({
  scrollExtent: window.__chart.layout?.scrollExtent ?? 0,
  paneCount: window.__chart.getPaneLayout().panes.length,
  scrollbarHidden: document.querySelector(".pane-chrome__scrollbar")?.hidden ?? null,
  firstTop: window.__chart.layout?.panes?.[0]?.top ?? null,
}));
if (paneOverflow.paneCount < 12 || paneOverflow.scrollExtent <= 0 || paneOverflow.scrollbarHidden !== false) {
  throw new Error(`Pane stack did not expose vertical scrolling: ${JSON.stringify(paneOverflow)}`);
}
await panePage.evaluate(() => window.__chart.setPaneScroll(72));
await panePage.waitForTimeout(180);
const paneScrolled = await panePage.evaluate(() => ({
  scrollTop: window.__chart.paneScrollTop,
  firstTop: window.__chart.layout?.panes?.[0]?.top ?? null,
  thumbTransform: document.querySelector(".pane-chrome__thumb")?.style.transform ?? "",
}));
if (paneScrolled.scrollTop <= 0 || paneScrolled.firstTop == null || paneScrolled.firstTop >= paneOverflow.firstTop || !paneScrolled.thumbTransform) {
  throw new Error(`Pane stack did not scroll inside the cell: ${JSON.stringify(paneScrolled)}`);
}
report.paneCoverage = {
  initial: report.paneInitial,
  singlePaneMove: report.singlePaneMove,
  split: { before: splitBefore, after: splitAfter },
  maximize: maximized,
  restored: restoredPaneStack,
  pinnedLeft,
  noScale: pinnedNoScale,
  movedBelow,
  movedExisting,
  deletedPane,
  overflow: paneOverflow,
  scrolled: paneScrolled,
};
if (paneErrors.length) throw new Error(`Pane coverage emitted page errors: ${JSON.stringify(paneErrors.slice(0, 5))}`);
await paneContext.close();

// Projected timeline: the crosshair, time axis and drawing anchors use real
// dates in the empty past/future margins, and survive reload.
const timelineContext = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 });
await timelineContext.addInitScript(installStudyHelpers);
const timelinePage = await timelineContext.newPage();
const timelineErrors = [];
timelinePage.on("console", (message) => {
  if (message.type() === "error") timelineErrors.push(message.text());
});
timelinePage.on("pageerror", (error) => timelineErrors.push(error.stack ?? error.message));
await timelinePage.goto(url, { waitUntil: "networkidle" });
await timelinePage.evaluate(() => localStorage.clear());
await timelinePage.reload({ waitUntil: "networkidle" });
await timelinePage.waitForTimeout(450);
await timelinePage.evaluate(() => window.__chart.panByBars(200));
await timelinePage.waitForTimeout(220);
const futureTimeline = await timelinePage.evaluate(() => {
  const chart = window.__chart;
  const lastIndex = chart.preparedSeries.bars.length - 1;
  const futureIndex = lastIndex + 120;
  const rect = chart.host.getBoundingClientRect();
  return {
    lastIndex,
    lastTime: chart.store.last()?.t ?? null,
    futureIndex,
    futureTime: chart.getTimeAt(futureIndex),
    point: {
      x: rect.left + chart.timeScale.xForIndex(futureIndex),
      y: rect.top + (chart.layout.main.top + chart.layout.main.bottom) / 2,
    },
    ticks: chart.getTimeTicks().map((tick) => ({ index: tick.index, time: tick.time ?? null, label: tick.label ?? null })),
  };
});
if (futureTimeline.lastTime == null || futureTimeline.futureTime <= futureTimeline.lastTime ||
    !futureTimeline.ticks.some((tick) => tick.index > futureTimeline.lastIndex)) {
  throw new Error(`Future timeline did not project dates beyond data: ${JSON.stringify(futureTimeline)}`);
}
await timelinePage.mouse.move(futureTimeline.point.x, futureTimeline.point.y);
await timelinePage.waitForTimeout(180);
const futureCrosshair = await timelinePage.evaluate(() => {
  const chart = window.__chart;
  return {
    index: chart.hover?.index ?? null,
    time: chart.hover ? chart.getTimeAt(chart.hover.index) : null,
    lastIndex: chart.preparedSeries.bars.length - 1,
  };
});
if (futureCrosshair.index == null || futureCrosshair.index <= futureCrosshair.lastIndex ||
    futureCrosshair.time == null || futureCrosshair.time <= futureTimeline.lastTime) {
  throw new Error(`Crosshair did not enter the future margin: ${JSON.stringify(futureCrosshair)}`);
}
const futureAnchors = await timelinePage.evaluate(() => {
  const chart = window.__chart;
  const rect = chart.host.getBoundingClientRect();
  const lastIndex = chart.preparedSeries.bars.length - 1;
  const pointAt = (index, ratio) => ({
    x: rect.left + chart.timeScale.xForIndex(index),
    y: rect.top + chart.layout.main.top + chart.layout.main.height * ratio,
  });
  return {
    first: pointAt(lastIndex + 100, 0.3),
    second: pointAt(lastIndex + 180, 0.5),
  };
});
await timelinePage.evaluate(() => window.__chart.setTool("trendline"));
await timelinePage.mouse.click(futureAnchors.first.x, futureAnchors.first.y);
await timelinePage.mouse.click(futureAnchors.second.x, futureAnchors.second.y);
await timelinePage.waitForTimeout(260);
const futureDrawing = await timelinePage.evaluate(() => {
  const chart = window.__chart;
  const drawing = chart.drawings.at(-1);
  if (!drawing) return null;
  const point = drawing.points.at(-1);
  const index = chart.getIndexForTime(point.t);
  return {
    type: drawing.type,
    lastIndex: chart.preparedSeries.bars.length - 1,
    anchorIndex: index,
    anchorTime: point.t,
    screen: chart.drawingScreenPoint?.(drawing.id) ?? null,
    points: drawing.points,
  };
});
if (!futureDrawing || futureDrawing.anchorIndex <= futureDrawing.lastIndex ||
    futureDrawing.anchorTime <= futureTimeline.lastTime ||
    !futureDrawing.screen || !Number.isFinite(futureDrawing.screen.x)) {
  throw new Error(`Drawing did not anchor to a projected future date: ${JSON.stringify(futureDrawing)}`);
}
await timelinePage.evaluate(() => window.__workspace?.saveNow?.());
await timelinePage.waitForTimeout(220);
await timelinePage.reload({ waitUntil: "networkidle" });
await timelinePage.waitForFunction(() => window.__chart && window.__chart.preparedSeries.bars.length > 0);
await timelinePage.waitForTimeout(350);
const restoredFutureDrawing = await timelinePage.evaluate((points) => {
  const chart = window.__chart;
  const drawing = chart.drawings.at(-1);
  return {
    count: chart.drawings.length,
    points: drawing?.points ?? null,
    index: drawing ? chart.getIndexForTime(drawing.points.at(-1).t) : null,
    lastIndex: chart.preparedSeries.bars.length - 1,
    expectedPoints: points,
  };
}, futureDrawing.points);
if (restoredFutureDrawing.count < 1 || !restoredFutureDrawing.points ||
    JSON.stringify(restoredFutureDrawing.points) !== JSON.stringify(restoredFutureDrawing.expectedPoints) ||
    restoredFutureDrawing.index == null || restoredFutureDrawing.index <= restoredFutureDrawing.lastIndex) {
  throw new Error(`Future drawing did not survive reload: ${JSON.stringify(restoredFutureDrawing)}`);
}
await timelinePage.evaluate(() => window.__chart.panByBars(-1_000_000_000));
await timelinePage.waitForTimeout(180);
const pastTimeline = await timelinePage.evaluate(() => {
  const chart = window.__chart;
  const firstTime = chart.store.first()?.t ?? null;
  const pastIndex = -420;
  const rect = chart.host.getBoundingClientRect();
  return {
    firstTime,
    pastIndex,
    pastTime: chart.getTimeAt(pastIndex),
    point: {
      x: rect.left + chart.timeScale.xForIndex(pastIndex),
      y: rect.top + (chart.layout.main.top + chart.layout.main.bottom) / 2,
    },
    ticks: chart.getTimeTicks().map((tick) => ({ index: tick.index, time: tick.time ?? null })),
  };
});
if (pastTimeline.firstTime == null || pastTimeline.pastTime >= pastTimeline.firstTime ||
    !pastTimeline.ticks.some((tick) => tick.index < 0)) {
  throw new Error(`Past timeline did not project dates before data: ${JSON.stringify(pastTimeline)}`);
}
await timelinePage.mouse.move(pastTimeline.point.x, pastTimeline.point.y);
await timelinePage.waitForTimeout(160);
const pastCrosshair = await timelinePage.evaluate(() => {
  const chart = window.__chart;
  return {
    index: chart.hover?.index ?? null,
    time: chart.hover ? chart.getTimeAt(chart.hover.index) : null,
    firstTime: chart.store.first()?.t ?? null,
  };
});
if (pastCrosshair.index == null || pastCrosshair.index >= 0 ||
    pastCrosshair.time == null || pastCrosshair.time >= pastCrosshair.firstTime) {
  throw new Error(`Crosshair did not enter the past margin: ${JSON.stringify(pastCrosshair)}`);
}
report.projectedTimeline = {
  future: { ...futureTimeline, crosshair: futureCrosshair, drawing: futureDrawing, restored: restoredFutureDrawing },
  past: { ...pastTimeline, crosshair: pastCrosshair },
};
if (timelineErrors.length) throw new Error(`Projected timeline emitted page errors: ${JSON.stringify(timelineErrors.slice(0, 5))}`);
await timelineContext.close();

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
  const grid = document.querySelector("#workspace-grid");
  const gridStyle = getComputedStyle(grid);
  const lastHost = document.querySelector('.chart-cell[data-cell-id="cell-4"] .chart-host');
  const lastRect = lastHost?.getBoundingClientRect();
  const centerHit = lastRect ? document.elementFromPoint(lastRect.left + lastRect.width / 2, lastRect.top + lastRect.height / 2) : null;
  return {
    layout: workspace.state.layout,
    active: workspace.activeCellId,
    activeCells: document.querySelectorAll(".chart-cell.is-active").length,
    gridGap: gridStyle.gap,
    gridPadding: gridStyle.padding,
    cellRadius: getComputedStyle(document.querySelector(".chart-cell")).borderRadius,
    splitterCount: document.querySelectorAll(".workspace-splitter").length,
    cellBars: document.querySelectorAll(".chart-cell__bar").length,
    hasCellNumbers: !!document.querySelector(".chart-cell__number, .workspace-cell-row__index"),
    listText: [...document.querySelectorAll(".workspace-cell-row")].map((node) => node.innerText),
    layoutOptionText: [...document.querySelectorAll("[data-workspace-layout]")].map((node) => node.innerText),
    centerTargetIsChart: !!centerHit?.closest?.(".chart-host"),
    cells: workspace.cells.map((cell) => {
      const volume = cell.chart.getStudyEvaluations().find((item) => item.instance.type === "volume");
      const main = cell.chart.layout?.main;
      const host = cell.element?.querySelector(".chart-host");
      const cellRect = cell.element?.getBoundingClientRect();
      const hostRect = host?.getBoundingClientRect();
      return {
        id: cell.id,
        symbol: cell.chart.symbol,
        timeframe: cell.chart.timeframe,
        chartType: cell.chart.chartType,
        bars: cell.chart.store.length,
        cellHeight: cellRect?.height ?? null,
        hostHeight: hostRect?.height ?? null,
        fillsCell: !!cellRect && !!hostRect && Math.abs(cellRect.height - hostRect.height) <= 1,
        studyTypes: cell.chart.getStudyEvaluations().map((item) => item.instance.type),
        rsiPane: cell.chart.layout?.studyPanes.some((pane) => pane.title === "RSI") ?? false,
        volumePlacement: volume?.instance.pane ?? volume?.definition.pane ?? null,
        volumeScale: volume?.instance.scale ?? volume?.definition.scale ?? null,
        hasVolumePane: volume ? cell.chart.layout?.studyPanes.some((pane) => pane.id === volume.instance.id) ?? false : false,
        bandInsideMain: !!main && !!cell.chart.layout &&
          cell.chart.layout.main.bottom - cell.chart.layout.volumeHeight > main.top &&
          cell.chart.layout.main.bottom === main.bottom,
      };
    }),
  };
});
if (report.workspaceLayout.cells.length !== 4 || report.workspaceLayout.activeCells !== 1) {
  throw new Error("2x2 workspace did not create four cells with one active cell.");
}
if (report.workspaceLayout.gridGap !== "0px" || report.workspaceLayout.gridPadding !== "0px" || report.workspaceLayout.cellRadius !== "0px") {
  throw new Error(`Workspace grid is not flush/square: gap=${report.workspaceLayout.gridGap} padding=${report.workspaceLayout.gridPadding} radius=${report.workspaceLayout.cellRadius}`);
}
if (report.workspaceLayout.splitterCount !== 2) {
  throw new Error(`2x2 layout should expose two splitters, got ${report.workspaceLayout.splitterCount}.`);
}
if (report.workspaceLayout.hasCellNumbers || report.workspaceLayout.cellBars !== 0) {
  throw new Error(`Workspace still renders cell chrome: bars=${report.workspaceLayout.cellBars}`);
}
if (report.workspaceLayout.cells.some((cell) => !cell.fillsCell)) {
  throw new Error(`Chart host does not fill its cell: ${JSON.stringify(report.workspaceLayout.cells.map((cell) => ({ id: cell.id, cellHeight: cell.cellHeight, hostHeight: cell.hostHeight })))}`);
}
if (report.workspaceLayout.listText.some((text) => /^\s*\d/.test(text) || /\bActive\b/i.test(text))) {
  throw new Error("Workspace cell list still renders numbering or an Active label.");
}
if (report.workspaceLayout.layoutOptionText.some((text) => text.trim().length > 0)) {
  throw new Error(`Layout picker still prints labels: ${JSON.stringify(report.workspaceLayout.layoutOptionText)}`);
}
if (!report.workspaceLayout.centerTargetIsChart) {
  throw new Error("Splitter overlay stole pointer events inside a chart cell.");
}
if (new Set(report.workspaceLayout.cells.map((cell) => cell.symbol)).size < 2) {
  throw new Error("Workspace cells did not keep independent symbols.");
}
if (report.workspaceLayout.cells.some((cell) => cell.volumePlacement !== "main" || cell.volumeScale !== "volume" || cell.hasVolumePane || !cell.bandInsideMain)) {
  throw new Error(`2x2 cells lost the main-pane volume band: ${JSON.stringify(report.workspaceLayout.cells)}`);
}
for (const cell of report.workspaceLayout.cells) {
  if (!cell.studyTypes.includes("volume")) {
    throw new Error(`Workspace cell ${cell.id} is missing the default volume study`);
  }
  if (cell.id !== "cell-1" && cell.studyTypes.join(",") !== "volume") {
    throw new Error(`New workspace cell ${cell.id} did not seed the clean default set: ${cell.studyTypes.join(",")}`);
  }
}

// One host provider for every cell: a single definition is shared, an alert
// fires once, and each chart only renders definitions in its own scope.
const sharedAlert = await page.evaluate(async () => {
  const workspace = window.__workspace;
  const active = workspace.activeCell?.chart;
  const last = await window.__alerts.last(active.symbol, "1m");
  const definition = await window.__alertProvider.create({
    name: "Shared workspace alert",
    symbol: active.symbol,
    alertType: "price",
    display: "priceLine",
    lhs: { kind: "price" },
    rhs: { kind: "constant", value: (last?.c ?? active.store.last().c) + 1 },
    operator: "crossesAbove",
    trigger: "oncePerMinute",
  });
  await window.__alertProvider.evaluateNow();
  document.querySelector("#toasts")?.replaceChildren();
  await window.__alerts.pushTick({ symbol: active.symbol, timeframe: "1m", close: (last?.c ?? active.store.last().c) + 5 });
  return {
    id: definition.id,
    symbol: active.symbol,
    sameProvider: workspace.cells.every((cell) => cell.chart.getAlertProvider() === window.__alertProvider),
    scoped: workspace.cells.map((cell) => ({
      id: cell.id,
      symbol: cell.chart.symbol,
      alerts: cell.chart.getAlerts().length,
    })),
  };
});
await page.waitForTimeout(250);
report.workspaceAlerts = await page.evaluate((id) => {
  const workspace = window.__workspace;
  return {
    history: window.__alertProvider.history({ alertId: id }).length,
    chartHistories: workspace.cells.map((cell) => cell.chart.getAlertHistory().filter((event) => event.alertId === id).length),
    toastCount: [...document.querySelectorAll("#toasts .toast")].filter((node) => node.textContent?.includes("Alert:")).length,
    definitions: window.__alertProvider.list().length,
  };
}, sharedAlert.id);
if (!sharedAlert.sameProvider) throw new Error("Workspace cells do not share one host alert provider.");
if (sharedAlert.scoped.some((cell) => (cell.symbol === sharedAlert.symbol) && cell.alerts < 1)) {
  throw new Error(`Alert did not reach matching charts: ${JSON.stringify(sharedAlert.scoped)}`);
}
if (report.workspaceAlerts.history !== 1 || report.workspaceAlerts.toastCount > 1) {
  throw new Error(`One shared alert fired more than once: ${JSON.stringify(report.workspaceAlerts)}`);
}
if (report.workspaceAlerts.chartHistories.some((count) => count > 1)) {
  throw new Error(`A chart cache duplicated the shared alert event: ${JSON.stringify(report.workspaceAlerts.chartHistories)}`);
}
await page.evaluate(async (id) => {
  await window.__alertProvider.delete(id);
}, sharedAlert.id);

// Per-cell chrome: one inline legend and one hidden hover toolbar in every cell.
await page.mouse.move(10, 10);
await page.waitForTimeout(850);
report.workspaceChrome = await page.evaluate(() => {
  const cells = [...document.querySelectorAll(".chart-cell")];
  const legendRoots = [...document.querySelectorAll("[data-cell-legend]")];
  const toolbars = [...document.querySelectorAll("[data-cell-toolbar]")];
  return {
    cells: cells.length,
    legends: legendRoots.length,
    toolbars: toolbars.length,
    floatingLegends: document.querySelectorAll(".chart-shell > .legend").length,
    legacyInCell: document.querySelector("#legend")?.closest(".chart-cell")?.dataset.cellId ?? null,
    visibleToolbars: toolbars.filter((node) => getComputedStyle(node).visibility !== "hidden").length,
    legendDetails: legendRoots.map((legend) => {
      const cell = legend.closest(".chart-cell");
      const style = getComputedStyle(legend);
      const title = legend.querySelector(".chart-legend__title")?.textContent ?? null;
      const timeframe = legend.querySelector(".chart-legend__timeframe")?.textContent ?? null;
      const exchange = legend.querySelector(".chart-legend__exchange")?.textContent ?? null;
      const values = legend.querySelector(".chart-legend__primary")?.innerText ?? "";
      const headRect = legend.querySelector(".chart-legend__head")?.getBoundingClientRect();
      const primaryRect = legend.querySelector(".chart-legend__primary")?.getBoundingClientRect();
      const valuesRect = legend.querySelector(".chart-legend__values")?.getBoundingClientRect();
      const chart = cell ? window.__workspace.getChart(cell.dataset.cellId) : null;
      const hostRect = cell?.querySelector(".chart-host")?.getBoundingClientRect();
      const legendRect = legend.getBoundingClientRect();
      const clearPriceAxis = !!chart && !!hostRect && legendRect.right <= hostRect.right - chart.layout.priceAxisW - 2;
      return {
        cellId: cell?.dataset.cellId ?? null,
        insideCell: !!cell && cell.contains(legend),
        title,
        timeframe,
        exchange,
        headerText: [title, timeframe, exchange].filter(Boolean).join(" · "),
        logo: legend.querySelector(".chart-legend__logo")?.textContent ?? null,
        titleMode: legend.dataset.titleMode ?? null,
        chartSymbol: cell ? window.__workspace.getChart(cell.dataset.cellId)?.symbol ?? null : null,
        chartTimeframe: cell ? window.__workspace.getChart(cell.dataset.cellId)?.timeframe ?? null : null,
        hasChartType: !!legend.querySelector(".chart-legend__type"),
        hasDescription: !!legend.querySelector(".chart-legend__description"),
        hasSim: legend.querySelector(".chart-legend__head")?.innerText.includes("SIM") ?? false,
        hasDayRow: !!legend.querySelector(".chart-legend__day, #lg-lastday"),
        sameLine: !!headRect && !!primaryRect && Math.abs(headRect.top - primaryRect.top) <= 2,
        clearPriceAxis,
        values,
        studies: cell?.querySelectorAll(".pane-chrome__indicators .chart-legend__study").length ?? 0,
        toggle: !!legend.querySelector(".chart-legend__toggle"),
        fontSize: style.fontSize,
        lineHeight: style.lineHeight,
        overflowFree: legend.scrollWidth <= legend.clientWidth + 1,
        transparent: style.backgroundColor === "rgba(0, 0, 0, 0)" && style.boxShadow === "none" && style.borderTopWidth === "0px",
      };
    }),
    toolbarDetails: toolbars.map((toolbar) => {
      const cell = toolbar.closest(".chart-cell");
      return {
        cellId: cell?.dataset.cellId ?? null,
        insideCell: !!cell && cell.contains(toolbar),
        hidden: getComputedStyle(toolbar).visibility === "hidden",
        pointerEvents: getComputedStyle(toolbar).pointerEvents,
        buttons: [...toolbar.querySelectorAll("button")].map((button) => ({
          action: button.dataset.chartAction,
          label: button.getAttribute("aria-label"),
          title: button.title,
        })),
      };
    }),
  };
});
if (report.workspaceChrome.legends !== 4 || report.workspaceChrome.toolbars !== 4 || report.workspaceChrome.cells !== 4) {
  throw new Error(`2x2 workspace did not create per-cell chrome: ${JSON.stringify(report.workspaceChrome)}`);
}
if (report.workspaceChrome.floatingLegends !== 0 || report.workspaceChrome.legacyInCell !== "cell-1") {
  throw new Error("A floating or detached legend is still present.");
}
if (report.workspaceChrome.visibleToolbars !== 0 || report.workspaceChrome.toolbarDetails.some((toolbar) => !toolbar.hidden)) {
  throw new Error("Workspace toolbars must be hidden by default.");
}
const exchangeBySymbol = { NVDA: "NASDAQ", AAPL: "NASDAQ", MSFT: "NASDAQ", SPY: "NYSE" };
for (const legend of report.workspaceChrome.legendDetails) {
  if (!legend.insideCell || legend.title !== legend.chartSymbol || !legend.toggle || !legend.transparent) {
    throw new Error(`Cell ${legend.cellId} legend is not independent inline chrome: ${JSON.stringify(legend)}`);
  }
  if (
    legend.timeframe !== legend.chartTimeframe ||
    legend.exchange !== exchangeBySymbol[legend.chartSymbol] ||
    legend.headerText !== `${legend.chartSymbol} · ${legend.chartTimeframe} · ${legend.exchange}` ||
    legend.titleMode !== "symbol" ||
    legend.hasChartType ||
    legend.hasDescription ||
    legend.hasSim ||
    legend.hasDayRow ||
    legend.logo !== legend.chartSymbol?.[0] ||
    !legend.clearPriceAxis ||
    !legend.overflowFree
  ) {
    throw new Error(`Cell ${legend.cellId} status-line header is not clean: ${JSON.stringify(legend)}`);
  }
  if (legend.cellId === "cell-1" && !legend.sameLine) {
    throw new Error(`Cell ${legend.cellId} wide status line did not keep identity and values on one line: ${JSON.stringify(legend)}`);
  }
  if (Number.parseFloat(legend.fontSize) < 10.5 || Number.parseFloat(legend.lineHeight) <= Number.parseFloat(legend.fontSize)) {
    throw new Error(`Cell ${legend.cellId} status-line typography is cramped: ${JSON.stringify(legend)}`);
  }
  if (!/O[\s\S]*H[\s\S]*L[\s\S]*C[\s\S]*[+-][\s\S]*\([\s\S]*%\)[\s\S]*Vol/.test(legend.values) || legend.values.includes("$V")) {
    throw new Error(`Cell ${legend.cellId} legend value order is wrong: ${JSON.stringify(legend.values)}`);
  }
}
for (const toolbar of report.workspaceChrome.toolbarDetails) {
  if (!toolbar.insideCell || toolbar.buttons.length !== 6 || toolbar.pointerEvents !== "none") {
    throw new Error(`Cell ${toolbar.cellId} toolbar is not correctly scoped.`);
  }
  if (toolbar.buttons.some((button) => !button.label || !button.title || !button.action)) {
    throw new Error(`Cell ${toolbar.cellId} toolbar button lacks an accessible label/title.`);
  }
}

// Title mode is per-cell, and indicator rows update independently.
const cellOneStatusBefore = await page.evaluate(() => window.__workspace.getChart("cell-1").getSettings().statusLine);
const titleModeBefore = await page.evaluate(() => ({
  one: document.querySelector('[data-cell-legend="cell-1"] .chart-legend__title')?.textContent,
  two: document.querySelector('[data-cell-legend="cell-2"] .chart-legend__title')?.textContent,
}));
await page.evaluate(() => window.__workspace.getChart("cell-1").setSettings({
  statusLine: { titleMode: "description" },
}));
await page.waitForTimeout(140);
report.workspaceTitleMode = await page.evaluate(() => ({
  one: document.querySelector('[data-cell-legend="cell-1"] .chart-legend__title')?.textContent,
  two: document.querySelector('[data-cell-legend="cell-2"] .chart-legend__title')?.textContent,
  mode: document.querySelector('[data-cell-legend="cell-1"]')?.dataset.titleMode ?? null,
}));
if (
  titleModeBefore.one !== "NVDA" ||
  report.workspaceTitleMode.one !== "NVIDIA Corp." ||
  report.workspaceTitleMode.two !== titleModeBefore.two ||
  report.workspaceTitleMode.mode !== "description"
) {
  throw new Error(`Per-cell title mode did not apply: ${JSON.stringify({ titleModeBefore, after: report.workspaceTitleMode })}`);
}
await page.evaluate((statusLine) => window.__workspace.getChart("cell-1").setSettings({ statusLine }), cellOneStatusBefore);
await page.waitForTimeout(120);

const studyCountsBefore = await page.evaluate(() => ({
  one: document.querySelectorAll('[data-cell-pane-chrome="cell-1"] .chart-legend__study').length,
  two: document.querySelectorAll('[data-cell-pane-chrome="cell-2"] .chart-legend__study').length,
}));
const addedStudyId = await page.evaluate(() => window.__workspace.getChart("cell-2").addStudy("sma", { length: 9 }));
await page.waitForTimeout(180);
report.workspaceIndicatorRows = await page.evaluate((id) => ({
  one: document.querySelectorAll('[data-cell-pane-chrome="cell-1"] .chart-legend__study').length,
  two: document.querySelectorAll('[data-cell-pane-chrome="cell-2"] .chart-legend__study').length,
  added: !!document.querySelector(`[data-cell-pane-chrome="cell-2"] .chart-legend__study[data-study-id="${id}"]`),
  text: document.querySelector(`[data-cell-pane-chrome="cell-2"] .chart-legend__study[data-study-id="${id}"]`)?.innerText ?? null,
}), addedStudyId);
if (
  report.workspaceIndicatorRows.one !== studyCountsBefore.one ||
  report.workspaceIndicatorRows.two !== studyCountsBefore.two + 1 ||
  !report.workspaceIndicatorRows.added
) {
  throw new Error(`Indicator rows did not update per cell: ${JSON.stringify({ studyCountsBefore, after: report.workspaceIndicatorRows })}`);
}
await page.evaluate((id) => window.__workspace.getChart("cell-2").removeStudy(id), addedStudyId);
await page.waitForTimeout(160);
const studyCountsAfter = await page.evaluate(() => ({
  one: document.querySelectorAll('[data-cell-pane-chrome="cell-1"] .chart-legend__study').length,
  two: document.querySelectorAll('[data-cell-pane-chrome="cell-2"] .chart-legend__study').length,
}));
if (studyCountsAfter.one !== studyCountsBefore.one || studyCountsAfter.two !== studyCountsBefore.two) {
  throw new Error(`Indicator row removal leaked across cells: ${JSON.stringify({ studyCountsBefore, studyCountsAfter })}`);
}

const workspaceEmaId = await page.evaluate(async () => {
  const chart = window.__workspace.getChart("cell-2");
  const id = chart.addStudy("ema", { length: 9 });
  chart.updateStudyConfig(id, { pane: "separate", scale: "price" });
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return id;
});
await page.waitForTimeout(220);
const workspaceRowBefore = await page.evaluate((id) => {
  const chart = window.__workspace.getChart("cell-2");
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
  const row = document.querySelector(`[data-cell-pane-chrome="cell-2"] .chart-legend__study[data-study-id="${id}"]`);
  return {
    paneId: evaluation?.instance.paneId ?? null,
    rowPaneId: row?.closest(".pane-chrome__pane")?.dataset.paneId ?? null,
    oneRows: document.querySelectorAll('[data-cell-pane-chrome="cell-1"] .chart-legend__study').length,
    twoRows: document.querySelectorAll('[data-cell-pane-chrome="cell-2"] .chart-legend__study').length,
  };
}, workspaceEmaId);
if (!workspaceRowBefore.paneId || workspaceRowBefore.rowPaneId !== workspaceRowBefore.paneId) {
  throw new Error(`Workspace indicator row did not stay in its cell/pane: ${JSON.stringify(workspaceRowBefore)}`);
}
const workspaceEmaRow = page.locator(`[data-cell-pane-chrome="cell-2"] .chart-legend__study[data-study-id="${workspaceEmaId}"]`);
await workspaceEmaRow.click({ button: "right" });
await page.waitForTimeout(140);
const workspaceIndicatorMenu = await page.evaluate(() => ({
  label: document.querySelector(".context-menu")?.getAttribute("aria-label") ?? null,
  group: document.querySelector(".context-menu .context-menu__group-title")?.textContent ?? null,
  active: window.__workspace.activeCellId,
}));
if (workspaceIndicatorMenu.label !== "Indicator actions" || workspaceIndicatorMenu.group !== "Exponential Moving Average" || workspaceIndicatorMenu.active !== "cell-2") {
  throw new Error(`Workspace indicator menu targeted the wrong cell/instance: ${JSON.stringify(workspaceIndicatorMenu)}`);
}
await page.locator(".context-menu__item", { hasText: "Hide Exponential Moving Average" }).click();
await page.waitForTimeout(220);
const workspaceHidden = await page.evaluate(({ id, oneRows }) => {
  const chart = window.__workspace.getChart("cell-2");
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
  const row = document.querySelector(`[data-cell-pane-chrome="cell-2"] .chart-legend__study[data-study-id="${id}"]`);
  return {
    visible: evaluation?.instance.visible,
    rowHidden: row?.classList.contains("is-hidden") ?? false,
    oneRows: document.querySelectorAll('[data-cell-pane-chrome="cell-1"] .chart-legend__study').length,
    unchanged: document.querySelectorAll('[data-cell-pane-chrome="cell-1"] .chart-legend__study').length === oneRows,
  };
}, { id: workspaceEmaId, oneRows: workspaceRowBefore.oneRows });
if (workspaceHidden.visible !== false || !workspaceHidden.rowHidden || !workspaceHidden.unchanged) {
  throw new Error(`Workspace indicator hide leaked across cells: ${JSON.stringify(workspaceHidden)}`);
}
await workspaceEmaRow.click({ button: "right" });
await page.waitForTimeout(120);
await page.locator(".context-menu__item", { hasText: "Show Exponential Moving Average" }).click();
await page.waitForTimeout(220);
await workspaceEmaRow.click({ button: "right" });
await page.waitForTimeout(120);
await page.locator(".context-menu__item", { hasText: "Remove Exponential Moving Average" }).click();
await page.waitForTimeout(260);
const workspaceAfterRemove = await page.evaluate(({ id, oneRows }) => {
  const chart = window.__workspace.getChart("cell-2");
  return {
    studyThere: chart.getStudyEvaluations().some((item) => item.instance.id === id),
    rowThere: !!document.querySelector(`[data-cell-pane-chrome="cell-2"] .chart-legend__study[data-study-id="${id}"]`),
    oneRows: document.querySelectorAll('[data-cell-pane-chrome="cell-1"] .chart-legend__study').length,
    unchanged: document.querySelectorAll('[data-cell-pane-chrome="cell-1"] .chart-legend__study').length === oneRows,
  };
}, { id: workspaceEmaId, oneRows: workspaceRowBefore.oneRows });
if (workspaceAfterRemove.studyThere || workspaceAfterRemove.rowThere || !workspaceAfterRemove.unchanged) {
  throw new Error(`Workspace indicator removal leaked or missed its study: ${JSON.stringify(workspaceAfterRemove)}`);
}
report.workspaceIndicatorOwnership = { before: workspaceRowBefore, menu: workspaceIndicatorMenu, hidden: workspaceHidden, afterRemove: workspaceAfterRemove };

// Status-line settings still drive the inline study rows.
await page.evaluate(() =>
  window.__workspace.getChart("cell-1").setSettings({
    statusLine: {
      indicatorTitles: false,
      indicatorInputs: true,
      indicatorValues: false,
      indicatorBackground: true,
    },
  }),
);
await page.waitForTimeout(160);
report.legendStatusSettings = await page.evaluate(() => {
  const rows = document.querySelector('[data-cell-pane-chrome="cell-1"] .pane-chrome__indicators');
  const inputs = rows?.querySelector(".chart-legend__study-inputs");
  const label = rows?.querySelector(".chart-legend__study-label");
  const value = rows?.querySelector(".chart-legend__study-value");
  const study = rows?.querySelector(".chart-legend__study");
  return {
    hideTitles: rows?.classList.contains("chart-legend--hide-study-titles") ?? false,
    hideInputs: rows?.classList.contains("chart-legend--hide-study-inputs") ?? true,
    hideValues: rows?.classList.contains("chart-legend--hide-study-values") ?? false,
    studyBackground: rows?.classList.contains("chart-legend--study-background") ?? false,
    inputDisplay: inputs ? getComputedStyle(inputs).display : null,
    labelDisplay: label ? getComputedStyle(label).display : null,
    valueDisplay: value ? getComputedStyle(value).display : null,
    rowBackground: study ? getComputedStyle(study).backgroundColor : null,
  };
});
if (
  !report.legendStatusSettings.hideTitles ||
  report.legendStatusSettings.hideInputs ||
  !report.legendStatusSettings.hideValues ||
  !report.legendStatusSettings.studyBackground ||
  report.legendStatusSettings.labelDisplay !== "none" ||
  report.legendStatusSettings.valueDisplay !== "none" ||
  report.legendStatusSettings.inputDisplay === "none" ||
  report.legendStatusSettings.rowBackground === "rgba(0, 0, 0, 0)"
) {
  throw new Error(`Status-line legend settings did not apply: ${JSON.stringify(report.legendStatusSettings)}`);
}
await page.evaluate(() => window.__workspace.getChart("cell-1").resetSettings());
await page.waitForTimeout(140);

// Keyboard focus also reveals the toolbar.
await page.mouse.move(10, 10);
await page.waitForTimeout(800);
await page.locator("#chart-host").focus();
await page.keyboard.press("Tab");
await page.waitForTimeout(140);
report.workspaceToolbarKeyboard = await page.evaluate(() => ({
  visible: [...document.querySelectorAll("[data-cell-toolbar]")]
    .filter((node) => getComputedStyle(node).visibility !== "hidden")
    .map((node) => node.dataset.cellToolbar),
  focus: document.activeElement?.className ?? null,
}));
if (JSON.stringify(report.workspaceToolbarKeyboard.visible) !== JSON.stringify(["cell-1"])) {
  throw new Error(`Keyboard focus did not reveal the cell toolbar: ${JSON.stringify(report.workspaceToolbarKeyboard)}`);
}
await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
await page.mouse.move(10, 10);
await page.waitForTimeout(900);

// The same chrome survives all requested workspace layouts.
report.workspaceChromeLayouts = [];
for (const [layout, count] of [["1x4", 4], ["2x3", 6], ["2x2", 4]]) {
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.evaluate((nextLayout) => window.__workspace.setLayout(nextLayout), layout);
  await page.waitForFunction(
    (expected) =>
      document.querySelectorAll(".chart-cell").length === expected &&
      window.__workspace.cells.every((cell) => cell.chart?.preparedSeries.bars.length > 0),
    count,
    { timeout: 5000 },
  );
  await page.mouse.move(10, 10);
  await page.waitForTimeout(160);
  const chrome = await page.evaluate(() => {
    const cells = [...document.querySelectorAll(".chart-cell")];
    return {
      cells: cells.length,
      legends: document.querySelectorAll("[data-cell-legend]").length,
      toolbars: document.querySelectorAll("[data-cell-toolbar]").length,
      inside: cells.every((cell) => cell.querySelector("[data-cell-legend]") && cell.querySelector("[data-cell-toolbar]")),
      visibleToolbars: [...document.querySelectorAll("[data-cell-toolbar]")].filter((node) => getComputedStyle(node).visibility !== "hidden").length,
    };
  });
  report.workspaceChromeLayouts.push({ layout, ...chrome });
  if (chrome.cells !== count || chrome.legends !== count || chrome.toolbars !== count || !chrome.inside || chrome.visibleToolbars !== 0) {
    throw new Error(`Per-cell chrome did not survive the ${layout} layout: ${JSON.stringify(chrome)}`);
  }
  const lastCellId = await page.evaluate(() => window.__workspace.cells.at(-1)?.id ?? null);
  const lastHost = await page.locator(`.chart-cell[data-cell-id="${lastCellId}"] .chart-host`).boundingBox();
  await page.mouse.move(lastHost.x + lastHost.width / 2, lastHost.y + lastHost.height - 14);
  await page.waitForTimeout(180);
  const hovered = await page.evaluate(() =>
    [...document.querySelectorAll("[data-cell-toolbar]")]
      .filter((node) => getComputedStyle(node).visibility !== "hidden")
      .map((node) => node.dataset.cellToolbar),
  );
  if (JSON.stringify(hovered) !== JSON.stringify([lastCellId])) {
    throw new Error(`${layout} proximity revealed the wrong toolbar: ${JSON.stringify(hovered)}`);
  }
  await page.mouse.move(10, 10);
  await page.waitForTimeout(350);
}

// Hover near cell 2's bottom center reveals only its toolbar, and its buttons
// operate only on that cell.
await page.mouse.move(10, 10);
await page.waitForTimeout(500);
const cellTwoChromeHost = await page.locator('.chart-cell[data-cell-id="cell-2"] .chart-host').boundingBox();
await page.mouse.move(cellTwoChromeHost.x + cellTwoChromeHost.width / 2, cellTwoChromeHost.y + cellTwoChromeHost.height - 16);
await page.waitForTimeout(220);
report.workspaceToolbarHover = await page.evaluate(() => {
  const visible = [...document.querySelectorAll("[data-cell-toolbar]")]
    .filter((node) => getComputedStyle(node).visibility !== "hidden")
    .map((node) => node.dataset.cellToolbar);
  const toolbar = document.querySelector('[data-cell-toolbar="cell-2"]');
  const cell = toolbar?.closest(".chart-cell");
  const rect = toolbar?.getBoundingClientRect();
  const cellRect = cell?.getBoundingClientRect();
  return {
    visible,
    insideCell: !!rect && !!cellRect &&
      rect.left >= cellRect.left && rect.right <= cellRect.right &&
      rect.top >= cellRect.top && rect.bottom <= cellRect.bottom,
    pointerEvents: toolbar ? getComputedStyle(toolbar).pointerEvents : null,
  };
});
if (JSON.stringify(report.workspaceToolbarHover.visible) !== JSON.stringify(["cell-2"]) || !report.workspaceToolbarHover.insideCell) {
  throw new Error(`Bottom-center proximity did not reveal only cell 2's toolbar: ${JSON.stringify(report.workspaceToolbarHover)}`);
}
await page.screenshot({ path: path.join(root, "dist/shot-workspace-toolbar.png"), fullPage: false });
const viewportBeforeToolbar = await page.evaluate(() => ({
  one: window.__workspace.getChart("cell-1").getViewport(),
  two: window.__workspace.getChart("cell-2").getViewport(),
}));
await page.locator('[data-cell-toolbar="cell-2"] [data-chart-action="zoom-in"]').click();
await page.waitForTimeout(140);
const viewportAfterZoom = await page.evaluate(() => ({
  active: window.__workspace.activeCellId,
  one: window.__workspace.getChart("cell-1").getViewport(),
  two: window.__workspace.getChart("cell-2").getViewport(),
}));
if (viewportAfterZoom.two.barSpacing <= viewportBeforeToolbar.two.barSpacing || viewportAfterZoom.one.barSpacing !== viewportBeforeToolbar.one.barSpacing) {
  throw new Error(`Toolbar zoom did not target cell 2 only: ${JSON.stringify({ viewportBeforeToolbar, viewportAfterZoom })}`);
}
await page.locator('[data-cell-toolbar="cell-2"] [data-chart-action="pan-left"]').click();
await page.waitForTimeout(120);
const viewportAfterPan = await page.evaluate(() => ({
  one: window.__workspace.getChart("cell-1").getViewport(),
  two: window.__workspace.getChart("cell-2").getViewport(),
}));
if (viewportAfterPan.two.firstBar >= viewportAfterZoom.two.firstBar || viewportAfterPan.one.firstBar !== viewportBeforeToolbar.one.firstBar) {
  throw new Error("Toolbar pan-left did not target cell 2 only.");
}
await page.locator('[data-cell-toolbar="cell-2"] [data-chart-action="latest"]').click();
await page.waitForTimeout(120);
const viewportAfterLatest = await page.evaluate(() => {
  const chart = window.__workspace.getChart("cell-2");
  return { ...chart.getViewport(), marginRight: chart.timeScale.marginRight };
});
if (Math.abs(viewportAfterLatest.rightOffset - viewportAfterLatest.marginRight) > 1.5) {
  throw new Error("Toolbar reset did not scroll cell 2 to the latest bars.");
}
report.workspaceToolbarAction = { viewportBeforeToolbar, viewportAfterZoom, viewportAfterPan, viewportAfterLatest };

await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
await page.mouse.move(10, 10);
await page.waitForTimeout(900);
report.workspaceToolbarHidden = await page.evaluate(() =>
  [...document.querySelectorAll("[data-cell-toolbar]")].every((node) => getComputedStyle(node).visibility === "hidden"),
);
if (!report.workspaceToolbarHidden) throw new Error("Toolbar did not hide after pointer leave/timeout.");

// Collapse cell 3 only; persistence is checked after the existing reload test.
await page.locator('[data-cell-legend="cell-3"] .chart-legend__toggle').click();
await page.waitForTimeout(120);
report.workspaceLegendCollapse = await page.evaluate(() => ({
  states: [...document.querySelectorAll("[data-cell-legend]")].map((legend) => {
    const cellId = legend.dataset.cellLegend;
    const paneRows = document.querySelector(`[data-cell-pane-chrome="${cellId}"] .pane-chrome__indicators`);
    return {
      cellId,
      collapsed: legend.classList.contains("is-collapsed"),
      values: getComputedStyle(legend.querySelector(".chart-legend__values")).display,
      primary: getComputedStyle(legend.querySelector(".chart-legend__primary")).display,
      studies: paneRows ? getComputedStyle(paneRows).display : null,
      symbol: legend.querySelector(".chart-legend__title")?.textContent ?? null,
      titleHidden: legend.querySelector(".chart-legend__title")?.hidden ?? null,
    };
  }),
  stored: window.__workspace.getCell("cell-3")?.legendCollapsed ?? null,
}));
if (
  report.workspaceLegendCollapse.states.filter((state) => state.collapsed).length !== 1 ||
  report.workspaceLegendCollapse.states.find((state) => state.cellId === "cell-3")?.values === "none" ||
  report.workspaceLegendCollapse.states.find((state) => state.cellId === "cell-3")?.primary !== "none" ||
  report.workspaceLegendCollapse.states.find((state) => state.cellId === "cell-3")?.studies === "none" ||
  report.workspaceLegendCollapse.states.find((state) => state.cellId === "cell-3")?.symbol !== "AAPL" ||
  report.workspaceLegendCollapse.states.find((state) => state.cellId === "cell-3")?.titleHidden ||
  report.workspaceLegendCollapse.stored !== true
) {
  throw new Error(`Legend collapse was not scoped and persisted: ${JSON.stringify(report.workspaceLegendCollapse)}`);
}
await page.evaluate(() => window.__workspace.saveNow());
await page.mouse.move(10, 10);
await page.waitForTimeout(120);
await page.screenshot({ path: path.join(root, "dist/shot-workspace-2x2.png"), fullPage: false });

// Right-click targets the cell under the pointer, not always the first chart.
const cellTwoHost = await page.locator('.chart-cell[data-cell-id="cell-2"] .chart-host').boundingBox();
await page.mouse.click(cellTwoHost.x + cellTwoHost.width * 0.6, cellTwoHost.y + cellTwoHost.height * 0.4, { button: "right" });
await page.waitForTimeout(180);
report.workspaceContextMenu = await page.evaluate(() => ({
  active: window.__workspace.activeCellId,
  chartMatches: window.__chart === window.__workspace.getChart("cell-2"),
  symbol: window.__chart.symbol,
  open: !!document.querySelector(".context-menu"),
  summary: document.querySelector("#workspace-active")?.innerText ?? "",
  summaryHasActiveText: /\bActive\b/i.test(document.querySelector("#workspace-active")?.innerText ?? ""),
}));
if (report.workspaceContextMenu.active !== "cell-2" || !report.workspaceContextMenu.chartMatches) {
  throw new Error("Right-clicking cell 2 did not activate its chart.");
}
if (!report.workspaceContextMenu.open || report.workspaceContextMenu.summaryHasActiveText) {
  throw new Error("Right-click cell menu did not open or the panel still prints an Active label.");
}
await page.locator('[data-menu-id="chart.settings"]').click();
await page.waitForTimeout(180);
report.workspaceContextSettings = await page.evaluate(() => ({
  dialogOpen: !document.querySelector("#chart-settings")?.hidden,
  active: window.__workspace.activeCellId,
  chartMatches: window.__chart === window.__workspace.getChart("cell-2"),
  symbol: window.__chart.symbol,
}));
if (!report.workspaceContextSettings.dialogOpen || report.workspaceContextSettings.active !== "cell-2" || !report.workspaceContextSettings.chartMatches) {
  throw new Error("Chart settings opened from cell 2 context menu targeted the wrong chart.");
}
await page.locator("#close-chart-settings").click();
await page.waitForTimeout(120);

// A second non-first cell proves the context menu routing is generic.
const cellFourHost = await page.locator('.chart-cell[data-cell-id="cell-4"] .chart-host').boundingBox();
await page.mouse.click(cellFourHost.x + cellFourHost.width * 0.5, cellFourHost.y + cellFourHost.height * 0.5, { button: "right" });
await page.waitForTimeout(160);
report.workspaceContextCellFour = await page.evaluate(() => ({
  active: window.__workspace.activeCellId,
  chartMatches: window.__chart === window.__workspace.getChart("cell-4"),
  open: !!document.querySelector(".context-menu"),
}));
if (report.workspaceContextCellFour.active !== "cell-4" || !report.workspaceContextCellFour.chartMatches || !report.workspaceContextCellFour.open) {
  throw new Error("Right-clicking cell 4 did not open its chart menu.");
}
await page.keyboard.press("Escape");
await page.waitForTimeout(100);

const cellTwoActivateHost = await page.locator('.chart-cell[data-cell-id="cell-2"] .chart-host').boundingBox();
await page.mouse.click(cellTwoActivateHost.x + cellTwoActivateHost.width * 0.82, cellTwoActivateHost.y + cellTwoActivateHost.height * 0.22);
await page.waitForTimeout(150);
report.workspaceActiveCell = await page.evaluate(() => ({
  active: window.__workspace.activeCellId,
  chartMatches: window.__chart === window.__workspace.getChart("cell-2"),
  summary: document.querySelector("#workspace-active")?.innerText ?? "",
  activeText: /\bActive\b/i.test(document.querySelector("#workspace-active")?.innerText ?? ""),
}));
if (report.workspaceActiveCell.active !== "cell-2" || !report.workspaceActiveCell.chartMatches) {
  throw new Error("Clicking a cell did not make it the active chart.");
}
if (!report.workspaceActiveCell.summary.includes("SPY · 1D") || report.workspaceActiveCell.activeText) {
  throw new Error(`Workspace panel did not show the active cell title without an Active label: ${JSON.stringify(report.workspaceActiveCell)}`);
}

const cell3Host = await page.locator('.chart-cell[data-cell-id="cell-3"] .chart-host').boundingBox();
await page.mouse.click(cell3Host.x + cell3Host.width * 0.5, cell3Host.y + cell3Host.height * 0.35, { button: "right" });
await page.waitForTimeout(150);
report.workspaceContext = await page.evaluate(() => ({
  active: window.__workspace.activeCellId,
  open: !!document.querySelector(".context-menu"),
  labels: [...document.querySelectorAll(".context-menu__label")].map((node) => node.textContent),
  symbol: window.__chart.symbol,
  cellSymbol: window.__workspace.getCell("cell-3")?.chart?.symbol ?? null,
}));
if (report.workspaceContext.active !== "cell-3" || !report.workspaceContext.open || report.workspaceContext.symbol !== report.workspaceContext.cellSymbol) {
  throw new Error("Right-clicking another workspace chart did not open its chart-specific menu.");
}
if (!report.workspaceContext.labels.includes("Chart settings…")) {
  throw new Error("Workspace chart context menu is missing chart settings.");
}
await page.keyboard.press("Escape");
await page.waitForTimeout(80);
const cellTwoReturnHost = await page.locator('.chart-cell[data-cell-id="cell-2"] .chart-host').boundingBox();
await page.mouse.click(cellTwoReturnHost.x + cellTwoReturnHost.width * 0.82, cellTwoReturnHost.y + cellTwoReturnHost.height * 0.22);
await page.waitForTimeout(100);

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

const initialCells = await page.evaluate(() => [...document.querySelectorAll(".chart-cell")].map((cell) => ({
  id: cell.dataset.cellId,
  width: cell.getBoundingClientRect().width,
  height: cell.getBoundingClientRect().height,
})));
const initialWidth = initialCells.find((cell) => cell.id === "cell-1")?.width ?? 0;
const initialHeight = initialCells.find((cell) => cell.id === "cell-1")?.height ?? 0;

// Redundant public resize calls must be idempotent, preserve the viewport and
// leave canvas backing stores untouched.
if (await page.locator("#workspace-panel").isHidden()) await page.locator("#workspace-btn").click();
await page.locator('[data-workspace-sync="time"]').uncheck({ force: true });
await page.locator('[data-workspace-sync="viewport"]').uncheck({ force: true });
await page.evaluate(() => {
  const chart = window.__workspace.getChart("cell-1");
  chart.setViewport({ firstBar: 800, barSpacing: 7 });
});
await page.waitForTimeout(120);
report.workspaceResizeDedupe = await page.evaluate(() => {
  const chart = window.__workspace.getChart("cell-1");
  const canvasDims = () => [...chart.host.querySelectorAll("canvas")].map((canvas) => `${canvas.width}x${canvas.height}`);
  const gridLayer = chart.layers.layers.grid;
  const alphaBefore = gridLayer.ctx.getImageData(0, 0, 1, 1).data[3];
  const before = {
    firstBar: chart.timeScale.firstBar,
    barSpacing: chart.timeScale.barSpacing,
    resizeCount: chart.stats.resizeCount,
    resizeSkipped: chart.stats.resizeSkipped,
    canvases: canvasDims(),
    gridAlpha: alphaBefore,
  };
  chart.resize();
  chart.resize();
  chart.layers.resize(chart.layout.width, chart.layout.height, Math.min(2, window.devicePixelRatio || 1));
  return {
    before,
    after: {
      firstBar: chart.timeScale.firstBar,
      barSpacing: chart.timeScale.barSpacing,
      resizeCount: chart.stats.resizeCount,
      resizeSkipped: chart.stats.resizeSkipped,
      canvases: canvasDims(),
      gridAlpha: gridLayer.ctx.getImageData(0, 0, 1, 1).data[3],
    },
  };
});
if (report.workspaceResizeDedupe.after.resizeCount !== report.workspaceResizeDedupe.before.resizeCount) {
  throw new Error("Redundant chart.resize() calls were not deduped.");
}
if (report.workspaceResizeDedupe.after.resizeSkipped < report.workspaceResizeDedupe.before.resizeSkipped + 2) {
  throw new Error("Redundant chart.resize() calls did not record no-op skips.");
}
if (Math.abs(report.workspaceResizeDedupe.after.firstBar - 800) > 0.01 || Math.abs(report.workspaceResizeDedupe.after.barSpacing - 7) > 0.01) {
  throw new Error(`Redundant chart.resize() reset the viewport: ${JSON.stringify(report.workspaceResizeDedupe)}`);
}
if (JSON.stringify(report.workspaceResizeDedupe.after.canvases) !== JSON.stringify(report.workspaceResizeDedupe.before.canvases)) {
  throw new Error("Redundant chart.resize() changed canvas backing stores.");
}
if (report.workspaceResizeDedupe.before.gridAlpha < 200 || report.workspaceResizeDedupe.after.gridAlpha < 200) {
  throw new Error(`Redundant LayerStack.resize cleared painted pixels: ${JSON.stringify(report.workspaceResizeDedupe)}`);
}

// Sample every chart's grid/data canvases on every animation frame while the
// splitter is dragged. A cleared backing store would show up as an alpha gap.
await page.evaluate(() => {
  const cells = [...document.querySelectorAll(".chart-cell")];
  window.__resizeSamples = [];
  window.__resizeSampling = true;
  const sampleCanvas = (canvas) => {
    if (!canvas) return 0;
    const output = document.createElement("canvas");
    output.width = 40;
    output.height = 30;
    const ctx = output.getContext("2d");
    if (!ctx) return 0;
    ctx.drawImage(canvas, 0, 0, output.width, output.height);
    const pixels = ctx.getImageData(0, 0, output.width, output.height).data;
    let nonBlank = 0;
    for (let index = 3; index < pixels.length; index += 4) if (pixels[index] > 0) nonBlank += 1;
    return nonBlank;
  };
  const sample = () => {
    if (!window.__resizeSampling) return;
    window.__resizeSamples.push(cells.map((cell) => ({
      id: cell.dataset.cellId,
      grid: sampleCanvas(cell.querySelector(".atlas-canvas--grid")),
      data: sampleCanvas(cell.querySelector(".atlas-canvas--data")),
    })));
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
});
const resizeStatsBefore = await page.evaluate(() => window.__workspace.cells.map((cell) => ({
  id: cell.id,
  count: cell.chart.stats.resizeCount,
  paints: cell.chart.stats.resizePaintCount,
  scheduled: cell.chart.stats.resizeScheduled,
})));

let verticalSplitter = await page.locator('.workspace-splitter[data-splitter-axis="columns"]').boundingBox();
const splitterY = verticalSplitter.y + 60;
const splitterX = verticalSplitter.x + verticalSplitter.width / 2;
await page.mouse.move(splitterX, splitterY);
await page.mouse.down();
for (let step = 1; step <= 8; step += 1) {
  await page.mouse.move(splitterX + step * 9, splitterY);
  await page.waitForTimeout(35);
}
await page.mouse.up();
await page.waitForTimeout(280);
report.workspaceResizeDrag = await page.evaluate((before) => {
  window.__resizeSampling = false;
  const stats = window.__workspace.cells.map((cell) => {
    const previous = before.find((item) => item.id === cell.id) ?? { count: 0, paints: 0, scheduled: 0 };
    return {
      id: cell.id,
      count: cell.chart.stats.resizeCount - previous.count,
      paints: cell.chart.stats.resizePaintCount - previous.paints,
      scheduled: cell.chart.stats.resizeScheduled - previous.scheduled,
    };
  });
  return { samples: window.__resizeSamples, stats };
}, resizeStatsBefore);
if (report.workspaceResizeDrag.samples.length < 5) {
  throw new Error("Splitter drag sampler did not collect enough animation frames.");
}
const blankSamples = report.workspaceResizeDrag.samples.flatMap((frame, frameIndex) => frame
  .filter((cell) => cell.grid < 900 || cell.data < 5)
  .map((cell) => ({ frameIndex, ...cell })));
if (blankSamples.length) {
  throw new Error(`Chart canvases were blank during splitter drag: ${JSON.stringify(blankSamples.slice(0, 6))}`);
}
for (const stat of report.workspaceResizeDrag.stats) {
  if (stat.count < 1) throw new Error(`Splitter drag did not resize ${stat.id}.`);
  if (stat.paints !== stat.count) throw new Error(`Resize did not paint synchronously for ${stat.id}: ${JSON.stringify(stat)}`);
  if (stat.count > 10 || stat.scheduled > 10) {
    throw new Error(`Resize occurred more than once per drag step for ${stat.id}: ${JSON.stringify(stat)}`);
  }
  if (stat.scheduled > report.workspaceResizeDrag.samples.length + 2) {
    throw new Error(`Resize scheduling was not coalesced for ${stat.id}: ${JSON.stringify(stat)}`);
  }
}
report.workspaceVerticalSplit = await page.evaluate(() => {
  const cells = [...document.querySelectorAll(".chart-cell")].map((cell) => {
    const chart = window.__workspace.getChart(cell.dataset.cellId);
    return {
      id: cell.dataset.cellId,
      width: cell.getBoundingClientRect().width,
      chartWidth: cell.querySelector(".chart-host").getBoundingClientRect().width,
      layoutWidth: chart?.layout?.width ?? 0,
      firstBar: chart?.timeScale.firstBar ?? null,
      barSpacing: chart?.timeScale.barSpacing ?? null,
    };
  });
  return { cells, tracks: window.__workspace.state.tracks };
});
const verticalOne = report.workspaceVerticalSplit.cells.find((cell) => cell.id === "cell-1");
if (!verticalOne || verticalOne.width < initialWidth + 35) {
  throw new Error(`Vertical splitter did not widen cell 1: ${JSON.stringify({ initialWidth, verticalOne })}`);
}
if (Math.abs(verticalOne.width - verticalOne.chartWidth) > 1 || Math.abs(verticalOne.chartWidth - verticalOne.layoutWidth) > 1) {
  throw new Error(`Chart did not resize with the vertical splitter: ${JSON.stringify(verticalOne)}`);
}
if (Math.abs(verticalOne.firstBar - 800) > 0.01 || Math.abs(verticalOne.barSpacing - 7) > 0.01) {
  throw new Error(`Splitter resize reset the chart viewport: ${JSON.stringify(verticalOne)}`);
}

let horizontalSplitter = await page.locator('.workspace-splitter[data-splitter-axis="rows"]').boundingBox();
await page.mouse.move(horizontalSplitter.x + 90, horizontalSplitter.y + horizontalSplitter.height / 2);
await page.mouse.down();
await page.mouse.move(horizontalSplitter.x + 90, horizontalSplitter.y + horizontalSplitter.height / 2 - 54, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(450);
report.workspaceHorizontalSplit = await page.evaluate(() => {
  const cells = [...document.querySelectorAll(".chart-cell")].map((cell) => {
    const chart = window.__workspace.getChart(cell.dataset.cellId);
    return {
      id: cell.dataset.cellId,
      height: cell.getBoundingClientRect().height,
      chartHeight: cell.querySelector(".chart-host").getBoundingClientRect().height,
      layoutHeight: chart?.layout?.height ?? 0,
    };
  });
  return { cells, tracks: window.__workspace.state.tracks };
});
const horizontalOne = report.workspaceHorizontalSplit.cells.find((cell) => cell.id === "cell-1");
if (!horizontalOne || horizontalOne.height > initialHeight - 20) {
  throw new Error(`Horizontal splitter did not shrink the top row: ${JSON.stringify({ initialHeight, horizontalOne })}`);
}
if (Math.abs(horizontalOne.height - horizontalOne.chartHeight) > 1 || Math.abs(horizontalOne.chartHeight - horizontalOne.layoutHeight) > 1) {
  throw new Error(`Chart did not fill and resize with the horizontal splitter: ${JSON.stringify(horizontalOne)}`);
}

await page.locator('.workspace-splitter[data-splitter-axis="columns"]').dblclick();
await page.waitForTimeout(350);
report.workspaceSplitReset = await page.evaluate(() => ({
  tracks: window.__workspace.state.tracks,
  widths: [...document.querySelectorAll(".chart-cell")].slice(0, 2).map((cell) => cell.getBoundingClientRect().width),
}));
if (Math.abs(report.workspaceSplitReset.tracks.columns[0] - 0.5) > 0.001 || Math.abs(report.workspaceSplitReset.widths[0] - report.workspaceSplitReset.widths[1]) > 1.5) {
  throw new Error(`Double-click splitter reset failed: ${JSON.stringify(report.workspaceSplitReset)}`);
}

await page.locator('.workspace-splitter[data-splitter-axis="columns"]').focus();
await page.keyboard.press("ArrowRight");
await page.waitForTimeout(350);
const keyboardSplit = await page.evaluate(() => window.__workspace.state.tracks.columns);
if (keyboardSplit[0] <= 0.5) throw new Error(`Arrow-key splitter resize failed: ${JSON.stringify(keyboardSplit)}`);
await page.keyboard.press("Home");
await page.waitForTimeout(300);
report.workspaceSplitHome = await page.evaluate(() => window.__workspace.state.tracks);
if (Math.abs(report.workspaceSplitHome.columns[0] - 0.5) > 0.001) {
  throw new Error(`Home did not reset the column tracks: ${JSON.stringify(report.workspaceSplitHome.columns)}`);
}
await page.keyboard.press("End");
await page.waitForTimeout(300);
report.workspaceSplitEnd = await page.evaluate(() => window.__workspace.state.tracks);
if (Math.abs(report.workspaceSplitEnd.rows[0] - 0.5) > 0.001 || Math.abs(report.workspaceSplitEnd.columns[0] - 0.5) > 0.001) {
  throw new Error(`End did not reset the grid tracks: ${JSON.stringify(report.workspaceSplitEnd)}`);
}

// Leave non-equal tracks on disk so the reload assertion is meaningful.
verticalSplitter = await page.locator('.workspace-splitter[data-splitter-axis="columns"]').boundingBox();
await page.mouse.move(verticalSplitter.x + verticalSplitter.width / 2, verticalSplitter.y + 60);
await page.mouse.down();
await page.mouse.move(verticalSplitter.x + verticalSplitter.width / 2 + 64, verticalSplitter.y + 60, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(300);
horizontalSplitter = await page.locator('.workspace-splitter[data-splitter-axis="rows"]').boundingBox();
await page.mouse.move(horizontalSplitter.x + 90, horizontalSplitter.y + horizontalSplitter.height / 2);
await page.mouse.down();
await page.mouse.move(horizontalSplitter.x + 90, horizontalSplitter.y + horizontalSplitter.height / 2 - 38, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(350);


const workspacePaneSeed = await page.evaluate(async () => {
  const chart = window.__workspace.getChart("cell-1");
  const id = chart.addStudy("ema", { length: 13 });
  chart.updateStudyConfig(id, { pane: "separate", scale: "price" });
  const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === id);
  const paneId = evaluation?.instance.paneId ?? null;
  if (paneId) chart.createStudyScale(id, "left", "price");
  if (paneId) chart.togglePaneCollapsed(paneId);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return { id, paneId, layout: chart.getPaneLayout() };
});
await page.waitForTimeout(260);
await page.evaluate(() => window.__workspace.saveNow());
const workspaceBeforeReload = await page.evaluate(() => ({
  layout: window.__workspace.state.layout,
  active: window.__workspace.activeCellId,
  sync: window.__workspace.state.sync,
  tracks: window.__workspace.state.tracks,
  cells: window.__workspace.cells.map((cell) => ({
    id: cell.id,
    symbol: cell.chart.symbol,
    timeframe: cell.chart.timeframe,
    chartType: cell.chart.chartType,
    firstBar: cell.chart.timeScale.firstBar,
    barSpacing: cell.chart.timeScale.barSpacing,
    drawings: cell.chart.drawings.length,
    legendCollapsed: cell.legend?.isCollapsed() ?? null,
    paneLayout: cell.chart.getPaneLayout(),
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
    tracks: window.__workspace.state.tracks,
    activeChartMatches: window.__chart === window.__workspace.getChart(window.__workspace.activeCellId),
    chrome: {
      legends: document.querySelectorAll("[data-cell-legend]").length,
      toolbars: document.querySelectorAll("[data-cell-toolbar]").length,
      collapsed: [...document.querySelectorAll("[data-cell-legend].is-collapsed")].map((node) => node.dataset.cellLegend),
    },
    cells: window.__workspace.cells.map((cell) => ({
      id: cell.id,
      symbol: cell.chart.symbol,
      timeframe: cell.chart.timeframe,
      chartType: cell.chart.chartType,
      firstBar: cell.chart.timeScale.firstBar,
      barSpacing: cell.chart.timeScale.barSpacing,
      drawings: cell.chart.drawings.length,
      width: cell.element?.getBoundingClientRect().width ?? null,
      height: cell.element?.getBoundingClientRect().height ?? null,
      legendCollapsed: cell.legend?.isCollapsed() ?? null,
      paneLayout: cell.chart.getPaneLayout(),
    })),
  })),
};
const restored = report.workspacePersistence.after;
if (restored.layout !== workspaceBeforeReload.layout || restored.active !== workspaceBeforeReload.active || !restored.activeChartMatches) {
  throw new Error("Workspace layout or active cell did not survive reload.");
}
if (restored.chrome.legends !== 4 || restored.chrome.toolbars !== 4 || JSON.stringify(restored.chrome.collapsed) !== JSON.stringify(["cell-3"])) {
  throw new Error(`Per-cell chrome or collapse state did not survive reload: ${JSON.stringify(restored.chrome)}`);
}
if (JSON.stringify(restored.sync) !== JSON.stringify(workspaceBeforeReload.sync)) {
  throw new Error("Workspace sync flags did not survive reload.");
}
for (const axis of ["columns", "rows"]) {
  const before = workspaceBeforeReload.tracks[axis];
  const after = restored.tracks[axis];
  if (!Array.isArray(after) || after.length !== before.length || after.some((value, index) => Math.abs(value - before[index]) > 0.001)) {
    throw new Error(`Workspace ${axis} tracks did not survive reload: ${JSON.stringify({ before, after })}`);
  }
}
const panePersistBefore = workspaceBeforeReload.cells.find((cell) => cell.id === "cell-1")?.paneLayout;
const panePersistAfter = restored.cells.find((cell) => cell.id === "cell-1")?.paneLayout;
const paneOtherAfter = restored.cells.find((cell) => cell.id === "cell-2")?.paneLayout;
const paneShape = (layout) => layout?.panes?.map((pane) => ({
  id: pane.id,
  main: pane.main,
  collapsed: pane.collapsed,
  height: Math.round(pane.height * 100) / 100,
  studyIds: pane.studyIds,
  scales: pane.scales.map((scale) => ({
    id: scale.id,
    side: scale.side,
    mode: scale.mode,
    format: scale.format,
    manualRange: scale.manualRange,
  })),
}));
if (!panePersistBefore || JSON.stringify(paneShape(panePersistBefore)) !== JSON.stringify(paneShape(panePersistAfter))) {
  throw new Error(`Per-cell pane layout did not survive reload: ${JSON.stringify({ before: panePersistBefore, after: panePersistAfter })}`);
}
if (!panePersistBefore.panes.some((pane) => pane.collapsed && pane.studyIds.includes(workspacePaneSeed.id)) ||
    !panePersistBefore.panes.some((pane) => pane.studyIds.includes(workspacePaneSeed.id) && pane.scales.some((scale) => scale.side === "left"))) {
  throw new Error(`Pane collapse/scale seed was not persisted: ${JSON.stringify(panePersistBefore)}`);
}
if ((paneOtherAfter?.panes?.length ?? 0) !== 1) {
  throw new Error(`Pane layout leaked into another workspace cell: ${JSON.stringify(paneOtherAfter)}`);
}
report.workspacePanePersistence = { seed: workspacePaneSeed, before: panePersistBefore, after: panePersistAfter };
for (const before of workspaceBeforeReload.cells) {
  const after = restored.cells.find((cell) => cell.id === before.id);
  if (!after || after.symbol !== before.symbol || after.timeframe !== before.timeframe || after.chartType !== before.chartType || after.drawings !== before.drawings || after.legendCollapsed !== before.legendCollapsed) {
    throw new Error(`Workspace cell ${before.id} did not restore its independent state.`);
  }
  if (after.id === "cell-1" || after.id === "cell-2") {
    if (Math.abs(after.firstBar - before.firstBar) > 0.5 || Math.abs(after.barSpacing - before.barSpacing) > 0.1) {
      throw new Error(`Workspace cell ${before.id} viewport did not restore: ${JSON.stringify({ before, after })}`);
    }
  }
  if (before.width != null && after.width != null && Math.abs(after.width - before.width) > 1.5) {
    throw new Error(`Workspace cell ${before.id} width did not survive reload: ${JSON.stringify({ before, after })}`);
  }
  if (before.height != null && after.height != null && Math.abs(after.height - before.height) > 1.5) {
    throw new Error(`Workspace cell ${before.id} height did not survive reload: ${JSON.stringify({ before, after })}`);
  }
}

if (await page.locator("#workspace-panel").isHidden()) await page.locator("#workspace-btn").click();
await page.locator('[data-workspace-sync="interval"]').check({ force: true });
await page.locator("#timeframe-select").selectOption("1W");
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

// Per-cell selectors: different cells can sit on different custom intervals,
// and a cell whose feed advertises a narrower set refreshes its own selector.
await page.evaluate(() => {
  window.__workspace.getChart("cell-1").setTimeframe("7m");
  window.__workspace.getChart("cell-2").setTimeframe("45m");
});
await page.waitForFunction(() => {
  const first = window.__workspace.getChart("cell-1");
  const second = window.__workspace.getChart("cell-2");
  return first?.key().endsWith("|7m") && second?.key().endsWith("|45m") && first.store.length > 0 && second.store.length > 0;
}, null, { timeout: 8000 });
await page.evaluate(() => window.__workspace.activate("cell-1"));
await page.waitForTimeout(160);
const cellOneSelector = await page.evaluate(() => ({
  active: window.__workspace.activeCellId,
  timeframe: window.__chart.timeframe,
  selector: document.querySelector("#timeframe-select")?.value ?? null,
}));
await page.evaluate(() => window.__workspace.activate("cell-2"));
await page.waitForTimeout(160);
const cellTwoSelector = await page.evaluate(() => ({
  active: window.__workspace.activeCellId,
  timeframe: window.__chart.timeframe,
  selector: document.querySelector("#timeframe-select")?.value ?? null,
}));
report.workspaceCustomTimeframes = { cellOneSelector, cellTwoSelector };
if (
  cellOneSelector.selector !== "7m" ||
  cellTwoSelector.selector !== "45m" ||
  cellOneSelector.timeframe !== "7m" ||
  cellTwoSelector.timeframe !== "45m"
) {
  throw new Error(`Per-cell custom timeframes did not drive their selectors: ${JSON.stringify(report.workspaceCustomTimeframes)}`);
}

report.workspaceFeedConfig = await page.evaluate(async () => {
  const chart = window.__workspace.getChart("cell-2");
  const Feed = chart.feed.constructor;
  const originalFeed = chart.feed;
  chart.feed = new Feed({
    delay: 0,
    timeframeConfig: {
      supportedTimeframes: ["1m", "5m", "1D"],
      defaultTimeframe: "1m",
      allowCustomIntervals: true,
      baseTimeframe: "1D",
      supportsTicks: false,
      supportsVolumeBars: false,
      supportsRangeBars: false,
      trades: false,
      groups: [
        { label: "Minutes", timeframes: ["1m", "5m"] },
        { label: "Days", timeframes: ["1D"] },
      ],
    },
  });
  chart.refreshTimeframeConfig();
  await new Promise((resolve) => setTimeout(resolve, 260));
  const unsupported = chart.validateTimeframe("90s");
  let rejected = null;
  try { chart.setTimeframe("90s"); } catch (error) { rejected = error.message; }
  const result = {
    active: window.__workspace.activeCellId,
    timeframe: chart.timeframe,
    supported: chart.getTimeframeConfig().supportedTimeframes.map((timeframe) => typeof timeframe === "string" ? timeframe : `${timeframe.type}:${timeframe.value}`),
    selector: document.querySelector("#timeframe-select")?.value ?? null,
    options: [...document.querySelectorAll("#timeframe-select option")].map((option) => option.value),
    groups: [...document.querySelectorAll("#timeframe-select optgroup")].map((group) => group.label),
    unsupported,
    rejected,
  };
  chart.feed = originalFeed;
  chart.refreshTimeframeConfig();
  await new Promise((resolve) => setTimeout(resolve, 220));
  return result;
});
if (
  report.workspaceFeedConfig.timeframe !== "1m" ||
  report.workspaceFeedConfig.selector !== "1m" ||
  report.workspaceFeedConfig.options.some((value) => value.startsWith("tick:") || value.startsWith("volume:") || value.startsWith("range:")) ||
  !report.workspaceFeedConfig.groups.includes("Minutes") ||
  !report.workspaceFeedConfig.groups.includes("Days") ||
  report.workspaceFeedConfig.unsupported.ok ||
  !report.workspaceFeedConfig.rejected
) {
  throw new Error(`Per-cell feed config did not refresh the selector: ${JSON.stringify(report.workspaceFeedConfig)}`);
}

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
    splitters: document.querySelectorAll(".workspace-splitter").length,
    active: window.__workspace.activeCellId,
    preserved: window.__workspace.getChart("cell-1")?.__preserved ?? null,
    volumeMissing: window.__workspace.cells.filter(
      (cell) => !cell.chart.getStudyEvaluations().some((item) => item.instance.type === "volume"),
    ).length,
    volumeSeparate: window.__workspace.cells.filter((cell) =>
      cell.chart.layout?.studyPanes.some((pane) => pane.title === "VOL"),
    ).length,
  }));
  report.workspaceTransitions.push({ requested: layout, count: count ?? null, result, snapshot });
  if (snapshot.layout !== layout || snapshot.cells !== snapshot.domCells) {
    throw new Error(`Workspace layout ${layout} did not reconcile state and DOM.`);
  }
  if (snapshot.preserved !== "yes") {
    throw new Error(`Workspace layout ${layout} did not preserve the existing first chart.`);
  }
  if (snapshot.volumeMissing !== 0 || snapshot.volumeSeparate !== 0) {
    throw new Error(`Workspace layout ${layout} lost the volume band: ${JSON.stringify(snapshot)}`);
  }
}
if (report.workspaceTransitions.find((item) => item.requested === "2x4")?.snapshot.cells !== 8) {
  throw new Error("2x4 layout did not create eight cells.");
}
if (report.workspaceTransitions.find((item) => item.requested === "2x4")?.snapshot.splitters !== 4) {
  throw new Error("2x4 layout did not expose four splitters.");
}
if (report.workspaceTransitions.filter((item) => item.requested === "3x3").some((item) => item.snapshot.cells !== item.count)) {
  throw new Error("Flexible 3x3 layout did not honor its cell count.");
}
if (report.workspaceTransitions.find((item) => item.requested === "1x1")?.snapshot.splitters !== 0) {
  throw new Error("1x1 layout should not expose splitters.");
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

// Feed capabilities drive the selector: explicit groups, supported built-ins,
// arbitrary time intervals, and tick bars. Volume/range stay hidden by default.
await page.waitForTimeout(120);
report.feedTimeframeConfig = await page.evaluate(() => {
  const chart = window.__chart;
  const config = chart.getTimeframeConfig();
  const keyOf = (timeframe) => typeof timeframe === "string"
    ? timeframe
    : `${timeframe.type}:${timeframe.value}`;
  return {
    supported: config.supportedTimeframes.map(keyOf),
    groups: config.groups?.map((group) => ({ label: group.label, timeframes: group.timeframes.map(keyOf) })) ?? [],
    defaultTimeframe: keyOf(config.defaultTimeframe),
    baseTimeframe: keyOf(config.baseTimeframe),
    allowCustomIntervals: config.allowCustomIntervals,
    supportsTicks: config.supportsTicks,
    supportsVolumeBars: config.supportsVolumeBars,
    supportsRangeBars: config.supportsRangeBars,
    trades: config.trades,
    options: [...document.querySelectorAll("#timeframe-select option")].map((option) => option.value),
    optionGroups: [...document.querySelectorAll("#timeframe-select optgroup")].map((group) => group.label),
  };
});
if (
  !report.feedTimeframeConfig.supported.includes("tick:100") ||
  !report.feedTimeframeConfig.supportsTicks ||
  report.feedTimeframeConfig.supportsVolumeBars ||
  report.feedTimeframeConfig.supportsRangeBars ||
  !report.feedTimeframeConfig.allowCustomIntervals ||
  report.feedTimeframeConfig.baseTimeframe !== "1s"
) {
  throw new Error(`Mock feed capabilities are wrong: ${JSON.stringify(report.feedTimeframeConfig)}`);
}
for (const group of ["Seconds", "Minutes", "Hours", "Days", "Weeks", "Months", "Ticks", "Custom"]) {
  if (!report.feedTimeframeConfig.optionGroups.includes(group)) {
    throw new Error(`Dynamic selector is missing group ${group}: ${JSON.stringify(report.feedTimeframeConfig.optionGroups)}`);
  }
}
if (report.feedTimeframeConfig.options.some((value) => value.startsWith("volume:") || value.startsWith("range:"))) {
  throw new Error(`Volume/range options leaked into the default selector: ${JSON.stringify(report.feedTimeframeConfig.options)}`);
}
if (!report.feedTimeframeConfig.options.includes("tick:100") || !report.feedTimeframeConfig.options.includes("__custom__")) {
  throw new Error(`Tick/custom options are missing from the selector: ${JSON.stringify(report.feedTimeframeConfig.options)}`);
}
report.defaultCustomBars = await page.evaluate(() => {
  const chart = window.__chart;
  const volume = chart.validateTimeframe({ type: "volume", value: 100_000 });
  const range = chart.validateTimeframe({ type: "range", value: 0.5 });
  let volumeError = null;
  let rangeError = null;
  try { chart.setTimeframe({ type: "volume", value: 100_000 }); } catch (error) { volumeError = error.message; }
  try { chart.setTimeframe({ type: "range", value: 0.5 }); } catch (error) { rangeError = error.message; }
  return { volume, range, volumeError, rangeError, timeframe: chart.timeframe };
});
if (report.defaultCustomBars.volume.ok || report.defaultCustomBars.range.ok || !report.defaultCustomBars.volumeError || !report.defaultCustomBars.rangeError) {
  throw new Error(`Default feed accepted unsupported volume/range bars: ${JSON.stringify(report.defaultCustomBars)}`);
}

// Every supported built-in, tick bar and arbitrary time interval. Custom
// intervals are entered through the same prompt the user sees.
const timeframeMatrix = [
  { value: "1s" }, { value: "5s" }, { value: "15s" }, { value: "30s" },
  { value: "1m" }, { value: "3m" }, { value: "5m" }, { value: "15m" }, { value: "30m" },
  { value: "1h" }, { value: "2h" }, { value: "4h" },
  { value: "1D" }, { value: "1W" }, { value: "1M" }, { value: "3M" }, { value: "12M" },
  { value: "tick:100" },
  { value: "7m", custom: true },
  { value: "45m", custom: true },
  { value: "3h", custom: true },
  { value: "2D", custom: true },
  { value: "2W", custom: true },
  { value: "6M", custom: true },
  { value: "90s", custom: true },
];
const matrixErrorsBefore = consoleErrors.length;
await page.evaluate(() => {
  window.__customTimeframe = "7m";
  window.prompt = () => window.__customTimeframe;
});
await page.evaluate(() => {
  const chart = window.__chart;
  if (!chart.getStudyEvaluations().some((item) => item.instance.type === "sma")) chart.addStudy("sma");
  if (!chart.getStudyEvaluations().some((item) => item.instance.type === "rsi")) chart.addStudy("rsi");
});
await page.waitForTimeout(160);
report.timeframeMatrix = [];
for (const entry of timeframeMatrix) {
  const timeframe = entry.value;
  const revision = await page.evaluate(() => window.__chart.store.revision);
  if (entry.custom) {
    await page.evaluate((value) => { window.__customTimeframe = value; }, timeframe);
    await page.locator("#timeframe-select").selectOption("__custom__");
  } else {
    await page.locator("#timeframe-select").selectOption(timeframe);
  }
  await page.waitForFunction(
    ({ timeframe, revision }) =>
      window.__chart.key().endsWith(`|${timeframe}`) &&
      window.__chart.store.revision > revision &&
      window.__chart.store.length > 0 &&
      window.__chart.preparedSeries.bars.length > 0,
    { timeframe, revision },
    { timeout: 8000 },
  );
  const box = await page.locator(".chart-host").first().boundingBox();
  if (box) {
    // Playwright does not emit a pointermove when the pointer is already at
    // the target coordinate; nudge it first so every iteration refreshes the
    // crosshair after the timeframe load.
    await page.mouse.move(box.x + 6, box.y + 6);
    await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.45, { steps: 4 });
    await page.waitForTimeout(45);
  }
  const snapshot = await page.evaluate(() => {
    const chart = window.__chart;
    const hover = chart.hover;
    const hoverTime = hover ? chart.getTimeAt(hover.index) : null;
    const volume = chart.getStudyEvaluations().find((item) => item.instance.type === "volume");
    const sma = chart.getStudyEvaluations().find((item) => item.instance.type === "sma");
    return {
      key: chart.key(),
      selector: document.querySelector("#timeframe-select")?.value ?? null,
      bars: chart.store.length,
      prepared: chart.preparedSeries.bars.length,
      crosshair: !!hover,
      hoverAligned: hoverTime != null && Number.isFinite(hoverTime),
      hoverTime,
      smaLength: window.__studySeries(sma, "sma").length,
      volumeLength: window.__studySeries(volume, "volume").length,
      volumeBand: chart.layout?.volumeHeight ?? 0,
      rsiPane: chart.layout?.studyPanes.some((pane) => pane.title === "RSI") ?? false,
      studyError: chart.getStudyEvaluations().some((item) => item.error != null),
    };
  });
  if (snapshot.selector !== timeframe) {
    throw new Error(`Timeframe selector did not reflect ${timeframe}: ${snapshot.selector}`);
  }
  if (snapshot.prepared !== snapshot.bars) {
    throw new Error(`Prepared series lost bars for ${timeframe}: ${snapshot.prepared}/${snapshot.bars}`);
  }
  if (!snapshot.crosshair || !snapshot.hoverAligned) {
    throw new Error(`Crosshair did not align after switching to ${timeframe}.`);
  }
  if (snapshot.smaLength !== snapshot.bars || snapshot.volumeLength !== snapshot.bars) {
    throw new Error(`Studies lost alignment after switching to ${timeframe}.`);
  }
  if (snapshot.volumeBand <= 0 || !snapshot.rsiPane || snapshot.studyError) {
    throw new Error(`Volume/study panes broke after switching to ${timeframe}.`);
  }
  report.timeframeMatrix.push({ timeframe, ...snapshot });
}
if (consoleErrors.length !== matrixErrorsBefore) {
  throw new Error(`Timeframe matrix produced console errors: ${consoleErrors.slice(matrixErrorsBefore).join(" | ")}`);
}

// Chart types and studies remain aligned after a timeframe switch.
report.afterTimeframeChartType = await page.evaluate(async () => {
  const chart = window.__chart;
  chart.setChartType("area");
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const result = {
    chartType: chart.chartType,
    bars: chart.store.length,
    prepared: chart.preparedSeries.bars.length,
    studies: chart.getStudyEvaluations().length,
    volumeBand: chart.layout?.volumeHeight ?? 0,
  };
  chart.setChartType("candle");
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return result;
});
if (
  report.afterTimeframeChartType.chartType !== "area" ||
  report.afterTimeframeChartType.prepared !== report.afterTimeframeChartType.bars ||
  report.afterTimeframeChartType.studies < 3 ||
  report.afterTimeframeChartType.volumeBand <= 0
) {
  throw new Error(`Chart type/studies broke after a timeframe switch: ${JSON.stringify(report.afterTimeframeChartType)}`);
}

// Viewport overscroll: the chart rests five bars from the latest candle but
// can pan into a 500-bar empty range on either side without snapping back.
await page.locator("#timeframe-select").selectOption("1D");
await page.waitForFunction(() => window.__chart.key().endsWith("|1D") && window.__chart.store.length > 0);
await page.waitForTimeout(220);
report.viewportMargins = await page.evaluate(() => {
  const chart = window.__chart;
  chart.resetView();
  return {
    marginLeft: chart.timeScale.marginLeft,
    marginRight: chart.timeScale.marginRight,
    limitLeft: chart.timeScale.limitLeft,
    limitRight: chart.timeScale.limitRight,
    settings: chart.getSettings().margins,
    viewport: chart.getViewport(),
  };
});
if (report.viewportMargins.marginLeft !== 5 || report.viewportMargins.marginRight !== 5) {
  throw new Error(`Unexpected default bar margins: ${JSON.stringify(report.viewportMargins)}`);
}
if (report.viewportMargins.limitLeft !== 500 || report.viewportMargins.limitRight !== 500) {
  throw new Error(`Unexpected default scroll limits: ${JSON.stringify(report.viewportMargins)}`);
}
if (Math.abs(report.viewportMargins.viewport.rightOffset - 5) > 0.75) {
  throw new Error(`Right-pinned viewport is not at the 5-bar margin: ${JSON.stringify(report.viewportMargins.viewport)}`);
}
report.overscroll = await page.evaluate(() => {
  const chart = window.__chart;
  chart.panByBars(1_000_000_000);
  const right = chart.getViewport();
  chart.panByBars(-1_000_000_000);
  const left = chart.getViewport();
  chart.panByBars(1_000_000_000);
  return { right, left, back: chart.getViewport(), bars: chart.store.length };
});
if (Math.abs(report.overscroll.right.rightOffset - 500) > 0.75) {
  throw new Error(`Right overscroll did not stop at the 500-bar limit: ${JSON.stringify(report.overscroll.right)}`);
}
if (Math.abs(report.overscroll.left.firstBar + 500) > 0.75) {
  throw new Error(`Left overscroll did not stop at the 500-bar limit: ${JSON.stringify(report.overscroll.left)}`);
}
if (report.overscroll.right.to !== report.overscroll.bars - 1) {
  throw new Error("Right overscroll lost the last data bar from the viewport bounds.");
}
if (report.overscroll.left.from !== 0) {
  throw new Error("Left overscroll lost the first data bar from the viewport bounds.");
}
await page.waitForTimeout(300);
const settledViewport = await page.evaluate(() => window.__chart.getViewport());
if (Math.abs(settledViewport.firstBar - report.overscroll.back.firstBar) > 0.75) {
  throw new Error("Viewport snapped back after settling in the margin.");
}

// A real drag/fling should continue toward the empty margin and settle
// without snapping back toward its starting position.
const viewportBox = await page.locator(".chart-host").first().boundingBox();
if (viewportBox) {
  await page.evaluate(() => window.__chart.setViewport({ firstBar: 60, barSpacing: 10 }, true));
  await page.waitForTimeout(80);
  await page.mouse.move(viewportBox.x + viewportBox.width * 0.35, viewportBox.y + viewportBox.height * 0.45);
  await page.mouse.down();
  await page.mouse.move(viewportBox.x + viewportBox.width * 0.58, viewportBox.y + viewportBox.height * 0.45, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(120);
  const flung = await page.evaluate(() => window.__chart.getViewport());
  await page.waitForTimeout(550);
  const settled = await page.evaluate(() => window.__chart.getViewport());
  if (settled.firstBar > flung.firstBar + 1) {
    throw new Error(`Fling snapped back: ${JSON.stringify({ flung, settled })}`);
  }
  if (settled.firstBar < -500.5) {
    throw new Error(`Fling escaped the 500-bar left limit: ${JSON.stringify(settled)}`);
  }
  report.fling = { flung, settled };
}

// Settings → Canvas → Margins, plus reset-on-symbol-change.
await page.locator("#appearance-btn").click();
await page.waitForTimeout(160);
await page.locator('#chart-settings [data-section="canvas"]').click();
await page.waitForTimeout(80);
report.marginSettingsLocation = await page.evaluate(() => ({
  inCanvas: !!document.querySelector('[data-setting-path="margins.topPercent"]'),
  pastLimit: !!document.querySelector('[data-setting-path="margins.pastBars"]'),
  futureLimit: !!document.querySelector('[data-setting-path="margins.futureBars"]'),
}));
if (!report.marginSettingsLocation.inCanvas || !report.marginSettingsLocation.pastLimit || !report.marginSettingsLocation.futureLimit) {
  throw new Error(`Margin controls are not in Canvas: ${JSON.stringify(report.marginSettingsLocation)}`);
}
await setSetting("margins.topPercent", 30);
await setSetting("margins.bottomPercent", 10);
await setSetting("margins.leftBars", 8);
await setSetting("margins.rightBars", 12);
await setSetting("margins.pastBars", 500);
await setSetting("margins.futureBars", 500);
await setSetting("viewport.resetOnSymbolChange", false);
await page.locator("#apply-chart-settings").click();
await page.waitForTimeout(260);
report.marginSettings = await page.evaluate(() => {
  const chart = window.__chart;
  chart.resetView();
  return {
    settings: chart.getSettings().margins,
    resetOnSymbolChange: chart.getSettings().viewport.resetOnSymbolChange,
    marginLeft: chart.timeScale.marginLeft,
    marginRight: chart.timeScale.marginRight,
    limitLeft: chart.timeScale.limitLeft,
    limitRight: chart.timeScale.limitRight,
    viewport: chart.getViewport(),
  };
});
if (
  report.marginSettings.settings.topPercent !== 30 ||
  report.marginSettings.settings.bottomPercent !== 10 ||
  report.marginSettings.settings.leftBars !== 8 ||
  report.marginSettings.settings.rightBars !== 12 ||
  report.marginSettings.settings.pastBars !== 500 ||
  report.marginSettings.settings.futureBars !== 500 ||
  report.marginSettings.resetOnSymbolChange !== false ||
  report.marginSettings.marginRight !== 12 ||
  report.marginSettings.limitLeft !== 500 ||
  report.marginSettings.limitRight !== 500
) {
  throw new Error(`Margin settings did not apply: ${JSON.stringify(report.marginSettings)}`);
}
if (Math.abs(report.marginSettings.viewport.rightOffset - 12) > 0.75) {
  throw new Error(`Configured right margin was not used: ${JSON.stringify(report.marginSettings.viewport)}`);
}

// Reset-on-symbol-change off preserves spacing and relative right offset.
const beforeSymbolChange = await page.evaluate(() => {
  const chart = window.__chart;
  chart.setViewport({ barSpacing: 9, rightOffset: 8 }, true);
  return { viewport: chart.getViewport(), revision: chart.store.revision };
});
await page.evaluate(() => window.__chart.setSymbol("AAPL"));
await page.waitForFunction(
  ({ revision }) => window.__chart.symbol === "AAPL" && window.__chart.store.revision > revision && window.__chart.store.length > 0,
  { revision: beforeSymbolChange.revision },
  { timeout: 8000 },
);
report.symbolChangePreserved = await page.evaluate(() => ({
  symbol: window.__chart.symbol,
  viewport: window.__chart.getViewport(),
}));
if (
  Math.abs(report.symbolChangePreserved.viewport.barSpacing - beforeSymbolChange.viewport.barSpacing) > 0.01 ||
  Math.abs(report.symbolChangePreserved.viewport.rightOffset - beforeSymbolChange.viewport.rightOffset) > 0.75
) {
  throw new Error(`Reset-off symbol change lost the viewport: ${JSON.stringify({ before: beforeSymbolChange.viewport, after: report.symbolChangePreserved.viewport })}`);
}

// Reset-on-symbol-change on returns to the default latest view and right margin.
await page.evaluate(() => window.__chart.setSettings({ viewport: { resetOnSymbolChange: true } }));
const revisionBeforeResetSymbol = await page.evaluate(() => window.__chart.store.revision);
await page.evaluate(() => window.__chart.setSymbol("NVDA"));
await page.waitForFunction(
  ({ revision }) => window.__chart.symbol === "NVDA" && window.__chart.store.revision > revision && window.__chart.store.length > 0,
  { revision: revisionBeforeResetSymbol },
  { timeout: 8000 },
);
report.symbolChangeReset = await page.evaluate(() => ({
  symbol: window.__chart.symbol,
  viewport: window.__chart.getViewport(),
}));
if (Math.abs(report.symbolChangeReset.viewport.rightOffset - 12) > 0.75) {
  throw new Error(`Reset-on symbol change did not use the right margin: ${JSON.stringify(report.symbolChangeReset.viewport)}`);
}

// Isolated line chart proves asymmetric top/bottom autoscale padding exactly.
report.priceMargins = await page.evaluate(async () => {
  const AtlasChart = window.__chart.constructor;
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-10000px;top:0;width:800px;height:600px";
  document.body.appendChild(host);
  const chart = new AtlasChart(host, {
    symbol: "NVDA",
    timeframe: "1D",
    chartType: "line",
    studyInstances: [],
    feed: window.__chart.feed,
    storage: null,
  });
  const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  await chart.whenReady();
  await frame();
  chart.setSettings({ margins: { topPercent: 30, bottomPercent: 10 } });
  await frame();
  const bars = chart.preparedSeries.bars;
  const visible = chart.visible;
  let low = Infinity;
  let high = -Infinity;
  for (let index = visible.from; index <= visible.to; index += 1) {
    const bar = bars[index];
    if (!bar) continue;
    low = Math.min(low, bar.c);
    high = Math.max(high, bar.c);
  }
  const range = high - low;
  const result = {
    top: range > 0 ? (chart.priceScale.max - high) / range : 0,
    bottom: range > 0 ? (low - chart.priceScale.min) / range : 0,
    low,
    high,
    min: chart.priceScale.min,
    max: chart.priceScale.max,
  };
  chart.destroy();
  host.remove();
  return result;
});
if (Math.abs(report.priceMargins.top - 0.3) > 0.02 || Math.abs(report.priceMargins.bottom - 0.1) > 0.02) {
  throw new Error(`Asymmetric price margins are wrong: ${JSON.stringify(report.priceMargins)}`);
}

// Calendar-aware grid lines and labels across monthly, daily and intraday views.
await page.locator("#timeframe-select").selectOption("1M");
await page.waitForFunction(() => window.__chart.key().endsWith("|1M") && window.__chart.store.length > 0);
await page.waitForTimeout(220);
const monthlyGrid = await page.evaluate(async () => {
  const chart = window.__chart;
  const read = () => chart.getTimeTicks().map((tick) => ({ index: tick.index, x: tick.x, label: tick.label, granularity: tick.granularity }));
  chart.setViewport({ barSpacing: 5, firstBar: 0 }, true);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const wide = read();
  chart.setViewport({ barSpacing: 10, firstBar: 0 }, true);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const medium = read();
  chart.setViewport({ barSpacing: 20, firstBar: 0 }, true);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const close = read();
  return { wide, medium, close };
});
report.monthlyGrid = monthlyGrid;
const gap = (ticks) => (ticks.length > 1 ? ticks[1].index - ticks[0].index : 0);
if (gap(monthlyGrid.wide) < 20 || monthlyGrid.wide[0]?.granularity !== "year") {
  throw new Error(`Wide monthly grid did not select a multi-year interval: ${JSON.stringify(monthlyGrid.wide)}`);
}
if (gap(monthlyGrid.medium) !== 12 || monthlyGrid.medium[0]?.granularity !== "year") {
  throw new Error(`Medium monthly grid did not select a yearly interval: ${JSON.stringify(monthlyGrid.medium)}`);
}
if (gap(monthlyGrid.close) !== 6 || monthlyGrid.close[0]?.granularity !== "month") {
  throw new Error(`Close monthly grid did not select a six-month interval: ${JSON.stringify(monthlyGrid.close)}`);
}
for (const ticks of [monthlyGrid.wide, monthlyGrid.medium, monthlyGrid.close]) {
  for (let index = 0; index < ticks.length; index += 1) {
    if (index > 0 && Math.abs(ticks[index].x - ticks[index - 1].x) < 96) {
      throw new Error(`Monthly grid ticks are closer than the label gap: ${JSON.stringify(ticks)}`);
    }
    if (new Set(ticks.map((tick) => tick.label)).size !== ticks.length) {
      throw new Error(`Monthly grid produced duplicate labels: ${JSON.stringify(ticks)}`);
    }
  }
}

await page.locator("#timeframe-select").selectOption("1D");
await page.waitForFunction(() => window.__chart.key().endsWith("|1D") && window.__chart.store.length > 0);
await page.waitForTimeout(220);
report.dailyGrid = await page.evaluate(async () => {
  const chart = window.__chart;
  chart.setViewport({ barSpacing: 10, firstBar: 0 }, true);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return chart.getTimeTicks().map((tick) => ({ index: tick.index, x: tick.x, label: tick.label, granularity: tick.granularity }));
});
if (report.dailyGrid.length < 2 || report.dailyGrid[1].index - report.dailyGrid[0].index < 9) {
  throw new Error(`Daily grid did not select a multi-day interval: ${JSON.stringify(report.dailyGrid.slice(0, 4))}`);
}
if (!report.dailyGrid.every((tick) => tick.granularity === "date" || tick.granularity === "date-year")) {
  throw new Error(`Daily grid labels have the wrong granularity: ${JSON.stringify(report.dailyGrid.slice(0, 4))}`);
}

await page.locator("#timeframe-select").selectOption("1m");
await page.waitForFunction(() => window.__chart.key().endsWith("|1m") && window.__chart.store.length > 0);
await page.waitForTimeout(220);
report.intradayGrid = await page.evaluate(async () => {
  const chart = window.__chart;
  chart.setViewport({ barSpacing: 8, firstBar: 0 }, true);
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return chart.getTimeTicks().map((tick) => ({ index: tick.index, x: tick.x, label: tick.label, granularity: tick.granularity }));
});
if (report.intradayGrid.length < 2 || report.intradayGrid[1].index - report.intradayGrid[0].index !== 15) {
  throw new Error(`Intraday grid did not select a 15-minute interval: ${JSON.stringify(report.intradayGrid.slice(0, 4))}`);
}
if (!report.intradayGrid.every((tick) => /^(?:[A-Z][a-z]{2} \d{1,2} )?\d{2}:\d{2}$/.test(tick.label ?? ""))) {
  throw new Error(`Intraday grid labels are not times: ${JSON.stringify(report.intradayGrid.slice(0, 4))}`);
}

// The selected custom interval and margin settings must survive a workspace
// reload, including a custom tick definition.
await page.evaluate(() => window.__chart.setSettings({ viewport: { resetOnSymbolChange: false } }));
await page.waitForTimeout(300);
await page.evaluate(() => window.__chart.setTimeframe("7m"));
await page.waitForFunction(() => window.__chart.key().endsWith("|7m") && window.__chart.store.length > 0);
await page.waitForTimeout(450);
await page.evaluate(() => window.__workspace.saveNow());
await page.reload({ waitUntil: "networkidle" });
await page.waitForFunction(
  () => window.__chart && window.__chart.key().endsWith("|7m") && window.__chart.store.length > 0,
  null,
  { timeout: 8000 },
);
report.timeframeReload = await page.evaluate(() => ({
  key: window.__chart.key(),
  selector: document.querySelector("#timeframe-select")?.value ?? null,
  bars: window.__chart.store.length,
  margins: window.__chart.getSettings().margins,
  resetOnSymbolChange: window.__chart.getSettings().viewport.resetOnSymbolChange,
  marginRight: window.__chart.timeScale.marginRight,
}));
if (report.timeframeReload.selector !== "7m" || !report.timeframeReload.key.endsWith("|7m")) {
  throw new Error(`Custom interval did not survive reload: ${JSON.stringify(report.timeframeReload)}`);
}
if (
  report.timeframeReload.margins.topPercent !== 30 ||
  report.timeframeReload.margins.bottomPercent !== 10 ||
  report.timeframeReload.margins.leftBars !== 8 ||
  report.timeframeReload.margins.rightBars !== 12 ||
  report.timeframeReload.resetOnSymbolChange !== false ||
  report.timeframeReload.marginRight !== 12
) {
  throw new Error(`Margin settings did not survive reload: ${JSON.stringify(report.timeframeReload)}`);
}

await page.locator("#timeframe-select").selectOption("tick:100");
await page.waitForFunction(() => window.__chart.key().endsWith("|tick:100") && window.__chart.store.length > 0);
await page.waitForTimeout(450);
await page.evaluate(() => window.__workspace.saveNow());
await page.reload({ waitUntil: "networkidle" });
await page.waitForFunction(
  () => window.__chart && window.__chart.key().endsWith("|tick:100") && window.__chart.store.length > 0,
  null,
  { timeout: 8000 },
);
report.tickReload = await page.evaluate(() => ({
  key: window.__chart.key(),
  selector: document.querySelector("#timeframe-select")?.value ?? null,
  bars: window.__chart.store.length,
}));
if (report.tickReload.selector !== "tick:100" || !report.tickReload.key.endsWith("|tick:100")) {
  throw new Error(`Custom timeframe did not survive reload: ${JSON.stringify(report.tickReload)}`);
}
await page.evaluate(() => window.__chart.setSettings({
  margins: { topPercent: 20, bottomPercent: 20, leftBars: 5, rightBars: 5 },
  viewport: { resetOnSymbolChange: true },
}));
await page.waitForTimeout(250);
await page.locator("#timeframe-select").selectOption("1D");
await page.waitForFunction(() => window.__chart.key().endsWith("|1D") && window.__chart.store.length > 0);
await page.waitForTimeout(350);
await page.evaluate(() => window.__workspace.saveNow());

report.finalErrors = consoleErrors;
console.log(JSON.stringify(report, null, 2));

// Responsive smoke: ensure the shell does not overflow horizontally and
// capture a mobile view of the same build.
for (const [name, width] of [["tablet", 768], ["mobile", 390], ["small", 320]]) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  await page.addInitScript(installStudyHelpers);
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
  if (await page.locator("#workspace-panel").isHidden()) {
    if (await page.locator("#workspace-btn").isVisible()) await page.locator("#workspace-btn").click();
    else await page.evaluate(() => window.__workspace.setPanelOpen(true));
  }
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
    const chromeInside = cells.every((cell) => {
      const cellRect = cell.getBoundingClientRect();
      const legend = cell.querySelector("[data-cell-legend]");
      const toolbar = cell.querySelector("[data-cell-toolbar]");
      if (!legend || !toolbar) return false;
      const legendRect = legend.getBoundingClientRect();
      const toolbarRect = toolbar.getBoundingClientRect();
      return legendRect.left >= cellRect.left - 0.5 && legendRect.right <= cellRect.right + 0.5
        && legendRect.top >= cellRect.top - 0.5 && legendRect.bottom <= cellRect.bottom + 0.5
        && toolbarRect.left >= cellRect.left - 0.5 && toolbarRect.right <= cellRect.right + 0.5
        && toolbarRect.top >= cellRect.top - 0.5 && toolbarRect.bottom <= cellRect.bottom + 0.5;
    });
    const legends = [...document.querySelectorAll("[data-cell-legend]")];
    const statusLineRows = legends.map((legend) => {
      const valuesRect = legend.querySelector(".chart-legend__values")?.getBoundingClientRect();
      const cell = legend.closest(".chart-cell");
      const chart = cell ? window.__workspace.getChart(cell.dataset.cellId) : null;
      const hostRect = cell?.querySelector(".chart-host")?.getBoundingClientRect();
      const legendRect = legend.getBoundingClientRect();
      return {
        hasDayRow: !!legend.querySelector(".chart-legend__day, #lg-lastday"),
        clearPriceAxis: !!chart && !!hostRect && legendRect.right <= hostRect.right - chart.layout.priceAxisW - 2,
      };
    });
    return {
      scrollWidth: document.documentElement.scrollWidth,
      viewportWidth: innerWidth,
      gridScrollWidth: grid?.scrollWidth ?? 0,
      gridClientWidth: grid?.clientWidth ?? 0,
      gridGap: grid ? getComputedStyle(grid).gap : null,
      gridPadding: grid ? getComputedStyle(grid).padding : null,
      splitters: document.querySelectorAll(".workspace-splitter").length,
      splittersHidden: !!document.querySelector(".workspace-splitters")?.hidden,
      cells: cells.length,
      legends: legends.length,
      toolbars: document.querySelectorAll("[data-cell-toolbar]").length,
      chromeInside,
      legendFontSizes: legends.map((legend) => Number.parseFloat(getComputedStyle(legend).fontSize)),
      legendLineHeights: legends.map((legend) => Number.parseFloat(getComputedStyle(legend).lineHeight)),
      legendOverflowFree: legends.every((legend) => legend.scrollWidth <= legend.clientWidth + 1),
      statusLineRows,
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
  if (workspaceLayout.gridGap !== "0px" || workspaceLayout.gridPadding !== "0px") {
    throw new Error(`${name} workspace grid is not flush: gap=${workspaceLayout.gridGap} padding=${workspaceLayout.gridPadding}`);
  }
  if (width <= 720 && (!workspaceLayout.splittersHidden || workspaceLayout.splitters !== 0)) {
    throw new Error(`${name} should hide splitters in the single-column layout.`);
  }
  if (width > 720 && (workspaceLayout.splittersHidden || workspaceLayout.splitters !== 2)) {
    throw new Error(`${name} should expose both 2x2 splitters.`);
  }
  if (workspaceLayout.legends !== 4 || workspaceLayout.toolbars !== 4 || !workspaceLayout.chromeInside) {
    throw new Error(`${name} per-cell legend/toolbar escaped its chart cell.`);
  }
  if (
    workspaceLayout.legendFontSizes.some((size) => size < 10) ||
    workspaceLayout.legendLineHeights.some((height, index) => height <= workspaceLayout.legendFontSizes[index]) ||
    !workspaceLayout.legendOverflowFree ||
    workspaceLayout.statusLineRows.some((row) => row.hasDayRow || !row.clearPriceAxis)
  ) {
    throw new Error(`${name} status-line typography or overflow is wrong: ${JSON.stringify(workspaceLayout)}`);
  }
  await page.screenshot({ path: path.join(root, `dist/shot-${name}.png`), fullPage: false });
  console.log(JSON.stringify({ [name]: { layout, workspaceLayout, errors } }, null, 2));
  await page.close();
}

// Package workspace demo: @terminal/charts/workspace owns chrome, cells,
// docks, keymap, replay, theme propagation, and persistence.
const workspacePage = await browser.newPage({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 });
const workspaceErrors = [];
workspacePage.on("console", (message) => {
  if (message.type() === "error") workspaceErrors.push(message.text());
});
workspacePage.on("pageerror", (error) => workspaceErrors.push(error.stack ?? error.message));
await workspacePage.goto(workspaceUrl, { waitUntil: "networkidle" });
await workspacePage.evaluate(() => localStorage.clear());
await workspacePage.reload({ waitUntil: "networkidle" });
await workspacePage.waitForFunction(() => window.__workspaceDemo?.workspace.ready === true);
const packageWorkspace = await workspacePage.evaluate(() => ({
  cells: window.__workspaceDemo.workspace.cells().length,
  charts: window.__workspaceDemo.workspace.cells().filter((cell) => !!cell.chart).length,
  headers: document.querySelectorAll("[data-atlas-workspace-header]").length,
  layout: window.__workspaceDemo.workspace.getLayout(),
  theme: window.__workspaceDemo.workspace.getTheme(),
}));
if (packageWorkspace.headers !== 1 || packageWorkspace.cells !== 4 || packageWorkspace.charts !== 4 ||
    packageWorkspace.layout.rows !== 2 || packageWorkspace.layout.cols !== 2 || packageWorkspace.theme !== "dark") {
  throw new Error(`Package workspace demo did not initialize correctly: ${JSON.stringify(packageWorkspace)}`);
}
const packageContributions = await workspacePage.evaluate(() => ({
  dockRail: document.querySelectorAll('[data-atlas-dock-panel="demo.session"]').length,
  widgetAction: document.querySelectorAll('[data-atlas-widget-action="demo.toast"]').length,
}));
if (packageContributions.dockRail !== 1 || packageContributions.widgetAction !== 1) {
  throw new Error(`Package workspace contributions did not project: ${JSON.stringify(packageContributions)}`);
}
await workspacePage.evaluate(() => window.__workspaceDemo.workspace.docks.open("demo.session"));
await workspacePage.waitForTimeout(80);
if (await workspacePage.locator('[data-atlas-dock-host="demo.session"]').count() !== 1) {
  throw new Error("Package workspace dock panel did not mount.");
}
await workspacePage.locator('[data-package-action="theme"]').click();
await workspacePage.waitForTimeout(80);
const packageTheme = await workspacePage.evaluate(() => window.__workspaceDemo.workspace.getTheme());
if (packageTheme !== "light") throw new Error("Package workspace theme control did not propagate.");
await workspacePage.locator('[data-package-action="workspaces"]').click();
await workspacePage.waitForTimeout(80);
if (await workspacePage.locator("[data-atlas-workspace-picker]").count() !== 1) {
  throw new Error("Package workspace picker did not open.");
}
await workspacePage.keyboard.press("Escape");
await workspacePage.locator('[data-package-action="shortcuts"]').click();
await workspacePage.waitForTimeout(80);
if (await workspacePage.locator("[data-atlas-shortcuts-panel]").count() !== 1) {
  throw new Error("Package workspace shortcuts panel did not open.");
}
await workspacePage.keyboard.press("Escape");
await workspacePage.locator('[data-package-action="replay"]').click();
await workspacePage.waitForTimeout(120);
const packageReplay = await workspacePage.evaluate(() => window.__workspaceDemo.workspace.replay.state().active);
if (!packageReplay) throw new Error("Package workspace replay did not start.");
await workspacePage.locator('[data-package-action="replay"]').click();
await workspacePage.waitForTimeout(80);
const packageReplayStopped = await workspacePage.evaluate(() => window.__workspaceDemo.workspace.replay.state().active);
if (packageReplayStopped) throw new Error("Package workspace replay did not stop.");
const packageState = await workspacePage.evaluate(() => JSON.stringify(window.__workspaceDemo.workspace.getState()));
if (/"theme"|"replay"/.test(packageState)) throw new Error("Package workspace state leaked theme or replay.");
if (workspaceErrors.length) throw new Error(`Package workspace console errors: ${JSON.stringify(workspaceErrors)}`);
console.log(JSON.stringify({ packageWorkspace: { ...packageWorkspace, theme: packageTheme, replayStarted: packageReplay, replayStopped: packageReplayStopped } }, null, 2));
await workspacePage.evaluate(() => window.__workspaceDemo.destroy());
await workspacePage.close();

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
