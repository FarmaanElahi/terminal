import {
  DEFAULT_DRAWING_STYLE,
  DRAWING_TOOL_DEFS,
  drawingCapabilities,
  drawingSettingsTabs,
  drawingTimeInputValue,
  effectiveDrawingStyle,
  parseDrawingTimeInput,
} from "../../charts/src/core/drawings.js";
import { icon } from "./icons.js";
import {
  formatTimeframe,
  parseTimeframe,
  timeframeOptionLabel,
} from "../../charts/src/core/timeframe.js";

const WIDTHS = [0.5, 1, 1.5, 2, 3, 4, 6];
const TEXT_SIZES = [9, 10, 11, 12, 14, 16, 20, 24, 32];
const ARROW_SIZES = [5, 6, 8, 10, 14, 18];
const DASH_CYCLE = ["solid", "dashed", "dotted"];
const ALIGN_CYCLE = ["left", "center", "right"];
const ALIGN_ICON = { left: "align-left", center: "align-center", right: "align-right" };
const DASH_LABEL = { solid: "Solid", dashed: "Dashed", dotted: "Dotted" };
const TOOLBAR_POSITION_KEY = "meridian:drawing-toolbar-position:v1";

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const number = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const isHex = (value) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
const hex = (value, fallback) => (isHex(value) ? value : fallback);

function options(values, selected, labels = {}) {
  return values
    .map((value) => `<option value="${value}"${String(value) === String(selected) ? " selected" : ""}>${labels[value] ?? value}</option>`)
    .join("");
}

function setSelect(select, value) {
  if (!select) return;
  const text = String(value);
  if (![...select.options].some((option) => option.value === text)) {
    const option = document.createElement("option");
    option.value = text;
    option.textContent = text;
    select.appendChild(option);
  }
  select.value = text;
}

function toolbarMarkup() {
  return `
    <button type="button" class="dtb__grip" id="dtb-handle" aria-label="Drag drawing toolbar" title="Drag toolbar">${icon("grip", 16)}</button>
    <span class="dtb__title" id="dtb-title">Drawing</span>
    <span class="dtb__sep"></span>
    <label class="dtb__swatch" data-cap="strokeColor" title="Line color"><input id="dtb-color" type="color" aria-label="Line color"></label>
    <select id="dtb-width" data-cap="strokeWidth" class="dtb__select" aria-label="Line width" title="Line width">
      ${options(WIDTHS, 1.5).replace(/<option value="([^"]+)"/g, '<option value="$1"')}
    </select>
    <button type="button" class="dtb__btn" data-cap="dash" id="dtb-dash" data-action="dash" aria-label="Line style" title="Line style">${icon("dash", 17)}</button>
    <span class="dtb__sep" data-cap="fill"></span>
    <label class="dtb__swatch" data-cap="fill" title="Fill color"><input id="dtb-fill" type="color" aria-label="Fill color"></label>
    <input id="dtb-fill-opacity" data-cap="fill" class="dtb__range" type="range" min="0" max="1" step="0.05" aria-label="Fill opacity" title="Fill opacity">
    <span class="dtb__sep" data-cap="text"></span>
    <select id="dtb-text-size" data-cap="text" class="dtb__select" aria-label="Text size" title="Text size">
      ${options(TEXT_SIZES, 11)}
    </select>
    <button type="button" class="dtb__btn" data-cap="text" id="dtb-bold" data-action="bold" aria-label="Bold" title="Bold">${icon("bold", 16)}</button>
    <button type="button" class="dtb__btn" data-cap="text" id="dtb-italic" data-action="italic" aria-label="Italic" title="Italic">${icon("italic", 16)}</button>
    <button type="button" class="dtb__btn" data-cap="text" id="dtb-align" data-action="align" aria-label="Text alignment" title="Text alignment">${icon("align-left", 16)}</button>
    <label class="dtb__swatch" data-cap="text" title="Text background"><input id="dtb-text-bg" type="color" aria-label="Text background"></label>
    <span class="dtb__sep" data-cap="arrow"></span>
    <select id="dtb-arrow-size" data-cap="arrow" class="dtb__select" aria-label="Arrowhead size" title="Arrowhead size">
      ${options(ARROW_SIZES, 8)}
    </select>
    <span class="dtb__sep"></span>
    <button type="button" class="dtb__btn" id="dtb-send-back" data-action="send-back" aria-label="Send backward" title="Send backward">${icon("send-backward", 16)}</button>
    <button type="button" class="dtb__btn" id="dtb-bring-forward" data-action="bring-forward" aria-label="Bring forward" title="Bring forward">${icon("bring-forward", 16)}</button>
    <span class="dtb__sep"></span>
    <button type="button" class="dtb__btn" id="dtb-settings" data-action="settings" aria-label="Drawing settings" title="Drawing settings">${icon("gear", 16)}</button>
    <button type="button" class="dtb__btn" id="dtb-hide" data-action="hide" aria-label="Hide drawing" title="Hide drawing">${icon("eye", 16)}</button>
    <button type="button" class="dtb__btn" id="dtb-lock" data-action="lock" aria-label="Lock drawing" title="Lock drawing">${icon("lock", 16)}</button>
    <button type="button" class="dtb__btn" id="dtb-more" data-action="more" aria-label="More drawing actions" title="More actions">${icon("more", 16)}</button>
    <button type="button" class="dtb__btn dtb__btn--danger" id="dtb-delete" data-action="delete" aria-label="Delete drawing" title="Delete drawing">${icon("trash", 16)}</button>
  `;
}

function dialogMarkup() {
  return `
    <div class="modal drawing-settings" id="drawing-settings-dialog" role="dialog" aria-modal="true" aria-labelledby="drawing-settings-title" hidden>
      <div class="modal__scrim" data-dialog-close></div>
      <div class="modal__card drawing-settings__card">
        <div class="modal__head">
          <div>
            <div class="modal__eyebrow">Drawing settings</div>
            <h2 id="drawing-settings-title">Drawing</h2>
          </div>
          <button type="button" class="icon-btn" id="ds-close" aria-label="Close drawing settings">${icon("close", 17)}</button>
        </div>
        <div class="drawing-tabs" role="tablist" aria-label="Drawing settings sections">
          <button type="button" role="tab" data-dtab="style" aria-selected="true">Style</button>
          <button type="button" role="tab" data-dtab="text" aria-selected="false">Text</button>
          <button type="button" role="tab" data-dtab="coordinates" aria-selected="false">Coordinates</button>
          <button type="button" role="tab" data-dtab="visibility" aria-selected="false">Visibility</button>
        </div>
        <div class="drawing-settings__body">
          <section class="drawing-panel" data-dpanel="style">
            <div class="ds-grid">
              <label class="ds-field" data-cap="strokeColor">Line color<input id="ds-color" type="color"></label>
              <label class="ds-field" data-cap="strokeWidth">Line width <output id="ds-width-out">1.5</output><input id="ds-width" type="range" min="0.5" max="6" step="0.5"></label>
              <label class="ds-field" data-cap="dash">Line style<select id="ds-dash">
                <option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option>
              </select></label>
              <label class="ds-field" data-cap="fill">Fill color<input id="ds-fill" type="color"></label>
              <label class="ds-field" data-cap="fill">Fill opacity <output id="ds-fill-out">0.10</output><input id="ds-fill-opacity" type="range" min="0" max="1" step="0.05"></label>
              <label class="ds-field" data-cap="arrow">Arrowhead <output id="ds-arrow-out">8</output><input id="ds-arrow" type="range" min="4" max="18" step="1"></label>
            </div>
            <div class="ds-checks">
              <label data-cap="extend"><input id="ds-extend-left" type="checkbox"> Extend left</label>
              <label data-cap="extend"><input id="ds-extend-right" type="checkbox"> Extend right</label>
              <label data-cap="endpoints">Start <select id="ds-endpoint-start"><option value="none">None</option><option value="arrow">Arrow</option><option value="circle">Circle</option><option value="square">Square</option></select></label>
              <label data-cap="endpoints">End <select id="ds-endpoint-end"><option value="none">None</option><option value="arrow">Arrow</option><option value="circle">Circle</option><option value="square">Square</option></select></label>
            </div>
            <div class="ds-section-title" data-cap="stats">Statistics</div>
            <div class="ds-checks" data-cap="stats">
              <label><input id="ds-middle" type="checkbox"> Middle point</label>
              <label><input id="ds-price-labels" type="checkbox"> Price labels</label>
              <label><input id="ds-price-range" type="checkbox"> Price range</label>
              <label><input id="ds-percent" type="checkbox"> Percent change</label>
            </div>
          </section>
          <section class="drawing-panel" data-dpanel="text" hidden>
            <label class="ds-field">Content<textarea id="ds-text" rows="3" maxlength="240"></textarea></label>
            <div class="ds-grid">
              <label class="ds-field">Font size <output id="ds-text-size-out">11</output><input id="ds-text-size" type="range" min="8" max="32" step="1"></label>
              <label class="ds-field">Alignment<select id="ds-align"><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></label>
              <label class="ds-field">Text color<input id="ds-text-color" type="color"></label>
              <label class="ds-field">Background<input id="ds-text-bg" type="color"></label>
            </div>
            <div class="ds-checks">
              <label><input id="ds-bold" type="checkbox"> Bold</label>
              <label><input id="ds-italic" type="checkbox"> Italic</label>
              <label><input id="ds-text-bg-enabled" type="checkbox"> Background fill</label>
            </div>
          </section>
          <section class="drawing-panel" data-dpanel="coordinates" hidden>
            <div class="ds-coordinates" id="ds-coordinates"></div>
            <p class="ds-note">Times are edited in UTC and snap to the nearest visible bar when painted.</p>
          </section>
          <section class="drawing-panel" data-dpanel="visibility" hidden>
            <div class="ds-checks ds-checks--stack">
              <label><input id="ds-visible" type="checkbox"> Visible on chart</label>
              <label><input id="ds-locked" type="checkbox"> Locked (prevents editing and deletion)</label>
            </div>
            <div class="ds-section-title">Visible timeframes</div>
            <div class="ds-checks" id="ds-timeframes"></div>
            <p class="ds-note">A drawing belongs to one symbol/timeframe bucket; these flags let shared documents hide it on other periods.</p>
          </section>
        </div>
        <div class="drawing-settings__actions">
          <button type="button" class="btn btn--ghost" id="ds-reset">Reset style</button>
          <div class="drawing-settings__actions-right">
            <button type="button" class="btn btn--ghost" id="ds-cancel">Cancel</button>
            <button type="button" class="btn btn--primary" id="ds-done">Done</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

/**
 * Floating drawing toolbar plus the expanded tabbed settings dialog.
 * Live inputs preview immediately and commit once when the gesture ends.
 */
export class DrawingSettingsPanel {
  constructor({ app, shell, chart, notify = () => {} }) {
    this.app = app;
    this.shell = shell;
    this.chart = chart;
    this.notify = notify;
    this.currentId = null;
    this.renderedType = null;
    this.placed = false;
    this.positionRestored = false;
    this.savedToolbarPosition = this.loadToolbarPosition();
    this.drag = null;
    this.timer = null;
    this.dialogOpen = false;
    this.activeTab = "style";
    this.coordinateCount = 0;
    this.timeframeOptions = [];
    this.timeframeSignature = "";
    this.resizeObserver = null;
    this.onResize = () => this.clampToShell();

    shell.insertAdjacentHTML("beforeend", `<div class="dtoolbar" id="drawing-toolbar" role="toolbar" aria-label="Selected drawing" hidden>${toolbarMarkup()}</div>`);
    shell.insertAdjacentHTML(
      "beforeend",
      `<div class="dtb-menu" id="drawing-more-menu" role="menu" hidden>
        <button type="button" role="menuitem" data-more="settings">${icon("gear", 14)} Settings</button>
        <button type="button" role="menuitem" data-more="reset">${icon("undo", 14)} Reset style</button>
        <button type="button" role="menuitem" data-more="delete">${icon("trash", 14)} Delete</button>
      </div>`,
    );
    app.insertAdjacentHTML("beforeend", dialogMarkup());

    this.toolbar = shell.querySelector("#drawing-toolbar");
    this.menu = shell.querySelector("#drawing-more-menu");
    this.dialog = app.querySelector("#drawing-settings-dialog");
    this.$ = (selector) => this.toolbar.querySelector(selector);
    this.bind();
    window.addEventListener("resize", this.onResize);
    if (typeof ResizeObserver === "function") {
      this.resizeObserver = new ResizeObserver(this.onResize);
      this.resizeObserver.observe(shell);
    }
  }

  selected() {
    if (!this.chart.selectedId) return null;
    return this.chart.drawings.find((drawing) => drawing.id === this.chart.selectedId) ?? null;
  }

  bind() {
    this.toolbar.addEventListener("pointerdown", (event) => {
      if (!event.target.closest("#dtb-handle")) return;
      event.preventDefault();
      const handle = this.$("#dtb-handle");
      handle.setPointerCapture?.(event.pointerId);
      const rect = this.toolbar.getBoundingClientRect();
      const shellRect = this.shell.getBoundingClientRect();
      this.drag = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        left: rect.left - shellRect.left,
        top: rect.top - shellRect.top,
      };
    });
    this.toolbar.addEventListener("pointermove", (event) => {
      if (!this.drag || event.pointerId !== this.drag.pointerId) return;
      this.setToolbarPosition(
        this.drag.left + (event.clientX - this.drag.startX),
        this.drag.top + (event.clientY - this.drag.startY),
      );
    });
    const endDrag = (event) => {
      if (!this.drag || event.pointerId !== this.drag.pointerId) return;
      this.$("#dtb-handle")?.releasePointerCapture?.(event.pointerId);
      this.drag = null;
      this.saveToolbarPosition();
    };
    this.toolbar.addEventListener("pointerup", endDrag);
    this.toolbar.addEventListener("pointercancel", endDrag);

    this.toolbar.addEventListener("click", (event) => this.onToolbarClick(event));
    this.toolbar.addEventListener("input", (event) => this.onToolbarInput(event));
    this.toolbar.addEventListener("change", (event) => this.onToolbarChange(event));
    this.menu.addEventListener("click", (event) => this.onMoreClick(event));
    this.dialog.addEventListener("click", (event) => this.onDialogClick(event));
    this.dialog.addEventListener("input", (event) => this.onDialogInput(event));
    this.dialog.addEventListener("change", (event) => this.onDialogChange(event));

    document.addEventListener("pointerdown", (event) => {
      if (this.menu.hidden) return;
      if (this.menu.contains(event.target) || this.toolbar.contains(event.target)) return;
      this.menu.hidden = true;
    }, true);

    this.keyHandler = (event) => {
      if (!this.dialogOpen || event.key !== "Escape") return;
      event.stopPropagation();
      this.closeDialog(true);
    };
  }

  onToolbarClick(event) {
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (action === "settings") this.openDialog("style");
    else if (action === "more") this.toggleMenu();
    else if (action === "lock") this.toggleLock();
    else if (action === "hide") this.toggleHidden();
    else if (action === "delete") this.remove();
    else if (action === "dash") this.cycleDash();
    else if (action === "bold") this.toggleTextFlag("bold");
    else if (action === "italic") this.toggleTextFlag("italic");
    else if (action === "align") this.cycleAlign();
    else if (action === "send-back") this.reorder(-1);
    else if (action === "bring-forward") this.reorder(1);
  }

  onToolbarInput(event) {
    const style = this.drawingStyle();
    if (!style) return;
    const id = event.target.id;
    if (id === "dtb-color") this.preview({ style: { color: event.target.value } });
    else if (id === "dtb-fill") this.preview({ style: { fillColor: event.target.value } });
    else if (id === "dtb-fill-opacity") this.preview({ style: { fillOpacity: number(event.target.value, style.fillOpacity) } });
    else if (id === "dtb-text-bg") this.preview({ style: { textBackground: event.target.value } });
  }

  onToolbarChange(event) {
    const id = event.target.id;
    if (id === "dtb-color" || id === "dtb-fill" || id === "dtb-fill-opacity" || id === "dtb-text-bg") {
      this.flush();
    } else if (id === "dtb-width") {
      this.commitNow({ style: { width: number(event.target.value, 1.5) } });
    } else if (id === "dtb-text-size") {
      this.commitNow({ style: { textSize: number(event.target.value, 11) } });
    } else if (id === "dtb-arrow-size") {
      this.commitNow({ style: { arrowSize: number(event.target.value, 8) } });
    }
  }

  onMoreClick(event) {
    const action = event.target.closest("[data-more]")?.dataset.more;
    this.menu.hidden = true;
    if (action === "settings") this.openDialog("style");
    else if (action === "reset") this.resetStyle();
    else if (action === "delete") this.remove();
  }

  onDialogClick(event) {
    const tab = event.target.closest("[data-dtab]")?.dataset.dtab;
    if (tab) {
      this.setTab(tab);
      return;
    }
    if (event.target.closest("[data-dialog-close]") || event.target.closest("#ds-close") || event.target.closest("#ds-done")) {
      this.closeDialog(true);
      return;
    }
    if (event.target.closest("#ds-cancel")) {
      this.closeDialog(false);
      return;
    }
    if (event.target.closest("#ds-reset")) {
      this.resetStyle();
    }
  }

  onDialogInput(event) {
    const target = event.target;
    if (target.id === "ds-text") {
      this.preview({ text: target.value }, false);
    } else if (target.id === "ds-color") this.preview({ style: { color: target.value } }, false);
    else if (target.id === "ds-fill") this.preview({ style: { fillColor: target.value } }, false);
    else if (target.id === "ds-text-color") this.preview({ style: { textColor: target.value } }, false);
    else if (target.id === "ds-text-bg") this.preview({ style: { textBackground: target.value } }, false);
    else if (target.id === "ds-width") this.preview({ style: { width: number(target.value, 1.5) } }, false);
    else if (target.id === "ds-fill-opacity") this.preview({ style: { fillOpacity: number(target.value, 0.1) } }, false);
    else if (target.id === "ds-arrow") this.preview({ style: { arrowSize: number(target.value, 8) } }, false);
    else if (target.id === "ds-text-size") this.preview({ style: { textSize: number(target.value, 11) } }, false);
    else if (target.dataset.anchorTime !== undefined) this.editCoordinate(target, "time");
    else if (target.dataset.anchorPrice !== undefined) this.editCoordinate(target, "price");
  }

  onDialogChange(event) {
    const target = event.target;
    if (target.tagName === "SELECT" || target.type === "checkbox") this.changeDialogField(target);
  }

  changeDialogField(target) {
    const style = this.drawingStyle();
    if (!style) return;
    let patch = null;
    if (target.id === "ds-dash") patch = { style: { dash: target.value } };
    else if (target.id === "ds-align") patch = { style: { textAlign: target.value } };
    else if (target.id === "ds-endpoint-start") patch = { style: { endpointStart: target.value } };
    else if (target.id === "ds-endpoint-end") patch = { style: { endpointEnd: target.value } };
    else if (target.id === "ds-bold") patch = { style: { bold: target.checked } };
    else if (target.id === "ds-italic") patch = { style: { italic: target.checked } };
    else if (target.id === "ds-text-bg-enabled") {
      patch = { style: { textBackground: target.checked ? hex(this.dialog.querySelector("#ds-text-bg")?.value, "#26323b") : null } };
    } else if (target.id === "ds-extend-left") patch = { style: { extendLeft: target.checked } };
    else if (target.id === "ds-extend-right") patch = { style: { extendRight: target.checked } };
    else if (target.id === "ds-middle") patch = { style: { showMiddlePoint: target.checked } };
    else if (target.id === "ds-price-labels") patch = { style: { showPriceLabels: target.checked } };
    else if (target.id === "ds-price-range") patch = { style: { showPriceRange: target.checked } };
    else if (target.id === "ds-percent") patch = { style: { showPercentChange: target.checked } };
    if (patch) {
      this.preview(patch, false);
      return;
    }
    if (target.id === "ds-visible") this.updateState({ hidden: !target.checked });
    else if (target.id === "ds-locked") this.updateState({ locked: target.checked });
    else if (target.dataset.dtf) this.updateTimeframes();
  }

  drawingStyle() {
    const drawing = this.selected();
    return drawing ? effectiveDrawingStyle(drawing) : null;
  }

  preview(patch, autoCommit = true) {
    const drawing = this.selected();
    if (!drawing || drawing.locked) return;
    if (!this.chart.beginDrawingEdit(drawing.id)) return;
    this.chart.previewDrawing(drawing.id, patch);
    if (autoCommit) this.queueCommit();
    this.syncToolbar();
    this.syncDialog();
  }

  queueCommit() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.chart.commitDrawingEdit();
    }, 350);
  }

  flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.chart.commitDrawingEdit();
    this.syncToolbar();
    this.syncDialog();
  }

  cancel() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.chart.cancelDrawingEdit();
    this.syncToolbar();
    this.syncDialog();
  }

  commitNow(patch) {
    const drawing = this.selected();
    if (!drawing || drawing.locked) return;
    this.flush();
    if (this.chart.beginDrawingEdit(drawing.id)) {
      this.chart.previewDrawing(drawing.id, patch);
      this.chart.commitDrawingEdit();
    }
    this.syncToolbar();
    this.syncDialog();
  }

  updateState(patch) {
    const drawing = this.selected();
    if (!drawing) return;
    this.flush();
    this.chart.updateDrawing(drawing.id, patch);
    this.syncToolbar();
    this.syncDialog();
    const next = this.selected();
    if (next) this.syncPlacement(next);
  }

  toggleLock() {
    const drawing = this.selected();
    if (!drawing) return;
    this.updateState({ locked: !drawing.locked });
  }

  toggleHidden() {
    const drawing = this.selected();
    if (!drawing) return;
    this.updateState({ hidden: !drawing.hidden });
  }

  cycleDash() {
    const style = this.drawingStyle();
    if (!style) return;
    const index = DASH_CYCLE.indexOf(style.dash);
    this.commitNow({ style: { dash: DASH_CYCLE[(index + 1) % DASH_CYCLE.length] } });
  }

  cycleAlign() {
    const style = this.drawingStyle();
    if (!style) return;
    const index = ALIGN_CYCLE.indexOf(style.textAlign);
    this.commitNow({ style: { textAlign: ALIGN_CYCLE[(index + 1) % ALIGN_CYCLE.length] } });
  }

  toggleTextFlag(key) {
    const style = this.drawingStyle();
    if (!style) return;
    this.commitNow({ style: { [key]: !style[key] } });
  }

  reorder(delta) {
    const drawing = this.selected();
    if (!drawing) return;
    if (delta < 0) this.chart.sendDrawingBackward(drawing.id);
    else this.chart.bringDrawingForward(drawing.id);
    this.syncToolbar();
  }

  remove() {
    this.chart.deleteSelected();
    this.render();
  }

  resetStyle() {
    const drawing = this.selected();
    if (!drawing || drawing.locked) return;
    if (this.dialogOpen) this.preview({ style: { ...DEFAULT_DRAWING_STYLE } }, false);
    else this.commitNow({ style: { ...DEFAULT_DRAWING_STYLE } });
    this.notify("Drawing style reset");
  }

  toggleMenu() {
    const hidden = !this.menu.hidden;
    this.menu.hidden = hidden;
    if (!hidden) return;
    const rect = this.toolbar.getBoundingClientRect();
    const shellRect = this.shell.getBoundingClientRect();
    const width = this.menu.offsetWidth || 150;
    this.menu.style.left = `${Math.round(clamp(rect.right - shellRect.left - width, 8, Math.max(8, shellRect.width - width - 8)))}px`;
    this.menu.style.top = `${Math.round(rect.bottom - shellRect.top + 6)}px`;
  }

  /** Select a drawing (if needed) and open its settings dialog. */
  open(id, tab = "style") {
    if (!this.chart.drawings.some((drawing) => drawing.id === id)) return;
    if (this.chart.selectedId !== id) this.chart.selectDrawing(id);
    this.render();
    const drawing = this.selected();
    if (!drawing) return;
    const tabs = drawingSettingsTabs(drawing.type);
    this.openDialog(tabs.includes(tab) ? tab : "style");
  }

  openDialog(tab = "style") {
    const drawing = this.selected();
    if (!drawing) return;
    const tabs = drawingSettingsTabs(drawing.type);
    this.menu.hidden = true;
    this.chart.beginDrawingEdit(drawing.id);
    this.dialogOpen = true;
    this.dialog.hidden = false;
    this.setTab(tabs.includes(tab) ? tab : "style");
    this.syncDialog();
    document.addEventListener("keydown", this.keyHandler, true);
  }

  closeDialog(commit) {
    if (!this.dialogOpen) return;
    if (commit) this.flush();
    else this.cancel();
    this.dialogOpen = false;
    this.dialog.hidden = true;
    document.removeEventListener("keydown", this.keyHandler, true);
    this.syncToolbar();
  }

  setTab(tab) {
    this.activeTab = tab;
    for (const button of this.dialog.querySelectorAll("[data-dtab]")) {
      const selected = button.dataset.dtab === tab;
      button.setAttribute("aria-selected", String(selected));
      button.classList.toggle("is-active", selected);
    }
    for (const panel of this.dialog.querySelectorAll("[data-dpanel]")) {
      panel.hidden = panel.dataset.dpanel !== tab;
    }
  }

  render() {
    const drawing = this.selected();
    if (!drawing) {
      this.toolbar.hidden = true;
      this.menu.hidden = true;
      if (this.dialogOpen) this.closeDialog(true);
      this.currentId = null;
      this.renderedType = null;
      return;
    }
    if (this.chart.tool !== "cursor") {
      this.toolbar.hidden = true;
      this.menu.hidden = true;
      if (this.dialogOpen) this.closeDialog(true);
      return;
    }
    if (this.currentId !== drawing.id) {
      this.flush();
      this.currentId = drawing.id;
    }
    if (this.renderedType !== drawing.type) {
      this.toolbar.innerHTML = toolbarMarkup();
      this.renderedType = drawing.type;
    }
    this.toolbar.hidden = false;
    this.syncToolbar();
    this.syncDialog();
    this.syncPlacement(drawing);
  }

  syncToolbar() {
    const drawing = this.selected();
    if (!drawing) return;
    const style = effectiveDrawingStyle(drawing);
    const caps = drawingCapabilities(drawing.type);
    const locked = !!drawing.locked;
    const set = (selector, props) => {
      const node = this.$(selector);
      if (!node) return;
      for (const [key, value] of Object.entries(props)) {
        if (key === "hidden") node.hidden = value;
        else if (key === "text") node.textContent = value;
        else if (key === "title") node.title = value;
        else if (key === "aria-pressed") node.setAttribute("aria-pressed", String(value));
        else if (key === "dataset") Object.assign(node.dataset, value);
        else node[key] = value;
      }
    };
    set("#dtb-title", { text: DRAWING_TOOL_DEFS[drawing.type]?.label ?? "Drawing" });
    set("#dtb-color", { value: hex(style.color, drawing.type === "hline" || drawing.type === "vline" ? "#7da9d8" : "#d7a45f") });
    setSelect(this.$("#dtb-width"), style.width);
    set("#dtb-dash", { title: `Line style: ${DASH_LABEL[style.dash]}`, dataset: { dash: style.dash }, "aria-pressed": style.dash !== "solid" });
    set("#dtb-fill", { value: hex(style.fillColor, "#7cc8d8") });
    set("#dtb-fill-opacity", { value: String(style.fillOpacity) });
    setSelect(this.$("#dtb-text-size"), style.textSize);
    set("#dtb-bold", { "aria-pressed": style.bold });
    set("#dtb-italic", { "aria-pressed": style.italic });
    set("#dtb-align", { title: `Text alignment: ${style.textAlign}`, "aria-pressed": style.textAlign !== "left" });
    const alignIcon = this.$("#dtb-align");
    if (alignIcon) alignIcon.innerHTML = icon(ALIGN_ICON[style.textAlign] ?? "align-left", 16);
    set("#dtb-text-bg", { value: hex(style.textBackground, "#26323b") });
    setSelect(this.$("#dtb-arrow-size"), style.arrowSize);
    set("#dtb-hide", {
      title: drawing.hidden ? "Show drawing" : "Hide drawing",
      "aria-pressed": !!drawing.hidden,
      dataset: { hidden: String(!!drawing.hidden) },
    });
    const hide = this.$("#dtb-hide");
    if (hide) hide.innerHTML = icon(drawing.hidden ? "eye-off" : "eye", 16);
    set("#dtb-lock", {
      title: locked ? "Unlock drawing" : "Lock drawing",
      "aria-pressed": locked,
      dataset: { locked: String(locked) },
    });
    const lock = this.$("#dtb-lock");
    if (lock) lock.innerHTML = icon(locked ? "unlock" : "lock", 16);
    set("#dtb-send-back", { disabled: false });
    for (const node of this.toolbar.querySelectorAll("[data-cap]")) {
      node.hidden = !caps[node.dataset.cap];
    }
    for (const node of this.toolbar.querySelectorAll("input, select, button")) {
      if (node === this.$("#dtb-handle") || node === this.$("#dtb-lock") || node === this.$("#dtb-hide") || node === this.$("#dtb-settings")) continue;
      node.disabled = locked;
    }
    this.$("#dtb-delete")?.setAttribute("aria-disabled", String(locked));
    this.menu.querySelectorAll("button").forEach((button) => {
      button.disabled = locked && button.dataset.more !== "settings";
    });
  }

  drawingTimeframes(drawing) {
    const config = this.chart?.getTimeframeConfig?.();
    const values = [...(config?.supportedTimeframes ?? [])];
    if (this.chart?.timeframe) values.push(this.chart.timeframe);
    for (const timeframe of drawing?.timeframes ?? []) values.push(timeframe);
    const seen = new Set();
    const out = [];
    for (const value of values) {
      const parsed = parseTimeframe(value);
      if (!parsed) continue;
      const key = formatTimeframe(parsed);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(parsed);
    }
    return out;
  }

  renderTimeframeOptions(drawing) {
    const host = this.dialog.querySelector("#ds-timeframes");
    if (!host) return this.timeframeOptions;
    const options = this.drawingTimeframes(drawing);
    const signature = options.map(formatTimeframe).join("|");
    if (signature !== this.timeframeSignature) {
      this.timeframeOptions = options;
      this.timeframeSignature = signature;
      host.innerHTML = options
        .map((timeframe) => {
          const value = formatTimeframe(timeframe);
          return `<label><input type="checkbox" data-dtf="${value}"> ${timeframeOptionLabel(timeframe)}</label>`;
        })
        .join("");
    }
    return this.timeframeOptions;
  }

  syncDialog() {
    if (!this.dialogOpen) return;
    const drawing = this.selected();
    if (!drawing) return;
    const style = effectiveDrawingStyle(drawing);
    const caps = drawingCapabilities(drawing.type);
    const tabs = new Set(drawingSettingsTabs(drawing.type));
    const locked = !!drawing.locked;
    const byId = (id) => this.dialog.querySelector(`#${id}`);
    const title = byId("drawing-settings-title");
    if (title) title.textContent = DRAWING_TOOL_DEFS[drawing.type]?.label ?? "Drawing";
    for (const button of this.dialog.querySelectorAll("[data-dtab]")) {
      button.hidden = !tabs.has(button.dataset.dtab);
    }
    if (!tabs.has(this.activeTab)) this.setTab("style");
    const set = (id, props) => {
      const node = byId(id);
      if (!node) return;
      for (const [key, value] of Object.entries(props)) {
        if (key === "hidden") node.hidden = value;
        else if (key === "text") node.textContent = value;
        else if (key === "disabled") node.disabled = value;
        else node[key] = value;
      }
    };
    set("ds-color", { value: hex(style.color, "#d7a45f") });
    set("ds-width", { value: String(style.width), disabled: locked });
    set("ds-width-out", { text: style.width.toFixed(1) });
    set("ds-dash", { value: style.dash, disabled: locked });
    set("ds-fill", { value: hex(style.fillColor, "#7cc8d8"), disabled: locked });
    set("ds-fill-opacity", { value: String(style.fillOpacity), disabled: locked });
    set("ds-fill-out", { text: style.fillOpacity.toFixed(2) });
    set("ds-arrow", { value: String(style.arrowSize), disabled: locked });
    set("ds-arrow-out", { text: String(Math.round(style.arrowSize)) });
    set("ds-extend-left", { checked: style.extendLeft, disabled: locked });
    set("ds-extend-right", { checked: style.extendRight, disabled: locked });
    set("ds-endpoint-start", { value: style.endpointStart, disabled: locked });
    set("ds-endpoint-end", { value: style.endpointEnd, disabled: locked });
    set("ds-middle", { checked: style.showMiddlePoint, disabled: locked });
    set("ds-price-labels", { checked: style.showPriceLabels, disabled: locked });
    set("ds-price-range", { checked: style.showPriceRange, disabled: locked });
    set("ds-percent", { checked: style.showPercentChange, disabled: locked });
    set("ds-text", { value: drawing.text ?? "", disabled: locked });
    set("ds-text-size", { value: String(style.textSize), disabled: locked });
    set("ds-text-size-out", { text: String(Math.round(style.textSize)) });
    set("ds-align", { value: style.textAlign, disabled: locked });
    set("ds-text-color", { value: hex(style.textColor, "#dce4e8"), disabled: locked });
    set("ds-bold", { checked: style.bold, disabled: locked });
    set("ds-italic", { checked: style.italic, disabled: locked });
    set("ds-text-bg-enabled", { checked: style.textBackground != null, disabled: locked });
    set("ds-text-bg", { value: hex(style.textBackground, "#26323b"), disabled: locked || style.textBackground == null });
    set("ds-visible", { checked: !drawing.hidden });
    set("ds-locked", { checked: locked });
    for (const node of this.dialog.querySelectorAll("[data-cap]")) {
      node.hidden = !caps[node.dataset.cap];
    }
    for (const group of this.dialog.querySelectorAll("[data-dpanel='style'] .ds-checks:not([data-cap])")) {
      group.hidden = [...group.children].every((child) => child.hidden);
    }
    const timeframeOptions = this.renderTimeframeOptions(drawing);
    const selectedFrames = drawing.timeframes?.length
      ? drawing.timeframes.map(formatTimeframe)
      : timeframeOptions.map(formatTimeframe);
    for (const node of this.dialog.querySelectorAll("[data-dtf]")) {
      node.checked = selectedFrames.includes(node.dataset.dtf);
    }
    this.renderCoordinates(drawing, locked);
    if (locked) {
      for (const node of this.dialog.querySelectorAll("[data-dpanel='style'] input, [data-dpanel='style'] select, [data-dpanel='text'] input, [data-dpanel='text'] select, [data-dpanel='text'] textarea, [data-dpanel='coordinates'] input")) {
        node.disabled = true;
      }
    }
    set("ds-reset", { disabled: locked });
  }

  renderCoordinates(drawing, locked) {
    const host = this.dialog.querySelector("#ds-coordinates");
    if (!host) return;
    if (this.coordinateCount !== drawing.points.length) {
      host.innerHTML = drawing.points
        .map((_, index) => `
          <div class="ds-coordinate" data-anchor="${index}">
            <span class="ds-coordinate__index">${index + 1}</span>
            <label class="ds-field">Date/time (UTC)<input type="datetime-local" data-anchor-time="${index}"></label>
            <label class="ds-field">Price<input type="number" step="any" data-anchor-price="${index}"></label>
          </div>`)
        .join("");
      this.coordinateCount = drawing.points.length;
    }
    drawing.points.forEach((point, index) => {
      const time = host.querySelector(`[data-anchor-time="${index}"]`);
      const price = host.querySelector(`[data-anchor-price="${index}"]`);
      if (time && document.activeElement !== time) time.value = drawingTimeInputValue(point.t);
      if (price && document.activeElement !== price) price.value = String(point.price);
      if (time) time.disabled = locked;
      if (price) price.disabled = locked;
    });
  }

  editCoordinate(target, kind) {
    const drawing = this.selected();
    if (!drawing || drawing.locked) return;
    const index = Number(target.dataset.anchorTime ?? target.dataset.anchorPrice);
    if (!Number.isInteger(index)) return;
    const points = drawing.points.map((point, pointIndex) => {
      if (pointIndex !== index) return { ...point };
      if (kind === "time") {
        const time = parseDrawingTimeInput(target.value);
        return time == null ? { ...point } : { ...point, t: time };
      }
      const price = Number(target.value);
      return Number.isFinite(price) ? { ...point, price } : { ...point };
    });
    this.preview({ points }, false);
  }

  updateTimeframes() {
    const drawing = this.selected();
    if (!drawing) return;
    const selected = [...this.dialog.querySelectorAll("[data-dtf]")]
      .filter((node) => node.checked)
      .map((node) => parseTimeframe(node.dataset.dtf))
      .filter((timeframe) => timeframe != null);
    this.flush();
    this.chart.updateDrawing(drawing.id, {
      timeframes: selected.length === this.timeframeOptions.length ? [] : selected,
    });
    this.syncToolbar();
    this.syncDialog();
  }

  setToolbarPosition(left, top) {
    const width = this.toolbar.offsetWidth || 360;
    const height = this.toolbar.offsetHeight || 36;
    const shellWidth = this.shell.clientWidth;
    const shellHeight = this.shell.clientHeight;
    const nextLeft = clamp(left, 8, Math.max(8, shellWidth - width - 8));
    const nextTop = clamp(top, 8, Math.max(8, shellHeight - height - 8));
    this.toolbar.style.left = `${Math.round(nextLeft)}px`;
    this.toolbar.style.top = `${Math.round(nextTop)}px`;
  }

  loadToolbarPosition() {
    try {
      const raw = localStorage.getItem(TOOLBAR_POSITION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      const left = Number(parsed?.left);
      const top = Number(parsed?.top);
      return Number.isFinite(left) && Number.isFinite(top) ? { left, top } : null;
    } catch {
      return null;
    }
  }

  saveToolbarPosition() {
    const left = Number.parseFloat(this.toolbar.style.left);
    const top = Number.parseFloat(this.toolbar.style.top);
    if (!Number.isFinite(left) || !Number.isFinite(top)) return;
    this.savedToolbarPosition = { left, top };
    try {
      localStorage.setItem(TOOLBAR_POSITION_KEY, JSON.stringify(this.savedToolbarPosition));
    } catch {
      // Position persistence is best-effort; the current style still applies.
    }
  }

  placeNearSelection() {
    const bounds = this.chart.getSelectionBounds();
    if (!bounds) return false;
    const width = this.toolbar.offsetWidth || 360;
    const height = this.toolbar.offsetHeight || 36;
    let left = (bounds.left + bounds.right) / 2 - width / 2;
    let top = bounds.top - height - 10;
    if (top < 8) top = bounds.bottom + 10;
    this.setToolbarPosition(left, top);
    this.placed = true;
    return true;
  }

  clampToShell() {
    if (this.toolbar.hidden || !this.toolbar.style.left || !this.toolbar.style.top) return;
    const left = Number.parseFloat(this.toolbar.style.left);
    const top = Number.parseFloat(this.toolbar.style.top);
    if (!Number.isFinite(left) || !Number.isFinite(top)) return;
    this.setToolbarPosition(left, top);
  }

  syncPlacement(drawing) {
    void drawing;
    // Position is independent of the selected drawing. Use the last user-moved
    // position, otherwise place once near the first selection and keep it.
    if (!this.positionRestored && this.savedToolbarPosition) {
      this.setToolbarPosition(this.savedToolbarPosition.left, this.savedToolbarPosition.top);
      this.positionRestored = true;
      this.placed = true;
      return;
    }
    if (!this.placed && this.placeNearSelection()) {
      this.positionRestored = true;
      return;
    }
    this.clampToShell();
  }
}
