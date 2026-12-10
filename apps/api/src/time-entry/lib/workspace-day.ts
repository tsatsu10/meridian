/**
 * Workspace-timezone calendar helpers. Pure; built on Intl so DST and
 * legacy IANA names are handled by the runtime's tz database.
 * An invalid timezone surfaces as the RangeError Intl throws.
 */

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timezone: string): Intl.DateTimeFormat {
  let f = formatters.get(timezone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timezone, f);
  }
  return f;
}

/** Wall-clock fields of an instant in a zone, as numbers. */
function localParts(instant: Date, timezone: string) {
  const out: Record<string, number> = {};
  for (const p of formatterFor(timezone).formatToParts(instant)) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return out as {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
  };
}

/** Zone offset from UTC at an instant, in ms (east positive). */
function offsetAt(instant: Date, timezone: string): number {
  const p = localParts(instant, timezone);
  const asUtc = Date.UTC(
    p.year,
    p.month - 1,
    p.day,
    p.hour,
    p.minute,
    p.second,
  );
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** The `YYYY-MM-DD` calendar day an instant falls on in the zone. */
export function workspaceDay(instant: Date, timezone: string): string {
  const p = localParts(instant, timezone);
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
}

/** The instant of local midnight at the start of `day` (`YYYY-MM-DD`) in the zone. */
export function localMidnight(day: string, timezone: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) throw new Error(`Invalid day "${day}", expected YYYY-MM-DD`);
  const wall = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  // Guess with the offset at the wall time read as UTC, then re-check the
  // offset at the corrected instant: they differ only across a DST edge.
  const o1 = offsetAt(new Date(wall), timezone);
  let t = wall - o1;
  const o2 = offsetAt(new Date(t), timezone);
  if (o2 !== o1) {
    t = wall - o2;
    // Midnight does not exist (spring-forward at 00:00): the corrected
    // instant lands on the previous day, so use the transition instant,
    // the first instant of `day`.
    if (workspaceDay(new Date(t), timezone) < day)
      t = Math.max(wall - o1, wall - o2);
  }
  return new Date(t);
}

/** Half-open `[from, to)` instant bounds of a `YYYY-MM` month in the zone. */
export function periodBounds(
  month: string,
  timezone: string,
): { from: Date; to: Date } {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!m) throw new Error(`Invalid month "${month}", expected YYYY-MM`);
  const year = Number(m[1]);
  const mon = Number(m[2]);
  const nextYear = mon === 12 ? year + 1 : year;
  const nextMon = mon === 12 ? 1 : mon + 1;
  return {
    from: localMidnight(`${m[1]}-${m[2]}-01`, timezone),
    to: localMidnight(`${pad(nextYear, 4)}-${pad(nextMon)}-01`, timezone),
  };
}
