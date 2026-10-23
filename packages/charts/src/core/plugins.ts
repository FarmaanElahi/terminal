/** Capability-gated plugin registry. No plugin code is executed by this module. */

import type { StudyDefinition } from "./study-types.js";

export type PluginCapability =
  | "study"
  | "drawing"
  | "render"
  | "data-transform"
  | "alert"
  | "network"
  | "storage";

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  capabilities: readonly PluginCapability[];
  description?: string;
}

export interface StudyPlugin {
  manifest: PluginManifest;
  study: StudyDefinition;
}

export interface PluginValidation {
  valid: boolean;
  errors: string[];
}

const SAFE_CAPABILITIES: readonly PluginCapability[] = [
  "study",
  "drawing",
  "render",
  "data-transform",
  "alert",
];

export class PluginRegistry {
  private readonly plugins = new Map<string, StudyPlugin>();
  private readonly allowed: ReadonlySet<PluginCapability>;

  constructor(allowed: readonly PluginCapability[] = SAFE_CAPABILITIES) {
    this.allowed = new Set(allowed);
  }

  validate(plugin: StudyPlugin): PluginValidation {
    const errors: string[] = [];
    if (!plugin.manifest.id) errors.push("Plugin id is required");
    if (!plugin.manifest.version) errors.push("Plugin version is required");
    for (const capability of plugin.manifest.capabilities) {
      if (!this.allowed.has(capability)) errors.push(`Capability ${capability} is not allowed`);
    }
    if (!plugin.study.id) errors.push("Study id is required");
    return { valid: errors.length === 0, errors };
  }

  register(plugin: StudyPlugin): PluginValidation {
    const validation = this.validate(plugin);
    if (!validation.valid) return validation;
    if (this.plugins.has(plugin.manifest.id)) {
      return { valid: false, errors: [`Plugin ${plugin.manifest.id} is already registered`] };
    }
    this.plugins.set(plugin.manifest.id, plugin);
    return validation;
  }

  unregister(id: string): boolean {
    return this.plugins.delete(id);
  }

  get(id: string): StudyPlugin | null {
    return this.plugins.get(id) ?? null;
  }

  list(): StudyPlugin[] {
    return [...this.plugins.values()];
  }

  studies(): StudyDefinition[] {
    return this.list().map((plugin) => plugin.study);
  }
}
