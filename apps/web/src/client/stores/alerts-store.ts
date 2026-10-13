/** Client mirror of the user's alert rules + socket status. */

import { create } from "zustand";
import type { Alert } from "../../server/alerts/types.js";
import type { AlertConnectionStatus } from "../lib/alert-transport.js";

interface AlertsState {
  alerts: Alert[];
  status: AlertConnectionStatus;
  setAlerts: (alerts: Alert[]) => void;
  setStatus: (s: AlertConnectionStatus) => void;
}

export const useAlertsStore = create<AlertsState>((set) => ({
  alerts: [],
  status: "idle",
  setAlerts: (alerts) => set({ alerts }),
  setStatus: (status) => set({ status }),
}));
