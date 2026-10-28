import type { NativeIndicatorOutput } from "./NativeIndicator.js";

export interface RendererIndicatorModel {
  id: string;
  title: string;
  overlay: boolean;
  paneHint: "price" | "new";
  output: NativeIndicatorOutput;
}

export interface RendererIndicatorHandle {
  readonly id: string;
}

/** Optional renderer capability for native indicator scenes. */
export interface IndicatorRendererPort {
  mountIndicator(model: RendererIndicatorModel): RendererIndicatorHandle;
  updateIndicator(handle: RendererIndicatorHandle, output: NativeIndicatorOutput): void;
  removeIndicator(handle: RendererIndicatorHandle): void;
  setNativeData(type: string, data: unknown): void;
}
