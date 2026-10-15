# Vela Charts & Workspaces: Research, Architecture & Integration Guide

This document is a comprehensive technical reference detailing everything discovered about **Vela™ by LuxAlgo** (`@luxalgo/vela`), its multi-chart workspace shell, full customization capabilities, plugin extension points, and how it compares to the hosted **Vela Pro** platform.

---

## Table of Contents
1. [Core Overview & Packages](#1-core-overview--packages)
2. [Open-Source vs. Vela Pro: Granular Comparison](#2-open-source-vs-vela-pro-granular-comparison)
3. [Workspaces Architecture (`@luxalgo/vela/workspace`)](#3-workspaces-architecture-luxalgovelaworkspace)
4. [Typography & Custom Font Support](#4-typography--custom-font-support)
5. [Theme & Design Tokens (TradingView Matching)](#5-theme--design-tokens-tradingview-matching)
6. [Side Panels & Docking System](#6-side-panels--docking-system)
7. [Bottom Dock Strips (`ctx.dockStrip`)](#7-bottom-dock-strips-ctxdockstrip)
8. [Overriding Built-in Modals & Topbar Actions](#8-overriding-built-in-modals--topbar-actions)
9. [Custom Drawing Tools & Renderer Layers](#9-custom-drawing-tools--renderer-layers)
10. [Market Data Feed Contract (`DataProvider`)](#10-market-data-feed-contract-dataprovider)
11. [Pine Script Engine Integration (`@luxalgo/vela-pinets`)](#11-pine-script-engine-integration-luxalgovela-pinets)
12. [Pine Studio Implementation Blueprint](#12-pine-studio-implementation-blueprint)

---

## 1. Core Overview & Packages

Vela is an open-source, Apache 2.0 financial charting engine developed by LuxAlgo. It utilizes a custom headless core and a native WebGL2 renderer (with automatic Canvas2D fallback).

### NPM Package Layout (`@luxalgo/vela`)
- **`@luxalgo/vela`**: Headless charting core. Owns data models, time/price coordinate transforms, drawings engine, indicator lifecycle, and WebGL2 rendering pipeline.
- **`@luxalgo/vela/workspace`**: Multi-chart trading terminal shell. Manages multi-chart grids, splitters, shared topbar, synchronization groups, bottom bar, drawing toolbar, and full workspace persistence.
- **`@luxalgo/vela/ui`**: Component design kit powered by Zag.js primitives (dialogs, menus, tooltips, drawers, form inputs) and CSS design tokens.
- **`@luxalgo/vela/plugin`**: Extension SDK allowing runtime registration of custom drawing tools, side panels, widget actions, attachments, and renderer layers.
- **`@luxalgo/vela/providers/*`**: Ready-made data connectors (Binance, Coinbase, Hyperliquid) or custom `DataProvider` implementations.
- **`@luxalgo/vela-pinets`**: Open-source companion package running Pine Script® v5/v6 inside Web Workers.

---

## 2. Open-Source vs. Vela Pro: Granular Comparison

A detailed audit comparing the open-source library (`@luxalgo/vela`) with the screenshots from hosted Vela Pro (`vela.luxalgo.com`):

### Screenshot Analysis
| Feature Area | Vela Pro (`vela.luxalgo.com`) | Open-Source (`@luxalgo/vela`) | Customizability / Parity Route |
|---|---|---|---|
| **Indicator Picker** | **Rich App Store (Screenshot 1)**: Categorized tree (*Yours, Built-in, Library, Families: Trend, SMC/ICT, Wyckoff*), visual script cards with thumbnails, detail preview pane, **"Ask Quant" AI assistant** button. | **Compact List Modal (Screenshot 5)**: Search input, flat list of on-chart indicators and ~70 standard built-in studies (Aroon, ADX, Bollinger Bands, Volume, etc.). | **100% Replaceable.** The topbar slot `'indicators'` is explicitly overridable via `registerWidgetAction({ id: 'indicators', run: (ctx) => ... })`. We can mount our own React/Radix modal matching Screenshot 1. |
| **Drawing Tools** | **Grouped Tool Drawer (Screenshot 2)**: 23 tools grouped into Fibonacci (12), Price Action (Fair Value Gap, Order Block, Liquidity), Gann, and Geometry (Sonic, Supersonic). | **Standard Toolbar**: Standard tools (Trendline, Ray, Horizontal Line, Channels, Fib Retracement, Boxes, Text, Brush). | **100% Extensible.** Custom tool groups can be configured in workspace options (`drawings: { groups: [...] }`). Custom tools (like FVG or Order Block) can be added via `registerDrawingType()`. |
| **Chart Settings** | **Settings with Live Preview (Screenshot 3)**: Interactive "Canvas Preview" mini-chart pane on the right side updating live; includes "Events" tab. | **Standard Settings Rail (Screenshot 4)**: Left tabs (Symbol, Status line, Scales, Canvas, Advanced). Changes apply directly to chart without preview sub-pane. | **Configurable.** Individual tabs, groups, or rows can be hidden via `settings: { hidden: [...] }`. Or a custom settings modal can be built. |
| **Workspaces / Layouts** | Cloud layout sync, saved workspace templates linked to LuxAlgo accounts. | Multi-chart grid layouts (`1`, `2h`, `2v`, `4`, `8`, dynamic `gRxC`), cell maximization, cell drag-and-drop, full localStorage/REST persistence. | Open-source workspace layout is completely functional locally or can be wired to a Cloudflare D1 / database backend. |
| **AI Copilot ("Quant")** | Integrated LLM coding agent that generates Pine scripts and draws SMC markups directly on the chart. | None built-in (proprietary LuxAlgo backend service). | Can be built as a custom side panel or bottom strip widget calling LLM APIs. |

> **Conclusion**: Open-source Vela has the exact same high-performance WebGL2 engine. The differences in Pro are UI surface layers (cards, previews) and proprietary cloud services (Quant AI, 810+ script library). Because Vela's plugin SDK allows overriding topbar slots and registering side panels/tools, the Pro interface can be completely reconstructed.

---

## 3. Workspaces Architecture (`@luxalgo/vela/workspace`)

The workspace shell (`VelaWorkspace`) is far superior to instantiating standalone charts for a terminal application.

### Key Capabilities
1. **Shared Data Feed**: All charts in the grid share a single `MarketDataFeed` and WebSocket connection, avoiding redundant data fetching.
2. **Built-in Synchronization Links (`sync`)**:
   - `viewport`: Panning/zooming on one chart synchronously mirrors on follower charts.
   - `crosshair`: Displays a **ghost crosshair** on follower charts aligned to the exact timestamp.
   - `drawings`: Drawings placed on one chart replicate live across follower charts in the same sync group.
   - `style`: Syncs candle colors, grid styling, margins, and status line preferences across linked charts.
   - `symbol` & `timeframe`: Keeps cells synchronized to the same ticker or interval.
3. **Flexible Multi-Chart Layouts**:
   - Built-in layouts: `'1'` (single), `'2h'` (2 side-by-side), `'2v'` (2 stacked), `'4'` (2x2 grid), `'8'` (4x2 grid).
   - Dynamic grid composition: `'g3x2'` (3 rows x 2 cols), `'g2x3'`, etc.
   - Custom layouts registered via `registerLayout({ id, label, cols, rows, cells })`.
4. **Interactive Cell Management**:
   - **Splitters**: Double-click divider for an even split; drag to resize.
   - **Drag-to-Swap**: Hover bottom-center of any chart to reveal the grip handle; drag onto another cell to trade positions (`swapCells`).
   - **Cell Maximization**: Click the maximize button (or call `ws.maximizeCell(id)`) to isolate one chart over the entire grid; restore returns the exact prior state.
5. **Unified State & Persistence**:
   - `ws.getState()` captures the complete workspace document (layout, split track sizes, active cell, drawings, indicators, zoom levels).
   - `ws.applyState(state)` restores everything in place.
   - Setting `persist: true` automatically stores to `localStorage`, or pass a custom `VelaStorage` adapter for database synchronization.

---

## 4. Typography & Custom Font Support

Vela supports arbitrary fonts across both rendering layers:

### A. Canvas / WebGL2 Data Plane
Controls all text on the WebGL2/Canvas2D canvas (price ladder, time axis, status line values, drawings text):
```ts
const theme: VelaTheme = {
  background: '#131722',
  textColor: '#d1d4dc',
  gridColor: '#1e222d',
  borderColor: '#2a2e39',
  upColor: '#089981',
  downColor: '#f23645',
  fontFamily: '"Geist", "Inter", -apple-system, system-ui, sans-serif',
};
```
Every text draw in the engine executes: `ctx.font = \`\${fontSize}px \${theme.fontFamily}\``.

### B. DOM UI Chrome Plane
Controls all topbar buttons, dropdowns, tooltips, dialogs, and side panels via CSS variables:
```css
:root, .vela-workspace {
  --vela-font: "Geist", "Inter", -apple-system, system-ui, sans-serif;
  --vela-font-mono: "Geist Mono", "JetBrains Mono", monospace;
  --vela-font-size-sm: 11px;
  --vela-font-size-md: 13px;
  --vela-font-size-lg: 15px;
}
```

---

## 5. Theme & Design Tokens (TradingView Matching)

Vela's DOM elements use `--vela-*` custom properties. To match TradingView's dark theme:

```css
.vela-workspace, :root {
  /* Surfaces & Backgrounds */
  --vela-bg: #131722;
  --vela-surface: #1e222d;
  --vela-surface-elev: #2a2e39;
  --vela-surface-sunken: #0e121a;

  /* Borders */
  --vela-border: #2a2e39;
  --vela-border-strong: #363a45;

  /* Typography Colors */
  --vela-fg: #d1d4dc;
  --vela-fg-bright: #ffffff;
  --vela-fg-muted: #787b86;

  /* Interaction States */
  --vela-hover: rgba(255, 255, 255, 0.06);
  --vela-hover-strong: rgba(255, 255, 255, 0.12);
  --vela-active: rgba(41, 98, 255, 0.2);
  --vela-selected-bg: #2962ff;
  --vela-selected-fg: #ffffff;

  /* Radii & Shadows */
  --vela-radius-sm: 4px;
  --vela-radius-md: 6px;
  --vela-radius-lg: 8px;
  --vela-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
}
```

---

## 6. Side Panels & Docking System

### Key Rules
- **No Built-in Watchlist**: Vela open-source only has two built-in side panels: `dataWindow` (Data window) and `objects` (Object tree). Watchlists are completely optional and can live either outside Vela or as a contributed panel.
- **Unlimited Registered Panels**: You can register any number of side panels using `registerSidePanel`.
- **TradingView Accordion Exclusivity**: Only **one panel can be open at a time** in the dock. Opening a panel automatically collapses the previously open panel.
- **Docked Column vs. Floating Overlay**:
  - Default: Docked column that shrinks/resizes the charts.
  - `overlay: true`: Floats over the right edge without resizing the chart area.
  - Pinned state: Users can pin a floating panel to turn it into a column.
- **Resizable Width**: Setting `resizable: true` lets users drag the panel edge. Vela remembers and persists each panel's width.
- **Maximizable**: Setting `maximizable: true` adds a maximize button in the header so the panel can expand over the entire workspace (perfect for code editors, screeners, or logs).

### Side Panel Registration Example
```ts
import { registerSidePanel } from '@luxalgo/vela/plugin';

registerSidePanel({
  id: 'pine-studio',
  title: 'Pine Studio',
  icon: 'code', // icon from registry or custom SVG
  order: 30,    // topbar icon order
  width: 480,
  minWidth: 320,
  maxWidth: 800,
  resizable: true,
  maximizable: true,
  overlay: false, // can be toggled by user
  mount(ctx, body, header) {
    // Mount custom component into `body`
    header.setTitle('Pine Studio');
    return {
      onChart(chart) { /* rebind active chart */ },
      onOpen() { /* panel opened */ },
      destroy() { /* cleanup */ },
    };
  }
});
```

---

## 7. Bottom Dock Strips (`ctx.dockStrip`)

Beyond vertical side panels, Vela provides `ctx.dockStrip(el)` for docking full-width horizontal panels along the bottom between the chart area and bottom bar:
- Returns an unbind function `() => void` to close/remove the strip.
- Strips stack in docking order.
- Charts automatically shrink vertically to make room.
- Ideal for:
  - Pine Script compilation console / logs
  - Strategy backtester performance tables
  - Trading / Order management blotter

---

## 8. Overriding Built-in Modals & Topbar Actions

Vela declares `OVERRIDABLE_TOPBAR_IDS: readonly ["indicators", "screenshot"]`.

When you register a widget action with `id: 'indicators'`, Vela completely bypasses its simple built-in modal and routes:
1. The topbar "Indicators" button
2. The `/` keyboard shortcut
3. The mobile drawer entry

directly to your custom action runner:
```ts
import { registerWidgetAction } from '@luxalgo/vela/plugin';

registerWidgetAction({
  id: 'indicators',
  target: 'topbar',
  align: 'left',
  label: 'Indicators, Metrics & Strategies',
  icon: 'indicators',
  run(ctx) {
    // Open your custom TradingView/Pro-style React Dialog!
    myCustomIndicatorModalStore.open({
      onSelect(script) {
        ctx.addIndicator({
          name: script.name,
          script: script.code,
          language: 'pine',
        });
      }
    });
  }
});
```

---

## 9. Custom Drawing Tools & Renderer Layers

### A. Custom Drawing Types (`registerDrawingType`)
You can implement proprietary drawing tools (such as Smart Money Concepts Fair Value Gaps or Order Blocks):
```ts
import { registerDrawingType } from '@luxalgo/vela/plugin';

registerDrawingType({
  type: 'fvg',
  group: 'price_action',
  label: 'Fair Value Gap',
  icon: '<svg>...</svg>',
  defaultStyle: { fill: 'rgba(41, 98, 255, 0.2)', stroke: '#2962ff' },
  placementHint: 'Click high then low to anchor Fair Value Gap',
  create: (init) => new FvgDrawing(init),
});
```

### B. Custom Canvas Layers (`registerRendererLayer`)
Render custom WebGL2/Canvas2D graphics directly synchronized with the chart coordinate system:
```ts
import { registerRendererLayer } from '@luxalgo/vela/plugin';

registerRendererLayer({
  id: 'orderbook-heatmap',
  placement: 'below-data', // or 'above-data'
  create: () => ({
    paint(ctx, cs) {
      // `cs` is the CoordinateSystem:
      // cs.timeToX(timeMs), cs.priceToY(price, scale, bounds)
    }
  })
});
```

### C. Floating In-Chart Attachments (`registerWidgetAttachment`)
Render floating HTML HUDs over the chart (like quick Buy/Sell order buttons):
```ts
import { registerWidgetAttachment } from '@luxalgo/vela/plugin';

registerWidgetAttachment({
  id: 'quick-trade-hud',
  mount(ctx) {
    const el = document.createElement('div');
    el.className = 'absolute top-3 left-3 flex gap-2 z-10';
    el.innerHTML = '<button class="bg-emerald-600 px-3 py-1 text-xs rounded">BUY</button>';
    ctx.host.appendChild(el);
    return () => el.remove();
  }
});
```

---

## 10. Market Data Feed Contract (`DataProvider`)

To feed custom data into Vela, implement the `DataProvider` interface:

```ts
import type { DataProvider, OHLCV, BarRange, SymbolDescriptor } from '@luxalgo/vela';

export class CustomDataProvider implements DataProvider {
  async getBars(ticker: string, timeframe: string, range: BarRange): Promise<OHLCV[]> {
    // 1. Fetch bars from backend / WebSocket
    // 2. Return bars: { time (epoch ms), open, high, low, close, volume } sorted by time ASC
  }

  subscribe(ticker: string, timeframe: string, onBar: (bar: OHLCV) => void): () => void {
    // 1. Attach live tick / forming bar listener
    // 2. Return unsubscribe function
  }

  async listSymbols(): Promise<SymbolDescriptor[]> {
    // Return array of symbols for search autocomplete:
    // { ticker, description, type, prefix, provider }
  }
}
```

In the workspace:
```ts
new VelaWorkspace('#container', {
  providers: {
    tv: () => new CustomDataProvider(),
  },
  symbol: 'tv:NSE:RELIANCE',
});
```

---

## 11. Pine Script Engine Integration (`@luxalgo/vela-pinets`)

Vela provides official Pine Script support via `@luxalgo/vela-pinets`:
```ts
import { PineWorkerEngine } from '@luxalgo/vela-pinets';

const ws = new VelaWorkspace('#app', {
  engines: {
    pine: () => new PineWorkerEngine(), // worker instantiated per chart cell
  },
  defaultLanguage: 'pine',
});
```
When user scripts run via `ctx.addIndicator({ script, language: 'pine' })`, they execute inside separate Web Workers and stream plot buffers directly to Vela's WebGL renderer.

---

## 12. Pine Studio Implementation Blueprint

Based on the uploaded screenshots (`media_...158c8bf8.png` and `media_...65e42b4d.png`), here is the exact architectural blueprint to build Pine Studio:

1. **Side Panel Registration**:
   - Register `'pine-studio'` via `registerSidePanel`.
   - Set `icon: 'code'`, `order: 30`, `resizable: true`, `maximizable: true`.
2. **Docking / Floating Switch (Screenshot 2)**:
   - Provide the 3-dots menu action: *"Dock beside chart"* / *"Float over chart"*.
   - Implemented via `header.setMaximized()` and `entry.panel.setOverlay(isFloating)`.
3. **Editor Component**:
   - Embed CodeMirror 6 with Pine Script v5/v6 syntax highlighting and dark theme.
   - Header with:
     - Script selector dropdown (*"My script"*, *"Recent Scripts"*, *"+ New script"*)
     - **▶ Run** button (calls `ctx.addIndicator({ script: code, language: 'pine' })`)
     - Save, Copy, Revert buttons
     - Maximize button (`maximizable: true`)
     - 3-dots menu
     - Close button
4. **Console & Diagnostics**:
   - Bottom status line: *"▾ Logs (0)"* and *"Pine v6"*.
   - Collapsible error console displaying line-number diagnostics and runtime warnings.

---

*Document generated as an authoritative reference for terminal and chart integration.*
