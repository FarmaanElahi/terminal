import type { DrawingType } from "../../../core/drawing/types.js";
import type { DrawingToolbarDefinition } from "../../../core/drawing/toolbar.js";

export interface DrawingToolbarOptions {
  onSelect(tool: DrawingType | "cursor"): void;
  onClear?(): void;
  className?: string;
  title?: string;
  cursorLabel?: string;
  clearLabel?: string;
}

/**
 * Renderer-side presentation for the inert core toolbar schema. It knows only
 * tool labels/types and emits selection; it never owns drawing state.
 */
export class DrawingToolbar {
  private readonly root: HTMLElement;
  private readonly status: HTMLElement;
  private readonly buttons = new Map<DrawingType | "cursor", HTMLButtonElement>();
  private readonly labels = new Map<DrawingType | "cursor", string>();
  private readonly options: DrawingToolbarOptions;
  private active: DrawingType | "cursor" = "cursor";

  constructor(
    host: HTMLElement,
    definition: DrawingToolbarDefinition,
    options: DrawingToolbarOptions,
  ) {
    this.options = options;
    this.root = document.createElement("aside");
    this.root.className = options.className ?? "atlas-drawing-toolbar";

    const title = document.createElement("div");
    title.className = "atlas-demo-rail__title";
    title.textContent = options.title ?? "Drawing tools";
    this.root.appendChild(title);

    this.addButton("cursor", options.cursorLabel ?? "Cursor");
    for (const group of definition.groups) {
      const heading = document.createElement("div");
      heading.className = "atlas-demo-rail__group";
      heading.textContent = String(group.label);
      this.root.appendChild(heading);
      for (const tool of group.tools) {
        this.addButton(tool.type, String(tool.label));
      }
    }

    this.status = document.createElement("div");
    this.status.className = "atlas-demo-rail__status";
    this.root.appendChild(this.status);

    if (options.onClear) {
      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "atlas-demo-rail__clear";
      clear.textContent = options.clearLabel ?? "Clear drawings";
      clear.addEventListener("click", (event) => {
        event.stopPropagation();
        options.onClear?.();
      });
      this.root.appendChild(clear);
    }

    host.appendChild(this.root);
    this.setActive("cursor");
  }

  setActive(tool: DrawingType | "cursor"): void {
    this.active = tool;
    for (const [type, button] of this.buttons) {
      button.classList.toggle("is-active", type === tool);
    }
    this.status.textContent = this.labels.get(tool) ?? String(tool);
  }

  destroy(): void {
    this.buttons.clear();
    this.labels.clear();
    this.root.remove();
  }

  private addButton(tool: DrawingType | "cursor", label: string): void {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.dataset.tool = tool;
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      this.options.onSelect(tool);
    });
    this.buttons.set(tool, button);
    this.labels.set(tool, label);
    this.root.appendChild(button);
  }
}
