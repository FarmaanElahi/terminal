import { beforeEach, describe, expect, it } from "vitest";
import { useLayoutStore } from "../layout-store.js";
import { createDefaultChartWorkspaces } from "../../lib/chart-workspaces.js";

describe("chart workspace store actions", () => {
  beforeEach(() => {
    useLayoutStore.setState({ chartWorkspaces: createDefaultChartWorkspaces(1_000) });
  });

  it("creates a named workspace and makes it active", () => {
    const id = useLayoutStore.getState().createChartWorkspace("Scalping");
    const collection = useLayoutStore.getState().chartWorkspaces;
    expect(collection?.workspaces).toHaveLength(2);
    expect(collection?.activeId).toBe(id);
    expect(collection?.workspaces.find((workspace) => workspace.id === id)?.name).toBe("Scalping");
  });

  it("renames a workspace", () => {
    const first = useLayoutStore.getState().chartWorkspaces?.workspaces[0];
    if (!first) return;
    useLayoutStore.getState().renameChartWorkspace(first.id, "  Swing  ");
    expect(
      useLayoutStore.getState().chartWorkspaces?.workspaces.find((item) => item.id === first.id)?.name,
    ).toBe("Swing");
  });

  it("duplicates a workspace with a deep-cloned document", () => {
    const first = useLayoutStore.getState().chartWorkspaces?.workspaces[0];
    if (!first) return;
    const state = { version: 1, layout: "1", charts: [{ id: "c1", symbol: "NSE:TCS" }] };
    useLayoutStore.getState().saveChartWorkspaceState(first.id, state);

    const cloneId = useLayoutStore.getState().duplicateChartWorkspace(first.id);
    expect(cloneId).not.toBeNull();
    const collection = useLayoutStore.getState().chartWorkspaces;
    const clone = collection?.workspaces.find((workspace) => workspace.id === cloneId);
    expect(clone?.name).toBe("Workspace 1 (Copy)");
    expect(clone?.state).toEqual(state);
    expect(clone?.state).not.toBe(state);
    expect(collection?.activeId).toBe(cloneId);
  });

  it("deletes the active workspace and never removes the last one", () => {
    const first = useLayoutStore.getState().chartWorkspaces?.workspaces[0];
    if (!first) return;
    const secondId = useLayoutStore.getState().createChartWorkspace("Second");
    useLayoutStore.getState().deleteChartWorkspace(secondId);

    const afterDelete = useLayoutStore.getState().chartWorkspaces;
    expect(afterDelete?.workspaces).toHaveLength(1);
    expect(afterDelete?.activeId).toBe(first.id);

    if (!first) return;
    useLayoutStore.getState().deleteChartWorkspace(first.id);
    expect(useLayoutStore.getState().chartWorkspaces?.workspaces).toHaveLength(1);
  });

  it("saves the active document and reports the live workspace", () => {
    const first = useLayoutStore.getState().chartWorkspaces?.workspaces[0];
    if (!first) return;
    const state = { version: 1, layout: "4", charts: [{ id: "c1" }, { id: "c2" }] };
    useLayoutStore.getState().saveChartWorkspaceState(first.id, state);

    const stored = useLayoutStore.getState().chartWorkspaces?.workspaces[0];
    expect(stored?.state).toEqual(state);
    expect(useLayoutStore.getState().getActiveChartWorkspace()?.id).toBe(first.id);
  });
});
