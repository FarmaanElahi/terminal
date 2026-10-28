import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { registerAllWidgets } from "../../lib/register-widgets.js";
import { WidgetPortalProvider } from "../../components/dashboard/widget-portal.js";
import { AppHeader } from "../../components/layout/AppHeader.js";
import { LayoutTabsList } from "../../components/dashboard/layout-tabs-bar.js";
import { LayoutEngine } from "../../components/dashboard/LayoutEngine.js";
import { KiteOrderDialog } from "../../components/widgets/kite/kite-order-dialog.js";
import { Toaster } from "../../components/ui/toast.js";

// Widgets are process-wide registrations; establish them before the dashboard renders.
registerAllWidgets();

/**
 * `/` — the dashboard page root. Owns the widget host shell and layout engine;
 * app-level auth, routing and stores stay in App.tsx.
 */
export function DashboardPage(): React.ReactElement {
  return (
    <DndProvider backend={HTML5Backend}>
      <WidgetPortalProvider>
        <div className="flex flex-col h-screen w-screen overflow-hidden bg-background text-foreground select-none">
          <AppHeader>
            <LayoutTabsList />
          </AppHeader>
          <div className="flex-1 min-h-0 relative">
            <LayoutEngine />
          </div>
          <KiteOrderDialog />
          <Toaster />
        </div>
      </WidgetPortalProvider>
    </DndProvider>
  );
}
