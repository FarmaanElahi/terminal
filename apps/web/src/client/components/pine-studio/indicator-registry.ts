/**
 * Dynamic Indicator Registry (In-Memory / LocalStorage)
 *
 * Maintains user custom indicators, compiles them at runtime,
 * and persists scripts across page reloads.
 */
import {
  compilePineScript,
  DEFAULT_PINE_TEMPLATE,
  BREAKOUT_TURNOVER_TEMPLATE,
  extractIndicatorName,
  sanitizeIndicatorId,
  type CompilationResult,
} from "./pine-transpiler-service";

export interface CustomIndicatorRecord {
  id: string;
  name: string;
  source: string;
  factory?: (PineJS: any) => any;
  isActive: boolean;
  lastCompilation?: CompilationResult;
  updatedAt: number;
}

interface SerializedIndicatorRecord {
  id: string;
  name: string;
  source: string;
  isActive: boolean;
  updatedAt: number;
}

export const STORAGE_KEY = "tradingview_dynamic_pine_indicators_v1";

type Listener = () => void;

export class DynamicIndicatorRegistry {
  private records: Map<string, CustomIndicatorRecord> = new Map();
  private listeners: Set<Listener> = new Set();
  private storageKey: string;

  constructor(storageKey: string = STORAGE_KEY) {
    this.storageKey = storageKey;
    this.init();
  }

  /**
   * Initialize registry from localStorage or load default template.
   */
  public init(): void {
    let loaded: SerializedIndicatorRecord[] = [];

    if (typeof window !== "undefined" && window.localStorage) {
      try {
        const raw = window.localStorage.getItem(this.storageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            loaded = parsed;
          }
        }
      } catch (err) {
        console.warn("[IndicatorRegistry] Error reading localStorage:", err);
      }
    }

    this.records.clear();

    if (loaded.length === 0) {
      // Seed with default Pine Script template
      const defaultName = extractIndicatorName(DEFAULT_PINE_TEMPLATE, "Dynamic Trend Ribbon");
      const defaultId = sanitizeIndicatorId(defaultName);
      const compilation = compilePineScript(DEFAULT_PINE_TEMPLATE, defaultId, defaultName);

      const defaultRecord: CustomIndicatorRecord = {
        id: defaultId,
        name: defaultName,
        source: DEFAULT_PINE_TEMPLATE,
        factory: compilation.indicatorFactory,
        isActive: true,
        lastCompilation: compilation,
        updatedAt: Date.now(),
      };

      // Seed with Breakout 5% & 100Cr turnover indicator
      const breakoutName = extractIndicatorName(BREAKOUT_TURNOVER_TEMPLATE, "Breakout: 5% & >100Cr Turnover");
      const breakoutId = sanitizeIndicatorId(breakoutName);
      const breakoutComp = compilePineScript(BREAKOUT_TURNOVER_TEMPLATE, breakoutId, breakoutName);

      const breakoutRecord: CustomIndicatorRecord = {
        id: breakoutId,
        name: breakoutName,
        source: BREAKOUT_TURNOVER_TEMPLATE,
        factory: breakoutComp.indicatorFactory,
        isActive: true,
        lastCompilation: breakoutComp,
        updatedAt: Date.now(),
      };

      this.records.set(defaultId, defaultRecord);
      this.records.set(breakoutId, breakoutRecord);
      this.persist();
    } else {
      // Recompile each persisted script to rehydrate the runtime factory function
      for (const item of loaded) {
        if (!item || !item.source) continue;
        const comp = compilePineScript(item.source, item.id, item.name);
        const record: CustomIndicatorRecord = {
          id: item.id,
          name: item.name || comp.name,
          source: item.source,
          factory: comp.indicatorFactory,
          isActive: item.isActive ?? true,
          lastCompilation: comp,
          updatedAt: item.updatedAt || Date.now(),
        };
        this.records.set(item.id, record);
      }
    }
  }

  /**
   * Get all registered indicators.
   */
  public getAll(): CustomIndicatorRecord[] {
    return Array.from(this.records.values());
  }

  /**
   * Get all active indicators with compiled factories.
   */
  public getActive(): CustomIndicatorRecord[] {
    return this.getAll().filter((r) => r.isActive && typeof r.factory === "function");
  }

  /**
   * Get all factories for active indicators ready for custom_indicators_getter.
   */
  public getActiveFactories(): ((PineJS: any) => any)[] {
    return this.getActive()
      .map((r) => r.factory)
      .filter((f): f is (PineJS: any) => any => typeof f === "function");
  }

  /**
   * Get an indicator record by ID.
   */
  public get(id: string): CustomIndicatorRecord | undefined {
    return this.records.get(id);
  }

  /**
   * Save or update an indicator script.
   */
  public save(item: {
    id?: string;
    name?: string;
    source: string;
    isActive?: boolean;
  }): { record: CustomIndicatorRecord; compilation: CompilationResult } {
    const rawSource = item.source || "";
    const extractedName = extractIndicatorName(rawSource, "Custom Indicator");
    const name = item.name?.trim() || extractedName;
    const id = item.id?.trim() || sanitizeIndicatorId(name);

    // Compile with Transpiler Service
    const compilation = compilePineScript(rawSource, id, name);

    const existing = this.records.get(id);
    const updatedRecord: CustomIndicatorRecord = {
      id,
      name,
      source: rawSource,
      factory: compilation.indicatorFactory || existing?.factory,
      isActive: item.isActive !== undefined ? item.isActive : (existing?.isActive ?? true),
      lastCompilation: compilation,
      updatedAt: Date.now(),
    };

    this.records.set(id, updatedRecord);
    this.persist();
    this.notify();

    return { record: updatedRecord, compilation };
  }

  /**
   * Remove an indicator by ID.
   */
  public remove(id: string): boolean {
    const existed = this.records.delete(id);
    if (existed) {
      this.persist();
      this.notify();
    }
    return existed;
  }

  /**
   * Toggle or set active status of an indicator.
   */
  public setActive(id: string, isActive: boolean): void {
    const record = this.records.get(id);
    if (record && record.isActive !== isActive) {
      record.isActive = isActive;
      record.updatedAt = Date.now();
      this.persist();
      this.notify();
    }
  }

  /**
   * Subscribe to registry changes.
   */
  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch (e) {
        console.error("[IndicatorRegistry] Listener error:", e);
      }
    }
  }

  /**
   * Persist current indicators to localStorage.
   */
  public persist(): void {
    if (typeof window === "undefined" || !window.localStorage) return;

    try {
      const serializable: SerializedIndicatorRecord[] = Array.from(this.records.values()).map(
        (rec) => ({
          id: rec.id,
          name: rec.name,
          source: rec.source,
          isActive: rec.isActive,
          updatedAt: rec.updatedAt,
        })
      );
      window.localStorage.setItem(this.storageKey, JSON.stringify(serializable));
    } catch (err) {
      console.warn("[IndicatorRegistry] Error writing to localStorage:", err);
    }
  }

  /**
   * Reset registry to default template.
   */
  public resetToDefaults(): void {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.removeItem(this.storageKey);
    }
    this.init();
    this.notify();
  }
}

// Global shared singleton
export const indicatorRegistry = new DynamicIndicatorRegistry();
