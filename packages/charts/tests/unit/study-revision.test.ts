import { describe, expect, it } from "vitest";

import { studyRegistry } from "../../src/core/study-definitions.js";
import { studyRevisionMetadata } from "../../src/core/study-types.js";

const ema = studyRegistry.get("ema")!;
const avwap = studyRegistry.get("avwap")!;
const vpvr = studyRegistry.get("vpvr")!;

describe("per-study revision metadata", () => {
  it("keeps style/display changes out of calcRevision", () => {
    const instance = { id: "ema-1", type: "ema", inputs: { length: 20, source: "close" } };
    const base = studyRevisionMetadata(ema, instance, { dataRevision: "data-1" });
    const styled = studyRevisionMetadata(ema, {
      ...instance,
      plots: { ema: { color: "#ff0000", visible: false } },
    }, { dataRevision: "data-1" });
    expect(styled.calcRevision).toBe(base.calcRevision);
    expect(styled.renderRevision).not.toBe(base.renderRevision);

    const changedInputs = studyRevisionMetadata(ema, { ...instance, inputs: { length: 50, source: "close" } }, { dataRevision: "data-1" });
    expect(changedInputs.calcRevision).not.toBe(base.calcRevision);

    const changedData = studyRevisionMetadata(ema, instance, { dataRevision: "data-2" });
    expect(changedData.calcRevision).not.toBe(base.calcRevision);
  });

  it("uses anchor identity for AVWAP and visible range for VPVR", () => {
    const instance = { id: "a-1", type: "avwap", inputs: { anchor: "first-bar", anchorTime: 0 } };
    const first = studyRevisionMetadata(avwap, instance, {
      dataRevision: "d",
      viewportDependency: "anchor",
      anchorId: "mode:first-bar",
    });
    const second = studyRevisionMetadata(avwap, instance, {
      dataRevision: "d",
      viewportDependency: "anchor",
      anchorId: "time:1700000000000",
    });
    expect(second.calcRevision).not.toBe(first.calcRevision);

    const panned = studyRevisionMetadata(avwap, instance, {
      dataRevision: "d",
      viewportDependency: "anchor",
      viewportRevision: "viewport-2",
      anchorId: "mode:first-bar",
    });
    expect(panned.calcRevision).toBe(first.calcRevision);

    const profile = { id: "p-1", type: "vpvr", inputs: { bins: 24 } };
    const view1 = studyRevisionMetadata(vpvr, profile, {
      dataRevision: "d",
      viewportDependency: "visible-range",
      viewportRevision: "v1",
    });
    const view2 = studyRevisionMetadata(vpvr, profile, {
      dataRevision: "d",
      viewportDependency: "visible-range",
      viewportRevision: "v2",
    });
    expect(view2.calcRevision).not.toBe(view1.calcRevision);
  });

  it("publishes viewport dependency metadata for profiles and AVWAP", () => {
    expect(vpvr.viewportDependency).toBe("visible-range");
    expect(avwap.viewportDependency).toBe("anchor");
    expect(studyRegistry.get("ema")?.viewportDependency).toBeUndefined();
  });
});
