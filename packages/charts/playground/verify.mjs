import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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
const styleSource = readFileSync(path.join(root, "styles.css"), "utf8");
const mainSource = readFileSync(path.join(root, "main.js"), "utf8");
const componentCss = styleSource
  .replace(/:root\s*\{[\s\S]*?\n\}/, "")
  .replace(/:root\[data-theme="light"\][\s\S]*?\n\}/, "");
assert.doesNotMatch(
  componentCss,
  /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i,
  "raw colors must stay inside the dark/light token blocks",
);
assert.doesNotMatch(
  styleSource,
  /--atlas-[a-z-]+\s*:/i,
  "playground CSS must not declare or override --atlas-* tokens",
);
assert.doesNotMatch(
  mainSource,
  /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i,
  "playground JavaScript must not hardcode colors",
);
assert.doesNotMatch(
  mainSource,
  /\.style\.(?:background|background-color|color|border-color|fill|stroke)\b/i,
  "playground JavaScript must not set inline colors",
);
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
    accentText: "#181006",
    line: "#24303a",
    chartBg: "#0c1116",
    panel2: "#161f27",
    muted: "#8998a3",
    faint: "#5c6c77",
    borderSoft: "#1a242c",
    up: "#52c7a4",
    focus: "#7fb4ff",
  },
  light: {
    bg: "#ece8de",
    panel: "#f8f5ed",
    text: "#20272c",
    accent: "#a56a25",
    accentText: "#fff9ee",
    line: "#d8d1c3",
    chartBg: "#f7f4ec",
    panel2: "#ffffff",
    muted: "#68747b",
    faint: "#988f7f",
    borderSoft: "#e6dfd2",
    up: "#177f63",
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
      chartThemes: workspace.cells().map((cell) => cell.chart?.themeName ?? null),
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
  assert.deepEqual(initial.chartThemes, ["dark", "dark", "dark", "dark"]);
  assert.deepEqual(initial.layout, { rows: 2, cols: 2 });
  assert.equal(initial.theme, "dark");
  assert.equal(initial.dockRails, 1, "expected the registered right dock panel");
  assert.equal(initial.widgetActions, 1, "expected the registered widget action");
  assert.equal(initial.headerThemeControls, 0, "theme control must stay outside the workspace header");

  async function chromeFit(width) {
    await page.setViewportSize({ width, height: 960 });
    await page.waitForTimeout(120);
    return page.evaluate(() => {
      const bar = document.querySelector(".playground__topbar");
      const header = document.querySelector("[data-atlas-workspace-header]");
      const stage = document.querySelector(".playground__stage");
      const topbarRect = bar?.getBoundingClientRect();
      const headerRect = header?.getBoundingClientRect();
      const stageRect = stage?.getBoundingClientRect();
      return {
        scrollWidth: bar?.scrollWidth ?? 0,
        clientWidth: bar?.clientWidth ?? 0,
        headerScrollWidth: header?.scrollWidth ?? 0,
        headerClientWidth: header?.clientWidth ?? 0,
        rootScrollWidth: document.documentElement.scrollWidth,
        rootClientWidth: document.documentElement.clientWidth,
        stagePaddingTop: stage ? Number.parseFloat(getComputedStyle(stage).paddingTop) : 0,
        topbarToHeaderGap:
          topbarRect && headerRect ? Math.round(headerRect.top - topbarRect.bottom) : null,
        stageTop: stageRect?.top ?? null,
        headerTop: headerRect?.top ?? null,
      };
    });
  }

  const wideFit = await chromeFit(1440);
  assert.ok(wideFit.scrollWidth <= wideFit.clientWidth + 1, `topbar overflow at 1440: ${JSON.stringify(wideFit)}`);
  assert.ok(wideFit.headerScrollWidth <= wideFit.headerClientWidth + 1, `workspace header overflow at 1440: ${JSON.stringify(wideFit)}`);
  assert.ok(wideFit.rootScrollWidth <= wideFit.rootClientWidth + 1);
  assert.equal(wideFit.stagePaddingTop, 0, "workspace stage must not add a stacked-app gutter");
  assert.equal(wideFit.topbarToHeaderGap, 0, "workspace header must sit directly under the shell topbar");

  await page.locator('[data-atlas-dock-panel="playground.session"]').click();
  await page.waitForSelector('[data-atlas-dock-host="playground.session"]');
  assert.equal(await page.locator('[data-atlas-dock-host="playground.session"]').count(), 1);
  const session = await page.evaluate(() => {
    const panel = document.querySelector("[data-playground-session]");
    return {
      text: panel?.textContent ?? "",
      cell: panel?.querySelector("[data-playground-session-cell]")?.textContent ?? "",
      symbol: panel?.querySelector("[data-playground-session-symbol]")?.textContent ?? "",
      meta: panel?.querySelector("[data-playground-session-meta]")?.textContent ?? "",
      feed: panel?.querySelector("[data-playground-session-feed]")?.textContent ?? "",
      layout: panel?.querySelector("[data-playground-session-layout]")?.textContent ?? "",
      replay: panel?.querySelector("[data-playground-session-replay]")?.textContent ?? "",
      workspace: panel?.querySelector("[data-playground-session-workspace]")?.textContent ?? "",
      cells: panel?.querySelector("[data-playground-session-cells]")?.textContent ?? "",
      roster: panel?.querySelectorAll("[data-playground-session-roster-cell]").length ?? 0,
      activeRoster: panel?.querySelector('[data-playground-session-roster-cell][data-active="true"] .playground-session__roster-symbol')?.textContent ?? "",
      hint: panel?.querySelector("kbd")?.textContent ?? "",
    };
  });
  assert.match(session.cell, /cell-\d+/, "dock must show the active cell");
  assert.match(session.symbol, /BTCUSDT/, "dock must show the active instrument");
  assert.match(session.meta, /1h candles/i, "dock must show timeframe and chart type");
  assert.equal(session.feed, "SIM · MockFeed", "dock must show the feed mode");
  assert.equal(session.layout, "2 × 2", "dock must show the active layout");
  assert.equal(session.replay, "Off", "dock must show replay state");
  assert.equal(session.workspace, "Workspace 1", "dock must show the active workspace");
  assert.equal(session.cells, "4", "dock must show the cell count");
  assert.equal(session.roster, 4, "dock must list every workspace cell");
  assert.equal(session.activeRoster, "BTCUSDT", "dock roster must mark the active cell");
  assert.equal(session.hint, "?", "dock must expose the shortcuts hint");
  assert.match(session.text, /Keyboard shortcuts/);

  async function visualState() {
    return page.evaluate(() => {
      const shell = document.querySelector(".playground");
      const topbar = document.querySelector(".playground__topbar");
      const header = document.querySelector("[data-atlas-workspace-header]");
      const dock = document.querySelector('[data-atlas-dock-host="playground.session"]');
      const feed = document.querySelector(".playground__feed");
      const workspaceRoot = document.querySelector("[data-atlas-workspace]");
      const cell = document.querySelector("[data-atlas-workspace-cell]");
      const ribbon = document.querySelector("[data-atlas-cell-ribbon]");
      const statusbar = document.querySelector(".playground__statusbar");
      if (!shell || !topbar || !header || !feed || !workspaceRoot || !cell || !ribbon || !statusbar) {
        throw new Error("Playground visual surfaces are missing.");
      }
      const style = (element) => getComputedStyle(element);
      const token = (name) => style(shell).getPropertyValue(name).trim();
      const atlasToken = (name) => style(workspaceRoot).getPropertyValue(name).trim();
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
        panel2: token("--panel-2"),
        chartBg: token("--chart-bg"),
        text: token("--text"),
        accent: token("--accent"),
        line: token("--line"),
        focus: token("--focus"),
      };
      const atlas = {
        surface: atlasToken("--atlas-surface"),
        text: atlasToken("--atlas-text"),
        border: atlasToken("--atlas-border"),
        header: atlasToken("--atlas-header-background"),
        panel: atlasToken("--atlas-panel-background"),
        cell: atlasToken("--atlas-cell-background"),
        cellRibbon: atlasToken("--atlas-cell-ribbon"),
        dock: atlasToken("--atlas-dock-background"),
        accent: atlasToken("--atlas-accent"),
        accentText: atlasToken("--atlas-accent-text"),
        muted: atlasToken("--atlas-muted"),
        faint: atlasToken("--atlas-faint"),
        borderSoft: atlasToken("--atlas-border-soft"),
        up: atlasToken("--atlas-up"),
        scrim: atlasToken("--atlas-scrim"),
      };
      const workspace = window.__workspacePlayground.workspace;
      const radii = (rootElement) =>
        [...rootElement.querySelectorAll("button, select, input")].map((control) =>
          Number.parseFloat(style(control).borderTopLeftRadius),
        );
      return {
        theme: shell.dataset.theme,
        htmlTheme: document.documentElement.dataset.theme,
        tokens,
        atlas,
        colors: {
          shell: style(shell).backgroundColor,
          shellText: style(shell).color,
          topbar: style(topbar).backgroundColor,
          header: style(header).backgroundColor,
          dock: dock ? style(dock).backgroundColor : null,
          feed: style(feed).backgroundColor,
          cell: style(cell).backgroundColor,
          ribbon: style(ribbon).color,
          ribbonBackground: style(ribbon).backgroundColor,
          statusbar: style(statusbar).backgroundColor,
        },
        charts: workspace.cells().map((workspaceCell) =>
          workspaceCell.chart
            ? {
                theme: workspaceCell.chart.themeName,
                bg: workspaceCell.chart.theme.bg,
                accent: workspaceCell.chart.theme.accent,
              }
            : null,
        ),
        resolved: {
          bg: resolve(tokens.bg),
          panel: resolve(tokens.panel),
          text: resolve(tokens.text),
          accent: resolve(tokens.accent),
          accentText: resolve(atlasToken("--atlas-accent-text")),
          chartBg: resolve(tokens.chartBg),
        },
        font: style(shell).fontFamily,
        headerFont: style(header).fontFamily,
        topbarHeight: Number.parseFloat(style(topbar).height),
        headerHeight: Number.parseFloat(style(header).height),
        radii: {
          shell: radii(topbar),
          header: radii(header),
          dock: dock ? [Number.parseFloat(style(dock).borderTopLeftRadius), ...radii(dock)] : [],
          feed: Number.parseFloat(style(feed).borderTopLeftRadius),
        },
      };
    });
  }

  function assertVisual(visual, expected, label) {
    assert.equal(visual.theme, label);
    assert.equal(visual.htmlTheme, label);
    assert.deepEqual(visual.tokens, {
      bg: expected.bg,
      panel: expected.panel,
      panel2: expected.panel2,
      chartBg: expected.chartBg,
      text: expected.text,
      accent: expected.accent,
      line: expected.line,
      focus: expected.focus,
    });
    assert.equal(visual.atlas.surface, expected.panel);
    assert.equal(visual.atlas.panel, expected.panel);
    assert.equal(visual.atlas.header, expected.panel);
    assert.equal(visual.atlas.dock, expected.panel);
    assert.equal(visual.atlas.text, expected.text);
    assert.equal(visual.atlas.border, expected.line);
    assert.equal(visual.atlas.cell, expected.chartBg);
    assert.equal(visual.atlas.cellRibbon, expected.accent);
    assert.equal(visual.atlas.accent, expected.accent);
    assert.equal(visual.atlas.accentText, expected.accentText);
    assert.equal(visual.atlas.muted, expected.muted);
    assert.equal(visual.atlas.faint, expected.faint);
    assert.equal(visual.atlas.borderSoft, expected.borderSoft);
    assert.equal(visual.atlas.up, expected.up);
    assert.ok(visual.atlas.scrim, "workspace must expose a scrim token");
    assert.equal(visual.colors.shell, visual.resolved.bg);
    assert.equal(visual.colors.shellText, visual.resolved.text);
    assert.equal(visual.colors.topbar, visual.resolved.panel);
    assert.equal(visual.colors.header, visual.resolved.panel);
    assert.equal(visual.colors.dock, visual.resolved.panel);
    assert.equal(visual.colors.statusbar, visual.resolved.panel);
    assert.equal(visual.colors.cell, visual.resolved.chartBg);
    assert.equal(visual.colors.ribbon, visual.resolved.accentText);
    assert.equal(visual.colors.ribbonBackground, visual.resolved.accent);
    assert.equal(visual.charts.length, 4);
    for (const chart of visual.charts) {
      assert.equal(chart?.theme, label, "chart canvas theme must follow workspace theme");
      assert.equal(chart?.bg.toLowerCase(), expected.chartBg);
      assert.equal(chart?.accent.toLowerCase(), expected.accent);
    }
    assert.ok(visual.font.includes("Avenir Next"));
    assert.equal(visual.headerFont, visual.font);
    assert.ok(visual.topbarHeight >= 52 && visual.topbarHeight <= 56);
    assert.ok(visual.headerHeight >= 42 && visual.headerHeight <= 46);
    for (const radius of [
      ...visual.radii.shell,
      ...visual.radii.header,
      ...visual.radii.dock,
      visual.radii.feed,
    ]) {
      assert.ok(radius <= 2, `expected shell/workspace control radius <= 2px, got ${radius}`);
    }
  }

  const darkVisual = await visualState();
  assertVisual(darkVisual, EXPECTED.dark, "dark");
  const darkScreenshot = path.join(screenshotDir, "playground-dark-1440x960.png");
  await page.screenshot({ path: darkScreenshot, animations: "disabled" });

  async function overlaySurfaces() {
    const surfaces = {};
    await page.locator('[data-playground-action="picker"]').click();
    await page.waitForSelector("[data-atlas-workspace-picker]");
    surfaces.picker = await page.evaluate(() => {
      const panel = document.querySelector("[data-atlas-picker-panel]");
      const backdrop = document.querySelector("[data-atlas-picker-backdrop]");
      const style = (element) => getComputedStyle(element);
      return {
        panel: panel ? style(panel).backgroundColor : null,
        text: panel ? style(panel).color : null,
        radius: panel ? Number.parseFloat(style(panel).borderTopLeftRadius) : null,
        backdrop: backdrop ? style(backdrop).backgroundColor : null,
      };
    });
    await page.keyboard.press("Escape");
    await page.waitForSelector("[data-atlas-workspace-picker]", { state: "detached" });

    await page.locator('[data-playground-action="shortcuts"]').click();
    await page.waitForSelector("[data-atlas-shortcuts-panel]");
    surfaces.shortcuts = await page.evaluate(() => {
      const panel = document.querySelector("[data-atlas-shortcuts-panel-body]");
      const scrim = document.querySelector("[data-atlas-shortcuts-panel]");
      const style = (element) => getComputedStyle(element);
      return {
        panel: panel ? style(panel).backgroundColor : null,
        radius: panel ? Number.parseFloat(style(panel).borderTopLeftRadius) : null,
        scrim: scrim ? style(scrim).backgroundColor : null,
        empty: Boolean(document.querySelector("[data-atlas-shortcuts-empty]")),
      };
    });
    await page.keyboard.press("Escape");
    await page.waitForSelector("[data-atlas-shortcuts-panel]", { state: "detached" });

    const symbolTrigger = page.locator('[data-atlas-header-action="symbol-trigger"]');
    await symbolTrigger.click();
    await page.waitForSelector('[data-atlas-header-popover="symbol"]', { state: "visible" });
    surfaces.headerPopover = await page.evaluate(() => {
      const panel = document.querySelector('[data-atlas-header-popover="symbol"]');
      return panel
        ? {
            panel: getComputedStyle(panel).backgroundColor,
            radius: Number.parseFloat(getComputedStyle(panel).borderTopLeftRadius),
          }
        : null;
    });
    await symbolTrigger.click();
    await page.waitForSelector('[data-atlas-header-popover="symbol"]', { state: "hidden" });

    await page.locator('[data-atlas-widget-action="playground.ping"]').click();
    await page.waitForSelector("[data-atlas-workspace-toast]");
    surfaces.toast = await page.evaluate(() => {
      const toast = document.querySelector("[data-atlas-workspace-toast]");
      return toast
        ? {
            panel: getComputedStyle(toast).backgroundColor,
            radius: Number.parseFloat(getComputedStyle(toast).borderTopLeftRadius),
          }
        : null;
    });
    await page.waitForSelector("[data-atlas-workspace-toast]", { state: "detached", timeout: 5000 });
    return surfaces;
  }

  function assertOverlaySurfaces(surfaces, visual) {
    assert.equal(surfaces.picker?.panel, visual.resolved.panel, "picker must use the workspace panel color");
    assert.equal(surfaces.picker?.text, visual.resolved.text, "picker must use the workspace text color");
    assert.ok(surfaces.picker?.backdrop, "picker must render a scrim");
    assert.equal(surfaces.shortcuts?.panel, visual.resolved.panel, "shortcuts must use the workspace panel color");
    assert.ok(surfaces.shortcuts?.scrim, "shortcuts must render a scrim");
    assert.equal(surfaces.shortcuts?.empty, true, "shortcuts panel must show its empty state");
    assert.equal(surfaces.headerPopover?.panel, visual.resolved.panel, "header popover must use the workspace panel color");
    assert.equal(surfaces.toast?.panel, visual.resolved.panel, "toast must use the workspace panel color");
    for (const surface of [
      surfaces.picker,
      surfaces.shortcuts,
      surfaces.headerPopover,
      surfaces.toast,
    ]) {
      assert.ok(surface && surface.radius <= 2, "workspace overlays must keep a 2px radius");
    }
  }

  const darkOverlays = await overlaySurfaces();
  assertOverlaySurfaces(darkOverlays, darkVisual);

  await page.locator('[data-playground-action="theme"]').click();
  await page.waitForFunction(() => window.__workspacePlayground.workspace.getTheme() === "light");
  assert.equal(await page.locator("[data-atlas-workspace-header]").getAttribute("data-atlas-theme"), "light");
  const lightVisual = await visualState();
  assertVisual(lightVisual, EXPECTED.light, "light");
  const lightScreenshot = path.join(screenshotDir, "playground-light-1440x960.png");
  await page.screenshot({ path: lightScreenshot, animations: "disabled" });

  const lightOverlays = await overlaySurfaces();
  assertOverlaySurfaces(lightOverlays, lightVisual);

  const sessionRows = page.locator("[data-playground-session-roster-cell]");
  const firstCellId = await sessionRows.nth(0).getAttribute("data-playground-session-roster-cell");
  const secondCellId = await sessionRows.nth(1).getAttribute("data-playground-session-roster-cell");
  await sessionRows.nth(1).click();
  await page.waitForFunction(
    (id) => window.__workspacePlayground.workspace.activeCell.id === id,
    secondCellId,
  );
  const switchedSession = await page.evaluate(() => ({
    symbol: document.querySelector("[data-playground-session-symbol]")?.textContent ?? "",
    activeRoster: document.querySelector('[data-playground-session-roster-cell][data-active="true"] .playground-session__roster-symbol')?.textContent ?? "",
  }));
  assert.equal(switchedSession.symbol, "ETHUSDT");
  assert.equal(switchedSession.activeRoster, "ETHUSDT");
  await page.locator(`[data-playground-session-roster-cell="${firstCellId}"]`).click();
  await page.waitForFunction(
    (id) => window.__workspacePlayground.workspace.activeCell.id === id,
    firstCellId,
  );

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
  const sessionAfterLayout = await page.evaluate(
    () => document.querySelector("[data-playground-session-layout]")?.textContent ?? "",
  );
  assert.equal(sessionAfterLayout, "1 × 1", "dock layout state must follow workspace layout changes");
  const hiddenRosterRows = await page.evaluate(
    () => document.querySelectorAll("[data-playground-session-roster-cell]:disabled").length,
  );
  assert.equal(hiddenRosterRows, 3, "cells outside the active layout must not be actionable");

  const state = await page.evaluate(() => JSON.stringify(window.__workspacePlayground.workspace.getState()));
  assert.ok(!/"theme"/.test(state), "theme must not enter workspace state");
  assert.ok(!/"replay"/.test(state), "replay must not enter workspace state");
  assert.deepEqual(errors, [], `playground console errors: ${JSON.stringify(errors)}`);

  const narrowFit = await chromeFit(1024);
  assert.ok(narrowFit.scrollWidth <= narrowFit.clientWidth + 1, `topbar overflow at 1024: ${JSON.stringify(narrowFit)}`);
  assert.ok(narrowFit.headerScrollWidth <= narrowFit.headerClientWidth + 1, `workspace header overflow at 1024: ${JSON.stringify(narrowFit)}`);
  assert.ok(narrowFit.rootScrollWidth <= narrowFit.rootClientWidth + 1);
  assert.equal(narrowFit.stagePaddingTop, 0);
  assert.equal(narrowFit.topbarToHeaderGap, 0);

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
