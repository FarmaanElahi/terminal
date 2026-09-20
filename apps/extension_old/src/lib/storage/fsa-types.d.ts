/**
 * Ambient augmentations for the File System Access API.
 *
 * TypeScript's `lib.dom.d.ts` ships the FileSystemHandle types but omits the
 * `queryPermission` / `requestPermission` methods (still considered
 * non-standard). Declare them here so our fs-store typechecks cleanly.
 */

declare global {
  interface FileSystemHandlePermissionDescriptor {
    mode?: "read" | "readwrite";
  }

  type FileSystemHandlePermissionState = "granted" | "denied" | "prompt";

  interface FileSystemHandle {
    queryPermission(
      descriptor?: FileSystemHandlePermissionDescriptor,
    ): Promise<FileSystemHandlePermissionState>;
    requestPermission(
      descriptor?: FileSystemHandlePermissionDescriptor,
    ): Promise<FileSystemHandlePermissionState>;
  }
}

export {};
