/** DOM overlay for pane hover actions, splitters and pane-stack scrolling. */

import { indicatorStatusVisibility } from "../../charts/src/core/chart-chrome.js";
import { icon } from "./icons.js";

function button(action, label, iconName, extra = "") {
  const node = document.createElement("button");
  node.type = "button";
  node.className = `pane-chrome__button ${extra}`.trim();
  node.dataset.paneAction = action;
  node.setAttribute("aria-label", label);
  node.title = label;
  node.innerHTML = icon(iconName, 13);
  return node;
}

function scaleButton(action, label, text) {
  const node = document.createElement("button");
  node.type = "button";
  node.className = "pane-chrome__scale-button";
  node.dataset.paneScaleAction = action;
  node.textContent = text;
  node.setAttribute("aria-label", label);
  node.setAttribute("aria-pressed", "false");
  node.title = label;
  return node;
}

export function createPaneChrome(options) {
  const {
    cellId,
    chart,
    statusElement = null,
    onIndicatorMenu = () => {},
    onIndicatorSettings = () => {},
    onChartSettings = () => {},
  } = options;
  const root = document.createElement("div");
  root.className = "pane-chrome";
  root.dataset.cellPaneChrome = cellId;

  const splitterLayer = document.createElement("div");
  splitterLayer.className = "pane-chrome__splitters";
  root.appendChild(splitterLayer);

  const settingsButton = document.createElement("button");
  settingsButton.type = "button";
  settingsButton.className = "pane-chrome__settings";
  settingsButton.innerHTML = icon("gear", 14);
  settingsButton.title = "Chart settings";
  settingsButton.setAttribute("aria-label", "Chart settings");
  const settingsMenu = document.createElement("div");
  settingsMenu.className = "pane-chrome__settings-menu";
  settingsMenu.setAttribute("role", "menu");
  settingsMenu.hidden = true;
  settingsMenu.addEventListener("pointerdown", (event) => event.stopPropagation());
  root.appendChild(settingsMenu);

  function settingsPane() {
    return chart.layout?.panes?.find((pane) => pane.main) ?? null;
  }

  function closeSettingsMenu() {
    if (settingsMenu.hidden) return;
    settingsMenu.hidden = true;
    settingsButton.setAttribute("aria-expanded", "false");
    settingsButton.focus({ preventScroll: true });
  }

  function settingsItem(label, checked, disabled, action) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "pane-chrome__settings-item";
    item.setAttribute("role", "menuitem");
    item.disabled = disabled;
    const check = document.createElement("span");
    check.className = "pane-chrome__settings-check";
    check.innerHTML = checked ? icon("check", 13) : "";
    const text = document.createElement("span");
    text.textContent = label;
    item.append(check, text);
    item.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      action();
      closeSettingsMenu();
    });
    return item;
  }

  function openSettingsMenu() {
    const pane = settingsPane();
    const control = pane ? chart.getPaneScaleControls().find((item) => item.paneId === pane.id) ?? null : null;
    const mode = chart.scaleMode;
    settingsMenu.innerHTML = "";
    if (pane && control) {
      settingsMenu.appendChild(settingsItem(
        "Auto (fits data to screen)",
        control.auto,
        false,
        () => { if (!control.auto) chart.togglePaneAutoScale(pane.id); },
      ));
      settingsMenu.appendChild(settingsItem(
        "Regular",
        mode === "linear",
        false,
        () => chart.setScaleMode("linear"),
      ));
      settingsMenu.appendChild(settingsItem(
        "Percent",
        mode === "percent",
        false,
        () => chart.setScaleMode("percent"),
      ));
      if (control.canLog) {
        settingsMenu.appendChild(settingsItem(
          "Logarithmic",
          mode === "log",
          false,
          () => chart.setScaleMode("log"),
        ));
      }
      const divider = document.createElement("div");
      divider.className = "pane-chrome__settings-divider";
      settingsMenu.appendChild(divider);
    }
    settingsMenu.appendChild(settingsItem("More settings…", false, false, onChartSettings));
    settingsMenu.hidden = false;
    settingsButton.setAttribute("aria-expanded", "true");
    settingsMenu.querySelector("button")?.focus({ preventScroll: true });
  }

  settingsButton.setAttribute("aria-haspopup", "menu");
  settingsButton.setAttribute("aria-expanded", "false");
  settingsButton.addEventListener("pointerdown", (event) => event.stopPropagation());
  settingsButton.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (settingsMenu.hidden) openSettingsMenu();
    else closeSettingsMenu();
  });
  root.appendChild(settingsButton);

  const scrollbar = document.createElement("div");
  scrollbar.className = "pane-chrome__scrollbar";
  scrollbar.hidden = true;
  const thumb = document.createElement("div");
  thumb.className = "pane-chrome__thumb";
  scrollbar.appendChild(thumb);
  root.appendChild(scrollbar);

  const paneNodes = new Map();
  const studyNodes = new Map();
  let currentStudies = [];
  let hoveredPaneId = null;
  let scaleHoveredPaneId = null;
  let splitterNodes = [];
  let splitterKey = "";
  let scrollDrag = null;

  function layoutPayload(payload) {
    if (!payload?.layout) return null;
    return payload;
  }

  function paneElement(pane) {
    let entry = paneNodes.get(pane.id);
    if (!entry) {
      const wrapper = document.createElement("div");
      wrapper.className = "pane-chrome__pane";
      wrapper.dataset.paneId = pane.id;
      const indicators = document.createElement("div");
      indicators.className = "pane-chrome__indicators";
      wrapper.appendChild(indicators);
      const header = document.createElement("div");
      header.className = "pane-chrome__header";
      header.setAttribute("role", "toolbar");
      header.setAttribute("aria-label", "Pane controls");
      const up = button("up", "Move pane up", "chevron", "pane-chrome__button--up");
      const down = button("down", "Move pane down", "chevron", "pane-chrome__button--down");
      const collapse = button("collapse", "Collapse pane", "minus");
      const maximize = button("maximize", "Maximize pane", "maximize");
      const remove = button("delete", "Delete pane", "trash");
      header.append(up, down, collapse, maximize, remove);
      header.addEventListener("dblclick", (event) => {
        event.preventDefault();
        event.stopPropagation();
        chart.toggleMaximizePane(pane.id);
      });
      header.addEventListener("pointerdown", (event) => event.stopPropagation());
      wrapper.appendChild(header);
      const scaleControls = document.createElement("div");
      scaleControls.className = "pane-chrome__scale-controls";
      const auto = scaleButton("auto", "Auto scale", "A");
      const log = scaleButton("log", "Logarithmic", "L");
      scaleControls.append(auto, log);
      wrapper.appendChild(scaleControls);
      root.appendChild(wrapper);
      entry = { wrapper, header, indicators, scaleControls, auto, log, up, down, collapse, maximize, remove };
      paneNodes.set(pane.id, entry);
    }
    return entry;
  }

  function updatePane(pane, index, panes, maximizedPaneId, scaleControl = null) {
    const entry = paneElement(pane);
    entry.wrapper.style.top = `${pane.top}px`;
    entry.wrapper.style.height = `${Math.max(1, pane.height)}px`;
    entry.wrapper.style.left = `${pane.plotLeft}px`;
    entry.wrapper.style.width = `${Math.max(1, pane.plotRight - pane.plotLeft)}px`;
    entry.wrapper.classList.toggle("is-main", pane.main);
    entry.wrapper.classList.toggle("is-collapsed", pane.collapsed);
    entry.wrapper.classList.toggle("is-maximized", maximizedPaneId === pane.id);
    entry.up.disabled = index === 0;
    entry.down.disabled = index === panes.length - 1;
    entry.collapse.innerHTML = icon(pane.collapsed ? "plus" : "minus", 13);
    entry.collapse.setAttribute("aria-label", pane.collapsed ? "Expand pane" : "Collapse pane");
    entry.collapse.title = pane.collapsed ? "Expand pane" : "Collapse pane";
    entry.maximize.innerHTML = icon(maximizedPaneId === pane.id ? "minimize" : "maximize", 13);
    entry.maximize.setAttribute("aria-label", maximizedPaneId === pane.id ? "Restore panes" : "Maximize pane");
    entry.maximize.title = maximizedPaneId === pane.id ? "Restore panes" : "Maximize pane";
    const hasStudies = pane.studyIds.length > 0;
    entry.collapse.hidden = pane.main || !hasStudies;
    entry.collapse.disabled = pane.main || !hasStudies;
    entry.remove.hidden = pane.main || !hasStudies;
    entry.remove.disabled = pane.main || !hasStudies;
    entry.indicators.hidden = pane.collapsed;
    entry.scaleControls.hidden = pane.collapsed;
    const scaleId = scaleControl?.scaleId ?? null;
    const autoOn = !!scaleControl?.auto;
    const logOn = !!scaleControl?.log;
    const canLog = !!scaleControl?.canLog;
    entry.scaleControls.dataset.paneScaleControlPane = pane.id;
    entry.auto.disabled = !scaleId;
    entry.auto.classList.toggle("is-active", autoOn);
    entry.auto.setAttribute("aria-pressed", String(autoOn));
    entry.auto.title = "Auto scale";
    entry.auto.setAttribute("aria-label", "Auto scale");
    entry.log.hidden = !canLog;
    entry.log.disabled = !scaleId || !canLog;
    entry.log.classList.toggle("is-active", logOn);
    entry.log.setAttribute("aria-pressed", String(logOn));
    entry.log.title = canLog
      ? "Logarithmic"
      : "Logarithmic scale is not available for this pane";
    entry.log.setAttribute("aria-label", entry.log.title);
    const mainOffset = pane.main && statusElement ? statusElement.getBoundingClientRect().height + 7 : 6;
    entry.indicators.style.top = `${Math.max(4, Math.min(pane.height - 24, mainOffset))}px`;
    entry.wrapper.dataset.paneMain = pane.main ? "true" : "false";
    entry.wrapper.dataset.paneCollapsed = pane.collapsed ? "true" : "false";
  }

  function createStudyEntry(study) {
    const row = document.createElement("div");
    row.className = "legend__study chart-legend__study pane-indicator";
    row.dataset.studyId = study.id;
    row.tabIndex = 0;
    row.setAttribute("role", "group");
    const label = document.createElement("span");
    label.className = "chart-legend__study-label legend__study-label legend__study-title";
    const inputs = document.createElement("span");
    inputs.className = "chart-legend__study-inputs legend__study-inputs";
    const fallback = document.createElement("b");
    fallback.className = "chart-legend__study-value legend__study-value pane-indicator__fallback";
    const menu = document.createElement("button");
    menu.type = "button";
    menu.className = "pane-indicator__menu";
    menu.dataset.indicatorMenu = study.id;
    menu.tabIndex = 0;
    menu.title = "Indicator actions";
    menu.innerHTML = icon("more", 12);
    row.append(label, inputs, fallback, menu);
    const entry = { row, label, inputs, fallback, menu, plots: new Map(), studyId: study.id };

    const openMenu = (point, plotId = null) => onIndicatorMenu(study.id, point, plotId);
    menu.addEventListener("pointerdown", (event) => event.stopPropagation());
    menu.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const rect = menu.getBoundingClientRect();
      openMenu({ x: rect.left, y: rect.bottom + 4, anchor: rect, source: "button" });
    });
    row.addEventListener("pointerdown", (event) => event.stopPropagation());
    row.addEventListener("click", (event) => event.stopPropagation());
    row.addEventListener("dblclick", (event) => {
      if (event.target instanceof Element && event.target.closest("[data-indicator-menu]")) return;
      event.preventDefault();
      event.stopPropagation();
      onIndicatorSettings(study.id);
    });
    row.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      row.focus({ preventScroll: true });
      const rect = row.getBoundingClientRect();
      const plot = event.target instanceof Element ? event.target.closest("[data-alert-plot-id]") : null;
      openMenu(
        { x: event.clientX, y: event.clientY, anchor: rect, source: "context" },
        plot?.dataset.alertPlotId ?? null,
      );
    });
    row.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        onIndicatorSettings(study.id);
      } else if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
        event.preventDefault();
        event.stopPropagation();
        const rect = row.getBoundingClientRect();
        openMenu({ x: rect.left, y: rect.bottom + 4, anchor: rect, source: "keyboard" });
      }
    });
    return entry;
  }

  function updateStudyEntry(entry, study) {
    const visibility = indicatorStatusVisibility({
      valuesInStatusLine: study.valuesInStatusLine,
      inputsInStatusLine: study.inputsInStatusLine,
      titlesInStatusLine: true,
    });
    entry.studyId = study.id;
    entry.row.dataset.studyId = study.id;
    entry.row.dataset.paneId = study.paneId ?? "";
    entry.row.dataset.valuesInStatusLine = String(visibility.values);
    entry.row.dataset.inputsInStatusLine = String(visibility.inputs);
    entry.row.dataset.titlesInStatusLine = "true";
    entry.row.classList.toggle("is-hidden", !study.visible);
    entry.row.classList.toggle("is-error", !!study.error);
    entry.row.classList.toggle("is-warning", !study.error && !!study.warning);
    entry.row.title = study.error
      ? `${study.label}: ${study.error}`
      : study.warning
        ? `${study.label}: ${study.warning}`
        : study.label;
    entry.row.setAttribute("aria-label", `${study.label} indicator`);
    entry.label.textContent = study.label;
    const showInputs = visibility.inputs && !!study.inputsLabel;
    entry.inputs.textContent = showInputs ? `(${study.inputsLabel})` : "";
    if (showInputs) {
      if (!entry.inputs.isConnected) entry.label.after(entry.inputs);
      entry.inputs.hidden = false;
    } else {
      entry.inputs.remove();
    }
    entry.menu.setAttribute("aria-label", `Indicator actions for ${study.label}`);
    entry.menu.title = `Indicator actions for ${study.label}`;

    const wanted = new Set();
    if (visibility.values) {
      for (const plot of study.plots) {
        wanted.add(plot.id);
        let plotEntry = entry.plots.get(plot.id);
        if (!plotEntry) {
          const node = document.createElement("span");
          node.className = "chart-legend__study-value legend__study-plot";
          node.dataset.alertPlotId = plot.id;
          node.dataset.studyId = study.id;
          const title = document.createElement("i");
          title.className = "chart-legend__study-title";
          const value = document.createElement("b");
          node.append(title, value);
          if (entry.menu.parentNode === entry.row) entry.menu.before(node);
          else entry.row.appendChild(node);
          plotEntry = { node, title, value };
          entry.plots.set(plot.id, plotEntry);
        }
        plotEntry.node.title = `${plot.title}: ${plot.visible ? "shown" : "hidden"}`;
        plotEntry.node.classList.toggle("is-hidden", !plot.visible);
        plotEntry.title.textContent = study.plots.length > 1 && visibility.titles ? plot.title : "";
        plotEntry.title.hidden = !(study.plots.length > 1 && visibility.titles);
        plotEntry.value.textContent = study.error ? "!" : study.warning ? "!" : plot.value;
      }
    }
    for (const [plotId, plotEntry] of entry.plots) {
      if (wanted.has(plotId)) continue;
      plotEntry.node.remove();
      entry.plots.delete(plotId);
    }
    entry.fallback.hidden = wanted.size > 0 || !visibility.values;
    entry.fallback.textContent = study.error ? "!" : study.warning ? "!" : study.value;
  }

  function updateIndicatorPositions() {
    const layout = chart.layout;
    if (!layout) return;
    for (const [id, entry] of paneNodes) {
      const pane = layout.panes?.find((item) => item.id === id);
      if (!pane) continue;
      const mainOffset = pane.main && statusElement ? statusElement.getBoundingClientRect().height + 7 : 6;
      entry.indicators.style.top = `${Math.max(4, Math.min(pane.height - 24, mainOffset))}px`;
      entry.indicators.hidden = pane.collapsed;
    }
  }

  function applySettings(settings = chart.getSettings()) {
    syncAxisSurface();
    const status = settings?.statusLine ?? {};
    for (const entry of paneNodes.values()) {
      entry.indicators.classList.toggle("chart-legend--hide-study-titles", status.indicatorTitles === false);
      entry.indicators.classList.toggle("chart-legend--hide-study-inputs", status.indicatorInputs === false);
      entry.indicators.classList.toggle("chart-legend--hide-study-values", status.indicatorValues === false);
      entry.indicators.classList.toggle("chart-legend--study-background", status.indicatorBackground === true);
    }
  }

  function renderStudies(rows = []) {
    currentStudies = Array.isArray(rows) ? rows : [];
    const seen = new Set();
    for (const study of currentStudies) {
      let entry = studyNodes.get(study.id);
      if (!entry) {
        entry = createStudyEntry(study);
        studyNodes.set(study.id, entry);
      }
      updateStudyEntry(entry, study);
      seen.add(study.id);
      const paneId = study.paneId ?? (study.pane === "main" ? "main" : null);
      const paneEntry = paneId ? paneNodes.get(paneId) : null;
      if (!paneEntry || paneEntry.wrapper.classList.contains("is-collapsed")) {
        entry.row.remove();
        continue;
      }
      paneEntry.indicators.appendChild(entry.row);
    }
    for (const [id, entry] of studyNodes) {
      if (seen.has(id)) continue;
      entry.row.remove();
      studyNodes.delete(id);
    }
    applySettings();
    updateIndicatorPositions();
  }

  function paneAtControlY(y) {
    const layout = chart.layout;
    if (!layout) return null;
    return (layout.panes ?? []).find(
      (pane) =>
        (pane.visible || pane.collapsed) &&
        y >= pane.top &&
        y <= Math.min(pane.bottom, pane.top + 38),
    ) ?? null;
  }

  function setHoveredPane(paneId) {
    hoveredPaneId = paneId;
    for (const [id, entry] of paneNodes) {
      entry.wrapper.classList.toggle("is-hovered", id === paneId);
    }
  }

  function setScaleHoveredPane(paneId) {
    scaleHoveredPaneId = paneId;
    for (const [id, entry] of paneNodes) {
      entry.wrapper.classList.toggle("is-scale-hovered", id === paneId);
    }
  }

  function syncAxisSurface() {
    root.style.setProperty("--pane-axis-bg", chart.theme.axis);
    root.style.setProperty("--pane-axis-width", `${chart.layout?.priceAxisW ?? 0}px`);
  }

  function refreshPositions() {
    if (!chart.layout) return;
    sync({
      paneLayout: chart.getPaneLayout(),
      layout: chart.layout,
      maximizedPaneId: chart.maximizedPaneId,
    });
  }

  function createSplitter(index) {
    const node = document.createElement("div");
    node.className = "pane-chrome__splitter";
    node.dataset.paneBoundary = String(index);
    node.tabIndex = 0;
    node.setAttribute("role", "separator");
    node.setAttribute("aria-orientation", "horizontal");
    node.setAttribute("aria-label", `Resize pane divider ${index + 1}`);
    node.title = "Drag to resize panes. Arrow keys resize, double-click resets.";
    let drag = null;
    const finish = () => {
      if (!drag) return;
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerup", finish);
      node.removeEventListener("pointercancel", finish);
      if (node.hasPointerCapture?.(drag.pointerId)) node.releasePointerCapture(drag.pointerId);
      drag = null;
    };
    const move = (event) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      event.preventDefault();
      const delta = event.clientY - drag.lastY;
      if (!delta) return;
      drag.lastY = event.clientY;
      chart.resizePaneBoundary(drag.index, delta);
    };
    node.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      drag = { pointerId: event.pointerId, index, lastY: event.clientY };
      node.setPointerCapture?.(event.pointerId);
      node.addEventListener("pointermove", move);
      node.addEventListener("pointerup", finish);
      node.addEventListener("pointercancel", finish);
    });
    node.addEventListener("dblclick", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const panes = chart.getPaneLayout().panes;
      const left = panes[index];
      const right = panes[index + 1];
      if (left && right) chart.resizePaneBoundary(index, (right.height - left.height) / 2);
    });
    node.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      event.stopPropagation();
      chart.resizePaneBoundary(index, event.key === "ArrowUp" ? -16 : 16);
    });
    splitterLayer.appendChild(node);
    splitterNodes.push(node);
  }

  function renderSplitters(panes) {
    const key = panes.map((pane) => pane.id).join("|");
    if (key !== splitterKey) {
      splitterLayer.innerHTML = "";
      splitterNodes = [];
      splitterKey = key;
      for (let index = 0; index < panes.length - 1; index += 1) createSplitter(index);
    }
    for (let index = 0; index < splitterNodes.length; index += 1) {
      const pane = panes[index];
      const next = panes[index + 1];
      const node = splitterNodes[index];
      if (!pane || !next || !node) continue;
      node.style.top = `${pane.bottom}px`;
      node.style.left = `${pane.plotLeft}px`;
      node.style.width = `${Math.max(1, pane.plotRight - pane.plotLeft)}px`;
    }
  }

  function renderScrollbar(payload) {
    const layout = payload.layout;
    const extent = layout.scrollExtent ?? 0;
    if (!extent) {
      scrollbar.hidden = true;
      return;
    }
    scrollbar.hidden = false;
    const top = layout.top;
    const height = Math.max(1, layout.plotBottom - layout.top);
    scrollbar.style.top = `${top}px`;
    scrollbar.style.height = `${height}px`;
    const visible = height / (height + extent);
    const thumbHeight = Math.max(24, height * visible);
    const maxTop = height - thumbHeight;
    const progress = extent ? (layout.paneScrollTop ?? 0) / extent : 0;
    thumb.style.height = `${thumbHeight}px`;
    thumb.style.transform = `translateY(${Math.max(0, Math.min(maxTop, progress * maxTop))}px)`;
    thumb.dataset.paneScrollProgress = String(progress);
  }

  function sync(payload) {
    const next = layoutPayload(payload);
    if (!next) return;
    syncAxisSurface();
    const panes = (next.layout.panes ?? []).filter((pane) => pane.visible || pane.collapsed);
    const ids = new Set(panes.map((pane) => pane.id));
    for (const [id, entry] of paneNodes) {
      if (!ids.has(id)) {
        entry.wrapper.remove();
        paneNodes.delete(id);
        if (scaleHoveredPaneId === id) scaleHoveredPaneId = null;
      }
    }
    const controls = Array.isArray(next.scaleControls)
      ? next.scaleControls
      : chart.getPaneScaleControls();
    const scaleControls = new Map(
      controls.map((control) => [control.paneId, control]),
    );
    panes.forEach((pane, index) =>
      updatePane(pane, index, panes, next.maximizedPaneId, scaleControls.get(pane.id) ?? null),
    );
    renderSplitters(panes);
    renderScrollbar(next);
    renderStudies(currentStudies);
    setHoveredPane(hoveredPaneId && ids.has(hoveredPaneId) ? hoveredPaneId : null);
    root.classList.toggle("is-maximized", !!next.maximizedPaneId);
  }

  root.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const scaleNode = target?.closest("[data-pane-scale-action]") ?? null;
    if (scaleNode) {
      const paneNode = scaleNode.closest(".pane-chrome__pane");
      if (!paneNode?.dataset.paneId) return;
      event.preventDefault();
      event.stopPropagation();
      const paneId = paneNode.dataset.paneId;
      const action = scaleNode.dataset.paneScaleAction;
      if (action === "auto") chart.togglePaneAutoScale(paneId);
      else if (action === "log") chart.togglePaneLogScale(paneId);
      return;
    }
    const buttonNode = target?.closest("[data-pane-action]") ?? null;
    const paneNode = buttonNode?.closest(".pane-chrome__pane");
    if (!buttonNode || !paneNode?.dataset.paneId) return;
    event.preventDefault();
    event.stopPropagation();
    const paneId = paneNode.dataset.paneId;
    const action = buttonNode.dataset.paneAction;
    if (action === "up") chart.reorderPane(paneId, "up");
    else if (action === "down") chart.reorderPane(paneId, "down");
    else if (action === "collapse") chart.togglePaneCollapsed(paneId);
    else if (action === "maximize") chart.toggleMaximizePane(paneId);
    else if (action === "delete") chart.deletePane(paneId);
  });

  const onPointerMove = (event) => {
    const rect = chart.host.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const layout = chart.layout;
    setHoveredPane(paneAtControlY(y)?.id ?? null);
    const scalePane = layout?.panes?.find((pane) =>
      (pane.visible || pane.collapsed) &&
      y >= pane.top &&
      y <= pane.bottom &&
      x >= pane.plotRight &&
      x <= pane.plotRight + (layout.priceAxisW ?? 0)
    );
    setScaleHoveredPane(scalePane?.id ?? null);
  };
  const onPointerLeave = () => {
    setScaleHoveredPane(null);
    if (!root.contains(document.activeElement)) setHoveredPane(null);
  };
  const onFocusIn = (event) => {
    const wrapper = event.target instanceof Element ? event.target.closest(".pane-chrome__pane") : null;
    if (wrapper?.dataset.paneId) setHoveredPane(wrapper.dataset.paneId);
  };
  const onFocusOut = (event) => {
    const next = event.relatedTarget;
    if (next instanceof Node && root.contains(next)) return;
    setHoveredPane(null);
  };
  const onLayout = (event) => sync(event.detail);
  const onDocumentPointerDown = (event) => {
    if (settingsMenu.hidden) return;
    const target = event.target;
    if (target instanceof Node && (settingsMenu.contains(target) || settingsButton.contains(target))) return;
    closeSettingsMenu();
  };
  const onDocumentKeyDown = (event) => {
    if (event.key === "Escape" && !settingsMenu.hidden) {
      event.preventDefault();
      closeSettingsMenu();
    }
  };
  chart.host.addEventListener("pointermove", onPointerMove);
  chart.host.addEventListener("pointerleave", onPointerLeave);
  chart.host.addEventListener("focusin", onFocusIn);
  chart.host.addEventListener("focusout", onFocusOut);
  chart.host.addEventListener("atlas:pane-layout", onLayout);
  document.addEventListener("pointerdown", onDocumentPointerDown, true);
  document.addEventListener("keydown", onDocumentKeyDown, true);

  const onThumbPointerDown = (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const layout = chart.layout;
    if (!layout) return;
    const extent = layout.scrollExtent ?? 0;
    const trackHeight = Math.max(1, layout.plotBottom - layout.top);
    const thumbHeight = Math.max(24, trackHeight * (trackHeight / (trackHeight + extent)));
    scrollDrag = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startScroll: chart.paneScrollTop,
      maxTravel: Math.max(1, trackHeight - thumbHeight),
      extent,
    };
    thumb.setPointerCapture?.(event.pointerId);
  };
  const onThumbPointerMove = (event) => {
    if (!scrollDrag || event.pointerId !== scrollDrag.pointerId) return;
    const delta = event.clientY - scrollDrag.startY;
    chart.setPaneScroll(scrollDrag.startScroll + (delta / scrollDrag.maxTravel) * scrollDrag.extent);
  };
  const onThumbPointerUp = () => {
    scrollDrag = null;
  };
  thumb.addEventListener("pointerdown", onThumbPointerDown);
  thumb.addEventListener("pointermove", onThumbPointerMove);
  thumb.addEventListener("pointerup", onThumbPointerUp);
  thumb.addEventListener("pointercancel", onThumbPointerUp);

  return {
    element: root,
    sync,
    renderStudies,
    applySettings,
    refreshPositions,
    destroy() {
      chart.host.removeEventListener("pointermove", onPointerMove);
      chart.host.removeEventListener("pointerleave", onPointerLeave);
      chart.host.removeEventListener("focusin", onFocusIn);
      chart.host.removeEventListener("focusout", onFocusOut);
      chart.host.removeEventListener("atlas:pane-layout", onLayout);
      document.removeEventListener("pointerdown", onDocumentPointerDown, true);
      document.removeEventListener("keydown", onDocumentKeyDown, true);
      root.remove();
      paneNodes.clear();
      studyNodes.clear();
      currentStudies = [];
    },
  };
}
