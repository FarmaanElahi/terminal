/**
 * Workspace-wide replay contracts.
 *
 * Replay is transient: it never enters the workspace document and is never
 * restored. The controller is exposed as `ws.replay`.
 */

import type { Unsubscribe } from "./types.js";

export interface WorkspaceReplayState {
  active: boolean;
  playing: boolean;
  intervalMs: number;
  cursorTime: number | null;
  remaining: number;
  nextTime: number | null;
}

export interface ReplayBounds {
  from: number;
  to: number;
}

export interface ReplayStartOptions {
  from?: number;
  /** Defaults to the active cell. */
  cell?: string;
}

export type WorkspaceReplayEvent =
  | "replay:start"
  | "replay:step"
  | "replay:tick"
  | "replay:pause"
  | "replay:stop";

export interface WorkspaceReplayController {
  start(options?: ReplayStartOptions): Promise<void>;
  step(): void;
  stepUpdate(): void;
  play(intervalMs?: number): void;
  pause(): void;
  stop(): void;
  state(): WorkspaceReplayState;
  bounds(): ReplayBounds;
  on<K extends WorkspaceReplayEvent>(
    event: K,
    listener: (state: WorkspaceReplayState) => void,
  ): Unsubscribe;
}
