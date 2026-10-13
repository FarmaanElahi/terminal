import { Plus } from "lucide-react";
import type React from "react";
import { useState } from "react";
import type { Alert } from "../../../../server/alerts/types";
import type { WidgetProps } from "../../../types/layout";
import { useAlertLogsStore } from "../../../stores/alert-logs-store";
import { useAlertsStore } from "../../../stores/alerts-store";
import { useAlertDialog } from "../../../stores/alert-dialog-store.js";
import { Button } from "../../ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../ui/tabs";
import { AlertListTab } from "./alert-list-tab";
import { AlertLogsTab } from "./alert-logs-tab";

export function AlertsWidget(props: WidgetProps): React.ReactElement {
  const unread = useAlertLogsStore((s) => s.unreadCount);
  const status = useAlertsStore((s) => s.status);
  const openCreateDialog = useAlertDialog((s) => s.openCreate);
  const openEditDialog = useAlertDialog((s) => s.openEdit);
  const initialTab = (props.settings as { defaultTab?: string })?.defaultTab === "logs" ? "logs" : "alerts";
  const [tab, setTab] = useState(initialTab);

  return (
    <div className="flex h-full w-full flex-col bg-background text-foreground">
      <Tabs
        value={tab}
        onValueChange={(v) => {
          setTab(v);
          if (v === "logs") useAlertLogsStore.getState().markAllRead();
        }}
        className="flex h-full min-h-0 flex-col gap-0"
      >
        <div className="flex items-center gap-2 border-b border-border px-2 py-1.5">
          <TabsList>
            <TabsTrigger value="alerts">Alerts</TabsTrigger>
            <TabsTrigger value="logs">
              Logs
              {unread > 0 ? (
                <span className="ml-1.5 rounded-full bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground">
                  {unread > 99 ? "99+" : unread}
                </span>
              ) : null}
            </TabsTrigger>
          </TabsList>
          <span
            title={`Live connection: ${status}`}
            className={`h-1.5 w-1.5 rounded-full ${
              status === "open" ? "bg-success" : status === "connecting" ? "bg-warning" : "bg-destructive"
            }`}
          />
          <Button size="sm" className="ml-auto" onClick={() => openCreateDialog()}>
            <Plus className="h-3.5 w-3.5" /> Create alert
          </Button>
        </div>
        <TabsContent value="alerts" className="min-h-0 flex-1">
          <AlertListTab onEdit={openEditDialog} />
        </TabsContent>
        <TabsContent value="logs" className="min-h-0 flex-1">
          <AlertLogsTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
