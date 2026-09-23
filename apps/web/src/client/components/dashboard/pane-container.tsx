import { ExternalLink, Maximize2, Minimize2, Pencil, Plus, X } from "lucide-react";
import React, { memo, useCallback, useRef, useState } from "react";
import { useDrag, useDrop } from "react-dnd";

import { useLayoutStore } from "../../stores/layout-store";
import type {
  ChannelColor,
  DragItem,
  DropZone,
  PaneNode,
} from "../../types/layout";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "../ui/context-menu";

import { AddWidgetDialog } from "./add-widget-dialog";
import { DropCompass } from "./drop-compass";
import { usePortalTarget } from "./widget-portal";

const CHANNEL_COLORS: Record<ChannelColor, string> = {
  blue: "bg-blue-500",
  red: "bg-red-500",
  green: "bg-green-500",
  yellow: "bg-yellow-500",
};

const ALL_CHANNELS: (ChannelColor | null)[] = [
  null,
  "blue",
  "red",
  "green",
  "yellow",
];

function TabPortalTarget({
  tabId,
  isActive,
}: {
  tabId: string;
  isActive: boolean;
}): React.ReactElement {
  const ref = usePortalTarget(tabId);
  return (
    <div
      ref={ref}
      className="absolute inset-0 overflow-hidden"
      style={{ display: isActive ? "block" : "none" }}
    />
  );
}

export const PaneContainer = memo(function PaneContainer({
  pane,
}: {
  pane: PaneNode;
}): React.ReactElement | null {
  const isMaximized = useLayoutStore((s) => s.maximizedPaneId === pane.id);
  const [addWidgetOpen, setAddWidgetOpen] = useState(false);

  const activeTab = pane.tabs[pane.activeTabIndex] ?? pane.tabs[0];
  if (activeTab === undefined) return null;

  const handleDrop = useCallback(
    (item: DragItem, zone: DropZone) => {
      const tabId = item.tabId ?? item.paneId;
      useLayoutStore.getState().moveTab(item.paneId, tabId, pane.id, zone);
    },
    [pane.id],
  );

  const handleTabClick = useCallback(
    (i: number) => {
      useLayoutStore.getState().setActiveTab(pane.id, i);
    },
    [pane.id],
  );

  const handleTabClose = useCallback(
    (tabId: string) => {
      useLayoutStore.getState().removeTab(pane.id, tabId);
    },
    [pane.id],
  );

  const handleMaximize = useCallback(() => {
    const s = useLayoutStore.getState();
    if (s.maximizedPaneId === pane.id) s.restorePane();
    else s.maximizePane(pane.id);
  }, [pane.id]);

  const handleFloat = useCallback(() => {
    useLayoutStore.getState().floatPane(pane.id);
  }, [pane.id]);

  const handleClose = useCallback(() => {
    useLayoutStore.getState().removePane(pane.id);
  }, [pane.id]);

  return (
    <DropCompass paneId={pane.id} onDrop={handleDrop}>
      <div className="flex h-full flex-col overflow-hidden rounded-sm border border-border/60 bg-card">
        <PaneHeader
          pane={pane}
          isMaximized={isMaximized}
          onTabClick={handleTabClick}
          onTabClose={handleTabClose}
          onAddTab={() => setAddWidgetOpen(true)}
          onMaximize={handleMaximize}
          onFloat={handleFloat}
          onClose={handleClose}
        />

        <div className="relative flex-1 overflow-hidden">
          {pane.tabs.map((tab, i) => (
            <TabPortalTarget
              key={tab.id}
              tabId={tab.id}
              isActive={i === pane.activeTabIndex}
            />
          ))}
        </div>
      </div>

      <AddWidgetDialog
        open={addWidgetOpen}
        onClose={() => setAddWidgetOpen(false)}
        targetPaneId={pane.id}
      />
    </DropCompass>
  );
});

// ─── Pane header ────────────────────────────────────────────────────

interface PaneHeaderProps {
  pane: PaneNode;
  isMaximized: boolean;
  onTabClick: (index: number) => void;
  onTabClose: (tabId: string) => void;
  onAddTab: () => void;
  onMaximize: () => void;
  onFloat: () => void;
  onClose: () => void;
}

const PaneHeader = memo(function PaneHeader({
  pane,
  isMaximized,
  onTabClick,
  onTabClose,
  onAddTab,
  onMaximize,
  onFloat,
  onClose,
}: PaneHeaderProps): React.ReactElement {
  const [{ isDragging }, dragRef] = useDrag(
    () => ({
      type: "pane",
      item: (): DragItem => {
        const activeTab = pane.tabs[pane.activeTabIndex];
        return {
          type: "pane",
          paneId: pane.id,
          tabId: activeTab ? activeTab.id : undefined,
        };
      },
      collect: (monitor) => ({ isDragging: monitor.isDragging() }),
    }),
    [pane.id, pane.activeTabIndex],
  );

  return (
    <div
      ref={dragRef as unknown as React.Ref<HTMLDivElement>}
      className={`flex h-7 shrink-0 select-none items-center gap-0.5 border-b border-border/60 bg-card px-1 ${isDragging ? "opacity-40" : ""}`}
    >
      <div className="scrollbar-thin flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
        {pane.tabs.map((tab, i) => (
          <TabButton
            key={tab.id}
            paneId={pane.id}
            tab={tab}
            index={i}
            isActive={i === pane.activeTabIndex}
            onClick={() => onTabClick(i)}
            onClose={() => onTabClose(tab.id)}
          />
        ))}
        <button
          type="button"
          onClick={onAddTab}
          className="shrink-0 rounded-sm p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          title="Add widget tab"
        >
          <Plus className="h-3 w-3" />
        </button>
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={onFloat}
          className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          title="Pop out"
        >
          <ExternalLink className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={onMaximize}
          className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          title={isMaximized ? "Restore" : "Maximize"}
        >
          {isMaximized ? (
            <Minimize2 className="h-3 w-3" />
          ) : (
            <Maximize2 className="h-3 w-3" />
          )}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
          title="Close"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
});

// ─── Tab button ─────────────────────────────────────────────────────

interface TabButtonProps {
  paneId: string;
  tab: PaneNode["tabs"][number];
  index: number;
  isActive: boolean;
  onClick: () => void;
  onClose: () => void;
}

const TabButton = memo(function TabButton({
  paneId,
  tab,
  index,
  isActive,
  onClick,
  onClose,
}: TabButtonProps): React.ReactElement {
  const [{ isDragging }, dragRef] = useDrag(
    () => ({
      type: "tab",
      item: (): DragItem => ({ type: "tab", paneId, tabId: tab.id }),
      collect: (monitor) => ({ isDragging: monitor.isDragging() }),
    }),
    [paneId, tab.id],
  );

  // Drop target: same-pane reorder only
  const tabRef = useRef<HTMLDivElement>(null);
  const [dropSide, setDropSide] = useState<"left" | "right" | null>(null);

  const [, dropRef] = useDrop<DragItem>(
    () => ({
      accept: "tab",
      hover(item, monitor) {
        // Only handle same-pane reorder here
        if (item.paneId !== paneId || item.tabId === tab.id) {
          setDropSide(null);
          return;
        }
        const el = tabRef.current;
        if (!el) return;
        const { left, width } = el.getBoundingClientRect();
        const clientX = monitor.getClientOffset()?.x ?? left;
        setDropSide(clientX - left < width / 2 ? "left" : "right");
      },
      drop(item, monitor) {
        if (monitor.didDrop()) return;
        if (item.paneId !== paneId || item.tabId === tab.id) return;
        const el = tabRef.current;
        const { left, width } = el?.getBoundingClientRect() ?? { left: 0, width: 0 };
        const clientX = monitor.getClientOffset()?.x ?? left;
        const side = clientX - left < width / 2 ? "left" : "right";
        const s = useLayoutStore.getState();
        const layout = s.layouts.find((l) => l.id === s.activeLayoutId);
        const fromIndex = getTabIndexInPane(layout?.root ?? null, paneId, item.tabId ?? "");
        if (fromIndex === -1) return;
        const toIndex = side === "left" ? index : index + 1;
        const adjusted = fromIndex < toIndex ? toIndex - 1 : toIndex;
        s.reorderTab(paneId, fromIndex, adjusted);
        setDropSide(null);
      },
      collect: () => ({}),
    }),
    [paneId, tab.id, index],
  );

  // Combine drag + drop + local refs
  const setRef = useCallback((el: HTMLDivElement | null): void => {
    (tabRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
    (dragRef as unknown as (el: HTMLDivElement | null) => void)(el);
    (dropRef as unknown as (el: HTMLDivElement | null) => void)(el);
  }, [dragRef, dropRef]);

  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const channelColor = tab.channelColor;
  const channelBg = channelColor !== null ? CHANNEL_COLORS[channelColor] : null;

  const handleChannelChange = (color: ChannelColor | null): void => {
    useLayoutStore.getState().setTabChannel(tab.id, color);
  };

  const startEditing = (): void => {
    setDraft(tab.title);
    setIsEditing(true);
  };

  const commitEdit = (): void => {
    if (draft.trim().length > 0) {
      useLayoutStore.getState().renameTab(tab.id, draft);
    }
    setIsEditing(false);
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          ref={setRef}
          role="button"
          tabIndex={0}
          className={`
            group relative flex min-w-0 max-w-[150px] cursor-pointer items-center gap-1 overflow-visible
            px-2 py-1 text-xs
            ${isDragging ? "opacity-40" : ""}
            ${
              isActive
                ? "bg-background font-medium text-foreground"
                : "text-muted-foreground hover:bg-muted/30 hover:text-foreground"
            }
          `}
          onClick={() => {
            if (!isEditing) onClick();
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            startEditing();
          }}
          onKeyDown={(e) => {
            if (isEditing) return;
            if (e.key === "Enter" || e.key === " ") onClick();
          }}
          onMouseLeave={() => setDropSide(null)}
        >
          {/* Drop insertion indicator */}
          {dropSide === "left" ? (
            <div className="pointer-events-none absolute -left-0.5 bottom-0 top-0 w-0.5 bg-primary" />
          ) : dropSide === "right" ? (
            <div className="pointer-events-none absolute -right-0.5 bottom-0 top-0 w-0.5 bg-primary" />
          ) : null}
          {isActive ? (
            <div className="absolute left-0 right-0 top-0 h-0.5 bg-primary" />
          ) : null}
          {channelBg !== null ? (
            <div className={`absolute bottom-0 left-0 top-0 w-[3px] ${channelBg}`} />
          ) : null}
          {isEditing ? (
            <input
              className={`
                h-4 w-full min-w-0 rounded-sm border border-primary bg-card px-1
                text-xs outline-none
                ${channelBg !== null ? "ml-1" : ""}
              `}
              value={draft}
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commitEdit}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") commitEdit();
                if (e.key === "Escape") setIsEditing(false);
              }}
            />
          ) : (
            <span className={`truncate ${channelBg !== null ? "pl-1" : ""}`}>
              {tab.title}
            </span>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="shrink-0 rounded-sm p-0.5 opacity-0 transition-all hover:bg-muted group-hover:opacity-100"
          >
            <X className="h-2.5 w-2.5" />
          </button>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-[140px]">
        <ContextMenuItem onSelect={() => setTimeout(startEditing, 0)}>
          <Pencil className="mr-2 h-3 w-3" />
          Rename
        </ContextMenuItem>
        <ContextMenuSeparator />
        <div className="px-2 py-1.5">
          <p className="mb-2 text-xs font-medium text-muted-foreground">
            Symbol Link
          </p>
          <div className="flex items-center gap-1.5">
            {ALL_CHANNELS.map((c) => (
              <button
                key={c ?? "none"}
                type="button"
                onClick={() => handleChannelChange(c)}
                className={`
                  h-4 w-4 rounded-full border transition-all
                  ${c !== null ? CHANNEL_COLORS[c] : "bg-muted"}
                  ${
                    c === channelColor
                      ? "ring-2 ring-primary ring-offset-1 ring-offset-background"
                      : "border-border hover:scale-110"
                  }
                `}
                title={c ?? "None"}
              />
            ))}
          </div>
        </div>
      </ContextMenuContent>
    </ContextMenu>
  );
});

/** Recursively walk the layout tree to find a tab's index within a given pane. Returns -1 if not found. */
function getTabIndexInPane(
  node: import("../../types/layout").LayoutNode | null,
  paneId: string,
  tabId: string,
): number {
  if (!node) return -1;
  if (node.type === "pane") {
    if (node.id !== paneId) return -1;
    return node.tabs.findIndex((t) => t.id === tabId);
  }
  for (const child of node.children) {
    const idx = getTabIndexInPane(child, paneId, tabId);
    if (idx !== -1) return idx;
  }
  return -1;
}
