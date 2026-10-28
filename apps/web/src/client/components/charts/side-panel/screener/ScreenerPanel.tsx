/**
 * Chart side-panel host for the dashboard Screener/Watchlist widget.
 *
 * The widget itself is the same `ScreenerWidget` used by the dashboard, so the
 * list store, prefs, scanner API, table, dialogs and row actions are unchanged.
 * This wrapper only supplies a stable instance id and persists the panel's
 * settings across chart reloads.
 */

import type React from "react";
import { useCallback, useState } from "react";
import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { useActiveListStore } from "../../../../stores/active-list-store.js";
import { ScreenerWidget } from "../../../widgets/screener/screener-widget.js";

const INSTANCE_ID = "chart-screener-panel";
const STORAGE_KEY = "terminal:charts:screener-panel-settings:v1";

function defaultSettings(): Record<string, unknown> {
  return {
    listId: useActiveListStore.getState().listId ?? "sys:mkt:india",
    columnSetId: null,
  };
}

function readSettings(): Record<string, unknown> {
  const defaults = defaultSettings();
  if (typeof window === "undefined") return defaults;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return defaults;
    }
    return { ...defaults, ...(parsed as Record<string, unknown>) };
  } catch {
    return defaults;
  }
}

function writeSettings(settings: Record<string, unknown>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // The panel still works for this session when storage is unavailable.
  }
}

export function ScreenerPanel({
  onSymbolSelect,
}: {
  onSymbolSelect?: (symbol: string) => void;
}): React.ReactElement {
  const [settings, setSettings] = useState<Record<string, unknown>>(readSettings);

  const handleSettingsChange = useCallback(
    (patch: Record<string, unknown>) => {
      setSettings((previous) => {
        const next = { ...previous, ...patch };
        writeSettings(next);
        return next;
      });
    },
    [],
  );

  return (
    <DndProvider backend={HTML5Backend}>
      <ScreenerWidget
        instanceId={INSTANCE_ID}
        settings={settings}
        onSettingsChange={handleSettingsChange}
        onSymbolSelect={onSymbolSelect}
      />
    </DndProvider>
  );
}
