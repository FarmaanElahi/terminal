/**
 * Package-owned workspace picker surface.
 *
 * The picker is implemented in the workspace manager phase; Phase 0 exposes the
 * importable symbol without rendering host-owned or partial chrome.
 */

import { notImplemented } from "./errors.js";
import type { WorkspaceManager } from "./manager.js";

export class WorkspacePicker {
  private readonly host: HTMLElement;
  private readonly manager: WorkspaceManager;

  constructor(options: { host: HTMLElement; manager: WorkspaceManager }) {
    this.host = options.host;
    this.manager = options.manager;
  }

  open(): void {
    throw notImplemented("WorkspacePicker.open", "Phase 1");
  }

  close(): void {
    throw notImplemented("WorkspacePicker.close", "Phase 1");
  }

  destroy(): void {
    throw notImplemented("WorkspacePicker.destroy", "Phase 1");
  }
}
