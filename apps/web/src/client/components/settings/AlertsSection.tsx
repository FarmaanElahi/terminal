/**
 * AlertsSection — Terminal alert, audio chime, and Web App Push notification settings.
 * Embedded inside SettingsDialog.
 */

import React, { useEffect, useState } from "react";
import {
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  AlertCircle,
  Volume2,
  VolumeX,
  Play,
  Smartphone,
  RefreshCw,
  Send,
} from "lucide-react";
import type { AlertSound } from "../../../server/alerts/types.js";
import { ALERT_SOUNDS } from "../../../server/alerts/types.js";
import { getVolume, setVolume, previewAlertSound, playAlertSound } from "../../lib/audio.js";
import { usePrefsStore } from "../../stores/prefs-store.js";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function AlertsSection(): React.ReactElement {
  const settings = usePrefsStore((s) => s.settings);
  const updateSettings = usePrefsStore((s) => s.updateSettings);

  // Audio controls from user settings
  const vol = settings.alertVolume ?? 0.8;
  const selectedChime = (settings.alertDefaultSound as AlertSound) ?? "glass";

  // Web Push state
  const [pushSupported, setPushSupported] = useState<boolean>(true);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [isSubscribed, setIsSubscribed] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [testStatus, setTestStatus] = useState<string | null>(null);
  const [registeredDevices, setRegisteredDevices] = useState<
    Array<{ id: string; endpoint: string; userAgent: string | null; createdAt: string }>
  >([]);

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      setPushSupported(false);
      return;
    }

    setPermission(Notification.permission);
    void checkSubscriptionStatus();
    void fetchRegisteredDevices();
  }, []);

  async function checkSubscriptionStatus(): Promise<void> {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        const sub = await reg.pushManager.getSubscription();
        setIsSubscribed(sub !== null);
      } else {
        setIsSubscribed(false);
      }
    } catch {
      setIsSubscribed(false);
    }
  }

  async function fetchRegisteredDevices(): Promise<void> {
    try {
      const res = await fetch("/api/alerts/push/subscriptions");
      if (res.ok) {
        const subs = (await res.json()) as Array<{
          id: string;
          endpoint: string;
          userAgent: string | null;
          createdAt: string;
        }>;
        setRegisteredDevices(subs);
      }
    } catch {}
  }

  async function handleTogglePush(): Promise<void> {
    if (!pushSupported) return;
    setLoading(true);
    setTestStatus(null);

    try {
      if (isSubscribed) {
        // Unsubscribe
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          const sub = await reg.pushManager.getSubscription();
          if (sub) {
            await sub.unsubscribe();
            await fetch("/api/alerts/push/unsubscribe", {
              method: "DELETE",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ endpoint: sub.endpoint }),
            });
          }
        }
        setIsSubscribed(false);
        await fetchRegisteredDevices();
      } else {
        // Request browser permission
        const perm = await Notification.requestPermission();
        setPermission(perm);
        if (perm !== "granted") {
          setLoading(false);
          return;
        }

        // Register service worker
        const reg = await navigator.serviceWorker.register("/sw.js");
        await navigator.serviceWorker.ready;

        // Fetch server's public VAPID key
        const keyRes = await fetch("/api/alerts/push/vapid-key");
        if (!keyRes.ok) throw new Error("Failed to fetch VAPID key");
        const { publicKey } = (await keyRes.json()) as { publicKey: string };
        if (!publicKey) throw new Error("VAPID public key not configured on server");

        // Subscribe through browser PushManager
        const applicationServerKey = urlBase64ToUint8Array(publicKey) as unknown as BufferSource;
        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey,
        });

        // Save subscription in D1
        const subJson = sub.toJSON();
        await fetch("/api/alerts/push/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            endpoint: sub.endpoint,
            keys: subJson.keys,
            userAgent: navigator.userAgent,
          }),
        });

        setIsSubscribed(true);
        await fetchRegisteredDevices();
      }
    } catch (err) {
      console.error("[AlertsSection] Error toggling push notifications:", err);
      setTestStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleSendTestPush(): Promise<void> {
    setLoading(true);
    setTestStatus(null);
    try {
      const res = await fetch("/api/alerts/push/test", { method: "POST" });
      if (res.ok) {
        const data = (await res.json()) as { ok: boolean; sentToDevices?: number };
        setTestStatus(`✓ Test notification sent to ${data.sentToDevices ?? 1} device(s)!`);

        // Audio chime if enabled
        if (settings.alertsEnabled && selectedChime !== "none") {
          void playAlertSound(selectedChime);
        }
      } else {
        const err = (await res.json()) as { error?: string };
        setTestStatus(`Failed: ${err.error ?? "Could not send push notification"}`);
      }
    } catch (err) {
      setTestStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6 text-xs text-foreground">
      {/* ─── Web App Push Notifications Panel ─── */}
      <div className="space-y-3 rounded-none border border-border p-4 bg-muted/10">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-primary" />
            <span className="font-semibold text-sm">Web App Push Notifications</span>
          </div>
          {/* Status Badge */}
          {!pushSupported ? (
            <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              <BellOff className="h-3 w-3" /> Unsupported
            </span>
          ) : permission === "denied" ? (
            <span className="inline-flex items-center gap-1 rounded bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive">
              <AlertCircle className="h-3 w-3" /> Blocked in Browser
            </span>
          ) : isSubscribed ? (
            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-500">
              <CheckCircle2 className="h-3 w-3" /> Active on This Device
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              <Bell className="h-3 w-3" /> Not Enabled
            </span>
          )}
        </div>

        <p className="text-muted-foreground leading-relaxed">
          Receive native system notifications on your desktop or mobile devices when alerts fire,
          even when this browser tab is minimized or in the background.
        </p>

        {pushSupported && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={loading || permission === "denied"}
              onClick={() => void handleTogglePush()}
              className={`px-3 py-1.5 font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${
                isSubscribed
                  ? "bg-destructive/20 text-destructive hover:bg-destructive/30 border border-destructive/40"
                  : "bg-primary text-primary-foreground hover:bg-primary/90"
              }`}
            >
              {loading && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
              {isSubscribed ? "Disable on This Device" : "Enable Web App Push"}
            </button>

            {isSubscribed && (
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleSendTestPush()}
                className="px-3 py-1.5 border border-border bg-card hover:bg-muted font-medium transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <Send className="h-3.5 w-3.5 text-muted-foreground" />
                <span>Send Test Notification</span>
              </button>
            )}
          </div>
        )}

        {testStatus && (
          <div className="text-[11px] font-mono text-primary pt-1">
            {testStatus}
          </div>
        )}

        {/* Registered Devices List */}
        {registeredDevices.length > 0 && (
          <div className="pt-2 border-t border-border/50">
            <span className="text-[11px] font-medium text-muted-foreground block mb-1">
              Registered Devices ({registeredDevices.length}):
            </span>
            <div className="space-y-1">
              {registeredDevices.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between text-[11px] font-mono text-muted-foreground bg-muted/30 px-2 py-1"
                >
                  <span className="truncate max-w-[340px]">
                    {d.userAgent ? d.userAgent.slice(0, 60) : "Browser Endpoint"}...
                  </span>
                  <span>{new Date(d.createdAt).toLocaleDateString()}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ─── Audio Chimes & Sound Settings Panel ─── */}
      <div className="space-y-3 rounded-none border border-border p-4 bg-muted/10">
        <div className="flex items-center gap-2">
          <Volume2 className="h-4 w-4 text-primary" />
          <span className="font-semibold text-sm">Audio & Sound Chimes</span>
        </div>

        <p className="text-muted-foreground leading-relaxed">
          Configure alert audio playback and preview CC0 sound chimes.
        </p>

        {/* Master Sound Switch */}
        <div className="flex items-center justify-between py-1">
          <div>
            <div className="font-medium">Master Sound Chime</div>
            <div className="text-[11px] text-muted-foreground">
              Play sound when triggered alerts have audio enabled
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              updateSettings({
                alertsEnabled: !settings.alertsEnabled,
              })
            }
            className={`px-3 py-1 font-medium transition-colors cursor-pointer ${
              settings.alertsEnabled
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground"
            }`}
          >
            {settings.alertsEnabled ? "Enabled" : "Muted"}
          </button>
        </div>

        {/* Volume Slider */}
        <div className="space-y-1 py-1">
          <div className="flex items-center justify-between">
            <span className="font-medium">Volume</span>
            <span className="font-mono text-[11px] text-muted-foreground">
              {Math.round(vol * 100)}%
            </span>
          </div>
          <div className="flex items-center gap-3">
            {vol === 0 ? (
              <VolumeX className="h-4 w-4 text-muted-foreground shrink-0" />
            ) : (
              <Volume2 className="h-4 w-4 text-primary shrink-0" />
            )}
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={vol}
              onChange={(e) => {
                const next = Number(e.target.value);
                setVolume(next);
                updateSettings({ alertVolume: next });
              }}
              className="w-full accent-primary cursor-pointer"
            />
          </div>
        </div>

        {/* Default Sound Preview */}
        <div className="space-y-1.5 py-1">
          <span className="font-medium block">Default Alert Chime</span>
          <div className="flex items-center gap-2">
            <select
              value={selectedChime}
              onChange={(e) => updateSettings({ alertDefaultSound: e.target.value as AlertSound })}
              className="bg-card border border-border px-2.5 py-1.5 text-xs text-foreground cursor-pointer focus:outline-none focus:ring-1 focus:ring-primary"
            >
              {ALERT_SOUNDS.filter((s) => s !== "none").map((s) => (
                <option key={s} value={s}>
                  {s.charAt(0).toUpperCase() + s.slice(1)}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => previewAlertSound(selectedChime)}
              className="px-3 py-1.5 border border-border bg-card hover:bg-muted font-medium transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <Play className="h-3 w-3 text-primary fill-primary" />
              <span>Preview</span>
            </button>
          </div>
        </div>
      </div>

      {/* ─── In-App Toast Banners ─── */}
      <div className="space-y-3 rounded-none border border-border p-4 bg-muted/10">
        <div className="flex items-center gap-2">
          <BellRing className="h-4 w-4 text-primary" />
          <span className="font-semibold text-sm">In-App Floating Toasts</span>
        </div>

        <p className="text-muted-foreground leading-relaxed">
          TradingView-style stacked floating cards appear in the top-right corner when alerts trigger.
        </p>

        <div className="flex items-center justify-between py-1">
          <div>
            <div className="font-medium">Show In-App Banner Cards</div>
            <div className="text-[11px] text-muted-foreground">
              Display interactive notification cards while the terminal is open
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              updateSettings({
                alertNotifyInApp: !(settings.alertNotifyInApp ?? true),
              })
            }
            className={`px-3 py-1 font-medium transition-colors cursor-pointer ${
              (settings.alertNotifyInApp ?? true)
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground"
            }`}
          >
            {(settings.alertNotifyInApp ?? true) ? "Enabled" : "Disabled"}
          </button>
        </div>
      </div>
    </div>
  );
}
