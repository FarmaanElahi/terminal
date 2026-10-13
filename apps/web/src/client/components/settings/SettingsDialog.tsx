/**
 * SettingsDialog — Common Settings Modal Dialog with two-pane layout.
 * Left sidebar for category navigation; right pane for detailed settings.
 * Zero non-null assertions (!).
 */

import React from "react";
import { Bell, Database, KeyRound, SlidersHorizontal, X } from "lucide-react";
import {
  useSettingsDialogStore,
  type SettingsTab,
} from "../../stores/settings-dialog-store.js";
import { Dialog, DialogContent } from "../ui/dialog.js";
import { KiteAccountsSection } from "./KiteAccountsSection.js";
import { GeneralSection } from "./GeneralSection.js";
import { DataSection } from "./DataSection.js";
import { AlertsSection } from "./AlertsSection.js";

interface NavItem {
  id: SettingsTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: ReadonlyArray<NavItem> = [
  { id: "data",    label: "Data",               icon: Database },
  { id: "trading", label: "Trading & Accounts",  icon: KeyRound },
  { id: "general", label: "General",             icon: SlidersHorizontal },
  { id: "alerts",  label: "Alerts & Audio",      icon: Bell },
];

export function SettingsDialog(): React.ReactElement {
  const open = useSettingsDialogStore((s) => s.open);
  const activeTab = useSettingsDialogStore((s) => s.activeTab);
  const setActiveTab = useSettingsDialogStore((s) => s.setActiveTab);
  const hide = useSettingsDialogStore((s) => s.hide);

  return (
    <Dialog open={open} onOpenChange={(isOpen) => { if (!isOpen) hide(); }}>
      <DialogContent
        showCloseButton={false}
        className="max-w-3xl h-[560px] p-0 overflow-hidden flex flex-col border border-border bg-card shadow-2xl rounded-none"
      >
        {/* Header bar */}
        <div className="flex items-center justify-between border-b border-border px-4 py-2.5 bg-card shrink-0">
          <h2 className="text-xs font-semibold text-foreground tracking-tight">
            Terminal Settings
          </h2>
          <button
            type="button"
            onClick={hide}
            className="rounded-none p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
            aria-label="Close Settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Two-Pane Body */}
        <div className="flex flex-1 min-h-0 overflow-hidden">
          {/* Left Sidebar Navigation */}
          <div className="w-48 shrink-0 border-r border-border bg-muted/20 p-2 flex flex-col gap-1 select-none">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-2.5 w-full rounded-none px-2.5 py-2 text-xs font-medium transition-colors text-left cursor-pointer ${
                    isActive
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* Right Content Area */}
          <div className="flex-1 overflow-y-auto p-5 bg-card/40">
            {activeTab === "data"    && <DataSection />}
            {activeTab === "trading" && <KiteAccountsSection />}
            {activeTab === "general" && <GeneralSection />}
            {activeTab === "alerts"  && <AlertsSection />}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
