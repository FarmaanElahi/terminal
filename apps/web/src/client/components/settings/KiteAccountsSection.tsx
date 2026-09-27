/**
 * KiteAccountsSection — Kite Account Management inside the Common Settings Dialog.
 * Manages accounts in localStorage, OAuth login token exchange, default selection, and status.
 * Zero non-null assertions (!).
 */

import React, { useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  LogIn,
  Pencil,
  Plus,
  ShieldCheck,
  Star,
  Trash2,
  User,
} from "lucide-react";
import { isTokenStale, type KiteAccount } from "../../lib/kite/kite-accounts.js";
import { kiteClient } from "../../lib/kite/kite-client.js";
import { startKiteLogin } from "../../lib/kite/kite-oauth.js";
import { useKiteStore } from "../../stores/kite-store.js";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog.js";

export function KiteAccountsSection(): React.ReactElement {
  const accounts = useKiteStore((s) => s.accounts);
  const defaultAccountId = useKiteStore((s) => s.defaultAccountId);
  const setDefaultAccountId = useKiteStore((s) => s.setDefaultAccountId);
  const addAccount = useKiteStore((s) => s.addAccount);
  const updateAccount = useKiteStore((s) => s.updateAccount);
  const removeAccount = useKiteStore((s) => s.removeAccount);

  // Edit / Add modal state
  const [editingAccount, setEditingAccount] = useState<KiteAccount | null>(null);
  const [isAdding, setIsAdding] = useState(false);

  // Login modal state
  const [loginTargetAccount, setLoginTargetAccount] = useState<KiteAccount | null>(null);

  const handleOpenAdd = () => {
    setIsAdding(true);
    setEditingAccount(null);
  };

  const handleOpenEdit = (acc: KiteAccount) => {
    setEditingAccount(acc);
    setIsAdding(false);
  };

  const handleDelete = (id: string, label: string) => {
    if (window.confirm(`Are you sure you want to remove account "${label}"?`)) {
      removeAccount(id);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-border pb-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground">Kite Accounts</h3>
          <p className="text-xs text-muted-foreground">
            Configure Zerodha Kite Connect credentials for order execution and portfolio tracking.
          </p>
        </div>
        <button
          type="button"
          onClick={handleOpenAdd}
          className="flex items-center gap-1.5 rounded-sm bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Account
        </button>
      </div>

      {/* Account List */}
      {accounts.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-border py-10 px-4 text-center">
          <KeyRound className="h-8 w-8 text-muted-foreground/60 mb-2" />
          <h4 className="text-xs font-semibold text-foreground">No Kite accounts configured</h4>
          <p className="text-[11px] text-muted-foreground max-w-sm mt-1 mb-4">
            Add your Zerodha Kite Connect API key and secret to view real-time holdings, positions, and execute trades.
          </p>
          <button
            type="button"
            onClick={handleOpenAdd}
            className="flex items-center gap-1.5 rounded-sm bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            Add First Account
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {accounts.map((acc) => {
            const isDefault = acc.id === defaultAccountId;
            const hasSession = Boolean(acc.lastVerifiedAt || acc.loginTime || acc.accessToken);
            const isStale = isTokenStale(acc);
            const isConnected = hasSession && !isStale && !acc.expired;

            return (
              <div
                key={acc.id}
                className="flex items-center justify-between gap-3 rounded-md border border-border bg-card/60 p-3 hover:border-border/80 transition-colors"
              >
                {/* Left info */}
                <div className="flex items-start gap-3 min-w-0">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-muted/60 text-muted-foreground mt-0.5">
                    <User className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-foreground truncate">
                        {acc.label}
                      </span>
                      {isDefault && (
                        <span className="flex items-center gap-0.5 rounded bg-primary/10 px-1.5 py-0.2 text-[10px] font-medium text-primary">
                          <Star className="h-2.5 w-2.5 fill-current" />
                          Default
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-0.5 text-[11px] text-muted-foreground">
                      {acc.userId || acc.brokerUserId ? (
                        <span>ID: <strong className="text-foreground">{acc.userId || acc.brokerUserId}</strong></span>
                      ) : null}
                      {acc.userName || acc.brokerUserName ? <span>({acc.userName || acc.brokerUserName})</span> : null}
                      <span className="opacity-40">•</span>
                      <span>Key: {acc.maskedApiKey || (acc.apiKey ? `${acc.apiKey.slice(0, 4)}••••${acc.apiKey.slice(-4)}` : "Encrypted")}</span>
                    </div>

                    {/* Status badge */}
                    <div className="mt-1.5 flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-400">
                        <ShieldCheck className="h-3 w-3" />
                        AES-256-GCM Vault
                      </span>
                      {isConnected ? (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-500">
                          <CheckCircle2 className="h-3 w-3" />
                          Connected
                          {acc.loginTime ? ` (since ${acc.loginTime.slice(11, 16)})` : ""}
                        </span>
                      ) : acc.expired || (hasSession && isStale) ? (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-500">
                          <AlertTriangle className="h-3 w-3" />
                          Token Expired (Daily 06:00 IST)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                          <KeyRound className="h-3 w-3" />
                          Needs Login
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right actions */}
                <div className="flex items-center gap-1.5 shrink-0">
                  {/* Login button if not connected */}
                  {!isConnected ? (
                    <button
                      type="button"
                      onClick={() => setLoginTargetAccount(acc)}
                      className="flex items-center gap-1 rounded-sm bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
                    >
                      <LogIn className="h-3 w-3" />
                      {hasSession ? "Re-login" : "Log In"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setLoginTargetAccount(acc)}
                      className="flex items-center gap-1 rounded-sm border border-border bg-input px-2 py-1 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                      title="Refresh session or replace token"
                    >
                      <ShieldCheck className="h-3 w-3 text-emerald-500" />
                      Session
                    </button>
                  )}

                  {/* Make Default */}
                  {!isDefault && (
                    <button
                      type="button"
                      onClick={() => setDefaultAccountId(acc.id)}
                      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                      title="Set as default account"
                    >
                      <Star className="h-3.5 w-3.5" />
                    </button>
                  )}

                  {/* Edit */}
                  <button
                    type="button"
                    onClick={() => handleOpenEdit(acc)}
                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                    title="Edit account credentials"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>

                  {/* Delete */}
                  <button
                    type="button"
                    onClick={() => handleDelete(acc.id, acc.label)}
                    className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors"
                    title="Remove account"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Account Form Modal (Add / Edit) */}
      {(isAdding || editingAccount) && (
        <AccountFormModal
          account={editingAccount}
          onClose={() => {
            setIsAdding(false);
            setEditingAccount(null);
          }}
          onSave={async (data) => {
            try {
              if (editingAccount) {
                await useKiteStore.getState().updateAccountCloud(editingAccount.id, {
                  label: data.label,
                  apiKey: data.apiKey,
                  apiSecret: data.apiSecret,
                });
              } else {
                await useKiteStore.getState().createAccountCloud({
                  label: data.label,
                  apiKey: data.apiKey,
                  apiSecret: data.apiSecret,
                  broker: "kite",
                  isDefault: accounts.length === 0,
                });
              }
              setIsAdding(false);
              setEditingAccount(null);
            } catch (err) {
              alert(err instanceof Error ? err.message : "Failed to save account");
            }
          }}
        />
      )}

      {/* Login Flow Modal */}
      {loginTargetAccount && (
        <LoginFlowModal
          account={loginTargetAccount}
          onClose={() => setLoginTargetAccount(null)}
          onSuccess={(patch) => {
            updateAccount(loginTargetAccount.id, patch);
            setLoginTargetAccount(null);
          }}
        />
      )}
    </div>
  );
}

// ─── Add / Edit Account Form Modal ──────────────────────────────────────────

interface AccountFormProps {
  account: KiteAccount | null;
  onClose: () => void;
  onSave: (data: { label: string; apiKey: string; apiSecret: string; accessToken?: string }) => void;
}

function AccountFormModal({ account, onClose, onSave }: AccountFormProps): React.ReactElement {
  const [label, setLabel] = useState(account?.label ?? "");
  const [apiKey, setApiKey] = useState(account?.apiKey ?? "");
  const [apiSecret, setApiSecret] = useState(account?.apiSecret ?? "");
  const [accessToken, setAccessToken] = useState(account?.accessToken ?? "");
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) {
      setError("Please provide an account label.");
      return;
    }
    if (!apiKey.trim()) {
      setError("Please provide the Kite API key.");
      return;
    }
    if (!apiSecret.trim()) {
      setError("Please provide the Kite API secret.");
      return;
    }

    onSave({
      label: label.trim(),
      apiKey: apiKey.trim(),
      apiSecret: apiSecret.trim(),
      ...(accessToken.trim() ? { accessToken: accessToken.trim() } : {}),
    });
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{account ? "Edit Kite Account" : "Add Kite Account"}</DialogTitle>
        </DialogHeader>

        <div className="flex items-center gap-2 rounded bg-sky-500/10 border border-sky-500/20 p-2.5 text-sky-400 text-[11px] leading-relaxed">
          <ShieldCheck className="h-4 w-4 shrink-0 text-sky-400" />
          <span>Your API key and secret are encrypted at rest with hardware-grade AES-256-GCM. Plaintext secrets are never stored in your browser's persistent storage.</span>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3 text-xs pt-1">
          {error && (
            <div className="rounded bg-destructive/10 p-2 text-destructive text-[11px]">
              {error}
            </div>
          )}

          <div className="flex flex-col gap-1">
            <label className="font-medium text-foreground">Account Name / Label</label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Personal Zerodha"
              className="rounded-sm border border-border bg-input px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="font-medium text-foreground">API Key</label>
            <input
              type="text"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="From developer.zerodha.com"
              className="rounded-sm border border-border bg-input px-2.5 py-1.5 text-xs text-foreground font-mono focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="font-medium text-foreground">API Secret</label>
            <input
              type="password"
              value={apiSecret}
              onChange={(e) => setApiSecret(e.target.value)}
              placeholder="From developer.zerodha.com"
              className="rounded-sm border border-border bg-input px-2.5 py-1.5 text-xs text-foreground font-mono focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="font-medium text-foreground flex items-center justify-between">
              <span>Access Token (Optional)</span>
              <span className="text-[10px] text-muted-foreground">If already generated today</span>
            </label>
            <input
              type="password"
              value={accessToken}
              onChange={(e) => setAccessToken(e.target.value)}
              placeholder="Leave empty if logging in via Kite Connect"
              className="rounded-sm border border-border bg-input px-2.5 py-1.5 text-xs text-foreground font-mono focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border mt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-sm px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-sm bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              {account ? "Save Changes" : "Add Account"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── Login Flow Modal ───────────────────────────────────────────────────────

interface LoginModalProps {
  account: KiteAccount;
  onClose: () => void;
  onSuccess: (patch: Partial<KiteAccount>) => void;
}

function LoginFlowModal({ account, onClose, onSuccess }: LoginModalProps): React.ReactElement {
  const [requestToken, setRequestToken] = useState("");
  const [directAccessToken, setDirectAccessToken] = useState("");
  const [mode, setMode] = useState<"seamless" | "manual" | "direct">("seamless");
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSeamlessLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await startKiteLogin(account);
      if (res.ok) {
        setSuccess(true);
        await useKiteStore.getState().fetchAccounts();
        setTimeout(() => {
          onSuccess(res.data ? {
            userId: res.data.user_id,
            userName: res.data.user_name,
            loginTime: res.data.login_time,
            lastVerifiedAt: Date.now(),
            expired: false,
          } : {});
        }, 1000);
      } else {
        setError(res.error ?? "Login failed. You can also paste your request_token manually below.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication error");
    } finally {
      setLoading(false);
    }
  };

  // Start automated login on modal mount if in seamless mode
  React.useEffect(() => {
    void handleSeamlessLogin();
  }, []);

  const handleManualExchange = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === "manual") {
      if (!requestToken.trim()) {
        setError("Please enter the request_token from the redirected URL.");
        return;
      }
      setLoading(true);
      try {
        const res = await kiteClient.exchangeSessionToken(
          account.id,
          requestToken.trim(),
        );

        if (!res.ok || !res.data) {
          setError(res.error ?? "Failed to exchange request_token with Kite");
          return;
        }

        await useKiteStore.getState().fetchAccounts();
        onSuccess({
          userId: res.data.user_id,
          userName: res.data.user_name,
          loginTime: res.data.login_time,
          lastVerifiedAt: Date.now(),
          expired: false,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Token exchange failed");
      } finally {
        setLoading(false);
      }
    } else if (mode === "direct") {
      if (!directAccessToken.trim()) {
        setError("Please enter a valid Kite access_token.");
        return;
      }
      onSuccess({
        accessToken: directAccessToken.trim(),
        lastVerifiedAt: Date.now(),
        expired: false,
      });
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Log in to Kite — {account.label}</DialogTitle>
        </DialogHeader>

        {/* Mode selector tabs */}
        <div className="flex border-b border-border text-xs mb-2">
          <button
            type="button"
            onClick={() => { setMode("seamless"); setError(null); }}
            className={`pb-2 px-3 font-medium border-b-2 transition-colors ${
              mode === "seamless"
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            One-Click Login
          </button>
          <button
            type="button"
            onClick={() => { setMode("manual"); setError(null); }}
            className={`pb-2 px-3 font-medium border-b-2 transition-colors ${
              mode === "manual"
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            Manual Token
          </button>
          <button
            type="button"
            onClick={() => { setMode("direct"); setError(null); }}
            className={`pb-2 px-3 font-medium border-b-2 transition-colors ${
              mode === "direct"
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            Direct Access Token
          </button>
        </div>

        {error && (
          <div className="rounded bg-destructive/10 p-2 text-destructive text-[11px] mb-2">
            {error}
          </div>
        )}

        {mode === "seamless" ? (
          <div className="flex flex-col gap-3 text-xs py-2">
            {success ? (
              <div className="flex flex-col items-center justify-center p-6 text-center">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-500 mb-2">
                  <Check className="h-5 w-5" />
                </div>
                <h4 className="font-semibold text-foreground text-sm">Login Successful!</h4>
                <p className="text-[11px] text-muted-foreground mt-1">
                  Connected to Zerodha Kite. Updating workspace...
                </p>
              </div>
            ) : (
              <>
                <div className="rounded-md border border-border/80 bg-muted/30 p-4 text-center flex flex-col items-center gap-3">
                  {loading ? (
                    <>
                      <Loader2 className="h-7 w-7 text-primary animate-spin" />
                      <div className="flex flex-col gap-1">
                        <span className="font-semibold text-foreground text-sm">
                          Waiting for Zerodha Login
                        </span>
                        <p className="text-[11px] text-muted-foreground max-w-xs">
                          Complete login with your credentials and TOTP in the opened popup. The window will close and connect automatically!
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <KeyRound className="h-7 w-7 text-primary/80" />
                      <div className="flex flex-col gap-1">
                        <span className="font-semibold text-foreground text-sm">
                          Automated Zerodha Login
                        </span>
                        <p className="text-[11px] text-muted-foreground max-w-xs">
                          Click below to open the Zerodha authentication popup. No copy-pasting required.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleSeamlessLogin}
                        className="flex items-center gap-1.5 rounded-sm bg-primary px-4 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open Zerodha Login Window
                      </button>
                    </>
                  )}
                </div>

                <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1">
                  <span>Popup didn't open or redirect failed?</span>
                  <button
                    type="button"
                    onClick={() => { setMode("manual"); setError(null); }}
                    className="text-primary hover:underline font-medium"
                  >
                    Switch to manual paste
                  </button>
                </div>
              </>
            )}

            <div className="flex items-center justify-end pt-2 border-t border-border mt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-sm px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : mode === "manual" ? (
          <form onSubmit={handleManualExchange} className="flex flex-col gap-3 text-xs">
            <div className="flex flex-col gap-2 rounded-md bg-muted/40 p-3 border border-border/70">
              <span className="font-semibold text-foreground flex items-center gap-1.5">
                Step 1: Open Kite Login
              </span>
              <p className="text-[11px] text-muted-foreground">
                Authenticate with Zerodha Kite in a new window:
              </p>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await fetch(`/api/kite/login-url?accountId=${encodeURIComponent(account.id)}`);
                    if (res.ok) {
                      const json = (await res.json()) as { ok: boolean; loginUrl?: string };
                      if (json.ok && json.loginUrl) {
                        window.open(json.loginUrl, "_blank", "width=600,height=700");
                        return;
                      }
                    }
                  } catch {}
                  const fallbackUrl = `https://kite.zerodha.com/connect/login?api_key=${encodeURIComponent(account.apiKey || "")}&v=3`;
                  window.open(fallbackUrl, "_blank", "width=600,height=700");
                }}
                className="flex items-center justify-center gap-1.5 rounded-sm bg-primary/10 text-primary border border-primary/20 py-1.5 px-3 font-medium hover:bg-primary/20 transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open Kite Login Window
              </button>
            </div>

            <div className="flex flex-col gap-2">
              <span className="font-semibold text-foreground">
                Step 2: Paste <code className="font-mono text-primary">request_token</code>
              </span>
              <p className="text-[11px] text-muted-foreground">
                Copy the <code className="font-mono">request_token</code> from the address bar after login:
              </p>
              <input
                type="text"
                value={requestToken}
                onChange={(e) => setRequestToken(e.target.value)}
                placeholder="e.g. 4d8X7z9k0L1a2B3c..."
                className="rounded-sm border border-border bg-input px-2.5 py-1.5 text-xs text-foreground font-mono focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border mt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-sm px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex items-center gap-1.5 rounded-sm bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors"
              >
                {loading ? "Exchanging Token…" : "Complete Login"}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleManualExchange} className="flex flex-col gap-3 text-xs">
            <p className="text-[11px] text-muted-foreground">
              If you generated an active Kite access token today using a script or tool, paste it here directly:
            </p>
            <input
              type="password"
              value={directAccessToken}
              onChange={(e) => setDirectAccessToken(e.target.value)}
              placeholder="Paste active access_token"
              className="rounded-sm border border-border bg-input px-2.5 py-1.5 text-xs text-foreground font-mono focus:outline-none focus:ring-1 focus:ring-primary"
            />
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border mt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-sm px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-sm bg-primary px-3.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
              >
                Save Token
              </button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
