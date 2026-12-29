export type Lang = "ru" | "en";

const UNITS: Record<Lang, { h: string; min: string; s: string }> = {
  ru: { h: "ч", min: "мин", s: "с" },
  en: { h: "h", min: "min", s: "s" },
};

const pad = (n: number) => String(n).padStart(2, "0");

/** "1:02:03" */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

// Under a minute both minute-based formats fall back to seconds: "0 мин" after
// 55 seconds of work reads as if the time was lost.
const underMinute = (seconds: number, lang: Lang) =>
  seconds >= 1 && seconds < 60 ? `${Math.floor(seconds)} ${UNITS[lang].s}` : "";

/** "1:02", "55 с" */
export function formatHM(seconds: number, lang: Lang): string {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  return underMinute(seconds, lang) || `${Math.floor(minutes / 60)}:${pad(minutes % 60)}`;
}

/** "1 ч 02 мин", "12 мин", "55 с"; in English "1 h 02 min", "12 min", "55 s" */
export function formatDuration(seconds: number, lang: Lang): string {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  const hours = Math.floor(minutes / 60);
  const { h, min } = UNITS[lang];
  return underMinute(seconds, lang) || (hours ? `${hours} ${h} ${pad(minutes % 60)} ${min}` : `${minutes} ${min}`);
}

/** A backend total that keeps growing while a session runs. */
export function liveSeconds(base: number, asOf: number, now: number, running: boolean): number {
  return running ? base + Math.max(0, (now - asOf) / 1000) : base;
}

/** Local date as YYYY-MM-DD. */
export function dateKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local midnight of a YYYY-MM-DD key. */
export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** Weeks between the Monday-based week of `key` and that of `now`: 0, -1, ... */
export function weekOffset(key: string, now: number): number {
  const monday = (date: Date) =>
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7));
  return Math.round((monday(parseDateKey(key)) - monday(new Date(now))) / (7 * 86_400_000));
}

/** "28.12.2026" */
export function formatDate(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}

/** "09:05", 24-hour */
export function formatTime(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Local timestamp for a date typed as D.M.YYYY and a time typed as H:MM, or
 * null when either is not a real date or time.
 */
export function parseDateTime(date: string, time: string): number | null {
  const d = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(date.trim());
  const t = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!d || !t) return null;
  const [day, month, year, hours, minutes] = [d[1], d[2], d[3], t[1], t[2]].map(Number);
  if (hours > 23 || minutes > 59) return null;
  const result = new Date(year, month - 1, day, hours, minutes);
  // Date rolls 31.02 over into March instead of rejecting it.
  if (result.getFullYear() !== year || result.getMonth() !== month - 1 || result.getDate() !== day) return null;
  return result.getTime();
}

/**
 * Like parseDateTime, but a value still naming the original minute keeps the
 * original milliseconds: rounding an untouched field to the minute would shift
 * a session into its neighbour and fail the overlap check.
 */
export function editedDateTime(date: string, time: string, original: number): number | null {
  const parsed = parseDateTime(date, time);
  return parsed === original - (original % 60_000) ? original : parsed;
}

const HOUR = 3_600_000;

/**
 * Start and end to offer for a session added by hand to `day`. Today it is the
 * hour before now (or before the running session), shortened by the previous
 * session; on a past day it is the hour after the last session, or 09:00.
 * Both are whole minutes that do not cut into the neighbouring sessions.
 */
export function defaultRange(day: string, sessions: { start: number; end: number }[], now: number): [number, number] {
  const ceilMinute = (ms: number) => Math.ceil(ms / 60_000) * 60_000;
  const ends = sessions.filter((s) => s.end).map((s) => ceilMinute(s.end));
  if (dateKey(now) !== day) {
    const start = ends.length ? Math.max(...ends) : parseDateKey(day).setHours(9);
    return [start, start + HOUR];
  }
  const running = sessions.find((s) => !s.end);
  const end = Math.floor((running ? running.start : now) / 60_000) * 60_000;
  return [Math.max(end - HOUR, ...ends.filter((e) => e <= end)), end];
}

/** "Ctrl+Alt+T" from a keydown, or "" when it is not a usable global hotkey. */
export function hotkeyFromEvent(e: { ctrlKey: boolean; altKey: boolean; shiftKey: boolean; code: string }): string {
  const key = /^(?:Key([A-Z])|Digit(\d)|(F(?:[1-9]|1\d|2[0-4])))$/.exec(e.code);
  if (!key || !(e.ctrlKey || e.altKey)) return "";
  return (
    (e.ctrlKey ? "Ctrl+" : "") + (e.altKey ? "Alt+" : "") + (e.shiftKey ? "Shift+" : "") + (key[1] ?? key[2] ?? key[3])
  );
}
