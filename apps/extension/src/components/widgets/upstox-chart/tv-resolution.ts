/**
 * Re-export of the resolution mappers used by the chart widget. The SW
 * uses the same mappers from `apps/extension/src/background/upstox/resolution.ts`;
 * this file is the sidepanel-side surface.
 */

export {
  feedIntervalToUpstox,
  isIntradayUnit,
  tvResolutionToUpstox,
  upstoxChunkDays,
  type UpstoxRes,
  type UpstoxUnit,
} from "../../../background/upstox/resolution.js";
