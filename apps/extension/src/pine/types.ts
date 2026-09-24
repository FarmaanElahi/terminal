/**
 * Types for TradingView PineJS Indicator Engine, Pine Studio & Broker Patching
 */

export interface MetainfoPlot {
  id: string;
  type: "line" | "shapes" | "bar_colorer" | "chars" | "arrows";
  palette?: string;
  plottype?: string | number;
  location?: string;
}

export interface MetainfoPlotStyle {
  title?: string;
  histogramBase?: number;
  color?: string;
  linewidth?: number;
  linestyle?: number;
  plottype?: number | string;
  visible?: boolean;
  trackPrice?: boolean;
  transparency?: number;
  location?: string;
  text?: string;
  textColor?: string;
  size?: string;
}

export interface MetainfoInput {
  id: string;
  name: string;
  defval: unknown;
  type: "integer" | "float" | "bool" | "text" | "resolution" | "source";
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
  group?: string;
}

export interface TradingViewStudyMetainfo {
  _metainfoVersion: number;
  id: string;
  name: string;
  description: string;
  shortDescription: string;
  is_price_study: boolean;
  linkedToSeries?: boolean;
  isCustomIndicator: boolean;
  format: {
    type: "inherit" | "price" | "percent";
    precision?: number;
  };
  precision: number;
  plots: MetainfoPlot[];
  palettes?: Record<string, { colors: Array<{ name?: string; color?: string; width?: number; style?: number }>; valToIndex?: Record<number, number> }>;
  defaults?: {
    styles?: Record<string, MetainfoPlotStyle>;
    palettes?: Record<string, unknown>;
    inputs?: Record<string, unknown>;
  };
  styles?: Record<string, MetainfoPlotStyle>;
  inputs?: MetainfoInput[];
}

export interface PineJSContext {
  new_var: (initValue: unknown) => {
    get: (lookback?: number) => unknown;
    set: (val: unknown) => void;
  };
  select_sym?: (index: number) => void;
  symbol?: {
    period?: string;
    info?: {
      type?: string;
    };
  };
}

export interface PineJSStd {
  close: (ctx: PineJSContext) => number;
  open: (ctx: PineJSContext) => number;
  high: (ctx: PineJSContext) => number;
  low: (ctx: PineJSContext) => number;
  volume: (ctx: PineJSContext) => number;
  time?: (ctx: PineJSContext) => number;
  ema: (source: unknown, length: number, ctx: PineJSContext) => number;
  sma: (source: unknown, length: number, ctx: PineJSContext) => number;
  atr?: (length: number, ctx: PineJSContext) => number;
  highest?: (source: unknown, length: number, ctx: PineJSContext) => number;
  lowest?: (source: unknown, length: number, ctx: PineJSContext) => number;
  dayofweek?: (ctxOrTime: unknown, ctx?: unknown) => number;
}

export interface PineJSRuntime {
  Std: PineJSStd;
}

export interface CustomStudy {
  name: string;
  metainfo: TradingViewStudyMetainfo;
  constructor: new () => {
    main: (ctx: PineJSContext, inputCallback: (index: number) => unknown) => unknown[];
  };
}

export type CustomIndicatorsGetter = (PineJS: PineJSRuntime) => Promise<CustomStudy[]> | CustomStudy[];

export interface BrokerChartOptions {
  custom_indicators_getter?: CustomIndicatorsGetter;
  getCustomIndicators?: CustomIndicatorsGetter;
  __terminalHooked?: boolean;
  [key: string]: unknown;
}

export interface BrokerPatcher {
  readonly id: string;
  readonly name: string;
  isTargetDomain(): boolean;
  install(): void;
}

export interface UserPineScript {
  id: string;
  name: string;
  code: string;
  compiledJs?: string;
  updatedAt: number;
}

export interface ValidationError {
  message: string;
  line?: number;
  column?: number;
}

export interface ValidationResult {
  valid: boolean;
  id: string;
  name: string;
  errors: ValidationError[];
  compiledJs?: string;
  indicatorFactory?: (PineJS: PineJSRuntime) => CustomStudy;
}
