# How Patching is Done for Each Broker

This document details how broker-specific TradingView Charting Library monkey patching is architected and executed within the extension.

---

## 1. Overview & Architecture Pattern

Brokers that provide TradingView charts embed customized builds of the TradingView Charting Library (typically versions between 1.x and 3.x). Because these charts run inside third-party contexts and iframes, standard extensions cannot modify them through normal DOM manipulation.

Instead, we use a **MAIN-world `document_start` monkey-patching pipeline**:

```
+-------------------------------------------------------------------------+
| Broker Page / Chart Iframe (MAIN Execution World)                       |
+-------------------------------------------------------------------------+
                                    |
      1. Content Script executes at `document_start` before broker JS
                                    |
      2. Broker Patcher (`src/pine/brokers/<broker>.ts`) activates
                                    |
      3. Global traps intercept window.TradingView & container options
                                    |
      4. `custom_indicators_getter` / `getCustomIndicators` is chained
                                    |
      5. Custom PineJS studies (e.g. `MAs`) are registered
                                    |
      6. Broker loads TradingView; indicators appear in 'fx' modal
```

### Module Structure in `src/pine`:

```
src/pine/
├── types.ts                               # Shared types for PineJS runtime, metainfo, and patchers
├── studies/
│   └── mas.ts                             # Base 'MAs' study (EMAs 10, 20, 50, 200)
├── brokers/
│   ├── index.ts                           # Broker registry
│   └── zerodha.ts                         # Zerodha Kite patcher
├── content/
│   └── zerodha-main.ts                    # MAIN-world content script entry point
└── HOW_PATCHING_IS_DONE_FOR_EACH_BROKER.md # This architecture guide
```

---

## 2. Zerodha Kite (`zerodha.ts`)

### Target URLs
- `*://kite.zerodha.com/*`
- `*://tv.zerodha.com/*`

### Execution Context
- **World**: `MAIN` (page execution context)
- **Timing**: `document_start` (before any inline or external script executes)
- **Frames**: `all_frames: true` (critical because Zerodha hosts charts inside `tv.zerodha.com` iframes)

### Reverse-Engineered Discoveries
1. **Dynamic Container Naming**:
   Zerodha creates a global configuration object named with a dynamic hash on `window`:
   `window.tradingview_<hash>` (e.g., `window.tradingview_eea04`, `window.tradingview_81f2a`).
2. **Custom Getter Name**:
   Standard TradingView uses `options.custom_indicators_getter`. Zerodha's wrapper internally calls it **`options.getCustomIndicators`**.
3. **Preserving Built-in Indicators**:
   Zerodha Kite includes its own built-in indicators (such as CPR and Camarilla). Completely overwriting the getter deletes these native indicators.
4. **Price Formatter Contract**:
   TradingView requires `format: { type: "inherit" }` and `precision: 2` on `metainfo`. Without `format`, TradingView crashes inside `tk._tryCreateFormatter` when inserting the study.

### Patching Implementation Details

#### Step 1: Trapping `window.TradingView`
```typescript
let tv = window.TradingView;
Object.defineProperty(window, "TradingView", {
  configurable: true,
  enumerable: true,
  get() { return tv; },
  set(newTv) {
    tv = newTv;
    if (tv) hookWidget(tv);
  },
});
```

#### Step 2: Trapping `window.tradingview_<hash>`
```typescript
function trapContainerProperty(containerId: string): void {
  let val = window[containerId];
  if (val && typeof val === "object") hookOptionsObject(val);

  Object.defineProperty(window, containerId, {
    configurable: true,
    enumerable: true,
    get() { return val; },
    set(newVal) {
      val = newVal;
      if (val && typeof val === "object") hookOptionsObject(val);
    },
  });
}
```
A 50ms startup micro-poll runs for 12 seconds to trap dynamically assigned container variables immediately upon creation.

#### Step 3: Chaining the Indicators Getter
```typescript
const originalGetter = opts.getCustomIndicators || opts.custom_indicators_getter;

const chainedGetter = function (this: unknown, PineJS: PineJSRuntime) {
  // Call Zerodha's original function
  const zerodhaPromise = typeof originalGetter === "function"
    ? Promise.resolve().then(() => originalGetter.call(this, PineJS))
    : Promise.resolve([]);

  // Resolve custom studies (MAs)
  const customPromise = Promise.resolve().then(() => self.getInjectedStudies(PineJS));

  // Merge safely using Promise.allSettled
  return Promise.allSettled([zerodhaPromise, customPromise]).then(([zRes, cRes]) => {
    const zList = zRes.status === "fulfilled" && Array.isArray(zRes.value) ? zRes.value : [];
    const cList = cRes.status === "fulfilled" && Array.isArray(cRes.value) ? cRes.value : [];
    return [...zList, ...cList];
  });
};

// Bind to BOTH property names
opts.getCustomIndicators = chainedGetter;
opts.custom_indicators_getter = chainedGetter;
```

---

## 3. Base Indicator: `MAs` (`src/pine/studies/mas.ts`)

The base injected study is kept strictly minimal:
- **Name**: `"MAs"`
- **Type**: Price overlay study (`is_price_study: true`, `linkedToSeries: true`)
- **Plots**: 4 EMAs computed via `PineJS.Std.ema`:
  - `plot_ema10`: 10 EMA (Blue `#2962FF`)
  - `plot_ema20`: 20 EMA (Green `#10B981`)
  - `plot_ema50`: 50 EMA (Red `#EF4444`)
  - `plot_ema200`: 200 EMA (Amber `#F59E0B`)
- **Inputs**: User-configurable lengths (defaults: 10, 20, 50, 200).

---

## 4. How to Add a New Broker

To add patching for a new broker (e.g., Dhan, Fyers, Upstox, Groww):

1. **Create the Broker Patcher**:
   Create `src/pine/brokers/<broker-name>.ts` implementing `BrokerPatcher`:
   ```typescript
   import type { BrokerPatcher } from "../types.js";

   export class MyBrokerPatcher implements BrokerPatcher {
     readonly id = "mybroker";
     readonly name = "My Broker";

     isTargetDomain(): boolean {
       return window.location.hostname.includes("mybroker.com");
     }

     install(): void {
       // 1. Trap broker's TradingView or chart widget instantiation
       // 2. Chain custom_indicators_getter
       // 3. Inject custom studies
     }
   }
   ```

2. **Register in `src/pine/brokers/index.ts`**:
   Add the new patcher to `BROKER_PATCHERS`.

3. **Add Content Script Entry in `src/manifest.ts`**:
   ```typescript
   {
     matches: ["*://*.mybroker.com/*"],
     js: ["src/pine/content/<broker-name>-main.ts"],
     run_at: "document_start",
     all_frames: true,
     world: "MAIN",
   }
   ```
