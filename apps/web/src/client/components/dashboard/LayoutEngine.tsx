/**
 * LayoutEngine — renders the dashboard pane grid.
 * Mounts native ChartWidget connected to /feed WebSocket.
 */
import { useLayoutStore } from "../../stores/layout-store";
import { ChartWidget } from "../chart/ChartWidget";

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
          return (
            <div
              key={pane.id}
              style={{ flex: 1, background: "var(--background)", overflow: "hidden" }}
            >
              <ChartWidget
                symbol={pane.symbol ?? "NSE:NIFTY"}
                resolution={pane.resolution ?? "15"}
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
