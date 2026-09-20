import type { List, ListType } from "@terminal/shared";
import { Check, Copy, ListIcon, Search, Star } from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";

import { cn } from "../../../lib/utils.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog.js";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../ui/tabs.js";

import {
  getBuiltInLists,
  isIndexFilterSupported,
  systemListCategory,
} from "./built-in-lists.js";
import { copySymbolsToClipboard } from "./copy-symbols.js";

interface ListSelectionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /**
   * Restrict the picker to lists of these types. When omitted, all
   * list types are shown (current screener behavior). The watchlist-
   * alert dialog passes `["simple", "color", "combo"]` to hide
   * system / index / market tabs since list alerts are unsupported
   * for those in v1.
   */
  allowedTypes?: ReadonlyArray<ListType>;
}

/**
 * Modal list picker — mirrors terminal-data's `ListSelectionDialog` 1:1:
 *
 *   Tabs: Simple · Combo · Index · Market · Color
 *   Each tab: search field + table of (selected ✓, name, symbol count).
 *
 * - **Simple** lists are user-defined `simple` lists.
 * - **Combo** lists are `combo` (union of other lists). Editing UI deferred;
 *   the tab is shown but empty with a "Coming soon" banner.
 * - **Index** lists are `sys:idx:*`. The TV scanner filter syntax for
 *   `indexes` membership isn't confirmed yet — picking an index today
 *   yields an empty universe. Disabled rows with a "soon" badge.
 * - **Market** lists are `sys:mkt:*` and `sys:exc:*`. Fully working.
 * - **Color** lists are user-defined `color` lists. Edit UI deferred; tab
 *   shown but empty with a "Coming soon" banner.
 */
export function ListSelectionDialog({
  open,
  onOpenChange,
  selectedId,
  onSelect,
  allowedTypes,
}: ListSelectionDialogProps): React.ReactElement {
  const userLists = usePrefsStore((s) => s.lists);
  const builtIns = useMemo(() => getBuiltInLists(), []);
  const allLists = useMemo<List[]>(
    () => [...userLists, ...builtIns],
    [userLists, builtIns],
  );

  // Tab visibility derived from `allowedTypes`. The four "system-ish"
  // categories (index + market + exchange) all share the same `system`
  // list type, so a single check covers both Index and Market tabs.
  const showSimple = allowedTypes?.includes("simple") ?? true;
  const showCombo = allowedTypes?.includes("combo") ?? true;
  const showSystem = allowedTypes?.includes("system") ?? true;
  const showColor = allowedTypes?.includes("color") ?? true;

  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState(showSimple ? "simple" : "combo");

  const categories = useMemo(() => {
    return {
      simple: allLists.filter((l) => l.type === "simple"),
      combo: allLists.filter((l) => l.type === "combo"),
      index: allLists.filter(
        (l) => l.type === "system" && systemListCategory(l.id) === "index",
      ),
      market: allLists.filter(
        (l) =>
          l.type === "system" &&
          (systemListCategory(l.id) === "market" ||
            systemListCategory(l.id) === "exchange"),
      ),
      color: allLists.filter((l) => l.type === "color"),
    };
  }, [allLists]);

  const handleSelect = (id: string): void => {
    onSelect(id);
    onOpenChange(false);
  };

  const filterRows = (data: List[]): List[] => {
    const q = search.trim().toLowerCase();
    if (q === "") return data;
    return data.filter((l) => l.name.toLowerCase().includes(q));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[600px] w-full max-w-[600px] flex-col gap-0 overflow-hidden p-0"
      >
        <DialogHeader className="shrink-0 border-b border-border px-5 py-3">
          <DialogTitle className="flex items-center gap-2 text-sm">
            <ListIcon className="h-4 w-4 text-primary" />
            Select List
          </DialogTitle>
        </DialogHeader>

        <Tabs
          value={activeTab}
          onValueChange={setActiveTab}
          className="flex flex-1 flex-col overflow-hidden gap-0"
        >
          <div className="shrink-0 border-b border-border bg-muted/20 px-5 py-2">
            <TabsList className="w-full justify-start gap-1 bg-transparent p-0">
              {showSimple ? <TabsTrigger value="simple">Simple</TabsTrigger> : null}
              {showCombo ? <TabsTrigger value="combo">Combo</TabsTrigger> : null}
              {showSystem ? <TabsTrigger value="index">Index</TabsTrigger> : null}
              {showSystem ? <TabsTrigger value="market">Market</TabsTrigger> : null}
              {showColor ? <TabsTrigger value="color">Color</TabsTrigger> : null}
            </TabsList>
          </div>

          <div className="shrink-0 border-b border-border bg-muted/20 px-5 py-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${activeTab} lists…`}
                className="h-8 w-full rounded-sm border border-border bg-input pl-8 pr-2 text-xs text-foreground outline-none focus:border-primary"
              />
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-hidden">
            {(
              [
                ...(showSimple ? (["simple"] as const) : []),
                ...(showCombo ? (["combo"] as const) : []),
                ...(showSystem ? (["index", "market"] as const) : []),
                ...(showColor ? (["color"] as const) : []),
              ] as ReadonlyArray<"simple" | "combo" | "index" | "market" | "color">
            ).map(
              (key) => (
                <TabsContent
                  key={key}
                  value={key}
                  className="m-0 h-full overflow-y-auto"
                >
                  <ListTable
                    rows={filterRows(categories[key])}
                    selectedId={selectedId}
                    isColor={key === "color"}
                    isIndex={key === "index"}
                    isCombo={key === "combo"}
                    onSelect={handleSelect}
                  />
                  {key === "combo" && categories.combo.length === 0 ? (
                    <ComingSoon
                      kind="No combo lists yet"
                      detail="Create one from the toolbar's + button — pick the Combo type and check the source lists to union together."
                    />
                  ) : null}
                  {key === "color" && categories.color.length === 0 ? (
                    <ComingSoon
                      kind="No colored lists yet"
                      detail="Create one from the toolbar's + button — pick the Color type to add a tag color."
                    />
                  ) : null}
                </TabsContent>
              ),
            )}
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function ListTable({
  rows,
  selectedId,
  isColor,
  isIndex,
  isCombo,
  onSelect,
}: {
  rows: List[];
  selectedId: string | null;
  isColor: boolean;
  isIndex: boolean;
  isCombo: boolean;
  onSelect: (id: string) => void;
}): React.ReactElement {
  // Favourites — pinned to the screener's toolbar strip. Toggled per-row
  // via the star button. Stored as an ordered array of ids in
  // settings; insertion order controls the display order in the
  // toolbar, so a freshly-favourited list appears at the end of the
  // strip rather than alphabetically.
  const favouriteIds = usePrefsStore(
    (s) => s.settings.favouriteListIds,
  );
  const updateSettings = usePrefsStore((s) => s.updateSettings);
  const favSet = useMemo(() => new Set(favouriteIds), [favouriteIds]);
  const toggleFavourite = (id: string): void => {
    const next = favSet.has(id)
      ? favouriteIds.filter((x) => x !== id)
      : [...favouriteIds, id];
    updateSettings({ favouriteListIds: next });
  };
  if (rows.length === 0) {
    return (
      <div className="flex h-32 items-center justify-center text-xs text-muted-foreground">
        No lists found
      </div>
    );
  }
  const countLabel = isCombo ? "Sources" : "Symbols";
  const countFor = (list: List): string => {
    if (list.type === "system") return "—";
    if (list.type === "combo") return String((list.sourceListIds ?? []).length);
    return String(list.symbols.length);
  };
  return (
    <table className="w-full border-separate border-spacing-0">
      <thead className="sticky top-0 z-10 bg-card">
        <tr>
          <th className="h-8 w-[30px] px-3 text-[10px] font-bold uppercase text-muted-foreground" />
          {isColor ? (
            <th className="h-8 w-[30px] px-0 text-center text-[10px] font-bold uppercase text-muted-foreground">
              Col
            </th>
          ) : null}
          <th className="h-8 px-2 text-left text-[10px] font-bold uppercase text-muted-foreground">
            Name
          </th>
          <th className="h-8 w-[80px] px-3 text-right text-[10px] font-bold uppercase text-muted-foreground">
            {countLabel}
          </th>
          <th className="h-8 w-[36px] px-2 text-[10px] font-bold uppercase text-muted-foreground" />
        </tr>
      </thead>
      <tbody>
        {rows.map((list) => {
          const isSelected = selectedId === list.id;
          const isUnsupportedIndex = isIndex && !isIndexFilterSupported(list.id);
          // Inline copy is only meaningful for lists whose symbols are already
          // materialised — system lists (no symbols until a /scan) and combo
          // lists (symbols come from resolution) are skipped here. Use the
          // screener kebab "Copy filtered symbols" for those.
          const canCopyHere =
            list.type === "simple" || list.type === "color";
          return (
            <tr
              key={list.id}
              onClick={() => {
                if (isUnsupportedIndex) return;
                onSelect(list.id);
              }}
              className={cn(
                "group h-9 transition-colors",
                isUnsupportedIndex
                  ? "cursor-not-allowed opacity-50"
                  : "cursor-pointer hover:bg-muted/50",
                isSelected ? "bg-primary/5" : "",
              )}
            >
              <td className="border-b border-border/50 px-3">
                {isSelected ? (
                  <Check className="h-3.5 w-3.5 text-primary" />
                ) : null}
              </td>
              {isColor ? (
                <td className="border-b border-border/50 px-0">
                  <div
                    className="mx-auto h-2.5 w-2.5 rounded-full border border-border/50"
                    style={{ backgroundColor: list.color ?? "transparent" }}
                  />
                </td>
              ) : null}
              <td className="border-b border-border/50 px-2 text-xs font-medium">
                <span className="flex items-center gap-2">
                  {list.name}
                  {isUnsupportedIndex ? (
                    <span className="rounded-sm bg-warning/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-warning">
                      Soon
                    </span>
                  ) : null}
                </span>
              </td>
              <td className="border-b border-border/50 px-3 text-right font-tabular text-[11px] text-muted-foreground">
                {countFor(list)}
              </td>
              <td className="border-b border-border/50 px-1">
                <div className="flex items-center justify-end gap-0.5">
                  {/* Star toggle — pin to the screener's favourites
                      strip. Stays visible (not hover-only) when
                      already favourited so the user can find it
                      again to unpin. */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFavourite(list.id);
                    }}
                    title={
                      favSet.has(list.id)
                        ? "Remove from toolbar favourites"
                        : "Pin to toolbar favourites"
                    }
                    className={cn(
                      "rounded-sm p-1 transition-all hover:bg-muted hover:text-foreground",
                      favSet.has(list.id)
                        ? "text-warning"
                        : "text-muted-foreground/40 opacity-0 group-hover:opacity-100",
                    )}
                  >
                    <Star
                      className="h-3 w-3"
                      fill={favSet.has(list.id) ? "currentColor" : "none"}
                    />
                  </button>
                  {canCopyHere ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void copySymbolsToClipboard(list.symbols);
                      }}
                      title="Copy symbols (comma-separated EXCHANGE:TICKER)"
                      className="rounded-sm p-1 text-muted-foreground/40 opacity-0 transition-all hover:bg-muted hover:text-foreground group-hover:opacity-100"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                  ) : null}
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function ComingSoon({
  kind,
  detail,
}: {
  kind: string;
  detail: string;
}): React.ReactElement {
  return (
    <div className="flex h-32 flex-col items-center justify-center gap-1 px-6 text-center">
      <div className="text-xs font-medium text-foreground">{kind}</div>
      <div className="max-w-[280px] text-[11px] text-muted-foreground">
        {detail}
      </div>
    </div>
  );
}
