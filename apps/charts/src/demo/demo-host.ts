/**
 * Demo host testbed interacting with chart.html via ChartBridge.
 */

import { ChartBridge } from "../bridge/chart-bridge.js";

const iframe = document.getElementById("chart_frame") as HTMLIFrameElement;
const symbolSelect = document.getElementById("symbol_select") as HTMLSelectElement;
const themeToggle = document.getElementById("theme_toggle") as HTMLButtonElement;
const tokenInput = document.getElementById("token_input") as HTMLInputElement;
const applyTokenBtn = document.getElementById("apply_token_btn") as HTMLButtonElement;
const eventLog = document.getElementById("event_log") as HTMLDivElement;

let currentTheme: "dark" | "light" = "dark";

function logEvent(text: string): void {
  const time = new Date().toLocaleTimeString();
  const line = document.createElement("div");
  line.className = "log-line";
  line.textContent = `[${time}] ${text}`;
  eventLog.prepend(line);
}

if (iframe && iframe.contentWindow) {
  const bridge = new ChartBridge({ target: iframe.contentWindow });

  bridge.on("ready", () => {
    logEvent("Chart reported READY");
  });

  bridge.on("symbolChanged", (sym: string) => {
    logEvent(`Symbol changed to: ${sym}`);
    if (symbolSelect.value !== sym) {
      symbolSelect.value = sym;
    }
  });

  bridge.on("intervalChanged", (res: string) => {
    logEvent(`Interval changed to: ${res}`);
    document.querySelectorAll(".res-btn").forEach((btn) => {
      const el = btn as HTMLElement;
      if (el.dataset.res === res) {
        el.classList.add("active");
      } else {
        el.classList.remove("active");
      }
    });
  });

  // Controls
  symbolSelect?.addEventListener("change", () => {
    const sym = symbolSelect.value;
    logEvent(`Host calling setSymbol("${sym}")`);
    void bridge.call("setSymbol", sym);
  });

  document.querySelectorAll(".res-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const res = (btn as HTMLElement).dataset.res;
      if (res) {
        logEvent(`Host calling setResolution("${res}")`);
        void bridge.call("setResolution", res);
      }
    });
  });

  themeToggle?.addEventListener("click", () => {
    currentTheme = currentTheme === "dark" ? "light" : "dark";
    themeToggle.textContent = currentTheme === "dark" ? "Dark Mode" : "Light Mode";
    document.body.classList.toggle("light-mode", currentTheme === "light");
    logEvent(`Host calling setTheme("${currentTheme}")`);
    void bridge.call("setTheme", currentTheme);
  });

  document.getElementById("btn_add_rsi")?.addEventListener("click", () => {
    logEvent('Host calling applyIndicator("Relative Strength Index")');
    void bridge.call("applyIndicator", { name: "Relative Strength Index" });
  });

  document.getElementById("btn_add_ema")?.addEventListener("click", () => {
    logEvent('Host calling applyIndicator("Moving Average Exponential", { length: 20 })');
    void bridge.call("applyIndicator", {
      name: "Moving Average Exponential",
      inputs: { length: 20 },
    });
  });

  document.getElementById("btn_add_smart_candle")?.addEventListener("click", () => {
    logEvent('Host calling applyIndicator("Smart Candle Classifier")');
    void bridge.call("applyIndicator", {
      name: "Smart Candle Classifier",
    });
  });

  document.getElementById("btn_add_rmv")?.addEventListener("click", () => {
    logEvent('Host calling applyIndicator("RMV")');
    void bridge.call("applyIndicator", {
      name: "RMV",
    });
  });

  applyTokenBtn?.addEventListener("click", () => {
    const token = tokenInput.value.trim() || null;
    logEvent(`Host calling setUpstoxToken(${token ? "token set" : "cleared"})`);
    void bridge.call("setUpstoxToken", token);
  });
}
