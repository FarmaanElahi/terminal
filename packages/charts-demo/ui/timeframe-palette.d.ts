import type { Timeframe } from "../../charts/src/core/types.js";
import type { TimeframeValidation } from "../../charts/src/core/feed-config.js";

export declare function parseTimeframeInput(raw: unknown): Timeframe | null;

export declare function describeTimeframe(timeframe: Timeframe | null | undefined): string;

export interface TimeframePaletteOptions {
  validate?: (timeframe: Timeframe) => TimeframeValidation;
  onSelect?: (timeframe: Timeframe) => void;
  onClose?: () => void;
  currentTimeframe?: () => Timeframe | null;
}

export interface TimeframePalette {
  root: HTMLElement;
  open(seed?: string): void;
  close(options?: { restoreFocus?: boolean }): void;
  focus(): void;
  readonly isOpen: boolean;
  readonly value: string;
}

export declare function createTimeframePalette(
  options?: TimeframePaletteOptions,
): TimeframePalette;
