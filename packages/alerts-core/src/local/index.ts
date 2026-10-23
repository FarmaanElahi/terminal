/**
 * Local alert runtime/provider entrypoint. This layer owns browser timers,
 * localStorage, BroadcastChannel, and leader election; the root entrypoint
 * remains pure.
 */

export * from "./contracts.js";
export { LocalLeaderElection } from "./leader.js";
export { LocalAlertRuntime } from "./runtime.js";
export { LocalAlertStore } from "./store.js";
export { LocalAlertProvider, getSharedLocalAlertProvider, resetSharedLocalAlertProviders } from "./provider.js";
export {
  ALERT_STORAGE_NAMESPACE,
  MemoryAlertBus,
  createMemoryStorage,
  defaultChannel,
  defaultStorage,
  normalizeBars,
  unavailableStudyPlotResolver,
} from "./support.js";
