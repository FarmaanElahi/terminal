import { describe, expect, it } from "vitest";
import { PineEngine } from "../src/engines/pine/PineEngine.js";
import { PineWorkerEngine } from "../src/engines/pine/PineWorkerEngine.js";
import { installPineWorker } from "../src/engines/pine/worker/index.js";
import type {
  PineWorkerIn,
  PineWorkerLike,
  PineWorkerOut,
} from "../src/engines/pine/worker/protocol.js";
import type { Bar } from "../src/core/types.js";
import type { NativeIndicatorOutput } from "../src/core/indicator/NativeIndicator.js";

const bars: Bar[] = Array.from({ length: 30 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 101 + index,
  l: 99 + index,
  c: 100 + index,
  v: 1_000 + index,
}));

const source = `//@version=6
indicator("Pine SMA", overlay=true)
len = input.int(5, "Length")
plot(ta.sma(close, len), "SMA")
`;

class LocalWorker implements PineWorkerLike {
  private mainListener: ((event: { data: PineWorkerOut }) => void) | null = null;
  private workerListener: ((event: { data: PineWorkerIn }) => void) | null = null;

  constructor() {
    installPineWorker({
      postMessage: (message) => queueMicrotask(() => this.mainListener?.({ data: message })),
      addEventListener: (_type, listener) => {
        this.workerListener = listener;
      },
    });
  }

  postMessage(message: unknown): void {
    queueMicrotask(() => this.workerListener?.({ data: message as PineWorkerIn }));
  }

  addEventListener(
    _type: "message",
    listener: (event: { data: PineWorkerOut }) => void,
  ): void {
    this.mainListener = listener;
  }
}

describe("Atlas Pine worker engine", () => {
  it("prepares and executes Pine in a worker", async () => {
    const engine = new PineWorkerEngine({
      sourceResolver: async () => ({ source, revision: "1" }),
      createWorker: () => new LocalWorker(),
    });
    const prepared = await engine.prepare({ engine: "pine", scriptId: "worker" }, "worker");
    const output = await new Promise<NativeIndicatorOutput>((resolve, reject) => {
      engine.execute(
        {
          prepared,
          market: { symbol: "NVDA", timeframe: "1D" },
          bars,
          inputs: { len: 5 },
          mode: "static",
          historyState: "complete",
        },
        {
          onOutput: (scene) => resolve(scene),
          onError: reject,
        },
      );
    });
    expect(output.series?.length).toBe(1);
    const series = output.series?.[0];
    const points = series && "points" in series ? series.points : [];
    expect(points.at(-1)?.value).toBeCloseTo(127, 6);
  });

  it("produces the same scene as the in-process engine", async () => {
    const inProcess = new PineEngine({ sourceResolver: async () => ({ source, revision: "1" }) });
    const prepared = await inProcess.prepare({ engine: "pine", scriptId: "parity" }, "parity");
    const local = await new Promise<NativeIndicatorOutput>((resolve, reject) => {
      inProcess.execute(
        {
          prepared,
          market: { symbol: "NVDA", timeframe: "1D" },
          bars,
          inputs: { len: 5 },
          mode: "static",
          historyState: "complete",
        },
        { onOutput: resolve, onError: reject },
      );
    });
    const worker = new PineWorkerEngine({
      sourceResolver: async () => ({ source, revision: "1" }),
      createWorker: () => new LocalWorker(),
    });
    const workerPrepared = await worker.prepare({ engine: "pine", scriptId: "parity" }, "worker-parity");
    const remote = await new Promise<NativeIndicatorOutput>((resolve, reject) => {
      worker.execute(
        {
          prepared: workerPrepared,
          market: { symbol: "NVDA", timeframe: "1D" },
          bars,
          inputs: { len: 5 },
          mode: "static",
          historyState: "complete",
        },
        { onOutput: resolve, onError: reject },
      );
    });
    expect(remote.series).toEqual(local.series);
  });
});
