/**
 * Demo integration for @terminal/charts/workspace.
 *
 * Host-owned controls live in this shell. Workspace chrome, cells, state,
 * persistence, docks, keymap, replay, and indicators live in the package.
 */

import { MockFeed } from "@terminal/charts";
import {
  AtlasWorkspace,
  createMemoryStorage,
  registerDockPanel,
  registerWidgetAction,
} from "@terminal/charts/workspace";

const THEME_KEY = "atlas.demo.theme";
const LAYOUTS = [
  { rows: 1, cols: 1 },
  { rows: 2, cols: 2 },
  { rows: 4, cols: 4 },
  { rows: 1, cols: 2 },
];

registerDockPanel({
  id: "demo.session",
  placement: "right",
  title: "Session",
  icon: "list",
  size: 280,
  resizable: true,
  mount(_ctx, body, header) {
    const title = document.createElement("div");
    title.textContent = "Package workspace panel";
    title.style.fontWeight = "600";
    title.style.marginBottom = "6px";
    body.appendChild(title);
    const note = document.createElement("p");
    note.textContent = "This panel is mounted by the workspace dock controller.";
    note.style.fontSize = "12px";
    note.style.opacity = "0.75";
    body.appendChild(note);
    return {
      onActiveCell(cell) {
        note.textContent = `Active cell: ${cell.id} · ${cell.symbol}`;
      },
      onOpen() {
        header.setTitle("Session");
      },
    };
  },
});

registerWidgetAction({
  id: "demo.toast",
  label: "Ping",
  icon: "refresh",
  align: "left",
  order: 10,
  run: (ctx) => ctx.toast(`Workspace action for ${ctx.symbol}`),
});

export function mountPackageWorkspaceDemo(root) {
  const shell = document.createElement("div");
  shell.className = "package-demo";
  const bar = document.createElement("div");
  bar.className = "package-demo__bar";
  bar.innerHTML = `
    <strong class="package-demo__title">Atlas workspace package</strong>
    <button type="button" data-package-action="theme">Theme: dark</button>
    <button type="button" data-package-action="layout">Layout: 2×2</button>
    <button type="button" data-package-action="workspaces">Workspaces</button>
    <button type="button" data-package-action="shortcuts">Shortcuts</button>
    <button type="button" data-package-action="replay">Replay</button>
    <span class="package-demo__status" data-package-status></span>
  `;
  const host = document.createElement("div");
  host.className = "package-demo__host";
  shell.append(bar, host);
  root.replaceChildren(shell);

  const initialTheme = readTheme();
  const workspace = new AtlasWorkspace(host, {
    theme: initialTheme,
    layout: { rows: 2, cols: 2 },
    symbol: "NVDA",
    timeframe: "1D",
    chartType: "candle",
    feed: new MockFeed(),
    storage: readBoolean("atlas.demo.persist", true) ? undefined : createMemoryStorage(),
    persist: readBoolean("atlas.demo.persist", true),
  });
  const status = bar.querySelector("[data-package-status]");
  const themeButton = bar.querySelector('[data-package-action="theme"]');
  const layoutButton = bar.querySelector('[data-package-action="layout"]');
  const replayButton = bar.querySelector('[data-package-action="replay"]');
  let layoutIndex = LAYOUTS.findIndex((layout) => layout.rows === 2 && layout.cols === 2);

  const render = () => {
    if (!workspace.ready) return;
    const theme = workspace.getTheme();
    const layout = workspace.getLayout();
    themeButton.textContent = `Theme: ${theme}`;
    layoutButton.textContent = `Layout: ${layout.rows}×${layout.cols}`;
    replayButton.textContent = workspace.replay.state().active ? "Replay: stop" : "Replay";
    if (status) status.textContent = `${workspace.cells().length} cells`;
  };

  workspace.on("theme:changed", render);
  workspace.on("layout:changed", render);
  workspace.on("workspace:switched", render);
  workspace.on("replay:start", render);
  workspace.on("replay:stop", render);
  workspace.on("error", ({ error }) => {
    if (status) status.textContent = error.message;
  });

  themeButton?.addEventListener("click", () => {
    const next = workspace.getTheme() === "dark" ? "light" : "dark";
    workspace.setTheme(next);
    writeTheme(next);
    render();
  });
  layoutButton?.addEventListener("click", () => {
    layoutIndex = (layoutIndex + 1) % LAYOUTS.length;
    const layout = LAYOUTS[layoutIndex];
    if (layout) workspace.setLayout(layout);
    render();
  });
  bar.querySelector('[data-package-action="workspaces"]')?.addEventListener("click", () => {
    workspace.workspaces.openPicker();
  });
  bar.querySelector('[data-package-action="shortcuts"]')?.addEventListener("click", () => {
    workspace.keymap.openPanel();
  });
  replayButton?.addEventListener("click", () => {
    if (workspace.replay.state().active) workspace.replay.stop();
    else void workspace.replay.start();
    render();
  });

  void workspace.whenReady().then(render);

  return {
    workspace,
    host,
    destroy() {
      workspace.destroy();
      shell.remove();
    },
  };
}

function readTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function writeTheme(theme) {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore storage failures in the demo.
  }
}

function readBoolean(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value == null ? fallback : value === "true";
  } catch {
    return fallback;
  }
}
