/**
 * Thin client for the Telegram Bot HTTP API plus a couple of message
 * formatters used by the alert-runner and the Settings "Send test
 * alert" button. Everything here is stateless — config comes from
 * `telegram-config-store.ts`.
 *
 * We only hit `https://api.telegram.org/bot<token>/sendMessage`. Host
 * permission for `api.telegram.org` is declared in
 * `apps/extension/src/manifest.ts` so `fetch` from the sidepanel
 * succeeds without CORS surprises.
 */

import type { Alert } from "@terminal/shared";

import { formatAlertBody } from "./alert-formatting.js";
import {
  getTelegramConfig,
  type TelegramConfig,
} from "../stores/telegram-config-store.js";

export interface TelegramSendResult {
  ok: boolean;
  /** Human-readable failure description (Telegram's `description`
   *  field, or a transport-layer error string). Empty on success. */
  error: string;
}

/**
 * Build the HTML body for an alert fire. All user-controlled bits
 * (alert name, formula / drawing summary, symbol display name) are
 * HTML-escaped so they can't break parse_mode=HTML.
 */
export function buildAlertHtml(args: {
  alert: Alert;
  /** Last close that triggered the fire. */
  value: number | undefined;
  /** Human-readable display name (e.g. "Reliance Industries Ltd").
   *  Falls back to the ticker. */
  displayName?: string | null;
  /** Firing symbol — required for list-target alerts (whose
   *  `alert.symbol` is undefined). Falls back to `alert.symbol`. */
  firingSymbol?: string;
}): string {
  const { alert, value, displayName, firingSymbol } = args;
  const ticker = firingSymbol ?? alert.symbol ?? "";
  const display =
    displayName !== undefined && displayName !== null && displayName !== ""
      ? displayName
      : ticker;
  const headerTicker = ticker.includes(":") ? ticker.split(":")[1]! : ticker;
  const showSubtitle = display !== headerTicker && display !== ticker;
  const body = formatAlertBody(alert, value);
  const customName =
    alert.name !== undefined && alert.name !== "" ? alert.name : null;
  const lines: string[] = [];
  lines.push(
    `🔔 <b>${escapeHtml(headerTicker)}</b>` +
      (showSubtitle ? ` <i>(${escapeHtml(display)})</i>` : ""),
  );
  if (customName !== null) lines.push(`<b>${escapeHtml(customName)}</b>`);
  lines.push(escapeHtml(body));
  lines.push(`<i>${escapeHtml(formatIst(new Date()))}</i>`);
  return lines.join("\n");
}

/**
 * Send a chart-screenshot photo with an HTML caption. Uses
 * Telegram's `sendPhoto` multipart endpoint. Captions are limited to
 * 1024 characters by Telegram — we don't hit that with our standard
 * 3-line body but truncate defensively just in case.
 */
export async function sendTelegramPhoto(
  photo: Blob,
  htmlCaption: string,
  override?: TelegramConfig,
): Promise<TelegramSendResult> {
  const cfg = override ?? getTelegramConfig();
  if (cfg === null) {
    return { ok: false, error: "Telegram not configured" };
  }
  const url = `https://api.telegram.org/bot${cfg.botToken}/sendPhoto`;
  const form = new FormData();
  form.append("chat_id", cfg.chatId);
  form.append("photo", photo, "alert.png");
  form.append("caption", htmlCaption.slice(0, 1024));
  form.append("parse_mode", "HTML");
  try {
    const res = await fetch(url, { method: "POST", body: form });
    const body: { ok?: boolean; description?: string } = await res
      .json()
      .catch(() => ({}));
    if (!res.ok || body.ok !== true) {
      const reason =
        typeof body.description === "string" && body.description !== ""
          ? body.description
          : `HTTP ${res.status}`;
      console.warn("[telegram] sendPhoto failed:", reason);
      return { ok: false, error: reason };
    }
    return { ok: true, error: "" };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.warn("[telegram] sendPhoto threw:", reason);
    return { ok: false, error: reason };
  }
}

/**
 * Send an HTML-formatted message to the configured Telegram chat.
 * Resolves to `{ok: false, error}` rather than throwing so the
 * alert-runner can log + continue.
 */
export async function sendTelegramMessage(
  html: string,
  override?: TelegramConfig,
): Promise<TelegramSendResult> {
  const cfg = override ?? getTelegramConfig();
  if (cfg === null) {
    return { ok: false, error: "Telegram not configured" };
  }
  // The bot token contains a colon (`<bot_id>:<auth>`) which is part
  // of the path; Telegram's API only accepts it un-encoded. The token
  // format is fixed by BotFather (digits + `:` + `[A-Za-z0-9_-]+`) so
  // there's nothing else that would need escaping here.
  const url = `https://api.telegram.org/bot${cfg.botToken}/sendMessage`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: cfg.chatId,
        text: html,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
    });
    const body: { ok?: boolean; description?: string } = await res
      .json()
      .catch(() => ({}));
    if (!res.ok || body.ok !== true) {
      const reason =
        typeof body.description === "string" && body.description !== ""
          ? body.description
          : `HTTP ${res.status}`;
      console.warn("[telegram] sendMessage failed:", reason);
      return { ok: false, error: reason };
    }
    return { ok: true, error: "" };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.warn("[telegram] sendMessage threw:", reason);
    return { ok: false, error: reason };
  }
}

/**
 * Send a fixed test message — wired to the Settings "Send test alert"
 * button. Lets the user verify the bot token + chat id round-trip in
 * one click without creating a real alert.
 */
export async function sendTestAlertMessage(
  override: TelegramConfig,
): Promise<TelegramSendResult> {
  const html =
    `🔔 <b>Test alert</b>\n` +
    `<i>${escapeHtml(formatIst(new Date()))}</i>\n\n` +
    `If you can read this, your Terminal extension can deliver alerts to this chat.`;
  return sendTelegramMessage(html, override);
}

/** HTML-escape a single string so it can be interpolated into a
 *  parse_mode=HTML body without breaking the markup. */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Format a Date as `20 May 2026, 10:42 IST`. Stable across locales
 *  (uses `en-IN` for the day-month-year ordering). */
function formatIst(d: Date): string {
  const opts: Intl.DateTimeFormatOptions = {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  };
  try {
    const parts = new Intl.DateTimeFormat("en-IN", opts).formatToParts(d);
    const get = (t: string): string =>
      parts.find((p) => p.type === t)?.value ?? "";
    return `${get("day")} ${get("month")} ${get("year")}, ${get("hour")}:${get("minute")} IST`;
  } catch {
    return d.toISOString();
  }
}
