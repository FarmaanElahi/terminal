import { AtlasChart } from "../../src/chart.js";
import { CHART_TYPE_OPTIONS } from "../../src/core/chart-types.js";
import { SYMBOLS, TIMEFRAMES } from "../../src/core/data.js";
import { formatClock, formatCompact, formatPercent, formatPrice } from "../../src/core/utils.js";
import { icon } from "./icons.js";

const STUDY_META = [
  { key: "sma20", label: "SMA 20", color: "var(--study-sma20)" },
  { key: "sma50", label: "SMA 50", color: "var(--study-sma50)" },
  { key: "bb", label: "BB 20", color: "var(--study-bb)" },
  { key: "rsi", label: "RSI 14", color: "var(--study-rsi)" },
];

const TOOL_META = [
  { id: "cursor", label: "Cursor", shortcut: "V" },
  { id: "trendline", label: "Trend line", shortcut: "T" },
  { id: "hline", label: "Horizontal line", shortcut: "H" },
  { id: "rect", label: "Rectangle", shortcut: "R" },
];

function price(value) {
  return value == null || !Number.isFinite(value) ? "—" : formatPrice(value, 10);
}

function scaleLabel(mode) {
  return mode === "log" ? "Log" : mode === "percent" ? "Percent" : "Linear";
}

function chartTypeLabel(chartType) {
  return CHART_TYPE_OPTIONS.find((option) => option.id === chartType)?.label ?? "Candles";
}

export function mountApp(root) {
  const savedTheme = safeStorageGet("meridian:theme") || "dark";
  const app = document.createElement("div");
  app.className = "app";
  app.dataset.theme = savedTheme;
  app.innerHTML = `
    <header class="topbar">
      <div class="brand" aria-label="Meridian Charts">
        <span class="brand__mark" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
            <rect x="1.5" y="3" width="3.2" height="16" rx="1.2" fill="var(--accent)"/>
            <rect x="6.9" y="7" width="3.2" height="12" rx="1.2" fill="currentColor" opacity=".42"/>
            <rect x="12.3" y="5" width="3.2" height="14" rx="1.2" fill="currentColor" opacity=".72"/>
            <rect x="17.7" y="10" width="3.2" height="9" rx="1.2" fill="currentColor" opacity=".35"/>
          </svg>
        </span>
        <span class="brand__name">Meridian</span>
        <span class="brand__tag">charts</span>
      </div>

      <div class="topbar__rule" role="presentation"></div>

      <div class="symbol-control">
        <span class="symbol-control__dot" aria-hidden="true"></span>
        <select id="symbol-select" class="symbol-control__select" aria-label="Symbol">
          ${SYMBOLS.map((symbol) => `<option value="${symbol}">${symbol}</option>`).join("")}
        </select>
        <span class="symbol-control__chev" aria-hidden="true">${icon("chevron", 14)}</span>
      </div>

      <div class="segmented" role="group" aria-label="Timeframe">
        ${TIMEFRAMES.map((tf) => `<button type="button" data-timeframe="${tf}" class="${tf === "1D" ? "is-active" : ""}">${tf}</button>`).join("")}
      </div>

      <div class="chart-type-control">
        <select id="chart-type-select" class="chart-type-control__select" aria-label="Chart type">
          ${CHART_TYPE_OPTIONS.map((option) => `<option value="${option.id}">${option.label}</option>`).join("")}
        </select>
        <span class="chart-type-control__chev" aria-hidden="true">${icon("chevron", 14)}</span>
      </div>

      <div class="topbar__spacer"></div>

      <div class="topbar__actions">
        <button type="button" class="btn btn--ghost" id="indicators-btn" aria-haspopup="dialog" aria-expanded="false">
          ${icon("sliders", 17)}<span class="btn__label">Indicators</span><span class="count" id="study-count">3</span>
        </button>
        <button type="button" class="btn btn--ghost" id="scale-btn" title="Price scale: linear, log or percent">Linear</button>
        <button type="button" class="icon-btn" id="theme-btn" aria-label="Toggle theme"></button>
        <button type="button" class="icon-btn" id="help-btn" aria-label="Keyboard shortcuts">${icon("help", 18)}</button>
      </div>
    </header>

    <main class="workspace">
      <aside class="toolrail" aria-label="Drawing tools">
        ${TOOL_META.map((tool) => `
          <button type="button" class="tool ${tool.id === "cursor" ? "is-active" : ""}" data-tool="${tool.id}" aria-label="${tool.label}" data-tip="${tool.label} (${tool.shortcut})">
            ${icon(tool.id, 18)}
          </button>`).join("")}
        <div class="toolrail__rule" role="presentation"></div>
        <button type="button" class="tool" id="undo-btn" aria-label="Undo" data-tip="Undo (⌘Z)" disabled>${icon("undo", 18)}</button>
        <button type="button" class="tool" id="redo-btn" aria-label="Redo" data-tip="Redo (⇧⌘Z)" disabled>${icon("redo", 18)}</button>
        <button type="button" class="tool" id="delete-btn" aria-label="Delete selection" data-tip="Delete selection (⌫)" disabled>${icon("trash", 18)}</button>
        <div class="toolrail__spacer"></div>
        <button type="button" class="tool" id="reset-btn" aria-label="Reset view" data-tip="Reset view">${icon("fit", 18)}</button>
      </aside>

      <section class="chart-shell" aria-label="Chart">
        <div class="chart-host" id="chart-host"></div>

        <div class="legend" id="legend" aria-live="polite">
          <div class="legend__head">
            <span class="legend__symbol" id="legend-symbol">NVDA</span>
            <span class="legend__tf" id="legend-tf">1D</span>
            <span class="legend__type" id="legend-type">Candles</span>
            <span class="legend__venue">NASDAQ</span>
            <span class="legend__sim">SIM</span>
          </div>
          <div class="legend__row">
            <span class="ohlc"><i>O</i><b id="lg-o">—</b></span>
            <span class="ohlc"><i>H</i><b id="lg-h">—</b></span>
            <span class="ohlc"><i>L</i><b id="lg-l">—</b></span>
            <span class="ohlc"><i>C</i><b id="lg-c">—</b></span>
            <span class="legend__change" id="lg-change">—</span>
            <span class="legend__vol">Vol <b id="lg-vol">—</b></span>
          </div>
          <div class="legend__studies" id="lg-studies"></div>
        </div>

        <div class="chart-loading is-hidden" id="chart-loading">
          <span class="spinner" aria-hidden="true"></span>
          <span id="loading-label">Loading NVDA · 1D</span>
        </div>

      </section>
    </main>

    <footer class="statusbar">
      <div class="statusbar__group">
        <span class="status-dot" aria-hidden="true"></span>
        <span>Simulated feed</span>
        <span class="statusbar__sep"></span>
        <span id="status-bars">— bars</span>
        <span class="statusbar__sep"></span>
        <span id="status-scale">Linear</span>
      </div>
      <div class="statusbar__group statusbar__group--right">
        <span id="status-frame">— ms</span>
        <span class="statusbar__sep"></span>
        <span>Canvas 2D</span>
        <span class="statusbar__sep"></span>
        <span id="status-clock">— UTC</span>
      </div>
    </footer>

    <div class="popover" id="indicator-popover" role="dialog" aria-label="Studies" hidden>
      <div class="popover__head">
        <div>
          <div class="popover__title">Studies</div>
          <div class="popover__sub">Native calculations, rendered on the chart</div>
        </div>
        <button type="button" class="icon-btn icon-btn--small" id="close-indicators" aria-label="Close">${icon("close", 15)}</button>
      </div>
      <div class="popover__body">
        ${STUDY_META.map((study) => `
          <label class="study-row">
            <span class="study-row__dot" style="background:${study.color}"></span>
            <span class="study-row__name">${study.label}</span>
            <span class="switch">
              <input type="checkbox" data-study="${study.key}" ${["sma20", "sma50", "rsi"].includes(study.key) ? "checked" : ""}>
              <span class="switch__track" aria-hidden="true"></span>
            </span>
          </label>`).join("")}
        <label class="study-row">
          <span class="study-row__dot" style="background:var(--muted)"></span>
          <span class="study-row__name">Volume</span>
          <span class="switch">
            <input type="checkbox" data-study="volume" checked>
            <span class="switch__track" aria-hidden="true"></span>
          </span>
        </label>
      </div>
      <div class="popover__foot">Native study calculations power this build. The scripting runtime is a separate decision, deferred until the chart foundation is signed off.</div>
    </div>

    <div class="modal" id="help-modal" role="dialog" aria-modal="true" aria-labelledby="help-title" hidden>
      <div class="modal__scrim" data-close-modal></div>
      <div class="modal__card">
        <div class="modal__head">
          <div>
            <div class="modal__eyebrow">Reference build</div>
            <h2 id="help-title">Chart shortcuts</h2>
          </div>
          <button type="button" class="icon-btn" id="close-help" aria-label="Close">${icon("close", 17)}</button>
        </div>
        <div class="shortcut-grid">
          <span>Pan</span><kbd>drag</kbd>
          <span>Zoom</span><kbd>scroll</kbd>
          <span>Cursor</span><kbd>V</kbd>
          <span>Trend line</span><kbd>T</kbd>
          <span>Horizontal line</span><kbd>H</kbd>
          <span>Rectangle</span><kbd>R</kbd>
          <span>Undo</span><kbd>⌘Z</kbd>
          <span>Redo</span><kbd>⇧⌘Z</kbd>
          <span>Delete selection</span><kbd>⌫</kbd>
          <span>Reset view</span><kbd>double-click</kbd>
        </div>
        <p class="modal__note">Synthetic data, main-thread Canvas 2D, five layers in the production target. This slice keeps four: grid, data, drawings, overlay.</p>
      </div>
    </div>

    <div class="toasts" id="toasts" aria-live="polite"></div>
  `;
  root.appendChild(app);

  const $ = (id) => app.querySelector(`#${id}`);
  const chartHost = $("chart-host");
  const legendNodes = {
    symbol: $("legend-symbol"),
    timeframe: $("legend-tf"),
    type: $("legend-type"),
    o: $("lg-o"),
    h: $("lg-h"),
    l: $("lg-l"),
    c: $("lg-c"),
    change: $("lg-change"),
    volume: $("lg-vol"),
    studies: $("lg-studies"),
  };
  const loading = $("chart-loading");
  const loadingLabel = $("loading-label");
  const popover = $("indicator-popover");
  const indicatorsBtn = $("indicators-btn");
  const studyCount = $("study-count");
  const scaleBtn = $("scale-btn");
  const themeBtn = $("theme-btn");
  const undoBtn = $("undo-btn");
  const redoBtn = $("redo-btn");
  const deleteBtn = $("delete-btn");
  const helpModal = $("help-modal");
  const toasts = $("toasts");
  const symbolSelect = $("symbol-select");
  const chartTypeSelect = $("chart-type-select");
  const timeframeButtons = [...app.querySelectorAll("[data-timeframe]")];
  const toolButtons = [...app.querySelectorAll("[data-tool]")];
  const studyInputs = [...app.querySelectorAll("[data-study]")];

  let legendSignature = "";
  const legendStudyNodes = new Map();
  let chart = null;

  function updateLegend(data) {
    legendNodes.symbol.textContent = data.symbol;
    legendNodes.timeframe.textContent = data.timeframe;
    legendNodes.type.textContent = chartTypeLabel(data.chartType);
    legendNodes.o.textContent = price(data.bar.o);
    legendNodes.h.textContent = price(data.bar.h);
    legendNodes.l.textContent = price(data.bar.l);
    legendNodes.c.textContent = price(data.bar.c);
    const up = data.change >= 0;
    legendNodes.change.textContent = `${up ? "+" : ""}${data.change.toFixed(2)} (${formatPercent(data.changePct)})`;
    legendNodes.change.classList.toggle("is-up", up);
    legendNodes.change.classList.toggle("is-down", !up);
    legendNodes.volume.textContent = formatCompact(data.bar.v);

    const signature = `${data.symbol}|${data.timeframe}|${Object.entries(data.active).filter(([, on]) => on).map(([key]) => key).join(",")}`;
    if (signature !== legendSignature) {
      legendSignature = signature;
      legendNodes.studies.innerHTML = "";
      legendStudyNodes.clear();
      for (const study of STUDY_META) {
        if (!data.active[study.key]) continue;
        const node = document.createElement("span");
        node.className = "legend__study";
        node.innerHTML = `<span class="legend__study-dot" style="background:${study.color}"></span>${study.label} <b></b>`;
        legendNodes.studies.appendChild(node);
        legendStudyNodes.set(study.key, node.querySelector("b"));
      }
    }
    const values = {
      sma20: price(data.studies.sma20),
      sma50: price(data.studies.sma50),
      bb: `${price(data.studies.bbUpper)} / ${price(data.studies.bbLower)}`,
      rsi: data.studies.rsi == null ? "—" : data.studies.rsi.toFixed(1),
    };
    for (const [key, node] of legendStudyNodes) {
      node.textContent = values[key] ?? "—";
    }
  }

  function updateStatus(data) {
    $("status-bars").textContent = `${data.bars.toLocaleString("en-US")} bars`;
    $("status-frame").textContent = data.frameMs < 1 ? "<1 ms" : `${data.frameMs.toFixed(1)} ms`;
    $("status-scale").textContent = scaleLabel(data.scaleMode);
    if (data.symbol) {
      $("status-bars").textContent = `${data.symbol} · ${data.timeframe} · ${data.bars.toLocaleString("en-US")} bars`;
    }  }

  function setTheme(theme) {
    app.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    themeBtn.innerHTML = icon(theme === "dark" ? "sun" : "moon", 17);
    themeBtn.setAttribute("aria-label", theme === "dark" ? "Switch to light theme" : "Switch to dark theme");
    safeStorageSet("meridian:theme", theme);
    chart?.setTheme(theme);
  }

  function toast(message) {
    const node = document.createElement("div");
    node.className = "toast";
    node.textContent = message;
    toasts.appendChild(node);
    requestAnimationFrame(() => node.classList.add("is-visible"));
    setTimeout(() => {
      node.classList.remove("is-visible");
      setTimeout(() => node.remove(), 220);
    }, 2200);
  }

  function openIndicators() {
    const rect = indicatorsBtn.getBoundingClientRect();
    popover.hidden = false;
    indicatorsBtn.setAttribute("aria-expanded", "true");
    const width = Math.min(300, window.innerWidth - 24);
    popover.style.width = `${width}px`;
    popover.style.left = `${Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12))}px`;
    popover.style.top = `${rect.bottom + 8}px`;
    document.addEventListener("pointerdown", onOutsidePointer, true);
  }

  function closeIndicators() {
    popover.hidden = true;
    indicatorsBtn.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", onOutsidePointer, true);
  }

  function onOutsidePointer(event) {
    if (popover.contains(event.target) || indicatorsBtn.contains(event.target)) return;
    closeIndicators();
  }

  function openHelp() {
    helpModal.hidden = false;
    $("close-help").focus();
  }

  function closeHelp() {
    helpModal.hidden = true;
    $("help-btn").focus();
  }

  chart = new AtlasChart(chartHost, {
    theme: savedTheme,
    onLegend: updateLegend,
    onStatus: updateStatus,
    onLoading: ({ loading: isLoading, symbol, timeframe }) => {
      loadingLabel.textContent = `Loading ${symbol} · ${timeframe}`;
      loading.classList.toggle("is-hidden", !isLoading);
    },
    onHistory: ({ canUndo, canRedo }) => {
      undoBtn.disabled = !canUndo;
      redoBtn.disabled = !canRedo;
    },
    onSelection: ({ hasSelection }) => {
      deleteBtn.disabled = !hasSelection;
    },
    onTool: (tool) => {
      toolButtons.forEach((button) => button.classList.toggle("is-active", button.dataset.tool === tool));
    },
    onStudies: (studies) => {
      for (const input of studyInputs) input.checked = !!studies[input.dataset.study];
      const count = ["sma20", "sma50", "bb", "rsi"].filter((key) => studies[key]).length;
      studyCount.textContent = String(count);
      studyCount.hidden = count === 0;
    },
    onScale: (mode) => {
      scaleBtn.textContent = scaleLabel(mode);
      $("status-scale").textContent = scaleLabel(mode);
    },
    onSymbol: ({ symbol, timeframe }) => {
      symbolSelect.value = symbol;
      timeframeButtons.forEach((button) => button.classList.toggle("is-active", button.dataset.timeframe === timeframe));
      $("status-bars").textContent = `${symbol} · ${timeframe}`;
      legendSignature = "";
    },
    onChartType: (chartType) => {
      chartTypeSelect.value = chartType;
      legendNodes.type.textContent = chartTypeLabel(chartType);
    },
    onError: () => toast("Could not load data"),
  });

  setTheme(savedTheme);
  scaleBtn.textContent = scaleLabel("linear");

  symbolSelect.addEventListener("change", () => chart.setSymbol(symbolSelect.value));
  chartTypeSelect.addEventListener("change", () => chart.setChartType(chartTypeSelect.value));
  timeframeButtons.forEach((button) => {
    button.addEventListener("click", () => {
      timeframeButtons.forEach((item) => item.classList.toggle("is-active", item === button));
      chart.setTimeframe(button.dataset.timeframe);
    });
  });
  toolButtons.forEach((button) => {
    button.addEventListener("click", () => chart.setTool(button.dataset.tool));
  });
  undoBtn.addEventListener("click", () => chart.undo());
  redoBtn.addEventListener("click", () => chart.redo());
  deleteBtn.addEventListener("click", () => chart.deleteSelected());
  $("reset-btn").addEventListener("click", () => {
    chart.resetView();
    toast("View reset to the latest bars");
  });
  scaleBtn.addEventListener("click", () => {
    const order = ["linear", "log", "percent"];
    const next = order[(order.indexOf(chart.scaleMode) + 1) % order.length];
    chart.setScaleMode(next);
  });
  themeBtn.addEventListener("click", () => {
    setTheme(app.dataset.theme === "dark" ? "light" : "dark");
  });
  indicatorsBtn.addEventListener("click", () => {
    if (popover.hidden) openIndicators();
    else closeIndicators();
  });
  $("close-indicators").addEventListener("click", closeIndicators);
  studyInputs.forEach((input) => {
    input.addEventListener("change", () => chart.setStudy(input.dataset.study, input.checked));
  });
  $("help-btn").addEventListener("click", openHelp);
  $("close-help").addEventListener("click", closeHelp);
  helpModal.querySelector("[data-close-modal]").addEventListener("click", closeHelp);
  window.addEventListener("resize", () => {
    if (!popover.hidden) closeIndicators();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !helpModal.hidden) {
      event.stopPropagation();
      closeHelp();
    }
  }, true);

  $("status-clock").textContent = formatClock();

  return chart;
}

function safeStorageGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function safeStorageSet(key, value) {
  try { localStorage.setItem(key, value); } catch { /* private mode */ }
}
