import type { ScaleMode, ScaleRange } from "./scale-model.js";
import type { VisibleRange } from "./types.js";

/** Value semantics a scale accepts from a source. */
export type ScaleDomain = "price" | "ratio" | "volume" | "bounded" | "flag";

/** Label formatting is independent of the projection mode. */
export type PriceScaleFormat = "price" | "percent" | "volume" | "number";

/** A source contributes raw values to one scale. */
export interface ScaleSource {
  id: string;
  domain: ScaleDomain;
  visible: boolean;
  /** Raw values for the current visible range. */
  rawRange(visible: VisibleRange): ScaleRange | null;
  /** First finite visible value used for percent/indexed base selection. */
  firstVisibleValue(visible: VisibleRange): number | null;
}

export interface ScaleOverlaySpec {
  /** Fraction of pane height, clamped to 0.05..0.5. */
  heightFraction: number;
  normalization: "visible-max" | "fixed";
  fixedRange?: ScaleRange;
}

export interface ModeLeaseState {
  owners: Set<string>;
  restoreMode: ScaleMode;
  restoreFormat: PriceScaleFormat;
}

export interface PriceScaleSnapshot {
  id: string;
  side: "left" | "right";
  mode: ScaleMode;
  format: PriceScaleFormat;
  domain: ScaleDomain;
  axisVisible: boolean;
  overlay?: ScaleOverlaySpec;
  mainSourceId: string | null;
  alignLabels: boolean;
  autoScale: boolean;
  lockScale: boolean;
  scaleSeriesOnly: boolean;
  invert: boolean;
  margins: { top: number; bottom: number };
  manualRange: ScaleRange | null;
}
