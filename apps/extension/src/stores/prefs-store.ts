/**
 * Non-layout slice of prefs.json — Zustand store for lists, columnSets,
 * conditionSets, formulas, alerts, and settings.
 *
 * The layout slice lives in `layout-store.ts` (separate concern, complex
 * tree mutations). Both stores feed `prefs-sync.ts`, which assembles a full
 * `Preferences` object on every change and pushes it to the FSA-backed saver.
 *
 * The point of having a dedicated store (rather than reading prefs.json on
 * every render) is so widgets can `const lists = usePrefsStore(s => s.lists)`
 * and re-render on lists CRUD without juggling debounced saves themselves.
 */

import type {
  Alert,
  ChartStorage,
  ChartStorageChartTemplate,
  ChartStorageDrawingTemplate,
  ChartStorageLayout,
  ChartStorageLineToolsEntry,
  ChartStorageStudyTemplate,
  ColumnSet,
  ConditionSet,
  Formula,
  List,
  Preferences,
  Settings,
} from "@terminal/shared";
import { v4 as uuidv4 } from "uuid";
import { create } from "zustand";

import { DEFAULT_WS_URL } from "../lib/protocol.js";

const DEFAULT_SETTINGS: Settings = {
  wsUrl: DEFAULT_WS_URL,
  theme: "dark",
  alertsEnabled: true,
  alertDefaultChannels: ["in_app", "sound"],
  screenerSortRefreshMs: 5_000,
  enableEodRefresh: true,
  eodRefreshHourLocal: 16,
  eodRefreshMarkets: ["india-nse", "india-bse", "america-nasdaq", "america-nyse"],
  screenerSnapshotRefreshSeconds: 10,
  favouriteListIds: [],
  kiteNotifyOnOrderUpdate: true,
  kiteOrderPollSeconds: 2,
};

/**
 * Built-in color lists — five fixed buckets, seeded automatically on every
 * boot. Users can add/remove symbols (the ribbon UI does that), but cannot
 * create new color lists, rename them, copy them, or delete them. The IDs
 * are stable strings so prefs.json round-trips cleanly across reinstalls.
 *
 * Order, names, and hex values mirror terminal-data's webapp 1:1 (Tailwind
 * `*-500` swatches): red / green / yellow / blue / purple. Match matters
 * because users moving between the two see the same flag colours.
 */
export const DEFAULT_COLOR_LISTS: ReadonlyArray<List> = [
  { id: "color:red",    name: "Red",    type: "color", symbols: [], color: "#ef4444" },
  { id: "color:green",  name: "Green",  type: "color", symbols: [], color: "#22c55e" },
  { id: "color:yellow", name: "Yellow", type: "color", symbols: [], color: "#eab308" },
  { id: "color:blue",   name: "Blue",   type: "color", symbols: [], color: "#3b82f6" },
  { id: "color:purple", name: "Purple", type: "color", symbols: [], color: "#a855f7" },
];

/** True if `id` matches one of the seeded built-in color list ids. */
export function isBuiltInColorListId(id: string): boolean {
  return id.startsWith("color:");
}

/**
 * Merge the user's persisted lists with the five built-in color lists. If a
 * color list id is already present (carrying user symbol assignments), keep
 * the user's copy and skip the seed; otherwise prepend the seed entry. The
 * order is: built-in colors first (always in the same order), then user
 * lists in their saved order.
 *
 * Migration: a previous build seeded a sixth bucket `color:orange`. We've
 * since standardised on red/green/yellow/blue/purple to match the
 * terminal-data webapp. Any persisted `color:orange` list is folded into
 * `color:red` (deduped against existing red members) and dropped from the
 * resulting array — so users keep all their tagged symbols, just under a
 * different swatch.
 */
function withSeededColorLists(persisted: List[]): List[] {
  const userColorById = new Map<string, List>();
  const others: List[] = [];
  let orphanedOrange: List | null = null;
  for (const l of persisted) {
    if (l.id === "color:orange" && l.type === "color") {
      orphanedOrange = l;
      continue;
    }
    if (l.type === "color" && isBuiltInColorListId(l.id)) {
      userColorById.set(l.id, l);
    } else {
      others.push(l);
    }
  }
  // Fold orange → red.
  if (orphanedOrange !== null && orphanedOrange.symbols.length > 0) {
    const red = userColorById.get("color:red");
    const merged = new Set(red?.symbols ?? []);
    for (const s of orphanedOrange.symbols) merged.add(s);
    userColorById.set("color:red", {
      id: "color:red",
      name: "Red",
      type: "color",
      color: "#ef4444",
      symbols: [...merged],
    });
  }
  const seeded = DEFAULT_COLOR_LISTS.map((tmpl) => {
    const existing = userColorById.get(tmpl.id);
    if (existing !== undefined) {
      // Preserve user-added symbols; refresh visual fields from template so
      // we can rename / re-tint without a migration.
      return {
        ...existing,
        name: tmpl.name,
        color: tmpl.color,
        type: "color" as const,
      };
    }
    return { ...tmpl };
  });
  return [...seeded, ...others];
}

interface PrefsState {
  lists: List[];
  columnSets: ColumnSet[];
  conditionSets: ConditionSet[];
  formulas: Formula[];
  alerts: Alert[];
  settings: Settings;
  chartStorage: ChartStorage;
}

const EMPTY_CHART_STORAGE: ChartStorage = {
  layouts: [],
  studyTemplates: [],
  drawingTemplates: [],
  chartTemplates: [],
  lineToolsAndGroups: [],
};

interface PrefsActions {
  /** Hydrate from a loaded Preferences object (called once at boot). */
  initialize: (prefs: Preferences) => void;

  // Lists
  createList: (input: Omit<List, "id" | "createdAt" | "updatedAt">) => List;
  updateList: (id: string, patch: Partial<Omit<List, "id">>) => void;
  deleteList: (id: string) => void;

  // Column sets
  createColumnSet: (
    input: Omit<ColumnSet, "id" | "createdAt" | "updatedAt">,
  ) => ColumnSet;
  updateColumnSet: (
    id: string,
    patch: Partial<Omit<ColumnSet, "id">>,
  ) => void;
  deleteColumnSet: (id: string) => void;

  // Alerts
  createAlert: (input: Omit<Alert, "id" | "createdAt" | "updatedAt">) => Alert;
  updateAlert: (id: string, patch: Partial<Omit<Alert, "id">>) => void;
  deleteAlert: (id: string) => void;
  /**
   * Bump `triggerCount` + `lastTriggeredAt` after a fire. Returns the
   * post-update Alert so the SW alert-runner can persist it without a
   * second store read.
   *
   * `scope` controls the `once`→`triggered` auto-archive: a `"symbol"`
   * scope (the default) flips a once-frequency alert to `triggered` so
   * it stops re-arming. A `"list"` scope skips that flip — list alerts
   * track per-symbol fired state in the runner and stay `active` so
   * other members keep evaluating.
   */
  recordAlertFired: (
    id: string,
    opts?: { scope?: "symbol" | "list" },
  ) => Alert | null;

  // Settings
  updateSettings: (patch: Partial<Settings>) => void;

  // ── TradingView chart storage (save/load adapter backing) ────────
  // The TV chart's Save / Load dialog calls these via the chart
  // iframe's bridge. Each entry round-trips an opaque content string
  // — TV serializes whatever it wants in there (drawings, indicators,
  // pane layout, etc.) and we hand it back verbatim on load.
  chartStorageSaveLayout: (
    layout: Omit<ChartStorageLayout, "id" | "modified"> & { id?: string },
  ) => string;
  chartStorageRemoveLayout: (id: string) => void;
  chartStorageSaveStudyTemplate: (template: ChartStorageStudyTemplate) => void;
  chartStorageRemoveStudyTemplate: (name: string) => void;
  chartStorageSaveDrawingTemplate: (
    template: ChartStorageDrawingTemplate,
  ) => void;
  chartStorageRemoveDrawingTemplate: (toolName: string, name: string) => void;
  chartStorageSaveChartTemplate: (template: ChartStorageChartTemplate) => void;
  chartStorageRemoveChartTemplate: (name: string) => void;
  chartStorageSaveLineTools: (entry: ChartStorageLineToolsEntry) => void;
  chartStorageRemoveLineTools: (key: string) => void;
}

export type PrefsStore = PrefsState & PrefsActions;

const INITIAL_STATE: PrefsState = {
  // Seed even before initialize() — so a fresh sidepanel before prefs.json
  // hydrates already shows the five color buckets in the picker / ribbon.
  lists: withSeededColorLists([]),
  columnSets: [],
  conditionSets: [],
  formulas: [],
  alerts: [],
  settings: { ...DEFAULT_SETTINGS },
  chartStorage: { ...EMPTY_CHART_STORAGE },
};

function uid(): string {
  return uuidv4().slice(0, 8);
}

/**
 * Repair a TradingView chart-content blob in place by neutralizing
 * the values that would throw on the next `loadChart`. The bug is a
 * race in TV's serializer that emits the literal string `"undefined"`
 * (or buries it inside a double-encoded JSON-in-string) when a study
 * is mid-load — on reload TV calls `JSON.parse(thatField)` and
 * crashes with `SyntaxError: "undefined" is not valid JSON`.
 *
 * Strategy: parse, walk the tree, replace any string equal to
 * `"undefined"` with `null`. Strings that look like JSON sub-
 * documents (start with `{` / `[`) are recursively parsed, repaired,
 * and re-stringified so deeply nested cases are caught too.
 *
 * Returns the repaired JSON-string, or `null` if the outer content
 * itself can't be parsed at all (no salvage possible).
 */
export function repairChartContent(content: unknown): string | null {
  if (typeof content !== "string" || content === "") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }
  const repaired = scrubUndefinedStrings(parsed);
  try {
    return JSON.stringify(repaired);
  } catch {
    return null;
  }
}

function scrubUndefinedStrings(node: unknown): unknown {
  if (typeof node === "string") {
    if (node === "undefined") return null;
    const trimmed = node.trim();
    if (
      trimmed.length > 0 &&
      (trimmed.charAt(0) === "{" || trimmed.charAt(0) === "[")
    ) {
      try {
        const inner = JSON.parse(node);
        const innerRepaired = scrubUndefinedStrings(inner);
        return JSON.stringify(innerRepaired);
      } catch {
        return node;
      }
    }
    return node;
  }
  if (Array.isArray(node)) {
    return node.map((v) => scrubUndefinedStrings(v));
  }
  if (typeof node === "object" && node !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      out[k] = scrubUndefinedStrings(v);
    }
    return out;
  }
  return node;
}

export const usePrefsStore = create<PrefsStore>((set) => ({
  ...INITIAL_STATE,

  initialize: (prefs) => {
    // Defensive against legacy prefs.json blobs that pre-date a slice
    // (e.g. user upgrades from a pre-alerts build → `prefs.alerts` is
    // undefined). `??` falls back to an empty array per slice so every
    // consumer can rely on `.filter()` / `.map()` without optional
    // chaining noise.
    const rawLayouts = prefs.chartStorage?.layouts ?? [];
    const goodLayouts: ChartStorageLayout[] = [];
    for (const l of rawLayouts) {
      const repaired = repairChartContent(l.content);
      if (repaired === null) {
        console.warn(
          `[prefs] dropping unrepairable chart layout on load: id=${l.id} name=${l.name}`,
        );
        continue;
      }
      if (repaired !== l.content) {
        console.log(
          `[prefs] repaired chart layout on load: id=${l.id} name=${l.name} ` +
            `(was ${l.content.length}B, now ${repaired.length}B)`,
        );
        goodLayouts.push({ ...l, content: repaired });
      } else {
        goodLayouts.push(l);
      }
    }
    set({
      lists: withSeededColorLists(prefs.lists ?? []),
      columnSets: prefs.columnSets ?? [],
      conditionSets: prefs.conditionSets ?? [],
      formulas: prefs.formulas ?? [],
      alerts: prefs.alerts ?? [],
      settings: { ...DEFAULT_SETTINGS, ...(prefs.settings ?? {}) },
      chartStorage: {
        layouts: goodLayouts,
        studyTemplates: prefs.chartStorage?.studyTemplates ?? [],
        drawingTemplates: prefs.chartStorage?.drawingTemplates ?? [],
        chartTemplates: prefs.chartStorage?.chartTemplates ?? [],
        lineToolsAndGroups: prefs.chartStorage?.lineToolsAndGroups ?? [],
      },
    });
  },

  createList: (input) => {
    // Color lists are not user-creatable — there are exactly five, seeded
    // at boot. Reject the attempt loudly so callers know to use the ribbon
    // affordance instead of the editor.
    if (input.type === "color") {
      throw new Error(
        "Color lists are built-in (5 fixed buckets) — use the row ribbon to tag symbols.",
      );
    }
    const now = new Date().toISOString();
    const list: List = {
      id: uid(),
      ...input,
      createdAt: now,
      updatedAt: now,
    };
    set((state) => ({ lists: [...state.lists, list] }));
    return list;
  },

  updateList: (id, patch) => {
    const now = new Date().toISOString();
    set((state) => ({
      lists: state.lists.map((l) => {
        if (l.id !== id) return l;
        // Built-in color lists: only `symbols` is mutable. Strip out anything
        // else — name, color, type are managed by the seed template.
        if (isBuiltInColorListId(l.id)) {
          return {
            ...l,
            symbols: Array.isArray(patch.symbols) ? patch.symbols : l.symbols,
            updatedAt: now,
          };
        }
        return { ...l, ...patch, updatedAt: now };
      }),
    }));
  },

  deleteList: (id) => {
    // Built-in color lists cannot be deleted — silently ignore the call so
    // the kebab "Delete list" entry can stay disabled in the UI without us
    // also needing to special-case the action wiring.
    if (isBuiltInColorListId(id)) return;
    set((state) => ({ lists: state.lists.filter((l) => l.id !== id) }));
  },

  // ─── Column sets ─────────────────────────────────────────────────

  createColumnSet: (input) => {
    const now = new Date().toISOString();
    const cs: ColumnSet = {
      id: uid(),
      ...input,
      createdAt: now,
      updatedAt: now,
    };
    set((state) => ({ columnSets: [...state.columnSets, cs] }));
    return cs;
  },

  updateColumnSet: (id, patch) => {
    const now = new Date().toISOString();
    set((state) => ({
      columnSets: state.columnSets.map((c) =>
        c.id === id ? { ...c, ...patch, updatedAt: now } : c,
      ),
    }));
  },

  deleteColumnSet: (id) => {
    set((state) => ({
      columnSets: state.columnSets.filter((c) => c.id !== id),
    }));
  },

  // ─── Alerts ──────────────────────────────────────────────────────

  createAlert: (input) => {
    const now = new Date().toISOString();
    const alert: Alert = {
      id: uid(),
      ...input,
      createdAt: now,
      updatedAt: now,
      triggerCount: 0,
    };
    set((state) => ({ alerts: [...state.alerts, alert] }));
    return alert;
  },

  updateAlert: (id, patch) => {
    const now = new Date().toISOString();
    set((state) => ({
      alerts: state.alerts.map((a) =>
        a.id === id ? { ...a, ...patch, updatedAt: now } : a,
      ),
    }));
  },

  deleteAlert: (id) => {
    set((state) => ({ alerts: state.alerts.filter((a) => a.id !== id) }));
  },

  recordAlertFired: (id, opts) => {
    const now = new Date().toISOString();
    const scope = opts?.scope ?? "symbol";
    let updated: Alert | null = null;
    set((state) => ({
      alerts: state.alerts.map((a) => {
        if (a.id !== id) return a;
        const next: Alert = {
          ...a,
          lastTriggeredAt: now,
          triggerCount: (a.triggerCount ?? 0) + 1,
          updatedAt: now,
          // Auto-transition to "triggered" for the once-frequency case
          // on symbol alerts. List alerts (scope="list") track per-symbol
          // fired state in the runner and stay active so other members
          // keep evaluating.
          status:
            scope === "symbol" && a.frequency === "once"
              ? "triggered"
              : a.status,
        };
        updated = next;
        return next;
      }),
    }));
    return updated;
  },

  updateSettings: (patch) => {
    set((state) => ({ settings: { ...state.settings, ...patch } }));
  },

  // ── Chart storage ────────────────────────────────────────────────

  chartStorageSaveLayout: (layout) => {
    const id = layout.id ?? uid();
    const next: ChartStorageLayout = {
      id,
      name: layout.name,
      symbol: layout.symbol,
      resolution: layout.resolution,
      content: layout.content,
      modified: Date.now(),
    };
    set((state) => {
      const existing = state.chartStorage.layouts.findIndex(
        (l) => l.id === id,
      );
      const layouts =
        existing === -1
          ? [...state.chartStorage.layouts, next]
          : state.chartStorage.layouts.map((l, i) =>
              i === existing ? next : l,
            );
      return { chartStorage: { ...state.chartStorage, layouts } };
    });
    return id;
  },

  chartStorageRemoveLayout: (id) => {
    set((state) => ({
      chartStorage: {
        ...state.chartStorage,
        layouts: state.chartStorage.layouts.filter((l) => l.id !== id),
      },
    }));
  },

  chartStorageSaveStudyTemplate: (template) => {
    set((state) => {
      const others = state.chartStorage.studyTemplates.filter(
        (t) => t.name !== template.name,
      );
      return {
        chartStorage: {
          ...state.chartStorage,
          studyTemplates: [...others, template],
        },
      };
    });
  },

  chartStorageRemoveStudyTemplate: (name) => {
    set((state) => ({
      chartStorage: {
        ...state.chartStorage,
        studyTemplates: state.chartStorage.studyTemplates.filter(
          (t) => t.name !== name,
        ),
      },
    }));
  },

  chartStorageSaveDrawingTemplate: (template) => {
    set((state) => {
      const others = state.chartStorage.drawingTemplates.filter(
        (t) =>
          !(t.toolName === template.toolName && t.name === template.name),
      );
      return {
        chartStorage: {
          ...state.chartStorage,
          drawingTemplates: [...others, template],
        },
      };
    });
  },

  chartStorageRemoveDrawingTemplate: (toolName, name) => {
    set((state) => ({
      chartStorage: {
        ...state.chartStorage,
        drawingTemplates: state.chartStorage.drawingTemplates.filter(
          (t) => !(t.toolName === toolName && t.name === name),
        ),
      },
    }));
  },

  chartStorageSaveChartTemplate: (template) => {
    set((state) => {
      const others = (state.chartStorage.chartTemplates ?? []).filter(
        (t) => t.name !== template.name,
      );
      return {
        chartStorage: {
          ...state.chartStorage,
          chartTemplates: [...others, template],
        },
      };
    });
  },
  chartStorageRemoveChartTemplate: (name) => {
    set((state) => ({
      chartStorage: {
        ...state.chartStorage,
        chartTemplates: (state.chartStorage.chartTemplates ?? []).filter(
          (t) => t.name !== name,
        ),
      },
    }));
  },
  chartStorageSaveLineTools: (entry) => {
    set((state) => {
      const others = (state.chartStorage.lineToolsAndGroups ?? []).filter(
        (e) => e.key !== entry.key,
      );
      return {
        chartStorage: {
          ...state.chartStorage,
          lineToolsAndGroups: [...others, entry],
        },
      };
    });
  },
  chartStorageRemoveLineTools: (key) => {
    set((state) => ({
      chartStorage: {
        ...state.chartStorage,
        lineToolsAndGroups: (state.chartStorage.lineToolsAndGroups ?? []).filter(
          (e) => e.key !== key,
        ),
      },
    }));
  },
}));

/** Build a Preferences object from the store + an externally-supplied layout. */
export function serializePrefs(
  store: PrefsState,
  layout: Preferences["layout"],
): Preferences {
  return {
    version: 1,
    lists: store.lists,
    columnSets: store.columnSets,
    conditionSets: store.conditionSets,
    formulas: store.formulas,
    alerts: store.alerts,
    layout,
    settings: store.settings,
    chartStorage: store.chartStorage,
  };
}
