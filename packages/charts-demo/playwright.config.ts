import { defineConfig, devices } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = path.dirname(fileURLToPath(import.meta.url));
const artifactsDir = path.join(packageRoot, "tests/visual/artifacts");
mkdirSync(artifactsDir, { recursive: true });

const smokeUse = {
  viewport: { width: 1440, height: 960 },
  deviceScaleFactor: 1,
  locale: "en-US",
  timezoneId: "UTC",
  reducedMotion: "reduce" as const,
  colorScheme: "dark" as const,
};

// Software rasterization keeps subpixel border/text AA stable across runs.
// It passes the existing goldens byte-for-byte; it is not a pixel waiver.
const chromiumUse = {
  ...smokeUse,
  launchOptions: { args: ["--disable-gpu", "--force-color-profile=srgb"] },
};

export default defineConfig({
  testDir: "./tests/visual",
  outputDir: path.join(artifactsDir, "results"),
  snapshotPathTemplate: "{testDir}/baselines/{projectName}/{arg}{ext}",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  updateSnapshots: process.env.CI ? "none" : "missing",
  forbidOnly: Boolean(process.env.CI),
  timeout: 60_000,
  expect: {
    toHaveScreenshot: {
      maxDiffPixels: 0,
      threshold: 0,
      animations: "disabled",
      caret: "hide",
    },
  },
  reporter: [
    ["list"],
    ["json", { outputFile: path.join(artifactsDir, "report.json") }],
  ],
  use: {
    ...smokeUse,
    trace: "retain-on-failure",
    screenshot: "off",
    video: "off",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], ...chromiumUse },
      testIgnore: [
        "**/select-wiring.spec.ts",
        "**/symbol-search.spec.ts",
        "**/study-settings.spec.ts",
        "**/timeframe-palette.spec.ts",
      ],
    },
    {
      // Non-golden wiring test; keeps selectOption out of the pixel baseline.
      name: "chromium-wiring",
      use: { ...devices["Desktop Chrome"], ...chromiumUse },
      testMatch: [
        "**/select-wiring.spec.ts",
        "**/symbol-search.spec.ts",
        "**/study-settings.spec.ts",
        "**/timeframe-palette.spec.ts",
      ],
    },
    {
      // Declared for T12.4. T12.0 does not require or run this project.
      name: "webkit",
      use: { ...devices["Desktop Safari"], ...smokeUse },
      testMatch: ["**/cross-browser.spec.ts"],
    },
    {
      // Declared for T12.4. T12.0 does not require or run this project.
      name: "firefox",
      use: { ...devices["Desktop Firefox"], ...smokeUse },
      testMatch: ["**/cross-browser.spec.ts"],
    },
  ],
});
