/**
 * ScannerState — Pure, deterministic state machine managing symbol membership,
 * dirty sets, and broadcast targets for an individual screener subscription.
 * Zero timers, zero I/O, zero external dependencies.
 * Zero non-null assertions (!).
 */

export interface BroadcastTargetPlan {
  readonly mode: "full" | "diff";
  readonly symbols: string[];
}

export interface MembershipUpdateResult {
  readonly changed: boolean;
  readonly previousCount: number;
  readonly currentCount: number;
}

export class ScannerState {
  private liveFilter: boolean;
  private matchingSymbols: string[] = [];
  private matchingSymbolsSet = new Set<string>();
  private readonly dirtySymbols = new Set<string>();

  private needsFullBroadcastFlag = true;
  private isFilterDirtyFlag = false;
  private isBroadcastDirtyFlag = false;

  constructor(initialLiveFilter = false) {
    this.liveFilter = initialLiveFilter;
  }

  get isLiveFilter(): boolean {
    return this.liveFilter;
  }

  get matchingCount(): number {
    return this.matchingSymbols.length;
  }

  get dirtyCount(): number {
    return this.dirtySymbols.size;
  }

  get isFilterDirty(): boolean {
    return this.isFilterDirtyFlag;
  }

  get isBroadcastDirty(): boolean {
    return this.isBroadcastDirtyFlag;
  }

  get needsFullBroadcast(): boolean {
    return this.needsFullBroadcastFlag;
  }

  get currentMatches(): readonly string[] {
    return this.matchingSymbols;
  }

  /**
   * Updates the live filter setting (dynamic admission vs. frozen membership).
   */
  setLiveFilter(enabled: boolean): void {
    if (this.liveFilter !== enabled) {
      this.liveFilter = enabled;
      // If toggled on, arm filter cycle if we receive any ticks
      if (enabled && this.dirtySymbols.size > 0) {
        this.isFilterDirtyFlag = true;
      }
    }
  }

  /**
   * Records a single symbol tick event.
   * - If the symbol is currently in the matching view, marks it dirty for diff broadcast.
   * - If live filtering is active, marks filter cycle dirty.
   */
  markTick(sym: string): void {
    if (this.matchingSymbolsSet.has(sym)) {
      this.dirtySymbols.add(sym);
      this.isBroadcastDirtyFlag = true;
    }
    if (this.liveFilter) {
      this.isFilterDirtyFlag = true;
    }
  }

  /**
   * Flags a bulk data change (e.g. TradingView snapshot or request configuration update).
   * Forces a full broadcast and filter recalculation.
   */
  markBulkDirty(): void {
    this.needsFullBroadcastFlag = true;
    this.isBroadcastDirtyFlag = true;
    this.isFilterDirtyFlag = true;
  }

  /**
   * Determines if the filter cycle should execute.
   * True only if data is dirty AND liveFilter mode is active.
   */
  shouldRunFilter(): boolean {
    return this.isFilterDirtyFlag && this.liveFilter;
  }

  /**
   * Applies newly evaluated filter matches.
   * Detects membership changes. If membership changed, automatically promotes
   * the next broadcast to "full".
   */
  updateMembership(newMatches: string[]): MembershipUpdateResult {
    this.isFilterDirtyFlag = false;
    const prevCount = this.matchingSymbols.length;
    const changed = this.hasMembershipChanged(this.matchingSymbols, newMatches);

    this.matchingSymbols = newMatches;
    this.matchingSymbolsSet = new Set(newMatches);

    if (changed) {
      this.needsFullBroadcastFlag = true;
      this.isBroadcastDirtyFlag = true;
    }

    return {
      changed,
      previousCount: prevCount,
      currentCount: newMatches.length,
    };
  }

  /**
   * Determines if a broadcast is due.
   */
  shouldRunBroadcast(): boolean {
    return this.isBroadcastDirtyFlag;
  }

  /**
   * Prepares the target symbols and update mode ("full" | "diff") for broadcast.
   * Returns null if no broadcast is necessary.
   */
  prepareBroadcastTargets(): BroadcastTargetPlan | null {
    if (!this.isBroadcastDirtyFlag) {
      return null;
    }

    if (this.needsFullBroadcastFlag) {
      return {
        mode: "full",
        symbols: this.matchingSymbols,
      };
    }

    if (this.dirtySymbols.size > 0) {
      return {
        mode: "diff",
        symbols: Array.from(this.dirtySymbols),
      };
    }

    return null;
  }

  /**
   * Commits a successful broadcast: resets dirty flags and clears dirty symbols.
   */
  commitBroadcast(): void {
    this.isBroadcastDirtyFlag = false;
    this.needsFullBroadcastFlag = false;
    this.dirtySymbols.clear();
  }

  /**
   * Resets all state for a brand new request or on startup.
   */
  reset(newLiveFilter = false): void {
    this.liveFilter = newLiveFilter;
    this.matchingSymbols = [];
    this.matchingSymbolsSet.clear();
    this.dirtySymbols.clear();
    this.needsFullBroadcastFlag = true;
    this.isFilterDirtyFlag = false;
    this.isBroadcastDirtyFlag = false;
  }

  /**
   * Compares two symbol arrays for exact equality (order and elements).
   */
  private hasMembershipChanged(a: string[], b: string[]): boolean {
    if (a.length !== b.length) return true;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return true;
    }
    return false;
  }
}
