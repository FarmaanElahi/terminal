import React, { useState } from "react";
import { NavLink } from "react-router-dom";
import {
  CandlestickChart,
  Cloud,
  CloudOff,
  Keyboard,
  LayoutDashboard,
  Loader2,
  LogOut,
  Settings,
  Shield,
} from "lucide-react";
import { useSettingsDialogStore } from "../../stores/settings-dialog-store.js";
import { useChartUiStore } from "../../stores/chart-ui-store.js";
import { useSyncStore } from "../../stores/sync-store.js";
import { SettingsDialog } from "../settings/SettingsDialog.js";
import { useSession, signOut } from "../../lib/auth-client.js";
import { AdminDashboardDialog } from "../admin/AdminDashboardDialog.js";
import { cn } from "../../lib/utils.js";

interface AppHeaderProps {
  /** Page-specific switcher: dashboard layouts, chart workspaces, … */
  children?: React.ReactNode;
  /** Show the keyboard-shortcuts button (chart routes). */
  showKeyboard?: boolean;
}

function NavItem({
  to,
  icon: Icon,
  label,
  end = false,
}: {
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  end?: boolean;
}): React.ReactElement {
  return (
    <NavLink
      to={to}
      end={end}
      title={label}
      className={({ isActive }) =>
        cn(
          "flex h-7 items-center gap-1.5 rounded-none px-2 text-[11px] font-medium transition-colors",
          isActive
            ? "bg-muted/70 text-foreground"
            : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
        )
      }
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span className="hidden md:inline">{label}</span>
    </NavLink>
  );
}

function SyncIndicator(): React.ReactElement {
  const status = useSyncStore((state) => state.status);
  const label =
    status === "syncing"
      ? "Syncing changes…"
      : status === "error"
        ? "Sync failed — changes are saved locally"
        : status === "offline"
          ? "Offline — changes are saved locally"
          : status === "synced"
            ? "All changes synced"
            : "Local-first storage";

  return (
    <span
      title={label}
      aria-label={label}
      role="status"
      className={cn(
        "flex h-6 w-6 items-center justify-center rounded-[5px]",
        status === "error" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {status === "syncing" ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : status === "offline" || status === "error" ? (
        <CloudOff className="h-3.5 w-3.5" />
      ) : (
        <Cloud className="h-3.5 w-3.5" />
      )}
    </span>
  );
}

export function AppHeader({ children, showKeyboard = false }: AppHeaderProps): React.ReactElement {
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
      <header className="flex h-10 shrink-0 select-none items-center gap-2 border-b border-border/80 bg-card/95 px-2.5 text-xs backdrop-blur-sm">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <NavLink
            to="/"
            end
            className="flex shrink-0 items-center rounded-[5px] px-1.5 py-0.5 transition-colors hover:bg-muted/40"
            title="Terminal home"
          >
            <span className="text-[13px] font-semibold tracking-tight text-foreground">
              Terminal
            </span>
          </NavLink>

          <span className="mx-0.5 h-4 w-px shrink-0 bg-border/70" />

          <nav className="flex shrink-0 items-center gap-0.5">
            <NavItem to="/" icon={LayoutDashboard} label="Dashboard" end />
            <NavItem to="/charts" icon={CandlestickChart} label="Charts" />
          </nav>

          <span className="mx-0.5 h-4 w-px shrink-0 bg-border/70" />

          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto scrollbar-hidden">
            {children}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <SyncIndicator />

          {showKeyboard ? (
            <button
              type="button"
              onClick={() => useChartUiStore.getState().showKeymap()}
              className="flex h-6 w-6 items-center justify-center rounded-none text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
              title="Keyboard shortcuts (Mod+Alt+K)"
              aria-label="Keyboard shortcuts"
            >
              <Keyboard className="h-3.5 w-3.5" />
            </button>
          ) : null}

          {isAdmin && (
            <button
              type="button"
              onClick={() => setAdminOpen(true)}
              className="flex h-6 items-center gap-1 rounded-none border border-amber-500/30 bg-amber-500/10 px-1.5 text-[9px] font-semibold uppercase tracking-wide text-amber-400 transition-colors hover:bg-amber-500/20"
              title="Admin Dashboard (Users, Invites, Settings)"
            >
              <Shield className="h-3 w-3" />
              <span className="hidden lg:inline">Admin</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => useSettingsDialogStore.getState().show()}
            className="flex h-6 w-6 items-center justify-center rounded-none text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
            title="Settings (Data, Accounts, Preferences)"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleSignOut}
            className="flex h-6 w-6 items-center justify-center rounded-none text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
            title={`Sign out (${user?.email || "current user"})`}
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
