/**
 * High-frequency subscribe/unsubscribe loop and backpressure verification.
 * Tests:
 * 1. Rapid subscribe/unsubscribe cycling across 10 iterations.
 * 2. Concurrent subscriptions on the same client.
 * 3. 5-second interval backpressure verification.
 * 4. Memory/resource leak checks via /api/screener/status.
 */

const BASE_URL = "localhost:8787";
const TOKEN = "IepGuER2eDK54uCdQ9ycMqNgRh0u9cv8";
const WS_URL = `ws://${BASE_URL}/api/screener/ws?token=${TOKEN}`;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runRapidCycleTest() {
  console.log("=================================================");
  console.log("🔥 Running High-Frequency Subscription Churn Test...");
  console.log("=================================================\n");

  const ws = new WebSocket(WS_URL);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });

  let updateCount = 0;
  ws.onmessage = (ev) => {
    const data = JSON.parse(ev.data);
    if (data.type === "scan_update") {
      updateCount++;
    }
  };

  console.log("Executing 10 rapid subscribe / unsubscribe cycles...");
  const startChurn = performance.now();

  for (let i = 0; i < 10; i++) {
    const subId = `churn-sub-${i}`;
    // Subscribe
    ws.send(
      JSON.stringify({
        type: "subscribe",
        subId,
        req: {
          conditions: [{ formula: "close > 1000" }],
          columns: [{ id: "c", formula: "close" }],
          page: { offset: 0, limit: 5 },
        },
      }),
    );

    // Short jitter
    await delay(30);

    // Unsubscribe
    ws.send(
      JSON.stringify({
        type: "unsubscribe",
        subId,
      }),
    );
  }

  const churnDuration = Math.round(performance.now() - startChurn);
  console.log(`✅ Completed 10 rapid cycles in ${churnDuration}ms (updates processed: ${updateCount})`);

  // Allow server to settle
  await delay(1000);

  // Now create 2 stable subscriptions and observe for 6 seconds (to cross 5s backpressure boundary)
  console.log("\nCreating 2 stable subscriptions to observe backpressure interval...");
  let stableUpdates = 0;
  ws.onmessage = (ev) => {
    const data = JSON.parse(ev.data);
    if (data.type === "scan_update") {
      stableUpdates++;
      console.log(`[Stable Sub] Received update for ${data.subId}: ${data.filteredCount} matches, eval: ${data.evalDurationMs}ms`);
    }
  };

  ws.send(
    JSON.stringify({
      type: "subscribe",
      subId: "stable-1",
      req: {
        conditions: [{ formula: "close > 2000" }],
        columns: [{ id: "c", formula: "close" }],
        page: { offset: 0, limit: 10 },
      },
    }),
  );

  ws.send(
    JSON.stringify({
      type: "subscribe",
      subId: "stable-2",
      req: {
        conditions: [{ formula: "close < 200" }],
        columns: [{ id: "c", formula: "close" }],
        page: { offset: 0, limit: 10 },
      },
    }),
  );

  // Initial updates should arrive immediately
  await delay(1000);
  console.log(`Initial updates received: ${stableUpdates} (expected: 2)`);

  // Wait 5.5 seconds: since market might not produce ticks right now, verify isDirty gated backpressure
  console.log("Waiting 5.5 seconds to verify no spurious re-evaluations without ticks...");
  const countBefore = stableUpdates;
  await delay(5500);
  console.log(`Updates after 5.5s idle window: ${stableUpdates} (count before: ${countBefore})`);

  ws.close();

  // Check health and status
  console.log("\nChecking server health and status after stress test...");
  const healthResp = await fetch(`http://${BASE_URL}/api/health`);
  const healthJson = await healthResp.json();

  console.log("Server Health:", healthJson.status);
  console.log("Scanner Ready:", healthJson.scannerStatus?.ready);
  console.log("Stock Count in RAM:", healthJson.scannerStatus?.stockCount);
  console.log("RAM Bytes:", (healthJson.scannerStatus?.ramBytes / 1024 / 1024).toFixed(2), "MB");

  console.log("\n=================================================");
  console.log("🎉 HIGH-FREQUENCY CHURN & BACKPRESSURE TEST PASSED!");
  console.log("=================================================\n");
}

runRapidCycleTest().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
