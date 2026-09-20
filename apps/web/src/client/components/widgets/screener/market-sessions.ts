/**
 * Cheap in-session predicate used by the scan scheduler to pause snapshot
 * polling outside trading hours.
 * Zero non-null assertions (!).
 */

type Session = {
  tz: string;
  openHour: number;
  openMin: number;
  closeHour: number;
  closeMin: number;
  days: ReadonlyArray<number>;
};

const ALWAYS_OPEN: Session = {
  tz: "UTC",
  openHour: 0,
  openMin: 0,
  closeHour: 24,
  closeMin: 0,
  days: [0, 1, 2, 3, 4, 5, 6],
};

const IN_EQUITY: Session = {
  tz: "Asia/Kolkata",
  openHour: 9,
  openMin: 15,
  closeHour: 15,
  closeMin: 30,
  days: [1, 2, 3, 4, 5],
};

const US_EQUITY: Session = {
  tz: "America/New_York",
  openHour: 9,
  openMin: 30,
  closeHour: 16,
  closeMin: 0,
  days: [1, 2, 3, 4, 5],
};

const MARKET_SESSIONS: Record<string, Session> = {
  india: IN_EQUITY,
  america: US_EQUITY,
  crypto: ALWAYS_OPEN,
};

const EXCHANGE_SESSIONS: Record<string, Session> = {
  NSE: IN_EQUITY,
  BSE: IN_EQUITY,
  NASDAQ: US_EQUITY,
  NYSE: US_EQUITY,
  AMEX: US_EQUITY,
  ARCA: US_EQUITY,
  BATS: US_EQUITY,
  OTC: US_EQUITY,
};

function nowInTz(tz: string): { day: number; minutes: number } {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = fmt.formatToParts(new Date());
  let day = -1;
  let hour = 0;
  let minute = 0;
  for (const p of parts) {
    if (p.type === "weekday") {
      switch (p.value) {
        case "Sun": day = 0; break;
        case "Mon": day = 1; break;
        case "Tue": day = 2; break;
        case "Wed": day = 3; break;
        case "Thu": day = 4; break;
        case "Fri": day = 5; break;
        case "Sat": day = 6; break;
      }
    } else if (p.type === "hour") {
      hour = parseInt(p.value, 10);
      if (hour === 24) hour = 0;
    } else if (p.type === "minute") {
      minute = parseInt(p.value, 10);
    }
  }
  return { day, minutes: hour * 60 + minute };
}

function sessionOpen(session: Session): boolean {
  const { day, minutes } = nowInTz(session.tz);
  if (!session.days.includes(day)) return false;
  const open = session.openHour * 60 + session.openMin;
  const close = session.closeHour * 60 + session.closeMin;
  return minutes >= open && minutes < close;
}

export function isAnyMarketOpen(
  markets: ReadonlyArray<string>,
  exchanges: ReadonlyArray<string>,
): boolean {
  const sessions: Session[] = [];
  let unknown = false;

  for (const m of markets) {
    const s = MARKET_SESSIONS[m.toLowerCase()];
    if (s !== undefined) sessions.push(s);
    else unknown = true;
  }
  for (const x of exchanges) {
    const s = EXCHANGE_SESSIONS[x.toUpperCase()];
    if (s !== undefined) sessions.push(s);
    else unknown = true;
  }

  if (sessions.length === 0) return true;
  if (unknown) return true;
  for (const s of sessions) if (sessionOpen(s)) return true;
  return false;
}

export function exchangeOf(symbol: string): string {
  const idx = symbol.indexOf(":");
  return idx === -1 ? "" : symbol.slice(0, idx);
}
