import { describe, expect, it } from "vitest";

import { formatLocalizedDate, formatLocalizedNumber, formatLocalizedPercent, formatLocalizedPrice, formatLocalizedTime } from "../../src/core/locale.js";
import { PluginRegistry } from "../../src/core/plugins.js";
import { Telemetry } from "../../src/core/telemetry.js";
import type { StudyDefinition } from "../../src/core/study-types.js";

const study: StudyDefinition = {
  id: "plugin-study",
  name: "Plugin study",
  shortName: "PLUG",
  category: "custom",
  inputs: [],
  plots: [],
  pane: "main",
  scale: "price",
  warmup: 0,
  calculate: () => ({ series: {} }),
};

describe("platform seams", () => {
  it("formats prices, numbers, percents, dates, and times by locale", () => {
    expect(formatLocalizedPrice(1234.5)).toContain("1,234.50");
    expect(formatLocalizedNumber(1234.5, { digits: 1 })).toBe("1,234.5");
    expect(formatLocalizedPercent(12.345)).toBe("12.35%");
    expect(formatLocalizedDate(Date.UTC(2024, 0, 8), { timezone: "America/New_York" })).toContain("2024");
    expect(formatLocalizedTime(Date.UTC(2024, 0, 8, 14, 30), { timezone: "America/New_York" })).toBe("09:30");
  });

  it("rejects unsafe plugin capabilities", () => {
    const registry = new PluginRegistry();
    const manifest = { id: "p1", name: "Plugin", version: "1.0.0", capabilities: ["study"] as const };
    expect(registry.register({ manifest: { ...manifest, capabilities: [...manifest.capabilities] }, study }).valid).toBe(true);
    expect(registry.register({ manifest: { ...manifest, capabilities: [...manifest.capabilities] }, study }).valid).toBe(false);
    expect(registry.studies()).toHaveLength(1);
    const unsafe = registry.register({
      manifest: { id: "p2", name: "Unsafe", version: "1.0.0", capabilities: ["study", "network"] },
      study: { ...study, id: "unsafe" },
    });
    expect(unsafe.valid).toBe(false);
    expect(unsafe.errors.join(" ")).toContain("network");
  });

  it("records opt-in telemetry only", () => {
    const events: string[] = [];
    const telemetry = new Telemetry({ record: (event) => events.push(event.type) });
    telemetry.record("chart.ready");
    telemetry.record("study.add");
    expect(events).toEqual(["chart.ready", "study.add"]);
    telemetry.enabled = false;
    telemetry.record("chart.destroy");
    expect(events).toHaveLength(2);
  });
});
