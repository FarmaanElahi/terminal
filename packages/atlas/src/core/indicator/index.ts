import { registerClassicIndicators } from "./classics/index.js";
import { registerVolume } from "./volume/index.js";
import { registerVpvr } from "./vpvr/index.js";

export type {
  NativeIndicator,
  NativeIndicatorContext,
  NativeIndicatorDescriptor,
  NativeIndicatorInfo,
  NativeIndicatorOutput,
} from "./NativeIndicator.js";
export {
  getNativeIndicator,
  nativeIndicatorDescriptors,
  nativeIndicatorTypes,
  registerNativeIndicator,
  unregisterNativeIndicator,
} from "./NativeIndicator.js";
export { classicDescriptor, classicSpecs } from "./classics/index.js";
export type { ClassicIndicatorSpec, ClassicOutput, ClassicPlot } from "./classics/define.js";
export { registerClassicIndicators, registerVolume, registerVpvr };
export { volumeDescriptor, volumeLayerData } from "./volume/index.js";
export { vpvrDescriptor, vpvrLayerData } from "./vpvr/index.js";
export type { SeriesSpec, SeriesPoint } from "./model/series.js";
export type { Fill, Background, PriceLine } from "./model/scene.js";
export type { InputSchema, InputValue } from "./model/inputs.js";
export type { OHLCV } from "./model/ohlcv.js";
export { ohlcvFromBars } from "./model/ohlcv.js";

/** Register the complete built-in indicator catalog. */
export function registerAllNativeIndicators(): void {
  registerClassicIndicators();
  registerVolume();
  registerVpvr();
}
