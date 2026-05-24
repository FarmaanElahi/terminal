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

/**
 * Repair a TradingView chart-content blob by stripping the values
 * that would throw on the next `loadChart`. TV occasionally embeds
 * the literal string `"undefined"` inside a study's serialized state
 * — usually a race where `widget.save()` runs mid-load. On the next
 * session TV calls `JSON.parse(thatField)` and crashes with
 * `SyntaxError: "undefined" is not valid JSON`.
 *
 * The fix is done at the (de)serialization layer, not by string
 * surgery: parse the content, then re-stringify with a replacer
 * that maps `undefined` / `"undefined"` to `null`. The replacer
 * also handles TV's double-encoded JSON-in-string fields by
 * detecting strings that begin with `{` or `[`, recursively re-
 * stringifying through itself, and inlining the result.
 *
 * Returns the repaired JSON string, or the original input if the
 * outer JSON can't be parsed (no salvage possible).
 */
export function repairChartContent(content: string): string {
  if (typeof content !== "string" || content === "") return content;
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    // Outer content itself is unparseable (e.g. literal "undefined")
    // — no salvage; return empty so the caller can drop / blank.
    return "";
  }
  try {
    return JSON.stringify(parsed, undefinedScrubber);
  } catch {
    return content;
  }
}

function undefinedScrubber(_key: string, value: unknown): unknown {
  if (value === undefined) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.toLowerCase() === "undefined") return null;
    if (
      trimmed.length > 0 &&
      (trimmed.charAt(0) === "{" || trimmed.charAt(0) === "[")
    ) {
      try {
        // Nested JSON-in-string (TV double-encodes some sub-docs) —
        // round-trip it through the same replacer so the scrub runs
        // at every depth.
        const inner = JSON.parse(value);
        return JSON.stringify(inner, undefinedScrubber);
      } catch {
        // Looked like JSON but didn't parse — likely contains a bare
        // `undefined` token. Null it out so a later JSON.parse on
        // this field doesn't crash.
        return null;
      }
    }
  }
  return value;
}

/**
 * Walk a ChartStorage snapshot and run every chart's `.content`
 * string through `repairChartContent`. Used at both the load and
 * save boundaries with the iframe so the in-memory adapter never
 * sees blobs that TV's loadChart would throw on.
 */
export function repairChartStorage(cs: ChartStorage): ChartStorage {
  return {
    ...cs,
    charts: cs.charts.map((c) => ({ ...c, content: repairChartContent(c.content) })),
  };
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

  // ── TradingView chart storage ────────────────────────────────────
  // The iframe's save/load adapter holds the whole chartStorage
  // snapshot in memory and flushes it back here ≤ 1×/s via the chart
  // bridge. We persist it wholesale rather than mutating individual
  // entries from the parent.
  setChartStorage: (next: ChartStorage) => void;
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

export const usePrefsStore = create<PrefsStore>((set) => ({
  ...INITIAL_STATE,

  initialize: (prefs) => {
    // Defensive against legacy prefs.json blobs that pre-date a slice
    // (e.g. user upgrades from a pre-alerts build → `prefs.alerts` is
    // undefined). `??` falls back to an empty array per slice so every
    // consumer can rely on `.filter()` / `.map()` without optional
    // chaining noise.
    set({
      lists: withSeededColorLists(prefs.lists ?? []),
      columnSets: prefs.columnSets ?? [],
      conditionSets: prefs.conditionSets ?? [],
      formulas: prefs.formulas ?? [],
      alerts: prefs.alerts ?? [],
      settings: { ...DEFAULT_SETTINGS, ...(prefs.settings ?? {}) },
      chartStorage: {
        charts: prefs.chartStorage?.charts ?? [],
        studyTemplates: prefs.chartStorage?.studyTemplates ?? [],
        drawingTemplates: prefs.chartStorage?.drawingTemplates ?? [],
        chartTemplates: prefs.chartStorage?.chartTemplates ?? [],
        drawings: prefs.chartStorage?.drawings ?? {},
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

  setChartStorage: (next) => {
    set({ chartStorage: next });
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
