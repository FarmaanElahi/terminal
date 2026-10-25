/**
 * Dedicated-worker entry point.
 *
 * Consumers bundle this module as a worker and pass the resulting worker to
 * `AtlasChartOptions.studyWorker`. The main thread keeps the price series,
 * scales, and paint; only study evaluation crosses this boundary.
 */

import { installStudyWorkerRuntime } from "./core/study-worker-runtime.js";
import type { StudyWorkerScope } from "./core/study-worker-runtime.js";

const scope = globalThis as unknown as StudyWorkerScope;

if (
  typeof document === "undefined" &&
  typeof scope.postMessage === "function" &&
  (typeof scope.addEventListener === "function" || "onmessage" in scope)
) {
  installStudyWorkerRuntime(scope);
}
