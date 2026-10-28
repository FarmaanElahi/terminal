import { useEffect, useRef, useState } from "react";
import { VelaWorkspace } from "@luxalgo/vela/workspace";
import type { Vela } from "@luxalgo/vela";
import { VELA_WORKSPACE_OPTIONS, velaTheme } from "./config";
import { useLayoutStore } from "../../stores/layout-store";
import { enableScrollBackHistory } from "./history-loader";
import { registerChartPlugins } from "./plugins";

registerChartPlugins();

/**
 * Mounts the Vela WORKSPACE edge to edge.
 *
 * The workspace, not a bare chart: one shared data feed, one topbar/bottombar, one
 * drawing toolbar, and cells whose subscriptions survive symbol/timeframe changes.
 * Provider and engine factories live in `config.ts`.
 *
 * Each cell also gets scroll-back history: Vela loads a fixed depth, and panning to
 * the oldest bar extends it through a depth-only `setMarket`.
 */
export function VelaWorkspaceView(): React.ReactElement {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const workspaceRef = useRef<VelaWorkspace | null>(null);
  const appTheme = useLayoutStore((state) => state.theme);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let workspace: VelaWorkspace | null = null;
    let disposed = false;
    const disposers: Array<() => void> = [];
    const decorated = new WeakSet<Vela>();

    try {
      const instance = new VelaWorkspace(host, {
        ...VELA_WORKSPACE_OPTIONS,
        theme: velaTheme(useLayoutStore.getState().theme),
      });
      workspace = instance;
      workspaceRef.current = instance;

      const decorate = (chart: Vela): void => {
        if (decorated.has(chart)) return;
        decorated.add(chart);

        disposers.push(
          enableScrollBackHistory(chart, { initialBars: VELA_WORKSPACE_OPTIONS.bars ?? 500 }),
        );
      };

      for (const cell of instance.cells()) decorate(cell.chart);
      disposers.push(
        instance.on("cell:created", ({ id }) => {
          const cell = instance.cell(id);
          if (cell) decorate(cell.chart);
        }),
      );

      // Canvas text does not reflow when a webfont finishes loading. Load the
      // weights the chart uses, then repaint so indicator drawings pick up Inter.
      void (async () => {
        try {
          await Promise.all([
            document.fonts.load('12px "Inter"'),
            document.fonts.load('600 12px "Inter"'),
            document.fonts.load('bold 12px "Inter"'),
          ]);
        } catch {
          // Fall through to a repaint; the chart keeps its fallback stack.
        }
        if (disposed) return;
        for (const cell of instance.cells()) cell.chart.resize();
      })();

      // Dev-only handle for the /charts spike (headless checks, console poking).
      if (import.meta.env.DEV) {
        (window as unknown as { __velaWorkspace?: VelaWorkspace }).__velaWorkspace = instance;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }

    return () => {
      disposed = true;
      for (const dispose of disposers) dispose();
      workspaceRef.current = null;
      workspace?.destroy();
    };
  }, []);

  useEffect(() => {
    workspaceRef.current?.setTheme(velaTheme(appTheme));
  }, [appTheme]);

  return (
    <div className="relative h-full w-full">
      <div ref={hostRef} className="h-full w-full" />
      {error ? (
        <div className="pointer-events-none absolute inset-x-4 top-4 z-10 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 font-mono text-xs text-destructive">
          {error}
        </div>
      ) : null}
    </div>
  );
}
