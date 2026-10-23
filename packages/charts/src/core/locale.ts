/** Locale-aware formatting helpers. Pure and safe for headless use. */

export interface LocaleFormatOptions {
  locale?: string;
  timezone?: string;
  currency?: string;
}

const numberCache = new Map<string, Intl.NumberFormat>();
const dateCache = new Map<string, Intl.DateTimeFormat>();

function numberFormatter(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale}:${JSON.stringify(options)}`;
  const existing = numberCache.get(key);
  if (existing) return existing;
  const formatter = new Intl.NumberFormat(locale, options);
  numberCache.set(key, formatter);
  return formatter;
}

function dateFormatter(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}:${JSON.stringify(options)}`;
  const existing = dateCache.get(key);
  if (existing) return existing;
  const formatter = new Intl.DateTimeFormat(locale, options);
  dateCache.set(key, formatter);
  return formatter;
}

export function formatLocalizedPrice(
  value: number,
  options: LocaleFormatOptions & { digits?: number } = {},
): string {
  if (!Number.isFinite(value)) return "—";
  return numberFormatter(options.locale ?? "en-US", {
    style: "currency",
    currency: options.currency ?? "USD",
    minimumFractionDigits: options.digits ?? 2,
    maximumFractionDigits: options.digits ?? 2,
  }).format(value);
}

export function formatLocalizedNumber(
  value: number,
  options: LocaleFormatOptions & { digits?: number } = {},
): string {
  if (!Number.isFinite(value)) return "—";
  return numberFormatter(options.locale ?? "en-US", {
    minimumFractionDigits: options.digits ?? 0,
    maximumFractionDigits: options.digits ?? 2,
  }).format(value);
}

export function formatLocalizedPercent(
  value: number,
  options: LocaleFormatOptions & { digits?: number } = {},
): string {
  if (!Number.isFinite(value)) return "—";
  return numberFormatter(options.locale ?? "en-US", {
    style: "percent",
    minimumFractionDigits: options.digits ?? 2,
    maximumFractionDigits: options.digits ?? 2,
  }).format(value / 100);
}

export function formatLocalizedDate(
  timestamp: number,
  options: LocaleFormatOptions & { dateStyle?: "short" | "medium" | "long" } = {},
): string {
  return dateFormatter(options.locale ?? "en-US", {
    timeZone: options.timezone ?? "UTC",
    dateStyle: options.dateStyle ?? "medium",
  }).format(new Date(timestamp));
}

export function formatLocalizedTime(
  timestamp: number,
  options: LocaleFormatOptions = {},
): string {
  return dateFormatter(options.locale ?? "en-US", {
    timeZone: options.timezone ?? "UTC",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(timestamp));
}
