/**
 * LayoutEngine — renders the dashboard pane grid.
 * For now: a single chart pane that embeds the TradingView chart iframe.
 */
import { useLayoutStore } from "../../stores/layout-store";

const CHART_BASE_URL =
  import.meta.env.DEV
    ? "https://terminal-market-data.devfarmaan.workers.dev/chart.html"
    : "/chart.html";

export function LayoutEngine() {
  const panes = useLayoutStore((s) => s.panes);

  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        overflow: "hidden",
        gap: "1px",
        background: "var(--border)",
      }}
    >
      {panes.map((pane) => {
        if (pane.type === "chart") {
          const src = `${CHART_BASE_URL}?symbol=${encodeURIComponent(pane.symbol ?? "NSE:NIFTY")}&interval=${pane.resolution ?? "15"}`;
          return (
            <div
              key={pane.id}
              style={{ flex: 1, background: "var(--background)", overflow: "hidden" }}
            >
              <iframe
                src={src}
                style={{ width: "100%", height: "100%", border: "none" }}
                title={`Chart: ${pane.symbol}`}
                allow="fullscreen"
              />
            </div>
          );
        }

        return (
          <div
            key={pane.id}
            style={{
              flex: 1,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "var(--muted-foreground)",
              fontSize: "13px",
            }}
          >
            {pane.type}
          </div>
        );
      })}
    </div>
  );
}
