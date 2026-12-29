// Run with `npm run check` (Node strips the types of time.ts on import).
import assert from "node:assert/strict";
import {
  dateKey,
  defaultRange,
  formatClock,
  formatDuration,
  formatHM,
  editedDateTime,
  formatDate,
  formatTime,
  hotkeyFromEvent,
  liveSeconds,
  parseDateKey,
  parseDateTime,
  weekOffset,
} from "./time.ts";

assert.equal(formatClock(0), "0:00:00");
assert.equal(formatClock(3723.9), "1:02:03");
assert.equal(formatClock(-5), "0:00:00");
assert.equal(formatClock(36000), "10:00:00");
assert.equal(formatHM(3723, "ru"), "1:02");
assert.equal(formatHM(3723, "en"), "1:02");
for (const [lang, seconds, duration, compact] of [
  ["ru", 0, "0 мин", "0:00"],
  ["ru", 0.9, "0 мин", "0:00"],
  ["ru", 1, "1 с", "1 с"],
  ["ru", 59, "59 с", "59 с"],
  ["ru", 59.9, "59 с", "59 с"],
  ["ru", 60, "1 мин", "0:01"],
  ["ru", 61, "1 мин", "0:01"],
  ["en", 0, "0 min", "0:00"],
  ["en", 1, "1 s", "1 s"],
  ["en", 59, "59 s", "59 s"],
  ["en", 60, "1 min", "0:01"],
  ["en", 61, "1 min", "0:01"],
]) {
  assert.equal(formatDuration(seconds, lang), duration);
  assert.equal(formatHM(seconds, lang), compact);
}
assert.equal(formatDuration(720, "ru"), "12 мин");
assert.equal(formatDuration(3723, "ru"), "1 ч 02 мин");
assert.equal(formatDuration(720, "en"), "12 min");
assert.equal(formatDuration(3723, "en"), "1 h 02 min");
assert.equal(formatDuration(36000, "en"), "10 h 00 min");

assert.equal(liveSeconds(100, 1000, 6000, true), 105);
assert.equal(liveSeconds(100, 1000, 6000, false), 100);
// A clock that reads earlier than the snapshot must not shrink the total.
assert.equal(liveSeconds(100, 6000, 1000, true), 100);

const noon = new Date(2026, 11, 28, 12, 34, 56, 789).getTime();
assert.equal(dateKey(noon), "2026-12-28");
assert.equal(parseDateKey("2026-12-28").getTime(), new Date(2026, 11, 28).getTime());
assert.equal(dateKey(new Date(2026, 0, 5, 23, 59).getTime()), "2026-01-05");

// 2026-12-28 is a Monday.
assert.equal(weekOffset("2026-12-28", noon), 0);
assert.equal(weekOffset("2027-01-03", noon), 0);
assert.equal(weekOffset("2026-12-27", noon), -1);
assert.equal(weekOffset("2026-12-21", noon), -1);
assert.equal(weekOffset("2026-12-20", noon), -2);
const sunday = new Date(2027, 0, 3, 23, 0).getTime();
assert.equal(weekOffset("2026-12-28", sunday), 0);
// Across the spring DST switch (where the local zone has one).
assert.equal(weekOffset("2026-03-23", new Date(2026, 3, 1, 12).getTime()), -1);

const early = new Date(2026, 1, 3, 9, 5, 42, 7).getTime();
assert.equal(formatDate(early), "03.02.2026");
assert.equal(formatTime(early), "09:05");
assert.equal(formatTime(new Date(2026, 1, 3, 23, 59).getTime()), "23:59");
assert.equal(formatTime(new Date(2026, 1, 3, 0, 0).getTime()), "00:00");

const at = (...parts) => new Date(...parts).getTime();
assert.equal(parseDateTime("28.12.2026", "12:34"), at(2026, 11, 28, 12, 34));
assert.equal(parseDateTime("3.2.2026", "9:05"), at(2026, 1, 3, 9, 5));
assert.equal(parseDateTime(" 03.02.2026 ", " 00:00 "), at(2026, 1, 3, 0, 0));
assert.equal(parseDateTime("29.02.2028", "23:59"), at(2028, 1, 29, 23, 59));
for (const [date, time] of [
  ["31.02.2026", "10:00"],
  ["29.02.2026", "10:00"],
  ["00.01.2026", "10:00"],
  ["01.13.2026", "10:00"],
  ["28.12.26", "10:00"],
  ["2026-12-28", "10:00"],
  ["12/28/2026", "10:00"],
  ["", "10:00"],
  ["28.12.2026", ""],
  ["28.12.2026", "24:00"],
  ["28.12.2026", "12:60"],
  ["28.12.2026", "9:5"],
  ["28.12.2026", "9"],
  ["28.12.2026", "11:54 AM"],
]) {
  assert.equal(parseDateTime(date, time), null, `${date} ${time}`);
}

// noon carries seconds and milliseconds that an untouched field must keep.
assert.equal(editedDateTime("28.12.2026", "12:34", noon), noon);
assert.equal(editedDateTime("28.12.2026", "12:40", noon), at(2026, 11, 28, 12, 40));
assert.equal(editedDateTime("27.12.2026", "12:34", noon), at(2026, 11, 27, 12, 34));
assert.equal(editedDateTime("31.02.2026", "12:34", noon), null);

// Past day: 09:00 when empty, otherwise right after the last session, rounded up to the minute.
assert.deepEqual(defaultRange("2026-12-24", [], noon), [at(2026, 11, 24, 9), at(2026, 11, 24, 10)]);
assert.deepEqual(
  defaultRange("2026-12-24", [{ start: at(2026, 11, 24, 8), end: at(2026, 11, 24, 12, 0, 30) }], noon),
  [at(2026, 11, 24, 12, 1), at(2026, 11, 24, 13, 1)],
);
// Today: the hour before now ...
assert.deepEqual(defaultRange("2026-12-28", [], noon), [at(2026, 11, 28, 11, 34), at(2026, 11, 28, 12, 34)]);
// ... shortened by a session that ended within it ...
assert.deepEqual(
  defaultRange("2026-12-28", [{ start: at(2026, 11, 28, 9), end: at(2026, 11, 28, 12, 10, 5) }], noon),
  [at(2026, 11, 28, 12, 11), at(2026, 11, 28, 12, 34)],
);
// ... and ending where the running session starts.
assert.deepEqual(
  defaultRange(
    "2026-12-28",
    [
      { start: at(2026, 11, 28, 9), end: at(2026, 11, 28, 10) },
      { start: at(2026, 11, 28, 12, 20, 40), end: 0 },
    ],
    noon,
  ),
  [at(2026, 11, 28, 11, 20), at(2026, 11, 28, 12, 20)],
);

const key = (code, mods = {}) => ({ ctrlKey: false, altKey: false, shiftKey: false, code, ...mods });
assert.equal(hotkeyFromEvent(key("KeyT", { ctrlKey: true, altKey: true })), "Ctrl+Alt+T");
assert.equal(hotkeyFromEvent(key("F12", { altKey: true, shiftKey: true })), "Alt+Shift+F12");
assert.equal(hotkeyFromEvent(key("Digit7", { ctrlKey: true })), "Ctrl+7");
assert.equal(hotkeyFromEvent(key("KeyT", { shiftKey: true })), "");
assert.equal(hotkeyFromEvent(key("F25", { ctrlKey: true })), "");
assert.equal(hotkeyFromEvent(key("ControlLeft", { ctrlKey: true })), "");

console.log("time.ts: ok");
