/**
 * Broker Page Floating Overlay Content Script (ISOLATED World)
 *
 * Injects a floating, draggable, resizable Pine Studio modal window
 * on Zerodha Kite pages (kite.zerodha.com) when toggled from the extension settings.
 */

(function () {
  "use strict";

  const OVERLAY_ID = "__terminal_pine_studio_overlay__";

  let overlayContainer: HTMLDivElement | null = null;
  let isMinimized = false;
  let isMaximized = false;
  let prevBounds = { width: "720px", height: "520px", top: "100px", left: "100px" };

  function createOverlay(): HTMLDivElement {
    const container = document.createElement("div");
    container.id = OVERLAY_ID;

    // Default container styling
    Object.assign(container.style, {
      position: "fixed",
      top: "80px",
      left: "calc(50% - 360px)",
      width: "720px",
      height: "520px",
      minWidth: "400px",
      minHeight: "260px",
      backgroundColor: "#111114",
      border: "1px solid #2a2e39",
      borderRadius: "6px",
      boxShadow: "0 10px 30px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.05)",
      zIndex: "9999999",
      display: "flex",
      flexDirection: "column",
      overflow: "hidden",
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    });

    // ─── Header / Drag Handle ────────────────────────────────────────
    const header = document.createElement("div");
    Object.assign(header.style, {
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      padding: "6px 12px",
      backgroundColor: "#17171c",
      borderBottom: "1px solid #2a2e39",
      cursor: "grab",
      userSelect: "none",
    });

    const titleBox = document.createElement("div");
    Object.assign(titleBox.style, {
      display: "flex",
      alignItems: "center",
      gap: "8px",
      color: "#f3f4f6",
      fontSize: "12px",
      fontWeight: "600",
    });
    titleBox.innerHTML = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2563eb" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="16 18 22 12 16 6"></polyline>
        <polyline points="8 6 2 12 8 18"></polyline>
      </svg>
      <span>Pine Studio</span>
      <span style="font-size: 10px; color: #71717a; font-weight: normal; margin-left: 4px;">TradingView Chart Overlay</span>
    `;

    const controls = document.createElement("div");
    Object.assign(controls.style, {
      display: "flex",
      alignItems: "center",
      gap: "6px",
    });

    // Minimize Button
    const btnMin = document.createElement("button");
    btnMin.innerHTML = "–";
    btnMin.title = "Minimize";
    styleHeaderBtn(btnMin);
    btnMin.onclick = toggleMinimize;

    // Maximize Button
    const btnMax = document.createElement("button");
    btnMax.innerHTML = "□";
    btnMax.title = "Maximize";
    styleHeaderBtn(btnMax);
    btnMax.onclick = toggleMaximize;

    // Close Button
    const btnClose = document.createElement("button");
    btnClose.innerHTML = "✕";
    btnClose.title = "Close";
    styleHeaderBtn(btnClose);
    btnClose.onclick = () => {
      container.style.display = "none";
    };

    controls.appendChild(btnMin);
    controls.appendChild(btnMax);
    controls.appendChild(btnClose);

    header.appendChild(titleBox);
    header.appendChild(controls);
    container.appendChild(header);

    // ─── Dragging Logic ──────────────────────────────────────────────
    let isDragging = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let initialLeft = 0;
    let initialTop = 0;

    header.addEventListener("mousedown", (e) => {
      if ((e.target as HTMLElement).tagName.toLowerCase() === "button") return;
      if (isMaximized) return;

      isDragging = true;
      header.style.cursor = "grabbing";
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      const rect = container.getBoundingClientRect();
      initialLeft = rect.left;
      initialTop = rect.top;

      const onMouseMove = (ev: MouseEvent) => {
        if (!isDragging) return;
        const dx = ev.clientX - dragStartX;
        const dy = ev.clientY - dragStartY;
        container.style.left = `${Math.max(10, initialLeft + dx)}px`;
        container.style.top = `${Math.max(10, initialTop + dy)}px`;
      };

      const onMouseUp = () => {
        isDragging = false;
        header.style.cursor = "grab";
        window.removeEventListener("mousemove", onMouseMove);
        window.removeEventListener("mouseup", onMouseUp);
      };

      window.addEventListener("mousemove", onMouseMove);
      window.addEventListener("mouseup", onMouseUp);
    });

    // ─── Pine Studio Iframe ──────────────────────────────────────────
    const iframeWrapper = document.createElement("div");
    iframeWrapper.style.flex = "1";
    iframeWrapper.style.position = "relative";
    iframeWrapper.style.overflow = "hidden";

    const studioUrl = chrome.runtime.getURL("src/pine/studio/index.html");
    const iframe = document.createElement("iframe");
    iframe.src = studioUrl;
    Object.assign(iframe.style, {
      width: "100%",
      height: "100%",
      border: "none",
      display: "block",
    });

    iframeWrapper.appendChild(iframe);
    container.appendChild(iframeWrapper);

    // ─── Custom Resize Handle ────────────────────────────────────────
    const resizer = document.createElement("div");
    Object.assign(resizer.style, {
      position: "absolute",
      right: "0",
      bottom: "0",
      width: "14px",
      height: "14px",
      cursor: "nwse-resize",
      zIndex: "10",
    });
    resizer.innerHTML = `
      <svg width="10" height="10" viewBox="0 0 10 10" style="position: absolute; right: 2px; bottom: 2px;">
        <line x1="8" y1="2" x2="2" y2="8" stroke="#71717a" stroke-width="1.5"></line>
        <line x1="8" y1="5" x2="5" y2="8" stroke="#71717a" stroke-width="1.5"></line>
      </svg>
    `;

    resizer.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();

      const startX = e.clientX;
      const startY = e.clientY;
      const startWidth = container.offsetWidth;
      const startHeight = container.offsetHeight;

      const onMouseMove = (ev: MouseEvent) => {
        const newW = Math.max(400, startWidth + (ev.clientX - startX));
        const newH = Math.max(260, startHeight + (ev.clientY - startY));
        container.style.width = `${newW}px`;
        container.style.height = `${newH}px`;
      };

      const onMouseUp = () => {
        window.removeEventListener("mousemove", onMouseMove);
        window.removeEventListener("mouseup", onMouseUp);
      };

      window.addEventListener("mousemove", onMouseMove);
      window.addEventListener("mouseup", onMouseUp);
    });

    container.appendChild(resizer);
    document.body.appendChild(container);
    return container;
  }

  function styleHeaderBtn(btn: HTMLButtonElement): void {
    Object.assign(btn.style, {
      background: "transparent",
      border: "none",
      color: "#9ca3af",
      cursor: "pointer",
      padding: "2px 6px",
      borderRadius: "4px",
      fontSize: "12px",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      transition: "background 0.15s, color 0.15s",
    });
    btn.onmouseenter = () => {
      btn.style.backgroundColor = "rgba(255,255,255,0.1)";
      btn.style.color = "#ffffff";
    };
    btn.onmouseleave = () => {
      btn.style.backgroundColor = "transparent";
      btn.style.color = "#9ca3af";
    };
  }

  function toggleMinimize(): void {
    if (!overlayContainer) return;
    isMinimized = !isMinimized;
    const bodyWrapper = overlayContainer.children[1] as HTMLElement;

    if (isMinimized) {
      prevBounds = {
        width: overlayContainer.style.width,
        height: overlayContainer.style.height,
        top: overlayContainer.style.top,
        left: overlayContainer.style.left,
      };
      if (bodyWrapper) bodyWrapper.style.display = "none";
      overlayContainer.style.height = "32px";
      overlayContainer.style.width = "240px";
    } else {
      if (bodyWrapper) bodyWrapper.style.display = "block";
      overlayContainer.style.height = prevBounds.height || "520px";
      overlayContainer.style.width = prevBounds.width || "720px";
    }
  }

  function toggleMaximize(): void {
    if (!overlayContainer) return;
    isMaximized = !isMaximized;

    if (isMaximized) {
      prevBounds = {
        width: overlayContainer.style.width,
        height: overlayContainer.style.height,
        top: overlayContainer.style.top,
        left: overlayContainer.style.left,
      };
      Object.assign(overlayContainer.style, {
        top: "10px",
        left: "10px",
        width: "calc(100vw - 20px)",
        height: "calc(100vh - 20px)",
      });
    } else {
      Object.assign(overlayContainer.style, {
        top: prevBounds.top || "80px",
        left: prevBounds.left || "calc(50% - 360px)",
        width: prevBounds.width || "720px",
        height: prevBounds.height || "520px",
      });
    }
  }

  function togglePineStudio(): void {
    if (!overlayContainer) {
      overlayContainer = createOverlay();
    } else {
      const isHidden = overlayContainer.style.display === "none";
      overlayContainer.style.display = isHidden ? "flex" : "none";
    }
  }

  const RUNTIME_STUDIES_STORAGE_KEY = "terminal_pine_runtime_studies_v1";

  // Sync saved scripts from chrome.storage.local to window.localStorage
  function syncStoredScriptsToPage(): void {
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      chrome.storage.local.get("terminal_user_pine_scripts", (result) => {
        const scripts = result.terminal_user_pine_scripts;
        if (Array.isArray(scripts) && scripts.length > 0) {
          const list = scripts
            .filter((s) => s && s.id && typeof s.code === "string")
            .map((s) => ({ id: s.id, name: s.name, code: s.code }));
          try {
            localStorage.setItem(RUNTIME_STUDIES_STORAGE_KEY, JSON.stringify(list));
          } catch {}

          // Also post to all frames
          document.querySelectorAll("iframe").forEach((frame) => {
            try {
              frame.contentWindow?.postMessage(
                {
                  source: "terminal-pine-bridge",
                  type: "PINE_SYNC_STUDIES",
                  payload: list,
                },
                "*"
              );
            } catch {}
          });
        }
      });
    }
  }

  syncStoredScriptsToPage();

  // ─── Listen for Extension Messages ─────────────────────────────────
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message !== "object") return;

    if (message.type === "TOGGLE_PINE_STUDIO") {
      togglePineStudio();
      sendResponse({ success: true });
    }
  });

  // ─── Listen for iframe Messages ───────────────────────────────────
  window.addEventListener("message", (event) => {
    if (!event.data || typeof event.data !== "object") return;

    if (
      event.data.type === "PINE_SAVE_SCRIPT" ||
      event.data.type === "PINE_SAVE_AND_RELOAD" ||
      event.data.type === "PINE_UPDATE_CHART"
    ) {
      const payload = event.data.payload;
      if (payload && payload.id && payload.code) {
        // Update local storage on host page
        try {
          const raw = localStorage.getItem(RUNTIME_STUDIES_STORAGE_KEY);
          const list: any[] = raw ? JSON.parse(raw) : [];
          const idx = list.findIndex((item) => item.id === payload.id);
          const entry = { id: payload.id, name: payload.name, code: payload.code };
          if (idx >= 0) {
            list[idx] = entry;
          } else {
            list.push(entry);
          }
          localStorage.setItem(RUNTIME_STUDIES_STORAGE_KEY, JSON.stringify(list));
        } catch {}

        // Forward to all child frames
        const frames = document.querySelectorAll("iframe");
        frames.forEach((frame) => {
          try {
            frame.contentWindow?.postMessage(
              {
                source: "terminal-pine-bridge",
                type: "PINE_SAVE_SCRIPT",
                payload,
              },
              "*"
            );
          } catch {}
        });

        // If requested to reload, reload page automatically
        if (event.data.type === "PINE_SAVE_AND_RELOAD" || event.data.reload) {
          setTimeout(() => {
            window.location.reload();
          }, 150);
        }
      }
    }
  });
})();
