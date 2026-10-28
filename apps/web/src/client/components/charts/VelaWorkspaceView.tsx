import { useEffect, useRef, useState } from "react";
import { VelaWorkspace } from "@luxalgo/vela/workspace";
import type { Vela } from "@luxalgo/vela";
import { VELA_WORKSPACE_OPTIONS } from "./config";
import { enableScrollBackHistory } from "./history-loader";
import { registerChartPlugins } from "./plugins";

registerChartPlugins();

/** Vela canonicalizes calendar timeframes to minutes; the provider expects calendar ids. */
function normalizeChartTimeframe(timeframe: string): string {
  if (timeframe === "1440") return "1D";
  if (timeframe === "10080") return "1W";
  if (timeframe === "43200") return "1M";
  return timeframe;
}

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
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let workspace: VelaWorkspace | null = null;
    const disposers: Array<() => void> = [];
    const decorated = new WeakSet<Vela>();

    try {
      const instance = new VelaWorkspace(host, VELA_WORKSPACE_OPTIONS);
      workspace = instance;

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

      for (const cell of instance.cells()) decorate(cell.chart);
      disposers.push(
        instance.on("cell:created", ({ id }) => {
          const cell = instance.cell(id);
          if (cell) decorate(cell.chart);
        }),
      );

      // Dev-only handle for the /charts spike (headless checks, console poking).
      if (import.meta.env.DEV) {
        (window as unknown as { __velaWorkspace?: VelaWorkspace }).__velaWorkspace = instance;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }

    return () => {
      for (const dispose of disposers) dispose();
      workspace?.destroy();
    };
  }, []);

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
