import { Atlas } from "./Atlas.js";
import type { AtlasDeps, AtlasOptions } from "./Atlas.js";
import { resolveElement } from "./ui/dom.js";

/** The workspace composes Atlas widgets; it starts with the same options. */
export type AtlasWorkspaceOptions = AtlasOptions;

/**
 * The workspace product. The current slice mounts one Atlas cell; layout,
 * header, docks, and panels arrive as separate capabilities.
 */
export class AtlasWorkspace {
  private readonly root: HTMLElement;
  private readonly atlasWidget: Atlas;

  constructor(
    container: HTMLElement | string,
    options: AtlasWorkspaceOptions = {},
    deps: AtlasDeps = {},
  ) {
    const element = resolveElement(container);
    const document = element.ownerDocument ?? globalThis.document;
    const root = document.createElement("div");
    root.className = "atlas-workspace";
    root.style.position = "relative";
    root.style.width = "100%";
    root.style.height = "100%";
    element.appendChild(root);

    const cell = document.createElement("div");
    cell.className = "atlas-workspace__cell";
    cell.style.position = "absolute";
    cell.style.inset = "0";
    root.appendChild(cell);

    this.root = root;
    this.atlasWidget = new Atlas(cell, options, deps);
  }

  get atlas(): Atlas {
    return this.atlasWidget;
  }

  get cells(): readonly Atlas[] {
    return [this.atlasWidget];
  }

  ready(): Promise<void> {
    return this.atlasWidget.ready();
  }

  destroy(): void {
    this.atlasWidget.destroy();
    this.root.remove();
  }
}
