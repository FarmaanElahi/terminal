import { describe, expect, it } from "vitest";

import { IndicatorRegistry } from "../../src/core/indicator-registry.js";
import { studyRegistry } from "../../src/core/study-definitions.js";
import type { StudyInstance } from "../../src/core/study-types.js";

const nativeInstance: StudyInstance = {
  id: "native-1",
  type: "sma",
  inputs: { length: 20 },
};

const scriptInstance: StudyInstance = {
  id: "script-1",
  type: "script:pine:1",
  inputs: {},
};

describe("IndicatorRegistry", () => {
  it("keeps native and script records in one per-chart record set", () => {
    const registry = new IndicatorRegistry();
    const native = registry.addNative(nativeInstance, studyRegistry.get("sma"));
    const script = registry.addScript(scriptInstance, {
      engine: "pine",
      scriptId: "user/library/ema",
      revision: "3",
    });
    expect(registry.all()).toEqual([native, script]);
    expect(registry.instances()).toEqual([nativeInstance, scriptInstance]);
    expect(registry.get("native-1")).toBe(native);
    expect(registry.get("script-1")).toBe(script);
  });

  it("replaces native records without dropping script records", () => {
    const registry = new IndicatorRegistry();
    registry.addNative(nativeInstance, studyRegistry.get("sma"));
    registry.addScript(scriptInstance, { engine: "pine", scriptId: "user/library/ema" });

    registry.replaceNative(
      [{ id: "native-2", type: "ema", inputs: { length: 10 } }],
      (type) => studyRegistry.get(type),
    );

    expect(registry.all().map((record) => [record.kind, record.id])).toEqual([
      ["script", "script-1"],
      ["native", "native-2"],
    ]);
    expect(registry.get("native-1")).toBeUndefined();
  });

  it("removes records by instance id", () => {
    const registry = new IndicatorRegistry();
    registry.addNative(nativeInstance, studyRegistry.get("sma"));
    expect(registry.remove("native-1")?.kind).toBe("native");
    expect(registry.get("native-1")).toBeUndefined();
    expect(registry.instances()).toEqual([]);
  });
});
