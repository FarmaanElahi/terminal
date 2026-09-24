# How to Monkey-Patch Zerodha Kite for Custom TradingView Indicators

This guide documents the technical discoveries, hook mechanisms, and monkey-patching architecture used to intercept Zerodha Kite's TradingView charts and inject custom indicators.

---

## 1. The Target Environment & Challenges

### The Environment
- **Platform**: Zerodha Kite (`kite.zerodha.com`)
- **Chart Subsystem**: TradingView Charting Library (version ~3.6.31)
- **Host Domain for Charts**: `tv.zerodha.com` (embedded in an `<iframe>` inside Kite)

### Why Standard Methods Fail
1. **Isolated World Content Scripts cannot reach page globals**: A standard Chrome extension content script runs in an isolated JS context (`ISOLATED` world). It cannot hook `window.TradingView` or interact with page-level constructors.
2. **Missing `TradingView.widget` global instance**: On Kite, `window.TradingView` only contains a minimal `{ version: function }` object. The chart is not instantiated via a simple global `window.tvWidget = new TradingView.widget(...)` call.
3. **Dynamic container naming**: Zerodha generates dynamic hashed globals on the window object (e.g., `window.tradingview_eea04`, `window.tradingview_38b1a`).
4. **Custom naming of indicator getters**: Standard TradingView documentation specifies `custom_indicators_getter`. Zerodha's wrapper internally uses **`getCustomIndicators`** as the property name on its configuration object.
5. **Existing Zerodha indicators**: Kite provides its own built-in studies (such as CPR and Camarilla). Simply replacing the getter breaks Zerodha's existing indicator suite.

---

## 2. Chrome Extension Configuration (MV3)

To execute early enough and in the right execution context, `manifest.json` requires:

```json
{
  "manifest_version": 3,
  "name": "Zerodha Kite — Dynamic TradingView Indicator Engine",
  "content_scripts": [
    {
      "matches": [
        "*://kite.zerodha.com/*",
        "*://tv.zerodha.com/*"
      ],
      "js": ["injector.js"],
      "run_at": "document_start",
      "all_frames": true,
      "world": "MAIN"
    },
    {
      "matches": [
        "*://kite.zerodha.com/*",
        "*://tv.zerodha.com/*"
      ],
      "js": ["bridge-isolated.js"],
      "run_at": "document_start",
      "all_frames": true
    }
  ]
}
```

### Critical Keys:
- **`"world": "MAIN"`**: Executes directly inside the page's execution context where `window.TradingView` and Zerodha's scripts live.
- **`"all_frames": true`**: Charts run inside `tv.zerodha.com` iframes. If this is false, only the top Kite dashboard is injected and the chart iframe is missed.
- **`"run_at": "document_start"`**: Runs before any Zerodha inline or external `<script>` executes.

---

## 3. The Monkey-Patching Strategy

```
                                [tv.zerodha.com iframe]
                                           |
                      injector.js loads at document_start
                                           |
                 +-------------------------+-------------------------+
                 |                                                   |
      Hook 1: window.TradingView                          Hook 2: window.tradingview_*
  Object.defineProperty(window, "TradingView")        Object.defineProperty(window, containerId)
                 |                                                   |
     Traps TradingView.widget                             Intercepts Zerodha chart options
                 |                                                   |
                 +-------------------------+-------------------------+
                                           |
                          Hook 3: The Indicator Chaining Proxy
                     options.getCustomIndicators & custom_indicators_getter
                                           |
                             Calls original Zerodha getter (t)
                                           +
                             Evaluates custom study factories
                                           |
                       Promise.allSettled([Zerodha, Custom])
                                           |
                               Returns merged array:
                     [...ZerodhaStudies, ...CustomStudies]
                                           |
                               TradingView initializes
                 (Custom studies appear in 'Indicators' fx modal)
```

---

## 4. Detailed Hook Implementation

### Hook 1: Trapping `window.TradingView` and `TradingView.widget`

Before Zerodha's scripts load, we define a property trap on `window.TradingView`:

```javascript
let _tv = window.TradingView;

Object.defineProperty(window, "TradingView", {
  configurable: true,
  enumerable: true,
  get() {
    return _tv;
  },
  set(val) {
    _tv = val;
    if (_tv) {
      hookTradingView(_tv);
    }
  },
});

function hookTradingView(tv) {
  if (!tv || typeof tv !== "object" || tv.__kiteHooked) return;
  tv.__kiteHooked = true;

  let _widget = tv.widget;
  Object.defineProperty(tv, "widget", {
    configurable: true,
    enumerable: true,
    get() {
      return _widget;
    },
    set(newWidget) {
      _widget = wrapWidgetConstructor(newWidget);
    },
  });

  if (_widget) {
    _widget = wrapWidgetConstructor(_widget);
  }
}
```

---

### Hook 2: Trapping Zerodha's Chart Options Object (`window.tradingview_*`)

Zerodha creates a global configuration object named with a hash (e.g. `tradingview_eea04`):

```javascript
function trapContainerProperty(containerId) {
  if (!containerId || window["__trapped_" + containerId]) return;
  window["__trapped_" + containerId] = true;

  let _val = window[containerId];
  if (_val && typeof _val === "object") {
    hookOptionsObject(_val);
  }

  try {
    Object.defineProperty(window, containerId, {
      configurable: true,
      enumerable: true,
      get() {
        return _val;
      },
      set(newVal) {
        _val = newVal;
        if (_val && typeof _val === "object") {
          hookOptionsObject(_val);
        }
      },
    });
  } catch (e) {}
}

function scanAndTrap() {
  // 1. Scan window properties
  for (const key of Object.keys(window)) {
    if (/^tradingview_[a-zA-Z0-9]+$/.test(key)) {
      trapContainerProperty(key);
    }
  }

  // 2. Scan DOM elements
  if (typeof document !== "undefined") {
    const els = document.querySelectorAll('[id^="tradingview_"]');
    for (const el of els) {
      if (el && el.id) trapContainerProperty(el.id);
    }
  }
}

// Immediate scan + high frequency micro-poll for the first 12 seconds
scanAndTrap();
const startupScanInterval = setInterval(scanAndTrap, 50);
setTimeout(() => clearInterval(startupScanInterval), 12000);
```

---

### Hook 3: Chaining the Indicators Getter (`getCustomIndicators` & `custom_indicators_getter`)

When the options object is trapped, we replace the getter function. Note that Zerodha defines it as `getCustomIndicators`, but TradingView internally checks `custom_indicators_getter`. We bind **both**:

```javascript
function hookOptionsObject(opts) {
  if (!opts || typeof opts !== "object" || opts.__kiteHooked) return;
  opts.__kiteHooked = true;

  // Zerodha calls it getCustomIndicators; TradingView calls it custom_indicators_getter
  const originalGetter = opts.getCustomIndicators || opts.custom_indicators_getter;

  const chainedGetter = function (PineJS) {
    // 1. Call Zerodha's original getter (preserves CPR, Camarilla, etc.)
    const zerodhaPromise =
      typeof originalGetter === "function"
        ? Promise.resolve().then(() => originalGetter.call(this, PineJS))
        : Promise.resolve([]);

    // 2. Resolve custom indicators
    const myCustomPromise = Promise.resolve().then(() => getMyCustomStudies(PineJS));

    // 3. Merge both safely via Promise.allSettled
    return Promise.allSettled([zerodhaPromise, myCustomPromise]).then(([zRes, myRes]) => {
      const zList = zRes.status === "fulfilled" && Array.isArray(zRes.value) ? zRes.value : [];
      const myList = myRes.status === "fulfilled" && Array.isArray(myRes.value) ? myRes.value : [];

      if (zRes.status === "rejected") {
        console.warn("[KiteIndicatorEngine] Zerodha indicators getter threw:", zRes.reason);
      }

      return [...zList, ...myList];
    });
  };

  // Crucial: assign to BOTH keys
  opts.getCustomIndicators = chainedGetter;
  opts.custom_indicators_getter = chainedGetter;
}
```

---

## 5. Critical TradingView Metainfo Contract

TradingView Charting Library versions (specifically v3.6.31 as used on Kite) enforce strict requirements on study `metainfo`. Omitting these causes fatal unhandled promise rejections inside the library.

### The `format` Object Requirement
When inserting a study, TradingView calls `tk._tryCreateFormatter`, which inspects `metainfo.format.type`. If `format` is undefined, TradingView crashes with:
```
TypeError: Cannot read properties of undefined (reading 'type') at tk._tryCreateFormatter
```
**Fix:** Every study metainfo object MUST define:
```javascript
format: {
  type: "inherit" // or "price", "percent"
},
precision: 2
```

### Essential Metainfo Fields:
```javascript
{
  _metainfoVersion: 51,
  id: "StudyIdentifier@tv-basicstudies-1",
  name: "Human Readable Name",
  description: "Human Readable Description",
  shortDescription: "Short Label",
  is_price_study: true,        // true = overlay on price, false = separate pane
  linkedToSeries: true,        // locks price scale to main series
  isCustomIndicator: true,     // indicates non-built-in indicator
  format: { type: "inherit" }, // REQUIRED to avoid _tryCreateFormatter crash
  precision: 2,                // REQUIRED
  plots: [ ... ],              // Output definitions (line, shapes, bar_colorer)
  defaults: { ... },           // Default styles, inputs, palettes
  inputs: [ ... ]              // User adjustable parameters in settings modal
}
```

---

## 6. Widget Instance Discovery & Programmatic Control

To interact with the chart post-instantiation (e.g. for auto-applying studies or receiving commands from the popup):

```javascript
function findActiveWidget() {
  if (window.__kiteActiveWidget && typeof window.__kiteActiveWidget.activeChart === "function") {
    return window.__kiteActiveWidget;
  }

  for (const key of Object.keys(window)) {
    if (/^tradingview_[a-zA-Z0-9]+$/.test(key)) {
      const candidate = window[key];
      if (candidate && (typeof candidate.activeChart === "function" || typeof candidate.chart === "function")) {
        window.__kiteActiveWidget = candidate;
        window.__kiteWidgetKey = key;
        return candidate;
      }
    }
  }

  return null;
}
```

### Auto-Applying a Study:
```javascript
widgetInstance.onChartReady(() => {
  const chart = widgetInstance.activeChart();
  chart.createStudy("Smart Candle Classifier", false, false);
});
```

---

## 7. Next Step: Transition from JS to Dynamic Pine Script Engine

With the injection pipeline verified:
1. **Current State**: Hand-crafted JavaScript study object returned to `custom_indicators_getter(PineJS)`.
2. **Next State**:
   - Accept raw Pine Script source code (`study(...)` or `indicator(...)`).
   - Run the script through a Pine Script to PineJS AST transpiler/compiler.
   - The transpiler generates:
     1. The `metainfo` JSON structure (parsed from `indicator()`, `plot()`, `input()`, etc.).
     2. The `constructor` with `this.main = function(ctx, inputCallback) { ... }` executing standard `PineJS.Std` math and series operations.
   - The compiled JavaScript is registered dynamically and injected directly into Zerodha Kite charts via this exact monkey-patching pipe.
