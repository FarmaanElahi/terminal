/**
 * FileSystemAccess wrapper — the app's single source of truth for on-disk
 * state. Wraps all `showDirectoryPicker` + permission re-request logic so the
 * rest of the app can just call `fsStore.pick()`, `fsStore.ensure()`, and
 * `fsStore.writeFile()` without worrying about transient permission state.
 *
 * State machine:
 *   missing    → no handle saved (IDB empty)           → prompt pick
 *   need-grant → handle saved but permission denied    → requestPermission
 *   ready      → handle + permission granted           → read/write
 */

import {
  clearDirectoryHandle,
  loadDirectoryHandle,
  saveDirectoryHandle,
} from "./handle-db.js";

export type FsState =
  | { kind: "missing" }
  | { kind: "need-grant"; handle: FileSystemDirectoryHandle }
  | { kind: "ready"; handle: FileSystemDirectoryHandle };

type Listener = (state: FsState) => void;

const PERMISSION_OPTS: FileSystemHandlePermissionDescriptor = {
  mode: "readwrite",
};

/**
 * TypeScript's DOM lib declares `showDirectoryPicker` on Window in newer
 * versions, but only as an optional. Declare the surface we use.
 */
interface PickerWindow {
  showDirectoryPicker(
    options?: DirectoryPickerOptions,
  ): Promise<FileSystemDirectoryHandle>;
}
interface DirectoryPickerOptions {
  id?: string;
  mode?: "read" | "readwrite";
  startIn?: "desktop" | "documents" | "downloads" | "music" | "pictures" | "videos";
}

export class FsStore {
  private state: FsState = { kind: "missing" };
  private readonly listeners = new Set<Listener>();
  private initPromise: Promise<void> | null = null;

  /** Load a previously-saved handle from IDB and compute initial state. */
  init(): Promise<void> {
    if (this.initPromise !== null) return this.initPromise;
    this.initPromise = (async () => {
      const handle = await loadDirectoryHandle();
      if (handle === null) {
        this.setState({ kind: "missing" });
        return;
      }
      const perm = await handle.queryPermission(PERMISSION_OPTS);
      this.setState(
        perm === "granted"
          ? { kind: "ready", handle }
          : { kind: "need-grant", handle },
      );
    })();
    return this.initPromise;
  }

  getState(): FsState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Prompt the user to pick a directory. Must be called from a user gesture. */
  async pick(): Promise<void> {
    const w = window as unknown as PickerWindow;
    if (typeof w.showDirectoryPicker !== "function") {
      throw new Error(
        "File System Access API not supported — Chrome 86+ required.",
      );
    }
    const handle = await w.showDirectoryPicker({
      id: "terminal-data",
      mode: "readwrite",
      startIn: "documents",
    });
    await saveDirectoryHandle(handle);
    this.setState({ kind: "ready", handle });
  }

  /** Re-request permission on a previously-saved handle (user gesture required). */
  async grant(): Promise<void> {
    if (this.state.kind !== "need-grant") return;
    const perm = await this.state.handle.requestPermission(PERMISSION_OPTS);
    if (perm === "granted") {
      this.setState({ kind: "ready", handle: this.state.handle });
    } else {
      // Stay in need-grant; user can click again.
    }
  }

  /** Forget the saved handle — used by "change directory". */
  async forget(): Promise<void> {
    await clearDirectoryHandle();
    this.setState({ kind: "missing" });
  }

  // --- file ops (only valid when state is "ready") ---

  private requireReady(): FileSystemDirectoryHandle {
    if (this.state.kind !== "ready") {
      throw new Error(
        `fs-store not ready (state: ${this.state.kind}) — pick a data folder first`,
      );
    }
    return this.state.handle;
  }

  /** Resolve (and optionally create) a nested subdirectory, returning its handle. */
  async ensureDir(
    path: readonly string[],
    opts: { create?: boolean } = {},
  ): Promise<FileSystemDirectoryHandle | null> {
    let dir = this.requireReady();
    for (const segment of path) {
      try {
        dir = await dir.getDirectoryHandle(segment, { create: opts.create ?? false });
      } catch (err) {
        if (opts.create !== true) return null;
        throw err;
      }
    }
    return dir;
  }

  /** Write a file at `path` — creates parent directories if needed. */
  async writeFile(path: readonly string[], content: string | Blob): Promise<void> {
    if (path.length === 0) throw new Error("writeFile: empty path");
    const dirPath = path.slice(0, -1);
    const fileName = path[path.length - 1]!;
    const dir =
      dirPath.length === 0
        ? this.requireReady()
        : await this.ensureDir(dirPath, { create: true });
    if (dir === null) throw new Error(`writeFile: cannot create ${dirPath.join("/")}`);
    const fileHandle = await dir.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();
  }

  /** Read a file at `path`. Returns null when it doesn't exist. */
  async readFile(path: readonly string[]): Promise<string | null> {
    if (path.length === 0) return null;
    const dirPath = path.slice(0, -1);
    const fileName = path[path.length - 1]!;
    const dir =
      dirPath.length === 0 ? this.requireReady() : await this.ensureDir(dirPath);
    if (dir === null) return null;
    try {
      const fileHandle = await dir.getFileHandle(fileName);
      const file = await fileHandle.getFile();
      return await file.text();
    } catch (err) {
      if (err instanceof DOMException && err.name === "NotFoundError") return null;
      throw err;
    }
  }

  async deleteFile(path: readonly string[]): Promise<void> {
    if (path.length === 0) return;
    const dirPath = path.slice(0, -1);
    const fileName = path[path.length - 1]!;
    const dir =
      dirPath.length === 0 ? this.requireReady() : await this.ensureDir(dirPath);
    if (dir === null) return;
    try {
      await dir.removeEntry(fileName);
    } catch (err) {
      if (err instanceof DOMException && err.name === "NotFoundError") return;
      throw err;
    }
  }

  // --- internal ---

  private setState(state: FsState): void {
    this.state = state;
    for (const l of this.listeners) {
      try {
        l(state);
      } catch (err) {
        console.error("[terminal:fs-store] listener threw:", err);
      }
    }
  }
}

/** Module-level singleton. */
export const fsStore = new FsStore();
