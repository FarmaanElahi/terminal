import { chromium } from "playwright-core";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

/**
 * Capture a public TradingView chart page and every JavaScript response it loads.
 *
 * Raw evidence is local-only and git-ignored:
 *   .parity-evidence/tradingview/<YYYY-MM-DD>/
 *
 * Usage:
 *   pnpm --filter @terminal/charts exec node scripts/parity/capture-tradingview.mjs
 *   TV_URL=https://www.tradingview.com/chart/ TV_DATE=2026-10-24 ...
 */
const executablePath = [process.env.CHROMIUM_PATH, chromium.executablePath()].find(
  (candidate) => candidate && existsSync(candidate)
);
if (!executablePath) {
  throw new Error(
    "No Chromium executable found. Run `npx playwright-core install chromium` or set CHROMIUM_PATH."
  );
}

const repoRoot = path.resolve(process.cwd(), "../..");
const date = process.env.TV_DATE ?? new Date().toISOString().slice(0, 10);
const url = process.env.TV_URL ?? "https://www.tradingview.com/chart/";
const outDir = path.join(repoRoot, ".parity-evidence/tradingview", date);
const jsDir = path.join(outDir, "js");
mkdirSync(jsDir, { recursive: true });

const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 1,
  locale: "en-US",
  timezoneId: "UTC",
});

const responses = new Map();
page.on("response", (response) => {
  const responseUrl = response.url();
  if (!/\.js(\?|$)/.test(responseUrl)) return;
  responses.set(responseUrl, {
    url: responseUrl,
    status: response.status(),
    contentType: response.headers()["content-type"] ?? null,
  });
});

try {
  await page.goto(url, { waitUntil: "networkidle", timeout: 120_000 });
  await page.waitForTimeout(5_000);

  writeFileSync(path.join(outDir, "page.html"), await page.content());
  writeFileSync(path.join(outDir, "page.txt"), await page.locator("body").innerText());
  await page.screenshot({ path: path.join(outDir, "page.png"), fullPage: false });

  const manifest = [];
  for (const item of responses.values()) {
    try {
      const response = await fetch(item.url);
      if (!response.ok) {
        manifest.push({ ...item, ok: false, status: response.status });
        continue;
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      const name = new URL(item.url).pathname.split("/").pop();
      const file = path.join(jsDir, name);
      writeFileSync(file, bytes);
      manifest.push({
        ...item,
        file: path.relative(outDir, file),
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      });
    } catch (error) {
      manifest.push({ ...item, ok: false, error: String(error) });
    }
  }

  writeFileSync(path.join(outDir, "network.json"), JSON.stringify(manifest, null, 2));
  console.log(
    JSON.stringify(
      {
        outDir,
        scripts: manifest.length,
        captured: manifest.filter((item) => item.sha256).length,
        failed: manifest.filter((item) => !item.sha256).length,
        bytes: manifest.reduce((total, item) => total + (item.bytes ?? 0), 0),
      },
      null,
      2
    )
  );
} finally {
  await browser.close();
}
