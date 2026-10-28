import { VelaWorkspaceView } from "../../components/charts/VelaWorkspaceView.js";

/**
 * `/charts` — the page root. Full-bleed Vela workspace, outside the dashboard's
 * header and layout engine.
 *
 * The page owns only placement; everything chart-side lives in
 * `components/charts` (workspace mount, providers, plugins).
 */
export function ChartsPage(): React.ReactElement {
  return (
    <div className="h-screen w-screen overflow-hidden bg-background text-foreground">
      <VelaWorkspaceView />
    </div>
  );
}
