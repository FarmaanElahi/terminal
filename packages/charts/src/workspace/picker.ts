/**
 * Package-owned workspace picker.
 *
 * The picker is the only workspace-list surface. It renders as an accessible
 * modal inside the workspace host, uses workspace theme tokens, and delegates
 * all persistence to the workspace manager.
 */

import { toError } from "./errors.js";
import type { WorkspaceManager } from "./manager.js";
import type { ThemeName } from "./theme.js";
import type { WorkspaceMeta } from "./types.js";

export interface WorkspacePickerOptions {
  host: HTMLElement;
  manager: WorkspaceManager;
  theme?: ThemeName;
  onClose?: () => void;
}

type PickerMode =
  | { kind: "none" }
  | { kind: "rename"; id: string }
  | { kind: "delete"; id: string };

let pickerSequence = 0;

export class WorkspacePicker {
  private readonly host: HTMLElement;
  private readonly manager: WorkspaceManager;
  private readonly document: Document;
  private readonly onClose: (() => void) | undefined;
  private theme: ThemeName;
  private root: HTMLElement | null = null;
  private previousFocus: HTMLElement | null = null;
  private mode: PickerMode = { kind: "none" };
  private error: string | null = null;
  private busy = false;
  private destroyed = false;
  private newInput: HTMLInputElement | null = null;
  private renameInput: HTMLInputElement | null = null;
  private readonly titleId: string;

  constructor(options: WorkspacePickerOptions) {
    this.host = options.host;
    this.manager = options.manager;
    this.theme = options.theme ?? "dark";
    this.onClose = options.onClose;
    this.document = resolveDocument(options.host);
    this.titleId = `atlas-workspace-picker-title-${++pickerSequence}`;
  }

  get isOpen(): boolean {
    return this.root !== null;
  }

  open(): void {
    if (this.destroyed) throw new Error("WorkspacePicker has been destroyed.");
    if (this.root) {
      this.focusInitial();
      return;
    }
    this.previousFocus = this.readActiveElement();
    const root = this.document.createElement("div");
    root.className = "atlas-workspace-picker";
    root.setAttribute("data-atlas-workspace-picker", "");
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-labelledby", this.titleId);
    root.style.position = "absolute";
    root.style.inset = "0";
    root.style.zIndex = "60";
    root.style.display = "flex";
    root.addEventListener("keydown", this.handleKeyDown);
    this.root = root;
    this.host.appendChild(root);
    this.render();
    this.focusInitial();
  }

  close(): void {
    if (!this.root) return;
    this.root.remove();
    this.root = null;
    this.mode = { kind: "none" };
    this.error = null;
    this.newInput = null;
    this.renameInput = null;
    this.restoreFocus();
    this.onClose?.();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.close();
  }

  setTheme(theme: ThemeName): void {
    this.theme = theme;
    if (this.root) this.render();
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      event.preventDefault?.();
      if (this.mode.kind === "none") this.close();
      else {
        this.mode = { kind: "none" };
        this.error = null;
        this.render();
      }
    }
  };

  private render(): void {
    const root = this.root;
    if (!root) return;
    applyTheme(root, this.theme);
    clearChildren(root);

    const backdrop = this.document.createElement("div");
    backdrop.className = "atlas-workspace-picker__backdrop";
    backdrop.setAttribute("data-atlas-picker-backdrop", "");
    backdrop.style.position = "absolute";
    backdrop.style.inset = "0";
    backdrop.style.background = "var(--atlas-picker-scrim, rgba(3, 6, 9, 0.56))";
    backdrop.addEventListener("click", () => this.close());
    root.appendChild(backdrop);

    const panel = this.document.createElement("section");
    panel.className = "atlas-workspace-picker__panel";
    panel.setAttribute("data-atlas-picker-panel", "");
    panel.style.position = "relative";
    panel.style.margin = "auto";
    panel.style.width = "min(440px, calc(100% - 32px))";
    panel.style.maxHeight = "calc(100% - 48px)";
    panel.style.overflow = "auto";
    panel.style.padding = "18px";
    panel.style.borderRadius = "10px";
    panel.style.background = "var(--atlas-picker-surface, #171a21)";
    panel.style.color = "var(--atlas-picker-text, #e7eaf0)";
    panel.style.border = "1px solid var(--atlas-picker-border, #2d3440)";
    panel.style.boxShadow = "var(--atlas-picker-shadow, 0 18px 50px rgba(0, 0, 0, 0.45))";
    panel.addEventListener("click", (event) => event.stopPropagation?.());
    root.appendChild(panel);

    panel.appendChild(this.renderHeader());
    panel.appendChild(this.renderCreate());
    panel.appendChild(this.renderList());
    if (this.error) panel.appendChild(this.renderError());
  }

  private renderHeader(): HTMLElement {
    const header = this.document.createElement("header");
    header.style.display = "flex";
    header.style.alignItems = "center";
    header.style.justifyContent = "space-between";
    header.style.gap = "12px";
    header.style.marginBottom = "14px";

    const title = this.document.createElement("h2");
    title.id = this.titleId;
    title.textContent = "Workspaces";
    title.style.margin = "0";
    title.style.fontSize = "16px";
    title.style.fontWeight = "600";
    header.appendChild(title);

    header.appendChild(this.button("Close", "close", () => this.close(), "Close workspace picker"));
    return header;
  }

  private renderCreate(): HTMLElement {
    const section = this.document.createElement("form");
    section.className = "atlas-workspace-picker__create";
    section.setAttribute("data-atlas-picker-create", "");
    section.style.display = "flex";
    section.style.gap = "8px";
    section.style.marginBottom = "14px";
    section.addEventListener("submit", (event) => {
      event.preventDefault?.();
      void this.submitCreate();
    });

    const input = this.document.createElement("input");
    input.type = "text";
    input.value = "";
    input.setAttribute("data-atlas-picker-input", "new");
    input.setAttribute("aria-label", "New workspace name");
    input.setAttribute("placeholder", "New workspace");
    input.style.flex = "1";
    input.style.minWidth = "0";
    input.style.padding = "7px 8px";
    input.style.borderRadius = "6px";
    input.style.border = "1px solid var(--atlas-picker-border, #2d3440)";
    input.style.background = "var(--atlas-picker-input, #10131a)";
    input.style.color = "inherit";
    this.newInput = input;
    section.appendChild(input);

    const create = this.button("Create", "create", () => void this.submitCreate());
    create.setAttribute("data-atlas-picker-submit", "");
    section.appendChild(create);
    return section;
  }

  private renderList(): HTMLElement {
    const list = this.document.createElement("div");
    list.className = "atlas-workspace-picker__list";
    list.setAttribute("data-atlas-picker-list", "");
    list.style.display = "grid";
    list.style.gap = "8px";

    const activeId = this.manager.active().id;
    const workspaces = [...this.manager.list()].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
    for (const meta of workspaces) {
      list.appendChild(this.renderRow(meta, meta.id === activeId));
    }
    return list;
  }

  private renderRow(meta: WorkspaceMeta, active: boolean): HTMLElement {
    const row = this.document.createElement("div");
    row.className = "atlas-workspace-picker__item";
    row.setAttribute("data-atlas-workspace-id", meta.id);
    row.setAttribute("data-atlas-picker-row", "");
    if (active) row.setAttribute("data-atlas-picker-active", "true");
    row.style.display = "grid";
    row.style.gap = "6px";
    row.style.padding = "9px";
    row.style.borderRadius = "8px";
    row.style.border = active
      ? "1px solid var(--atlas-picker-accent, #4c8dff)"
      : "1px solid var(--atlas-picker-border, #2d3440)";
    row.style.background = active
      ? "var(--atlas-picker-active, #1d2636)"
      : "var(--atlas-picker-row, #141820)";

    if (this.mode.kind === "rename" && this.mode.id === meta.id) {
      row.appendChild(this.renderRename(meta));
      return row;
    }
    if (this.mode.kind === "delete" && this.mode.id === meta.id) {
      row.appendChild(this.renderDelete(meta));
      return row;
    }

    const heading = this.document.createElement("div");
    heading.style.display = "flex";
    heading.style.alignItems = "center";
    heading.style.gap = "8px";

    const select = this.document.createElement("button");
    select.type = "button";
    select.className = "atlas-workspace-picker__select";
    select.setAttribute("data-atlas-picker-action", "switch");
    select.setAttribute("data-atlas-workspace-target", meta.id);
    select.setAttribute("aria-pressed", active ? "true" : "false");
    select.style.flex = "1";
    select.style.minWidth = "0";
    select.style.textAlign = "left";
    select.style.background = "transparent";
    select.style.border = "0";
    select.style.color = "inherit";
    select.style.cursor = "pointer";
    select.style.padding = "2px";
    select.textContent = meta.name;
    select.addEventListener("click", () => void this.submitSwitch(meta.id));
    heading.appendChild(select);

    const actions = this.document.createElement("div");
    actions.style.display = "flex";
    actions.style.gap = "4px";
    actions.appendChild(this.button("Rename", "rename", () => {
      this.mode = { kind: "rename", id: meta.id };
      this.error = null;
      this.render();
      this.renameInput?.focus();
    }, `Rename ${meta.name}`, meta.id));
    actions.appendChild(this.button("Delete", "delete", () => {
      this.mode = { kind: "delete", id: meta.id };
      this.error = null;
      this.render();
    }, `Delete ${meta.name}`, meta.id));
    heading.appendChild(actions);
    row.appendChild(heading);

    const detail = this.document.createElement("div");
    detail.className = "atlas-workspace-picker__meta";
    detail.textContent = `${active ? "Active" : "Workspace"} · Last opened ${formatOpened(meta.lastOpenedAt)}`;
    detail.style.fontSize = "11px";
    detail.style.opacity = "0.72";
    row.appendChild(detail);
    return row;
  }

  private renderRename(meta: WorkspaceMeta): HTMLElement {
    const form = this.document.createElement("form");
    form.style.display = "flex";
    form.style.gap = "6px";
    form.addEventListener("submit", (event) => {
      event.preventDefault?.();
      void this.submitRename(meta.id);
    });

    const input = this.document.createElement("input");
    input.type = "text";
    input.value = meta.name;
    input.setAttribute("data-atlas-picker-input", "rename");
    input.setAttribute("aria-label", `Rename ${meta.name}`);
    input.style.flex = "1";
    input.style.minWidth = "0";
    input.style.padding = "6px 8px";
    input.style.borderRadius = "6px";
    input.style.border = "1px solid var(--atlas-picker-border, #2d3440)";
    input.style.background = "var(--atlas-picker-input, #10131a)";
    input.style.color = "inherit";
    this.renameInput = input;
    form.appendChild(input);
    form.appendChild(this.button("Save", "rename-save", () => void this.submitRename(meta.id), `Save ${meta.name}`, meta.id));
    form.appendChild(this.button("Cancel", "cancel", () => {
      this.mode = { kind: "none" };
      this.error = null;
      this.render();
    }, "Cancel rename", meta.id));
    return form;
  }

  private renderDelete(meta: WorkspaceMeta): HTMLElement {
    const wrap = this.document.createElement("div");
    wrap.setAttribute("data-atlas-picker-confirm", meta.id);
    wrap.style.display = "grid";
    wrap.style.gap = "8px";

    const question = this.document.createElement("div");
    question.textContent = `Delete “${meta.name}”? This cannot be undone.`;
    wrap.appendChild(question);

    const actions = this.document.createElement("div");
    actions.style.display = "flex";
    actions.style.gap = "6px";
    actions.appendChild(this.button("Delete workspace", "delete-confirm", () => void this.submitDelete(meta.id), `Confirm delete ${meta.name}`, meta.id));
    actions.appendChild(this.button("Cancel", "cancel", () => {
      this.mode = { kind: "none" };
      this.error = null;
      this.render();
    }, "Cancel delete", meta.id));
    wrap.appendChild(actions);
    return wrap;
  }

  private renderError(): HTMLElement {
    const error = this.document.createElement("div");
    error.setAttribute("data-atlas-picker-error", "");
    error.setAttribute("role", "alert");
    error.style.marginTop = "12px";
    error.style.padding = "8px";
    error.style.borderRadius = "6px";
    error.style.background = "rgba(220, 70, 70, 0.16)";
    error.style.color = "#ffb4b4";
    error.textContent = this.error ?? "";
    return error;
  }

  private button(
    label: string,
    action: string,
    run: () => void,
    ariaLabel?: string,
    workspaceId?: string,
  ): HTMLButtonElement {
    const button = this.document.createElement("button");
    button.type = "button";
    button.className = "atlas-workspace-picker__button";
    button.setAttribute("data-atlas-picker-action", action);
    if (workspaceId) button.setAttribute("data-atlas-workspace-target", workspaceId);
    if (ariaLabel) button.setAttribute("aria-label", ariaLabel);
    button.textContent = label;
    button.style.padding = "6px 9px";
    button.style.borderRadius = "6px";
    button.style.border = "1px solid var(--atlas-picker-border, #2d3440)";
    button.style.background = "var(--atlas-picker-button, #202735)";
    button.style.color = "inherit";
    button.style.cursor = "pointer";
    button.addEventListener("click", (event) => {
      event.preventDefault?.();
      if (!this.busy) run();
    });
    return button;
  }

  private async submitCreate(): Promise<void> {
    if (this.busy) return;
    const name = this.newInput?.value.trim() ?? "";
    if (!name) {
      this.error = "Workspace name is required.";
      this.render();
      return;
    }
    this.busy = true;
    this.error = null;
    try {
      const created = await this.manager.create({ name });
      await this.manager.switch(created.id);
    } catch (error) {
      this.error = toError(error).message;
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private async submitRename(id: string): Promise<void> {
    if (this.busy) return;
    const name = this.renameInput?.value.trim() ?? "";
    if (!name) {
      this.error = "Workspace name is required.";
      this.render();
      return;
    }
    this.busy = true;
    this.error = null;
    try {
      await this.manager.rename(id, name);
      this.mode = { kind: "none" };
    } catch (error) {
      this.error = toError(error).message;
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private async submitDelete(id: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.error = null;
    try {
      await this.manager.delete(id);
      this.mode = { kind: "none" };
    } catch (error) {
      this.error = toError(error).message;
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private async submitSwitch(id: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.error = null;
    try {
      await this.manager.switch(id);
    } catch (error) {
      this.error = toError(error).message;
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private focusInitial(): void {
    if (this.mode.kind === "rename") {
      this.renameInput?.focus();
      return;
    }
    this.newInput?.focus();
  }

  private readActiveElement(): HTMLElement | null {
    const documentWithActive = this.document as Document & { activeElement?: unknown };
    const active = documentWithActive.activeElement;
    return active instanceof HTMLElement ? active : null;
  }

  private restoreFocus(): void {
    const target = this.previousFocus;
    this.previousFocus = null;
    if (target && typeof target.focus === "function") target.focus();
  }
}

function clearChildren(element: HTMLElement): void {
  while (element.children[0]) element.removeChild(element.children[0]);
}

function resolveDocument(host: HTMLElement): Document {
  const owner = host.ownerDocument;
  if (owner) return owner;
  if (typeof document !== "undefined") return document;
  throw new Error("WorkspacePicker requires a DOM document.");
}

function applyTheme(root: HTMLElement, theme: ThemeName): void {
  root.setAttribute("data-atlas-theme", theme);
  // The picker inherits the workspace palette. Keep fallbacks so the component
  // remains legible if a host mounts it without the workspace token root.
  const fallback = theme === "light"
    ? {
        surface: "#f8f5ed",
        text: "#20272c",
        border: "#d8d1c3",
        input: "#ffffff",
        row: "#f7f4ec",
        active: "rgba(165, 106, 37, 0.10)",
        accent: "#a56a25",
        button: "#ffffff",
        scrim: "rgba(58, 48, 32, 0.24)",
        shadow: "0 18px 50px rgba(58, 48, 32, 0.18)",
      }
    : {
        surface: "#10161c",
        text: "#e5ebee",
        border: "#24303a",
        input: "#161f27",
        row: "#0c1116",
        active: "rgba(215, 164, 95, 0.13)",
        accent: "#d7a45f",
        button: "#161f27",
        scrim: "rgba(3, 6, 9, 0.56)",
        shadow: "0 18px 50px rgba(0, 0, 0, 0.45)",
      };
  setToken(root, "--atlas-picker-surface", `var(--atlas-surface, ${fallback.surface})`);
  setToken(root, "--atlas-picker-text", `var(--atlas-text, ${fallback.text})`);
  setToken(root, "--atlas-picker-border", `var(--atlas-border, ${fallback.border})`);
  setToken(root, "--atlas-picker-input", `var(--atlas-input, ${fallback.input})`);
  setToken(root, "--atlas-picker-row", `var(--atlas-cell-background, ${fallback.row})`);
  setToken(root, "--atlas-picker-active", `var(--atlas-accent-soft, ${fallback.active})`);
  setToken(root, "--atlas-picker-accent", `var(--atlas-accent, ${fallback.accent})`);
  setToken(root, "--atlas-picker-button", `var(--atlas-button, ${fallback.button})`);
  setToken(root, "--atlas-picker-scrim", `var(--atlas-scrim, ${fallback.scrim})`);
  setToken(root, "--atlas-picker-shadow", `var(--atlas-shadow, ${fallback.shadow})`);
  root.style.color = "var(--atlas-picker-text)";
}

function setToken(element: HTMLElement, name: string, value: string): void {
  const style = element.style as CSSStyleDeclaration & {
    setProperty?: (property: string, tokenValue: string) => void;
  };
  if (typeof style.setProperty === "function") style.setProperty(name, value);
}

function formatOpened(timestamp: number): string {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return "unknown";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
