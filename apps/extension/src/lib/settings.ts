/**
 * Settings store for @terminal/extension.
 *
 * Persists environment targets (Production, Staging, Local, Custom)
 * and TradingView sync preferences in chrome.storage.local.
 */

export type Environment = "prod" | "staging" | "local" | "custom";

export interface ExtensionSettings {
  activeEnv: Environment;
  prodUrl: string;
  stagingUrl: string;
  localUrl: string;
  customUrl: string;
  syncTradingView: boolean;
  syncKite: boolean;
}

export const STORAGE_KEY_SETTINGS = "terminal:iframe:settings";

export const DEFAULT_SETTINGS: ExtensionSettings = {
  activeEnv: "prod",
  prodUrl: "https://terminal-web.devfarmaan.workers.dev",
  stagingUrl: "https://staging-terminal-web.devfarmaan.workers.dev",
  localUrl: "http://localhost:5173",
  customUrl: "",
  syncTradingView: true,
  syncKite: true,
};

export async function loadExtensionSettings(): Promise<ExtensionSettings> {
  if (typeof chrome === "undefined" || !chrome.storage?.local) {
    return DEFAULT_SETTINGS;
  }
  try {
    const raw = await chrome.storage.local.get(STORAGE_KEY_SETTINGS);
    const data = raw[STORAGE_KEY_SETTINGS] as Partial<ExtensionSettings> | undefined;
    if (!data) return DEFAULT_SETTINGS;

    return {
      activeEnv: data.activeEnv ?? DEFAULT_SETTINGS.activeEnv,
      prodUrl: data.prodUrl || DEFAULT_SETTINGS.prodUrl,
      stagingUrl: data.stagingUrl || DEFAULT_SETTINGS.stagingUrl,
      localUrl: data.localUrl || DEFAULT_SETTINGS.localUrl,
      customUrl: data.customUrl ?? DEFAULT_SETTINGS.customUrl,
      syncTradingView: data.syncTradingView ?? DEFAULT_SETTINGS.syncTradingView,
      syncKite: data.syncKite ?? DEFAULT_SETTINGS.syncKite,
    };
  } catch (err) {
    console.warn("[extension:settings] load failed:", err);
    return DEFAULT_SETTINGS;
  }
}

export async function saveExtensionSettings(
  patch: Partial<ExtensionSettings>,
): Promise<ExtensionSettings> {
  const current = await loadExtensionSettings();
  const next: ExtensionSettings = { ...current, ...patch };
  if (typeof chrome !== "undefined" && chrome.storage?.local) {
    try {
      await chrome.storage.local.set({ [STORAGE_KEY_SETTINGS]: next });
    } catch (err) {
      console.warn("[extension:settings] save failed:", err);
    }
  }
  return next;
}

export function getActiveUrl(settings: ExtensionSettings): string {
  switch (settings.activeEnv) {
    case "prod":
      return settings.prodUrl || DEFAULT_SETTINGS.prodUrl;
    case "staging":
      return settings.stagingUrl || DEFAULT_SETTINGS.stagingUrl;
    case "local":
      return settings.localUrl || DEFAULT_SETTINGS.localUrl;
    case "custom":
      return settings.customUrl || settings.prodUrl || DEFAULT_SETTINGS.prodUrl;
  }
}
