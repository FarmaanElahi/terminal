/** Browser/worker entry: register the Pine worker runtime on the global scope. */
import { installPineWorker, type PineWorkerScope } from "./worker.js";

installPineWorker(self as unknown as PineWorkerScope);
