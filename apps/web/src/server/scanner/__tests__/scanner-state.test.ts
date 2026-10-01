import { describe, expect, it } from "vitest";
import { ScannerState } from "../scanner-state.js";

describe("ScannerState", () => {
  it("initializes with clean state and default frozen filtering", () => {
    const state = new ScannerState(false);
    expect(state.isLiveFilter).toBe(false);
    expect(state.matchingCount).toBe(0);
    expect(state.dirtyCount).toBe(0);
    expect(state.isFilterDirty).toBe(false);
    expect(state.isBroadcastDirty).toBe(false);
    expect(state.needsFullBroadcast).toBe(true);
  });

  it("ignores ticks for non-matching symbols when liveFilter is false", () => {
    const state = new ScannerState(false);
    state.updateMembership(["NSE:RELIANCE", "NSE:TCS"]);
    state.commitBroadcast();

    state.markTick("NSE:INFY");
    expect(state.dirtyCount).toBe(0);
    expect(state.isBroadcastDirty).toBe(false);
    expect(state.isFilterDirty).toBe(false);
    expect(state.shouldRunFilter()).toBe(false);
    expect(state.prepareBroadcastTargets()).toBeNull();
  });

  it("accumulates dirty symbols for matching symbols", () => {
    const state = new ScannerState(false);
    state.updateMembership(["NSE:RELIANCE", "NSE:TCS"]);
    state.commitBroadcast(); // clear initial broadcast flags

    state.markTick("NSE:RELIANCE");
    expect(state.dirtyCount).toBe(1);
    expect(state.isBroadcastDirty).toBe(true);
    expect(state.isFilterDirty).toBe(false);

    const plan = state.prepareBroadcastTargets();
    expect(plan).toEqual({
      mode: "diff",
      symbols: ["NSE:RELIANCE"],
    });

    state.commitBroadcast();
    expect(state.dirtyCount).toBe(0);
    expect(state.isBroadcastDirty).toBe(false);
    expect(state.prepareBroadcastTargets()).toBeNull();
  });

  it("marks filter dirty on ticks when liveFilter is true", () => {
    const state = new ScannerState(true);
    state.updateMembership(["NSE:RELIANCE"]);
    state.commitBroadcast();

    state.markTick("NSE:INFY"); // non-matching stock ticks
    expect(state.dirtyCount).toBe(0);
    expect(state.isBroadcastDirty).toBe(false);
    expect(state.isFilterDirty).toBe(true);
    expect(state.shouldRunFilter()).toBe(true);
  });

  it("promotes to full broadcast when membership changes", () => {
    const state = new ScannerState(true);
    state.updateMembership(["NSE:RELIANCE", "NSE:TCS"]);
    state.commitBroadcast();

    const res = state.updateMembership(["NSE:RELIANCE", "NSE:INFY"]);
    expect(res.changed).toBe(true);
    expect(state.needsFullBroadcast).toBe(true);
    expect(state.isBroadcastDirty).toBe(true);

    const plan = state.prepareBroadcastTargets();
    expect(plan).toEqual({
      mode: "full",
      symbols: ["NSE:RELIANCE", "NSE:INFY"],
    });
  });

  it("handles markBulkDirty by forcing full broadcast and filter cycles", () => {
    const state = new ScannerState(false);
    state.updateMembership(["NSE:RELIANCE"]);
    state.commitBroadcast();

    state.markBulkDirty();
    expect(state.needsFullBroadcast).toBe(true);
    expect(state.isBroadcastDirty).toBe(true);
    expect(state.isFilterDirty).toBe(true);

    const plan = state.prepareBroadcastTargets();
    expect(plan?.mode).toBe("full");
  });
});
