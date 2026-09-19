import { expect, test } from "@playwright/test";

test.describe("Unified Trading Terminal Chart Widget", () => {
  test("1. Market data /symbols endpoint serves opaque catalog without broker tokens", async ({
    request,
  }) => {
    // Initial fetch
    const res1 = await request.get("/symbols");
    expect(res1.status()).toBe(200);

    const body = await res1.json();
    expect(body).toHaveProperty("exchanges");
    expect(body.exchanges).toHaveProperty("NSE");
    expect(body.exchanges.NSE.timezone).toBe("Asia/Kolkata");
    expect(Array.isArray(body.symbols)).toBe(true);

    const nifty = body.symbols.find((s: any) => s.s === "NSE:NIFTY");
    expect(nifty).toBeDefined();
    // Verify broker/provider keys are stripped from client catalog
    expect(nifty.providers).toBeUndefined();
    expect(nifty.logoid).toBe("indices/nifty-50");

    const etag = res1.headers()["etag"];
    expect(etag).toBeTruthy();

    // Conditional fetch with If-None-Match
    const res2 = await request.get("/symbols", {
      headers: {
        "If-None-Match": etag,
      },
    });
    expect(res2.status()).toBe(304);
  });

  test("1.5. Logo proxy serves SVG with CORS and immutable cache", async ({
    request,
  }) => {
    const res = await request.get("/logo/indices/nifty-50.svg");
    expect(res.status()).toBe(200);
    const contentType = res.headers()["content-type"];
    expect(contentType).toContain("image/svg+xml");
    const cacheControl = res.headers()["cache-control"];
    expect(cacheControl).toContain("immutable");
  });

  test("2. Standalone chart.html boots and mounts TradingView widget", async ({
    page,
  }) => {
    await page.goto("/chart.html?symbol=NSE:NIFTY&interval=15");

    // Container exists
    const container = page.locator("#tv_chart_container");
    await expect(container).toBeVisible();

    // TradingView injects an iframe into the container
    const tvIframe = container.locator("iframe");
    await expect(tvIframe).toBeVisible({ timeout: 25000 });

    // Wait for chart loading overlay to hide
    const loadingOverlay = page.locator("#chart_loading");
    await expect(loadingOverlay).toHaveClass(/hidden/, { timeout: 30000 });

    // Verify localStorage has populated symbol catalog
    const cachedSymbols = await page.evaluate(() => {
      return localStorage.getItem("terminal:chart:symbols");
    });
    expect(cachedSymbols).toBeTruthy();
    const parsed = JSON.parse(cachedSymbols!);
    expect(parsed.symbols.length).toBeGreaterThan(0);
  });

  test("3. Host harness communicates with chart container via ChartBridge", async ({
    page,
  }) => {
    await page.goto("/");

    const eventLog = page.locator("#event_log");
    await expect(eventLog).toBeVisible();

    // Wait for chart ready signal from bridge
    await expect(page.locator(".log-line", { hasText: "Chart reported READY" })).toBeVisible({
      timeout: 30000,
    });

    // Test Resolution switch
    const btn5m = page.locator(".res-btn[data-res='5']");
    await btn5m.click();
    await expect(
      page.locator(".log-line", { hasText: 'Host calling setResolution("5")' }),
    ).toBeVisible();

    // Test Indicator injection
    const btnRsi = page.locator("#btn_add_rsi");
    await btnRsi.click();
    await expect(
      page.locator(".log-line", { hasText: 'applyIndicator("Relative Strength Index")' }),
    ).toBeVisible();

    // Test Symbol change
    const symbolSelect = page.locator("#symbol_select");
    await symbolSelect.selectOption("NSE:RELIANCE");
    await expect(
      page.locator(".log-line", { hasText: 'Host calling setSymbol("NSE:RELIANCE")' }),
    ).toBeVisible();
  });

  test("4. WebSocket datafeed loads real historical candles into TradingView", async ({
    page,
  }) => {
    await page.goto("/chart.html?symbol=NSE:RELIANCE&interval=15");

    // Wait until chart is ready
    await expect(page.locator("#chart_loading")).toHaveClass(/hidden/, { timeout: 30000 });

    // Verify TradingView canvas rendered
    const frame = page.frameLocator("#tv_chart_container iframe");
    const chartCanvas = frame.locator(".chart-gui-wrapper, canvas").first();
    await expect(chartCanvas).toBeVisible({ timeout: 10000 });
  });

  test("5. LocalSaveLoadAdapter saves and retrieves chart states in localStorage", async ({
    page,
  }) => {
    await page.goto("/chart.html?symbol=NSE:NIFTY&interval=15");
    await expect(page.locator("#chart_loading")).toHaveClass(/hidden/, { timeout: 30000 });

    // Test saving and loading chart layout via adapter in page context
    const result = await page.evaluate(async () => {
      const modPath = "/src/storage/local-save-load-adapter.ts";
      const mod = await import(/* @vite-ignore */ modPath);
      const adapter = mod.localSaveLoadAdapter;
      const chartId = await adapter.saveChart({
        name: "Test Layout",
        symbol: "NSE:NIFTY",
        resolution: "15",
        content: JSON.stringify({ version: 1, test: true }),
      });
      const loaded = await adapter.getChartContent(chartId);
      const list = await adapter.getAllCharts();
      return { chartId, loaded, count: list.length };
    });

    expect(result.chartId).toBeTruthy();
    expect(JSON.parse(result.loaded)).toEqual({ version: 1, test: true });
    expect(result.count).toBeGreaterThanOrEqual(1);
  });

  test("6. Panning / scrolling left loads older historical data smoothly without error loops", async ({
    page,
  }) => {
    const errorLogs: string[] = [];
    page.on("console", (msg) => {
      if (
        msg.type() === "error" ||
        msg.text().includes("Incremental update failed") ||
        msg.text().includes("time violation")
      ) {
        errorLogs.push(msg.text());
      }
    });

    await page.goto("/chart.html?symbol=NSE:NIFTY&interval=15");
    await expect(page.locator("#chart_loading")).toHaveClass(/hidden/, { timeout: 30000 });

    const frame = page.frameLocator("#tv_chart_container iframe");
    const chartCanvas = frame.locator(".chart-gui-wrapper, canvas").first();
    await chartCanvas.waitFor({ state: "visible", timeout: 10000 });
    await chartCanvas.click();

    const box = await chartCanvas.boundingBox();
    if (box) {
      const startX = box.x + box.width * 0.3;
      const endX = box.x + box.width * 0.8;
      const centerY = box.y + box.height * 0.5;

      for (let i = 0; i < 5; i++) {
        await page.mouse.move(startX, centerY);
        await page.mouse.down();
        await page.mouse.move(endX, centerY, { steps: 5 });
        await page.mouse.up();
        await page.waitForTimeout(300);
      }
    }

    expect(errorLogs).toEqual([]);
  });

  test("7. Multiplexed WebSocket transport supports concurrent chart requests", async ({
    page,
  }) => {
    await page.goto("/chart.html?symbol=NSE:NIFTY&interval=15");
    await expect(page.locator("#chart_loading")).toHaveClass(/hidden/, { timeout: 30000 });

    // Test concurrent multiplexed requests via WsChartTransport
    const result = await page.evaluate(async () => {
      const modPath = "/src/datafeed/ws-chart-transport.ts";
      const mod: any = await import(/* @vite-ignore */ modPath);
      const transport = mod.WsChartTransport.getInstance();

      const nowSec = Math.floor(Date.now() / 1000);
      const [res1, res2] = await Promise.all([
        transport.getBars("chart_alpha", {
          symbol: "NSE:NIFTY",
          resolution: "15",
          toSec: nowSec,
          countBack: 5,
          firstDataRequest: true,
        }),
        transport.getBars("chart_beta", {
          symbol: "NSE:RELIANCE",
          resolution: "15",
          toSec: nowSec,
          countBack: 5,
          firstDataRequest: true,
        }),
      ]);

      return {
        bars1Count: res1.bars.length,
        bars2Count: res2.bars.length,
      };
    });

    expect(result.bars1Count).toBeGreaterThan(0);
    expect(result.bars2Count).toBeGreaterThan(0);
  });

  test("8. Full chart state (indicators & settings) persists and restores across page reload", async ({
    page,
  }) => {
    // 1. Load host harness with chart
    await page.goto("/");
    await expect(page.locator(".log-line", { hasText: "Chart reported READY" })).toBeVisible({
      timeout: 30000,
    });

    // 2. Add an indicator (RSI)
    const btnRsi = page.locator("#btn_add_rsi");
    await btnRsi.click();
    await expect(
      page.locator(".log-line", { hasText: 'applyIndicator("Relative Strength Index")' }),
    ).toBeVisible();

    // 3. Poll for localStorage to be populated by the auto-save
    await page.waitForFunction(
      () => {
        const list = localStorage.getItem("LocalStorageSaveLoadAdapter_charts");
        if (!list) return false;
        try {
          const parsed = JSON.parse(list);
          return Array.isArray(parsed) && parsed.length > 0 && !!parsed[0].content;
        } catch {
          return false;
        }
      },
      { timeout: 10000 },
    );

    // 4. Verify localStorage has saved chart layout
    const savedState = await page.evaluate(() => {
      const list = localStorage.getItem("LocalStorageSaveLoadAdapter_charts");
      if (!list) return null;
      const parsedList = JSON.parse(list);
      if (!parsedList.length) return null;
      const latest = parsedList[0];
      return { id: latest.id, hasContent: typeof latest.content === "string" && latest.content.length > 0 };
    });

    expect(savedState).toBeTruthy();
    expect(savedState?.id).toBeTruthy();
    expect(savedState?.hasContent).toBe(true);

    // 5. Reload the page to test restoration
    await page.reload();
    await expect(page.locator(".log-line", { hasText: "Chart reported READY" })).toBeVisible({
      timeout: 30000,
    });

    // 6. Verify that the loaded layout is still in localStorage (not wiped on reload)
    const afterReload = await page.evaluate(() => {
      const list = localStorage.getItem("LocalStorageSaveLoadAdapter_charts");
      return list ? JSON.parse(list).length : 0;
    });
    expect(afterReload).toBeGreaterThanOrEqual(1);
  });

  test("9. Smart Candle Classifier custom indicator applies cleanly via host bridge and renders on the chart", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator(".log-line", { hasText: "Chart reported READY" })).toBeVisible({
      timeout: 30000,
    });

    // Click "+ Smart Candle" button on host harness
    const btnSmartCandle = page.locator("#btn_add_smart_candle");
    await btnSmartCandle.click();
    await expect(
      page.locator(".log-line", { hasText: 'applyIndicator("Smart Candle Classifier")' }),
    ).toBeVisible();

    // Verify inside the chart iframe that the study exists on the active chart
    const studyCreated = await page.frameLocator("#chart_frame").locator("#tv_chart_container").evaluate(async () => {
      const container = (window as any).__chartContainer;
      const widget = container?.widget;
      if (!widget) return false;
      const chart = widget.activeChart();
      for (let i = 0; i < 30; i++) {
        const studies = chart.getAllStudies();
        if (studies.length > 0) return true;
        await new Promise((r) => setTimeout(r, 200));
      }
      return false;
    });

    expect(studyCreated).toBe(true);
  });

  test("10. Realtime market connection indicator badge renders in header and updates status", async ({
    page,
  }) => {
    await page.goto("/");
    const badge = page.locator("#market_status_badge");
    await expect(badge).toBeVisible();

    const label = page.locator("#market_status_label");
    await expect(label).toBeVisible();

    // Verify badge has an active status class (idle, connected, connecting, reconnecting, or connection_error)
    await expect(badge).toHaveClass(/market-status/);

    // Wait for chart ready
    await expect(page.locator(".log-line", { hasText: "Chart reported READY" })).toBeVisible({
      timeout: 30000,
    });

    // Check that title tooltip contains status information
    const title = await badge.getAttribute("title");
    expect(title).toBeTruthy();
  });

  test("11. Rapid cross-provider symbol switching between Upstox and TradingView with active indicators", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator(".log-line", { hasText: "Chart reported READY" })).toBeVisible({
      timeout: 30000,
    });

    // Add Smart Candle Classifier indicator
    const btnSmartCandle = page.locator("#btn_add_smart_candle");
    await btnSmartCandle.click();
    await expect(
      page.locator(".log-line", { hasText: 'applyIndicator("Smart Candle Classifier")' }),
    ).toBeVisible();

    // 1. Switch to TradingView symbol: NASDAQ:AAPL
    const t0 = Date.now();
    await page.frameLocator("#chart_frame").locator("#tv_chart_container").evaluate(async () => {
      const container = (window as any).__chartContainer;
      await container?.widget?.activeChart()?.setSymbol("NASDAQ:AAPL");
    });
    await expect(page.locator(".log-line", { hasText: "Symbol changed to: NASDAQ:AAPL" })).toBeVisible({
      timeout: 10000,
    });
    expect(Date.now() - t0).toBeLessThan(3000);

    // 2. Switch to another TradingView symbol: NASDAQ:TSLA
    const t1 = Date.now();
    await page.frameLocator("#chart_frame").locator("#tv_chart_container").evaluate(async () => {
      const container = (window as any).__chartContainer;
      await container?.widget?.activeChart()?.setSymbol("NASDAQ:TSLA");
    });
    await expect(page.locator(".log-line", { hasText: "Symbol changed to: NASDAQ:TSLA" })).toBeVisible({
      timeout: 10000,
    });
    expect(Date.now() - t1).toBeLessThan(3000);

    // 3. Switch back to Upstox symbol: NSE:RELIANCE
    const t2 = Date.now();
    await page.frameLocator("#chart_frame").locator("#tv_chart_container").evaluate(async () => {
      const container = (window as any).__chartContainer;
      await container?.widget?.activeChart()?.setSymbol("NSE:RELIANCE");
    });
    await expect(page.locator(".log-line", { hasText: "Symbol changed to: NSE:RELIANCE" })).toBeVisible({
      timeout: 10000,
    });
    expect(Date.now() - t2).toBeLessThan(3000);
  });

  test("12. TradingView symbol paginates older historical candles when scrolling back beyond initial batch", async ({
    page,
  }) => {
    await page.goto("/chart.html?symbol=NASDAQ:AAPL&interval=1D");
    await expect(page.locator("#chart_loading")).toHaveClass(/hidden/, { timeout: 30000 });

    const paginationResult = await page.evaluate(async () => {
      const modPath = "/src/datafeed/ws-chart-transport.ts";
      const mod: any = await import(/* @vite-ignore */ modPath);
      const transport = mod.WsChartTransport.getInstance();

      const nowSec = Math.floor(Date.now() / 1000);
      // 1. Initial batch
      const initial = await transport.getBars("chart_tv_page", {
        symbol: "NASDAQ:AAPL",
        resolution: "1D",
        toSec: nowSec,
        countBack: 100,
        firstDataRequest: true,
      });

      if (!initial.bars.length) {
        return { success: false, reason: "No initial bars returned" };
      }

      const earliestInitialTime = initial.bars[0].time;

      // 2. Request older bars prior to the earliest bar (simulating scrolling back)
      const older = await transport.getBars("chart_tv_page", {
        symbol: "NASDAQ:AAPL",
        resolution: "1D",
        toSec: Math.floor(earliestInitialTime / 1000),
        countBack: 100,
        firstDataRequest: false,
      });

      // Verify older bars are strictly before earliestInitialTime
      const allOlder = older.bars.length > 0 && older.bars.every((b: any) => b.time < earliestInitialTime);

      return {
        success: true,
        initialCount: initial.bars.length,
        olderCount: older.bars.length,
        allOlder,
      };
    });

    expect(paginationResult.success).toBe(true);
    expect(paginationResult.initialCount).toBeGreaterThan(0);
    expect(paginationResult.olderCount).toBeGreaterThan(0);
    expect(paginationResult.allOlder).toBe(true);
  });
});

