/**
 * Host-owned script resolution for persisted indicators.
 *
 * Workspace state stores only script ids and versions. The host injects a
 * resolver through `AtlasWorkspaceOptions.scriptResolver`; the workspace has no
 * global resolver registry.
 */

import type { ScriptReference, ScriptingEngine } from "../core/script-engine.js";

export interface WorkspaceScriptResolution {
  engine: ScriptingEngine;
  reference: ScriptReference;
}

export interface WorkspaceScriptResolver {
  /**
   * Resolve a persisted script reference. Return null when the script is
   * missing or the requested version is incompatible.
   */
  resolve(
    scriptId: string,
    version?: string,
  ): WorkspaceScriptResolution | null | Promise<WorkspaceScriptResolution | null>;
}

/** Internal bridge: absent/failing resolvers behave like a missing script. */
export async function resolveWorkspaceScript(
  resolver: WorkspaceScriptResolver | undefined,
  scriptId: string,
  version?: string,
): Promise<WorkspaceScriptResolution | null> {
  if (!resolver) return null;
  try {
    return await resolver.resolve(scriptId, version);
  } catch {
    return null;
  }
}
