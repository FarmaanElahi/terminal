import type { ScriptReference } from "../../core/ports/ScriptingEngine.js";
import type { PineSource, PineSourceResolver } from "./PineEngine.js";

/**
 * Small host-side source library. A workspace stores only `ScriptReference`;
 * source text and revisions live here (or in the host's real library).
 */
export class PineSourceLibrary {
  private readonly entries = new Map<string, PineSource>();

  set(scriptId: string, source: string, options: { revision?: string; libraries?: Record<string, string> } = {}): this {
    this.entries.set(scriptId, {
      source,
      ...(options.revision !== undefined ? { revision: options.revision } : {}),
      ...(options.libraries ? { libraries: { ...options.libraries } } : {}),
    });
    return this;
  }

  delete(scriptId: string): boolean {
    return this.entries.delete(scriptId);
  }

  has(scriptId: string): boolean {
    return this.entries.has(scriptId);
  }

  get(scriptId: string): PineSource | null {
    return this.entries.get(scriptId) ?? null;
  }

  readonly resolve: PineSourceResolver = async (reference: ScriptReference): Promise<PineSource> => {
    const entry = this.entries.get(reference.scriptId);
    if (!entry) throw new Error(`Pine source "${reference.scriptId}" is not registered.`);
    return { ...entry };
  };
}
