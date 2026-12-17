import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, fmtClock, fmtMinutes, monthBounds, parseDuration, timerMinutes, weekStart } from "./time.ts";

test("parseDuration", () => {
  assert.equal(parseDuration("1:30"), 90);
  assert.equal(parseDuration("1.5"), 90);
  assert.equal(parseDuration("2"), 120);
  assert.equal(parseDuration("45m"), 45);
  assert.equal(parseDuration("0:05"), 5);
  assert.equal(parseDuration("1:75"), null);
  assert.equal(parseDuration("abc"), null);
  assert.equal(parseDuration(""), null);
});
test("fmt", () => {
  assert.equal(fmtMinutes(445), "7:25");
  assert.equal(fmtMinutes(-370), "-6:10");
  assert.equal(fmtMinutes(0), "0:00");
  assert.equal(fmtClock(2537), "00:42:17");
});
test("dates", () => {
  assert.equal(weekStart("2026-12-16"), "2026-12-14");
  assert.equal(weekStart("2026-12-20"), "2026-12-14");
  assert.equal(weekStart("2026-12-14"), "2026-12-14");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.deepEqual(monthBounds("2027-02-10"), ["2027-02-01", "2027-02-28"]);
});
test("timerMinutes", () => {
  assert.equal(timerMinutes("2026-12-16T10:00:00Z", new Date("2026-12-16T10:00:10Z")), 1);
  assert.equal(timerMinutes("2026-12-16T10:00:00Z", new Date("2026-12-16T10:42:40Z")), 43);
});
