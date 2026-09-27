import {
  BarChart3,
  BookOpen,
  Briefcase,
  CalendarClock,
  FileSpreadsheet,
  Landmark,
  LayoutGrid,
  LineChart,
  Link as LinkIcon,
  List,
  ListChecks,
  FileCode,
  Search,
  TableProperties,
  Users,
  X,
} from "lucide-react";
import type React from "react";
import { useState } from "react";

import { getAllWidgets } from "../../lib/widget-registry";
import { useLayoutStore } from "../../stores/layout-store";
import type { LayoutNode } from "../../types/layout";

const WIDGET_ICONS: Record<string, React.ElementType> = {
  screener: TableProperties,
  watchlist: List,
  chart: LineChart,
  "mini-charts": LayoutGrid,
  dom: BarChart3,
  alerts: Users,
  broker: LinkIcon,
  earnings_calendar: CalendarClock,
  kite: Briefcase,
  positions: Briefcase,
  holdings: Landmark,
  orders: ListChecks,
  "pine-studio": FileCode,
  "journal-executions": FileSpreadsheet,
  "journal-trades": BookOpen,
};

function getWidgetIcon(type: string): React.ElementType {
  return WIDGET_ICONS[type] ?? LayoutGrid;
}

interface AddWidgetDialogProps {
  open: boolean;
  onClose: () => void;
  targetPaneId?: string;
}

export function AddWidgetDialog({
  open,
  onClose,
  targetPaneId,
}: AddWidgetDialogProps): React.ReactElement | null {
  const [query, setQuery] = useState("");
  if (!open) return null;

  const all = getAllWidgets().filter((w) => !w.hidden);
  const widgets = query.trim().length > 0
    ? all.filter(
        (w) =>
          w.title.toLowerCase().includes(query.toLowerCase()) ||
          w.type.toLowerCase().includes(query.toLowerCase()),
      )
    : all;

  const handleSelect = (widgetType: string): void => {
    const store = useLayoutStore.getState();
    if (targetPaneId !== undefined) {
      store.addTab(targetPaneId, widgetType);
    } else {
      const layout = store.getActiveLayout();
      if (layout === null) return;
      const paneId = findFirstPaneId(layout.root);
      if (paneId !== null) store.splitPane(paneId, "vertical", widgetType);
    }
    setQuery("");
    onClose();
  };

  const handleClose = (): void => {
    setQuery("");
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60"
      onClick={handleClose}
    >
      <div
        className="flex max-h-[400px] w-96 flex-col overflow-hidden rounded-sm border border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
          <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search widgets..."
            className="flex-1 bg-transparent font-mono text-sm outline-none placeholder:text-muted-foreground"
            onKeyDown={(e) => {
              if (e.key === "Escape") handleClose();
              if (e.key === "Enter" && widgets.length === 1) {
                const first = widgets[0];
                if (first) {
                  handleSelect(first.type);
                }
              }
            }}
          />
          <button
            type="button"
            onClick={handleClose}
            className="shrink-0 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-1">
          {widgets.length === 0 ? (
            <p className="p-3 text-center font-mono text-sm text-muted-foreground">
              No widgets match "{query}"
            </p>
          ) : (
            widgets.map((def) => {
              const Icon = getWidgetIcon(def.type);
              return (
                <button
                  key={def.type}
                  type="button"
                  onClick={() => handleSelect(def.type)}
                  className="group flex w-full items-center gap-3 rounded-sm px-3 py-2.5 text-left transition-colors hover:bg-primary/10 hover:text-primary"
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-muted text-muted-foreground transition-colors group-hover:bg-primary/20 group-hover:text-primary">
                    <Icon className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-medium leading-none">
                      {def.title}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

function findFirstPaneId(node: LayoutNode): string | null {
  if (node.type === "pane") return node.id;
  for (const child of node.children) {
    const id = findFirstPaneId(child);
    if (id !== null) return id;
  }
  return null;
}
