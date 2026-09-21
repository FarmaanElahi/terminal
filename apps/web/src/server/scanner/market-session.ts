/**
 * Market session schedule and trading window calculator.
 * Used by ScannerDO alarm handlers to keep instances resident during active trading
 * and hibernate off-hours and weekends.
 * Zero non-null assertions (!).
 */

export interface MarketSessionConfig {
  readonly tz: string;
  readonly openHour: number;
  readonly openMinute: number;
  readonly closeHour: number;
  readonly closeMinute: number;
  readonly activeDays: ReadonlyArray<number>; // 0 = Sun, 1 = Mon, ..., 6 = Sat
}

export interface MarketSessionInfo {
  readonly isOpen: boolean;
  readonly nextOpenMs: number;
  readonly sessionCloseMs: number;
}

// Indian Equities (NSE):
// Trading is 09:15 - 15:30 IST.
// Active DO window runs 09:00 - 16:05 IST (includes 15 min pre-open buffer + 35 min post-close auction/settlement).
const INDIA_SESSION: MarketSessionConfig = {
  tz: "Asia/Kolkata",
  openHour: 9,
  openMinute: 0,
  closeHour: 16,
  closeMinute: 5,
  activeDays: [1, 2, 3, 4, 5],
};

// US Equities (NYSE/NASDAQ):
// Trading is 09:30 - 16:00 ET.
// Active DO window runs 09:15 - 16:35 ET.
const US_SESSION: MarketSessionConfig = {
  tz: "America/New_York",
  openHour: 9,
  openMinute: 15,
  closeHour: 16,
  closeMinute: 35,
  activeDays: [1, 2, 3, 4, 5],
};

const MARKET_CONFIGS: Record<string, MarketSessionConfig> = {
  india: INDIA_SESSION,
  in: INDIA_SESSION,
  us: US_SESSION,
  america: US_SESSION,
};

/**
 * Returns year, month (1-12), day, day-of-week (0-6), and total minutes of day in given timezone.
 */
function getZonedTimeParts(date: Date, tz: string): {
  year: number;
  month: number;
  day: number;
  dayOfWeek: number;
  minutes: number;
} {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    weekday: "short",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hour12: false,
  });

  const parts = fmt.formatToParts(date);
  let year = date.getUTCFullYear();
  let month = date.getUTCMonth() + 1;
  let day = date.getUTCDate();
  let dayOfWeek = date.getUTCDay();
  let hour = date.getUTCHours();
  let minute = date.getUTCMinutes();

  for (const p of parts) {
    if (p.type === "year") year = parseInt(p.value, 10);
    else if (p.type === "month") month = parseInt(p.value, 10);
    else if (p.type === "day") day = parseInt(p.value, 10);
    else if (p.type === "hour") {
      hour = parseInt(p.value, 10);
      if (hour === 24) hour = 0;
    } else if (p.type === "minute") minute = parseInt(p.value, 10);
    else if (p.type === "weekday") {
      switch (p.value) {
        case "Sun": dayOfWeek = 0; break;
        case "Mon": dayOfWeek = 1; break;
        case "Tue": dayOfWeek = 2; break;
        case "Wed": dayOfWeek = 3; break;
        case "Thu": dayOfWeek = 4; break;
        case "Fri": dayOfWeek = 5; break;
        case "Sat": dayOfWeek = 6; break;
      }
    }
  }

  return {
    year,
    month,
    day,
    dayOfWeek,
    minutes: hour * 60 + minute,
  };
}

/**
 * Converts a local wall-clock date/time in a specific timezone to UTC epoch milliseconds.
 */
export function getZonedEpoch(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  tz: string,
): number {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute);
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hour12: false,
  });
  const parts = fmt.formatToParts(new Date(utcGuess));
  let pYear = year;
  let pMonth = month;
  let pDay = day;
  let pHour = hour;
  let pMinute = minute;

  for (const p of parts) {
    if (p.type === "year") pYear = parseInt(p.value, 10);
    else if (p.type === "month") pMonth = parseInt(p.value, 10);
    else if (p.type === "day") pDay = parseInt(p.value, 10);
    else if (p.type === "hour") {
      pHour = parseInt(p.value, 10);
      if (pHour === 24) pHour = 0;
    } else if (p.type === "minute") pMinute = parseInt(p.value, 10);
  }

  const zonedAsUtc = Date.UTC(pYear, pMonth - 1, pDay, pHour, pMinute);
  const diff = zonedAsUtc - utcGuess;
  return utcGuess - diff;
}

/**
 * Calculates current market session state and next opening timestamp.
 */
export function getMarketSession(
  market = "india",
  now = new Date(),
): MarketSessionInfo {
  const normalized = market.toLowerCase().trim();
  const config = MARKET_CONFIGS[normalized] ?? INDIA_SESSION;

  const current = getZonedTimeParts(now, config.tz);
  const openMinutes = config.openHour * 60 + config.openMinute;
  const closeMinutes = config.closeHour * 60 + config.closeMinute;

  const isTradingDay = config.activeDays.includes(current.dayOfWeek);
  const isOpen = isTradingDay && current.minutes >= openMinutes && current.minutes < closeMinutes;

  const todayCloseEpoch = getZonedEpoch(
    current.year,
    current.month,
    current.day,
    config.closeHour,
    config.closeMinute,
    config.tz,
  );

  // If currently open, nextOpenMs points to tomorrow or Monday
  // If not open yet today and it's a trading day, nextOpenMs is today at openHour:openMinute
  let nextOpenMs: number;

  if (isTradingDay && current.minutes < openMinutes) {
    // Before market opens today
    nextOpenMs = getZonedEpoch(
      current.year,
      current.month,
      current.day,
      config.openHour,
      config.openMinute,
      config.tz,
    );
  } else {
    // Market already closed today or it's a weekend
    // Advance days until we hit the next active trading day
    let daysToAdd = 1;
    let nextDayOfWeek = (current.dayOfWeek + 1) % 7;
    while (!config.activeDays.includes(nextDayOfWeek)) {
      daysToAdd++;
      nextDayOfWeek = (nextDayOfWeek + 1) % 7;
    }

    // Add daysToAdd via Date object in UTC to handle month/year rollovers
    const futureDate = new Date(Date.UTC(current.year, current.month - 1, current.day + daysToAdd));
    nextOpenMs = getZonedEpoch(
      futureDate.getUTCFullYear(),
      futureDate.getUTCMonth() + 1,
      futureDate.getUTCDate(),
      config.openHour,
      config.openMinute,
      config.tz,
    );
  }

  return {
    isOpen,
    nextOpenMs,
    sessionCloseMs: todayCloseEpoch,
  };
}
