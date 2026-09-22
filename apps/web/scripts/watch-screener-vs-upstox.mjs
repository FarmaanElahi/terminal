#!/usr/bin/env node

/**
 * Watcher script to compare live quotes side-by-side:
 * 1. Screener API (terminal-web.devfarmaan.workers.dev/api/screener/scan)
 * 2. Upstox V3 Market Quote REST API (live direct from broker)
 * 3. TradingView India Screener (15-min delayed baseline)
 *
 * Usage:
 *   node scripts/watch-screener-vs-upstox.mjs [--token-file=/path/to/token.txt] [--symbols=NSE:RELIANCE,NSE:PCJEWELLER] [--interval=5]
 *
 * NOTE: Token is read directly from file and NEVER logged or exposed.
 */

import fs from 'fs';
import path from 'path';
import os from 'os';

// ─── Parse CLI Args ─────────────────────────────────────────────────────────

const args = process.argv.slice(2);
function getArg(name, defaultValue) {
  for (const a of args) {
    if (a.startsWith(`--${name}=`)) return a.slice(name.length + 3);
  }
  return defaultValue;
}

const intervalSec = parseInt(getArg('interval', '7'), 10);
const rawSymbolsArg = getArg('symbols', 'NSE:RELIANCE,NSE:PCJEWELLER,NSE:KALYANKJIL,NSE:GENESYS,NSE:OPTIEMUS');
const symbolsToWatch = rawSymbolsArg.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);

// Token resolution paths
const customTokenFile = getArg('token-file', null);
const candidatePaths = [
  customTokenFile,
  '/tmp/upstox_token.txt',
  path.resolve(process.cwd(), '.upstox_token'),
  path.resolve(os.homedir(), '.upstox_token'),
].filter(Boolean);

let upstoxToken = null;
let resolvedTokenPath = null;

for (const p of candidatePaths) {
  if (fs.existsSync(p)) {
    try {
      const content = fs.readFileSync(p, 'utf-8').trim();
      if (content.length > 0) {
        upstoxToken = content;
        resolvedTokenPath = p;
        break;
      }
    } catch {
      // Ignore read errors
    }
  }
}

if (!upstoxToken) {
  console.error('\n❌ ERROR: Upstox token file not found.');
  console.error('Please write your Upstox access token into one of the following locations:');
  console.error('  1. /tmp/upstox_token.txt  (e.g.: echo "YOUR_TOKEN" > /tmp/upstox_token.txt)');
  console.error('  2. apps/web/.upstox_token');
  console.error('  3. Or pass --token-file=/path/to/file\n');
  process.exit(1);
}

console.log(`\n🔑 Loaded token from: ${resolvedTokenPath} (${upstoxToken.length} characters)`);
console.log(`📊 Watching symbols: ${symbolsToWatch.join(', ')}`);
console.log(`⏱️  Refresh interval: ${intervalSec}s (Press Ctrl+C to stop)\n`);

// ─── Resolve Instrument Keys (<EXCH>_EQ|<ISIN>) ─────────────────────────────

async function resolveInstrumentKeys(symbols) {
  const resp = await fetch('https://scanner.tradingview.com/india/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      symbols: { tickers: symbols },
      columns: ['name', 'isin'],
    }),
  });

  const json = await resp.json();
  const map = new Map(); // symbol -> instrumentKey

  if (Array.isArray(json.data)) {
    for (const item of json.data) {
      const s = item.s;
      const isin = item.d?.[1];
      if (isin) {
        const exch = s.split(':')[0] || 'NSE';
        map.set(s, `${exch}_EQ|${isin.trim()}`);
      }
    }
  }
  return map;
}

// ─── Fetchers ───────────────────────────────────────────────────────────────

const SCREENER_API = 'https://terminal-web.devfarmaan.workers.dev/api/screener/scan';

async function fetchFromScreener(symbols) {
  try {
    const t0 = Date.now();
    const resp = await fetch(SCREENER_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        market: 'india',
        symbols,
        columns: [{ id: '_last', formula: 'C' }, { id: '_chg', formula: '(C - C.1) / C.1 * 100' }],
      }),
    });
    const json = await resp.json();
    const duration = Date.now() - t0;
    const map = new Map();
    if (Array.isArray(json.rows)) {
      for (const row of json.rows) {
        map.set(row.symbol, {
          price: row.values?.[0] ?? null,
          chg: row.values?.[1] ?? null,
        });
      }
    }
    return { map, source: json.source ?? 'unknown', ageMs: json.snapshotAgeMs ?? 0, duration };
  } catch (err) {
    return { map: new Map(), source: 'error', ageMs: 0, duration: 0, error: err.message };
  }
}

async function fetchFromUpstox(instrumentKeysMap) {
  try {
    const keys = Array.from(instrumentKeysMap.values());
    const encodedKeys = keys.map((k) => encodeURIComponent(k)).join(',');
    const url = `https://api.upstox.com/v3/market-quote/quotes?instrument_key=${encodedKeys}`;

    const resp = await fetch(url, {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${upstoxToken}`,
      },
    });

    if (!resp.ok) {
      return { map: new Map(), error: `HTTP ${resp.status}: ${await resp.text()}` };
    }

    const json = await resp.json();
    const map = new Map(); // symbol -> { ltp, tradeTime, volume }
    const keyToSym = new Map(Array.from(instrumentKeysMap.entries()).map(([s, k]) => [k, s]));

    if (json.data) {
      for (const [keyOrName, row] of Object.entries(json.data)) {
        const tokenKey = row.instrument_token || keyOrName;
        const sym = keyToSym.get(tokenKey);
        if (sym) {
          const ltp = row.last_price ?? row.ohlc?.close ?? null;
          let chg = null;
          if (typeof row.prev_close_price === 'number' && row.prev_close_price > 0 && typeof ltp === 'number') {
            chg =
              typeof row.net_change === 'number'
                ? (row.net_change / row.prev_close_price) * 100
                : ((ltp - row.prev_close_price) / row.prev_close_price) * 100;
          }
          map.set(sym, {
            ltp,
            chg,
            tradeTime: row.last_trade_time ? new Date(Number(row.last_trade_time)).toLocaleTimeString() : 'N/A',
            volume: row.volume ?? 0,
          });
        }
      }
    }
    return { map };
  } catch (err) {
    return { map: new Map(), error: err.message };
  }
}

async function fetchFromTradingView(symbols) {
  try {
    const resp = await fetch('https://scanner.tradingview.com/india/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbols: { tickers: symbols },
        columns: ['close', 'change', 'last_bar_update_time'],
      }),
    });
    const json = await resp.json();
    const map = new Map();
    if (Array.isArray(json.data)) {
      for (const item of json.data) {
        map.set(item.s, {
          close: item.d?.[0] ?? null,
          change: item.d?.[1] ?? null,
          updateTime: item.d?.[2] ? new Date(item.d[2] * 1000).toLocaleTimeString() : 'N/A',
        });
      }
    }
    return { map };
  } catch {
    return { map: new Map() };
  }
}

// ─── Main Polling Loop ──────────────────────────────────────────────────────

function fmtPriceChg(price, chg) {
  if (price === null || price === undefined) return 'N/A';
  const pStr = price.toFixed(2);
  if (chg === null || chg === undefined) return pStr;
  const sign = chg >= 0 ? '+' : '';
  return `${pStr} (${sign}${chg.toFixed(2)}%)`;
}

async function main() {
  console.log('Resolving Upstox instrument keys for symbols...');
  const instrumentKeysMap = await resolveInstrumentKeys(symbolsToWatch);
  console.log(`Resolved ${instrumentKeysMap.size} / ${symbolsToWatch.length} keys.\n`);

  let iteration = 1;

  async function poll() {
    const timeStr = new Date().toLocaleTimeString();
    process.stdout.write(`\r[${timeStr}] Fetching tick #${iteration}...`);

    const [screenerRes, upstoxRes, tvRes] = await Promise.all([
      fetchFromScreener(symbolsToWatch),
      fetchFromUpstox(instrumentKeysMap),
      fetchFromTradingView(symbolsToWatch),
    ]);

    console.clear();
    console.log(`==================================================================================================================`);
    console.log(` 🕒 ${new Date().toLocaleTimeString()} (Tick #${iteration}) | Screener Source: [ ${screenerRes.source.toUpperCase()} ] | Age: ${screenerRes.ageMs}ms | Round-trip: ${screenerRes.duration}ms`);
    console.log(`==================================================================================================================`);

    if (upstoxRes.error) {
      console.warn(`⚠️  Upstox API Error: ${upstoxRes.error}`);
    }

    const rows = [];
    for (const sym of symbolsToWatch) {
      const scr = screenerRes.map.get(sym);
      const ups = upstoxRes.map.get(sym);
      const tv = tvRes.map.get(sym);

      let matchStatus = '❓';
      let diffLtp = 'N/A';
      let diffChg = 'N/A';

      if (scr?.price !== null && ups?.ltp !== null && scr?.price !== undefined && ups?.ltp !== undefined) {
        const dPrice = Math.abs(scr.price - ups.ltp);
        const dChg = scr?.chg !== null && ups?.chg !== null ? Math.abs(scr.chg - ups.chg) : null;

        diffLtp = dPrice < 0.001 ? '0.00' : (scr.price - ups.ltp).toFixed(2);
        diffChg = dChg !== null ? (dChg < 0.005 ? '0.00%' : `${(scr.chg - ups.chg).toFixed(2)}%`) : 'N/A';

        if (dPrice < 0.05 && (dChg === null || dChg < 0.05)) {
          matchStatus = '✅ LIVE MATCH';
        } else if (tv?.close !== null && tv?.close !== undefined && Math.abs(scr.price - tv.close) < 0.05) {
          matchStatus = '⚠️ DELAYED TV';
        } else {
          matchStatus = `❌ DIFF`;
        }
      }

      rows.push({
        Symbol: sym,
        'Screener (API)': fmtPriceChg(scr?.price, scr?.chg),
        'Upstox (Live)': fmtPriceChg(ups?.ltp, ups?.chg),
        'TV (Delayed)': fmtPriceChg(tv?.close, tv?.change),
        'Diff LTP': diffLtp,
        'Diff %Chg': diffChg,
        'Match Status': matchStatus,
        'Upstox Time': ups?.tradeTime ?? 'N/A',
      });
    }

    console.table(rows);
    iteration++;
  }

  await poll();
  setInterval(poll, intervalSec * 1000);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
