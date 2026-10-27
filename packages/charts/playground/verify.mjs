import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("./", import.meta.url));
const htmlPath = path.join(root, "dist/index.html");
const screenshotDir = path.join(root, "screenshots");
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
await mkdir(screenshotDir, { recursive: true });

const EXPECTED = {
  dark: {
    bg: "#080c10",
    panel: "#10161c",
    text: "#e5ebee",
    accent: "#d7a45f",
    line: "#24303a",
    focus: "#7fb4ff",
  },
  light: {
    bg: "#ece8de",
    panel: "#f8f5ed",
    text: "#20272c",
    accent: "#a56a25",
    line: "#d8d1c3",
    focus: "#2f6eb5",
  },
};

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
      feedStatus: document.querySelector("[data-playground-feed-status]")?.textContent ?? "",
      workspaceStatus: document.querySelector("[data-playground-status]")?.textContent ?? "",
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
  assert.equal(initial.feedStatus, "SIM · MockFeed");
  assert.match(initial.workspaceStatus, /4 cells/);
  assert.doesNotMatch(initial.workspaceStatus, /loading|starting/i);
  assert.deepEqual(initial.symbols, ["BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT"]);
  assert.equal(initial.headers, 1, "expected exactly one shared header");
  assert.equal(initial.cells, 4, "expected four workspace cells");
  assert.equal(initial.charts, 4, "expected four mounted charts");
  assert.deepEqual(initial.layout, { rows: 2, cols: 2 });
  assert.equal(initial.theme, "dark");
  assert.equal(initial.dockRails, 1, "expected the registered right dock panel");
  assert.equal(initial.widgetActions, 1, "expected the registered widget action");
  assert.equal(initial.headerThemeControls, 0, "theme control must stay outside the workspace header");

  async function topbarFit(width) {
    await page.setViewportSize({ width, height: 960 });
    await page.waitForTimeout(120);
    return page.evaluate(() => {
      const bar = document.querySelector(".playground__topbar");
      return {
        scrollWidth: bar?.scrollWidth ?? 0,
        clientWidth: bar?.clientWidth ?? 0,
        rootScrollWidth: document.documentElement.scrollWidth,
        rootClientWidth: document.documentElement.clientWidth,
      };
    });
  }

  const wideFit = await topbarFit(1440);
  assert.ok(wideFit.scrollWidth <= wideFit.clientWidth + 1, `topbar overflow at 1440: ${JSON.stringify(wideFit)}`);
  assert.ok(wideFit.rootScrollWidth <= wideFit.rootClientWidth + 1);

  await page.locator('[data-atlas-dock-panel="playground.session"]').click();
  await page.waitForSelector('[data-atlas-dock-host="playground.session"]');
  assert.equal(await page.locator('[data-atlas-dock-host="playground.session"]').count(), 1);

  async function visualState() {
    return page.evaluate(() => {
      const shell = document.querySelector(".playground");
      const topbar = document.querySelector(".playground__topbar");
      const header = document.querySelector("[data-atlas-workspace-header]");
      const dock = document.querySelector('[data-atlas-dock-host="playground.session"]');
      const feed = document.querySelector(".playground__feed");
      if (!shell || !topbar || !header || !feed) throw new Error("Playground visual surfaces are missing.");
      const style = (element) => getComputedStyle(element);
      const token = (name) => style(shell).getPropertyValue(name).trim();
      const resolve = (value) => {
        const probe = document.createElement("div");
        probe.style.background = value;
        document.body.appendChild(probe);
        const color = style(probe).backgroundColor;
        probe.remove();
        return color;
      };
      const tokens = {
        bg: token("--bg"),
        panel: token("--panel"),
        text: token("--text"),
        accent: token("--accent"),
        line: token("--line"),
        focus: token("--focus"),
      };
      const radii = (rootElement) =>
        [...rootElement.querySelectorAll("button")].map((button) =>
          Number.parseFloat(style(button).borderTopLeftRadius),
        );
      return {
        theme: shell.dataset.theme,
        htmlTheme: document.documentElement.dataset.theme,
        tokens,
        colors: {
          shell: style(shell).backgroundColor,
          shellText: style(shell).color,
          topbar: style(topbar).backgroundColor,
          header: style(header).backgroundColor,
          dock: dock ? style(dock).backgroundColor : null,
          feed: style(feed).backgroundColor,
        },
        resolved: {
          bg: resolve(tokens.bg),
          panel: resolve(tokens.panel),
          text: resolve(tokens.text),
        },
        font: style(shell).fontFamily,
        headerFont: style(header).fontFamily,
        topbarHeight: Number.parseFloat(style(topbar).height),
        radii: {
          shell: radii(topbar),
          header: radii(header),
          feed: Number.parseFloat(style(feed).borderTopLeftRadius),
        },
      };
    });
  }

  const darkVisual = await visualState();
  assert.equal(darkVisual.theme, "dark");
  assert.equal(darkVisual.htmlTheme, "dark");
  assert.deepEqual(darkVisual.tokens, EXPECTED.dark);
  assert.equal(darkVisual.colors.shell, darkVisual.resolved.bg);
  assert.equal(darkVisual.colors.shellText, darkVisual.resolved.text);
  assert.equal(darkVisual.colors.topbar, darkVisual.resolved.panel);
  assert.equal(darkVisual.colors.header, darkVisual.resolved.panel);
  assert.equal(darkVisual.colors.dock, darkVisual.resolved.panel);
  assert.ok(darkVisual.font.includes("Avenir Next"));
  assert.equal(darkVisual.headerFont, darkVisual.font);
  assert.ok(darkVisual.topbarHeight >= 52 && darkVisual.topbarHeight <= 56);
  for (const radius of [...darkVisual.radii.shell, ...darkVisual.radii.header, darkVisual.radii.feed]) {
    assert.ok(radius <= 2, `expected shell/workspace control radius <= 2px, got ${radius}`);
  }
  const darkScreenshot = path.join(screenshotDir, "playground-dark-1440x960.png");
  await page.screenshot({ path: darkScreenshot, animations: "disabled" });

  await page.locator('[data-playground-action="theme"]').click();
  await page.waitForFunction(() => window.__workspacePlayground.workspace.getTheme() === "light");
  assert.equal(await page.locator("[data-atlas-workspace-header]").getAttribute("data-atlas-theme"), "light");
  const lightVisual = await visualState();
  assert.equal(lightVisual.theme, "light");
  assert.equal(lightVisual.htmlTheme, "light");
  assert.deepEqual(lightVisual.tokens, EXPECTED.light);
  assert.equal(lightVisual.colors.shell, lightVisual.resolved.bg);
  assert.equal(lightVisual.colors.shellText, lightVisual.resolved.text);
  assert.equal(lightVisual.colors.topbar, lightVisual.resolved.panel);
  assert.equal(lightVisual.colors.header, lightVisual.resolved.panel);
  assert.equal(lightVisual.colors.dock, lightVisual.resolved.panel);
  for (const radius of [...lightVisual.radii.shell, ...lightVisual.radii.header, lightVisual.radii.feed]) {
    assert.ok(radius <= 2, `expected shell/workspace control radius <= 2px, got ${radius}`);
  }
  const lightScreenshot = path.join(screenshotDir, "playground-light-1440x960.png");
  await page.screenshot({ path: lightScreenshot, animations: "disabled" });

  await page.locator('[data-atlas-widget-action="playground.ping"]').click();
  await page.waitForSelector("[data-atlas-workspace-toast]");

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

  const narrowFit = await topbarFit(1024);
  assert.ok(narrowFit.scrollWidth <= narrowFit.clientWidth + 1, `topbar overflow at 1024: ${JSON.stringify(narrowFit)}`);
  assert.ok(narrowFit.rootScrollWidth <= narrowFit.rootClientWidth + 1);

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
  console.log(JSON.stringify({
    playground: {
      initial,
      visual: { dark: darkVisual.tokens, light: lightVisual.tokens },
      fits: { wide: wideFit, narrow: narrowFit },
      screenshots: { dark: darkScreenshot, light: lightScreenshot },
      final: result,
    },
  }, null, 2));
} finally {
  await browser.close();
}
