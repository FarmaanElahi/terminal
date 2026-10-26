/** Unified per-chart indicator records. The chart owns one registry per workspace. */

import type { StudyInstance, StudySchema } from "./study-types.js";
import type { PreparedScript, ScriptReference } from "./script-engine.js";

export interface NativeIndicatorRecord {
  kind: "native";
  id: string;
  instance: StudyInstance;
  descriptor: StudySchema | null;
}

export interface ScriptIndicatorRecord {
  kind: "script";
  id: string;
  instance: StudyInstance;
  reference: ScriptReference;
  prepared?: PreparedScript;
}

export type IndicatorRecord = NativeIndicatorRecord | ScriptIndicatorRecord;

/**
 * The chart-local record set. Native descriptors live in the process-wide
 * native registry; this registry only stores the instances and their engine
 * references. Rendering consumes the instances/evaluations separately.
 */
export class IndicatorRegistry {
  private readonly records = new Map<string, IndicatorRecord>();
  private counter = 0;

  nextId(prefix = "ind"): string {
    let id: string;
    do {
      this.counter += 1;
      id = `${prefix}-${this.counter}`;
    } while (this.records.has(id));
    return id;
  }

  addNative(instance: StudyInstance, descriptor: StudySchema | null): NativeIndicatorRecord {
    const record: NativeIndicatorRecord = { kind: "native", id: instance.id, instance, descriptor };
    this.records.set(instance.id, record);
    return record;
  }

  addScript(
    instance: StudyInstance,
    reference: ScriptReference,
    prepared?: PreparedScript,
  ): ScriptIndicatorRecord {
    const record: ScriptIndicatorRecord = {
      kind: "script",
      id: instance.id,
      instance,
      reference,
      ...(prepared ? { prepared } : {}),
    };
    this.records.set(instance.id, record);
    return record;
  }

  get(id: string): IndicatorRecord | undefined {
    return this.records.get(id);
  }

  remove(id: string): IndicatorRecord | undefined {
    const record = this.records.get(id);
    this.records.delete(id);
    return record;
  }

  clear(): void {
    this.records.clear();
  }

  all(): IndicatorRecord[] {
    return [...this.records.values()];
  }

  instances(): StudyInstance[] {
    return this.all().map((record) => record.instance);
  }

  /**
   * Reconcile the full instance list while preserving existing script record
   * metadata. New unknown instances are native by default.
   */
  reconcile(
    instances: readonly StudyInstance[],
    descriptorFor: (type: string) => StudySchema | null,
  ): void {
    const next = new Map(instances.map((instance) => [instance.id, instance]));
    for (const [id, record] of this.records) {
      const instance = next.get(id);
      if (!instance) {
        this.records.delete(id);
        continue;
      }
      if (record.kind === "native") {
        record.instance = instance;
        record.descriptor = descriptorFor(instance.type);
      } else {
        record.instance = instance;
      }
      next.delete(id);
    }
    for (const instance of next.values()) {
      this.addNative(instance, descriptorFor(instance.type));
    }
  }

  /**
   * Replace the native records while preserving script records. Used by import
   * paths that only carry native instances.
   */
  replaceNative(
    instances: readonly StudyInstance[],
    descriptorFor: (type: string) => StudySchema | null,
  ): void {
    for (const [id, record] of this.records) {
      if (record.kind === "native") this.records.delete(id);
    }
    for (const instance of instances) {
      this.addNative(instance, descriptorFor(instance.type));
    }
  }


}
