/** Grid container for visible workspace cells. */

import type { WorkspaceLayout } from "./state.js";

export interface GridCellElement {
  readonly element: HTMLElement;
}

export class WorkspaceGrid {
  readonly element: HTMLElement;

  constructor(document: Document) {
    const element = document.createElement("div");
    element.className = "atlas-workspace-grid";
    element.setAttribute("data-atlas-workspace-grid", "");
    element.setAttribute("role", "grid");
    element.style.position = "relative";
    element.style.display = "grid";
    element.style.gap = "1px";
    element.style.minWidth = "0";
    element.style.minHeight = "0";
    element.style.width = "100%";
    element.style.height = "auto";
    element.style.flex = "1 1 auto";
    element.style.overflow = "hidden";
    element.style.background = "var(--atlas-workspace-border, #2a303a)";
    this.element = element;
  }

  setLayout(layout: WorkspaceLayout): void {
    this.element.style.gridTemplateColumns = `repeat(${layout.cols}, minmax(0, 1fr))`;
    this.element.style.gridTemplateRows = `repeat(${layout.rows}, minmax(0, 1fr))`;
    this.element.setAttribute("data-atlas-grid-rows", String(layout.rows));
    this.element.setAttribute("data-atlas-grid-cols", String(layout.cols));
    this.element.setAttribute("aria-rowcount", String(layout.rows));
    this.element.setAttribute("aria-colcount", String(layout.cols));
  }

  setCells(cells: readonly GridCellElement[]): void {
    while (this.element.children[0]) this.element.removeChild(this.element.children[0]);
    for (const cell of cells) this.element.appendChild(cell.element);
  }

  destroy(): void {
    this.element.remove();
  }
}
