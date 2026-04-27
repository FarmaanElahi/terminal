import { useEffect, useState } from "react";

import { fsStore, type FsState } from "../lib/storage/fs-store.js";

/**
 * Full-screen gate shown until the user has granted readwrite permission on
 * a data directory. Blocks the main UI entirely — no chrome.storage fallback
 * (per plan decision).
 */
export function OnboardingGate({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const [state, setState] = useState<FsState>(fsStore.getState());
  const [booting, setBooting] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = fsStore.subscribe(setState);
    fsStore
      .init()
      .catch((err) => {
        console.error("[terminal] fs-store init failed:", err);
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => setBooting(false));
    return unsub;
  }, []);

  if (booting) {
    return (
      <Screen>
        <p className="text-sm text-muted-foreground">Loading…</p>
      </Screen>
    );
  }

  if (state.kind === "ready") {
    return <>{children}</>;
  }

  return (
    <Screen>
      <div className="max-w-sm space-y-3 text-center">
        <h2 className="font-sans text-sm font-semibold">
          {state.kind === "missing"
            ? "Pick a data folder"
            : "Re-grant access"}
        </h2>
        <p className="text-xs text-muted-foreground">
          {state.kind === "missing" ? (
            <>
              Terminal stores all preferences and cached candle data in a
              folder of your choice. Pick one now — you can back it up, sync
              it to iCloud / Dropbox, or move it later.
            </>
          ) : (
            <>
              Chrome dropped access to your data folder. Click below to grant
              read/write permission again.
            </>
          )}
        </p>
        {error !== null ? (
          <p className="rounded-sm bg-destructive/20 px-2 py-1 text-xs text-destructive">
            {error}
          </p>
        ) : null}
        <button
          type="button"
          onClick={async () => {
            setError(null);
            try {
              if (state.kind === "missing") await fsStore.pick();
              else await fsStore.grant();
            } catch (err) {
              // AbortError = user cancelled — silent.
              if (err instanceof DOMException && err.name === "AbortError") return;
              setError(err instanceof Error ? err.message : String(err));
            }
          }}
          className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90"
        >
          {state.kind === "missing" ? "Pick folder" : "Grant access"}
        </button>
      </div>
    </Screen>
  );
}

function Screen({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <div className="flex h-dvh items-center justify-center bg-background p-4 text-foreground">
      {children}
    </div>
  );
}
