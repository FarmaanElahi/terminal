import type {
  AlertBar,
  AlertChannel,
  AlertKeyValueStorage,
  StudyPlotResolution,
  StudyPlotResolveRequest,
  StudyPlotResolver,
} from "./contracts.js";

export const ALERT_STORAGE_NAMESPACE = "terminal.alerts.v1";

export function defaultStorage(): AlertKeyValueStorage | null {
  try {
    return typeof globalThis.localStorage !== "undefined" ? globalThis.localStorage : null;
  } catch {
    return null;
  }
}

export function defaultChannel(name: string): AlertChannel | null {
  if (typeof globalThis.BroadcastChannel !== "function") return null;
  try {
    return new globalThis.BroadcastChannel(name) as unknown as AlertChannel;
  } catch {
    return null;
  }
}

export function createMemoryStorage(initial: Record<string, string> = {}): AlertKeyValueStorage & {
  readonly values: Map<string, string>;
} {
  const values = new Map<string, string>(Object.entries(initial));
  return {
    values,
    getItem(key) {
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      values.set(key, value);
    },
    removeItem(key) {
      values.delete(key);
    },
  };
}

/** A single-process BroadcastChannel-compatible bus used by tests. */
export class MemoryAlertBus {
  private readonly records = new Set<{
    listeners: Set<(event: { data: unknown }) => void>;
  }>();

  createChannel(): AlertChannel {
    const record = { listeners: new Set<(event: { data: unknown }) => void>() };
    this.records.add(record);
    return {
      postMessage: (message) => {
        queueMicrotask(() => {
          for (const target of this.records) {
            if (target === record) continue;
            for (const listener of target.listeners) listener({ data: message });
          }
        });
      },
      addEventListener: (_type, listener) => {
        record.listeners.add(listener);
      },
      removeEventListener: (_type, listener) => {
        record.listeners.delete(listener);
      },
      close: () => {
        this.records.delete(record);
      },
    };
  }
}

export function normalizeBars(bars: readonly AlertBar[]): AlertBar[] {
  const byTime = new Map<number, AlertBar>();
  for (const bar of bars) {
    if (
      !Number.isFinite(bar.t) ||
      !Number.isFinite(bar.o) ||
      !Number.isFinite(bar.h) ||
      !Number.isFinite(bar.l) ||
      !Number.isFinite(bar.c)
    ) {
      continue;
    }
    byTime.set(bar.t, {
      t: bar.t,
      o: bar.o,
      h: Math.max(bar.o, bar.c, bar.h),
      l: Math.min(bar.o, bar.c, bar.l),
      c: bar.c,
      ...(bar.v != null ? { v: bar.v } : {}),
      ...(bar.closed != null ? { closed: bar.closed } : {}),
    });
  }
  return [...byTime.values()].sort((left, right) => left.t - right.t);
}

export function makeId(prefix: string): string {
  const cryptoObject = typeof globalThis.crypto !== "undefined" ? globalThis.crypto : null;
  const random = cryptoObject && "randomUUID" in cryptoObject
    ? cryptoObject.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${random}`;
}

/** Resolver used when the host has no native study engine. */
export const unavailableStudyPlotResolver: StudyPlotResolver = {
  resolve(request: StudyPlotResolveRequest): StudyPlotResolution {
    void request;
    return {
      error: {
        code: "unavailable",
        message: "No native study resolver is configured for plot alerts.",
      },
    };
  },
};

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}
