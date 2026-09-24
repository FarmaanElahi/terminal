# Zerodha Kite — Custom Indicator Engine Chrome Extension (MV3)

A Manifest V3 Chrome Extension that intercepts Zerodha Kite's TradingView Charting Library and injects dynamic custom Pine Script indicators via `custom_indicators_getter`.

---

## Architecture Overview

```
                      +---------------------------------------+
                      |   Zerodha Kite Page / tv.zerodha.com  |
                      +---------------------------------------+
                                          |
                +-------------------------+-------------------------+
                |                                                   |
       [ISOLATED World]                                      [MAIN World]
    `bridge-isolated.js`                                   `injector.js`
  (chrome.storage / runtime)                            (window.TradingView)
                |                                                   |
                +-------- window.postMessage("...") <---------------+
                                                                    |
                                                  Traps `TradingView.widget`
                                                  at document_start
                                                                    |
                                                  Chains `custom_indicators_getter`
                                                  + Zerodha Studies (CPR, Camarilla)
                                                  + Custom PineJS Studies
```

### 1. `manifest.json` (Manifest V3)
* **Target Domains**: `*://kite.zerodha.com/*` and `*://tv.zerodha.com/*`
* **Execution Timing**: `"run_at": "document_start"`
* **Frame Injection**: `"all_frames": true` (Zerodha loads TradingView in an iframe on `tv.zerodha.com`)
* **Execution Context**: `"world": "MAIN"` for `injector.js`, allowing direct interception of `window.TradingView`.

### 2. The Interceptor Hook (`injector.js`)
* Traps `window.TradingView` using `Object.defineProperty` as soon as the script tag begins loading.
* Traps `TradingView.widget` constructor before Zerodha's chart instantiation code runs.
* Intercepts `options.custom_indicators_getter` and merges Zerodha's indicators with custom PineJS studies:
  ```javascript
  const originalGetter = options.custom_indicators_getter;
  options.custom_indicators_getter = function(PineJS) {
    const zerodhaPromise = originalGetter ? originalGetter(PineJS) : Promise.resolve([]);
    const myCustomPromise = getMyCustomStudies(PineJS);
    return Promise.allSettled([zerodhaPromise, myCustomPromise]).then(([zRes, myRes]) => [
      ...(zRes.status === "fulfilled" && Array.isArray(zRes.value) ? zRes.value : []),
      ...(myRes.status === "fulfilled" && Array.isArray(myRes.value) ? myRes.value : [])
    ]);
  };
  ```

---

## Included Indicators

1. **Breakout (5% & >100Cr Turnover)**:
   * **Bar Coloring**: Automatically paints breakout bars in blue (`#2962FF`) via a native `bar_colorer` plot.
   * **Shape Label**: Draws a blue label below the bar with black text `🔥 5% >100Cr` via a native `shapes` plot (`shape_label_up`).
   * **Customizable Inputs**: Directly adjustable in TradingView's settings modal (`Min % Price Move`, `Min Turnover (Crore)`).
2. **Dynamic Trend Ribbon**:
   * Dual EMA ribbon (Fast EMA 10 in green, Slow EMA 30 in red).

---

## How to Install in Chrome

1. Open Chrome and navigate to `chrome://extensions/`.
2. Toggle on **Developer mode** in the top-right corner.
3. Click **Load unpacked**.
4. Select the `extensions/kite-indicator-engine/` folder.
5. Navigate to [kite.zerodha.com](https://kite.zerodha.com) and open any stock chart (TradingView mode).
6. Open the **Indicators (fx)** dialog — your custom studies appear in the list alongside Zerodha's built-in indicators!
