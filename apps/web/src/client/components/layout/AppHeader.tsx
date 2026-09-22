import React, { useState } from "react";
import { Settings, Shield, LogOut } from "lucide-react";
import { useFeedStatus } from "../../lib/use-feed-status.js";
import { useSettingsDialogStore } from "../../stores/settings-dialog-store.js";
import { LayoutTabsList } from "../dashboard/layout-tabs-bar.js";
import { SettingsDialog } from "../settings/SettingsDialog.js";
import { useSession, signOut } from "../../lib/auth-client.js";
import { AdminDashboardDialog } from "../admin/AdminDashboardDialog.js";

export function AppHeader(): React.ReactElement {
  const { dotColorClass, tooltip } = useFeedStatus();
  const { data: session } = useSession();
  const [adminOpen, setAdminOpen] = useState(false);

  const user = session?.user as { role?: string; name?: string; email?: string } | undefined;
  const isAdmin = user?.role === "admin";

  const handleSignOut = async () => {
    try {
      await signOut();
      window.location.reload();
    } catch (err) {
      console.warn("Sign out error:", err);
      window.location.reload();
    }
  };

  return (
    <>
      <header className="h-8 shrink-0 flex items-center justify-between px-3 border-b border-border bg-card select-none text-xs gap-3">
        {/* Left Section: Brand & Workspace Tabs */}
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="flex items-center gap-1.5 font-semibold tracking-tight text-foreground shrink-0">
            <span className={`h-1.5 w-1.5 rounded-full ${dotColorClass}`} title={tooltip} />
            <span className="font-sans text-xs">Terminal</span>
          </div>

          <div className="h-3.5 w-px bg-border/60 shrink-0" />

          {/* Multi-layout switcher */}
          <div className="min-w-0 flex-1 overflow-x-auto">
            <LayoutTabsList />
          </div>
        </div>

        {/* Right Section: Admin, Settings, Sign Out */}
        <div className="flex items-center gap-1.5 shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={() => setAdminOpen(true)}
              className="h-6 px-2 flex items-center gap-1 rounded-none bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 border border-amber-500/30 transition-colors cursor-pointer text-[10px] font-mono uppercase font-semibold"
              title="Admin Dashboard (Users, Invites, Settings)"
            >
              <Shield className="h-3 w-3" />
              <span>Admin</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => useSettingsDialogStore.getState().show()}
            className="h-6 w-6 flex items-center justify-center rounded-none text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors cursor-pointer"
            title="Settings (Data, Accounts, Preferences)"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleSignOut}
            className="h-6 w-6 flex items-center justify-center rounded-none text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
            title={`Sign Out (${user?.email || "Current User"})`}
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      <SettingsDialog />
      <AdminDashboardDialog open={adminOpen} onOpenChange={setAdminOpen} />
    </>
  );
}
