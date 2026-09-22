/**
 * AdminDashboardDialog — Terminal Administration Dialog.
 * Uses the exact two-pane modal layout, typography, and styling tokens as SettingsDialog.
 * Zero non-null assertions (!).
 */

import React, { useState, useEffect } from "react";
import {
  Shield,
  Users,
  Mail,
  SlidersHorizontal,
  UserCheck,
  UserX,
  Trash2,
  Copy,
  Check,
  Plus,
  Loader2,
  AlertCircle,
  Fingerprint,
  Search,
  KeyRound,
  Lock,
  X,
} from "lucide-react";
import { Dialog, DialogContent } from "../ui/dialog.js";
import { Button } from "../ui/button.js";
import { Input } from "../ui/input.js";

interface UserItem {
  id: string;
  name: string;
  email: string;
  role: string;
  banned: boolean;
  passkeysCount: number;
  createdAt: string;
}

interface InvitationItem {
  id: string;
  email: string | null;
  token: string;
  role: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

interface AdminDashboardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type AdminTab = "users" | "invites" | "settings";

interface NavItem {
  id: AdminTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  count?: number;
}

export function AdminDashboardDialog({
  open,
  onOpenChange,
}: AdminDashboardDialogProps): React.ReactElement {
  const [activeTab, setActiveTab] = useState<AdminTab>("users");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Users state
  const [users, setUsers] = useState<UserItem[]>([]);
  const [userQuery, setUserQuery] = useState("");

  // Invitations state
  const [invitations, setInvitations] = useState<InvitationItem[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("user");
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  // Settings state
  const [allowPublicRegistration, setAllowPublicRegistration] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Fetch data when opened
  useEffect(() => {
    if (open) {
      void loadUsers();
      void loadInvitations();
      void loadSettings();
    }
  }, [open]);

  const loadUsers = async () => {
    try {
      const res = await fetch("/api/admin/users");
      if (res.ok) {
        const data = (await res.json()) as { users: UserItem[] };
        setUsers(data.users || []);
      }
    } catch (err: any) {
      console.warn("Failed to load users:", err);
    }
  };

  const loadInvitations = async () => {
    try {
      const res = await fetch("/api/admin/invitations");
      if (res.ok) {
        const data = (await res.json()) as { invitations: InvitationItem[] };
        setInvitations(data.invitations || []);
      }
    } catch (err: any) {
      console.warn("Failed to load invitations:", err);
    }
  };

  const loadSettings = async () => {
    try {
      const res = await fetch("/api/admin/settings");
      if (res.ok) {
        const data = (await res.json()) as { allowPublicRegistration: boolean };
        setAllowPublicRegistration(data.allowPublicRegistration);
      }
    } catch (err: any) {
      console.warn("Failed to load settings:", err);
    }
  };

  const handleToggleRole = async (userId: string, currentRole: string) => {
    const nextRole = currentRole === "admin" ? "user" : "admin";
    try {
      const res = await fetch(`/api/admin/users/${userId}/role`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: nextRole }),
      });
      if (res.ok) {
        setUsers((prev) =>
          prev.map((u) => (u.id === userId ? { ...u, role: nextRole } : u)),
        );
      } else {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setError(errData.error || "Failed to update role");
      }
    } catch (err: any) {
      setError(err?.message || "Failed to update role");
    }
  };

  const handleToggleBan = async (userId: string, currentBanned: boolean) => {
    const nextBanned = !currentBanned;
    try {
      const res = await fetch(`/api/admin/users/${userId}/ban`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          banned: nextBanned,
          banReason: nextBanned ? "Suspended by administrator" : undefined,
        }),
      });
      if (res.ok) {
        setUsers((prev) =>
          prev.map((u) => (u.id === userId ? { ...u, banned: nextBanned } : u)),
        );
      } else {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setError(errData.error || "Failed to update user status");
      }
    } catch (err: any) {
      setError(err?.message || "Failed to update user status");
    }
  };

  const handleDeleteUser = async (userId: string) => {
    if (!window.confirm("Are you sure you want to delete this account? All associated passkeys and sessions will be revoked.")) {
      return;
    }
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setUsers((prev) => prev.filter((u) => u.id !== userId));
      } else {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setError(errData.error || "Failed to delete user");
      }
    } catch (err: any) {
      setError(err?.message || "Failed to delete user");
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: inviteEmail.trim() || undefined,
          role: inviteRole,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { invitation: InvitationItem };
        setInvitations((prev) => [data.invitation, ...prev]);
        setInviteEmail("");
        handleCopyInviteLink(data.invitation.token);
      } else {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setError(errData.error || "Failed to create invitation");
      }
    } catch (err: any) {
      setError(err?.message || "Failed to create invitation");
    } finally {
      setLoading(false);
    }
  };

  const handleCopyInviteLink = (token: string) => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const inviteUrl = `${origin}/?invite=${token}`;
    navigator.clipboard.writeText(inviteUrl).then(() => {
      setCopiedToken(token);
      setTimeout(() => setCopiedToken(null), 2500);
    });
  };

  const handleRevokeInvite = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/invitations/${id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setInvitations((prev) => prev.filter((i) => i.id !== id));
      }
    } catch (err: any) {
      console.warn("Failed to revoke invitation:", err);
    }
  };

  const handleTogglePublicRegistration = async (val: boolean) => {
    setSavingSettings(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allowPublicRegistration: val }),
      });
      if (res.ok) {
        setAllowPublicRegistration(val);
      }
    } catch (err: any) {
      console.warn("Failed to save settings:", err);
    } finally {
      setSavingSettings(false);
    }
  };

  const activeInvitesCount = invitations.filter((i) => !i.usedAt && new Date(i.expiresAt) > new Date()).length;

  const NAV_ITEMS: ReadonlyArray<NavItem> = [
    { id: "users", label: "Traders & Devices", icon: Users, count: users.length },
    { id: "invites", label: "Invitations", icon: Mail, count: activeInvitesCount },
    { id: "settings", label: "Access Policies", icon: SlidersHorizontal },
  ];

  const filteredUsers = userQuery.trim()
    ? users.filter(
        (u) =>
          u.name.toLowerCase().includes(userQuery.toLowerCase()) ||
          u.email.toLowerCase().includes(userQuery.toLowerCase()),
      )
    : users;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="max-w-3xl h-[560px] p-0 overflow-hidden flex flex-col border border-border bg-card shadow-2xl rounded-none"
      >
        {/* Header bar */}
        <div className="flex items-center justify-between border-b border-border px-4 py-2.5 bg-card shrink-0 select-none">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-amber-400" />
            <h2 className="text-xs font-semibold text-foreground tracking-tight">
              Terminal Administration
            </h2>
            <span className="text-[10px] font-mono text-amber-400 bg-amber-500/10 border border-amber-500/25 px-1.5 py-0.2 rounded-none uppercase font-semibold">
              Root Admin
            </span>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-none p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
            aria-label="Close Administration"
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
                  onClick={() => {
                    setError(null);
                    setActiveTab(item.id);
                  }}
                  className={`flex items-center justify-between w-full rounded-none px-2.5 py-2 text-xs font-medium transition-colors text-left cursor-pointer ${
                    isActive
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </div>
                  {item.count !== undefined && item.count > 0 && (
                    <span
                      className={`px-1.5 py-0.2 text-[9px] font-mono rounded-none font-semibold ${
                        isActive
                          ? "bg-primary-foreground/20 text-primary-foreground"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Right Content Area */}
          <div className="flex-1 overflow-y-auto p-5 bg-card/40 flex flex-col gap-4">
            {error && (
              <div className="flex items-start gap-2 rounded-none border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-400 leading-snug">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span className="flex-1">{error}</span>
              </div>
            )}

            {/* ─── TAB 1: USERS ────────────────────────────────────── */}
            {activeTab === "users" && (
              <div className="flex flex-col gap-4">
                <div className="border-b border-border pb-3">
                  <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                    <Users className="h-4 w-4 text-primary" />
                    Registered Traders & Devices
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Manage trader identities, role assignments, and access suspensions.
                  </p>
                </div>

                {/* Filter Search */}
                <div className="relative">
                  <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    type="text"
                    placeholder="Search by name or email address..."
                    value={userQuery}
                    onChange={(e) => setUserQuery(e.target.value)}
                    className="pl-8 h-7 text-xs bg-input border-border font-sans rounded-none"
                  />
                </div>

                {/* Users List */}
                <div className="rounded-none border border-border bg-card/60 divide-y divide-border/40 overflow-hidden">
                  {filteredUsers.length === 0 ? (
                    <div className="p-4 text-center text-xs text-muted-foreground font-mono">
                      No matching traders found.
                    </div>
                  ) : (
                    filteredUsers.map((u) => (
                      <div
                        key={u.id}
                        className="flex items-center justify-between p-2.5 hover:bg-muted/20 transition-colors text-xs"
                      >
                        <div className="flex flex-col gap-0.5 min-w-0 flex-1 pr-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-foreground truncate">{u.name}</span>
                            <span
                              className={`px-1.5 py-0.2 text-[9px] font-mono rounded-none uppercase tracking-wider font-semibold ${
                                u.role === "admin"
                                  ? "bg-amber-500/15 text-amber-400 border border-amber-500/30"
                                  : "bg-muted text-muted-foreground border border-border/40"
                              }`}
                            >
                              {u.role}
                            </span>
                            <span className="flex items-center gap-1 px-1.5 py-0.2 text-[9px] font-mono rounded-none bg-primary/10 text-primary border border-primary/20">
                              <Fingerprint className="h-2.5 w-2.5" />
                              <span>{u.passkeysCount || 1} passkey</span>
                            </span>
                            {u.banned && (
                              <span className="px-1.5 py-0.2 text-[9px] font-mono rounded-none bg-rose-500/20 text-rose-400 border border-rose-500/30 uppercase font-semibold">
                                Suspended
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-muted-foreground font-mono truncate">{u.email}</span>
                        </div>

                        {/* Actions */}
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Button
                            variant="outline"
                            size="sm"
                            title={u.role === "admin" ? "Demote to User" : "Promote to Admin"}
                            onClick={() => handleToggleRole(u.id, u.role)}
                            className="h-6 px-2 text-[10px] font-mono gap-1 cursor-pointer rounded-none"
                          >
                            <Shield className="h-3 w-3" />
                            <span>{u.role === "admin" ? "Demote" : "Promote"}</span>
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            title={u.banned ? "Unban trader" : "Suspend trader access"}
                            onClick={() => handleToggleBan(u.id, u.banned)}
                            className={`h-6 px-2 text-[10px] font-mono gap-1 cursor-pointer rounded-none ${
                              u.banned ? "text-emerald-400 border-emerald-500/30" : "text-amber-400 border-amber-500/30"
                            }`}
                          >
                            {u.banned ? <UserCheck className="h-3 w-3" /> : <UserX className="h-3 w-3" />}
                            <span>{u.banned ? "Unban" : "Suspend"}</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Delete user account"
                            onClick={() => handleDeleteUser(u.id)}
                            className="h-6 w-6 text-muted-foreground hover:text-rose-400 cursor-pointer rounded-none"
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* ─── TAB 2: INVITATIONS ──────────────────────────────── */}
            {activeTab === "invites" && (
              <div className="flex flex-col gap-4">
                <div className="border-b border-border pb-3">
                  <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                    <Mail className="h-4 w-4 text-primary" />
                    Single-Use Registration Invitations
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Generate single-use invite tokens to allow traders to register.
                  </p>
                </div>

                {/* Generator Form Card */}
                <form
                  onSubmit={handleCreateInvite}
                  className="rounded-none border border-border bg-card/60 p-3.5 flex flex-col gap-3"
                >
                  <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <Plus className="h-3.5 w-3.5 text-primary" />
                    Create New Invitation
                  </h4>

                  <div className="flex items-center gap-2">
                    <Input
                      type="email"
                      placeholder="Restrict to email (optional, e.g. trader@company.com)"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      className="flex-1 h-7 text-xs bg-input border-border rounded-none"
                    />

                    <select
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value)}
                      className="h-7 rounded-none border border-border bg-input px-2 text-xs text-foreground focus:outline-none cursor-pointer"
                    >
                      <option value="user">Trader (User)</option>
                      <option value="admin">Administrator</option>
                    </select>

                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      disabled={loading}
                      className="h-7 px-3 text-xs gap-1.5 cursor-pointer rounded-none"
                    >
                      {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
                      Generate Link
                    </Button>
                  </div>
                </form>

                {/* Invitations Table */}
                <div className="rounded-none border border-border bg-card/60 divide-y divide-border/40 overflow-hidden">
                  {invitations.length === 0 ? (
                    <div className="p-4 text-center text-xs text-muted-foreground font-mono">
                      No active invitations issued. Generate an invite link above to onboard new traders.
                    </div>
                  ) : (
                    invitations.map((inv) => {
                      const isUsed = !!inv.usedAt;
                      const isExpired = new Date(inv.expiresAt) < new Date();
                      return (
                        <div
                          key={inv.id}
                          className="flex items-center justify-between p-2.5 hover:bg-muted/20 transition-colors text-xs"
                        >
                          <div className="flex flex-col gap-0.5 min-w-0 flex-1 pr-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-[11px] text-foreground font-semibold">
                                {inv.email || "Open To Any Email"}
                              </span>
                              <span className="px-1.5 py-0.2 text-[9px] font-mono uppercase bg-muted text-muted-foreground border border-border/40 rounded-none">
                                {inv.role}
                              </span>
                              {isUsed ? (
                                <span className="px-1.5 py-0.2 text-[9px] font-mono uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 rounded-none">
                                  Claimed
                                </span>
                              ) : isExpired ? (
                                <span className="px-1.5 py-0.2 text-[9px] font-mono uppercase bg-muted text-muted-foreground rounded-none">
                                  Expired
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.2 text-[9px] font-mono uppercase bg-primary/10 text-primary border border-primary/20 rounded-none">
                                  Active
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-muted-foreground/70 font-mono">
                              Expires: {new Date(inv.expiresAt).toLocaleDateString()} · Token: {inv.token.slice(0, 8)}...
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {!isUsed && !isExpired && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleCopyInviteLink(inv.token)}
                                className="h-6 px-2 text-[10px] font-mono gap-1 cursor-pointer rounded-none"
                              >
                                {copiedToken === inv.token ? (
                                  <>
                                    <Check className="h-3 w-3 text-emerald-400" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" />
                                    <span>Copy URL</span>
                                  </>
                                )}
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleRevokeInvite(inv.id)}
                              className="h-6 w-6 text-muted-foreground hover:text-rose-400 cursor-pointer rounded-none"
                              title="Revoke invitation"
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* ─── TAB 3: ACCESS POLICIES ──────────────────────────── */}
            {activeTab === "settings" && (
              <div className="flex flex-col gap-4">
                <div className="border-b border-border pb-3">
                  <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                    <SlidersHorizontal className="h-4 w-4 text-primary" />
                    Security & Registration Policies
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Configure global authentication gating, registration policy, and hardware security enforcement.
                  </p>
                </div>

                <div className="flex flex-col gap-3">
                  {/* Policy 1: Public Registration */}
                  <div className="rounded-none border border-border bg-card/60 p-3.5 flex items-center justify-between gap-4">
                    <div className="flex flex-col gap-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-foreground">Public Self-Registration</span>
                        <span
                          className={`px-1.5 py-0.2 text-[9px] font-mono uppercase font-semibold rounded-none ${
                            allowPublicRegistration
                              ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                              : "bg-muted text-muted-foreground border border-border/40"
                          }`}
                        >
                          {allowPublicRegistration ? "Open" : "Invite-Only"}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        When disabled, new traders must present a valid invitation token to register a passkey.
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={savingSettings}
                      onClick={() => handleTogglePublicRegistration(!allowPublicRegistration)}
                      className={`flex items-center gap-1.5 rounded-none px-3 py-1.5 text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50 shrink-0 ${
                        allowPublicRegistration
                          ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25"
                          : "border-border bg-muted/40 text-muted-foreground hover:text-foreground hover:bg-muted"
                      }`}
                    >
                      {savingSettings ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Lock className="h-3.5 w-3.5" />
                      )}
                      <span>{allowPublicRegistration ? "Disable Public Access" : "Enable Public Access"}</span>
                    </button>
                  </div>

                  {/* Policy 2: Passkey Policy Info Card */}
                  <div className="rounded-none border border-border bg-card/60 p-3.5 flex flex-col gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                      <KeyRound className="h-3.5 w-3.5 text-primary" />
                      <span>Passkey Authentication Policy</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      Terminal enforces passwordless passkey authentication. Passwords, email OTPs, and third-party SSO are disabled. Private keys never leave trader devices.
                    </p>
                    <div className="grid grid-cols-2 gap-2 mt-1">
                      <div className="p-2 rounded-none bg-muted/30 border border-border/30 flex flex-col gap-0.5">
                        <span className="text-[10px] font-mono text-muted-foreground uppercase">Authentication</span>
                        <span className="text-xs font-mono text-foreground font-semibold">Passkey (Passwordless)</span>
                      </div>
                      <div className="p-2 rounded-none bg-muted/30 border border-border/30 flex flex-col gap-0.5">
                        <span className="text-[10px] font-mono text-muted-foreground uppercase">Session State</span>
                        <span className="text-xs font-mono text-foreground font-semibold">Edge Cached (Active)</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
