import type { ChartHost, SymbolChangePayload } from "./types.js";

/**
 * Registry and dispatcher for ChartHost implementations.
 * Enables platform/broker-agnostic symbol dispatching across all open tabs.
 */
export class ChartHostRegistry {
  private hosts = new Map<string, ChartHost>();
  private lastDispatched = new Map<string, { key: string; time: number }>();

  /**
   * Register a new chart host.
   */
  register(host: ChartHost): void {
    this.hosts.set(host.id, host);
  }

  /**
   * Unregister an existing chart host by ID.
   */
  unregister(hostId: string): boolean {
    return this.hosts.delete(hostId);
  }

  /**
   * Retrieve a chart host by ID.
   */
  get(hostId: string): ChartHost | undefined {
    return this.hosts.get(hostId);
  }

  /**
   * List all registered chart hosts.
   */
  getAll(): ChartHost[] {
    return Array.from(this.hosts.values());
  }

  /**
   * Dispatch symbol change to matching open tabs.
   * If hostId is provided, only that specific host will be queried and executed.
   * Otherwise, all hosts capable of handling the payload will be invoked.
   */
  async dispatchSymbolChange(payload: SymbolChangePayload, hostId?: string): Promise<void> {
    const targets = hostId
      ? [this.hosts.get(hostId)].filter((h): h is ChartHost => h !== undefined)
      : this.getAll();

    for (const host of targets) {
      if (!host.canHandle(payload)) continue;

      const dedupeKey = `${payload.symbol}|${payload.external_kite_symbol ?? ""}`;
      const now = Date.now();
      const last = this.lastDispatched.get(host.id);
      if (last && last.key === dedupeKey && now - last.time < 300) {
        continue;
      }
      this.lastDispatched.set(host.id, { key: dedupeKey, time: now });

      try {
        const tabs = await chrome.tabs.query({ url: host.urlPatterns });
        if (tabs.length === 0) continue;

        console.log(
          `[terminal:chart-host:${host.id}] Dispatching symbol to ${tabs.length} tab(s):`,
          payload,
        );

        await Promise.allSettled(
          tabs.map((tab) => {
            if (tab.id === undefined) return Promise.resolve();
            return host.changeSymbol(tab.id, payload);
          }),
        );
      } catch (err) {
        console.warn(`[terminal:chart-host:${host.id}] dispatch failed:`, err);
      }
    }
  }
}
