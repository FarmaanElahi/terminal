import { describe, expect, it } from "vitest";
import {
  chartCountOf,
  cloneWorkspaceState,
  createChartWorkspaceEntry,
  createDefaultChartWorkspaces,
  isPristineChartWorkspaces,
  mergeChartWorkspaces,
  nextChartWorkspaceName,
  sanitizeChartWorkspaces,
} from "../chart-workspaces.js";

describe("chart workspaces", () => {
  it("creates one default workspace", () => {
    const collection = createDefaultChartWorkspaces(1_000);
    expect(collection.workspaces).toHaveLength(1);
    expect(collection.activeId).toBe(collection.workspaces[0]?.id);
    expect(collection.workspaces[0]?.name).toBe("Workspace 1");
    expect(isPristineChartWorkspaces(collection)).toBe(true);
  });

  it("rejects malformed collections", () => {
    expect(sanitizeChartWorkspaces(null)).toBeNull();
    expect(sanitizeChartWorkspaces({})).toBeNull();
    expect(sanitizeChartWorkspaces({ workspaces: [] })).toBeNull();
  });

  it("drops duplicate ids and repairs the active id", () => {
    const collection = sanitizeChartWorkspaces({
      activeId: "missing",
      workspaces: [
        { id: "a", name: "Main", state: { version: 1, layout: "1", charts: [] } },
        { id: "a", name: "Duplicate" },
        { id: "b", name: "  Swing  ", createdAt: 5, updatedAt: 9 },
      ],
    });

    expect(collection).not.toBeNull();
    if (!collection) return;
    expect(collection.workspaces).toHaveLength(2);
    expect(collection.activeId).toBe("a");
    expect(collection.workspaces[1]?.name).toBe("Swing");
    expect(collection.workspaces[1]?.updatedAt).toBe(9);
  });

  it("names the next workspace without reusing a name", () => {
    const collection = createDefaultChartWorkspaces(1_000);
    const extra = createChartWorkspaceEntry("Workspace 2", null, 1_000);
    collection.workspaces.push(extra);
    expect(nextChartWorkspaceName(collection)).toBe("Workspace 3");
  });

  it("deep clones state and counts charts", () => {
    const state = { version: 1, layout: "4", charts: [{ id: "a" }, { id: "b" }] };
    const clone = cloneWorkspaceState(state);
    expect(clone).toEqual(state);
    expect(clone).not.toBe(state);
    expect(chartCountOf(createChartWorkspaceEntry("Grid", state))).toBe(2);
    expect(chartCountOf(createChartWorkspaceEntry("Empty"))).toBe(1);
  });

  it("keeps the newer local document when merging a stale server copy", () => {
    const local = {
      activeId: "a",
      workspaces: [
        { id: "a", name: "Local", createdAt: 1, updatedAt: 30, state: { version: 1, layout: "1", charts: [] } },
        { id: "local-only", name: "Offline", createdAt: 2, updatedAt: 25, state: null },
      ],
    };
    const remote = {
      activeId: "a",
      workspaces: [
        { id: "a", name: "Server", createdAt: 1, updatedAt: 10, state: { version: 1, layout: "4", charts: [] } },
        { id: "b", name: "Remote", createdAt: 3, updatedAt: 20, state: null },
      ],
    };

    const merged = mergeChartWorkspaces(local, remote);
    expect(merged?.workspaces.map((workspace) => workspace.id)).toEqual([
      "a",
      "b",
      "local-only",
    ]);
    expect(merged?.workspaces[0]?.name).toBe("Local");
    expect(merged?.activeId).toBe("a");
  });

  it("keeps the locally active workspace when it is newer than the server's", () => {
    const local = {
      activeId: "local-only",
      workspaces: [
        { id: "a", name: "Local", createdAt: 1, updatedAt: 30, state: null },
        { id: "local-only", name: "Offline", createdAt: 2, updatedAt: 25, state: null },
      ],
    };
    const remote = {
      activeId: "a",
      workspaces: [
        { id: "a", name: "Server", createdAt: 1, updatedAt: 10, state: null },
      ],
    };
    expect(mergeChartWorkspaces(local, remote)?.activeId).toBe("local-only");
  });
});
