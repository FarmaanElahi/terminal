/**
 * Host-owned script resolution for persisted indicators.
 *
 * Workspace state stores only script ids and versions. The host registers a
 * resolver that maps a reference to a scripting engine and source reference.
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

const resolvers: WorkspaceScriptResolver[] = [];

export function registerWorkspaceScriptResolver(resolver: WorkspaceScriptResolver): void {
  if (!resolvers.includes(resolver)) resolvers.push(resolver);
}

export function unregisterWorkspaceScriptResolver(resolver: WorkspaceScriptResolver): void {
  const index = resolvers.indexOf(resolver);
  if (index >= 0) resolvers.splice(index, 1);
}

export async function resolveWorkspaceScript(
  scriptId: string,
  version?: string,
): Promise<WorkspaceScriptResolution | null> {
  for (const resolver of [...resolvers]) {
    try {
      const resolution = await resolver.resolve(scriptId, version);
      if (resolution) return resolution;
    } catch {
      // A failing resolver is treated like a missing script.
    }
  }
  return null;
}

/** Test-only reset. Not exported from the package entry. */
export function clearWorkspaceScriptResolvers(): void {
  resolvers.length = 0;
}
