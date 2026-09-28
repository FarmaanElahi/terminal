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
  QuickSlotGroup,
  QuickSlotItem,
  QuickSlotKey,
  Settings,
} from "@terminal/shared";
import { v4 as uuidv4 } from "uuid";
import { create } from "zustand";

import { createDebouncedSaver } from "../lib/storage/prefs.js";
import { syncManager } from "../lib/sync/sync-manager.js";

const debouncedSaver = createDebouncedSaver(500);

export function normalizeQuickSlotSettings(settings: Settings): Settings {
  let groups = settings.quickSlotGroups;

  // Migration: if quickSlotGroups is undefined or empty, but quickSlots has entries:
  if (!groups || groups.length === 0) {
    const legacySlots = settings.quickSlots ?? {};
    const slots: QuickSlotItem[] = [];
    for (const [k, listId] of Object.entries(legacySlots)) {
      if (listId) {
        slots.push({ key: k as QuickSlotKey, listId });
      }
    }
    groups = [
      {
        id: "group-turnover",
        name: "Turnover",
        slots,
      },
    ];
  }

  // Derive flat quickSlots map from groups
  const flatSlots: Partial<Record<QuickSlotKey, string>> = {};
  for (const group of groups) {
    for (const slot of group.slots) {
      if (slot.listId) {
        flatSlots[slot.key] = slot.listId;
      }
    }
  }

  return {
    ...settings,
    quickSlotGroups: groups,
    quickSlots: flatSlots,
  };
}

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
  quickSlotGroups: [
    {
      id: "group-turnover",
      name: "Turnover",
      slots: [],
    },
  ],
  quickSlots: {},
  journalPrivacyMode: false,
  journalPnlProfile: "gross",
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
  const snapshot: Preferences = {
    version: 1,
    lists: current.lists,
    columnSets: current.columnSets,
    conditionSets: current.conditionSets,
    formulas: current.formulas,
    alerts: current.alerts,
    settings: current.settings,
    chartStorage: current.chartStorage,
  };
  debouncedSaver.save(snapshot);

  // NOTE: chartStorage (TradingView drawings & indicator templates) is kept strictly local
  // in IndexedDB/localStorage for now until realtime charts are integrated. We omit it from the
  // cloud sync payload to keep payloads sub-5KB. We will add it back when needed.
  const { chartStorage: _omitted, ...cloudPayload } = snapshot;
  syncManager.schedulePreferencesPush(cloudPayload as Preferences);
}

export const usePrefsStore = create<PrefsStore>((set, get) => ({
  ...INITIAL_STATE,

  initialize: (prefs) => {
    const rawSettings: Settings = { ...DEFAULT_SETTINGS, ...(prefs.settings ?? {}) };
    const mergedSettings = normalizeQuickSlotSettings(rawSettings);
    set({
      lists: withSeededColorLists(prefs.lists ?? []),
      columnSets: prefs.columnSets ?? [],
      conditionSets: prefs.conditionSets ?? [],
      formulas: prefs.formulas ?? [],
      alerts: prefs.alerts ?? [],
      settings: mergedSettings,
      // If server does not provide chartStorage, preserve existing local drawings & templates
      chartStorage: prefs.chartStorage
        ? {
            charts: prefs.chartStorage.charts ?? [],
            studyTemplates: prefs.chartStorage.studyTemplates ?? [],
            drawingTemplates: prefs.chartStorage.drawingTemplates ?? [],
            chartTemplates: prefs.chartStorage.chartTemplates ?? [],
            drawings: prefs.chartStorage.drawings ?? {},
          }
        : get().chartStorage,
    });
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
    set((state) => {
      let nextSettings = { ...state.settings, ...patch };
      if (patch.quickSlotGroups !== undefined || patch.quickSlots !== undefined) {
        nextSettings = normalizeQuickSlotSettings(nextSettings);
      }
      return { settings: nextSettings };
    });
    persistCurrent(get);
  },
}));
