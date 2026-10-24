/**
 * Shared bounded history port.
 *
 * Owned by neither T07 (gestures) nor T08 (drawings). It stores reversible
 * commands, supports snapshot transactions with begin/commit/abort, merges
 * consecutive commands by key, and keeps an optional selection snapshot with a
 * revision guard. It knows nothing about charts, scales, or drawings.
 */

import type { Command } from "./types.js";

export type HistoryOwner = "viewport" | "drawing";

export interface SelectionSnapshot {
  ids: readonly string[];
  revision: number;
}

/** Host hook used to restore selection alongside a transaction. */
export interface HistorySelectionAdapter {
  capture(): SelectionSnapshot;
  restore(snapshot: SelectionSnapshot): void;
}

export interface HistoryCommand extends Command {
  label: string;
  mergeKey?: string;
  mergeWindow?: number;
  createdAt: number;
  byteSize: number;
}

export interface TransactionSpec<T> {
  owner: HistoryOwner;
  label: string;
  /** Capture the pre-transaction state. */
  capture: () => T;
  /** Restore a previously captured state. */
  restore: (snapshot: T) => void;
  /** Optional equality; defaults to a structural comparison. */
  equals?: (a: T, b: T) => boolean;
  /** Merge consecutive commits with the same key inside the window. */
  mergeKey?: string;
  mergeWindow?: number;
  /** Approximate retained bytes for the bounded budget. */
  byteSize?: number;
}

export interface HistoryRunOptions {
  mergeKey?: string;
  mergeWindow?: number;
  byteSize?: number;
}

export interface HistoryOptions {
  /** Maximum retained undo entries. Default 200. */
  limit?: number;
  /** Optional approximate byte budget for the undo stack. */
  maxBytes?: number;
  /** Optional selection snapshot adapter. */
  selection?: HistorySelectionAdapter;
  /** Injectable clock for merge-window tests. */
  now?: () => number;
  /** Called after a push, undo, redo or clear. */
  onChange?: () => void;
}

interface ActiveTransaction {
  owner: HistoryOwner;
  label: string;
  capture: () => unknown;
  restore: (snapshot: unknown) => void;
  equals: (a: unknown, b: unknown) => boolean;
  mergeKey?: string;
  mergeWindow?: number;
  byteSize?: number;
  before: unknown;
  selectionBefore: SelectionSnapshot | null;
}

const DEFAULT_LIMIT = 200;
const MAX_COMPARE_DEPTH = 20;

function estimateBytes(value: unknown): number {
  try {
    const json = JSON.stringify(value);
    return typeof json === "string" ? json.length : 0;
  } catch {
    return 0;
  }
}

function structuralEqual(a: unknown, b: unknown, depth = 0): boolean {
  if (Object.is(a, b)) return true;
  if (depth >= MAX_COMPARE_DEPTH) return false;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let index = 0; index < a.length; index += 1) {
      if (!structuralEqual(a[index], b[index], depth + 1)) return false;
    }
    return true;
  }

  const aRecord = a as Record<string, unknown>;
  const bRecord = b as Record<string, unknown>;
  const aKeys = Object.keys(aRecord);
  const bKeys = Object.keys(bRecord);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(bRecord, key)) return false;
    if (!structuralEqual(aRecord[key], bRecord[key], depth + 1)) return false;
  }
  return true;
}

/**
 * Bounded, merge-aware undo/redo stack with snapshot transactions.
 *
 * Transaction rules:
 * - At most one active transaction per owner; a second begin throws.
 * - Different owners may nest. Only the outermost commit pushes a command;
 *   inner commits are folded into the outer snapshot.
 * - `abort` restores the innermost transaction's snapshot.
 * - Selection is restored on undo only if its revision still matches the
 *   committed selection, and on redo only if it matches the pre-commit one.
 */
export class HistoryPort {
  private readonly undoStack: HistoryCommand[] = [];
  private readonly redoStack: HistoryCommand[] = [];
  private readonly active: ActiveTransaction[] = [];
  private readonly limit: number;
  private readonly maxBytes: number;
  private readonly selection: HistorySelectionAdapter | null;
  private readonly now: () => number;
  private readonly onChange: (() => void) | null;

  constructor(options: HistoryOptions = {}) {
    this.limit = Math.max(1, Math.floor(options.limit ?? DEFAULT_LIMIT));
    this.maxBytes = options.maxBytes ?? Number.POSITIVE_INFINITY;
    this.selection = options.selection ?? null;
    this.now = options.now ?? (() => Date.now());
    this.onChange = options.onChange ?? null;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoDepth(): number {
    return this.undoStack.length;
  }

  get redoDepth(): number {
    return this.redoStack.length;
  }

  get activeDepth(): number {
    return this.active.length;
  }

  totalBytes(): number {
    let total = 0;
    for (const command of this.undoStack) total += command.byteSize;
    return total;
  }

  beginTransaction<T>(spec: TransactionSpec<T>): void {
    if (this.active.some((transaction) => transaction.owner === spec.owner)) {
      throw new Error(`history: a ${spec.owner} transaction is already active`);
    }
    this.active.push({
      owner: spec.owner,
      label: spec.label,
      capture: spec.capture as () => unknown,
      restore: spec.restore as (snapshot: unknown) => void,
      equals: spec.equals
        ? (spec.equals as (a: unknown, b: unknown) => boolean)
        : structuralEqual,
      mergeKey: spec.mergeKey,
      mergeWindow: spec.mergeWindow,
      byteSize: spec.byteSize,
      before: spec.capture(),
      selectionBefore: this.captureSelection(),
    });
  }

  /**
   * Commit the innermost transaction.
   *
   * Returns null when there is no active transaction, when an inner
   * transaction is folded into an outer one, or when nothing changed.
   */
  commitTransaction(options: HistoryRunOptions = {}): HistoryCommand | null {
    const transaction = this.active.pop();
    if (!transaction) return null;

    // Inner commit: the outer snapshot already contains this state.
    if (this.active.length > 0) return null;

    const after = transaction.capture();
    if (transaction.equals(transaction.before, after)) return null;

    const selectionAfter = this.captureSelection();
    const command: HistoryCommand = {
      label: transaction.label,
      mergeKey: options.mergeKey ?? transaction.mergeKey,
      mergeWindow: options.mergeWindow ?? transaction.mergeWindow,
      createdAt: this.now(),
      byteSize: options.byteSize ?? transaction.byteSize ?? estimateBytes(after),
      do: () => {
        transaction.restore(after);
        this.restoreSelectionIfUnchanged(selectionAfter, transaction.selectionBefore);
      },
      undo: () => {
        transaction.restore(transaction.before);
        this.restoreSelectionIfUnchanged(transaction.selectionBefore, selectionAfter);
      },
    };

    this.push(command);
    return command;
  }

  /**
   * Abort the innermost transaction and restore its snapshot.
   */
  abortTransaction(): void {
    const transaction = this.active.pop();
    if (!transaction) return;
    transaction.restore(transaction.before);
    if (this.selection && transaction.selectionBefore) {
      this.selection.restore(transaction.selectionBefore);
    }
  }

  /** Apply a command immediately and push it (with optional merge). */
  run(command: Command & { label?: string }, options: HistoryRunOptions = {}): HistoryCommand {
    command.do();
    const entry: HistoryCommand = {
      label: command.label ?? "command",
      mergeKey: options.mergeKey,
      mergeWindow: options.mergeWindow,
      createdAt: this.now(),
      byteSize: options.byteSize ?? 1,
      do: command.do,
      undo: command.undo,
    };
    this.push(entry);
    return entry;
  }

  undo(): boolean {
    const command = this.undoStack.pop();
    if (!command) return false;
    command.undo();
    this.redoStack.push(command);
    this.notify();
    return true;
  }

  redo(): boolean {
    const command = this.redoStack.pop();
    if (!command) return false;
    command.do();
    this.undoStack.push(command);
    this.notify();
    return true;
  }

  clear(): void {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.notify();
  }

  private push(entry: HistoryCommand): void {
    const previous = this.undoStack.at(-1);
    const mergeWindow = entry.mergeWindow ?? 0;
    if (
      previous &&
      entry.mergeKey !== undefined &&
      previous.mergeKey === entry.mergeKey &&
      mergeWindow > 0 &&
      entry.createdAt - previous.createdAt <= mergeWindow
    ) {
      // Keep the first "before" and the latest "after" in one entry.
      this.undoStack[this.undoStack.length - 1] = {
        ...entry,
        label: previous.label,
        byteSize: Math.max(previous.byteSize, entry.byteSize),
        undo: previous.undo,
        createdAt: entry.createdAt,
      };
    } else {
      this.undoStack.push(entry);
    }
    this.redoStack.length = 0;
    this.trim();
    this.notify();
  }

  private trim(): void {
    while (this.undoStack.length > this.limit) this.undoStack.shift();
    if (!Number.isFinite(this.maxBytes)) return;
    let total = this.totalBytes();
    while (this.undoStack.length > 1 && total > this.maxBytes) {
      const removed = this.undoStack.shift();
      if (!removed) break;
      total -= removed.byteSize;
    }
  }

  private notify(): void {
    this.onChange?.();
  }

  private captureSelection(): SelectionSnapshot | null {
    return this.selection ? this.selection.capture() : null;
  }

  private restoreSelectionIfUnchanged(
    target: SelectionSnapshot | null,
    expectedCurrent: SelectionSnapshot | null,
  ): void {
    if (!this.selection || !target || !expectedCurrent) return;
    const current = this.selection.capture();
    if (current.revision !== expectedCurrent.revision) return;
    this.selection.restore(target);
  }
}
