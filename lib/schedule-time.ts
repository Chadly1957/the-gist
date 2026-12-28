// America/Chicago wall-time <-> UTC conversion for newsletter scheduling.
// Chad picks a Central date+time in compose; the server stores UTC and
// displays Central. No hardcoded offset: the offset is derived from Intl
// for the specific date, so DST transitions are handled.

export const SCHEDULE_TIME_ZONE = "America/Chicago";

const WALL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

function offsetMsAt(utcMs: number, timeZone: string): number {
  // Offset of `timeZone` from UTC at the given instant, in ms
  // (wallClockAsUtc - utc). Derived from Intl parts, DST-safe.
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const hour = get("hour") % 24;
  const wallAsUtc = Date.UTC(get("year"), get("month") - 1, get("day"), hour, get("minute"), get("second"));
  return wallAsUtc - Math.floor(utcMs / 1000) * 1000;
}

/**
 * Parse a datetime-local value ("2026-12-29T10:00") as America/Chicago
 * wall time and return the UTC instant. Returns null for malformed or
 * impossible values. Ambiguous fall-back times resolve to the first
 * (daylight) occurrence; nonexistent spring-forward times resolve using
 * the pre-transition offset, landing an hour later on the wall clock.
 */
export function centralWallTimeToUtc(value: string): Date | null {
  const m = WALL_RE.exec(String(value ?? "").trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m;
  const wallAsUtc = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s ?? 0));
  // Reject overflowed components (e.g. month 13, Feb 30, hour 25).
  const check = new Date(wallAsUtc);
  if (
    check.getUTCFullYear() !== Number(y) ||
    check.getUTCMonth() !== Number(mo) - 1 ||
    check.getUTCDate() !== Number(d) ||
    check.getUTCHours() !== Number(h) ||
    check.getUTCMinutes() !== Number(mi)
  ) {
    return null;
  }
  let utc = wallAsUtc - offsetMsAt(wallAsUtc, SCHEDULE_TIME_ZONE);
  // One refinement pass settles dates near a DST transition.
  utc = wallAsUtc - offsetMsAt(utc, SCHEDULE_TIME_ZONE);
  return new Date(utc);
}

/** "2026-12-29" Central calendar date for an instant. */
export function centralDateString(instant: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SCHEDULE_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Human Central label, e.g. "Tue, Dec 29, 2026, 10:00 AM CT". */
export function formatCentral(instant: Date): string {
  const label = new Intl.DateTimeFormat("en-US", {
    timeZone: SCHEDULE_TIME_ZONE,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(instant);
  return `${label} CT`;
}

/** datetime-local value (Central wall time) for an instant, for pickers. */
export function centralWallTimeValue(instant: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SCHEDULE_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const hour = String(Number(get("hour")) % 24).padStart(2, "0");
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}`;
}
