document.addEventListener("DOMContentLoaded", () => {
  const btnBreakout = document.getElementById("btn-apply-breakout");
  const btnRibbon = document.getElementById("btn-apply-ribbon");
  const toggleAutoApply = document.getElementById("toggle-auto-apply");

  // Load auto-apply config from storage
  chrome.storage.local.get(["kite_indicator_engine_config_v1"], (res) => {
    const config = res.kite_indicator_engine_config_v1 || { autoApplyBreakout: true };
    toggleAutoApply.checked = Boolean(config.autoApplyBreakout);
  });

  // Handle auto-apply toggle
  toggleAutoApply.addEventListener("change", () => {
    const updated = { autoApplyBreakout: toggleAutoApply.checked };
    chrome.storage.local.set({ kite_indicator_engine_config_v1: updated });
  });

  // Send message to active Zerodha tab frames to apply study
  function sendApplyStudy(name) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (!tabs || tabs.length === 0 || !tabs[0].id) return;
      chrome.tabs.sendMessage(
        tabs[0].id,
        { type: "APPLY_STUDY", payload: { name } },
        () => {
          // Handled silently
        }
      );
    });
  }

  btnBreakout.addEventListener("click", () => {
    sendApplyStudy("Breakout: 5% & >100Cr Turnover");
  });

  btnRibbon.addEventListener("click", () => {
    sendApplyStudy("Dynamic Trend Ribbon");
  });
});
