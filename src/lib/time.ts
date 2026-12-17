// Small pure helpers for the time tracker.

/** "1:30", "1.5", "90m" or "2" (hours) to minutes. Returns null if unreadable. */
export function parseDuration(input: string): number | null {
  const s = input.trim().toLowerCase();
  if (!s) return null;
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{1,2}):([0-5]\d)$/))) return +m[1] * 60 + +m[2];
  if ((m = s.match(/^(\d+)\s*m$/))) return +m[1];
  if ((m = s.match(/^(\d+(?:\.\d+)?)\s*h?$/))) return Math.round(parseFloat(m[1]) * 60);
  return null;
}

export function fmtMinutes(min: number): string {
  const sign = min < 0 ? "-" : "";
  const a = Math.abs(Math.round(min));
  return `${sign}${Math.floor(a / 60)}:${String(a % 60).padStart(2, "0")}`;
}

export function fmtClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

/** Local calendar date as YYYY-MM-DD (never UTC, so late-night entries stay on the right day). */
export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function fromIso(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(s: string, n: number): string {
  const d = fromIso(s);
  d.setDate(d.getDate() + n);
  return isoDate(d);
}

/** Monday of the week containing the date. */
export function weekStart(s: string): string {
  const d = fromIso(s);
  return addDays(s, -((d.getDay() + 6) % 7));
}

export function monthBounds(s: string): [string, string] {
  const d = fromIso(s);
  return [isoDate(new Date(d.getFullYear(), d.getMonth(), 1)), isoDate(new Date(d.getFullYear(), d.getMonth() + 1, 0))];
}

/** A stopped timer becomes at least one minute. */
export function timerMinutes(startedAt: string, now: Date): number {
  return Math.max(1, Math.round((now.getTime() - new Date(startedAt).getTime()) / 60000));
}
