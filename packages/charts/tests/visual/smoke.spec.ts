import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  PACKAGE_ROOT,
  SMOKE_FIXTURE,
  assertRequiredTestFont,
  expectNoConsoleErrors,
  openChart,
  readBuildSha,
  readFontProbe,
  waitForPaint,
  waitForStableHost,
} from "./harness.js";
import { sha256, writeVisualManifest, type VisualManifestEntry } from "./manifest.js";
import { SMOKE_SCENARIOS } from "./registry.js";

const BUILD_SHA = readBuildSha();
const MANIFEST_PATH = path.join(PACKAGE_ROOT, "tests/visual/artifacts/manifest.json");
const entries: VisualManifestEntry[] = [];
let hadFailure = false;

test.afterEach(({}, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus) hadFailure = true;
});

test.describe("T12.0 visual smoke", () => {
  test.describe.configure({ mode: "serial" });

  for (const scenario of SMOKE_SCENARIOS) {
    test(scenario.id, async ({ page, browser }, testInfo) => {
      const errors: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(`console: ${message.text()}`);
      });
      page.on("pageerror", (error) => {
        errors.push(`pageerror: ${error.stack ?? error.message}`);
      });

      await openChart(page);
      await scenario.apply(page);
      await waitForPaint(page);

      // Park the pointer outside the chart so the crosshair cannot leak into a
      // golden from a previous interaction.
      await page.mouse.move(1, 1);
      await waitForPaint(page);

      const host = page.locator("#chart-host");
      await waitForStableHost(page, host);
      const fontProbe = await readFontProbe(page);
      assertRequiredTestFont(fontProbe);

      const screenshotName = `${scenario.id}.png`;
      let screenshotAttempts = 0;
      await expect(async () => {
        screenshotAttempts += 1;
        await expect(host).toHaveScreenshot(screenshotName, {
          animations: "disabled",
          caret: "hide",
          maxDiffPixels: 0,
          threshold: 0,
        });
      }).toPass({ timeout: 10_000, intervals: [100, 250, 500, 1000] });

      const baselinePath = testInfo.snapshotPath(screenshotName);
      const baseline = readFileSync(baselinePath);
      const captured = await host.screenshot({ animations: "disabled", caret: "hide" });
      expect(baseline.length, "baseline PNG is suspiciously small").toBeGreaterThan(10_000);
      expect(captured.length, "captured PNG is suspiciously small").toBeGreaterThan(10_000);
      const baselineSha256 = sha256(baseline);
      const screenshotSha256 = sha256(captured);
      expect(screenshotSha256, "captured screenshot drifted from the baseline").toBe(baselineSha256);

      const viewport = page.viewportSize();
      if (!viewport) throw new Error("Smoke test requires an explicit viewport");

      entries.push({
        id: scenario.id,
        file: path.relative(PACKAGE_ROOT, baselinePath).split(path.sep).join("/"),
        bytes: baseline.length,
        baselineSha256,
        screenshotSha256,
        screenshotAttempts,
        masks: [],
        engine: browser.browserType().name(),
        engineVersion: browser.version(),
        os: `${os.platform()}-${os.release()}`,
        fontHash: sha256(JSON.stringify(fontProbe)),
        viewport,
        dpr: await page.evaluate(() => window.devicePixelRatio),
        theme: scenario.theme,
        fixture: SMOKE_FIXTURE,
        buildSha: BUILD_SHA,
      });

      await expectNoConsoleErrors(errors);
    });
  }

  test.afterAll(() => {
    if (hadFailure) return;
    const infoConfig = test.info().config;
    const isFiltered = Boolean(infoConfig.grep) || Boolean(infoConfig.grepInvert);
    const uniqueEntries = [...new Map(entries.map((entry) => [entry.id, entry])).values()];
    if (uniqueEntries.length !== SMOKE_SCENARIOS.length) {
      // Focused diagnostic runs intentionally do not produce a full manifest.
      if (isFiltered) return;
      throw new Error(`Manifest requires ${SMOKE_SCENARIOS.length} scenarios, got ${uniqueEntries.length}`);
    }
    const expectedIds = SMOKE_SCENARIOS.map((scenario) => scenario.id).sort();
    const actualIds = uniqueEntries.map((entry) => entry.id).sort();
    if (JSON.stringify(actualIds) !== JSON.stringify(expectedIds)) {
      throw new Error(`Manifest scenario ids do not match the registry: ${actualIds.join(", ")}`);
    }
    writeVisualManifest(MANIFEST_PATH, uniqueEntries);
  });
});
