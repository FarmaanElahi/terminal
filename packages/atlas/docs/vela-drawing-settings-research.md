# Vela Drawing Settings Subsystem: Architectural Research & Implementation Specification for Atlas

> **Source of Truth Reference**: `/Users/farmaan/.t3/scratch/2026-10-22-use-the-rea-skill-to-eeac4b8f/vela`  
> **Atlas Target Repository**: `/Users/farmaan/Public/Code/terminal`  
> **Document Purpose**: Complete architectural specification and gap analysis for migrating Atlas from its current one-size-fits-all drawing settings schema to Vela's data-driven, per-tool settings schemas, compact floating toolbar, and full accordion settings panel.

---

## Table of Contents
1. [Executive Summary & Architectural Foundations](#1-executive-summary--architectural-foundations)
   - 1.1 Architecture Decoupling: Core vs. Renderer
   - 1.2 The Settings Schema Abstraction
   - 1.3 State Management, Mutation Patches & Serialization
   - 1.4 The Shared Level Palette & Presets Architecture
2. [Deep Dive: Special Focus Areas](#2-deep-dive-special-focus-areas)
   - 2.1 Fibonacci Retracement & Levelled Tools System
   - 2.2 Date Range, Price Range, and Date & Price Range
   - 2.3 Long / Short Position Tool
   - 2.4 Linear Regression Channel
   - 2.5 Anchored VWAP & Fixed Range Volume Profile (FRVP)
   - 2.6 Price Action & Smart Money Concepts (FVG, Order Block, Liquidity)
   - 2.7 Advanced Geometric Tools (Dedekind Tessellation, Mach Figures, Magnifier)
3. [Quick / Compact Toolbar (`DrawingSettingsPopup`) Architecture](#3-quick--compact-toolbar-drawingsettingspopup-architecture)
   - 3.1 Positioning, Anchoring, and Dragging Engine
   - 3.2 Multi-Selection Mechanics (Shared Paths, Common Value, Mixed States)
   - 3.3 Strict Control Pipeline and Execution Order
   - 3.4 Multi-Color and Complex Tool Quick-Bar Representations
4. [Full Settings Dialog (`DrawingSettingsPanel` & Sections) Architecture](#4-full-settings-dialog-drawingsettingspanel--sections-architecture)
   - 4.1 Shell, Folds, and Accordion Hierarchy
   - 4.2 Look & Cosmetics Block
   - 4.3 Data-Driven Options Block & Field Control Factory
   - 4.4 Level Editor Block (`FibLevels` Grid & Presets)
   - 4.5 Rich Domain Sections (`PositionTool` & `FixedRangeVolumeProfile`)
   - 4.6 Text & Label Fold
   - 4.7 Coordinates (Points) Fold
   - 4.8 Timeframe Visibility (Show-On) Fold
   - 4.9 Tool Templates & Saved Looks
5. [Complete Catalog of Every Vela Drawing Tool (79 Types)](#5-complete-catalog-of-every-vela-drawing-tool-79-types)
   - 5.1 Lines (9 Tools)
   - 5.2 Channels & Pitchforks (8 Tools)
   - 5.3 Brushes, Arrows & Shapes (15 Tools)
   - 5.4 Text & Annotations (7 Tools)
   - 5.5 Fibonacci & Gann Tools (15 Tools)
   - 5.6 Geometry & Mathematical Physics (5 Tools)
   - 5.7 Patterns, Waves & Harmonic Formations (11 Tools)
   - 5.8 Measurements & Volume (5 Tools)
   - 5.9 Price Action & Smart Money (3 Tools)
6. [Atlas Gap Analysis & Architectural Transformation Plan](#6-atlas-gap-analysis--architectural-transformation-plan)
   - 6.1 Critical Architectural Gaps in Atlas
   - 6.2 Target Domain Models & TypeScript Schema Upgrades
   - 6.3 Phased Implementation Roadmap (Top 5 Priorities)
   - 6.4 Verification Checklist

---

## 1. Executive Summary & Architectural Foundations

### 1.1 Architecture Decoupling: Core vs. Renderer
Vela implements a strict, unidirectional architectural boundary between its headless drawing core and its native rendering engine:
- **Headless Core (`src/core/drawings/`)**: Defines domain entities (`Drawing`, `DrawingTypeMeta`, `DrawingStore`, `DrawingController`), geometric math (`geometry.ts`, `hittest.ts`), data serialization (`SerializedDrawing`), and data-driven settings schemas (`schema.ts`, `defaults.ts`, `fibPresets.ts`, `levelPalette.ts`). The core operates with zero DOM dependencies and is entirely testable in Node.js or Web Workers.
- **Native Canvas & UI Renderer (`src/renderers/native/drawings/`)**: Owns canvas rendering (`DrawingPainter.ts`), canvas hit testing (`DrawingHitTester.ts`), user pointer interactions (`DrawingInteraction.ts`, `UserDrawingController.ts`), the floating compact selection toolbar (`DrawingSettingsPopup.ts`), and the full multi-section settings modal dialog (`DrawingSettingsPanel.ts`, `DrawingSettingsSections.ts`).

The contract between core and renderer is grounded in **JSON-serializable schemas** and **dot-path property mutation patches** (`SettingsPatch = Record<string, unknown>`). The renderer never manipulates private class fields directly; it reads declarative schema metadata from `drawing.schema()` and emits patches like `{ 'style.lineWidth': 2 }`, `{ 'levels.3.color': '#4caf50' }`, or `{ 'frvp.rows': 150 }`.

```
┌────────────────────────────────────────────────────────────────────────┐
│                          CORE DRAWINGS ENGINE                          │
│                                                                        │
│  Drawing (Base Model) ◄─── registry.ts (79 Registered Tool Metas)      │
│     │                                                                  │
│     ├── schema(): SettingsSchema (Data-driven schema fields)           │
│     ├── anchorSchema(): { min, max, slots: AnchorSlot[] }              │
│     ├── editableLevels(): FibLevel[] | null                            │
│     ├── applySettings(patch: Record<string, unknown>): void            │
│     └── serialize(): SerializedDrawing                                 │
└────────────────────────────────────┬───────────────────────────────────┘
                                     │
                     Schema, Anchors, Levels, Patches
                                     ▼
┌────────────────────────────────────────────────────────────────────────┐
│                        NATIVE RENDERER UI                              │
│                                                                        │
│  DrawingSettingsPopup (Quick Floating Toolbar)                         │
│     ├── Multi-selection: sharedPaths(), commonValue(), MIXED symbol   │
│     ├── Strict button sequencing: Drag handle ➔ Glyphs ➔ Swatches...  │
│     └── Trailing controls: Settings Gear ➔ Lock ➔ Delete ➔ Kebab       │
│                                                                        │
│  DrawingSettingsPanel (Full Modal Settings Dialog)                     │
│     ├── Look Block (Line/border color, width ladder/input, style)      │
│     ├── Options Block (Data-driven schema fields + pairLabel pairing)  │
│     ├── Levels Block (2-column FibLevels grid, Presets, Ratios/Prices) │
│     ├── Rich Domain Blocks (PositionTool sizing, FRVP histograms)      │
│     ├── Text Fold (Label textarea, positioning start/middle/end)       │
│     ├── Points Fold (Coordinates, timestamps, precision price inputs)   │
│     ├── Show-On Fold (Timeframe visibility bands: Sec..Month)          │
│     └── Template System (Save/apply/delete tool appearance styles)     │
└────────────────────────────────────────────────────────────────────────┘
```

### 1.2 The Settings Schema Abstraction
**Source**: `src/core/drawings/schema.ts` (lines 1–70)

The core abstraction driving generic settings UI generation is `SettingsField` and `SettingsSchema`:

```typescript
export type FieldKind = 'color' | 'number' | 'select' | 'lineStyle' | 'boolean' | 'text' | 'opacity';

export interface SettingsField {
    /** Dot-path into the drawing instance: 'style.lineColor', 'text.value', 'block.extend', 'locked' */
    path: string;
    /** Localized label */
    label: MessageLike;
    /** Control kind to instantiate */
    kind: FieldKind;
    /** Numeric or opacity limits */
    min?: number;
    max?: number;
    step?: number;
    /** Options for select dropdowns */
    options?: ReadonlyArray<{ value: string; label: MessageLike }>;
    /** Semantic group in the full settings panel */
    group?: 'line' | 'fill' | 'text' | 'behavior';
    /** Conditional visibility rule: field renders only when path evaluates to one of the values */
    when?: { path: string; in: readonly unknown[] };
    /** Label to use when auto-pairing two consecutive fields into a single row */
    rowLabel?: MessageLike;
}

export interface SettingsSchema {
    fields: SettingsField[];
    /** When true, text IS the drawing (Text, Note, Callout) rather than an optional annotation label.
     *  The quick toolbar places font controls directly on the bar instead of in an expandable popover. */
    textIsContent?: boolean;
}
```

#### Shared Constant Schema Blocks
To eliminate duplicate schema definitions across tools, Vela exports reusable field arrays:
- `LINE_FIELDS`:
  1. `style.lineColor` (`kind: 'color'`, `group: 'line'`)
  2. `style.lineWidth` (`kind: 'number'`, `min: 1`, `max: 10`, `step: 1`, `group: 'line'`)
  3. `style.lineStyle` (`kind: 'lineStyle'`, `options: LINE_STYLE_OPTIONS`, `group: 'line'`)
- `BORDER_FIELDS`:
  1. `style.lineColor` (`kind: 'color'`, `label: 'Border color'`, `group: 'line'`)
  2. `style.lineWidth` (`kind: 'number'`, `label: 'Border width'`, `min: 1`, `max: 10`, `step: 1`, `group: 'line'`)
  3. `style.lineStyle` (`kind: 'lineStyle'`, `label: 'Border style'`, `group: 'line'`)
- `FILL_FIELDS`:
  1. `style.fillColor` (`kind: 'color'`, `group: 'fill'`) — *Note: Opacity is embedded in the 8-digit hex or rgba alpha channel of the color itself; no distinct opacity slider is needed.*
- `TEXT_FIELDS`:
  1. `text.value` (`kind: 'text'`, `group: 'text'`)
  2. `text.color` (`kind: 'color'`, `group: 'text'`)
  3. `text.size` (`kind: 'select'`, `options: TEXT_SIZE_OPTIONS` [small, normal, large, huge], `group: 'text'`)
  4. `text.bold` (`kind: 'boolean'`, `group: 'text'`)
  5. `text.italic` (`kind: 'boolean'`, `group: 'text'`)

### 1.3 State Management, Mutation Patches & Serialization
**Source**: `src/core/drawings/Drawing.ts` (lines 140–280), `src/core/drawings/defaults.ts` (lines 1–110)

Every drawing subclasses `Drawing`:
- `SerializedDrawing`: Plain JSON wire format containing `id`, `type`, `paneId`, `anchors` (`{ time, price }[]`), `style` (`DrawingStyle`), `text` (`DrawingText`), `locked`, `visible`, `zIndex`, `createdAt`, and `props` (`Record<string, unknown>`).
- `applySettings(patch: Record<string, unknown>)`: Walks dot-paths (e.g. `'levels.2.enabled'`, `'vwap.multiplier'`) and assigns values via `setByPath()`. Automatically instantiates default text objects if a `'text.'` path is modified.
- `props` Bag: Arbitrary per-tool state (Fibonacci levels, position sizing metrics, order block parameters) is isolated inside `props`. Subclasses implement `writeProps(): Record<string, unknown>` and `readProps(props: Record<string, unknown>): void`.

#### Saved Tool Templates & Defaults
- `captureToolDefaults(d: Drawing)`: Extracts current `style`, `text` styling (omitting `text.value`), and `props`.
- `applyToolDefaults(d: Drawing, defaults)`: Injects remembered styling into freshly placed instances.
- `builtinToolTemplates(type)`: Exposes predefined looks:
  - For line tools (`trendline`, `ray`, `extendedline`, `hline`, `hray`, `vline`, `crossline`, `infoline`, `trendangle`):
    - **Support**: `lineColor: BULLISH (#089981)`, `lineWidth: 2`, `lineStyle: 'solid'`
    - **Resistance**: `lineColor: BEARISH (#f23645)`, `lineWidth: 2`, `lineStyle: 'solid'`
    - **Projection**: `lineColor: NEUTRAL (#787b86)`, `lineWidth: 1`, `lineStyle: 'dashed'`
  - For closed area tools (`box`, `rotatedrect`, `ellipse`, `circle`, `triangle`, `parallelchannel`, `disjointchannel`, `flattopbottom`):
    - **Demand**: `lineColor: BULLISH`, `fillColor: '#08998126'` (15% alpha)
    - **Supply**: `lineColor: BEARISH`, `fillColor: '#f2364526'` (15% alpha)

### 1.4 The Shared Level Palette & Presets Architecture
**Source**: `src/core/drawings/levelPalette.ts` (lines 1–130), `src/core/drawings/fibPresets.ts` (lines 1–65)

Rather than having tools hardcode arbitrary color arrays, Vela unifies all multi-level and multi-angle tools under a single level palette convention.

#### Color Allocation Principles
1. **By Ratio (`levelColor(ratio, index)`):** Used by Fibonacci-family tools where traders expect standard, conventional colors across platforms.
2. **By Position (`cycleColor(index)`):** Used by sequence-based tools (Gann Fan rays, Mach wavefronts) where levels have no canonical ratio and only require adjacent visual contrast.

#### Ratio Color Mapping Table
| Ratio | Semantic Constant | Hex Code | Significance / Context |
|---|---|---|---|
| `0.000` | `LEVEL_ANCHOR` (`NEUTRAL`) | `#787b86` | Boundary anchor line |
| `0.125` | `LEVEL_RED` (`BEARISH`) | `#f23645` | Shallow retrace (1/8 Gann) |
| `0.236` | `LEVEL_RED` | `#f23645` | Standard shallow Fibonacci pullback |
| `0.250` | `LEVEL_RED` | `#f23645` | Quarter boundary (1/4 Gann) |
| `0.382` | `LEVEL_ORANGE` (`WARNING`) | `#ff9800` | Primary pullback zone |
| `0.500` | `LEVEL_GREEN` | `#4caf50` | Equilibrium / 50% retracement |
| `0.618` | `LEVEL_TEAL` (`BULLISH`) | `#089981` | Golden Ratio level |
| `0.705` | `LEVEL_AMBER` | `#ffb74d` | Optimal Trade Entry (OTE) midpoint |
| `0.750` | `LEVEL_BLUE` (`INFO`) | `#2962ff` | Three-quarter boundary (3/4 Gann) |
| `0.786` | `LEVEL_BLUE` | `#2962ff` | Deep pullback boundary ($\sqrt{0.618}$) |
| `0.886` | `LEVEL_PURPLE` | `#9c27b0` | Harmonic retrace boundary ($\sqrt{0.786}$) |
| `1.000` | `LEVEL_ANCHOR` | `#787b86` | Full swing origin boundary |
| `1.272` | `LEVEL_BLUE` | `#2962ff` | Extension target ($\sqrt{1.618}$) |
| `1.414` | `LEVEL_AQUA` | `#26a69a` | Extension target ($\sqrt{2}$) |
| `1.618` | `LEVEL_RED` | `#f23645` | Primary Golden Ratio extension target |
| `2.000` | `LEVEL_ANCHOR` | `#787b86` | 200% extension boundary |
| `2.272` | `LEVEL_VIOLET` | `#ab47bc` | Deep extension target |
| `2.414` | `LEVEL_PINK` | `#e91e63` | Deep extension target |
| `2.618` | `LEVEL_ORANGE` | `#ff9800` | Major expansion target ($\phi^2$) |
| `3.000` | `LEVEL_ANCHOR` | `#787b86` | 300% extension boundary |
| `3.272` | `LEVEL_CORAL` | `#ef5350` | Outlier expansion target |
| `3.618` | `LEVEL_PURPLE` | `#9c27b0` | Extreme expansion target |
| `4.236` | `LEVEL_GREEN` | `#4caf50` | Extreme expansion target |
| `4.618` | `LEVEL_PINK` | `#e91e63` | Extreme expansion target |
| `-0.270` | `LEVEL_CYAN` | `#38c0fd` | Beyond-swing pullback target |
| `-0.618` | `LEVEL_BLUE` | `#2962ff` | Beyond-swing extension target |
| `-1.000` | `LEVEL_AQUA` | `#26a69a` | Measured swing target |

---

## 2. Deep Dive: Special Focus Areas

### 2.1 Fibonacci Retracement & Levelled Tools System
**Source**: `src/core/drawings/types/FibRetracement.ts`, `FibLevels.ts`, `FibRatios.ts`, `fibPresets.ts`

#### The 24-Level Unified Ladder
Vela uses a standard master ladder of 24 ratios for retracements:
`[0, 0.236, 0.382, 0.5, 0.618, 0.705, 0.786, 0.886, 1, 1.272, 1.414, 1.618, 2, 2.272, 2.414, 2.618, 3, 3.272, 3.618, 4.236, 4.618, -0.272, -0.618, -1]`.

All 24 levels exist in the drawing's `levels` array at all times. Inactive levels have `enabled: false`. This design ensures that turning a level on or off in the UI requires only flipping a boolean switch—no dynamic array splicing or level re-allocation occurs.

#### Presets (`FIB_PRESETS`)
The settings panel exposes a segmented button to switch between three presets:
1. **Classic**: `reverse: false`, enabled ratios: `[0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]`. Standard pullback structure.
2. **Extension**: `reverse: true`, enabled ratios: `[0, 1, 1.272, 1.414, 1.618, 2, 2.618, 3.618, 4.236]`. Target projections.
3. **OTE (Optimal Trade Entry)**: `reverse: false`, enabled ratios: `[0, 0.5, 0.62, 0.705, 0.79, 1, -0.27, -0.62]`. Retains custom OTE colors where ratios `0.62` and `0.79` are colored `LEVEL_AMBER (#ffb74d)` to create a highlighted entry zone.

#### Mathematical Formulas & Properties
- **Price Calculation**:
  $$	ext{levelPrice}(	ext{ratio}, p_1, p_2) = egin{cases} 
  p_1 + 	ext{ratio} \cdot (p_2 - p_1) & 	ext{if } 	ext{reverse} = 	ext{true} \
  p_2 + 	ext{ratio} \cdot (p_1 - p_2) & 	ext{if } 	ext{reverse} = 	ext{false}
  \end{cases}$$
- **Reverse Behavior**: In default mode (`reverse: false`), level 0 sits on the second anchor (the end of the swing) and level 1 sits on the first anchor (the swing origin), measuring the pullback inward. Flipping `reverse: true` places level 0 on the first anchor.
- **Background Bands**: Filled polygons joining consecutive enabled levels sorted by ratio:
  $$	ext{band}(i) = [\min(x_a, x_b), \min(y_{i-1}, y_i), |x_b - x_a|, |y_i - y_{i-1}|]$$
  The fill color matches the lower boundary's color with the global fill opacity applied.
- **Label Display**: Formatted as `"${ratio} (${price})"` when both `showRatios` and `showPrices` are true; positioned left or right based on `labelSide`.

### 2.2 Date Range, Price Range, and Date & Price Range
**Source**: `src/core/drawings/types/DatePriceRange.ts`, `MeasureBox.ts` (lines 1–135)

#### Architectural Clarification
**Vela does NOT have separate tools for Date Range, Price Range, and Date & Price Range.**
It registers a single tool: `type: 'datepricerange'`, implemented by `class DatePriceRange extends MeasureBox`.

#### Unified Schema & Implementation Mechanics
`MeasureBox` is an abstract 2-anchor corner box (`AnchorSlot[]: [{ role: 'c1', free: 'both' }, { role: 'c2', free: 'both' }]`). It exposes two boolean behavior flags:
- `showPrice`: Controls calculation and display of the price difference line: `Δprice (Δ%)`.
- `showDate`: Controls calculation and display of the bar/time difference line: `N bars, duration`.

```typescript
schema(): SettingsSchema {
    return {
        fields: [
            { path: 'showPrice', label: 'Show price', kind: 'boolean', group: 'behavior' },
            { path: 'showDate', label: 'Show date', kind: 'boolean', group: 'behavior' },
            ...LINE_FIELDS.filter((f) => f.path !== 'style.lineColor'), // Border styling
            { path: 'text.color', label: 'Text color', kind: 'color', group: 'text' },
            { path: 'text.size', label: 'Text size', kind: 'select', options: TEXT_SIZE_OPTIONS, group: 'text' },
        ],
    };
}
```

#### Selection Bar & Rendering Behavior
- **Direction Tinting**: Shaded automatically without manual color picking:
  - If anchor 2 price $\ge$ anchor 1 price: Direction is upward $	o$ tinted with theme's bullish green (`#08998133`).
  - If anchor 2 price $<$ anchor 1 price: Direction is downward $	o$ tinted with theme's bearish red (`#f2364533`).
- **Quick Selection Bar**: Exposes dedicated delta toggle buttons directly on the bar:
  - Price Delta button (`PRICE_DELTA_ICON`): Toggles `showPrice`.
  - Date Delta button (`DATE_DELTA_ICON`): Toggles `showDate`.
  Clicking either icon instantly converts the tool into a pure Date Range, pure Price Range, or combined Date & Price Range without opening any dialog.

### 2.3 Long / Short Position Tool
**Source**: `src/core/drawings/types/PositionTool.ts` (lines 1–350), `DrawingSettingsSections.ts` (lines 80–185)

The Position Tool (`type: 'position'`) models an execution order with entry, stop-loss, and take-profit targets.

#### Placement & Anchor Geometry
- **Placement Gesture**: Click-drag or 2 clicks.
  - Click 1: Entry price ($p_{	ext{entry}}$) and time.
  - Drag / Click 2: Target price ($p_{	ext{target}}$).
  - `onPlaced()` auto-derives the stop level ($p_{	ext{stop}}$) based on a default 2:1 Reward-to-Risk ratio:
    $$p_{	ext{stop}} = p_{	ext{entry}} - rac{p_{	ext{target}} - p_{	ext{entry}}}{2}$$
- **Anchor Slots**:
  - `anchor[0]`: Entry anchor (`role: 'entry'`, `free: 'both'`)
  - `anchor[1]`: Stop anchor (`role: 'stop'`, `free: 'y'`)
  - `anchor[2]`: Target anchor (`role: 'target'`, `free: 'y'`)

#### Sizing & Risk Formulas
- **Risk Amount**:
  $$	ext{Loss Amount} = 	ext{accountBalance} 	imes rac{	ext{riskPercent}}{100}$$
- **Position Size**:
  $$	ext{Quantity} = rac{	ext{Loss Amount}}{|p_{	ext{entry}} - p_{	ext{stop}}|}$$
- **Reward to Risk Ratio**:
  $$	ext{R:R} = rac{|p_{	ext{target}} - p_{	ext{entry}}|}{|p_{	ext{entry}} - p_{	ext{stop}}|}$$
- **Level Modes**: The settings inputs allow entering Stop and Target either as absolute **Price** or relative **Points** ($|p - p_{	ext{entry}}|$).

#### Quick Selection Bar Controls
1. Drag handle
2. Profit Zone swatch (`profitColor` $	o$ default `#08998133`)
3. Loss Zone swatch (`lossColor` $	o$ default `#f2364533`)
4. Line width dropdown (1–4px)
5. Line style dropdown (solid/dashed/dotted)
6. Text color swatch (`text.color`)
7. Text size dropdown (`text.size`)
8. Bold / Italic toggles
9. Settings Gear, Lock, Delete, Kebab overflow

#### Full Settings Dialog Sections
- **Account Section**: Risk % (numeric, 0–100, step 0.1), Account Balance (numeric, integer), Position Size (numeric).
- **Levels Section**: Direction select (`long` | `short`), Entry price, Stop price/points (with Price/Points unit select), Target price/points (with Price/Points unit select).
- **Display Section**: 6 toggles (`showText`, `showHeader`, `showLossSize`, `showTargetLabel`, `showStopLabel`, `showPrices`).
- **Live Summary**: Tabular numeric string: `"LONG · R:R 2.00 — Loss 100 · Size 0.50"`.

### 2.4 Linear Regression Channel
**Source**: `src/core/drawings/types/RegressionChannel.ts` (lines 1–210)

A 2-anchor, data-driven channel that calculates a least-squares linear regression over all bar closing prices in the anchor time range $[t_0, t_1]$.

#### Mathematical Formulas
$$ar{t} = rac{1}{n}\sum i, \quad ar{y} = rac{1}{n}\sum 	ext{close}_i$$
$$	ext{slope } m = rac{\sum (i - ar{t})(	ext{close}_i - ar{y})}{\sum (i - ar{t})^2}, \quad 	ext{intercept } b = ar{y} - mar{t}$$
$$	ext{Standard Error } \sigma = \sqrt{rac{1}{n}\sum (	ext{close}_i - (b + m \cdot i))^2}$$
$$	ext{Channel Width } = \pm 2\sigma \quad (	ext{DEVIATIONS} = 2)$$
$$	ext{Goodness of Fit } R^2 = rac{[\sum (i - ar{t})(	ext{close}_i - ar{y})]^2}{\sum (i - ar{t})^2 \sum (	ext{close}_i - ar{y})^2}$$

#### Regression Channel Schema & UI Controls
The channel does not use flat `style.lineColor` or `style.fillColor`. It defines a dedicated `reg` namespace:
- `reg.midColor` & `reg.midStyle`: Midline color and stroke pattern.
- `reg.upperColor` & `reg.upperStyle`: Upper $+2\sigma$ channel line color and style.
- `reg.lowerColor` & `reg.lowerStyle`: Lower $-2\sigma$ channel line color and style.
- `reg.upperFill`: Fill between midline and upper line (default `#0899811a`).
- `reg.lowerFill`: Fill between midline and lower line (default `#f236451a`).
- `reg.showR2`: Boolean toggle controlling whether $R^2$ percentage is painted at the origin.

#### Quick Selection Bar Layout
Midline Color Swatch $	o$ Midline Style Dropdown $	o$ Upper Line Color Swatch $	o$ Upper Line Style Dropdown $	o$ Lower Line Color Swatch $	o$ Lower Line Style Dropdown $	o$ Upper Fill Swatch $	o$ Lower Fill Swatch $	o$ Show $R^2$ Toggle Button.

### 2.5 Anchored VWAP & Fixed Range Volume Profile (FRVP)

#### Anchored VWAP (`type: 'anchoredvwap'`)
**Source**: `src/core/drawings/types/AnchoredVwap.ts` (lines 1–190)
- **Anchor**: Single time anchor (`role: 'anchor'`, `free: 'x'`). Data-driven; ignores anchor price.
- **Calculation**: Accumulates forward from anchor time $t_0$:
  $$	ext{Typical Price } TP_i = rac{H_i + L_i + C_i}{3}, \quad VWAP_k = rac{\sum_{i=0}^k TP_i \cdot V_i}{\sum_{i=0}^k V_i}$$
  $$\sigma_k = \sqrt{rac{\sum TP_i^2 \cdot V_i}{\sum V_i} - VWAP_k^2}$$
  $$	ext{Bands} = VWAP_k \pm (	ext{multiplier} \cdot \sigma_k)$$
- **Schema & Quick Bar**: Midline Color Swatch (`vwap.midColor`), Midline Style (`vwap.midStyle`), Multiplier Dropdown (`vwap.multiplier`: $0.5\sigma, 1\sigma, 1.5\sigma, 2\sigma, 2.5\sigma, 3\sigma, 4\sigma, 5\sigma$), Upper Band Color (`vwap.upperColor`), Lower Band Color (`vwap.lowerColor`), Band Fill (`vwap.bandFill`).

#### Fixed Range Volume Profile (`type: 'fixedrangevp'`)
**Source**: `src/core/drawings/types/FixedRangeVolumeProfile.ts`, `DrawingSettingsSections.ts` (lines 185–260)
- **Anchors**: 2 time anchors defining the calculation window $[t_{	ext{start}}, t_{	ext{end}}]$.
- **Schema & Custom Settings Section**:
  - **Rows**: Number of price bins (1–500, default 24).
  - **Value Area %**: Percentage of total volume inside VA (default 70%).
  - **Width %**: Max histogram width relative to the bar range (default 30%).
  - **Anchor**: Alignment side (`'right'` | `'left'`).
  - **Volume Colors**: Up Volume (`frvp.upColor`), Down Volume (`frvp.downColor`), Value Area Up (`frvp.vaUpColor`), Value Area Down (`frvp.vaDownColor`).
  - **Key Levels (with toggle, color swatch, and line style per level)**:
    - VAH (`frvp.showVah`, `frvp.vahColor`, `frvp.vahStyle`)
    - VAL (`frvp.showVal`, `frvp.valColor`, `frvp.valStyle`)
    - POC (`frvp.showPoc`, `frvp.pocColor`, `frvp.pocStyle`)
    - Developing POC (`frvp.showDevelopingPoc`, `frvp.developingPocColor`, `frvp.developingPocStyle`)
    - Developing VA (`frvp.showDevelopingVa`, `frvp.developingVaColor`, `frvp.developingVaStyle`)

### 2.6 Price Action & Smart Money Concepts (FVG, Order Block, Liquidity)
**Source**: `src/core/drawings/types/PriceActionZone.ts`, `FairValueGap.ts`, `OrderBlock.ts`, `Liquidity.ts`, `priceAction.ts`

- **Fair Value Gap (`type: 'fairvaluegap'`)**:
  - Detects 3-candle imbalance (Bullish: $L_{i+1} > H_{i-1}$; Bearish: $H_{i+1} < L_{i-1}$).
  - Schema: Extend (`'tested'` | `'half'` | `'filled'` | `'always'`), Bullish Color (`gap.upColor`), Bearish Color (`gap.downColor`), Midline (`gap.midline`), Border (`gap.border`), Fade at End (`gap.fade`), Inversion (`gap.inverse`: once price fills the gap, inverts and projects the other way as support/resistance).
- **Order Block (`type: 'orderblock'`)**:
  - Detects last down-close candle before up move (Bullish) or up-close candle before down move (Bearish).
  - Schema: Zone source (`'body'` | `'wick'`), Extend (`'tested'` | `'half'` | `'broken'` | `'always'`), Bullish/Bearish fills, Midline, Border, Fade, Breaker Block (`block.breaker`: once broken, projects opposite direction as a breaker zone).
- **Liquidity (`type: 'liquidity'`)**:
  - Horizontal level resting at candle high or low.
  - Schema: Extend (`'swept'` | `'broken'` | `'always'`), Mark Sweep (`liq.markSweep`: paints an indicator glyph on the sweeping wick).

### 2.7 Advanced Geometric Tools (Dedekind, Mach, Magnifier)
- **Dedekind Tessellation (`type: 'dedekind'`)**: Modular group hyperbolic tiling. Schema includes `maxCurvature` (preset options: 4, 8, 12, 16, 24, 32, 48, 64; default 24).
- **Sonic / Supersonic (`type: 'sonic'`, `'supersonic'`, `'goldensonic'`, `'goldensupersonic'`)**: Shockwave cone physics simulation. Schema includes `mach` (Mach number: 1.5–5.0), `waveCount` (Waves: 3–12), `showRatios`.
- **Magnifier (`type: 'magnifier'`)**: Sub-timeframe canvas viewport inset. Schema includes `magnifier.timeframe` (`'auto'`, `'1'`, `'5'`, `'15'`, `'30'`, `'60'`, `'240'`, `'D'`), `magnifier.upColor`, `magnifier.downColor`, and border styling.

## 3. Quick / Compact Toolbar (`DrawingSettingsPopup`) Architecture
**Source**: `src/renderers/native/drawings/DrawingSettingsPopup.ts` (lines 1–1214)

### 3.1 Positioning, Anchoring, and Dragging Engine
The quick toolbar is an interactive, floating horizontal control bar rendered directly into the chart container (`.vela-dpop`).
- **Clearance Floating**: Sits above or below the drawing's pixel bounding box (`PopupAnchor: { x, y, w, h }`). If space allows, it prefers sitting 12px above the top handle; if crowded against the top toolbar, it flips below the bottom edge.
- **Draggable Grip**: Includes a leading move handle (`.vela-dpop-grip`, 30px width on desktop, 44px on touch). Users can drag the toolbar anywhere on the chart canvas; custom drag offsets persist while that selection remains active.
- **Directional Tooltips**: Floating tooltips flip dynamically above or below the toolbar depending on screen clearance.
- **Event Isolation**: `pointerdown` on buttons stops propagation to canvas, preventing inadvertent deselection or chart panning.

### 3.2 Multi-Selection Mechanics
When multiple drawings are selected simultaneously, the toolbar switches into a multi-selection unification mode:
- **`sharedPaths(drawings: readonly Drawing[]): Set<string>`**: Computes the set intersection of schema paths across all selected drawings. A control is rendered only if **every** selected drawing supports that field path.
- **`commonValue<T>(drawings: readonly Drawing[], read: (d: Drawing) => T): T | Mixed`**: If all selected drawings share the identical property value, that value is displayed. If any disagree, the function returns the `MIXED` symbol.
- **Visual Representation of `MIXED`**:
  - Buttons with active states render with a dashed outline and half-strength background (`.vela-dpop-btn[data-active='mixed']`).
  - Color swatches display a multi-color striped icon representing the distinct values in use (`distinctValues(drawings, read)`).
- **Single-Edit Unification**: Interacting with a mixed control applies the user's chosen value across all selected drawings simultaneously via `actions.patch({ [path]: v })`.
- **Panel Suppression**: Single-drawing complex inspectors (level tables, position sizing math, text input fields) are hidden when `drawings.length > 1`.

### 3.3 Strict Control Pipeline and Execution Order
The quick toolbar inspects the active `paths: Set<string>` and populates controls in an exact, deterministic pipeline:

```
[01. Move Grip] ⠿
      │
[02. Icon Glyph & Size] (if paths.has('glyph') or ('size'))
      │
[03. Magnifier TF & Candle Colors] (if paths.has('magnifier.timeframe'))
      │
[04. Primary Line/Border Color Swatch] (paths.has('style.lineColor'))
      │
[05. Line Width Selector] (paths.has('style.lineWidth'))
      ├─ 1–4px dropdown ladder (hairline tools)
      └─ Free numeric input 4–60px (markers/highlighters)
      │
[06. Line Style Dropdown] (paths.has('style.lineStyle') ➔ solid/dashed/dotted)
      │
[07. Fill Color Swatch] (paths.has('style.fillColor') ➔ hex + alpha)
      │
[08. Position Tool Swatches] (if paths.has('riskPercent'))
      ├─ Profit Zone Color Swatch (profitColor)
      └─ Loss Zone Color Swatch (lossColor)
      │
[09. Regression Channel Controls] (if paths.has('reg.midColor'))
      ├─ Midline Color & Style
      ├─ Upper Line Color & Style
      ├─ Lower Line Color & Style
      ├─ Upper & Lower Fill Swatches
      └─ R² Goodness-of-Fit Toggle Button
      │
[10. Anchored VWAP Controls] (if paths.has('vwap.midColor'))
      ├─ Midline Color & Style
      ├─ Band Multiplier Dropdown (0.5σ .. 5σ)
      ├─ Upper & Lower Band Colors
      └─ Band Fill Swatch
      │
[11. Geometry Parameters]
      ├─ Dedekind Max Curvature Dropdown (paths.has('maxCurvature'))
      ├─ Supersonic Mach Number Dropdown (paths.has('mach'))
      └─ Sonic Wave Count Dropdown (paths.has('waveCount'))
      │
[12. Range Measurement Toggles]
      ├─ Price Delta Toggle Button (paths.has('showPrice'))
      └─ Date Delta Toggle Button (paths.has('showDate'))
      │
[13. Text & Typography Controls]
      ├─ Text Color Swatch (paths.has('text.color'))
      ├─ Text Size Dropdown (paths.has('text.size'))
      ├─ Bold & Italic Toggles (paths.has('text.bold' / 'italic'))
      └─ Expandable Text Input Button (paths.has('text.value'))
      │
[14. Levelled Tool Sizes] (if editableLevels())
      ├─ Numbers Size Dropdown (numbersSize)
      └─ Labels Size Dropdown (labelsSize)
      │
[15. Trailing Fixed Group]
      ├─ Vertical Divider
      ├─ Settings Gear Icon Button (Single-selection only ➔ opens full panel)
      ├─ Lock / Unlock Toggle Button
      ├─ Delete Trash Button (colored --vela-danger)
      └─ Kebab Overflow Menu Button (Bring to Front, Send to Back, Reset Settings)
```

### 3.4 Multi-Color and Complex Tool Quick-Bar Representations
- **Multi-Level Tools (Fibonacci, Gann)**: Do NOT dump 10+ individual level colors onto the compact bar. Instead, line width and line style control all levels globally, while font sizes (`numbersSize`, `labelsSize`) are adjustable from the bar. Individual level colors live exclusively in the full settings panel.
- **Channels**: Standard channels show single line color, line width, line style, and body fill swatch. Linear Regression Channel exposes granular controls for all 3 lines and both fills.
- **Position Tool**: Exposes two high-contrast bucket swatches side-by-side (`profitColor` green, `lossColor` red), followed by line width and typography.

---

## 4. Full Settings Dialog (`DrawingSettingsPanel` & Sections) Architecture
**Source**: `src/renderers/native/drawings/DrawingSettingsPanel.ts` (lines 1–1120), `DrawingSettingsSections.ts` (lines 1–210)

### 4.1 Shell, Folds, and Accordion Hierarchy
The settings dialog (`.vela-dsp`) is a modal popup floating over the chart with a fixed width of 360px and a scrollable body:
- **Accordion Architecture**: Rather than tab switching that hides other settings, Vela uses collapsible folds (`.vela-dsp-fold`).
  - Fold Header (`.vela-dsp-fold-h`): Contains section title, chevron icon, and live summary string (`.vela-dsp-fold-s`).
  - Persistent Fold State: Fold open/closed states persist in memory per drawing type (`openFolds: Map<string, Set<string>>`).
- **Dialog Header**:
  - Drag handle grip (`⠿`).
  - Localized drawing type title (`title`).
  - Saved Looks / Templates dropdown menu button.
  - Close button (`×`).
- **Dialog Footer**:
  - Reset Settings button (left-aligned text button).
  - Cancel button (reverts all edits back to snapshot via `actions.restore(snapshot)`).
  - OK button (commits changes and closes modal).

```
┌─────────────────────────────────────────────────────────────────┐
│ ⠿ Trend Line                    [ Style: Support ▾ ]         ×  │
├─────────────────────────────────────────────────────────────────┤
│ ▼ LOOK                                                          │
│   Line               [ Color Swatch ] [ 2px ▾ ] [ Solid ▾ ]     │
│   Extend             [ None | Left | Right | Both ]             │
│   Ends               ( ) Start Arrow   (•) End Arrow            │
├─────────────────────────────────────────────────────────────────┤
│ ▶ OPTIONS                                                       │
├─────────────────────────────────────────────────────────────────┤
│ ▼ TEXT                                                 “Breakout”│
│   ┌───────────────────────────────────────────────────────────┐ │
│   │ Breakout above resistance                                 │ │
│   └───────────────────────────────────────────────────────────┘ │
│   Style              [ Color Swatch ] [ Normal ▾ ] [B] [I]      │
│   Position           [ Start | Middle | End ]                   │
│   Side               [ Above | Below ]                          │
├─────────────────────────────────────────────────────────────────┤
│ ▶ COORDINATES                                      182.40 → 195.10│
├─────────────────────────────────────────────────────────────────┤
│ ▶ VISIBILITY                                      All Timeframes│
├─────────────────────────────────────────────────────────────────┤
│ Reset settings                                   [Cancel]  [ OK ]│
└─────────────────────────────────────────────────────────────────┘
```

### 4.2 Look & Cosmetics Block (`lookBlock`)
Aggregates core visual styling:
- **Line Row**: Line color swatch, line width ladder or numeric input, and line style segmented button.
- **Extend Segmented Control**: When `style.extendLeft` and `style.extendRight` exist, renders 4-way segmented icon buttons: `Don't extend`, `Extend left`, `Extend right`, `Extend both ways`.
- **Arrow Ends**: When `style.arrowLeft` or `style.arrowRight` exist, renders toggleable chips: `Start arrow`, `End arrow`.
- **Fill Row**: Fill color swatch with embedded alpha transparency.

### 4.3 Data-Driven Options Block (`optionsBlock`)
Renders all remaining schema fields that are not styled in the Look block or rich domain blocks:
- **Auto-Pairing (`pairLabel`)**: Intelligently merges consecutive fields into compact rows:
  - `"Upper line color"` (`color`) + `"Upper line style"` (`lineStyle`) $	o$ merged into one `"Upper line"` row with swatch + style selector.
  - `"Upper band color"` + `"Lower band color"` $	o$ merged into one `"Bands"` row with two swatches.
- **Conditional Visibility (`when`)**: Watches target paths and toggles DOM element visibility dynamically:
  ```typescript
  if (field.when) {
      build.watch(() => {
          rowElement.hidden = !field.when.in.includes(readPath(liveDrawing, field.when.path));
      });
  }
  ```

### 4.4 Level Editor Block (`levelsBlock`)
Dedicated level matrix for `FibLevels`, `FibRatios`, and `MachFigure`:
- **Preset Selector**: Segmented bar at top for `FibRetracement`: `[ Classic | Extension | OTE ]`.
- **Two-Column Responsive Grid (`.vela-dsp-lv`)**:
  - Each cell (`.vela-dsp-lv-c`) contains:
    1. Toggle Switch (enables/disables ratio)
    2. Number Input (ratio value with 0.01 step and blur commit)
    3. Color Swatch (custom per-level color picker)
  - Inactive levels remain in the grid with dimmed inputs (`data-off`), allowing one-click activation.
- **Level Display Flags**: Toggle chips for `Ratios`, `Prices`, `Background` (fill bands), and `Reverse`.
- **Label Side Selector**: Segmented button: `Left | Right`.

### 4.5 Rich Domain Sections (`DrawingSettingsSections.ts`)
- **Position Section (`buildPositionSection`)**:
  - Uses `fieldGrid({ variant: 'inputs' })`.
  - Number inputs with tabular numeric formatting and bounds clamping.
  - Direction select with instant level inversion.
  - Level mode switches between absolute `Price` and relative `Points`.
  - Six granular visibility toggles.
- **Volume Profile Section (`buildProfileSection`)**:
  - Rows numeric stepper (1–500).
  - Value Area % and Width % sliders/steppers.
  - Anchor alignment select (`Right` / `Left`).
  - Quad color swatches: Up Volume, Down Volume, Value Area Up, Value Area Down.
  - Level rows for VAH, VAL, POC, Developing POC, and Developing VA with switch + label + color swatch + line style select.

### 4.6 Text & Label Fold (`textFold`)
- **Content-First vs. Shape Labels**: If `textIsContent: true` (Text, Note, Callout), the text editor leads the panel as an open block. If text is an optional label on a shape, it sits in a collapsible fold summarizing the current text.
- **Auto-Growing TextArea**: Supports multiline text (up to 6 lines) and stops keyboard event bubbling to prevent triggering chart shortcuts.
- **Typography Controls**: Text color, text size, bold chip, italic chip.
- **Line Attachment Settings**: For line tools (`LINE_LABEL_TYPES`), exposes position along the line (`Start | Middle | End`) and side of the line (`Above | Below`).

### 4.7 Coordinates (Points) Fold (`pointsFold`)
- Displays all anchor points (up to 8 points).
- Suppressed for freehand strokes (`freehand`, `highlighter`), vertical lines, and position tools (`NO_POINTS`).
- **Precision Price Inputs**: Numeric inputs formatted to the symbol's exact decimal precision (`priceDecimals`), editable on blur.
- **Point Role Labels**: Single-anchor tools display `"Price"` or `"Time"`; multi-anchor tools label points alphabetically (`A`, `B`, `C`...).
- **Formatted Timestamps**: Shows human-readable dates/times formatted to the chart's active time zone.

### 4.8 Timeframe Visibility (Show-On) Fold (`showOnFold`)
Controls per-drawing multi-timeframe visibility:
- **9 Standard Timeframe Bands**:
  1. `s` (Seconds: 0 to <1m)
  2. `1` (1m: 1m to <5m)
  3. `5` (5m: 5m to <15m)
  4. `15` (15m: 15m to <1h)
  5. `60` (1H: 1h to <4h)
  6. `240` (4H: 4h to <1D)
  7. `D` (Daily: 1D to <1W)
  8. `W` (Weekly: 1W to <1M)
  9. `M` (Monthly: 1M+)
- **Interactive Matrix**: A 5-column button grid. Each button toggles visibility on that band.
- **Active Indicator**: A colored dot appears on the button matching the currently displayed chart timeframe.
- **Warning Notice**: Displays `"Hidden on this timeframe"` or `"Hidden on every timeframe"` when appropriate.

### 4.9 Tool Templates & Saved Looks
- Allows users to save styled configurations as named presets.
- Serialized under `DrawingToolDefaults: { style, text, props }`.
- Templates dropdown in the dialog header supports:
  - Applying built-in templates (Support/Resistance/Projection, Demand/Supply).
  - Saving the current look with a custom name.
  - Hover previewing templates on the chart before applying (`preview(settings)`).
  - Deleting custom saved templates.

## 5. Complete Catalog of Every Vela Drawing Tool (79 Types)
Below is the complete reference specification for all 79 drawing types registered in Vela's core registry (`src/core/drawings/registry.ts`). Every tool is documented with its anchor configuration, placement behavior, complete settings schema, compact selection bar controls, full settings dialog structure, and exact source file references.
### Master Tool Overview Matrix
| # | Type Key | Display Label | Group | Anchors | Mode | Special Behavior / Custom Controls |
|---|---|---|---|---|---|---|
| 1 | `trendline` | **Trend Line** | `lines` | - | - | `TrendLine` |
| 2 | `hline` | **Horizontal Line** | `lines` | - | - | `HorizontalLine` |
| 3 | `ray` | **Ray** | `lines` | - | - | `Ray` |
| 4 | `extendedline` | **Extended Line** | `lines` | - | - | `ExtendedLine` |
| 5 | `vline` | **Vertical Line** | `lines` | - | - | `VerticalLine` |
| 6 | `hray` | **Horizontal Ray** | `lines` | - | - | `HorizontalRay` |
| 7 | `crossline` | **Cross Line** | `lines` | - | - | `CrossLine` |
| 8 | `infoline` | **Info Line** | `lines` | - | - | `InfoLine` |
| 9 | `trendangle` | **Trend Angle** | `lines` | - | - | `TrendAngle` |
| 10 | `box` | **Rectangle** | `shapes` | - | - | `Box` |
| 11 | `text` | **Text** | `annotations` | - | - | `TextLabel` |
| 12 | `callout` | **Callout** | `annotations` | - | - | `Callout` |
| 13 | `note` | **Note** | `annotations` | - | - | `Note` |
| 14 | `pricenote` | **Price Note** | `annotations` | - | - | `PriceNote` |
| 15 | `comment` | **Comment** | `annotations` | - | - | `Comment` |
| 16 | `pricelabel` | **Price Label** | `annotations` | - | - | `PriceLabel` |
| 17 | `signpost` | **Signpost** | `annotations` | - | - | `Signpost` |
| 18 | `parallelchannel` | **Parallel Channel** | `channels` | - | - | `ParallelChannel` |
| 19 | `disjointchannel` | **Disjoint Channel** | `channels` | - | - | `DisjointChannel` |
| 20 | `flattopbottom` | **Flat Top/Bottom** | `channels` | - | - | `FlatTopBottom` |
| 21 | `regressionchannel` | **Linear Regression** | `channels` | - | - | `RegressionChannel` |
| 22 | `pitchfork` | **Pitchfork** | `pitchforks` | - | - | `Pitchfork` |
| 23 | `schiffpitchfork` | **Schiff Pitchfork** | `pitchforks` | - | - | `SchiffPitchfork` |
| 24 | `modifiedschiffpitchfork` | **Modified Schiff Pitchfork** | `pitchforks` | - | - | `ModifiedSchiffPitchfork` |
| 25 | `insidepitchfork` | **Inside Pitchfork** | `pitchforks` | - | - | `InsidePitchfork` |
| 26 | `arrow` | **Arrow** | `shapes` | - | - | `Arrow` |
| 27 | `ellipse` | **Ellipse** | `shapes` | - | - | `Ellipse` |
| 28 | `triangle` | **Triangle** | `shapes` | - | - | `Triangle` |
| 29 | `polyline` | **Polyline** | `shapes` | - | - | `Polyline` |
| 30 | `freehand` | **Brush** | `shapes` | - | - | `Freehand` |
| 31 | `highlighter` | **Highlighter** | `shapes` | - | - | `Highlighter` |
| 32 | `circle` | **Circle** | `shapes` | - | - | `Circle` |
| 33 | `rotatedrect` | **Rotated Rectangle** | `shapes` | - | - | `RotatedRect` |
| 34 | `path` | **Path** | `shapes` | - | - | `Path` |
| 35 | `arc` | **Arc** | `shapes` | - | - | `Arc` |
| 36 | `curve` | **Curve** | `shapes` | - | - | `Curve` |
| 37 | `arrowmarkup` | **Arrow Mark Up** | `shapes` | - | - | `ArrowMarkUp` |
| 38 | `arrowmarkdown` | **Arrow Mark Down** | `shapes` | - | - | `ArrowMarkDown` |
| 39 | `flagmark` | **Flag** | `stamps` | - | - | `FlagMark` |
| 40 | `iconstamp` | **Icon** | `stamps` | - | - | `IconStamp` |
| 41 | `fibretracement` | **Fib Retracement** | `fibonacci` | - | - | `FibRetracement` |
| 42 | `fibextension` | **Fib Extension** | `fibonacci` | - | - | `FibExtension` |
| 43 | `fibextensiontrend` | **Trend-Based Fib Extension** | `fibonacci` | - | - | `FibExtensionTrend` |
| 44 | `fibfan` | **Fib Fan** | `fibonacci` | - | - | `FibFan` |
| 45 | `fibtimezones` | **Fib Time Zones** | `fibonacci` | - | - | `FibTimeZones` |
| 46 | `fibchannel` | **Fib Channel** | `fibonacci` | - | - | `FibChannel` |
| 47 | `fibspeedfan` | **Fib Speed Resistance Fan** | `fibonacci` | - | - | `FibSpeedFan` |
| 48 | `trendfibtime` | **Trend-Based Fib Time** | `fibonacci` | - | - | `TrendFibTime` |
| 49 | `fibcircles` | **Fib Circles** | `fibonacci` | - | - | `FibCircles` |
| 50 | `fibarcs` | **Fib Speed Resistance Arcs** | `fibonacci` | - | - | `FibArcs` |
| 51 | `fibwedge` | **Fib Wedge** | `fibonacci` | - | - | `FibWedge` |
| 52 | `fibspiral` | **Fib Spiral** | `fibonacci` | - | - | `FibSpiral` |
| 53 | `gannfan` | **Gann Fan** | `fibonacci` | - | - | `GannFan` |
| 54 | `gannbox` | **Gann Box** | `fibonacci` | - | - | `GannBox` |
| 55 | `gannsquare` | **Gann Square** | `fibonacci` | - | - | `GannSquare` |
| 56 | `dedekind` | **Dedekind Tessellation** | `geometry` | - | - | `DedekindTessellation` |
| 57 | `sonic` | **Sonic** | `geometry` | - | - | `Sonic` |
| 58 | `supersonic` | **Supersonic** | `geometry` | - | - | `Supersonic` |
| 59 | `goldensonic` | **Golden Sonic** | `geometry` | - | - | `GoldenSonic` |
| 60 | `goldensupersonic` | **Golden Supersonic** | `geometry` | - | - | `GoldenSupersonic` |
| 61 | `xabcd` | **XABCD Pattern** | `patterns` | - | - | `XABCD` |
| 62 | `abcd` | **ABCD Pattern** | `patterns` | - | - | `ABCDPattern` |
| 63 | `elliottimpulse` | **Elliott Impulse Wave (1-5)** | `patterns` | - | - | `ElliottImpulse` |
| 64 | `elliottcorrection` | **Elliott Correction Wave (ABC)** | `patterns` | - | - | `ElliottCorrection` |
| 65 | `headshoulders` | **Head & Shoulders** | `patterns` | - | - | `HeadShoulders` |
| 66 | `gartley` | **Gartley** | `patterns` | - | - | `Gartley` |
| 67 | `bat` | **Bat** | `patterns` | - | - | `Bat` |
| 68 | `butterfly` | **Butterfly** | `patterns` | - | - | `Butterfly` |
| 69 | `crab` | **Crab** | `patterns` | - | - | `Crab` |
| 70 | `shark` | **Shark** | `patterns` | - | - | `Shark` |
| 71 | `cypher` | **Cypher** | `patterns` | - | - | `Cypher` |
| 72 | `datepricerange` | **Date & Price Range** | `measure` | - | - | `DatePriceRange` |
| 73 | `position` | **Long/Short Position** | `measure` | - | - | `PositionTool` |
| 74 | `magnifier` | **Magnifier** | `measure` | - | - | `Magnifier` |
| 75 | `anchoredvwap` | **Anchored VWAP** | `measure` | - | - | `AnchoredVwap` |
| 76 | `fixedrangevp` | **Fixed Range Volume Profile** | `measure` | - | - | `FixedRangeVolumeProfile` |
| 77 | `fairvaluegap` | **Fair Value Gap** | `priceaction` | - | - | `FairValueGap` |
| 78 | `orderblock` | **Order Block** | `priceaction` | - | - | `OrderBlock` |
| 79 | `liquidity` | **Liquidity** | `priceaction` | - | - | `Liquidity` |

---

### 5.1 Lines (9 Tools)

#### 1. Trend Line (`trendline`)
- **Label**: `Trend Line` | **Group**: `lines` | **Class**: `TrendLine` (`src/core/drawings/types/TrendLine.ts#L11-L82`)
- **Anchors**: 2 (`slots: [{ role: 'p1', free: 'both' }, { role: 'p2', free: 'both' }]`) | **Mode**: `click` (click point 1, click point 2)
- **Default Style**: `{ lineColor: DEFAULT_DRAWING_COLOR, lineWidth: 2, lineStyle: 'solid' }`
- **Settings Schema**:
  - `style.lineColor` (`kind: 'color'`, `group: 'line'`)
  - `style.lineWidth` (`kind: 'number'`, `min: 1`, `max: 10`, `step: 1`, `group: 'line'`)
  - `style.lineStyle` (`kind: 'lineStyle'`, `options: LINE_STYLE_OPTIONS`, `group: 'line'`)
  - `style.arrowRight` (`kind: 'boolean'`, `label: 'Arrow'`, `group: 'line'`)
  - `style.extendLeft` (`kind: 'boolean'`, `label: 'Extend left'`, `group: 'line'`)
  - `style.extendRight` (`kind: 'boolean'`, `label: 'Extend right'`, `group: 'line'`)
  - `text.value`, `text.color`, `text.size`, `text.bold`, `text.italic` (`group: 'text'`)
- **Quick Selection Bar**: Move grip $	o$ Line color swatch $	o$ Line width dropdown (1–4px) $	o$ Line style dropdown $	o$ Text button (expandable popover) $	o$ Settings gear $	o$ Lock $	o$ Delete $	o$ Kebab.
- **Full Settings Dialog**: Look block (Line row with color/width/style, Extend segmented control [None/Left/Right/Both], Arrow chip [End Arrow]), Text fold (textarea, color, size, bold/italic, Position along line [Start/Middle/End], Side of line [Above/Below]), Points fold (Points A & B price/time), Show-On fold (9 timeframe bands).

#### 2. Horizontal Line (`hline`)
- **Label**: `Horizontal Line` | **Group**: `lines` | **Class**: `HorizontalLine` (`src/core/drawings/types/HorizontalLine.ts#L10-L63`)
- **Anchors**: 1 (`slots: [{ role: 'p', free: 'y' }]`) | **Mode**: `click` (1 click places at price level; ignores x)
- **Default Style**: `{ lineColor: DEFAULT_DRAWING_COLOR, lineWidth: 2, lineStyle: 'solid' }`
- **Settings Schema**: `...LINE_FIELDS`, `...TEXT_FIELDS` (no extend fields; horizontally infinite by definition).
- **Quick Selection Bar**: Move grip $	o$ Line color swatch $	o$ Line width $	o$ Line style $	o$ Text button $	o$ Settings $	o$ Lock $	o$ Delete $	o$ Kebab.
- **Full Settings Dialog**: Look block (Line row), Text fold, Points fold (Point price input, formatted time), Show-On fold.

#### 3. Ray (`ray`)
- **Label**: `Ray` | **Group**: `lines` | **Class**: `Ray` (`src/core/drawings/types/Ray.ts#L9-L62`)
- **Anchors**: 2 (`slots: [{ role: 'p1', free: 'both' }, { role: 'p2', free: 'both' }]`) | **Mode**: `click` (extends indefinitely through anchor 2 to right edge).
- **Default Style**: `{ lineColor: DEFAULT_DRAWING_COLOR, lineWidth: 2, lineStyle: 'solid' }`
- **Settings Schema**: `...LINE_FIELDS`, `...TEXT_FIELDS`.
- **Quick Selection Bar**: Same as `trendline`.
- **Full Settings Dialog**: Look block (Line row), Text fold, Points fold (A & B), Show-On fold.

#### 4. Extended Line (`extendedline`)
- **Label**: `Extended Line` | **Group**: `lines` | **Class**: `ExtendedLine` (`src/core/drawings/types/ExtendedLine.ts#L8-L23`)
- **Anchors**: 2 (`slots: [{ role: 'p1', free: 'both' }, { role: 'p2', free: 'both' }]`) | **Mode**: `click` (extends both ways indefinitely).
- **Default Style**: `{ lineColor: DEFAULT_DRAWING_COLOR, lineWidth: 2, lineStyle: 'solid' }`
- **Settings Schema**: Inherits `TwoPointLine` (`...LINE_FIELDS`, `...TEXT_FIELDS`).
- **Quick Selection Bar & Dialog**: Look block, Text fold, Points fold, Show-On fold.

#### 5. Vertical Line (`vline`)
- **Label**: `Vertical Line` | **Group**: `lines` | **Class**: `VerticalLine` (`src/core/drawings/types/VerticalLine.ts#L9-L57`)
- **Anchors**: 1 (`slots: [{ role: 'p', free: 'x' }]`) | **Mode**: `click` (spans full pane height at bar time).
- **Default Style**: `{ lineColor: DEFAULT_DRAWING_COLOR, lineWidth: 2, lineStyle: 'solid' }`
- **Settings Schema**: `...LINE_FIELDS`, `...TEXT_FIELDS`.
- **Quick Selection Bar & Dialog**: Look block, Text fold, Show-On fold. (*Note: Suppressed from Points fold via `NO_POINTS`*).

#### 6. Horizontal Ray (`hray`)
- **Label**: `Horizontal Ray` | **Group**: `lines` | **Class**: `HorizontalRay` (`src/core/drawings/types/HorizontalRay.ts#L9-L62`)
- **Anchors**: 1 (`slots: [{ role: 'p', free: 'both' }]`) | **Mode**: `click` (origin at anchor time/price, projects right indefinitely).
- **Default Style**: `{ lineColor: DEFAULT_DRAWING_COLOR, lineWidth: 2, lineStyle: 'solid' }`
- **Settings Schema**: `...LINE_FIELDS`, `...TEXT_FIELDS`.
- **Quick Selection Bar & Dialog**: Look block, Text fold, Points fold (single origin point), Show-On fold.

#### 7. Cross Line (`crossline`)
- **Label**: `Cross Line` | **Group**: `lines` | **Class**: `CrossLine` (`src/core/drawings/types/CrossLine.ts#L9-L62`)
- **Anchors**: 1 (`slots: [{ role: 'p', free: 'both' }]`) | **Mode**: `click` (draws full-width horizontal and full-height vertical line crossing at anchor).
- **Default Style**: `{ lineColor: DEFAULT_DRAWING_COLOR, lineWidth: 2, lineStyle: 'solid' }`
- **Settings Schema**: `...LINE_FIELDS`, `...TEXT_FIELDS`.
- **Quick Selection Bar & Dialog**: Look block, Text fold, Points fold, Show-On fold.

#### 8. Info Line (`infoline`)
- **Label**: `Info Line` | **Group**: `lines` | **Class**: `InfoLine` (`src/core/drawings/types/InfoLine.ts#L5-L10`)
- **Anchors**: 2 (`slots: [{ role: 'p1', free: 'both' }, { role: 'p2', free: 'both' }]`) | **Mode**: `click`
- **Default Style**: `{ lineColor: DEFAULT_DRAWING_COLOR, lineWidth: 2, lineStyle: 'solid' }`
- **Settings Schema**: Inherits `TwoPointLine` (`...LINE_FIELDS`, `...TEXT_FIELDS`). Painter automatically draws midpoint readout plate containing price delta, percentage delta, bar count, and angle.
- **Quick Selection Bar**: Same as `trendline`.
- **Full Settings Dialog**: Look block, Text fold, Points fold, Show-On fold.

#### 9. Trend Angle (`trendangle`)
- **Label**: `Trend Angle` | **Group**: `lines` | **Class**: `TrendAngle` (`src/core/drawings/types/TrendAngle.ts#L5-L10`)
- **Anchors**: 2 (`slots: [{ role: 'p1', free: 'both' }, { role: 'p2', free: 'both' }]`) | **Mode**: `click`
- **Default Style**: `{ lineColor: DEFAULT_DRAWING_COLOR, lineWidth: 2, lineStyle: 'solid' }`
- **Settings Schema**: Inherits `TwoPointLine` (`...LINE_FIELDS`, `...TEXT_FIELDS`). Painter renders a baseline ray and angle arc with degree readout.
- **Quick Selection Bar & Dialog**: Look block, Text fold, Points fold, Show-On fold.

---

### 5.2 Channels & Pitchforks (8 Tools)

#### 10. Parallel Channel (`parallelchannel`)
- **Label**: `Parallel Channel` | **Group**: `channels` | **Class**: `ParallelChannel` (`src/core/drawings/types/ParallelChannel.ts#L10-L75`)
- **Anchors**: 3 (`p1`, `p2` baseline, `offset` width handle with `free: 'y'`) | **Mode**: `click` (3 clicks)
- **Default Style**: `{ lineColor: DEFAULT_DRAWING_COLOR, lineWidth: 2, lineStyle: 'solid', fillColor: `${DEFAULT_DRAWING_COLOR}1a` }`
- **Settings Schema**: `...LINE_FIELDS`, `...FILL_FIELDS`, `...TEXT_FIELDS`.
- **Quick Selection Bar**: Move grip $	o$ Line color swatch $	o$ Line width $	o$ Line style $	o$ Fill color swatch $	o$ Text button $	o$ Settings gear $	o$ Lock $	o$ Delete $	o$ Kebab.
- **Full Settings Dialog**: Look block (Line row, Fill swatch), Text fold, Points fold (3 points), Show-On fold.

#### 11. Disjoint Channel (`disjointchannel`)
- **Label**: `Disjoint Channel` | **Group**: `channels` | **Class**: `DisjointChannel` (`src/core/drawings/types/DisjointChannel.ts#L9-L65`)
- **Anchors**: 4 (`top1`, `top2`, `bot1`, `bot2`, all `free: 'both'`) | **Mode**: `click` (4 clicks)
- **Default Style**: Line + Fill.
- **Settings Schema**: `...LINE_FIELDS`, `...FILL_FIELDS`, `...TEXT_FIELDS`.
- **Quick Selection Bar & Dialog**: Look block (Line + Fill), Text fold, Points fold (4 points), Show-On fold.

#### 12. Flat Top/Bottom (`flattopbottom`)
- **Label**: `Flat Top/Bottom` | **Group**: `channels` | **Class**: `FlatTopBottom` (`src/core/drawings/types/FlatTopBottom.ts#L10-L75`)
- **Anchors**: 3 (`p1`, `p2` sloped baseline, `flat` horizontal boundary with `free: 'y'`) | **Mode**: `click`
- **Default Style**: Line + Fill.
- **Settings Schema**: `...LINE_FIELDS`, `...FILL_FIELDS`, `...TEXT_FIELDS`.
- **Quick Selection Bar & Dialog**: Look block (Line + Fill), Text fold, Points fold, Show-On fold.

#### 13. Linear Regression Channel (`regressionchannel`)
- **Label**: `Linear Regression` | **Group**: `channels` | **Class**: `RegressionChannel` (`src/core/drawings/types/RegressionChannel.ts#L45-L210`)
- **Anchors**: 2 (`start`, `end`, both `free: 'x'`; data-driven fit) | **Mode**: `click`
- **Default Style**: `{ lineColor: DEFAULT_DRAWING_COLOR, lineWidth: 1, lineStyle: 'solid' }`
- **Settings Schema**: Custom `reg` fields:
  - `reg.midColor` (`color`), `reg.midStyle` (`lineStyle`)
  - `reg.upperColor` (`color`), `reg.upperStyle` (`lineStyle`)
  - `reg.lowerColor` (`color`), `reg.lowerStyle` (`lineStyle`)
  - `reg.upperFill` (`color`), `reg.lowerFill` (`color`)
  - `reg.showR2` (`boolean`, `group: 'behavior'`)
- **Quick Selection Bar**: Move grip $	o$ Midline Color $	o$ Midline Style $	o$ Upper Color $	o$ Upper Style $	o$ Lower Color $	o$ Lower Style $	o$ Upper Fill $	o$ Lower Fill $	o$ Show $R^2$ toggle $	o$ Settings gear $	o$ Lock $	o$ Delete $	o$ Kebab.
- **Full Settings Dialog**: Options block (pairs Midline, Upper line, Lower line, Upper/Lower fill rows, and $R^2$ toggle switch), Points fold (start/end times), Show-On fold.

#### 14. Pitchfork (`pitchfork`)
- **Label**: `Pitchfork` | **Group**: `pitchforks` | **Class**: `Pitchfork` (`src/core/drawings/types/Pitchfork.ts#L9-L65`)
- **Anchors**: 3 (`pivot`, `upper`, `lower`, all `free: 'both'`) | **Mode**: `click` (Andrews' Pitchfork: median line from pivot through midpoint of upper/lower, plus parallel prongs through upper and lower).
- **Default Style**: `{ lineColor: DEFAULT_DRAWING_COLOR, lineWidth: 2, lineStyle: 'solid' }`
- **Settings Schema**: `...LINE_FIELDS`, `...TEXT_FIELDS`.
- **Quick Selection Bar & Dialog**: Look block (Line row), Text fold, Points fold (3 points), Show-On fold.

#### 15. Schiff Pitchfork (`schiffpitchfork`)
- **Label**: `Schiff Pitchfork` | **Group**: `pitchforks` | **Class**: `SchiffPitchfork` (`src/core/drawings/types/SchiffPitchfork.ts#L6-L15`)
- **Anchors**: 3 | **Mode**: `click` (Median origin shifted halfway in price toward the midpoint of the upper/lower prongs).
- **Settings Schema & UI**: Identical to `pitchfork`.

#### 16. Modified Schiff Pitchfork (`modifiedschiffpitchfork`)
- **Label**: `Modified Schiff Pitchfork` | **Group**: `pitchforks` | **Class**: `ModifiedSchiffPitchfork` (`src/core/drawings/types/ModifiedSchiffPitchfork.ts#L6-L15`)
- **Anchors**: 3 | **Mode**: `click` (Median origin shifted halfway in both time and price toward the midpoint).
- **Settings Schema & UI**: Identical to `pitchfork`.

#### 17. Inside Pitchfork (`insidepitchfork`)
- **Label**: `Inside Pitchfork` | **Group**: `pitchforks` | **Class**: `InsidePitchfork` (`src/core/drawings/types/InsidePitchfork.ts#L9-L65`)
- **Anchors**: 3 | **Mode**: `click` (Median line passes through the midpoint between pivot and anchor 2).
- **Settings Schema & UI**: Identical to `pitchfork`.

---

### 5.3 Brushes, Arrows & Shapes (16 Tools)

#### 18. Brush / Freehand (`freehand`)
- **Label**: `Brush` | **Group**: `shapes` | **Class**: `Freehand` (`src/core/drawings/types/Freehand.ts#L35-L42`)
- **Anchors**: Variable (min 2, max 1000) | **Mode**: `freehand` (press, drag, release)
- **Settings Schema**: Inherits `PathDrawing` (`...LINE_FIELDS`, `...TEXT_FIELDS`).
- **Quick Selection Bar**: Move grip $	o$ Line color swatch $	o$ Line width dropdown $	o$ Settings gear $	o$ Lock $	o$ Delete $	o$ Kebab.
- **Full Settings Dialog**: Look block (Line row), Show-On fold. (*Points fold suppressed via `NO_POINTS`*).

#### 19. Highlighter (`highlighter`)
- **Label**: `Highlighter` | **Group**: `shapes` | **Class**: `Highlighter` (`src/core/drawings/types/Highlighter.ts#L18-L28`)
- **Anchors**: Variable | **Mode**: `freehand` (press, drag, release)
- **Default Style**: `{ lineColor: `${DEFAULT_DRAWING_COLOR}59`, lineWidth: 24, lineStyle: 'solid' }` (translucent broad swath).
- **Settings Schema**:
  - `style.lineColor` (`kind: 'color'`, `group: 'line'`)
  - `style.lineWidth` (`kind: 'number'`, `min: 4`, `max: 60`, `step: 1`, `group: 'line'`)
- **Quick Selection Bar**: Move grip $	o$ Color swatch $	o$ Numeric width input (4–60px) $	o$ Settings gear $	o$ Lock $	o$ Delete $	o$ Kebab.
- **Full Settings Dialog**: Look block (Color swatch + numeric width stepper), Show-On fold. (*Points fold suppressed*).

#### 20. Arrow (`arrow`)
- **Label**: `Arrow` | **Group**: `shapes` | **Class**: `Arrow` (`src/core/drawings/types/Arrow.ts#L9-L62`)
- **Anchors**: 2 (`p1`, `p2`) | **Mode**: `click`
- **Settings Schema**: `...LINE_FIELDS`, `style.arrowRight` (`Head (end)`), `style.arrowLeft` (`Head (start)`), `...TEXT_FIELDS`.
- **Quick Selection Bar & Dialog**: Look block (Line row + Arrow start/end chips), Text fold, Points fold, Show-On fold.

#### 21. Arrow Mark Up (`arrowmarkup`)
- **Label**: `Arrow Mark Up` | **Group**: `shapes` | **Class**: `ArrowMarkUp` (`src/core/drawings/types/ArrowMark.ts#L80-L95`)
- **Anchors**: 1 (`role: 'p'`, `free: 'both'`) | **Mode**: `click` (constant 24px pixel polygon pointing UP, tip pinned at anchor).
- **Settings Schema**: `style.lineColor` (`color`), `...TEXT_FIELDS`.
- **Quick Selection Bar**: Move grip $	o$ Color swatch $	o$ Text button $	o$ Settings $	o$ Lock $	o$ Delete $	o$ Kebab.
- **Full Settings Dialog**: Look block (Color swatch), Text fold, Points fold, Show-On fold.

#### 22. Arrow Mark Down (`arrowmarkdown`)
- **Label**: `Arrow Mark Down` | **Group**: `shapes` | **Class**: `ArrowMarkDown` (`src/core/drawings/types/ArrowMark.ts#L97-L105`)
- **Anchors**: 1 | **Mode**: `click` (constant pixel polygon pointing DOWN).
- **Settings Schema & UI**: Identical to `arrowmarkup`.

#### 23. Rectangle / Box (`box`)
- **Label**: `Rectangle` | **Group**: `shapes` | **Class**: `Box` (`src/core/drawings/types/Box.ts#L10-L65`)
- **Anchors**: 2 corner anchors (`c1`, `c2`) | **Mode**: `click` or `drag`
- **Default Style**: `{ lineColor: DEFAULT_DRAWING_COLOR, lineWidth: 2, lineStyle: 'solid', fillColor: `${DEFAULT_DRAWING_COLOR}1a` }`
- **Settings Schema**: `...BORDER_FIELDS`, `style.fillColor`, `...TEXT_FIELDS`.
- **Quick Selection Bar**: Move grip $	o$ Border color swatch $	o$ Border width $	o$ Border style $	o$ Fill color swatch $	o$ Text button $	o$ Settings gear $	o$ Lock $	o$ Delete $	o$ Kebab.
- **Full Settings Dialog**: Look block (Border row, Fill swatch), Text fold, Points fold, Show-On fold.

#### 24. Rotated Rectangle (`rotatedrect`)
- **Label**: `Rotated Rectangle` | **Group**: `shapes` | **Class**: `RotatedRect` (`src/core/drawings/types/RotatedRect.ts#L9-L65`)
- **Anchors**: 3 (`p1`, `p2` baseline, `w` width extension) | **Mode**: `click` (3 clicks)
- **Settings Schema**: `...BORDER_FIELDS`, `style.fillColor`, `...TEXT_FIELDS`.
- **Quick Selection Bar & Dialog**: Look block (Border + Fill), Text fold, Points fold (3 points), Show-On fold.

#### 25. Circle (`circle`)
- **Label**: `Circle` | **Group**: `shapes` | **Class**: `Circle` (`src/core/drawings/types/Circle.ts#L9-L65`)
- **Anchors**: 2 (`center`, `edge`) | **Mode**: `click`
- **Settings Schema**: `...LINE_FIELDS`, `...FILL_FIELDS`, `...TEXT_FIELDS`.
- **Quick Selection Bar & Dialog**: Look block (Border + Fill), Text fold, Points fold, Show-On fold.

#### 26. Ellipse (`ellipse`)
- **Label**: `Ellipse` | **Group**: `shapes` | **Class**: `Ellipse` (`src/core/drawings/types/Ellipse.ts#L9-L65`)
- **Anchors**: 2 opposite box corners (`c1`, `c2`) | **Mode**: `click`
- **Settings Schema**: `...LINE_FIELDS`, `...FILL_FIELDS`, `...TEXT_FIELDS`.
- **Quick Selection Bar & Dialog**: Look block (Border + Fill), Text fold, Points fold, Show-On fold.

#### 27. Triangle (`triangle`)
- **Label**: `Triangle` | **Group**: `shapes` | **Class**: `Triangle` (`src/core/drawings/types/Triangle.ts#L9-L65`)
- **Anchors**: 3 vertices (`v1`, `v2`, `v3`) | **Mode**: `click`
- **Settings Schema**: `...LINE_FIELDS`, `...FILL_FIELDS`, `...TEXT_FIELDS`.
- **Quick Selection Bar & Dialog**: Look block (Border + Fill), Text fold, Points fold (3 vertices), Show-On fold.

#### 28. Polyline (`polyline`)
- **Label**: `Polyline` | **Group**: `shapes` | **Class**: `Polyline` (`src/core/drawings/types/Polyline.ts#L5-L10`)
- **Anchors**: Variable (min 2, max 1000) | **Mode**: `click` (click sequence, double-click or enter to finish).
- **Settings Schema**: Inherits `PathDrawing` (`...LINE_FIELDS`, `...TEXT_FIELDS`).
- **Quick Selection Bar & Dialog**: Look block (Line row), Text fold, Points fold, Show-On fold.

#### 29. Path (`path`)
- **Label**: `Path` | **Group**: `shapes` | **Class**: `Path` (`src/core/drawings/types/Path.ts#L5-L10`)
- **Anchors**: Variable | **Mode**: `click` (polyline that terminates with an arrowhead at the last segment).
- **Settings Schema & UI**: Identical to `polyline`.

#### 30. Arc (`arc`)
- **Label**: `Arc` | **Group**: `shapes` | **Class**: `Arc` (`src/core/drawings/types/Arc.ts#L9-L65`)
- **Anchors**: 3 (`p1`, `p2` endpoints, `apex` arc curvature) | **Mode**: `click`
- **Settings Schema**: `...BORDER_FIELDS`, `...FILL_FIELDS`, `...TEXT_FIELDS`.
- **Quick Selection Bar & Dialog**: Look block, Text fold, Points fold (3 points), Show-On fold.

#### 31. Curve (`curve`)
- **Label**: `Curve` | **Group**: `shapes` | **Class**: `Curve` (`src/core/drawings/types/Curve.ts#L9-L65`)
- **Anchors**: 3 (`p1`, `p2` endpoints, `control` quadratic Bezier control point) | **Mode**: `click`
- **Settings Schema**: `...LINE_FIELDS`, `...FILL_FIELDS`, `...TEXT_FIELDS`.
- **Quick Selection Bar & Dialog**: Look block, Text fold, Points fold (3 points), Show-On fold.

#### 32. Flag Marker (`flagmark`)
- **Label**: `Flag` | **Group**: `stamps` | **Class**: `FlagMark` (`src/core/drawings/types/GlyphStamp.ts#L100-L108`)
- **Anchors**: 1 (`role: 'p'`, `free: 'both'`) | **Mode**: `click`
- **Default Glyph**: `'⚑'` | **Default Size**: `'normal'` (22px)
- **Settings Schema**:
  - `glyph` (`select`, options: `['★', '☆', '●', '◆', '▲', '▼', '➤', '⚑', '✚', '✕', '❤', '♦']`)
  - `size` (`select`, options: `['small', 'normal', 'large', 'huge']`)
  - `style.lineColor` (`color`)
  - `...TEXT_FIELDS`
- **Quick Selection Bar**: Move grip $	o$ Icon glyph dropdown $	o$ Icon size dropdown $	o$ Color swatch $	o$ Text button $	o$ Settings gear $	o$ Lock $	o$ Delete $	o$ Kebab.
- **Full Settings Dialog**: Options block (Icon dropdown, Size dropdown), Look block (Color swatch), Text fold, Points fold, Show-On fold.

#### 33. Icon Stamp (`iconstamp`)
- **Label**: `Icon` | **Group**: `stamps` | **Class**: `IconStamp` (`src/core/drawings/types/GlyphStamp.ts#L110-L118`)
- **Anchors**: 1 | **Mode**: `click` | **Default Glyph**: `'★'`
- **Settings Schema & UI**: Identical to `flagmark`.

---

### 5.4 Text & Annotations (7 Tools)

#### 34. Text (`text`)
- **Label**: `Text` | **Group**: `annotations` | **Class**: `TextLabel` (`src/core/drawings/types/TextLabel.ts#L9-L28`)
- **Anchors**: 1 (`role: 'p'`, `free: 'both'`) | **Mode**: `click`
- **Settings Schema**: `textIsContent: true`, fields:
  - `text.value` (`text`), `text.color` (`color`), `text.size` (`select`), `text.bold` (`boolean`), `text.italic` (`boolean`)
- **Quick Selection Bar**: Move grip $	o$ Text color swatch $	o$ Text size dropdown $	o$ Bold toggle $	o$ Italic toggle $	o$ Text edit button $	o$ Settings gear $	o$ Lock $	o$ Delete $	o$ Kebab. *(Font controls live directly on bar because `textIsContent: true`)*.
- **Full Settings Dialog**: Text Content block (leading textarea + style row), Points fold, Show-On fold.

#### 35. Callout (`callout`)
- **Label**: `Callout` | **Group**: `annotations` | **Class**: `Callout` (`src/core/drawings/types/Callout.ts#L9-L25`)
- **Anchors**: 2 (`target` pointer, `box` bubble center) | **Mode**: `click` (2 clicks)
- **Settings Schema**: `textIsContent: true`, `...LINE_FIELDS`, `...FILL_FIELDS`, `...TEXT_FIELDS`.
- **Quick Selection Bar & Dialog**: Line/Border color, Fill swatch, Typography controls, Textarea, Points fold (2 points), Show-On fold.

#### 36. Note (`note`)
- **Label**: `Note` | **Group**: `annotations` | **Class**: `Note` (`src/core/drawings/types/Note.ts#L9-L30`)
- **Anchors**: 1 | **Mode**: `click` (single-anchor shaded card).
- **Settings Schema**: `textIsContent: true`, `...LINE_FIELDS`, `...FILL_FIELDS`, `...TEXT_FIELDS`.
- **Quick Selection Bar & Dialog**: Identical to `callout`.

#### 37. Price Note (`pricenote`)
- **Label**: `Price Note` | **Group**: `annotations` | **Class**: `PriceNote` (`src/core/drawings/types/PriceNote.ts#L9-L25`)
- **Anchors**: 2 (`target`, `box`) | **Mode**: `click`
- **Settings Schema**: `...LINE_FIELDS`, `...FILL_FIELDS`, `text.color`, `text.size`, `text.bold`, `text.italic` (computes live target price).
- **Quick Selection Bar & Dialog**: Border, Fill, Typography styling, Points fold, Show-On fold.

#### 38. Comment (`comment`)
- **Label**: `Comment` | **Group**: `annotations` | **Class**: `Comment` (`src/core/drawings/types/Comment.ts#L9-L25`)
- **Anchors**: 2 (`target`, `box`) | **Mode**: `click` (speech bubble).
- **Settings Schema & UI**: Identical to `callout`.

#### 39. Price Label (`pricelabel`)
- **Label**: `Price Label` | **Group**: `annotations` | **Class**: `PriceLabel` (`src/core/drawings/types/PriceLabel.ts#L9-L30`)
- **Anchors**: 1 (`role: 'p'`, `free: 'both'`) | **Mode**: `click` (tag displaying the anchor price).
- **Settings Schema**: `...LINE_FIELDS`, `...FILL_FIELDS`, `text.color`, `text.size`, `text.bold`, `text.italic`.
- **Quick Selection Bar & Dialog**: Border color, Fill color, Text styling, Points fold, Show-On fold.

#### 40. Signpost (`signpost`)
- **Label**: `Signpost` | **Group**: `annotations` | **Class**: `Signpost` (`src/core/drawings/types/Signpost.ts#L9-L25`)
- **Anchors**: 2 (`post` bottom, `sign` banner) | **Mode**: `click`
- **Settings Schema & UI**: Identical to `callout`.

---

### 5.5 Fibonacci & Gann Tools (15 Tools)

#### 41. Fibonacci Retracement (`fibretracement`)
- **Label**: `Fib Retracement` | **Group**: `fibonacci` | **Class**: `FibRetracement` (`src/core/drawings/types/FibRetracement.ts#L10-L45`)
- **Anchors**: 2 (`p1`, `p2`) | **Mode**: `click`
- **Default Style**: `{ lineColor: DEFAULT_DRAWING_COLOR, lineWidth: 1, lineStyle: 'solid' }`
- **Settings Schema**: `style.lineWidth`, `style.lineStyle`, `style.extendLeft`, `style.extendRight`.
- **Props**: `levels: FibLevel[]` (24 ladder entries), `numbersSize: 'small'`, `labelsSize: 'normal'`, `showRatios: true`, `showPrices: true`, `labelSide: 'left'`, `background: true`, `reverse: false`.
- **Quick Selection Bar**: Move grip $	o$ Line width dropdown $	o$ Line style dropdown $	o$ Numbers size dropdown $	o$ Labels size dropdown $	o$ Settings gear $	o$ Lock $	o$ Delete $	o$ Kebab.
- **Full Settings Dialog**: Look block (Extend control, Line width/style), Levels block (Presets segmented button `[Classic | Extension | OTE]`, 2-column on/off/ratio/color grid, Display chips `[Ratios, Prices, Background, Reverse]`, Label side `[Left | Right]`), Points fold (A & B), Show-On fold.

#### 42. Fibonacci Extension (`fibextension`)
- **Label**: `Fib Extension` | **Group**: `fibonacci` | **Class**: `FibExtension` (`src/core/drawings/types/FibExtension.ts#L12-L28`)
- **Anchors**: 2 (`p1`, `p2`) | **Mode**: `click`
- **Default Levels**: 19 ratios (`[0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.414, 1.618, 2, 2.272, 2.414, 2.618, 3, 3.272, 3.618, 4.236, 4.618]`), with targets enabled: `[0, 0.382, 0.618, 1, 1.272, 1.618, 2.618]`.
- **Settings Schema & UI**: Identical to `fibretracement` (excluding the reverse flag).

#### 43. Trend-Based Fib Extension (`fibextensiontrend`)
- **Label**: `Trend-Based Fib Extension` | **Group**: `fibonacci` | **Class**: `FibExtensionTrend` (`src/core/drawings/types/FibExtensionTrend.ts#L12-L80`)
- **Anchors**: 3 (`a`, `b`, `c`, all `free: 'both'`) | **Mode**: `click` (projects A$	o$B move from C).
- **Default Levels**: `[0, 0.382, 0.5, 0.618, 1, 1.618, 2.618]`.
- **Settings Schema & UI**: Line width/style, Extend, Levels grid with per-level color/toggle, Points fold (3 points), Show-On fold.

#### 44. Fib Fan (`fibfan`)
- **Label**: `Fib Fan` | **Group**: `fibonacci` | **Class**: `FibFan` (`src/core/drawings/types/FibFan.ts#L8-L45`)
- **Anchors**: 2 (`p1`, `p2`) | **Mode**: `click` (fan rays through vertical line at anchor 2).
- **Default Levels**: `[0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]`.
- **Settings Schema & UI**: Line width/style, Numbers/Labels sizes, Levels grid, Points fold, Show-On fold.

#### 45. Fib Time Zones (`fibtimezones`)
- **Label**: `Fib Time Zones` | **Group**: `fibonacci` | **Class**: `FibTimeZones` (`src/core/drawings/types/FibTimeZones.ts#L15-L55`)
- **Anchors**: 2 (`p1`, `p2` base interval) | **Mode**: `click` (vertical lines at Fibonacci time multiples).
- **Default Levels**: `[0, 1, 2, 3, 5, 8, 13, 21, 34]`.
- **Settings Schema & UI**: Line width/style, Numbers/Labels sizes, Levels grid, Points fold, Show-On fold.

#### 46. Fib Channel (`fibchannel`)
- **Label**: `Fib Channel` | **Group**: `fibonacci` | **Class**: `FibChannel` (`src/core/drawings/types/FibChannel.ts#L8-L60`)
- **Anchors**: 3 (`p1`, `p2`, `offset`) | **Mode**: `click` (parallel channel lines spaced at Fibonacci multiples).
- **Default Levels**: `[0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618]`.
- **Settings Schema & UI**: Line width/style, Extend, Numbers/Labels sizes, Levels grid, Points fold (3 points), Show-On fold.

#### 47. Fib Speed Resistance Fan (`fibspeedfan`)
- **Label**: `Fib Speed Resistance Fan` | **Group**: `fibonacci` | **Class**: `FibSpeedFan` (`src/core/drawings/types/FibSpeedFan.ts#L8-L55`)
- **Anchors**: 2 | **Mode**: `click` (dual time & price ray fans from origin).
- **Default Levels**: `[0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]`.
- **Settings Schema & UI**: Same as `fibfan`.

#### 48. Trend-Based Fib Time (`trendfibtime`)
- **Label**: `Trend-Based Fib Time` | **Group**: `fibonacci` | **Class**: `TrendFibTime` (`src/core/drawings/types/TrendFibTime.ts#L22-L65`)
- **Anchors**: 3 (`p1`, `p2` interval, `p3` origin) | **Mode**: `click`
- **Default Levels**: `[0, 0.382, 0.5 (disabled), 0.618, 1, 1.382, 1.618, 2, 2.382, 2.618, 3]`.
- **Settings Schema & UI**: Levels grid, Numbers/Labels sizes, Points fold (3 points), Show-On fold.

#### 49. Fib Circles (`fibcircles`)
- **Label**: `Fib Circles` | **Group**: `fibonacci` | **Class**: `FibCircles` (`src/core/drawings/types/FibCircles.ts#L8-L45`)
- **Anchors**: 2 (`center`, `edge`) | **Mode**: `click` (concentric circles at Fibonacci radius multiples).
- **Default Levels**: `[0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618]`.
- **Settings Schema & UI**: Line width/style, Levels grid, Points fold, Show-On fold.

#### 50. Fib Speed Resistance Arcs (`fibarcs`)
- **Label**: `Fib Speed Resistance Arcs` | **Group**: `fibonacci` | **Class**: `FibArcs` (`src/core/drawings/types/FibArcs.ts#L8-L45`)
- **Anchors**: 2 | **Mode**: `click` (concentric arc segments).
- **Default Levels**: `[0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618]`.
- **Settings Schema & UI**: Same as `fibcircles`.

#### 51. Fib Wedge (`fibwedge`)
- **Label**: `Fib Wedge` | **Group**: `fibonacci` | **Class**: `FibWedge` (`src/core/drawings/types/FibWedge.ts#L8-L55`)
- **Anchors**: 3 (`apex`, `radius`, `angle`) | **Mode**: `click` (curved wedge sector with Fibonacci arc subdivisions).
- **Default Levels**: `[0.236, 0.382, 0.5, 0.618, 0.786, 1]`.
- **Settings Schema & UI**: Line width/style, Levels grid, Points fold (3 points), Show-On fold.

#### 52. Fib Spiral (`fibspiral`)
- **Label**: `Fib Spiral` | **Group**: `fibonacci` | **Class**: `FibSpiral` (`src/core/drawings/types/FibSpiral.ts#L15-L85`)
- **Anchors**: 2 (`center`, `edge`) | **Mode**: `click` (golden logarithmic spiral $r = R_0 \cdot e^{rac{\ln \phi}{\pi/2} 	heta}$).
- **Default Style**: Line + Text.
- **Settings Schema**: `...LINE_FIELDS`, `...TEXT_FIELDS`.
- **Quick Selection Bar & Dialog**: Look block (Line row), Text fold, Points fold, Show-On fold.

#### 53. Gann Fan (`gannfan`)
- **Label**: `Gann Fan` | **Group**: `fibonacci` | **Class**: `GannFan` (`src/core/drawings/types/GannFan.ts#L12-L55`)
- **Anchors**: 2 (`p1` origin, `p2` defines 1×1 ray) | **Mode**: `click`
- **Default Levels**: 9 angles: `1/8` (0.125, Red), `1/4` (0.25, Orange), `1/3` (0.333, Amber), `1/2` (0.5, Green), `1/1` (1.0, Unity gray), `2/1` (2.0, Teal), `3/1` (3.0, Blue), `4/1` (4.0, Aqua), `8/1` (8.0, Purple).
- **Settings Schema & UI**: Line width/style, Levels grid, Numbers/Labels sizes, Points fold, Show-On fold.

#### 54. Gann Box (`gannbox`)
- **Label**: `Gann Box` | **Group**: `fibonacci` | **Class**: `GannBox` (`src/core/drawings/types/GannBox.ts#L10-L65`)
- **Anchors**: 2 opposite corners | **Mode**: `click` (time & price grid box with main diagonals).
- **Default Levels**: `[0, 0.25, 0.382, 0.5, 0.618, 0.75, 1]`.
- **Settings Schema & UI**: Line width/style, Fill swatch, Levels grid, Points fold, Show-On fold.

#### 55. Gann Square (`gannsquare`)
- **Label**: `Gann Square` | **Group**: `fibonacci` | **Class**: `GannSquare` (`src/core/drawings/types/GannSquare.ts#L15-L85`)
- **Anchors**: 2 corners | **Mode**: `click` (Gann grid box + internal angle fan rays + quarter-ellipse concentric arcs).
- **Default Levels**: `[0, 0.25, 0.382, 0.5, 0.618, 0.75, 1]`.
- **Settings Schema & UI**: Line width/style, Fill swatch, Levels grid, Points fold, Show-On fold.

---

### 5.6 Geometry & Mathematical Physics (5 Tools)

#### 56. Dedekind Tessellation (`dedekind`)
- **Label**: `Dedekind Tessellation` | **Group**: `geometry` | **Class**: `DedekindTessellation` (`src/core/drawings/types/DedekindTessellation.ts#L50-L165`)
- **Anchors**: 2 corners (`c1`, `c2`) | **Mode**: `click`
- **Settings Schema**: `...LINE_FIELDS`, `maxCurvature` (`kind: 'number'`, options: `[4, 8, 12, 16, 24, 32, 48, 64]`, default 24, `group: 'behavior'`), `...TEXT_FIELDS`.
- **Quick Selection Bar**: Move grip $	o$ Line color $	o$ Line width $	o$ Line style $	o$ Max Curvature dropdown (`n=24`) $	o$ Text button $	o$ Settings gear $	o$ Lock $	o$ Delete $	o$ Kebab.
- **Full Settings Dialog**: Look block (Line row), Options block (Max curvature numeric select), Text fold, Points fold, Show-On fold.

#### 57. Sonic (`sonic`)
- **Label**: `Sonic` | **Group**: `geometry` | **Class**: `Sonic` (`src/core/drawings/types/MachFigure.ts#L185-L200`)
- **Anchors**: 2 (`d1`, `d2` first circle diameter) | **Mode**: `click` (Mach 1 shock wall with linear wavefronts).
- **Settings Schema**: `...LINE_FIELDS`, `waveCount` (`number`, min 3, max 12, step 1), `showRatios` (`boolean`), `...TEXT_FIELDS`.
- **Quick Selection Bar**: Move grip $	o$ Line color $	o$ Line width $	o$ Line style $	o$ Waves dropdown (3–12) $	o$ Settings $	o$ Lock $	o$ Delete $	o$ Kebab.
- **Full Settings Dialog**: Look block, Options block (Wave count stepper, Show ratios toggle), Levels block, Points fold, Show-On fold.

#### 58. Supersonic (`supersonic`)
- **Label**: `Supersonic` | **Group**: `geometry` | **Class**: `Supersonic` (`src/core/drawings/types/MachFigure.ts#L202-L255`)
- **Anchors**: 2 | **Mode**: `click` (Mach cone with $M > 1$, envelope cone $\mu = rcsin(1/M)$).
- **Settings Schema**: `...LINE_FIELDS`, `mach` (`number`, min 1.5, max 5, step 0.5, default 2), `waveCount` (`number`, min 3, max 12), `showRatios` (`boolean`), `...TEXT_FIELDS`.
- **Quick Selection Bar**: Move grip $	o$ Line color $	o$ Line width $	o$ Line style $	o$ Mach number dropdown (`M=2`) $	o$ Waves dropdown (`6`) $	o$ Settings $	o$ Lock $	o$ Delete $	o$ Kebab.
- **Full Settings Dialog**: Look block, Options block (Mach number stepper, Waves stepper, Show ratios), Levels block, Points fold, Show-On fold.

#### 59. Golden Sonic (`goldensonic`)
- **Label**: `Golden Sonic` | **Group**: `geometry` | **Class**: `GoldenSonic` (`src/core/drawings/types/GoldenMach.ts#L18-L38`)
- **Anchors**: 2 | **Mode**: `click` (Mach 1 shock wall with Fibonacci-spaced circle radii: 0.236..11.09).
- **Settings Schema**: `...LINE_FIELDS`, `showRatios` (`boolean`), `...TEXT_FIELDS`.
- **Quick Selection Bar & Dialog**: Look block, Options block (Show ratios), Levels block (11 Fibonacci levels), Points fold, Show-On fold.

#### 60. Golden Supersonic (`goldensupersonic`)
- **Label**: `Golden Supersonic` | **Group**: `geometry` | **Class**: `GoldenSupersonic` (`src/core/drawings/types/GoldenMach.ts#L40-L75`)
- **Anchors**: 2 | **Mode**: `click` (Supersonic cone with Fibonacci-spaced circle radii).
- **Settings Schema**: `...LINE_FIELDS`, `mach` (1.5–5.0), `showRatios`, `...TEXT_FIELDS`.
- **Quick Selection Bar & Dialog**: Look block, Options block (Mach number, Show ratios), Levels block, Points fold, Show-On fold.

---

### 5.7 Patterns, Waves & Harmonic Formations (11 Tools)

#### 61. XABCD Pattern (`xabcd`)
- **Label**: `XABCD Pattern` | **Group**: `patterns` | **Class**: `XABCD` (`src/core/drawings/types/XABCD.ts#L7-L20`)
- **Anchors**: 5 vertices (`X`, `A`, `B`, `C`, `D`) | **Mode**: `click`
- **Default Style**: `{ lineColor: DEFAULT_DRAWING_COLOR, lineWidth: 1, lineStyle: 'solid', fillColor: `${DEFAULT_DRAWING_COLOR}1a` }`
- **Settings Schema**: `...LINE_FIELDS`, `...FILL_FIELDS` (fills triangles X-A-B and B-C-D). Shows leg ratios: AB/XA, BC/AB, CD/BC.
- **Quick Selection Bar**: Move grip $	o$ Line color $	o$ Line width $	o$ Line style $	o$ Fill color swatch $	o$ Settings gear $	o$ Lock $	o$ Delete $	o$ Kebab.
- **Full Settings Dialog**: Look block (Line row, Fill swatch), Points fold (5 vertices), Show-On fold.

#### 62. ABCD Pattern (`abcd`)
- **Label**: `ABCD Pattern` | **Group**: `patterns` | **Class**: `ABCDPattern` (`src/core/drawings/types/ABCDPattern.ts#L7-L18`)
- **Anchors**: 4 vertices (`A`, `B`, `C`, `D`) | **Mode**: `click`
- **Settings Schema**: `...LINE_FIELDS` (shows ratios BC/AB and CD/BC).
- **Quick Selection Bar & Dialog**: Look block (Line row), Points fold (4 vertices), Show-On fold.

#### 63. Elliott Impulse Wave (`elliottimpulse`)
- **Label**: `Elliott Impulse Wave (1-5)` | **Group**: `patterns` | **Class**: `ElliottImpulse` (`src/core/drawings/types/ElliottImpulse.ts#L6-L16`)
- **Anchors**: 5 vertices (`1`, `2`, `3`, `4`, `5`) | **Mode**: `click`
- **Settings Schema**: `...LINE_FIELDS`.
- **Quick Selection Bar & Dialog**: Look block (Line row), Points fold (5 vertices), Show-On fold.

#### 64. Elliott Correction Wave (`elliottcorrection`)
- **Label**: `Elliott Correction Wave (ABC)` | **Group**: `patterns` | **Class**: `ElliottCorrection` (`src/core/drawings/types/ElliottCorrection.ts#L6-L16`)
- **Anchors**: 3 vertices (`A`, `B`, `C`) | **Mode**: `click`
- **Settings Schema**: `...LINE_FIELDS`.
- **Quick Selection Bar & Dialog**: Look block (Line row), Points fold (3 vertices), Show-On fold.

#### 65. Head & Shoulders (`headshoulders`)
- **Label**: `Head & Shoulders` | **Group**: `patterns` | **Class**: `HeadShoulders` (`src/core/drawings/types/HeadShoulders.ts#L10-L24`)
- **Anchors**: 7 vertices (Start, LS peak, Left trough, Head peak, Right trough, RS peak, End) | **Mode**: `click`
- **Settings Schema**: `...LINE_FIELDS`. Extended neckline is automatically projected through troughs 2 and 4.
- **Quick Selection Bar & Dialog**: Look block (Line row), Points fold (7 vertices), Show-On fold.

#### 66. Gartley (`gartley`)
- **Label**: `Gartley` | **Group**: `patterns` | **Class**: `Gartley` (`src/core/drawings/types/Gartley.ts#L5-L16`)
- **Anchors**: 5 vertices (`X`, `A`, `B`, `C`, `D`) | **Mode**: `click`
- **Validated Ratio Bands**: AB: 0.55–0.68 XA (ideal 0.618), BC: 0.382–0.886 AB, CD: 1.13–1.618 BC, AD: 0.74–0.83 XA (ideal 0.786).
- **Settings Schema & UI**: Line + Fill. Painter draws name/validation badge (`Gartley ✓` or `Gartley ✗`). Points fold (5 vertices), Show-On fold.

#### 67. Bat (`bat`)
- **Label**: `Bat` | **Group**: `patterns` | **Class**: `Bat` (`src/core/drawings/types/Bat.ts#L5-L16`)
- **Anchors**: 5 | **Mode**: `click`
- **Validated Ratio Bands**: AB: 0.382–0.50 XA, BC: 0.382–0.886 AB, CD: 1.618–2.618 BC, AD: 0.84–0.92 XA (ideal 0.886).
- **Settings Schema & UI**: Same as `gartley`.

#### 68. Butterfly (`butterfly`)
- **Label**: `Butterfly` | **Group**: `patterns` | **Class**: `Butterfly` (`src/core/drawings/types/Butterfly.ts#L5-L16`)
- **Anchors**: 5 | **Mode**: `click`
- **Validated Ratio Bands**: AB: 0.74–0.83 XA (ideal 0.786), BC: 0.382–0.886 AB, CD: 1.618–2.618 BC, AD: 1.272–1.618 XA.
- **Settings Schema & UI**: Same as `gartley`.

#### 69. Crab (`crab`)
- **Label**: `Crab` | **Group**: `patterns` | **Class**: `Crab` (`src/core/drawings/types/Crab.ts#L5-L16`)
- **Anchors**: 5 | **Mode**: `click`
- **Validated Ratio Bands**: AB: 0.382–0.618 XA, BC: 0.382–0.886 AB, CD: 2.618–3.618 BC, AD: 1.55–1.69 XA (ideal 1.618).
- **Settings Schema & UI**: Same as `gartley`.

#### 70. Shark (`shark`)
- **Label**: `Shark` | **Group**: `patterns` | **Class**: `Shark` (`src/core/drawings/types/Shark.ts#L5-L16`)
- **Anchors**: 5 | **Mode**: `click`
- **Validated Ratio Bands**: AB: 0.382–0.618 XA, BC: 1.13–1.618 AB, CD: 1.618–2.24 BC, AD: 0.886–1.13 XA.
- **Settings Schema & UI**: Same as `gartley`.

#### 71. Cypher (`cypher`)
- **Label**: `Cypher` | **Group**: `patterns` | **Class**: `Cypher` (`src/core/drawings/types/Cypher.ts#L5-L25`)
- **Anchors**: 5 | **Mode**: `click`
- **Validated Ratio Bands**: AB: 0.382–0.618 XA, XC: 1.272–1.414 XA, CD: 0.74–0.83 XC (ideal 0.786).
- **Settings Schema & UI**: Same as `gartley`.

---

### 5.8 Measurements & Volume (5 Tools)

#### 72. Date & Price Range (`datepricerange`)
- **Label**: `Date & Price Range` | **Group**: `measure` | **Class**: `DatePriceRange` (`src/core/drawings/types/DatePriceRange.ts#L5-L12`, `MeasureBox.ts#L45-L135`)
- **Anchors**: 2 corners (`c1`, `c2`) | **Mode**: `click` or `drag`
- **Default Style**: `{ lineColor: DEFAULT_DRAWING_COLOR, lineWidth: 1, lineStyle: 'solid' }` (fill is auto-tinted by direction: green $\ge 0$, red $< 0$).
- **Settings Schema**:
  - `showPrice` (`boolean`, `group: 'behavior'`)
  - `showDate` (`boolean`, `group: 'behavior'`)
  - `style.lineWidth`, `style.lineStyle`
  - `text.color`, `text.size`
- **Quick Selection Bar**: Move grip $	o$ Line width $	o$ Line style $	o$ Price Delta Toggle (`PRICE_DELTA_ICON`) $	o$ Date Delta Toggle (`DATE_DELTA_ICON`) $	o$ Text color swatch $	o$ Text size dropdown $	o$ Settings $	o$ Lock $	o$ Delete $	o$ Kebab.
- **Full Settings Dialog**: Options block (`Show price` toggle, `Show date` toggle), Look block (Border width/style), Text fold, Points fold, Show-On fold.

#### 73. Long / Short Position (`position`)
- **Label**: `Long/Short Position` | **Group**: `measure` | **Class**: `PositionTool` (`src/core/drawings/types/PositionTool.ts#L45-L350`)
- **Anchors**: 3 (`entry` free both, `stop` free y, `target` free y) | **Mode**: `drag` or `click`
- **Settings Schema**: `riskPercent` (0–100), `accountBalance` (0–1e12), `quantity`, `direction` (`long` | `short`), `entryPrice`, `stopPrice`, `targetPrice`, `showText`, `showHeader`, `showLossSize`, `showTargetLabel`, `showStopLabel`, `showPrices`, `profitColor`, `lossColor`, `style.lineWidth`, `style.lineStyle`, `text.color`, `text.size`.
- **Quick Selection Bar**: Move grip $	o$ Profit zone color swatch $	o$ Loss zone color swatch $	o$ Line width $	o$ Line style $	o$ Text color $	o$ Text size $	o$ Bold/Italic $	o$ Settings gear $	o$ Lock $	o$ Delete $	o$ Kebab.
- **Full Settings Dialog**: Rich Position section (Account inputs, Direction select, Entry/Stop/Target inputs with Price/Points mode, 6 display toggles, live summary footer), Look block (Line width/style), Text fold, Show-On fold. (*NO_POINTS*).

#### 74. Magnifier (`magnifier`)
- **Label**: `Magnifier` | **Group**: `measure` | **Class**: `Magnifier` (`src/core/drawings/types/Magnifier.ts#L55-L160`)
- **Anchors**: 2 corners (`c1`, `c2`) | **Mode**: `drag`
- **Covers Series**: `true` (renders as an opaque inset canvas over the main candles).
- **Settings Schema**:
  - `magnifier.timeframe` (`select`, options: `['auto', '1', '5', '15', '30', '60', '240', 'D']`)
  - `style.lineColor`, `style.lineWidth`, `style.lineStyle` (Border)
  - `magnifier.upColor` (`color`), `magnifier.downColor` (`color`)
- **Quick Selection Bar**: Move grip $	o$ Timeframe dropdown chip $	o$ Up candles color swatch $	o$ Down candles color swatch $	o$ Border color swatch $	o$ Border width $	o$ Border style $	o$ Settings gear $	o$ Lock $	o$ Delete $	o$ Kebab.
- **Full Settings Dialog**: Options block (Timeframe select, Up/Down candle swatches), Look block (Border controls), Points fold, Show-On fold.

#### 75. Anchored VWAP (`anchoredvwap`)
- **Label**: `Anchored VWAP` | **Group**: `measure` | **Class**: `AnchoredVwap` (`src/core/drawings/types/AnchoredVwap.ts#L45-L185`)
- **Anchors**: 1 (`role: 'anchor'`, `free: 'x'`; data-driven curve) | **Mode**: `click`
- **Settings Schema**:
  - `vwap.midColor` (`color`), `vwap.midStyle` (`lineStyle`)
  - `vwap.multiplier` (`number`, min 0.5, max 5, step 0.5, default 1)
  - `vwap.upperColor` (`color`), `vwap.lowerColor` (`color`)
  - `vwap.bandFill` (`color`)
- **Quick Selection Bar**: Move grip $	o$ VWAP midline color $	o$ VWAP midline style $	o$ Band multiplier dropdown (`1σ`) $	o$ Upper band color $	o$ Lower band color $	o$ Band fill swatch $	o$ Settings gear $	o$ Lock $	o$ Delete $	o$ Kebab.
- **Full Settings Dialog**: Options block (paired rows: VWAP line, Multiplier, Band lines, Band fill), Points fold (time anchor), Show-On fold.

#### 76. Fixed Range Volume Profile (`fixedrangevp`)
- **Label**: `Fixed Range Volume Profile` | **Group**: `measure` | **Class**: `FixedRangeVolumeProfile` (`src/core/drawings/types/FixedRangeVolumeProfile.ts#L110-L375`)
- **Anchors**: 2 time anchors (`start`, `end`) | **Mode**: `click`
- **Settings Schema**: `frvp.rows`, `frvp.valueAreaPct`, `frvp.widthPct`, `frvp.anchor`, `frvp.upColor`, `frvp.downColor`, `frvp.vaUpColor`, `frvp.vaDownColor`, `frvp.showVah`, `frvp.vahColor`, `frvp.vahStyle`, `frvp.showVal`, `frvp.valColor`, `frvp.valStyle`, `frvp.showPoc`, `frvp.pocColor`, `frvp.pocStyle`, `frvp.showDevelopingPoc`, `frvp.developingPocColor`, `frvp.developingPocStyle`, `frvp.showDevelopingVa`, `frvp.developingVaColor`, `frvp.developingVaStyle`.
- **Quick Selection Bar**: Move grip $	o$ Settings gear $	o$ Lock $	o$ Delete $	o$ Kebab. *(All FRVP parameters are configured in the full dialog)*.
- **Full Settings Dialog**: Rich Profile section (Rows, Value Area %, Width %, Anchor select, 4 volume swatches, 5 level line rows with toggle/color/style), Points fold, Show-On fold.

---

### 5.9 Price Action & Smart Money (3 Tools)

#### 77. Fair Value Gap (`fairvaluegap`)
- **Label**: `Fair Value Gap` | **Group**: `priceaction` | **Class**: `FairValueGap` (`src/core/drawings/types/FairValueGap.ts#L25-L95`)
- **Anchors**: 1 candle anchor (`role: 'candle'`, `free: 'x'`) | **Mode**: `click`
- **Settings Schema**:
  - `gap.extend` (`select`, options: `'tested'`, `'half'`, `'filled'`, `'always'`)
  - `gap.upColor` (`color`, default `#08998133`), `gap.downColor` (`color`, default `#f2364533`)
  - `gap.midline` (`boolean`), `gap.border` (`boolean`), `gap.fade` (`boolean`, when extend in `['tested', 'half', 'filled']`)
  - `gap.inverse` (`boolean`, when extend is `'filled'`)
- **Quick Selection Bar**: Move grip $	o$ Settings gear $	o$ Lock $	o$ Delete $	o$ Kebab.
- **Full Settings Dialog**: Options block (Extend right select, Bullish/Bearish fill swatches, Midline toggle, Border toggle, Fade at end toggle, Inversion toggle), Points fold, Show-On fold.

#### 78. Order Block (`orderblock`)
- **Label**: `Order Block` | **Group**: `priceaction` | **Class**: `OrderBlock` (`src/core/drawings/types/OrderBlock.ts#L25-L95`)
- **Anchors**: 1 candle anchor (`role: 'candle'`, `free: 'x'`) | **Mode**: `click`
- **Settings Schema**:
  - `block.range` (`select`, options: `'body'` | `'wick'`)
  - `block.extend` (`select`, options: `'tested'`, `'half'`, `'broken'`, `'always'`)
  - `block.upColor` (`color`), `block.downColor` (`color`)
  - `block.midline` (`boolean`), `block.border` (`boolean`), `block.fade` (`boolean`, when extend in `['tested', 'half', 'broken']`)
  - `block.breaker` (`boolean`, when extend is `'broken'`)
- **Quick Selection Bar & Dialog**: Options block (Zone source body/wick, Extend right, Bullish/Bearish colors, Midline, Border, Fade, Breaker toggle), Points fold, Show-On fold.

#### 79. Liquidity (`liquidity`)
- **Label**: `Liquidity` | **Group**: `priceaction` | **Class**: `Liquidity` (`src/core/drawings/types/Liquidity.ts#L40-L125`)
- **Anchors**: 1 candle anchor (`role: 'candle'`, `free: 'both'`; price picks high or low) | **Mode**: `click`
- **Settings Schema**: `...LINE_FIELDS`, `liq.extend` (`select`, options: `'swept'`, `'broken'`, `'always'`), `liq.markSweep` (`boolean`).
- **Quick Selection Bar**: Move grip $	o$ Line color $	o$ Line width $	o$ Line style $	o$ Settings $	o$ Lock $	o$ Delete $	o$ Kebab.
- **Full Settings Dialog**: Look block (Line row), Options block (Extend select, Mark sweep toggle), Points fold, Show-On fold.

## 6. Atlas Gap Analysis & Architectural Transformation Plan

### 6.1 Critical Architectural Gaps in Atlas
A detailed comparison between Vela's codebase and Atlas's current drawing settings subsystem reveals five major architectural limitations in Atlas:

```
┌─────────────────────────────────┬──────────────────────────────────┬─────────────────────────────────┐
│ Feature / Capability            │ Atlas Current State              │ Vela State of Truth             │
├─────────────────────────────────┼──────────────────────────────────┼─────────────────────────────────┤
│ Data Model Schema               │ Flat `DrawingStyle` + basic props│ Data-driven `SettingsSchema`    │
│ Complex / Multi-Color Tools     │ Forced into single `style.color` │ Per-tool namespaces in `props`  │
│ Levelled Tools (Fibonacci/Gann) │ Single color; no level ladder    │ 24-level ladder, per-level color│
│ Position / Sizing Tool          │ Completely absent                │ Financial sizing math & units   │
│ Quick Toolbar Selection Bar     │ Naive loop over `compact: true`  │ Deterministic pipeline & swatches│
│ Multi-Selection Handling        │ Disabled or inconsistent         │ `sharedPaths`, `MIXED`, striped │
│ Full Settings Dialog            │ Flat tab list with raw inputs    │ Accordion folds (`.vela-dsp-fold`)│
│ Field Pairing & Conditionals    │ Absent (every field is 1 row)    │ `pairLabel` & `when: { path }`  │
│ Coordinates Editor              │ Absent                           │ `pointsFold` with price/time    │
│ Timeframe Visibility            │ Basic boolean flag               │ 9 timeframe bands (`showOn`)    │
│ Saved Styles / Presets          │ Absent                           │ `builtinToolTemplates` & user DB│
└─────────────────────────────────┴──────────────────────────────────┴─────────────────────────────────┘
```

#### Detailed Gap Breakdown
1. **Flat Data Model & Monolithic `DrawingStyle`**:
   - In Atlas (`packages/atlas/src/core/drawing/types.ts#L45-L75`), `Drawing` only has `style: DrawingStyle` and a rudimentary `props: DrawingProps`.
   - Linear regression, anchored VWAP, volume profiles, and Fibonacci tools are forced into `style.color` and `style.fillColor`. There is no mechanism to store or serialize midline vs upper/lower lines, multiple zone fills, or per-level configurations.
2. **Missing Multi-Level & Ratio Abstractions**:
   - Atlas treats `fib-extension` as having a single line color. There is no `FibLevel` interface (`{ ratio, color, enabled, label }`), no level palette convention (`levelPalette.ts`), and no preset system (`fibPresets.ts`).
   - Atlas cannot render background bands between Fibonacci levels or toggle individual levels on/off.
3. **Absence of Dedicated Domain Logic**:
   - Atlas lacks the `PositionTool` domain entity entirely. There is no risk percentage calculation, position sizing, reward-to-risk computation, or price vs. points unit conversion.
   - Smart Money Concepts (Fair Value Gap, Order Block, Liquidity) are missing the necessary candle-analysis state machines and extension/inversion schemas.
4. **Naive Quick Toolbar Implementation**:
   - Atlas's `DrawingSettingsToolbar.build()` simply loops through `schema.fields.filter(f => f.compact)` and creates input elements.
   - It cannot render paired swatches for Position zones or Regression channels, cannot show inline icons in dropdown triggers, and lacks the `MIXED` state machine for multi-item selections.
5. **Settings Panel UI Deficiencies**:
   - Atlas uses three basic tabs (`style`, `text`, `behavior`) where fields are rendered with generic browser styling.
   - It lacks collapsible accordion folds, auto-pairing of color and line style controls on the same row, conditional rendering of dependent settings (`when`), precision price coordinate editing, and timeframe visibility band matrices.

---

### 6.2 Target Domain Models & TypeScript Schema Upgrades
To support per-tool schemas without breaking backward compatibility, Atlas should adopt the following schema structures:

```typescript
// 1. Data-Driven Field Definition
export type FieldKind = 'color' | 'number' | 'select' | 'lineStyle' | 'boolean' | 'text' | 'opacity';

export interface DrawingSettingField {
  path: string;
  label: string;
  kind: FieldKind;
  min?: number;
  max?: number;
  step?: number;
  options?: ReadonlyArray<{ value: string; label: string }>;
  group?: 'line' | 'fill' | 'text' | 'behavior';
  when?: { path: string; in: readonly unknown[] };
  rowLabel?: string;
  compact?: boolean; // Controls quick selection bar inclusion
}

// 2. Fibonacci Level Interface
export interface FibLevel {
  ratio: number;
  color: string;
  enabled: boolean;
  label?: string;
}

// 3. Extensible Props Bag in Drawing Model
export interface Drawing {
  id: string;
  type: DrawingType;
  paneId: string;
  anchors: DrawingAnchor[];
  style: DrawingStyle;
  text?: DrawingText;
  props?: Record<string, unknown>; // Isolated per-tool namespaces: reg, vwap, frvp, levels, position
  showOn?: string[]; // 9 timeframe band keys: ['s', '1', '5', '15', '60', '240', 'D', 'W', 'M']
  locked: boolean;
  visible: boolean;
  zIndex: number;
}
```

---

### 6.3 Phased Implementation Roadmap (Top 5 Priorities)

#### Priority 1: Schema Infrastructure & Level Palette Foundation
- **Goal**: Implement the generic `SettingsField` schema engine, dot-path patch applier, and the unified level palette.
- **Tasks**:
  1. Refactor `packages/atlas/src/core/drawing/schema.ts` to support `kind`, `group`, `when`, `rowLabel`, and dot-path definitions.
  2. Create `packages/atlas/src/core/drawing/levelPalette.ts` implementing `levelColor(ratio, index)` and `cycleColor(index)` with standard color constants.
  3. Create `packages/atlas/src/core/drawing/fibPresets.ts` defining the 24-level master ladder and Classic, Extension, and OTE presets.
  4. Implement `setByPath()` and `readPath()` utilities for atomic patch mutations.

#### Priority 2: Fibonacci Retracement & Levelled Tools Overhaul
- **Goal**: Transform Fibonacci Retracement and Extension from flat lines into full multi-level tools.
- **Tasks**:
  1. Update `Drawing` model to store `levels: FibLevel[]` under `props.levels`.
  2. Implement `FibLevels` geometry and background fill band rendering in Atlas native painter.
  3. Build the 2-column responsive Level Editor Grid (`vela-dsp-lv`) in the settings dialog with toggle, ratio number input, and color swatch per level.
  4. Add the Presets selector (`Classic`, `Extension`, `OTE`) and display chips (`Ratios`, `Prices`, `Background`, `Reverse`).

#### Priority 3: Quick Selection Bar (`DrawingSettingsPopup`) Pipeline & Multi-Selection
- **Goal**: Replace Atlas's basic compact bar with Vela's deterministic quick toolbar.
- **Tasks**:
  1. Implement `sharedPaths()`, `commonValue()`, and the `MIXED` state machine in `DrawingToolbar.ts`.
  2. Restructure the toolbar population into the strict 15-step sequential pipeline.
  3. Implement specialized quick-bar controls:
     - Free numeric width input (4–60px) for highlighter/marker tools.
     - Dual swatches for Position tool (`profitColor` & `lossColor`).
     - Multi-swatch controls for Regression channel and Anchored VWAP.
     - Price & Date Delta toggle buttons for `date-price-range`.
  4. Add trailing fixed group: Settings gear, Lock toggle, Delete button, and Kebab overflow menu.

#### Priority 4: Long/Short Position Tool Implementation
- **Goal**: Introduce the Long/Short Position tool into Atlas with full financial sizing and interactive rendering.
- **Tasks**:
  1. Register `type: 'position'` in `registry.ts` with 3 anchor slots (Entry, Stop, Target) and click-drag placement.
  2. Implement position geometry math, risk amount calculation, quantity sizing, and reward-to-risk ratio.
  3. Build `buildPositionSection` in the settings panel with Account parameters, Direction switch, Entry/Stop/Target inputs (supporting Price and Points modes), and 6 display toggles.
  4. Paint shaded profit and loss boxes with live header and loss/size labels.

#### Priority 5: Advanced Settings Dialog Folds (Accordion, Coordinates, Visibility, Templates)
- **Goal**: Convert the settings modal from flat tabs into an expandable accordion panel.
- **Tasks**:
  1. Implement collapsible folds (`.vela-dsp-fold`) with persistent memory (`openFolds`).
  2. Implement generic `pairLabel` auto-pairing and `when` conditional visibility.
  3. Build the `pointsFold` (Coordinates) displaying exact timestamps and decimal-precision price inputs for each anchor.
  4. Build the `showOnFold` (Visibility) featuring the 5-column timeframe band matrix (`s` through `M`) with active timeframe indicator.
  5. Implement `builtinToolTemplates` (Support, Resistance, Projection, Demand, Supply) and custom style saving.

---

### 6.4 Verification Checklist
When implementing against this research specification, verify the following acceptance criteria:
- [ ] Every registered tool declares an explicit `SettingsSchema` with appropriate `group` and `kind` designations.
- [ ] No tool relies on flat `style.color` if it has multiple lines or zones; all tool-specific properties live in `props`.
- [ ] Multi-selection of mixed drawings displays the dashed `MIXED` state and striped color icons.
- [ ] Selecting multiple tools shows only the common intersection of their schema fields (`sharedPaths`).
- [ ] Fibonacci retracement loads all 24 levels and persists custom edits without losing inactive ladder ratios.
- [ ] Date & Price Range exposes instant Price and Date delta toggles on the quick bar without opening dialogs.
- [ ] Position tool accurately flips stop and target prices when switching direction between Long and Short.
- [ ] Closing the settings panel with Cancel restores the snapshot document without leaving partial edits.
