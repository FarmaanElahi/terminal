/**
 * Broker Patchers Registry
 */

import { zerodhaPatcher } from "./zerodha.js";
import type { BrokerPatcher } from "../types.js";

export const BROKER_PATCHERS: BrokerPatcher[] = [
  zerodhaPatcher,
];

export function findMatchingPatcher(): BrokerPatcher | undefined {
  return BROKER_PATCHERS.find((patcher) => patcher.isTargetDomain());
}

export { zerodhaPatcher };
