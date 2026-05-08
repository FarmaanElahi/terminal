import { CheckCircle2, KeyRound, Plus, Trash2, X, Pencil } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";

import {
  accountKind,
  addAccount,
  isTokenStale,
  jwtExpMs,
  removeAccount,
  updateAccount,
  type UpstoxAccountKind,
} from "../lib/upstox-credentials.js";
import { runUpstoxOauth } from "../lib/upstox-oauth.js";
import {
  hydrateUpstoxStore,
  useUpstoxStore,
} from "../stores/upstox-store.js";

interface Props {
  open: boolean;
  onClose: () => void;
}

export function UpstoxAccountsDialog({
  open,
  onClose,
}: Props): React.ReactElement | null {
  const accounts = useUpstoxStore((s) => s.accounts);

  useEffect(() => {
    void hydrateUpstoxStore();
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
            Upstox accounts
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
          A token is only required to enable Upstox realtime market-data
          feed on the chart. Historical and intraday candles work without
          one. Two account kinds:
          {" "}
          <strong>OAuth</strong> uses client_id / client_secret and the
          standard daily login flow (token expires at 03:30 IST).
          {" "}
          <strong>Analytics token</strong> is a 1-year token you generate
          directly from Upstox's developer console and paste below — no
          daily re-login. Both stay in chrome.storage.local and travel
          only on direct calls to api.upstox.com.
        </p>

        <div className="rounded-sm border border-border bg-input p-2 text-[11px]">
          <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
            Where to find these
          </div>
          <ul className="mt-1 space-y-1 text-foreground">
            <li>
              <strong>OAuth Redirect URL:</strong>{" "}
              <code className="rounded-sm bg-card px-1 py-0.5 text-[10px]">
                {chrome.identity.getRedirectURL()}
              </code>
              <span className="ml-1 text-muted-foreground">
                — paste into the Upstox developer console as the app's
                redirect URL (OAuth accounts only).
              </span>
            </li>
            <li>
              <strong>Analytics token:</strong>{" "}
              <a
                href="https://account.upstox.com/developer/apps#analytics"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline"
              >
                generate from the Apps page
              </a>{" "}
              <span className="text-muted-foreground">
                — pick "Analytics" and copy the token. 1-year validity,
                read-only scope, no redirect URL needed.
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
                <AccountRow key={a.id} id={a.id} />
              ))}
            </ul>
          )}
        </div>

        <AddAccountForm />
      </div>
    </div>
  );
}

function AccountRow({ id }: { id: string }): React.ReactElement {
  const account = useUpstoxStore((s) => s.accounts.find((a) => a.id === id));
  const [editing, setEditing] = useState(false);
  const [replacingToken, setReplacingToken] = useState(false);
  const [busy, setBusy] = useState<"login" | "remove" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (account === undefined) return <></>;

  const kind = accountKind(account);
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
      const r = await runUpstoxOauth({ accountId: id });
      if (!r.ok) throw new Error(r.error);
    } catch (err) {
      setError(err instanceof Error ? err.message : "login failed");
    } finally {
      setBusy(null);
    }
  };

  const replaceToken = async (newToken: string) => {
    setError(null);
    setBusy("save");
    try {
      await updateAccount(id, {
        accessToken: newToken,
        loginTime: Date.now(),
        lastVerifiedAt: Date.now(),
        expired: false,
      });
      setReplacingToken(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "save failed");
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

  // Days until the JWT exp claim runs out — surfaced for analytics
  // tokens so the user knows when to rotate.
  const expMs =
    account.accessToken !== undefined && account.accessToken !== ""
      ? jwtExpMs(account.accessToken)
      : null;
  const daysToExpiry =
    expMs !== null ? Math.floor((expMs - Date.now()) / 86_400_000) : null;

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
            <KindBadge kind={kind} />
            <StatusPill status={status} />
          </div>
          <div className="text-[10px] text-muted-foreground">
            {account.userId !== undefined && account.userId !== "" ? (
              <>
                <span className="font-mono">{account.userId}</span>
                {account.userName !== undefined
                  ? ` · ${account.userName}`
                  : ""}
              </>
            ) : kind === "analytics" && account.accessToken !== undefined ? (
              daysToExpiry !== null ? (
                daysToExpiry > 0 ? (
                  <>Token expires in {daysToExpiry} day{daysToExpiry === 1 ? "" : "s"}</>
                ) : (
                  <>Token expired</>
                )
              ) : (
                <>Token saved</>
              )
            ) : (
              "Never logged in"
            )}
          </div>
        </div>
        <span className="ml-auto" />
        {kind === "oauth" ? (
          <button
            type="button"
            onClick={login}
            disabled={busy !== null}
            className="rounded-sm bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
          >
            {busy === "login"
              ? "Opening…"
              : status === "ok"
                ? "Re-login"
                : status === "stale"
                  ? "Re-login"
                  : "Log in"}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setReplacingToken((v) => !v)}
            disabled={busy !== null}
            className="rounded-sm bg-secondary px-2 py-0.5 text-[11px] text-secondary-foreground hover:opacity-90 disabled:opacity-40"
          >
            {replacingToken ? "Cancel" : "Replace token"}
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
      {kind === "analytics" && replacingToken ? (
        <ReplaceTokenInput
          busy={busy === "save"}
          onSubmit={(t) => void replaceToken(t)}
        />
      ) : null}
      {error !== null ? (
        <div className="mt-1 text-[10px] text-destructive">{error}</div>
      ) : null}
    </li>
  );
}

function KindBadge({
  kind,
}: {
  kind: UpstoxAccountKind;
}): React.ReactElement {
  if (kind === "analytics") {
    return (
      <span className="rounded-sm bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
        Analytics
      </span>
    );
  }
  return (
    <span className="rounded-sm bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
      OAuth
    </span>
  );
}

function ReplaceTokenInput({
  busy,
  onSubmit,
}: {
  busy: boolean;
  onSubmit: (token: string) => void;
}): React.ReactElement {
  const [v, setV] = useState("");
  return (
    <div className="mt-2 flex gap-2">
      <input
        type="password"
        value={v}
        onChange={(e) => setV(e.target.value)}
        placeholder="Paste new analytics token"
        className="h-7 flex-1 rounded-sm border border-border bg-card px-1.5 font-mono text-xs"
      />
      <button
        type="button"
        disabled={busy || v.trim() === ""}
        onClick={() => onSubmit(v.trim())}
        className="rounded-sm bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
      >
        {busy ? "Saving…" : "Save"}
      </button>
    </div>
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
  const [kind, setKind] = useState<UpstoxAccountKind>("oauth");
  const [label, setLabel] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = (): void => {
    setLabel("");
    setClientId("");
    setClientSecret("");
    setAccessToken("");
  };

  const submit = async (alsoLogin: boolean): Promise<void> => {
    setError(null);
    if (label.trim() === "") {
      setError("Label is required.");
      return;
    }
    setAdding(true);
    try {
      if (kind === "oauth") {
        if (clientId.trim() === "" || clientSecret.trim() === "") {
          setError("client_id and client_secret are required for OAuth.");
          return;
        }
        const acct = await addAccount({
          kind: "oauth",
          label: label.trim(),
          clientId: clientId.trim(),
          clientSecret: clientSecret.trim(),
        });
        reset();
        if (alsoLogin) {
          try {
            const r = await runUpstoxOauth({ accountId: acct.id });
            if (!r.ok) throw new Error(r.error);
          } catch (err) {
            setError(err instanceof Error ? err.message : "login failed");
          }
        }
      } else {
        // analytics
        if (accessToken.trim() === "") {
          setError("Analytics token is required.");
          return;
        }
        await addAccount({
          kind: "analytics",
          label: label.trim(),
          accessToken: accessToken.trim(),
          loginTime: Date.now(),
          lastVerifiedAt: Date.now(),
        });
        reset();
      }
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-sm border border-border bg-input p-2">
      <div className="flex items-center justify-between">
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
          Add account
        </div>
        <div className="flex gap-1 text-[10px]">
          <KindToggle current={kind} value="oauth" onPick={setKind}>
            OAuth
          </KindToggle>
          <KindToggle current={kind} value="analytics" onPick={setKind}>
            Analytics token
          </KindToggle>
        </div>
      </div>
      {kind === "oauth" ? (
        <div className="grid grid-cols-3 gap-2">
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Label (e.g. main)"
            className="h-7 rounded-sm border border-border bg-card px-1.5 text-xs"
          />
          <input
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            placeholder="client_id (API key)"
            className="h-7 rounded-sm border border-border bg-card px-1.5 font-mono text-xs"
          />
          <input
            type="password"
            value={clientSecret}
            onChange={(e) => setClientSecret(e.target.value)}
            placeholder="client_secret"
            className="h-7 rounded-sm border border-border bg-card px-1.5 font-mono text-xs"
          />
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Label (e.g. analytics)"
            className="h-7 rounded-sm border border-border bg-card px-1.5 text-xs"
          />
          <input
            type="password"
            value={accessToken}
            onChange={(e) => setAccessToken(e.target.value)}
            placeholder="Paste 1-year analytics token"
            className="col-span-2 h-7 rounded-sm border border-border bg-card px-1.5 font-mono text-xs"
          />
        </div>
      )}
      {error !== null ? (
        <div className="text-[10px] text-destructive">{error}</div>
      ) : null}
      <div className="flex justify-end gap-2">
        {kind === "oauth" ? (
          <>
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
          </>
        ) : (
          <button
            type="button"
            onClick={() => void submit(false)}
            disabled={adding}
            className="rounded-sm bg-primary px-2 py-0.5 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
          >
            <Plus className="-mt-0.5 mr-1 inline h-3 w-3" />
            {adding ? "Working…" : "Add"}
          </button>
        )}
      </div>
    </div>
  );
}

function KindToggle({
  current,
  value,
  onPick,
  children,
}: {
  current: UpstoxAccountKind;
  value: UpstoxAccountKind;
  onPick: (v: UpstoxAccountKind) => void;
  children: React.ReactNode;
}): React.ReactElement {
  const active = current === value;
  return (
    <button
      type="button"
      onClick={() => onPick(value)}
      className={
        active
          ? "rounded-sm bg-primary px-1.5 py-0.5 text-[10px] font-medium text-primary-foreground"
          : "rounded-sm bg-card px-1.5 py-0.5 text-[10px] text-muted-foreground hover:text-foreground"
      }
    >
      {children}
    </button>
  );
}
