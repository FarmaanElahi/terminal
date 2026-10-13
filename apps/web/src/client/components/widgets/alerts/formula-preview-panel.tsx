/** Live "does this formula currently hold for this symbol?" check. */

import { CheckCircle2, CircleSlash, Loader2, TriangleAlert } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import type { AlertTimeframe } from "../../../../server/alerts/types";
import { alertTransport, type FormulaPreview } from "../../../lib/alert-transport";

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ok"; data: FormulaPreview }
  | { kind: "error"; message: string };

const DEBOUNCE_MS = 500;

export function FormulaPreviewPanel({
  symbol,
  formula,
  timeframe,
}: {
  symbol: string | undefined;
  formula: string;
  timeframe: AlertTimeframe;
}): React.ReactElement {
  const [state, setState] = useState<State>({ kind: "idle" });

  useEffect(() => {
    if (!symbol || formula.trim().length === 0) {
      setState({ kind: "idle" });
      return;
    }
    setState({ kind: "loading" });
    let cancelled = false;
    const t = window.setTimeout(() => {
      alertTransport
        .previewFormula(symbol, formula.trim(), timeframe)
        .then((data) => !cancelled && setState({ kind: "ok", data }))
        .catch((err: unknown) => {
          if (!cancelled) {
            setState({ kind: "error", message: err instanceof Error ? err.message : String(err) });
          }
        });
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [symbol, formula, timeframe]);

  if (state.kind === "idle") {
    return (
      <div className="rounded-sm border border-dashed border-border px-2.5 py-2 text-[11px] text-muted-foreground">
        Pick a symbol and enter a formula to test it against live data.
      </div>
    );
  }
  if (state.kind === "loading") {
    return (
      <div className="flex items-center gap-2 rounded-sm border border-border px-2.5 py-2 text-[11px] text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Evaluating…
      </div>
    );
  }
  if (state.kind === "error") {
    return (
      <div className="flex items-start gap-2 rounded-sm border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-[11px] text-destructive">
        <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span className="break-words">{state.message}</span>
      </div>
    );
  }

  const { result, ltp } = state.data;
  const isTrue = result === true || (typeof result === "number" && result !== 0);
  const Icon = isTrue ? CheckCircle2 : CircleSlash;
  return (
    <div
      className={`flex items-center gap-2 rounded-sm border px-2.5 py-2 text-[11px] ${
        isTrue
          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
          : "border-border bg-muted/30 text-muted-foreground"
      }`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span className="font-medium">Condition currently {isTrue ? "TRUE" : "FALSE"}</span>
      <span className="ml-auto font-mono text-foreground/80">
        {typeof result === "number" ? `value ${result.toFixed(2)} · ` : ""}
        {ltp !== null ? `LTP ${ltp.toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : ""}
      </span>
    </div>
  );
}
