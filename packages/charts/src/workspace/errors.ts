/** Internal typed failures for the workspace foundation. */

/**
 * Raised by public surfaces that exist so later phases can fill them in.
 *
 * Phase 0 ships the complete public shape but deliberately avoids implementing
 * grid, header, dock, keymap, replay, picker, and state behavior.
 */
export class WorkspaceNotImplementedError extends Error {
  readonly phase: string;

  constructor(method: string, phase: string) {
    super(`${method} is not implemented in the workspace foundation; planned for ${phase}.`);
    this.name = "WorkspaceNotImplementedError";
    this.phase = phase;
  }
}

export class WorkspaceDestroyedError extends Error {
  constructor(method: string) {
    super(`${method} cannot be used because the workspace has been destroyed.`);
    this.name = "WorkspaceDestroyedError";
  }
}

export function notImplemented(method: string, phase: string): WorkspaceNotImplementedError {
  return new WorkspaceNotImplementedError(method, phase);
}

export function rejectedNotImplemented(method: string, phase: string): Promise<never> {
  return Promise.reject(notImplemented(method, phase));
}

export function toError(value: unknown): Error {
  if (value instanceof Error) return value;
  if (typeof value === "string") return new Error(value);
  return new Error("Unknown workspace failure.");
}
