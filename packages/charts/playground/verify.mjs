import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("./", import.meta.url));
const htmlPath = `${root}dist/index.html`;
if (!existsSync(htmlPath)) {
  throw new Error("playground/dist/index.html is missing. Run `pnpm --filter @terminal/charts playground:build` first.");
}
const executablePath = [process.env.CHROMIUM_PATH, chromium.executablePath()].find(
  (candidate) => candidate && existsSync(candidate),
);
if (!executablePath) {
  throw new Error(
    "No Chromium executable found. Run `pnpm --filter @terminal/charts-demo exec playwright-core install chromium` or set CHROMIUM_PATH.",
  );
}

const browser = await chromium.launch({ executablePath, headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.stack ?? error.message));

  await page.goto(`${pathToFileURL(htmlPath).href}?static`, { waitUntil: "networkidle" });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__workspacePlayground?.workspace.ready === true);

  const initial = await page.evaluate(() => {
    const workspace = window.__workspacePlayground.workspace;
    return {
      feedMode: window.__workspacePlayground.feedMode,
      feedStatus: document.querySelector("[data-playground-feed-mode]")?.textContent ?? "",
      symbols: workspace.getState().cells.map((cell) => cell.symbol),
      cells: workspace.cells().length,
      charts: workspace.cells().filter((cell) => !!cell.chart).length,
      headers: document.querySelectorAll("[data-atlas-workspace-header]").length,
      layout: workspace.getLayout(),
      theme: workspace.getTheme(),
      dockRails: document.querySelectorAll('[data-atlas-dock-panel="playground.session"]').length,
      widgetActions: document.querySelectorAll('[data-atlas-widget-action="playground.ping"]').length,
      headerThemeControls: document.querySelectorAll('[data-atlas-workspace-header] [data-playground-action="theme"]').length,
    };
  });
  assert.equal(initial.feedMode, "sim", "static verification must use MockFeed");
  assert.ok(initial.feedStatus.startsWith("SIM · MockFeed"), "expected SIM feed status");
  assert.deepEqual(initial.symbols, ["BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT"]);
  assert.equal(initial.headers, 1, "expected exactly one shared header");
  assert.equal(initial.cells, 4, "expected four workspace cells");
  assert.equal(initial.charts, 4, "expected four mounted charts");
  assert.deepEqual(initial.layout, { rows: 2, cols: 2 });
  assert.equal(initial.theme, "dark");
  assert.equal(initial.dockRails, 1, "expected the registered right dock panel");
  assert.equal(initial.widgetActions, 1, "expected the registered widget action");
  assert.equal(initial.headerThemeControls, 0, "theme control must stay outside the workspace header");

  await page.locator('[data-atlas-dock-panel="playground.session"]').click();
  await page.waitForSelector('[data-atlas-dock-host="playground.session"]');
  assert.equal(await page.locator('[data-atlas-dock-host="playground.session"]').count(), 1);

  await page.locator('[data-atlas-widget-action="playground.ping"]').click();
  await page.waitForSelector("[data-atlas-workspace-toast]");

  await page.locator('[data-playground-action="theme"]').click();
  await page.waitForFunction(() => window.__workspacePlayground.workspace.getTheme() === "light");
  assert.equal(
    await page.locator("[data-atlas-workspace-header]").getAttribute("data-atlas-theme"),
    "light",
  );

  await page.locator('[data-playground-action="picker"]').click();
  await page.waitForSelector("[data-atlas-workspace-picker]");
  await page.keyboard.press("Escape");
  await page.waitForSelector("[data-atlas-workspace-picker]", { state: "detached" });

  await page.locator('[data-playground-action="shortcuts"]').click();
  await page.waitForSelector("[data-atlas-shortcuts-panel]");
  await page.keyboard.press("Escape");
  await page.waitForSelector("[data-atlas-shortcuts-panel]", { state: "detached" });

  await page.locator('[data-playground-action="replay"]').click();
  await page.waitForFunction(() => window.__workspacePlayground.workspace.replay.state().active === true);
  await page.locator('[data-playground-action="replay"]').click();
  await page.waitForFunction(() => window.__workspacePlayground.workspace.replay.state().active === false);

  await page.locator('[data-playground-action="layout"]').click();
  await page.waitForFunction(() => {
    const layout = window.__workspacePlayground.workspace.getLayout();
    return layout.rows === 1 && layout.cols === 1;
  });
  const afterLayout = await page.evaluate(() => {
    const workspace = window.__workspacePlayground.workspace;
    return {
      layout: workspace.getLayout(),
      mounted: workspace.cells().filter((cell) => !!cell.chart).length,
    };
  });
  assert.deepEqual(afterLayout.layout, { rows: 1, cols: 1 });
  assert.equal(afterLayout.mounted, 1, "layout cycle should mount a single live cell");

  const state = await page.evaluate(() => JSON.stringify(window.__workspacePlayground.workspace.getState()));
  assert.ok(!/"theme"/.test(state), "theme must not enter workspace state");
  assert.ok(!/"replay"/.test(state), "replay must not enter workspace state");
  assert.deepEqual(errors, [], `playground console errors: ${JSON.stringify(errors)}`);

  const result = await page.evaluate(() => ({
    cells: window.__workspacePlayground.workspace.cells().length,
    layout: window.__workspacePlayground.workspace.getLayout(),
    theme: window.__workspacePlayground.workspace.getTheme(),
    replayActive: window.__workspacePlayground.workspace.replay.state().active,
    persistent: (() => {
      try {
        return localStorage.getItem("atlas.workspace.index.v1") != null;
      } catch {
        return false;
      }
    })(),
  }));
  await page.evaluate(() => window.__workspacePlayground.destroy());
  console.log(JSON.stringify({ playground: { initial, final: result } }, null, 2));
} finally {
  await browser.close();
}
