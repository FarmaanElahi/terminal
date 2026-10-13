/**
 * device-detection.ts — Helpers to parse User-Agent signatures into human-friendly device names and types.
 */

export type DeviceType = "mobile" | "desktop" | "tablet";

export interface ParsedDeviceInfo {
  displayName: string;
  type: DeviceType;
  browser: string;
  os: string;
  details: string;
}

/**
 * Parses a User-Agent signature and optional custom name into a friendly device display format.
 */
export function parseDeviceInfo(
  ua: string | null | undefined,
  customName?: string | null,
  isStandalone = false
): ParsedDeviceInfo {
  if (customName && customName.trim()) {
    const raw = parseRawUa(ua, isStandalone);
    return {
      displayName: customName.trim(),
      type: raw.type,
      browser: raw.browser,
      os: raw.os,
      details: raw.details,
    };
  }

  return parseRawUa(ua, isStandalone);
}

function parseRawUa(ua: string | null | undefined, isStandalone = false): ParsedDeviceInfo {
  if (!ua) {
    return {
      displayName: "Web Device",
      type: "desktop",
      browser: "Browser",
      os: "Unknown",
      details: "Browser Endpoint",
    };
  }

  const isIphone = /iPhone/i.test(ua);
  const isIpad =
    /iPad/i.test(ua) ||
    (typeof navigator !== "undefined" && navigator?.maxTouchPoints > 1 && /Macintosh/i.test(ua));
  const isAndroid = /Android/i.test(ua);
  const isMac = /Macintosh|Mac OS X/i.test(ua) && !isIphone && !isIpad;
  const isWindows = /Windows/i.test(ua);
  const isLinux = /Linux/i.test(ua) && !isAndroid;

  let os = "Device";
  let type: DeviceType = "desktop";

  if (isIphone) {
    os = "iOS";
    type = "mobile";
  } else if (isIpad) {
    os = "iPadOS";
    type = "tablet";
  } else if (isAndroid) {
    os = "Android";
    type = "mobile";
  } else if (isMac) {
    os = "macOS";
    type = "desktop";
  } else if (isWindows) {
    os = "Windows";
    type = "desktop";
  } else if (isLinux) {
    os = "Linux";
    type = "desktop";
  }

  // Detect browser
  let browser = "Browser";
  if (/Edg\//i.test(ua)) {
    browser = "Edge";
  } else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) {
    browser = "Chrome";
  } else if (/Firefox\//i.test(ua)) {
    browser = "Firefox";
  } else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) {
    browser = "Safari";
  } else if (/Opera|OPR\//i.test(ua)) {
    browser = "Opera";
  }

  // Construct display name
  let displayName = "";
  if (isIphone) {
    displayName = isStandalone ? "iPhone (PWA)" : "iPhone";
  } else if (isIpad) {
    displayName = isStandalone ? "iPad (PWA)" : "iPad";
  } else if (isMac) {
    displayName = `Mac (${browser})`;
  } else if (isWindows) {
    displayName = `Windows (${browser})`;
  } else if (isAndroid) {
    displayName = isStandalone ? "Android (PWA)" : `Android (${browser})`;
  } else if (isLinux) {
    displayName = `Linux (${browser})`;
  } else {
    displayName = `${os} (${browser})`;
  }

  const details = `${browser} on ${os}`;

  return { displayName, type, browser, os, details };
}

/**
 * Detects the current device's friendly name and type when running in the browser.
 */
export function detectCurrentDevice(): { name: string; type: DeviceType } {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return { name: "Current Device", type: "desktop" };
  }

  const isStandalone =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;

  const parsed = parseRawUa(navigator.userAgent, isStandalone);
  return { name: parsed.displayName, type: parsed.type };
}
