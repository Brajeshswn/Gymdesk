// Dates are plain "YYYY-MM-DD" strings in the gym's time zone (India by default),
// so a server running in UTC still agrees with the front desk about what "today" is.
export const TZ = process.env.APP_TIMEZONE || "Asia/Kolkata";

export function today(tz = TZ, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function nowTime(tz = TZ, now = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
}

const parse = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};

export function addDays(s: string, n: number): string {
  return new Date(parse(s) + n * 86400000).toISOString().slice(0, 10);
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((parse(b) - parse(a)) / 86400000);
}

export function weekday(s: string): number {
  return new Date(parse(s)).getUTCDay();
}

export function fmtDate(s: string | null | undefined, withYear = true): string {
  if (!s) return "—";
  return new Date(parse(s)).toLocaleDateString("en-IN", {
    day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC",
  });
}

/** Indian financial year label for a date, e.g. 2026-12-16 -> "26-27". */
export function financialYear(s: string): string {
  const [y, m] = s.split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${String(start).slice(2)}-${String(start + 1).slice(2)}`;
}

export function monthStart(s: string): string {
  return s.slice(0, 8) + "01";
}
