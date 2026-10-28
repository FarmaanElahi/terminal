import { VelaWorkspaceView } from "../../components/charts/VelaWorkspaceView.js";
import { ChartWorkspaceSwitcher } from "../../components/charts/ChartWorkspaceSwitcher.js";
import { AppHeader } from "../../components/layout/AppHeader.js";
import { Toaster } from "../../components/ui/toast.js";

/**
 * `/charts` — the page root. App workspace bar, then the full-bleed Vela
 * workspace. Vela owns the chart toolbar (symbol / timeframe / indicators /
 * layout); the app bar owns the named workspace and account chrome.
 *
 * Everything chart-side lives in `components/charts` (workspace mount,
 * providers, plugins).
 */
export function ChartsPage(): React.ReactElement {
  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
      <AppHeader showKeyboard>
        <ChartWorkspaceSwitcher />
      </AppHeader>
      <div className="relative min-h-0 flex-1">
        <VelaWorkspaceView />
      </div>
      <Toaster />
    </div>
  );
}
