import { useCallback, useEffect, useRef, useState } from "react";
import { VelaWorkspace } from "@luxalgo/vela/workspace";
import type { Vela } from "@luxalgo/vela";
import {
  DEFAULT_TIMEFRAME_FAVORITES,
  VELA_WORKSPACE_OPTIONS,
} from "./config";
import { enableScrollBackHistory } from "./history-loader";
import { applyKeymapOverrides, registerTerminalKeybindings } from "./keymap";
import { KeyboardShortcutsDialog } from "./KeyboardShortcutsDialog";
import { registerChartPlugins } from "./plugins";
import { TIMEFRAME_FAVORITES_SEEDED_KEY } from "../../lib/chart-workspaces";
import { useLayoutStore } from "../../stores/layout-store";

registerChartPlugins();

type VelaDocument = ReturnType<VelaWorkspace["getState"]>;

/** Vela canonicalizes calendar timeframes to minutes; providers expect D / W / 2W / M / 3M. */
function normalizeChartTimeframe(timeframe: string): string {
  if (timeframe === "1440") return "D";
  if (timeframe === "10080") return "W";
  if (timeframe === "20160") return "2W";
  if (timeframe === "43200") return "M";
  if (timeframe === "129600") return "3M";
  return timeframe;
}

function asDocument(value: Record<string, unknown> | null): VelaDocument | null {
  return value as unknown as VelaDocument | null;
}

function asStoredDocument(value: VelaDocument): Record<string, unknown> {
  return value as unknown as Record<string, unknown>;
}

/**
 * First run: show a useful chip row instead of a lone timeframe button. A
 * localStorage flag keeps a deliberate "I unstarred everything" from being
 * overwritten on the next reload.
 */
function seedDefaultFavorites(workspace: VelaWorkspace, force = false): void {
  if (typeof localStorage === "undefined") return;
  const alreadySeeded = localStorage.getItem(TIMEFRAME_FAVORITES_SEEDED_KEY) === "1";
  const state = workspace.getState();
  if ((force || !alreadySeeded) && (state.timeframeFavorites?.length ?? 0) === 0) {
    workspace.applyState({
      ...state,
      timeframeFavorites: [...DEFAULT_TIMEFRAME_FAVORITES],
    });
  }
  try {
    localStorage.setItem(TIMEFRAME_FAVORITES_SEEDED_KEY, "1");
  } catch {
    // Favorites still work for this session.
  }
}

/**
 * Mounts the Vela WORKSPACE edge to edge.
 *
 * The workspace, not a bare chart: one shared data feed, one topbar/bottombar, one
 * drawing toolbar, and cells whose subscriptions survive symbol/timeframe changes.
 * Provider and engine factories live in `config.ts`.
 *
 * Named workspaces (the topbar switcher) own the persisted document. Vela's own
 * `persist` is off: the active document comes from the store, every debounced
 * `state:changed` writes back to the active entry, and a switch applies the next
 * document in place (charts and subscriptions survive same-layout switches).
 */
export function VelaWorkspaceView(): React.ReactElement {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<VelaWorkspace | null>(null);
  const activeIdRef = useRef<string>("");
  const baselineRef = useRef<Record<string, unknown> | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const decoratedRef = useRef<WeakSet<Vela> | null>(null);
  const decorateAllRef = useRef<(workspace: VelaWorkspace) => void>(() => undefined);
  const [workspace, setWorkspace] = useState<VelaWorkspace | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeId = useLayoutStore((state) => state.chartWorkspaces?.activeId ?? "");

  const saveNow = useCallback((): void => {
    const instance = workspaceRef.current;
    const id = activeIdRef.current;
    if (!instance || !id) return;
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    useLayoutStore
      .getState()
      .saveChartWorkspaceState(id, asStoredDocument(instance.getState()));
  }, []);

  const scheduleSave = useCallback((): void => {
    if (saveTimerRef.current !== null) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      saveNow();
    }, 650);
  }, [saveNow]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let instance: VelaWorkspace | null = null;
    const disposers: Array<() => void> = [];
    const decorated = decoratedRef.current ?? new WeakSet<Vela>();
    decoratedRef.current = decorated;
    activeIdRef.current = useLayoutStore.getState().chartWorkspaces?.activeId ?? "";

    const decorate = (chart: Vela): void => {
      if (decorated.has(chart)) return;
      decorated.add(chart);

      const normalizeTimeframe = (): void => {
        const current = chart.market.timeframe ?? "";
        const next = normalizeChartTimeframe(current);
        if (next !== current) {
          void chart.setMarket({ timeframe: next });
        }
      };

      normalizeTimeframe();
      disposers.push(chart.on("market:changed", normalizeTimeframe));
      disposers.push(
        enableScrollBackHistory(chart, { initialBars: VELA_WORKSPACE_OPTIONS.bars ?? 500 }),
      );
    };

    const decorateAll = (target: VelaWorkspace): void => {
      for (const cell of target.cells()) decorate(cell.chart);
    };
    decorateAllRef.current = decorateAll;

    try {
      instance = new VelaWorkspace(host, { ...VELA_WORKSPACE_OPTIONS, persist: false });
      const created = instance;
      workspaceRef.current = created;
      setWorkspace(created);

      baselineRef.current = asStoredDocument(created.getState());
      const store = useLayoutStore.getState();
      const entry = store.chartWorkspaces?.workspaces.find(
        (candidate) => candidate.id === activeIdRef.current,
      );
      const document = entry?.state ? asDocument(entry.state) : null;
      if (document) created.applyState(document);
      seedDefaultFavorites(created, document === null);

      registerTerminalKeybindings(created);
      applyKeymapOverrides(created);
      decorateAll(created);

      disposers.push(
        created.on("cell:created", ({ id }) => {
          const cell = created.cell(id);
          if (cell) decorate(cell.chart);
        }),
      );
      disposers.push(created.on("state:changed", scheduleSave));

      const onBeforeUnload = (): void => saveNow();
      window.addEventListener("beforeunload", onBeforeUnload);
      disposers.push(() => window.removeEventListener("beforeunload", onBeforeUnload));

      // Dev-only handle for the /charts spike (headless checks, console poking).
      if (import.meta.env.DEV) {
        (window as unknown as { __velaWorkspace?: VelaWorkspace }).__velaWorkspace = created;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }

    return () => {
      saveNow();
      for (const dispose of disposers) dispose();
      workspaceRef.current = null;
      setWorkspace(null);
      instance?.destroy();
      if (saveTimerRef.current !== null) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [saveNow, scheduleSave]);

  // Switch workspaces in place: flush the outgoing document, then apply the
  // incoming one. Same-layout documents apply without rebuilding live charts.
  useEffect(() => {
    const instance = workspaceRef.current;
    if (!instance || !activeId || activeIdRef.current === activeId) return;

    saveNow();
    activeIdRef.current = activeId;

    const store = useLayoutStore.getState();
    const entry = store.chartWorkspaces?.workspaces.find(
      (candidate) => candidate.id === activeId,
    );
    const stored = entry?.state ? asDocument(entry.state) : null;
    const document = stored ?? asDocument(baselineRef.current);
    if (document) {
      instance.applyState(document);
    }
    seedDefaultFavorites(instance, stored === null);
    decorateAllRef.current(instance);
  }, [activeId, saveNow]);

  return (
    <>
      <div className="relative h-full w-full">
        <div ref={hostRef} className="h-full w-full" />
        {error ? (
          <div className="pointer-events-none absolute inset-x-4 top-4 z-10 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 font-mono text-xs text-destructive">
            {error}
          </div>
        ) : null}
      </div>
      <KeyboardShortcutsDialog workspace={workspace} />
    </>
  );
}
