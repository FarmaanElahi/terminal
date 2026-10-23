/** DOM overlay for pane hover actions, splitters and pane-stack scrolling. */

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

export function createPaneChrome(options) {
  const { cellId, chart } = options;
  const root = document.createElement("div");
  root.className = "pane-chrome";
  root.dataset.cellPaneChrome = cellId;

  const splitterLayer = document.createElement("div");
  splitterLayer.className = "pane-chrome__splitters";
  root.appendChild(splitterLayer);

  const scrollbar = document.createElement("div");
  scrollbar.className = "pane-chrome__scrollbar";
  scrollbar.hidden = true;
  const thumb = document.createElement("div");
  thumb.className = "pane-chrome__thumb";
  scrollbar.appendChild(thumb);
  root.appendChild(scrollbar);

  const paneNodes = new Map();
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
      root.appendChild(wrapper);
      entry = { wrapper, header, up, down, collapse, maximize, remove };
      paneNodes.set(pane.id, entry);
    }
    return entry;
  }

  function updatePane(pane, index, panes, maximizedPaneId) {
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
    entry.remove.hidden = pane.main;
    entry.remove.disabled = pane.main;
    entry.wrapper.dataset.paneMain = pane.main ? "true" : "false";
    entry.wrapper.dataset.paneCollapsed = pane.collapsed ? "true" : "false";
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
    const panes = (next.layout.panes ?? []).filter((pane) => pane.visible || pane.collapsed);
    const ids = new Set(panes.map((pane) => pane.id));
    for (const [id, entry] of paneNodes) {
      if (!ids.has(id)) {
        entry.wrapper.remove();
        paneNodes.delete(id);
      }
    }
    panes.forEach((pane, index) => updatePane(pane, index, panes, next.maximizedPaneId));
    renderSplitters(panes);
    renderScrollbar(next);
    root.classList.toggle("is-maximized", !!next.maximizedPaneId);
  }

  root.addEventListener("click", (event) => {
    const buttonNode = event.target instanceof Element ? event.target.closest("[data-pane-action]") : null;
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

  const onPointerMove = () => root.classList.add("is-hovered");
  const onPointerLeave = () => {
    if (!root.contains(document.activeElement)) root.classList.remove("is-hovered");
  };
  const onFocusIn = () => root.classList.add("is-hovered");
  const onFocusOut = (event) => {
    const next = event.relatedTarget;
    if (next instanceof Node && root.contains(next)) return;
    root.classList.remove("is-hovered");
  };
  const onLayout = (event) => sync(event.detail);
  chart.host.addEventListener("pointermove", onPointerMove);
  chart.host.addEventListener("pointerleave", onPointerLeave);
  chart.host.addEventListener("focusin", onFocusIn);
  chart.host.addEventListener("focusout", onFocusOut);
  chart.host.addEventListener("atlas:pane-layout", onLayout);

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
    destroy() {
      chart.host.removeEventListener("pointermove", onPointerMove);
      chart.host.removeEventListener("pointerleave", onPointerLeave);
      chart.host.removeEventListener("focusin", onFocusIn);
      chart.host.removeEventListener("focusout", onFocusOut);
      chart.host.removeEventListener("atlas:pane-layout", onLayout);
      root.remove();
      paneNodes.clear();
    },
  };
}
