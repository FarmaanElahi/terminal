import { buildChartMenu, buildDrawingMenu } from "../../charts/src/core/menu.js";
import { effectiveStudyConfig } from "../../charts/src/core/study-types.js";
import { scaleModeCompatible } from "../../charts/src/core/pane-layout.js";
import { STUDY_DEFINITIONS } from "../../charts/src/core/study-definitions.js";
import { DRAWING_TOOLS } from "../../charts/src/core/drawings.js";
import { formatShortcut, shortcutById } from "../../charts/src/core/shortcuts.js";
import { icon } from "./icons.js";

const PLATFORM =
  typeof navigator !== "undefined" && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent)
    ? "mac"
    : "other";

function hintFor(id) {
  const definition = id ? shortcutById(id) : null;
  if (!definition) return "";
  return definition.keys.map((key) => formatShortcut(key, PLATFORM)).join(" / ");
}

function drawingLabel(type) {
  return DRAWING_TOOLS.find((tool) => tool.type === type)?.label ?? "Drawing";
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function isMac() {
  return PLATFORM === "mac";
}

function scaleName(scale) {
  if (scale.domain === "volume") return "volume";
  if (scale.domain === "bounded") return "bounded";
  if (scale.mode === "normal") return "price";
  return scale.mode;
}

function modifierLabel() {
  return isMac() ? "\u2318" : "Ctrl";
}

export function createContextMenu(options) {
  const {
    app,
    getChart,
    toast = () => {},
    openChartSettings = () => {},
    openStudySettings = () => {},
    openPriceAlert = () => {},
    openPlotAlert = () => {},
    openAlertManager = () => {},
    openDrawingStyle = () => {},
    saveTemplate = () => {},
    loadTemplate = () => {},
    onStateImported = () => {},
    onStudiesChanged = () => {},
    onDrawingChanged = () => {},
  } = options;

  let drawingClipboard = null;
  let panels = [];
  let trigger = null;
  let indicatorTargetId = null;
  let indicatorPlotId = null;
  let contextPrice = null;
  let menuMode = "chart";
  let coordinateDialog = null;
  let closeCoordinateDialog = null;
  let coordinatePreviousFocus = null;
  let closing = false;

  function hasClipboard() {
    return !!drawingClipboard;
  }

  function resolveWorkspaceState() {
    const bridge = typeof window !== "undefined" ? window.__atlasWorkspace : null;
    if (!bridge || bridge.available === false) return null;
    return {
      available: true,
      layout: bridge.layout === "split" ? "split" : "single",
      syncSymbol: !!bridge.syncSymbol,
      syncTimeframe: !!bridge.syncTimeframe,
      commandBridge: typeof bridge.runCommand === "function",
    };
  }

  function menuState(chart) {
    const selected = chart.selectedId
      ? chart.drawings.find((drawing) => drawing.id === chart.selectedId) ?? null
      : null;
    const index = selected ? chart.drawings.indexOf(selected) : -1;
    const evaluations = chart.getStudyEvaluations();
    const activeEvaluation = evaluations[evaluations.length - 1] ?? null;
    let activeStudy = null;
    let paneScales = [];
    if (activeEvaluation) {
      const config = effectiveStudyConfig(activeEvaluation.instance, activeEvaluation.definition);
      activeStudy = {
        id: activeEvaluation.instance.id,
        name: activeEvaluation.definition.name,
        visible: config.visible,
        pane: config.pane,
      };
      const pane = chart.getPaneLayout().panes.find((item) => item.id === activeEvaluation.instance.paneId);
      paneScales = pane?.scales ?? [];
    }
    return {
      hasData: chart.store.length > 0,
      drawing: {
        count: chart.drawings.length,
        hiddenCount: chart.drawings.filter((drawing) => drawing.hidden).length,
        selected: selected
          ? {
              id: selected.id,
              type: selected.type,
              label: drawingLabel(selected.type),
              locked: !!selected.locked,
              hidden: !!selected.hidden,
              canMoveForward: index >= 0 && index < chart.drawings.length - 1,
              canMoveBackward: index > 0,
            }
          : null,
        clipboard: hasClipboard(),
      },
      studies: {
        active: activeStudy,
        options: STUDY_DEFINITIONS.map((study) => ({ id: study.id, name: study.name })),
        paneScales,
      },
      alerts: {
        count: chart.getAlerts().length,
        canCreate: chart.store.length > 0,
      },
      workspace: resolveWorkspaceState(),
      capabilities: {
        clipboardText: !!navigator.clipboard?.writeText,
        clipboardRead: !!navigator.clipboard?.readText,
        clipboardImage: typeof ClipboardItem !== "undefined" && !!navigator.clipboard?.write,
      },
    };
  }

  function closeAllPanels() {
    for (const panel of panels) panel.remove();
    panels = [];
  }

  function close({ restoreFocus = true } = {}) {
    if (closing) return;
    closing = true;
    const previousTrigger = trigger;
    closeAllPanels();
    trigger = null;
    document.removeEventListener("pointerdown", onOutsidePointerDown, true);
    document.removeEventListener("keydown", onMenuKeyDown, true);
    window.removeEventListener("resize", onWindowResize);
    window.removeEventListener("blur", onWindowBlur);
    window.removeEventListener("scroll", onWindowScroll, true);
    if (restoreFocus && previousTrigger && previousTrigger.isConnected) {
      previousTrigger.focus({ preventScroll: true });
    }
    closing = false;
  }

  function currentPanel() {
    const active = document.activeElement;
    if (active instanceof Element) {
      const panel = active.closest(".context-menu");
      if (panel && panels.includes(panel)) return panel;
    }
    return panels[panels.length - 1] ?? null;
  }

  function panelButtons(panel) {
    return panel ? [...panel.querySelectorAll(".context-menu__item")] : [];
  }

  function focusButton(button) {
    if (!button) return;
    for (const panel of panels) {
      for (const item of panelButtons(panel)) item.classList.toggle("is-active", item === button);
    }
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: "nearest" });
  }

  function moveFocus(step) {
    const panel = currentPanel();
    const buttons = panelButtons(panel);
    if (!buttons.length) return;
    const active = document.activeElement;
    let index = buttons.indexOf(active);
    if (index < 0) index = step > 0 ? -1 : 0;
    const next = (index + step + buttons.length) % buttons.length;
    focusButton(buttons[next]);
  }

  function makePanel(label) {
    const panel = document.createElement("div");
    panel.className = "context-menu";
    panel.setAttribute("role", "menu");
    panel.setAttribute("aria-label", label);
    panel.tabIndex = -1;
    return panel;
  }

  function renderGroups(panel, groups) {
    for (const group of groups) {
      const section = document.createElement("div");
      section.className = "context-menu__group";
      section.setAttribute("role", "group");
      section.setAttribute("aria-label", group.label);
      const title = document.createElement("div");
      title.className = "context-menu__group-title";
      title.textContent = group.label;
      section.appendChild(title);
      for (const item of group.items) section.appendChild(renderItem(item));
      panel.appendChild(section);
    }
  }

  function renderItem(item) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "context-menu__item";
    button.dataset.menuId = item.id;
    button.setAttribute("role", item.checked === undefined ? "menuitem" : "menuitemcheckbox");
    button.tabIndex = -1;
    if (item.checked !== undefined) button.setAttribute("aria-checked", item.checked ? "true" : "false");
    if (item.danger) button.classList.add("is-danger");
    if (item.dividerBefore) button.classList.add("has-divider");
    if (!item.enabled) {
      button.setAttribute("aria-disabled", "true");
      button.classList.add("is-disabled");
    }
    if (item.submenu) {
      button.setAttribute("aria-haspopup", "menu");
      button.setAttribute("aria-expanded", "false");
    }

    const iconNode = document.createElement("span");
    iconNode.className = "context-menu__icon";
    iconNode.innerHTML = icon(item.icon ?? "chevron", 15);
    const body = document.createElement("span");
    body.className = "context-menu__body";
    const label = document.createElement("span");
    label.className = "context-menu__label";
    label.textContent = item.label;
    body.appendChild(label);
    if (item.reason) {
      const reason = document.createElement("span");
      reason.className = "context-menu__reason";
      reason.textContent = item.reason;
      body.appendChild(reason);
    }
    const hint = hintFor(item.shortcutId);
    const hintNode = document.createElement("span");
    hintNode.className = "context-menu__hint";
    hintNode.textContent = hint;
    const checkNode = document.createElement("span");
    checkNode.className = "context-menu__check";
    checkNode.innerHTML = item.checked ? icon("check", 14) : "";
    const chevronNode = document.createElement("span");
    chevronNode.className = "context-menu__chevron";
    chevronNode.innerHTML = item.submenu ? icon("chevron", 14) : "";
    button.append(iconNode, body, hintNode, checkNode, chevronNode);

    button.addEventListener("pointerenter", () => {
      if (!item.enabled) return;
      if (item.submenu) openSubmenu(button, item);
      else closeDeeperThan(button.closest(".context-menu"));
    });
    button.addEventListener("click", (event) => {
      event.preventDefault();
      activateItem(button, item);
    });
    return button;
  }

  function activateItem(button, item) {
    if (!item.enabled) return;
    if (item.submenu) {
      if (button.getAttribute("aria-expanded") === "true") {
        const openPanel = panels.find((panel) => panel.dataset.parentMenuId === item.id);
        if (openPanel) focusButton(panelButtons(openPanel)[0] ?? null);
        return;
      }
      openSubmenu(button, item);
      return;
    }
    close();
    void runAction(item.id);
  }

  function closeDeeperThan(panel) {
    if (!panel) return;
    const index = panels.indexOf(panel);
    if (index < 0) return;
    while (panels.length > index + 1) {
      const removed = panels.pop();
      removed?.remove();
    }
    for (const item of panel.querySelectorAll('[aria-haspopup="menu"]')) {
      item.setAttribute("aria-expanded", "false");
    }
  }

  function openSubmenu(button, item) {
    if (!item.enabled || !item.submenu) return;
    const parentPanel = button.closest(".context-menu");
    if (!parentPanel) return;
    closeDeeperThan(parentPanel);
    for (const other of parentPanel.querySelectorAll('[aria-haspopup="menu"]')) {
      if (other !== button) other.setAttribute("aria-expanded", "false");
    }
    button.setAttribute("aria-expanded", "true");
    const panel = makePanel(item.label);
    panel.classList.add("context-menu--sub");
    panel.dataset.parentMenuId = item.id;
    renderGroups(panel, [{ id: item.group, label: item.label, items: item.submenu }]);
    app.appendChild(panel);
    panels.push(panel);

    const parentRect = button.getBoundingClientRect();
    const width = panel.offsetWidth || 250;
    const height = panel.offsetHeight || 200;
    const margin = 8;
    let left = parentRect.right - 3;
    if (left + width > window.innerWidth - margin) left = parentRect.left - width + 3;
    left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));
    let top = parentRect.top - 5;
    top = Math.max(margin, Math.min(top, window.innerHeight - height - margin));
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
    focusButton(panelButtons(panel)[0] ?? null);
  }

  function chartGroups(chart) {
    return buildChartMenu(menuState(chart)).filter((group) => group.id !== "studies");
  }

  function indicatorContext(chart, studyId) {
    const evaluation = chart.getStudyEvaluations().find((item) => item.instance.id === studyId);
    if (!evaluation) return null;
    const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
    const pane = chart.getPaneLayout().panes.find((item) => item.id === evaluation.instance.paneId) ?? null;
    return { evaluation, config, pane };
  }

  function indicatorMenuGroups(chart, studyId) {
    const context = indicatorContext(chart, studyId);
    if (!context) return [];
    const { evaluation, config, pane } = context;
    const panes = chart.getPaneLayout().panes;
    const paneIndex = pane ? panes.findIndex((item) => item.id === pane.id) : -1;
    const hasAdjacentAbove = paneIndex > 0;
    const hasAdjacentBelow = paneIndex >= 0 && paneIndex < panes.length - 1;
    const moveSubmenu = [
      { id: "indicator.move.new-above", group: "indicator-move", label: "New pane above", enabled: true, icon: "chevron" },
      ...(hasAdjacentAbove
        ? [{ id: "indicator.move.existing-above", group: "indicator-move", label: "Existing pane above", enabled: true, icon: "chevron" }]
        : []),
      ...(hasAdjacentBelow
        ? [{ id: "indicator.move.existing-below", group: "indicator-move", label: "Existing pane below", enabled: true, icon: "chevron" }]
        : []),
      { id: "indicator.move.new-below", group: "indicator-move", label: "New pane below", enabled: true, icon: "chevron" },
    ];
    const mode = config.scale;
    const compatibleScales = (pane?.scales ?? []).filter((scale) => scaleModeCompatible(scale, mode));
    const scaleSubmenu = [
      ...compatibleScales.map((scale, index) => {
        const ordinal = compatibleScales.slice(0, index).filter((item) => item.side === scale.side && item.mode === scale.mode && item.domain === scale.domain).length + 1;
        return {
          id: `indicator.scale.${scale.id}`,
          group: "indicator-scale",
          label: `${scale.side === "left" ? "Left" : "Right"} ${scaleName(scale)} scale${ordinal > 1 ? ` ${ordinal}` : ""}`,
          enabled: true,
          icon: "scale",
          checked: evaluation.instance.scaleId === scale.id,
        };
      }),
      { id: "indicator.scale.new-left", group: "indicator-scale", label: "New left scale", enabled: true, icon: "plus" },
      { id: "indicator.scale.new-right", group: "indicator-scale", label: "New right scale", enabled: true, icon: "plus" },
      {
        id: "indicator.scale.none",
        group: "indicator-scale",
        label: "No scale (fullscreen)",
        enabled: true,
        icon: "fit",
        checked: evaluation.instance.scaleId === null,
      },
    ];
    return [
      {
        id: "indicator",
        label: evaluation.definition.name,
        items: [
          {
            id: "indicator.toggle",
            group: "indicator",
            label: `${config.visible ? "Hide" : "Show"} ${evaluation.definition.name}`,
            enabled: true,
            icon: config.visible ? "eye-off" : "eye",
          },
          {
            id: "indicator.settings",
            group: "indicator",
            label: `Settings for ${evaluation.definition.name}…`,
            enabled: true,
            icon: "gear",
          },
          {
            id: "indicator.alert",
            group: "indicator",
            label: `Create alert for ${evaluation.definition.name}…`,
            enabled: true,
            icon: "bell",
          },
          {
            id: "indicator.duplicate",
            group: "indicator",
            label: `Duplicate ${evaluation.definition.name}`,
            enabled: true,
            icon: "duplicate",
          },
          {
            id: "indicator.move",
            group: "indicator",
            label: "Move to",
            enabled: true,
            icon: "panes",
            submenu: moveSubmenu,
          },
          {
            id: "indicator.scale",
            group: "indicator",
            label: "Pin to scale",
            enabled: scaleSubmenu.length > 0,
            icon: "scale",
            submenu: scaleSubmenu,
          },
          {
            id: "indicator.remove",
            group: "indicator",
            label: `Remove ${evaluation.definition.name}`,
            enabled: true,
            icon: "trash",
            danger: true,
            dividerBefore: true,
          },
        ],
      },
    ];
  }

  function showGroups(groups, x, y, label) {
    if (!groups.length) return;
    const panel = makePanel(label);
    renderGroups(panel, groups);
    app.appendChild(panel);
    panels = [panel];

    const margin = 8;
    panel.style.left = `${x}px`;
    panel.style.top = `${y}px`;
    const rect = panel.getBoundingClientRect();
    let left = x;
    let top = y;
    if (left + rect.width > window.innerWidth - margin) left = Math.max(margin, x - rect.width);
    if (top + rect.height > window.innerHeight - margin) top = Math.max(margin, window.innerHeight - rect.height - margin);
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;

    document.addEventListener("pointerdown", onOutsidePointerDown, true);
    document.addEventListener("keydown", onMenuKeyDown, true);
    window.addEventListener("resize", onWindowResize);
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("scroll", onWindowScroll, true);
    focusButton(panelButtons(panel)[0] ?? null);
  }

  function openIndicatorAt({ x, y, studyId, plotId = null }) {
    const chart = getChart();
    if (!chart) return false;
    const groups = indicatorMenuGroups(chart, studyId);
    if (!groups.length) return false;
    close({ restoreFocus: false });
    menuMode = "indicator";
    indicatorTargetId = studyId;
    indicatorPlotId = plotId;
    trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    showGroups(groups, x, y, "Indicator actions");
    return true;
  }

  function openAt({ x, y, drawingId = null, pointPrice = null }) {
    close({ restoreFocus: false });
    menuMode = drawingId ? "drawing" : "chart";
    indicatorTargetId = null;
    indicatorPlotId = null;
    contextPrice = Number.isFinite(pointPrice) ? pointPrice : null;
    const chart = getChart();
    if (!chart) return;
    trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let selectedId = drawingId;
    if (selectedId) {
      chart.selectDrawing(selectedId);
    } else if (chart.selectedId) {
      selectedId = chart.selectedId;
    }
    const state = menuState(chart);
    const groups = drawingId ? buildDrawingMenu(state) : chartGroups(chart);
    showGroups(groups, x, y, drawingId ? "Drawing actions" : "Chart actions");
  }

  function openAtClientPoint(x, y) {
    const chart = getChart();
    if (!chart) return;
    const drawing = chart.drawingAtClientPoint?.(x, y) ?? null;
    let pointPrice = null;
    if (!drawing && chart.layout) {
      const rect = chart.host.getBoundingClientRect();
      const localY = y - rect.top;
      if (localY >= chart.layout.main.top && localY <= chart.layout.main.bottom) {
        const price = chart.priceScale.fromY(localY);
        if (Number.isFinite(price)) pointPrice = price;
      }
    }
    openAt({ x, y, drawingId: drawing?.id ?? null, pointPrice });
  }

  function openForSelection() {
    const chart = getChart();
    if (!chart) return false;
    const selected = chart.selectedId
      ? chart.drawings.find((drawing) => drawing.id === chart.selectedId) ?? null
      : null;
    if (!selected) {
      const hostRect = chart.host.getBoundingClientRect();
      openAt({ x: hostRect.left + 18, y: hostRect.top + 64 });
      return true;
    }
    const point = chart.drawingScreenPoint?.(selected.id);
    const hostRect = chart.host.getBoundingClientRect();
    openAt({
      x: hostRect.left + (point?.x ?? hostRect.width / 2),
      y: hostRect.top + (point?.y ?? hostRect.height / 2),
      drawingId: selected.id,
    });
    return true;
  }

  function onOutsidePointerDown(event) {
    if (panels.some((panel) => panel.contains(event.target))) return;
    close();
  }

  function onWindowResize() {
    close();
  }

  function onWindowBlur() {
    close({ restoreFocus: false });
  }

  function onWindowScroll(event) {
    if (panels.some((panel) => panel.contains(event.target))) return;
    close();
  }

  function onMenuKeyDown(event) {
    if (!panels.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      moveFocus(1);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      moveFocus(-1);
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      const buttons = panelButtons(currentPanel());
      focusButton(event.key === "Home" ? buttons[0] : buttons[buttons.length - 1]);
      return;
    }
    if (event.key === "ArrowRight") {
      const active = document.activeElement;
      if (!(active instanceof HTMLElement)) return;
      const item = active.closest(".context-menu__item");
      if (!item) return;
      const menuItem = findRenderedItem(item.dataset.menuId);
      if (menuItem?.submenu && menuItem.enabled) {
        event.preventDefault();
        event.stopPropagation();
        openSubmenu(item, menuItem);
      }
      return;
    }
    if (event.key === "ArrowLeft") {
      const panel = currentPanel();
      if (panel && panels.indexOf(panel) > 0) {
        event.preventDefault();
        event.stopPropagation();
        const parentId = panel.dataset.parentMenuId;
        const parentPanel = panels[panels.indexOf(panel) - 1];
        const parentButton = parentPanel?.querySelector(`[data-menu-id="${parentId}"]`);
        panel.remove();
        panels.pop();
        if (parentButton instanceof HTMLElement) {
          parentButton.setAttribute("aria-expanded", "false");
          focusButton(parentButton);
        }
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      const panel = currentPanel();
      if (panel && panels.indexOf(panel) > 0) {
        const parentId = panel.dataset.parentMenuId;
        const parentPanel = panels[panels.indexOf(panel) - 1];
        const parentButton = parentPanel?.querySelector(`[data-menu-id="${parentId}"]`);
        panel.remove();
        panels.pop();
        if (parentButton instanceof HTMLElement) {
          parentButton.setAttribute("aria-expanded", "false");
          focusButton(parentButton);
        }
      } else {
        close();
      }
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.classList.contains("context-menu__item")) {
        event.preventDefault();
        event.stopPropagation();
        active.click();
      }
      return;
    }
    if (event.key === "Tab") close();
  }

  function findRenderedItem(id) {
    if (!id) return null;
    // The model was rendered immediately before this lookup; rebuilding it is
    // cheap and avoids retaining duplicated item state on every DOM node.
    const chart = getChart();
    if (!chart) return null;
    const groups =
      menuMode === "drawing"
        ? buildDrawingMenu(menuState(chart))
        : menuMode === "indicator" && indicatorTargetId
          ? indicatorMenuGroups(chart, indicatorTargetId)
          : chartGroups(chart);
    const visit = (items) => {
      for (const item of items) {
        if (item.id === id) return item;
        if (item.submenu) {
          const nested = visit(item.submenu);
          if (nested) return nested;
        }
      }
      return null;
    };
    for (const group of groups) {
      const found = visit(group.items);
      if (found) return found;
    }
    return null;
  }

  async function copySelectedDrawing() {
    const chart = getChart();
    const drawing = chart?.drawings.find((item) => item.id === chart.selectedId);
    if (!drawing) {
      toast("Select a drawing first");
      return false;
    }
    drawingClipboard = clone(drawing);
    toast(`${drawingLabel(drawing.type)} copied`);
    return true;
  }

  function nextDrawingCopy(source, chart) {
    const bars = chart.store.bars;
    const last = bars[bars.length - 1];
    const previous = bars[bars.length - 2];
    const delta = last && previous ? last.t - previous.t : 0;
    return {
      ...clone(source),
      id: `drawing-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      points: source.points.map((point) => ({ ...point, t: point.t + delta })),
      locked: false,
      hidden: false,
    };
  }

  function pasteDrawing() {
    const chart = getChart();
    if (!chart || !drawingClipboard) {
      toast("The drawing clipboard is empty");
      return false;
    }
    chart.addDrawing(nextDrawingCopy(drawingClipboard, chart));
    toast("Drawing pasted");
    return true;
  }

  function duplicateSelectedDrawing() {
    const chart = getChart();
    const drawing = chart?.drawings.find((item) => item.id === chart.selectedId);
    if (!chart || !drawing) {
      toast("Select a drawing first");
      return false;
    }
    chart.addDrawing(nextDrawingCopy(drawing, chart));
    toast("Drawing duplicated");
    return true;
  }

  async function copyText(text, message) {
    try {
      await navigator.clipboard.writeText(text);
      toast(message);
    } catch {
      toast("Could not access the clipboard");
    }
  }

  function visibleCsv(chart) {
    const { from, to } = chart.getViewport();
    const lines = ["time,open,high,low,close,volume"];
    const bars = chart.paintBars;
    for (let index = Math.max(0, from); index <= Math.min(to, bars.length - 1); index += 1) {
      const bar = bars[index];
      if (!bar) continue;
      lines.push(
        [new Date(bar.t).toISOString(), bar.o, bar.h, bar.l, bar.c, bar.v].join(","),
      );
    }
    return lines.join("\n");
  }

  async function copyChartImage(chart) {
    try {
      const layers = chart.layers.layers;
      const canvases = [layers.grid, layers.data, layers.drawings, layers.overlay].map(
        (layer) => layer.ctx.canvas,
      );
      const first = canvases[0];
      if (!first) throw new Error("No chart canvas");
      const output = document.createElement("canvas");
      output.width = first.width;
      output.height = first.height;
      const context = output.getContext("2d");
      if (!context) throw new Error("No 2D context");
      context.fillStyle = chart.theme.bg;
      context.fillRect(0, 0, output.width, output.height);
      for (const canvas of canvases) context.drawImage(canvas, 0, 0, output.width, output.height);
      const blob = await new Promise((resolve) => output.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("No PNG blob");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      toast("Chart image copied");
    } catch {
      toast("Could not copy the chart image");
    }
  }

  async function pasteChartState() {
    try {
      const raw = await navigator.clipboard.readText();
      const chart = getChart();
      if (!chart || !chart.importState(raw)) {
        toast("The clipboard does not contain a valid chart template");
        return;
      }
      onStateImported();
      toast("Chart state pasted");
    } catch {
      toast("Could not read the clipboard");
    }
  }

  function runIndicatorAction(id, chart) {
    const targetId = indicatorTargetId;
    const context = targetId ? indicatorContext(chart, targetId) : null;
    if (!context) return false;
    const { evaluation, config } = context;
    const action = id.slice("indicator.".length);
    if (action === "toggle") {
      chart.updateStudyConfig(targetId, { visible: !config.visible });
      onStudiesChanged();
      toast(`${evaluation.definition.name} ${config.visible ? "hidden" : "shown"}`);
    } else if (action === "settings") {
      openStudySettings(targetId);
    } else if (action === "alert") {
      openPlotAlert({ studyInstanceId: targetId, plotId: indicatorPlotId });
    } else if (action === "duplicate") {
      const duplicate = chart.duplicateStudy(targetId);
      onStudiesChanged();
      toast(duplicate ? `${evaluation.definition.name} duplicated` : "Could not duplicate indicator");
    } else if (action === "remove") {
      chart.removeStudy(targetId);
      onStudiesChanged();
      toast(`Removed ${evaluation.definition.name}`);
    } else if (action.startsWith("move.")) {
      const target = action.slice("move.".length);
      let moved = false;
      if (target === "new-above") moved = chart.moveStudyToNewPane(targetId, "above");
      else if (target === "new-below") moved = chart.moveStudyToNewPane(targetId, "below");
      else if (target === "existing-above") moved = chart.moveStudyToAdjacentPane(targetId, "above");
      else if (target === "existing-below") moved = chart.moveStudyToAdjacentPane(targetId, "below");
      onStudiesChanged();
      toast(moved ? "Indicator moved" : "No adjacent pane in that direction");
    } else if (action.startsWith("scale.")) {
      const target = action.slice("scale.".length);
      let pinned = false;
      if (target === "none") pinned = chart.pinStudyScale(targetId, null);
      else if (target === "new-left") pinned = chart.createStudyScale(targetId, "left", config.scale);
      else if (target === "new-right") pinned = chart.createStudyScale(targetId, "right", config.scale);
      else pinned = chart.pinStudyScale(targetId, target);
      onStudiesChanged();
      toast(pinned ? "Scale updated" : "That scale is not compatible with this indicator");
    }
    return true;
  }

  async function runAction(id) {
    const chart = getChart();
    if (!chart) return;
    const selected = chart.drawings.find((drawing) => drawing.id === chart.selectedId) ?? null;

    if (id === "chart.reset-view") {
      chart.resetView();
      toast("Scrolled to the latest bars");
    } else if (id === "chart.fit-content") {
      chart.fitContent();
      toast("Fit all bars");
    } else if (id === "chart.auto-scale") {
      chart.autoScale();
      toast("Price scale set to autoscale");
    } else if (id === "chart.settings") {
      openChartSettings();
    } else if (id === "chart.copy-image") {
      await copyChartImage(chart);
    } else if (id === "chart.copy-data") {
      await copyText(visibleCsv(chart), "Visible data copied as CSV");
    } else if (id === "chart.copy-state") {
      await copyText(chart.exportStateString(), "Chart state copied");
    } else if (id === "chart.paste-state") {
      await pasteChartState();
    } else if (id === "chart.save-template") {
      saveTemplate();
    } else if (id === "chart.load-template") {
      loadTemplate();
    } else if (id === "drawings.copy" || id === "drawing.copy") {
      await copySelectedDrawing();
    } else if (id === "drawings.paste") {
      pasteDrawing();
    } else if (id === "drawings.duplicate" || id === "drawing.duplicate") {
      duplicateSelectedDrawing();
    } else if (id === "drawings.forward" || id === "drawing.bring-forward") {
      if (selected && chart.bringDrawingForward(selected.id)) toast("Brought drawing forward");
    } else if (id === "drawings.backward" || id === "drawing.send-backward") {
      if (selected && chart.sendDrawingBackward(selected.id)) toast("Sent drawing backward");
    } else if (id === "drawings.lock" || id === "drawing.lock") {
      if (selected) {
        chart.updateDrawing(selected.id, { locked: !selected.locked });
        onDrawingChanged(selected.id);
        toast(selected.locked ? "Drawing unlocked" : "Drawing locked");
      }
    } else if (id === "drawings.hide" || id === "drawing.hide") {
      if (selected) {
        chart.updateDrawing(selected.id, { hidden: !selected.hidden });
        onDrawingChanged(selected.id);
        toast(selected.hidden ? "Drawing shown" : "Drawing hidden");
      }
    } else if (id === "drawings.show-all") {
      chart.showAllDrawings();
      onDrawingChanged(chart.selectedId);
      toast("Hidden drawings shown");
    } else if (id === "drawings.remove-selected" || id === "drawing.remove") {
      chart.deleteSelected();
      onDrawingChanged(null);
      toast("Drawing removed");
    } else if (id === "drawings.remove-all") {
      chart.removeAllDrawings();
      onDrawingChanged(null);
      toast(`All drawings removed \u00b7 ${modifierLabel()}Z to undo`);
    } else if (id === "drawing.style") {
      if (selected) openDrawingStyle(selected.id);
    } else if (id === "drawing.coordinates") {
      if (selected) openCoordinateEditor(chart, selected);
    } else if (id.startsWith("indicator.")) {
      runIndicatorAction(id, chart);
    } else if (id === "alerts.create") {
      openPriceAlert({
        price: selected?.points[0]?.price ?? contextPrice ?? chart.store.last()?.c,
        symbol: chart.symbol,
      });
    } else if (id === "alerts.createPlot") {
      openPlotAlert({ studyInstanceId: indicatorTargetId, plotId: indicatorPlotId });
    } else if (id === "alerts.manage") {
      openAlertManager();
    } else if (id.startsWith("workspace.")) {
      const bridge = typeof window !== "undefined" ? window.__atlasWorkspace : null;
      if (typeof bridge?.runCommand === "function") {
        try {
          await bridge.runCommand(id);
        } catch {
          toast("Workspace command failed");
        }
      }
    }
  }

  function openCoordinateEditor(chart, drawing) {
    close({ restoreFocus: false });
    coordinatePreviousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const modal = document.createElement("div");
    modal.className = "modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-labelledby", "drawing-coords-title");
    const rows = drawing.points
      .map(
        (point, index) => `
          <div class="coords-row" data-index="${index}">
            <span class="coords-row__label">Anchor ${index + 1}</span>
            <label>Time (UTC)
              <input type="datetime-local" data-coord-time value="${toDatetimeLocal(point.t)}" step="60">
            </label>
            <label>Price
              <input type="number" data-coord-price value="${point.price}" step="0.01">
            </label>
          </div>`,
      )
      .join("");
    modal.innerHTML = `
      <div class="modal__scrim" data-coords-close></div>
      <div class="modal__card drawing-coords__card">
        <div class="modal__head">
          <div>
            <div class="modal__eyebrow">${drawingLabel(drawing.type)}</div>
            <h2 id="drawing-coords-title">Coordinates</h2>
          </div>
          <button type="button" class="icon-btn" data-coords-close aria-label="Close coordinates">${icon("close", 17)}</button>
        </div>
        <div class="drawing-coords__body">
          ${rows}
          <p class="drawing-coords__hint">Times are stored as UTC. Editing coordinates is one undoable command.</p>
        </div>
        <div class="drawing-coords__actions">
          <button type="button" class="btn btn--ghost" data-coords-cancel>Cancel</button>
          <button type="button" class="btn btn--primary" data-coords-apply>Apply</button>
        </div>
      </div>`;
    app.appendChild(modal);
    coordinateDialog = modal;

    const closeDialog = () => {
      modal.remove();
      coordinateDialog = null;
      closeCoordinateDialog = null;
      document.removeEventListener("keydown", onDialogKeyDown, true);
      if (coordinatePreviousFocus?.isConnected) coordinatePreviousFocus.focus({ preventScroll: true });
      coordinatePreviousFocus = null;
    };
    closeCoordinateDialog = closeDialog;

    const apply = () => {
      const points = [];
      for (const row of modal.querySelectorAll(".coords-row")) {
        const timeInput = row.querySelector("[data-coord-time]");
        const priceInput = row.querySelector("[data-coord-price]");
        const time = fromDatetimeLocal(timeInput?.value ?? "");
        const price = Number(priceInput?.value);
        if (!Number.isFinite(time) || !Number.isFinite(price)) {
          toast("Enter a valid UTC time and price for every anchor");
          return;
        }
        points.push({ t: time, price });
      }
      chart.updateDrawing(drawing.id, { points });
      onDrawingChanged(drawing.id);
      closeDialog();
      toast("Coordinates updated");
    };

    function onDialogKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeDialog();
        return;
      }
      if (event.key === "Enter" && !(event.target instanceof HTMLTextAreaElement)) {
        const target = event.target;
        if (target instanceof HTMLButtonElement) return;
        event.preventDefault();
        event.stopPropagation();
        apply();
      }
    }

    for (const node of modal.querySelectorAll("[data-coords-close]")) {
      node.addEventListener("click", closeDialog);
    }
    modal.querySelector("[data-coords-cancel]")?.addEventListener("click", closeDialog);
    modal.querySelector("[data-coords-apply]")?.addEventListener("click", apply);
    document.addEventListener("keydown", onDialogKeyDown, true);
    requestAnimationFrame(() => {
      const firstInput = modal.querySelector("[data-coord-time]");
      if (firstInput instanceof HTMLElement) firstInput.focus();
    });
  }

  function destroy() {
    close({ restoreFocus: false });
    if (typeof closeCoordinateDialog === "function") closeCoordinateDialog();
    else coordinateDialog?.remove();
    coordinateDialog = null;
    closeCoordinateDialog = null;
  }

  return {
    openAt,
    openAtClientPoint,
    openIndicatorAt,
    openForSelection,
    close,
    destroy,
    isOpen: () => panels.length > 0,
    copySelectedDrawing,
    pasteDrawing,
    duplicateSelectedDrawing,
    hasClipboard,
  };
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function toDatetimeLocal(timestamp) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

function fromDatetimeLocal(value) {
  if (!value) return NaN;
  return new Date(`${value}Z`).getTime();
}
