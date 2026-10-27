/**
 * Phase 0 controller stubs.
 *
 * Every method fails with a typed `WorkspaceNotImplementedError` rather than
 * silently pretending the feature works. Later phases replace these factories
 * with real controllers without changing the public workspace shape.
 */

import type { WorkspaceDocks } from "./dock.js";
import { notImplemented, rejectedNotImplemented } from "./errors.js";
import type { WorkspaceKeymap } from "./keymap.js";
import type { WorkspaceReplayController, WorkspaceReplayEvent, WorkspaceReplayState } from "./replay.js";
import type { Unsubscribe } from "./types.js";
import type { AtlasWorkspace } from "./workspace.js";

export function createKeymapStub(_workspace: AtlasWorkspace): WorkspaceKeymap {
  return {
    register(): Unsubscribe {
      throw notImplemented("ws.keymap.register", "Phase 5");
    },
    unregister(): void {
      throw notImplemented("ws.keymap.unregister", "Phase 5");
    },
    rebind(): void {
      throw notImplemented("ws.keymap.rebind", "Phase 5");
    },
    reset(): void {
      throw notImplemented("ws.keymap.reset", "Phase 5");
    },
    resetAll(): void {
      throw notImplemented("ws.keymap.resetAll", "Phase 5");
    },
    bindings() {
      throw notImplemented("ws.keymap.bindings", "Phase 5");
    },
    openPanel(): void {
      throw notImplemented("ws.keymap.openPanel", "Phase 5");
    },
  };
}

export function createDocksStub(_workspace: AtlasWorkspace): WorkspaceDocks {
  return {
    open(): void {
      throw notImplemented("ws.docks.open", "Phase 4");
    },
    close(): void {
      throw notImplemented("ws.docks.close", "Phase 4");
    },
    toggle(): void {
      throw notImplemented("ws.docks.toggle", "Phase 4");
    },
    state() {
      throw notImplemented("ws.docks.state", "Phase 4");
    },
  };
}

export function createReplayStub(_workspace: AtlasWorkspace): WorkspaceReplayController {
  return {
    start(): Promise<void> {
      return rejectedNotImplemented("ws.replay.start", "Phase 8");
    },
    step(): void {
      throw notImplemented("ws.replay.step", "Phase 8");
    },
    stepUpdate(): void {
      throw notImplemented("ws.replay.stepUpdate", "Phase 8");
    },
    play(): void {
      throw notImplemented("ws.replay.play", "Phase 8");
    },
    pause(): void {
      throw notImplemented("ws.replay.pause", "Phase 8");
    },
    stop(): void {
      throw notImplemented("ws.replay.stop", "Phase 8");
    },
    state() {
      throw notImplemented("ws.replay.state", "Phase 8");
    },
    bounds() {
      throw notImplemented("ws.replay.bounds", "Phase 8");
    },
    on: <K extends WorkspaceReplayEvent>(
      _event: K,
      _listener: (state: WorkspaceReplayState) => void,
    ): Unsubscribe => {
      throw notImplemented("ws.replay.on", "Phase 8");
    },
  };
}
