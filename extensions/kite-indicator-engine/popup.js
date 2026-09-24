document.addEventListener("DOMContentLoaded", () => {
  const btnSmartCandle = document.getElementById("btn-apply-smart-candle");
  const toggleAutoApply = document.getElementById("toggle-auto-apply");

  // Load auto-apply config from storage
  chrome.storage.local.get(["kite_indicator_engine_config_v1"], (res) => {
    const config = res.kite_indicator_engine_config_v1 || { autoApplySmartCandle: true };
    toggleAutoApply.checked = config.autoApplySmartCandle !== false;
  });

  // Handle auto-apply toggle
  toggleAutoApply.addEventListener("change", () => {
    const updated = { autoApplySmartCandle: toggleAutoApply.checked };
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

  btnSmartCandle.addEventListener("click", () => {
    sendApplyStudy("Smart Candle Classifier");
  });
});
