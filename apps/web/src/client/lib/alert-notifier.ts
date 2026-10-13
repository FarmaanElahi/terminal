/**
 * Global alert coordinator. Wires the transport to stores, toasts and sound.
 * Started once after login; returns a teardown function.
 */

import { alertTransport } from "./alert-transport.js";
import { installAudioUnlock, playAlertSound } from "./audio.js";
import { useAlertLogsStore } from "../stores/alert-logs-store.js";
import { useAlertToastStore } from "../stores/alert-toast-store.js";
import { useAlertsStore } from "../stores/alerts-store.js";

const CLAIM_KEY = "terminal:alerts:soundClaim";

/**
 * With several tabs open every tab receives the event; only one should make
 * noise. First tab to claim the log id plays the sound.
 */
function claimSound(logId: string): boolean {
  try {
    if (localStorage.getItem(CLAIM_KEY) === logId) return false;
    localStorage.setItem(CLAIM_KEY, logId);
    return true;
  } catch {
    return true;
  }
}

export function startAlertNotifier(): () => void {
  installAudioUnlock();

  const offs = [
    alertTransport.onStatus((s) => useAlertsStore.getState().setStatus(s)),
    alertTransport.onAlertsUpdated((a) => useAlertsStore.getState().setAlerts(a)),
    alertTransport.onLogsUpdated((l) => useAlertLogsStore.getState().setLogs(l)),
    alertTransport.onAlertFired((ev) => {
      useAlertLogsStore.getState().addLog({
        id: ev.logId,
        alertId: ev.alertId,
        name: ev.name,
        symbol: ev.symbol,
        price: ev.price,
        message: ev.message,
        sound: ev.sound,
        timeframe: ev.timeframe,
        timestamp: ev.timestamp,
      });
      useAlertToastStore.getState().push(ev);
      if (ev.sound !== "none" && claimSound(ev.logId)) void playAlertSound(ev.sound);
    }),
  ];

  alertTransport.connect();

  return () => {
    for (const off of offs) off();
    alertTransport.disconnect();
    useAlertToastStore.getState().clear();
  };
}
