import { Database, X } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  syncAllBars,
  SYNC_PRESETS,
  type SyncController,
  type SyncProgress,
  type SyncScope,
} from "../lib/bars-sync.js";

const STORAGE_KEY = "terminal:sync-presets";
const CONCURRENCY_KEY = "terminal:sync-concurrency";
const CONCURRENCY_MIN = 1;
const CONCURRENCY_MAX = 16;
const CONCURRENCY_DEFAULT = 8;

/**
 * Modal for the global "Sync market data" action.
 *
 *   - Checkboxes for each preset (India NSE/BSE, America NASDAQ/NYSE).
 *   - "Start sync" runs `syncAllBars` over the selected presets.
 *   - Progress bar + counter while running; cancel halts between symbols.
 *   - Stays open after completion so the user can see ok/fail counts.
 *
 * Selection is persisted in `localStorage` so re-opening the dialog
 * remembers the last-used scopes.
 */
export function SyncDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}): React.ReactElement | null {
  const [selected, setSelected] = useState<Set<string>>(() => loadSelected());
  const [concurrency, setConcurrency] = useState<number>(() => loadConcurrency());
  const [progress, setProgress] = useState<SyncProgress | null>(null);
  const controllerRef = useRef<SyncController | null>(null);

  useEffect(() => {
    if (!open) return;
    saveSelected(selected);
  }, [open, selected]);

  useEffect(() => {
    if (!open) return;
    saveConcurrency(concurrency);
  }, [open, concurrency]);

  useEffect(() => {
    if (!open) return;
    return () => {
      // If the dialog is unmounted mid-sync, cancel.
      controllerRef.current?.cancel();
      controllerRef.current = null;
    };
  }, [open]);

  if (!open) return null;

  const isRunning =
    progress !== null &&
    (progress.phase === "discovering" ||
      progress.phase === "fetching" ||
      progress.phase === "retrying");

  const isFinished =
    progress !== null &&
    (progress.phase === "done" ||
      progress.phase === "cancelled" ||
      progress.phase === "error");

  const handleToggle = (id: string): void => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleStart = (): void => {
    const scopes: SyncScope[] = SYNC_PRESETS.filter((p) =>
      selected.has(p.id),
    ).map((p) => ({ market: p.market, exchanges: p.exchanges }));
    if (scopes.length === 0) return;
    setProgress({ phase: "discovering", totalSymbols: 0, done: 0, failed: 0 });
    controllerRef.current = syncAllBars(scopes, setProgress, { concurrency });
  };

  const handleCancel = (): void => {
    controllerRef.current?.cancel();
  };

  const handleClose = (): void => {
    if (isRunning) {
      // Don't allow background close while running — user must cancel first.
      return;
    }
    setProgress(null);
    controllerRef.current = null;
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60"
      onClick={handleClose}
    >
      <div
        className="flex w-[440px] flex-col gap-3 rounded-sm border border-border bg-card p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Database className="h-4 w-4 text-primary" />
            Sync market data
          </h2>
          <button
            type="button"
            onClick={handleClose}
            disabled={isRunning}
            className="text-muted-foreground hover:text-foreground disabled:opacity-30"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-[11px] text-muted-foreground">
          Downloads up to 5,000 daily candles per symbol from TradingView and
          stores them in your data folder under <code>candles/</code>. After
          sync, formula columns load instantly from disk; live quotes still
          update today's bar as it changes.
        </p>

        <div className="flex flex-col gap-1.5 rounded-sm border border-border bg-input p-2">
          <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
            Markets
          </div>
          {SYNC_PRESETS.map((preset) => (
            <label
              key={preset.id}
              className="flex cursor-pointer items-center gap-2 text-xs text-foreground"
            >
              <input
                type="checkbox"
                checked={selected.has(preset.id)}
                onChange={() => handleToggle(preset.id)}
                disabled={isRunning}
                className="accent-primary"
              />
              {preset.label}
            </label>
          ))}
        </div>

        <div className="flex flex-col gap-1.5 rounded-sm border border-border bg-input p-2">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wide text-muted-foreground">
            <span>Parallel fetches</span>
            <span className="font-tabular text-xs text-foreground">
              {concurrency}
            </span>
          </div>
          <input
            type="range"
            min={CONCURRENCY_MIN}
            max={CONCURRENCY_MAX}
            step={1}
            value={concurrency}
            onChange={(e) => setConcurrency(Number(e.target.value))}
            disabled={isRunning}
            className="w-full accent-primary"
          />
          <div className="text-[10px] text-muted-foreground">
            {concurrency <= 4
              ? "Conservative — easier on the proxy / TV upstream."
              : concurrency <= 10
                ? "Balanced — typical sweet spot."
                : "Aggressive — fastest, may hit TV rate limits."}
          </div>
        </div>

        {progress !== null ? (
          <ProgressBlock progress={progress} />
        ) : (
          <div className="text-[11px] text-muted-foreground">
            This is a heavy operation — NSE alone is ~3,000 symbols and may
            take 30+ minutes. Keep this dialog open while it runs — closing
            it cancels the sync.
          </div>
        )}

        <div className="mt-1 flex items-center justify-end gap-2">
          {isRunning ? (
            <button
              type="button"
              onClick={handleCancel}
              className="rounded-sm bg-destructive/80 px-3 py-1 text-xs font-medium text-destructive-foreground hover:opacity-90"
            >
              Cancel
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={handleClose}
                className="rounded-sm bg-secondary px-3 py-1 text-xs text-secondary-foreground hover:opacity-90"
              >
                {isFinished ? "Close" : "Cancel"}
              </button>
              <button
                type="button"
                onClick={handleStart}
                disabled={selected.size === 0}
                className="rounded-sm bg-primary px-3 py-1 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-40"
              >
                {isFinished ? "Run again" : "Start sync"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ProgressBlock({
  progress,
}: {
  progress: SyncProgress;
}): React.ReactElement {
  const pct = useMemo(() => {
    if (progress.totalSymbols === 0) return 0;
    return Math.round((progress.done / progress.totalSymbols) * 100);
  }, [progress.done, progress.totalSymbols]);

  return (
    <div className="flex flex-col gap-1.5 rounded-sm border border-border bg-input p-2">
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-medium">
          {progress.phase === "discovering"
            ? "Discovering symbols…"
            : progress.phase === "fetching"
              ? `Fetching ${progress.done}/${progress.totalSymbols}`
              : progress.phase === "retrying"
                ? `Retrying ${progress.done}/${progress.totalSymbols} (attempt ${progress.retryAttempt ?? 1}/${progress.maxRetries ?? 1})`
                : progress.phase === "done"
                  ? `Done — ${progress.done} ok, ${progress.failed} failed`
                  : progress.phase === "cancelled"
                    ? `Cancelled — ${progress.done}/${progress.totalSymbols} done`
                    : progress.phase === "error"
                      ? "Error"
                      : ""}
        </span>
        <span className="font-tabular text-[10px] text-muted-foreground">
          {progress.phase === "fetching" || progress.phase === "retrying"
            ? `${pct}%`
            : ""}
        </span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-border">
        <div
          className={`h-full transition-all ${
            progress.phase === "error" || progress.failed > 0
              ? "bg-warning"
              : "bg-primary"
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {progress.currentSymbol !== undefined ? (
        <div className="font-mono text-[10px] text-muted-foreground">
          {progress.currentSymbol}
        </div>
      ) : null}
      {progress.error !== undefined ? (
        <div className="text-[10px] text-destructive">{progress.error}</div>
      ) : null}
    </div>
  );
}

// ─── persistence helpers ───────────────────────────────────────────

function loadSelected(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return new Set(["india-nse"]);
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((x): x is string => typeof x === "string"));
    }
  } catch {
    // ignore
  }
  return new Set(["india-nse"]);
}

function saveSelected(selected: Set<string>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...selected]));
  } catch {
    // ignore quota / other errors
  }
}

function loadConcurrency(): number {
  try {
    const raw = localStorage.getItem(CONCURRENCY_KEY);
    if (raw === null) return CONCURRENCY_DEFAULT;
    const n = Number(raw);
    if (!Number.isFinite(n)) return CONCURRENCY_DEFAULT;
    return Math.max(CONCURRENCY_MIN, Math.min(CONCURRENCY_MAX, Math.round(n)));
  } catch {
    return CONCURRENCY_DEFAULT;
  }
}

function saveConcurrency(n: number): void {
  try {
    localStorage.setItem(CONCURRENCY_KEY, String(n));
  } catch {
    // ignore
  }
}
