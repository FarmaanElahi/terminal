import { CheckCircle2, KeyRound, Plus, Trash2, X, Pencil } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";

import { getBusClient } from "../lib/bus-client.js";
import {
  addAccount,
  isTokenStale,
  removeAccount,
  updateAccount,
} from "../lib/kite-credentials.js";
import { runKiteOauth } from "../lib/kite-oauth.js";
import { useKiteAccountsDialog } from "../stores/kite-accounts-dialog-store.js";
import { hydrateKiteStore, useKiteStore } from "../stores/kite-store.js";
import { usePrefsStore } from "../stores/prefs-store.js";

/**
 * Singleton accounts dialog — reads its open state from the imperative
 * `useKiteAccountsDialog` store. Mount once at the app root; open from
 * any widget via `useKiteAccountsDialog().show()`. Replaces the older
 * prop-driven API so the dialog can be popped from the chart widget's
 * "Login / Switch account" banner without lifting state through the
 * widget tree.
 */
export function KiteAccountsDialog(): React.ReactElement | null {
  const open = useKiteAccountsDialog((s) => s.open);
  const onClose = useKiteAccountsDialog((s) => s.hide);
  const accounts = useKiteStore((s) => s.accounts);
  const settings = usePrefsStore((s) => s.settings);
  const updateSettings = usePrefsStore((s) => s.updateSettings);

  useEffect(() => {
    void hydrateKiteStore();
  }, []);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60"
      onClick={onClose}
    >
      <div
        className="flex max-h-[80vh] w-[560px] flex-col gap-3 rounded-sm border border-border bg-card p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <KeyRound className="h-4 w-4 text-primary" />
            Kite accounts
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-[11px] text-muted-foreground">
          Each account uses its own Kite Connect app credentials. The
          api_secret stays in chrome.storage.local; it travels only on
          the direct token-exchange call to api.kite.trade. Tokens expire
          daily at 06:00 IST and you'll be prompted to log in again.
        </p>

        <div className="rounded-sm border border-border bg-input p-2 text-[11px]">
          <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
            Kite app setup
          </div>
          <ul className="mt-1 space-y-1 text-foreground">
            <li>
              <strong>Redirect URL:</strong>{" "}
              <code className="rounded-sm bg-card px-1 py-0.5 text-[10px]">
                {chrome.identity.getRedirectURL()}
              </code>
              <span className="ml-1 text-muted-foreground">
                — paste this into the Kite developer console as the app's
                redirect URL. No public server needed; OAuth and REST go
                straight from the extension to Kite.
              </span>
            </li>
          </ul>
        </div>

        <div className="overflow-y-auto">
          {accounts.length === 0 ? (
            <div className="rounded-sm border border-dashed border-border p-4 text-center text-[11px] text-muted-foreground">
              No accounts yet — add one below.
            </div>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {accounts.map((a) => (
                <AccountRow
                  key={a.id}
                  id={a.id}
                  isDefault={settings.kiteDefaultAccountId === a.id}
                  onMakeDefault={() =>
                    updateSettings({ kiteDefaultAccountId: a.id })
                  }
                />
              ))}
            </ul>
          )}
        </div>

        <AddAccountForm />

        <div className="flex flex-col gap-2 rounded-sm border border-border bg-input p-2">
          <label className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between text-[10px] uppercase tracking-wide text-muted-foreground">
              <span>Order poll interval</span>
              <span className="font-tabular text-xs text-foreground">
                {settings.kiteOrderPollSeconds ?? 2}s
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={10}
              step={1}
              value={settings.kiteOrderPollSeconds ?? 2}
              onChange={(e) =>
                updateSettings({ kiteOrderPollSeconds: Number(e.target.value) })
              }
              className="w-full accent-primary"
            />
            <span className="text-[10px] text-muted-foreground">
              Order events are derived by re-fetching <code>/orders</code> on
              this cadence and diffing the response. Lower = faster
              notifications, more REST traffic. Kite's quota is ~10
              req/sec/app — plenty of headroom.
            </span>
          </label>
          <label className="flex items-center gap-2 text-[11px]">
            <input
              type="checkbox"
              className="accent-primary"
              checked={settings.kiteNotifyOnOrderUpdate !== false}
              onChange={(e) =>
                updateSettings({ kiteNotifyOnOrderUpdate: e.target.checked })
              }
            />
            Notify on terminal order events (COMPLETE / REJECTED / CANCELLED)
          </label>
        </div>
      </div>
    </div>
  );
}

function AccountRow({
  id,
  isDefault,
  onMakeDefault,
}: {
  id: string;
  isDefault: boolean;
  onMakeDefault: () => void;
}): React.ReactElement {
  const account = useKiteStore((s) => s.accounts.find((a) => a.id === id));
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<"login" | "verify" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (account === undefined) return <></>;

  const status: "logged-out" | "stale" | "ok" =
    account.accessToken === undefined || account.accessToken === ""
      ? "logged-out"
      : isTokenStale(account)
        ? "stale"
        : "ok";

  const login = async () => {
    setError(null);
    setBusy("login");
    try {
      const r = await runKiteOauth({ accountId: id });
      if (!r.ok) throw new Error(r.error);
    } catch (err) {
      setError(err instanceof Error ? err.message : "login failed");
    } finally {
      setBusy(null);
    }
  };

  const verify = async () => {
    setError(null);
    setBusy("verify");
    try {
      await getBusClient().verifyKiteToken(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "verify failed");
    } finally {
      setBusy(null);
    }
  };

  const doRemove = async () => {
    if (!confirm(`Remove account "${account.label}"?`)) return;
    setBusy("remove");
    try {
      await removeAccount(id);
    } finally {
      setBusy(null);
    }
  };

  return (
    <li className="rounded-sm border border-border bg-input p-2">
      <div className="flex items-center gap-2">
        <div className="flex flex-col">
          <div className="flex items-center gap-1.5">
            {editing ? (
              <EditableLabel
                initial={account.label}
                onSave={async (next) => {
                  await updateAccount(id, { label: next });
                  setEditing(false);
                }}
                onCancel={() => setEditing(false)}
              />
            ) : (
              <>
                <span className="text-xs font-medium">{account.label}</span>
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  title="Rename"
                  className="text-muted-foreground hover:text-foreground"
                >
                  <Pencil className="h-3 w-3" />
                </button>
              </>
            )}
            <StatusPill status={status} />
            {isDefault ? (
              <span className="ml-1 rounded-sm bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                default
              </span>
            ) : null}
          </div>
          <div className="text-[10px] text-muted-foreground">
            {account.userId !== undefined && account.userId !== "" ? (
              <>
                <span className="font-mono">{account.userId}</span>
                {account.userName !== undefined ? ` · ${account.userName}` : ""}
                {account.loginTime !== undefined ? ` · login ${account.loginTime}` : ""}
              </>
            ) : (
              "Never logged in"
            )}
          </div>
        </div>
        <span className="ml-auto" />
        {!isDefault ? (
          <button
            type="button"
            onClick={onMakeDefault}
            className="rounded-sm bg-secondary px-2 py-0.5 text-[11px] text-secondary-foreground hover:opacity-90"
          >
            Default
          </button>
        ) : null}
        {status === "ok" ? (
          <button
            type="button"
            onClick={verify}
            disabled={busy !== null}
            className="rounded-sm bg-secondary px-2 py-0.5 text-[11px] text-secondary-foreground hover:opacity-90 disabled:opacity-40"
          >
            {busy === "verify" ? "Verifying…" : "Verify"}
          </button>
        ) : (
          <button
            type="button"
            onClick={login}
            disabled={busy !== null}
            className="rounded-sm bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
          >
            {busy === "login"
              ? "Opening…"
              : status === "stale"
                ? "Re-login"
                : "Log in"}
          </button>
        )}
        <button
          type="button"
          onClick={doRemove}
          disabled={busy !== null}
          className="rounded-sm p-1 text-destructive hover:bg-muted disabled:opacity-40"
          title="Remove account"
        >
          <Trash2 className="h-3 w-3" />
        </button>
      </div>
      {error !== null ? (
        <div className="mt-1 text-[10px] text-destructive">{error}</div>
      ) : null}
    </li>
  );
}

function EditableLabel({
  initial,
  onSave,
  onCancel,
}: {
  initial: string;
  onSave: (next: string) => Promise<void>;
  onCancel: () => void;
}): React.ReactElement {
  const [v, setV] = useState(initial);
  return (
    <input
      autoFocus
      value={v}
      onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") void onSave(v.trim() || initial);
        if (e.key === "Escape") onCancel();
      }}
      onBlur={() => void onSave(v.trim() || initial)}
      className="h-6 rounded-sm border border-border bg-card px-1 font-mono text-xs"
    />
  );
}

function StatusPill({
  status,
}: {
  status: "logged-out" | "stale" | "ok";
}): React.ReactElement {
  if (status === "ok") {
    return (
      <span className="flex items-center gap-1 text-[10px] text-success">
        <CheckCircle2 className="h-3 w-3" />
        Connected
      </span>
    );
  }
  if (status === "stale") {
    return (
      <span className="rounded-sm bg-warning/15 px-1.5 py-0.5 text-[10px] font-medium text-warning">
        Token expired
      </span>
    );
  }
  return (
    <span className="rounded-sm bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
      Logged out
    </span>
  );
}

function AddAccountForm(): React.ReactElement {
  const [label, setLabel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (alsoLogin: boolean) => {
    setError(null);
    if (label.trim() === "" || apiKey.trim() === "" || apiSecret.trim() === "") {
      setError("Label, API key and API secret are all required.");
      return;
    }
    setAdding(true);
    try {
      const acct = await addAccount({
        label: label.trim(),
        apiKey: apiKey.trim(),
        apiSecret: apiSecret.trim(),
      });
      setLabel("");
      setApiKey("");
      setApiSecret("");
      if (alsoLogin) {
        try {
          const r = await runKiteOauth({ accountId: acct.id });
          if (!r.ok) throw new Error(r.error);
        } catch (err) {
          setError(err instanceof Error ? err.message : "login failed");
        }
      }
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-sm border border-border bg-input p-2">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
        Add account
      </div>
      <div className="grid grid-cols-3 gap-2">
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Label (e.g. main)"
          className="h-7 rounded-sm border border-border bg-card px-1.5 text-xs"
        />
        <input
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder="API key"
          className="h-7 rounded-sm border border-border bg-card px-1.5 font-mono text-xs"
        />
        <input
          type="password"
          value={apiSecret}
          onChange={(e) => setApiSecret(e.target.value)}
          placeholder="API secret"
          className="h-7 rounded-sm border border-border bg-card px-1.5 font-mono text-xs"
        />
      </div>
      {error !== null ? (
        <div className="text-[10px] text-destructive">{error}</div>
      ) : null}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={() => void submit(false)}
          disabled={adding}
          className="rounded-sm bg-secondary px-2 py-0.5 text-[11px] text-secondary-foreground hover:opacity-90 disabled:opacity-40"
        >
          <Plus className="-mt-0.5 mr-1 inline h-3 w-3" />
          Add
        </button>
        <button
          type="button"
          onClick={() => void submit(true)}
          disabled={adding}
          className="rounded-sm bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
        >
          {adding ? "Working…" : "Add and log in"}
        </button>
      </div>
    </div>
  );
}
