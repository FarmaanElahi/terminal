import { expect, test } from "@playwright/test";
import type { ChartHarness } from "./harness.js";
import { CHART_URL, expectNoConsoleErrors, openChart } from "./harness.js";

type StudySettingsWindow = Window & {
  __chart: ChartHarness & {
    addStudy(type: string, inputs?: Record<string, string | number | boolean | null>): string;
    studyInstances: Array<{
      id: string;
      type: string;
      inputs: Record<string, string | number | boolean | null>;
      plots?: Record<string, { color?: string }>;
      pane?: "main" | "separate" | "auto";
      paneId?: string;
      scaleId?: string | null;
      noScale?: boolean;
      inputsInStatusLine?: boolean;
    }>;
    layout: {
      volumeHeight: number;
      plotRight?: number;
      priceAxisW?: number;
      panes?: Array<{ id: string; main: boolean; top: number; bottom: number; plotRight: number }>;
    } | null;
    paneLayout: { panes: Array<{ id: string; studyIds: string[]; scales: Array<{ id: string; domain: string; mode?: string }> }> };
    theme: Record<string, string>;
    scaleMode: string;
    _studyOutputSources: Map<string, {
      source: {
        paintScene: () => {
          layers: Array<{
            family: string;
            paneId: string;
            scaleId: string | null;
            element: {
              key?: string;
              style?: { color?: string; opacity?: number };
              points?: Array<{ color?: string }>;
            };
          }>;
        };
      };
    }>;
  };
};

function captureErrors(page: import("@playwright/test").Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.stack ?? error.message}`));
  return errors;
}

test("volume settings keep the band visible, apply color, and reload the form state", async ({ page }) => {
  const errors = captureErrors(page);
  await openChart(page);
  const volumeId = await page.evaluate(() =>
    (window as unknown as StudySettingsWindow).__chart.studyInstances.find((study) => study.type === "volume")?.id ?? ""
  );
  expect(volumeId).not.toBe("");

  const volumeScene = await page.evaluate((id) => {
    const chart = (window as unknown as StudySettingsWindow).__chart;
    const layers = chart._studyOutputSources.get(id)?.source.paintScene().layers ?? [];
    return layers
      .filter((layer) => layer.family === "value")
      .map((layer) => ({
        key: layer.element.key,
        opacity: layer.element.style?.opacity,
        colors: [...new Set((layer.element.points ?? []).flatMap((point) => point.color ? [point.color] : []))],
      }));
  }, volumeId);
  expect(volumeScene).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: "volume", opacity: 0.5, colors: expect.arrayContaining(["up", "down"]) }),
    expect.objectContaining({ key: "ma", opacity: 0.5 }),
  ]));

  await page.evaluate((id) => {
    (document.querySelector(`[data-study-settings="${id}"]`) as HTMLButtonElement | null)?.click();
  }, volumeId);
  await expect(page.locator("#study-settings")).toBeVisible();
  await expect(page.locator('[data-study-input="maType"]')).toHaveValue("SMA");
  await expect(page.locator('[data-study-input="maLength"]')).toHaveValue("20");
  await expect(page.locator('[data-study-input="showMA"]')).toBeChecked();
  await expect(page.locator('[data-plot-opacity="volume"]')).toHaveValue("0.5");
  await expect(page.locator('[data-plot-opacity="ma"]')).toHaveValue("0.5");
  await page.evaluate(() => {
    const color = document.querySelector('[data-plot-color="volume"]') as HTMLInputElement | null;
    if (color) color.value = "#ff0000";
  });
  await page.locator("#apply-study-settings").click();
  await expect(page.locator("#study-settings")).toBeHidden();

  await expect.poll(() => page.evaluate((id) => {
    const chart = (window as unknown as StudySettingsWindow).__chart;
    const instance = chart.studyInstances.find((study) => study.id === id);
    const scene = chart._studyOutputSources.get(id)?.source.paintScene();
    return {
      color: instance?.plots?.volume?.color,
      scaleId: instance?.scaleId,
      noScale: instance?.noScale,
      bandHeight: chart.layout?.volumeHeight,
      renderedColor: scene?.layers.find((layer) => layer.family === "value")?.element.style?.color,
    };
  }, volumeId)).toMatchObject({
    color: "#ff0000",
    noScale: false,
    renderedColor: "#ff0000",
  });
  const applied = await page.evaluate((id) => {
    const chart = (window as unknown as StudySettingsWindow).__chart;
    const instance = chart.studyInstances.find((study) => study.id === id);
    return {
      scaleId: instance?.scaleId,
      bandHeight: chart.layout?.volumeHeight,
    };
  }, volumeId);
  expect(applied.scaleId).toBeTruthy();
  expect(applied.bandHeight ?? 0).toBeGreaterThan(0);

  await page.evaluate((id) => {
    (document.querySelector(`[data-study-settings="${id}"]`) as HTMLButtonElement | null)?.click();
  }, volumeId);
  await expect(page.locator("#study-settings")).toBeVisible();
  await expect(page.locator('[data-plot-color="volume"]')).toHaveValue("#ff0000");
  await page.locator("#cancel-study-settings").click();
  await expectNoConsoleErrors(errors);
});

test("moving volume to a new pane renders it there instead of the price pane", async ({ page }) => {
  const errors = captureErrors(page);
  await openChart(page);
  const volumeId = await page.evaluate(() =>
    (window as unknown as StudySettingsWindow).__chart.studyInstances.find((study) => study.type === "volume")?.id ?? ""
  );
  expect(volumeId).not.toBe("");

  await page.evaluate((id) => {
    (document.querySelector(`[data-study-settings="${id}"]`) as HTMLButtonElement | null)?.click();
  }, volumeId);
  await expect(page.locator("#study-settings")).toBeVisible();
  await page.locator('[data-study-tab="visibility"]').click();
  await page.locator("[data-study-pane]").selectOption("separate");
  await page.locator("[data-study-move]").selectOption("new-below");
  await page.locator("#apply-study-settings").click();
  await expect(page.locator("#study-settings")).toBeHidden();

  await expect.poll(() => page.evaluate((id) => {
    const chart = (window as unknown as StudySettingsWindow).__chart;
    const volume = chart.studyInstances.find((study) => study.id === id);
    const scene = chart._studyOutputSources.get(id)?.source.paintScene();
    const valueLayers = scene?.layers.filter((layer) => layer.family === "value") ?? [];
    const pane = chart.paneLayout.panes.find((item) => item.id === volume?.paneId);
    return {
      pane: volume?.pane,
      paneId: volume?.paneId,
      scaleId: volume?.scaleId,
      inLayout: !!pane && pane.studyIds.includes(id),
      scaleDomain: pane?.scales.find((scale) => scale.id === volume?.scaleId)?.domain,
      volumeHeight: chart.layout?.volumeHeight,
      layersFollowPane: valueLayers.length === 2 &&
        valueLayers.every((layer) => layer.paneId === volume?.paneId && layer.scaleId === volume?.scaleId),
    };
  }, volumeId)).toMatchObject({
    pane: "separate",
    inLayout: true,
    scaleDomain: "volume",
    volumeHeight: 0,
    layersFollowPane: true,
  });

  const paneGeometry = await page.evaluate((id) => {
    const chart = (window as unknown as StudySettingsWindow).__chart;
    const volume = chart.studyInstances.find((study) => study.id === id);
    const pane = chart.layout?.panes?.find((item) => item.id === volume?.paneId);
    const host = document.querySelector("#chart-host")?.getBoundingClientRect();
    if (!pane || !host || !chart.layout) return null;
    return {
      paneId: volume!.paneId!,
      x: host.left + chart.layout.plotRight! + chart.layout.priceAxisW! / 2,
      y: host.top + pane.bottom - 20,
    };
  }, volumeId);
  expect(paneGeometry).not.toBeNull();
  await page.mouse.move(paneGeometry!.x, paneGeometry!.y);
  await page.waitForFunction((paneId) => {
    const wrapper = document.querySelector<HTMLElement>(`.pane-chrome__pane[data-pane-id="${paneId}"]`);
    const controls = wrapper?.querySelector<HTMLElement>(".pane-chrome__scale-controls");
    return !!wrapper?.classList.contains("is-scale-hovered") && !!controls && getComputedStyle(controls).opacity === "1";
  }, paneGeometry!.paneId);
  const logButton = page.locator(
    `.pane-chrome__pane[data-pane-id="${paneGeometry!.paneId}"] [data-pane-scale-action="log"]`,
  );
  await expect(logButton).toBeVisible();
  await expect(logButton).not.toBeHidden();
  await logButton.click();
  await expect.poll(() => page.evaluate((id) => {
    const chart = (window as unknown as StudySettingsWindow).__chart;
    const volume = chart.studyInstances.find((study) => study.id === id);
    const scale = chart.paneLayout.panes
      .find((pane) => pane.id === volume?.paneId)
      ?.scales.find((item) => item.id === volume?.scaleId);
    return { mode: scale?.mode, pressed: document.querySelector<HTMLElement>(`[data-pane-scale-action="log"]`)?.getAttribute("aria-pressed") };
  }, volumeId)).toMatchObject({ mode: "log" });
  await expectNoConsoleErrors(errors);
});

test("native indicator inputs and plot color update without waiting for a new bar", async ({ page }) => {
  const errors = captureErrors(page);
  await openChart(page);
  const studyId = await page.evaluate(() =>
    (window as unknown as StudySettingsWindow).__chart.addStudy("sma", { length: 20 })
  );
  await page.waitForFunction(
    (id) => Boolean(document.querySelector(`[data-study-settings="${id}"]`)),
    studyId,
  );

  await page.evaluate((id) => {
    (document.querySelector(`[data-study-settings="${id}"]`) as HTMLButtonElement | null)?.click();
  }, studyId);
  await expect(page.locator("#study-settings")).toBeVisible();
  await page.evaluate(() => {
    const length = document.querySelector('[data-study-input="length"]') as HTMLInputElement | null;
    const color = document.querySelector('[data-plot-color="sma"]') as HTMLInputElement | null;
    const inputsInLegend = document.querySelector('[data-study-inputs-in-status-line]') as HTMLInputElement | null;
    if (length) length.value = "50";
    if (color) color.value = "#ff0000";
    if (inputsInLegend) inputsInLegend.checked = true;
  });
  await page.locator("#apply-study-settings").click();
  await expect(page.locator("#study-settings")).toBeHidden();

  await expect.poll(() => page.evaluate((id) => {
    const chart = (window as unknown as StudySettingsWindow).__chart;
    const instance = chart.studyInstances.find((study) => study.id === id);
    const scene = chart._studyOutputSources.get(id)?.source.paintScene();
    return {
      length: instance?.inputs.length,
      color: instance?.plots?.sma?.color,
      renderedColor: scene?.layers.find((layer) => layer.family === "value")?.element.style?.color,
    };
  }, studyId)).toMatchObject({
    length: 50,
    color: "#ff0000",
    renderedColor: "#ff0000",
  });

  await page.evaluate((id) => {
    (document.querySelector(`[data-study-settings="${id}"]`) as HTMLButtonElement | null)?.click();
  }, studyId);
  await expect(page.locator("#study-settings")).toBeVisible();
  await expect(page.locator('[data-study-input="length"]')).toHaveValue("50");
  await expect(page.locator('[data-plot-color="sma"]')).toHaveValue("#ff0000");
  await page.locator("#cancel-study-settings").click();
  await expectNoConsoleErrors(errors);
});
test("topbar alignment and settings controls stay on the theme tokens", async ({ page }) => {
  const errors = captureErrors(page);
  await openChart(page);
  const topbar = await page.evaluate(() => {
    const selectors = [".brand", ".symbol-control", ".timeframe-control", ".chart-type-control", ".topbar__actions"];
    return selectors.map((selector) => {
      const node = document.querySelector(selector);
      if (!(node instanceof HTMLElement)) return { selector, missing: true };
      const rect = node.getBoundingClientRect();
      return { selector, centerY: rect.top + rect.height / 2, height: rect.height };
    });
  });
  const centers = topbar
    .flatMap((item) => "centerY" in item ? [item.centerY] : [])
    .filter((value): value is number => typeof value === "number");
  expect(centers.length).toBeGreaterThan(0);
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(1);

  const volumeId = await page.evaluate(() =>
    (window as unknown as StudySettingsWindow).__chart.studyInstances.find((study) => study.type === "volume")?.id ?? ""
  );
  await page.evaluate((id) => {
    (document.querySelector(`[data-study-settings="${id}"]`) as HTMLButtonElement | null)?.click();
  }, volumeId);
  await expect(page.locator("#study-settings")).toBeVisible();
  await page.locator('[data-study-tab="style"]').click();

  const controls = await page.evaluate(() => {
    const visible = [...document.querySelectorAll("#study-settings input, #study-settings select")]
      .filter((node): node is HTMLInputElement | HTMLSelectElement => {
        if (!(node instanceof HTMLInputElement || node instanceof HTMLSelectElement)) return false;
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && node.offsetParent !== null;
      });
    return visible.map((node) => {
      const style = getComputedStyle(node);
      return {
        type: node.type,
        checked: node instanceof HTMLInputElement ? node.checked : false,
        background: style.backgroundColor,
        border: style.borderColor,
        color: style.color,
      };
    });
  });
  expect(controls.length).toBeGreaterThan(0);
  expect(new Set(controls.map((control) => control.background)).size).toBe(1);
  const borders = new Set(controls.map((control) => control.border));
  expect(borders.size).toBeLessThanOrEqual(2);
  expect(controls.every((control) => control.background !== "rgba(0, 0, 0, 0)")).toBe(true);
  expect(controls.every((control) => control.border !== "rgba(0, 0, 0, 0)")).toBe(true);
  const restingBorder = controls.find((control) => control.type !== "checkbox" || !control.checked)?.border;
  expect(controls.filter((control) => control.type !== "checkbox" || !control.checked)
    .every((control) => control.border === restingBorder)).toBe(true);

  await page.locator("#cancel-study-settings").click();
  await expectNoConsoleErrors(errors);
});

test("scale controls stay hidden until the price scale is hovered", async ({ page }) => {
  const errors = captureErrors(page);
  await openChart(page);
  await page.evaluate(() => (window as unknown as StudySettingsWindow).__chart.addStudy("rsi"));
  await page.waitForFunction(() => document.querySelectorAll(".pane-chrome__scale-controls").length >= 2);

  const geometry = await page.evaluate(() => {
    const chart = (window as unknown as StudySettingsWindow).__chart;
    const host = document.querySelector("#chart-host")?.getBoundingClientRect();
    const layout = chart.layout;
    if (!host || !layout?.panes) return null;
    const hexToRgb = (value: string) => {
      const hex = value.replace("#", "");
      return `rgb(${parseInt(hex.slice(0, 2), 16)}, ${parseInt(hex.slice(2, 4), 16)}, ${parseInt(hex.slice(4, 6), 16)})`;
    };
    const panes = layout.panes.map((pane) => {
      const wrapper = document.querySelector<HTMLElement>(`.pane-chrome__pane[data-pane-id="${pane.id}"]`);
      const controls = wrapper?.querySelector<HTMLElement>(".pane-chrome__scale-controls");
      return {
        id: pane.id,
        main: pane.main,
        top: host.top + pane.top,
        bottom: host.top + pane.bottom,
        axisX: host.left + pane.plotRight + (layout.priceAxisW ?? 0) / 2,
        opacity: controls ? getComputedStyle(controls).opacity : null,
      };
    });
    const settings = document.querySelector<HTMLElement>(".pane-chrome__settings");
    const settingsRect = settings?.getBoundingClientRect();
    const settingsIcon = settings?.querySelector("svg")?.getBoundingClientRect();
    return {
      host: { left: host.left, top: host.top, right: host.right, bottom: host.bottom },
      plotRight: host.left + (layout.plotRight ?? 0),
      axisCenter: (host.left + (layout.plotRight ?? 0) + host.right) / 2,
      axis: hexToRgb(chart.theme.axis),
      panes,
      settings: settings && settingsRect
        ? {
          visible: getComputedStyle(settings).opacity !== "0" && (settings.getClientRects().length ?? 0) > 0,
          left: settingsRect.left,
          top: settingsRect.top,
          right: settingsRect.right,
          bottom: settingsRect.bottom,
          centerX: (settingsRect.left + settingsRect.right) / 2,
          iconCentered: !!settingsIcon &&
            Math.abs((settingsIcon.left + settingsIcon.width / 2) - (settingsRect.left + settingsRect.width / 2)) < 0.5 &&
            Math.abs((settingsIcon.top + settingsIcon.height / 2) - (settingsRect.top + settingsRect.height / 2)) < 0.5,
        }
        : null,
    };
  });
  expect(geometry).not.toBeNull();
  expect(geometry!.settings?.visible).toBe(true);
  expect(geometry!.settings?.iconCentered).toBe(true);
  expect(geometry!.settings!.centerX).toBeCloseTo(geometry!.axisCenter, 1);
  expect(geometry!.settings!.right).toBeLessThanOrEqual(geometry!.host.right + 0.5);
  expect(geometry!.panes.every((pane) => pane.opacity === "0")).toBe(true);

  const mainPane = geometry!.panes.find((pane) => pane.main);
  const lastPane = geometry!.panes[geometry!.panes.length - 1];
  expect(mainPane).toBeDefined();
  expect(lastPane).toBeDefined();
  const hoverPane = async (pane: typeof mainPane) => {
    await page.mouse.move(pane!.axisX, pane!.bottom - 20);
    await page.waitForFunction(
      (paneId) => {
        const wrapper = document.querySelector<HTMLElement>(`.pane-chrome__pane[data-pane-id="${paneId}"]`);
        const controls = wrapper?.querySelector<HTMLElement>(".pane-chrome__scale-controls");
        if (!wrapper || !controls) return false;
        return wrapper.classList.contains("is-scale-hovered") && getComputedStyle(controls).opacity === "1";
      },
      pane!.id,
    );
    return page.evaluate((paneId) => {
      const wrapper = document.querySelector<HTMLElement>(`.pane-chrome__pane[data-pane-id="${paneId}"]`);
      const node = wrapper?.querySelector<HTMLElement>(".pane-chrome__scale-controls");
      if (!node) return null;
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return {
        opacity: style.opacity,
        background: style.backgroundColor,
        centerX: (rect.left + rect.right) / 2,
        left: rect.left,
        right: rect.right,
        bottom: rect.bottom,
        onTop: hit === node || (hit !== null && node.contains(hit)),
      };
    }, pane!.id);
  };
  const mainControls = await hoverPane(mainPane);
  expect(mainControls).toMatchObject({ opacity: "1", background: geometry!.axis, onTop: true });
  expect(mainControls!.centerX).toBeCloseTo(geometry!.axisCenter, 1);
  expect(mainControls!.left).toBeGreaterThanOrEqual(geometry!.plotRight);
  expect(mainControls!.bottom).toBeLessThanOrEqual(geometry!.settings!.top);
  for (const action of ["auto", "log"] as const) {
    const button = page.locator(`.pane-chrome__pane[data-pane-id="${mainPane!.id}"] [data-pane-scale-action="${action}"]`);
    const background = await button.evaluate((node) => getComputedStyle(node).backgroundColor);
    await button.hover();
    expect(await button.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe(background);
  }

  const lastControls = await hoverPane(lastPane);
  expect(lastControls).toMatchObject({ opacity: "1", background: geometry!.axis, onTop: true });
  expect(lastControls!.centerX).toBeCloseTo(geometry!.axisCenter, 1);
  expect(lastControls!.bottom).toBeLessThanOrEqual(geometry!.settings!.top);
  expect(await page.evaluate(() => {
    const panes = [...document.querySelectorAll<HTMLElement>(".pane-chrome__pane")];
    return panes.filter((pane) => pane.classList.contains("is-scale-hovered")).length;
  })).toBe(1);

  await page.mouse.move(geometry!.host.left + 40, geometry!.host.top + 40);
  await page.waitForFunction(() =>
    [...document.querySelectorAll<HTMLElement>(".pane-chrome__scale-controls")].every((node) => getComputedStyle(node).opacity === "0")
  );

  await page.locator(".pane-chrome__settings").click();
  const menu = page.locator(".pane-chrome__settings-menu");
  await expect(menu).toBeVisible();
  await expect(menu.locator(".pane-chrome__settings-item")).toHaveText([
    "Auto (fits data to screen)",
    "Regular",
    "Percent",
    "Logarithmic",
    "More settings…",
  ]);
  await menu.getByRole("menuitem", { name: "Logarithmic", exact: true }).click();
  await expect.poll(() => page.evaluate(() => {
    const chart = (window as unknown as StudySettingsWindow).__chart;
    const rsi = chart.studyInstances.find((study) => study.type === "rsi");
    const rsiScale = chart.paneLayout.panes
      .find((pane) => pane.id === rsi?.paneId)
      ?.scales.find((scale) => scale.id === rsi?.scaleId);
    return { main: chart.scaleMode, rsi: rsiScale?.mode ?? null };
  })).toEqual({ main: "log", rsi: "normal" });
  await page.locator(".pane-chrome__settings").click();
  await menu.getByRole("menuitem", { name: "Regular", exact: true }).click();
  await expect.poll(() => page.evaluate(() =>
    (window as unknown as StudySettingsWindow).__chart.scaleMode
  )).toBe("linear");
  await page.locator(".pane-chrome__settings").click();
  await menu.getByRole("menuitem", { name: "More settings…", exact: true }).click();
  await expect(page.locator("#chart-settings")).toBeVisible();
  await page.locator("#cancel-chart-settings").click();
  await expect(page.locator("#chart-settings")).toBeHidden();
  await expectNoConsoleErrors(errors);
});

test("persisted plot color and input flags survive reload", async ({ page }) => {
  const errors = captureErrors(page);
  await page.goto(CHART_URL, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () => Boolean((window as unknown as StudySettingsWindow).__chart),
    null,
    { timeout: 30_000 },
  );
  await page.evaluate(() => (window as unknown as StudySettingsWindow).__chart.whenReady());
  const studyId = await page.evaluate(() =>
    (window as unknown as StudySettingsWindow).__chart.addStudy("sma", { length: 20 })
  );
  await page.waitForFunction(
    (id) => Boolean(document.querySelector(`[data-study-settings="${id}"]`)),
    studyId,
  );
  await page.evaluate((id) => {
    (document.querySelector(`[data-study-settings="${id}"]`) as HTMLButtonElement | null)?.click();
  }, studyId);
  await page.waitForFunction(() =>
    !(document.querySelector("#study-settings") as HTMLElement | null)?.hidden
  );
  await page.evaluate(() => {
    const length = document.querySelector('[data-study-input="length"]') as HTMLInputElement | null;
    const color = document.querySelector('[data-plot-color="sma"]') as HTMLInputElement | null;
    const inputs = document.querySelector('[data-study-inputs-in-status-line]') as HTMLInputElement | null;
    if (length) length.value = "50";
    if (color) color.value = "#b54ba8";
    if (inputs) inputs.checked = true;
  });
  await page.locator("#apply-study-settings").click();
  await expect(page.locator("#study-settings")).toBeHidden();
  await page.evaluate(() => (window as unknown as { __workspace?: { scheduleSave: () => void } }).__workspace?.scheduleSave());
  await page.waitForTimeout(700);

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () => Boolean((window as unknown as StudySettingsWindow).__chart),
    null,
    { timeout: 30_000 },
  );
  await page.evaluate(() => (window as unknown as StudySettingsWindow).__chart.whenReady());
  await page.waitForTimeout(400);

  const restored = await page.evaluate(() => {
    const chart = (window as unknown as StudySettingsWindow).__chart;
    const instance = chart.studyInstances.find((study) => study.type === "sma");
    if (!instance) return null;
    const scene = chart._studyOutputSources.get(instance.id)?.source.paintScene();
    return {
      id: instance.id,
      inputsInStatusLine: instance.inputsInStatusLine,
      length: instance.inputs.length,
      sceneColor: scene?.layers.find((layer) => layer.family === "value")?.element.style?.color,
      legendText: document.querySelector(`[data-study-id="${instance.id}"]`)?.textContent,
    };
  });
  expect(restored).not.toBeNull();
  expect(restored?.inputsInStatusLine).toBe(true);
  expect(restored?.length).toBe(50);
  expect(restored?.sceneColor).toBe("#b54ba8");
  expect(restored?.legendText).toContain("50");

  await page.evaluate((id) => {
    (document.querySelector(`[data-study-settings="${id}"]`) as HTMLButtonElement | null)?.click();
  }, restored!.id);
  await expect(page.locator("#study-settings")).toBeVisible();
  await expect(page.locator('[data-plot-color="sma"]')).toHaveValue("#b54ba8");
  await expect(page.locator('[data-study-input="length"]')).toHaveValue("50");
  await expect(page.locator('[data-study-inputs-in-status-line]')).toBeChecked();

  await page.evaluate(() => {
    const color = document.querySelector('[data-plot-color="sma"]') as HTMLInputElement | null;
    if (color) color.value = "#00ff00";
  });
  await page.locator("#apply-study-settings").click();
  await expect(page.locator("#study-settings")).toBeHidden();
  await expect.poll(() => page.evaluate(() => {
    const chart = (window as unknown as StudySettingsWindow).__chart;
    const instance = chart.studyInstances.find((study) => study.type === "sma");
    if (!instance) return null;
    return chart._studyOutputSources.get(instance.id)?.source.paintScene()
      ?.layers.find((layer) => layer.family === "value")?.element.style?.color;
  })).toBe("#00ff00");

  await page.evaluate((id) => {
    (document.querySelector(`[data-study-settings="${id}"]`) as HTMLButtonElement | null)?.click();
  }, restored!.id);
  await expect(page.locator("#study-settings")).toBeVisible();
  await expect(page.locator('[data-plot-color="sma"]')).toHaveValue("#00ff00");
  await page.locator("#cancel-study-settings").click();
  await expectNoConsoleErrors(errors);
});

test("new indicators rotate colors and show the effective color before editing", async ({ page }) => {
  const errors = captureErrors(page);
  await openChart(page);
  const ids = await page.evaluate(() => {
    const chart = (window as unknown as StudySettingsWindow).__chart;
    return [
      chart.addStudy("ema", { length: 8 }),
      chart.addStudy("ema", { length: 21 }),
      chart.addStudy("ema", { length: 55 }),
    ];
  });
  await page.waitForFunction(
    (studyIds) => studyIds.every((id) => Boolean(document.querySelector(`[data-study-settings="${id}"]`))),
    ids,
  );

  const inputs: string[] = [];
  for (const id of ids) {
    await page.evaluate((studyId) => {
      (document.querySelector(`[data-study-settings="${studyId}"]`) as HTMLButtonElement | null)?.click();
    }, id);
    await expect(page.locator("#study-settings")).toBeVisible();
    const expected = await page.evaluate((studyId) => {
      const chart = (window as unknown as StudySettingsWindow).__chart;
      const scene = chart._studyOutputSources.get(studyId)?.source.paintScene();
      const color = scene?.layers.find((layer) => layer.family === "value")?.element.style?.color;
      if (!color) return null;
      return color.startsWith("#") || color.startsWith("rgb") ? color : chart.theme[color] ?? color;
    }, id);
    expect(expected).toMatch(/^#[0-9a-f]{6}$/i);
    const input = await page.locator('[data-plot-color="ema"]').inputValue();
    expect(input.toLowerCase()).toBe(expected?.toLowerCase());
    inputs.push(input);
    await page.locator("#cancel-study-settings").click();
    await expect(page.locator("#study-settings")).toBeHidden();
  }
  expect(new Set(inputs).size).toBe(ids.length);
  expect(inputs).not.toContain("#000000");

  const bollinger = await page.evaluate(() =>
    (window as unknown as StudySettingsWindow).__chart.addStudy("bollinger")
  );
  await page.waitForFunction(
    (id) => Boolean(document.querySelector(`[data-study-settings="${id}"]`)),
    bollinger,
  );
  await page.evaluate((id) => {
    (document.querySelector(`[data-study-settings="${id}"]`) as HTMLButtonElement | null)?.click();
  }, bollinger);
  await expect(page.locator("#study-settings")).toBeVisible();
  const upper = await page.locator('[data-plot-color="upper"]').inputValue();
  const middle = await page.locator('[data-plot-color="middle"]').inputValue();
  const lower = await page.locator('[data-plot-color="lower"]').inputValue();
  expect(upper).toBe(lower);
  expect(upper).not.toBe(middle);
  await page.locator("#cancel-study-settings").click();
  await expect(page.locator("#study-settings")).toBeHidden();
  await expectNoConsoleErrors(errors);
});
