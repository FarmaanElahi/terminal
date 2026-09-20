import type React from "react";
import { Plus } from "lucide-react";
import type { WidgetProps } from "../../../types/layout.js";
import { KitePositionsWidget } from "./kite-positions-widget.js";
import { KiteHoldingsWidget } from "./kite-holdings-widget.js";
import { KiteOrdersWidget } from "./kite-orders-widget.js";
import { useKiteOrderDialog } from "../../../stores/kite-order-dialog-store.js";

export type KiteTradingTab = "positions" | "holdings" | "orders";

interface KiteTradingSettings {
  activeTab?: KiteTradingTab;
  accountId?: string | null;
  refreshSeconds?: number;
}

/**
 * Unified Kite Position / Hold / Order trading widget.
 * Provides a unified trading panel combining Zerodha Kite Positions,
 * Demat Holdings, and Orders & GTT with seamless tab navigation and shared account context.
 */
export function KiteTradingWidget(props: WidgetProps): React.ReactElement {
  const settings = props.settings as KiteTradingSettings;
  const activeTab: KiteTradingTab = settings.activeTab ?? "positions";

  const handleTabChange = (tab: KiteTradingTab) => {
    props.onSettingsChange({ activeTab: tab });
  };

  const mainTabs = (
    <div className="flex rounded border border-border bg-input p-0.5 shrink-0 ml-1">
      <button
        type="button"
        onClick={() => handleTabChange("positions")}
        className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
          activeTab === "positions"
            ? "bg-primary text-primary-foreground"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        Positions
      </button>
      <button
        type="button"
        onClick={() => handleTabChange("holdings")}
        className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
          activeTab === "holdings"
            ? "bg-primary text-primary-foreground"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        Holdings
      </button>
      <button
        type="button"
        onClick={() => handleTabChange("orders")}
        className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
          activeTab === "orders"
            ? "bg-primary text-primary-foreground"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        Orders
      </button>

      <button
        type="button"
        onClick={() => {
          const accId = (props.settings as { accountId?: string })?.accountId;
          useKiteOrderDialog.getState().show({ accountId: accId });
        }}
        className="flex items-center gap-0.5 rounded bg-primary/20 px-1.5 py-0.5 text-[10px] font-semibold text-primary hover:bg-primary hover:text-primary-foreground transition-colors ml-1"
        title="Place new Kite order"
      >
        <Plus className="h-3 w-3" />
        <span>Order</span>
      </button>
    </div>
  );

  if (activeTab === "holdings") {
    return <KiteHoldingsWidget {...props} mainTabsSlot={mainTabs} />;
  }

  if (activeTab === "orders") {
    return <KiteOrdersWidget {...props} mainTabsSlot={mainTabs} />;
  }

  return <KitePositionsWidget {...props} mainTabsSlot={mainTabs} />;
}
