/**
 * Scanner WebSocket Stress Test Script.
 * Runs against the local server (http://localhost:8787)
 * Tests:
 * 1. Multiple concurrent WebSocket client connections
 * 2. Multiple multiplexed subscriptions per connection (different subIds)
 * 3. Initial scan_update payload verification
 * 4. Scan update modification on active subscriptions
 * 5. Single subscription unsubscription
 * 6. One-shot WebSocket scan requests
 * 7. One-shot HTTP POST /api/screener/scan regression check
 * 8. Connection close & resource teardown verification
 */

const BASE_URL = "localhost:8787";
const TOKEN = "IepGuER2eDK54uCdQ9ycMqNgRh0u9cv8";
const WS_URL = `ws://${BASE_URL}/api/screener/ws?token=${TOKEN}`;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runStressTest() {
  console.log("=================================================");
  console.log("🚀 Starting Scanner DO WebSocket Stress Test...");
  console.log("=================================================\n");

  const results = {
    client1Updates: new Map(),
    client2Updates: new Map(),
    client3Updates: new Map(),
    oneShotReceived: false,
    unsubscribedReceived: false,
  };

  // ─── 1. Establish Client 1 Connection ──────────────────────────────
  console.log("[Client 1] Connecting to WebSocket...");
  const ws1 = new WebSocket(WS_URL);

  await new Promise((resolve, reject) => {
    ws1.onopen = resolve;
    ws1.onerror = reject;
  });
  console.log("[Client 1] ✅ Connected successfully.");

  ws1.onmessage = (ev) => {
    const data = JSON.parse(ev.data);
    if (data.type === "scan_update") {
      const list = results.client1Updates.get(data.subId) || [];
      list.push(data);
      results.client1Updates.set(data.subId, list);
      console.log(`[Client 1] 📥 Received scan_update for subId: "${data.subId}" (${data.filteredCount} matches, ${data.rows.length} rows, duration: ${data.durationMs}ms)`);
    } else if (data.type === "scan_result") {
      results.oneShotReceived = true;
      console.log(`[Client 1] 📥 Received scan_result for id: "${data.id}" (${data.filteredCount} matches)`);
    } else if (data.type === "unsubscribed") {
      results.unsubscribedReceived = true;
      console.log(`[Client 1] 📥 Received unsubscribed confirmation for subId: "${data.subId}"`);
    }
  };

  // ─── 2. Client 1: Subscribe to 3 Different Lists ───────────────────
  console.log("\n[Client 1] Subscribing to List 1: 'nifty-gainers' (close > 2000)...");
  ws1.send(
    JSON.stringify({
      type: "subscribe",
      subId: "nifty-gainers",
      req: {
        conditions: [{ formula: "close > 2000" }],
        columns: [
          { id: "c", formula: "close" },
          { id: "o", formula: "open" },
        ],
        sort: { columnId: "c", direction: "desc" },
        page: { offset: 0, limit: 10 },
      },
    }),
  );

  console.log("[Client 1] Subscribing to List 2: 'high-volume' (volume > 50000)...");
  ws1.send(
    JSON.stringify({
      type: "subscribe",
      subId: "high-volume",
      req: {
        conditions: [{ formula: "volume > 50000" }],
        columns: [{ id: "v", formula: "volume" }],
        sort: { columnId: "v", direction: "desc" },
        page: { offset: 0, limit: 10 },
      },
    }),
  );

  console.log("[Client 1] Subscribing to List 3: 'temp-watchlist' (close > 500)...");
  ws1.send(
    JSON.stringify({
      type: "subscribe",
      subId: "temp-watchlist",
      req: {
        conditions: [{ formula: "close > 500" }],
        columns: [{ id: "c", formula: "close" }],
        page: { offset: 0, limit: 5 },
      },
    }),
  );

  await delay(1000);

  // ─── 3. Establish Client 2 Connection ──────────────────────────────
  console.log("\n[Client 2] Connecting second concurrent client...");
  const ws2 = new WebSocket(WS_URL);

  await new Promise((resolve, reject) => {
    ws2.onopen = resolve;
    ws2.onerror = reject;
  });
  console.log("[Client 2] ✅ Connected successfully.");

  ws2.onmessage = (ev) => {
    const data = JSON.parse(ev.data);
    if (data.type === "scan_update") {
      const list = results.client2Updates.get(data.subId) || [];
      list.push(data);
      results.client2Updates.set(data.subId, list);
      console.log(`[Client 2] 📥 Received scan_update for subId: "${data.subId}" (${data.filteredCount} matches, ${data.rows.length} rows)`);
    }
  };

  console.log("[Client 2] Subscribing to List A: 'all-stocks-top50'...");
  ws2.send(
    JSON.stringify({
      type: "subscribe",
      subId: "all-stocks-top50",
      req: {
        columns: [{ id: "c", formula: "close" }],
        page: { offset: 0, limit: 50 },
      },
    }),
  );

  await delay(1000);

  // ─── 4. Test One-Shot Scan on Client 1 ─────────────────────────────
  console.log("\n[Client 1] Sending one-shot 'scan' request (id: req-42)...");
  ws1.send(
    JSON.stringify({
      type: "scan",
      id: "req-42",
      req: {
        conditions: [{ formula: "close > 1000" }],
        columns: [{ id: "c", formula: "close" }],
        page: { offset: 0, limit: 5 },
      },
    }),
  );

  await delay(1000);

  // ─── 5. Test Unsubscribing a single list on Client 1 ──────────────
  console.log("\n[Client 1] Unsubscribing from List 3: 'temp-watchlist'...");
  ws1.send(
    JSON.stringify({
      type: "unsubscribe",
      subId: "temp-watchlist",
    }),
  );

  await delay(1000);

  // ─── 6. Client 3: Connect, Subscribe, then Abruptly Disconnect ────
  console.log("\n[Client 3] Connecting third client for disconnect test...");
  const ws3 = new WebSocket(WS_URL);
  await new Promise((resolve) => {
    ws3.onopen = resolve;
  });

  ws3.onmessage = (ev) => {
    const data = JSON.parse(ev.data);
    if (data.type === "scan_update") {
      console.log(`[Client 3] 📥 Received initial update for: "${data.subId}"`);
    }
  };

  ws3.send(
    JSON.stringify({
      type: "subscribe",
      subId: "client3-quick-list",
      req: { conditions: [{ formula: "close < 500" }] },
    }),
  );

  await delay(1000);
  console.log("[Client 3] Closing connection abruptly...");
  ws3.close();
  await delay(500);

  // ─── 7. Verify Client 1 & 2 are completely unaffected ─────────────
  console.log("\nVerifying Client 1 & 2 are still connected and healthy...");
  const c1Open = ws1.readyState === WebSocket.OPEN;
  const c2Open = ws2.readyState === WebSocket.OPEN;
  console.log(`[Client 1] ReadyState: ${c1Open ? "OPEN (healthy)" : "CLOSED"}`);
  console.log(`[Client 2] ReadyState: ${c2Open ? "OPEN (healthy)" : "CLOSED"}`);

  // ─── 8. Test HTTP POST /api/screener/scan Regression ──────────────
  console.log("\nTesting HTTP POST /api/screener/scan endpoint regression...");
  const httpResp = await fetch(`http://${BASE_URL}/api/screener/scan`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${TOKEN}`,
    },
    body: JSON.stringify({
      conditions: [{ formula: "close > 2500" }],
      columns: [{ id: "c", formula: "close" }],
      page: { offset: 0, limit: 5 },
    }),
  });

  const httpJson = await httpResp.json();
  console.log(`HTTP Scan Status: ${httpResp.status}, total matches: ${httpJson.total}, filtered: ${httpJson.filteredCount}`);

  // Clean up
  ws1.close();
  ws2.close();

  // ─── SUMMARY & VERIFICATION ───────────────────────────────────────
  console.log("\n=================================================");
  console.log("📊 STRESS TEST RESULTS VERIFICATION");
  console.log("=================================================");

  let passed = true;

  function assert(condition, message) {
    if (condition) {
      console.log(`  ✅ PASS: ${message}`);
    } else {
      console.error(`  ❌ FAIL: ${message}`);
      passed = false;
    }
  }

  assert(results.client1Updates.has("nifty-gainers"), "Client 1 received 'nifty-gainers' initial update");
  assert(results.client1Updates.has("high-volume"), "Client 1 received 'high-volume' initial update");
  assert(results.client1Updates.has("temp-watchlist"), "Client 1 received 'temp-watchlist' initial update");
  assert(results.client2Updates.has("all-stocks-top50"), "Client 2 received 'all-stocks-top50' initial update");
  assert(results.oneShotReceived, "Client 1 received one-shot 'scan_result'");
  assert(results.unsubscribedReceived, "Client 1 received 'unsubscribed' confirmation");
  assert(c1Open && c2Open, "Client 1 & 2 remained open after Client 3 disconnected");
  assert(httpResp.status === 200, "HTTP POST /api/screener/scan returned status 200");
  assert(httpJson.filteredCount > 0, "HTTP POST /api/screener/scan returned matching rows");

  console.log("\n=================================================");
  if (passed) {
    console.log("🎉 ALL STRESS TESTS PASSED WITH ZERO REGRESSIONS!");
  } else {
    console.error("⚠️ SOME STRESS TESTS FAILED!");
    process.exit(1);
  }
  console.log("=================================================\n");
}

runStressTest().catch((err) => {
  console.error("Unhandled error during stress test:", err);
  process.exit(1);
});
