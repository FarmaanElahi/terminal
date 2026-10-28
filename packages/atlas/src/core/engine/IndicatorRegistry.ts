import type { IndicatorStatus } from "../ports/IChartRenderer.js";
import type {
  NativeIndicator,
  NativeIndicatorDescriptor,
  NativeIndicatorOutput,
} from "../indicator/NativeIndicator.js";
import type { RendererIndicatorHandle } from "../indicator/renderer.js";
import type { InputValue } from "../indicator/model/inputs.js";

/** One native indicator instance owned by the engine. */
export interface NativeIndicatorRecord {
  readonly kind: "native";
  readonly id: string;
  readonly type: string;
  title: string;
  readonly descriptor: NativeIndicatorDescriptor;
  readonly instance: NativeIndicator;
  inputValues: Record<string, InputValue>;
  visible: boolean;
  started: boolean;
  revokeContext: (() => void) | null;
  output: NativeIndicatorOutput | null;
  layerData: unknown;
  status: IndicatorStatus;
  renderHandle: RendererIndicatorHandle | null;
}

/** The engine's per-chart indicator records. Future script indicators share this registry. */
export class IndicatorRegistry {
  private readonly records = new Map<string, NativeIndicatorRecord>();
  private counter = 0;

  nextId(prefix = "native"): string {
    let id: string;
    do {
      this.counter += 1;
      id = `${prefix}-${this.counter}`;
    } while (this.records.has(id));
    return id;
  }

  add(record: NativeIndicatorRecord): NativeIndicatorRecord {
    this.records.set(record.id, record);
    return record;
  }

  get(id: string): NativeIndicatorRecord | undefined {
    return this.records.get(id);
  }

  remove(id: string): NativeIndicatorRecord | undefined {
    const record = this.records.get(id);
    this.records.delete(id);
    return record;
  }

  all(): NativeIndicatorRecord[] {
    return [...this.records.values()];
  }

  clear(): void {
    this.records.clear();
  }
}
