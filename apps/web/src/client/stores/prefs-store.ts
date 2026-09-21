/**
 * Preferences Zustand store for watchlists, column sets, condition sets, and settings.
 * Seeded with 5 built-in color lists.
 * Auto-persists changes via debounced saver.
 * Zero non-null assertions (!).
 */

import type {
  Alert,
  ChartStorage,
  ColumnSet,
  ConditionSet,
  Formula,
  List,
  Preferences,
  Settings,
} from "@terminal/shared";
import { v4 as uuidv4 } from "uuid";
import { create } from "zustand";

import { createDebouncedSaver } from "../lib/storage/prefs.js";
import { UpstoxLocalFeed } from "../feeds/upstox/upstox-local-feed.js";

const debouncedSaver = createDebouncedSaver(500);

const DEFAULT_SETTINGS: Settings = {
  wsUrl: typeof window !== "undefined"
    ? `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/feed`
    : "ws://localhost:5175/feed",
  theme: "dark",
  alertsEnabled: true,
  alertDefaultChannels: ["in_app", "sound"],
  screenerSortRefreshMs: 5_000,
  enableEodRefresh: true,
  tvEarningsOverlay: true,
  eodRefreshHourLocal: 16,
  screenerSnapshotRefreshSeconds: 10,
  favouriteListIds: [],
  feedDebugEventsEnabled: false,
};

export const DEFAULT_COLOR_LISTS: ReadonlyArray<List> = [
  { id: "color:red",    name: "Red",    type: "color", symbols: [], color: "#ef4444" },
  { id: "color:green",  name: "Green",  type: "color", symbols: [], color: "#22c55e" },
  { id: "color:yellow", name: "Yellow", type: "color", symbols: [], color: "#eab308" },
  { id: "color:blue",   name: "Blue",   type: "color", symbols: [], color: "#3b82f6" },
  { id: "color:purple", name: "Purple", type: "color", symbols: [], color: "#a855f7" },
];

export function isBuiltInColorListId(id: string): boolean {
  return id.startsWith("color:");
}

function withSeededColorLists(persisted: List[]): List[] {
  const userColorById = new Map<string, List>();
  const others: List[] = [];

  for (const l of persisted) {
    if (l.type === "color" && isBuiltInColorListId(l.id)) {
      userColorById.set(l.id, l);
    } else {
      others.push(l);
    }
  }

  const seeded = DEFAULT_COLOR_LISTS.map((tmpl) => {
    const existing = userColorById.get(tmpl.id);
    if (existing !== undefined) {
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
  charts: [],
  studyTemplates: [],
  drawingTemplates: [],
  chartTemplates: [],
  drawings: {},
};

interface PrefsActions {
  initialize: (prefs: Preferences) => void;

  // Lists
  createList: (input: Omit<List, "id" | "createdAt" | "updatedAt">) => List;
  updateList: (id: string, patch: Partial<Omit<List, "id">>) => void;
  deleteList: (id: string) => void;

  // Column sets
  createColumnSet: (input: Omit<ColumnSet, "id" | "createdAt" | "updatedAt">) => ColumnSet;
  updateColumnSet: (id: string, patch: Partial<Omit<ColumnSet, "id">>) => void;
  deleteColumnSet: (id: string) => void;

  // Settings
  updateSettings: (patch: Partial<Settings>) => void;
}

export type PrefsStore = PrefsState & PrefsActions;

const INITIAL_STATE: PrefsState = {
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

function persistCurrent(get: () => PrefsState): void {
  const current = get();
  debouncedSaver.save({
    version: 1,
    lists: current.lists,
    columnSets: current.columnSets,
    conditionSets: current.conditionSets,
    formulas: current.formulas,
    alerts: current.alerts,
    settings: current.settings,
    chartStorage: current.chartStorage,
  });
}

export const usePrefsStore = create<PrefsStore>((set, get) => ({
  ...INITIAL_STATE,

  initialize: (prefs) => {
    const mergedSettings: Settings = { ...DEFAULT_SETTINGS, ...(prefs.settings ?? {}) };
    set({
      lists: withSeededColorLists(prefs.lists ?? []),
      columnSets: prefs.columnSets ?? [],
      conditionSets: prefs.conditionSets ?? [],
      formulas: prefs.formulas ?? [],
      alerts: prefs.alerts ?? [],
      settings: mergedSettings,
      chartStorage: {
        charts: prefs.chartStorage?.charts ?? [],
        studyTemplates: prefs.chartStorage?.studyTemplates ?? [],
        drawingTemplates: prefs.chartStorage?.drawingTemplates ?? [],
        chartTemplates: prefs.chartStorage?.chartTemplates ?? [],
        drawings: prefs.chartStorage?.drawings ?? {},
      },
    });
    // Connect Upstox feed with persisted token
    if (mergedSettings.upstoxAccessToken) {
      UpstoxLocalFeed.getInstance().setToken(mergedSettings.upstoxAccessToken);
    }
  },

  createList: (input) => {
    if (input.type === "color") {
      throw new Error("Color lists are built-in (5 fixed buckets).");
    }
    const now = new Date().toISOString();
    const list: List = {
      id: uid(),
      ...input,
      createdAt: now,
      updatedAt: now,
    };
    set((state) => ({ lists: [...state.lists, list] }));
    persistCurrent(get);
    return list;
  },

  updateList: (id, patch) => {
    const now = new Date().toISOString();
    set((state) => ({
      lists: state.lists.map((l) => {
        if (l.id !== id) return l;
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
    persistCurrent(get);
  },

  deleteList: (id) => {
    if (isBuiltInColorListId(id)) return;
    set((state) => ({ lists: state.lists.filter((l) => l.id !== id) }));
    persistCurrent(get);
  },

  createColumnSet: (input) => {
    const now = new Date().toISOString();
    const cs: ColumnSet = {
      id: uid(),
      ...input,
      createdAt: now,
      updatedAt: now,
    };
    set((state) => ({ columnSets: [...state.columnSets, cs] }));
    persistCurrent(get);
    return cs;
  },

  updateColumnSet: (id, patch) => {
    const now = new Date().toISOString();
    set((state) => ({
      columnSets: state.columnSets.map((c) =>
        c.id === id ? { ...c, ...patch, updatedAt: now } : c,
      ),
    }));
    persistCurrent(get);
  },

  deleteColumnSet: (id) => {
    set((state) => ({
      columnSets: state.columnSets.filter((c) => c.id !== id),
    }));
    persistCurrent(get);
  },

  updateSettings: (patch) => {
    set((state) => ({ settings: { ...state.settings, ...patch } }));
    persistCurrent(get);
    // Keep Upstox feed in sync when token changes
    if (patch.upstoxAccessToken !== undefined) {
      UpstoxLocalFeed.getInstance().setToken(patch.upstoxAccessToken ?? "");
    }
  },
}));
