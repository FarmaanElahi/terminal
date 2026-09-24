# Zerodha Kite — Custom Indicator Engine Chrome Extension (MV3)

A Manifest V3 Chrome Extension that intercepts Zerodha Kite's TradingView Charting Library and injects the custom **Smart Candle Classifier** indicator via `custom_indicators_getter`.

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
                                                  and `window.tradingview_*`
                                                  at document_start
                                                                    |
                                                  Chains `custom_indicators_getter`
                                                  + Zerodha Studies (CPR, Camarilla)
                                                  + Smart Candle Classifier
```

### 1. `manifest.json` (Manifest V3)
* **Target Domains**: `*://kite.zerodha.com/*` and `*://tv.zerodha.com/*`
* **Execution Timing**: `"run_at": "document_start"`
* **Frame Injection**: `"all_frames": true` (Zerodha loads TradingView in an iframe on `tv.zerodha.com`)
* **Execution Context**: `"world": "MAIN"` for `injector.js`, allowing direct interception of `window.TradingView` and `window.tradingview_<hash>`.

### 2. The Interceptor Hook (`injector.js`)
* Traps `window.TradingView` and Zerodha's chart configuration object (`window.tradingview_<hash>`).
* Intercepts `options.getCustomIndicators` and `options.custom_indicators_getter`, cleanly merging Zerodha's indicators with **Smart Candle Classifier**:
  ```javascript
  const originalGetter = options.getCustomIndicators || options.custom_indicators_getter;
  const chainedGetter = function(PineJS) {
    const zerodhaPromise = originalGetter ? originalGetter.call(this, PineJS) : Promise.resolve([]);
    const myCustomPromise = getMyCustomStudies(PineJS);
    return Promise.allSettled([zerodhaPromise, myCustomPromise]).then(([zRes, myRes]) => [
      ...(zRes.status === "fulfilled" && Array.isArray(zRes.value) ? zRes.value : []),
      ...(myRes.status === "fulfilled" && Array.isArray(myRes.value) ? myRes.value : [])
    ]);
  };
  ```

---

## Injected Indicator: Smart Candle Classifier

* **10 Multi-Timeframe Moving Averages**: Configurable EMAs/SMAs with calendar-aligned higher timeframe aggregation.
* **Candle Classification (`bar_colorer`)**:
  * **High CB** (`#0000FF`): ATR breakout + high closing range or big daily move.
  * **CB** (`#2196F3`): ATR breakout with good quality open.
  * **Demand Candle** (`#4D9650`): EMA bounce on above-average volume.
  * **RMV Contraction** (`#787B86`): Volatility contraction via Range Multiverse Volatility.
  * **Poor Contraction** (`#550E0E`): Distribution candle on volume.
* **EMA Golden Cross Signals (`shapes`)**: Bullish short/long EMA crossovers.

---

## How to Install / Reload in Chrome

1. Open Chrome and navigate to `chrome://extensions/`.
2. Toggle on **Developer mode** in the top-right corner.
3. If already loaded, click the **Reload icon (↻)** on the **Zerodha Kite — Dynamic TradingView Indicator Engine** extension card.
4. Navigate to [kite.zerodha.com](https://kite.zerodha.com) and open any stock chart (TradingView mode).
5. Open the **Indicators (fx)** dialog — **Smart Candle Classifier** will appear in the indicator list!
