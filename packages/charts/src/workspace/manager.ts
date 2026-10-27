/**
 * Workspace manager.
 *
 * Phase 0 exposes the documented class and method surface. Storage, index CRUD,
 * default workspace creation, and active-workspace restoration belong to the
 * state/storage phase.
 */

import { notImplemented } from "./errors.js";
import type { AtlasStorage } from "./storage.js";
import type { CreateWorkspaceInput, WorkspaceMeta } from "./types.js";

type WorkspaceManagerOptions = {
  storage?: AtlasStorage;
  persist?: boolean;
  persistKey?: string | null;
};

export class WorkspaceManager {
  private readonly options: WorkspaceManagerOptions;

  constructor(options: WorkspaceManagerOptions = {}) {
    this.options = { ...options };
  }

  list(): WorkspaceMeta[] {
    throw notImplemented("WorkspaceManager.list", "Phase 1");
  }

  active(): WorkspaceMeta {
    throw notImplemented("WorkspaceManager.active", "Phase 1");
  }

  async create(_input?: CreateWorkspaceInput): Promise<WorkspaceMeta> {
    throw notImplemented("WorkspaceManager.create", "Phase 1");
  }

  async rename(_id: string, _name: string): Promise<void> {
    throw notImplemented("WorkspaceManager.rename", "Phase 1");
  }

  async delete(_id: string): Promise<void> {
    throw notImplemented("WorkspaceManager.delete", "Phase 1");
  }

  async switch(_id: string): Promise<void> {
    throw notImplemented("WorkspaceManager.switch", "Phase 1");
  }

  openPicker(): void {
    throw notImplemented("WorkspaceManager.openPicker", "Phase 1");
  }
}
