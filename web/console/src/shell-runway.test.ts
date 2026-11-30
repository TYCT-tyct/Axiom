import { expect, it } from "vitest";
import { runway } from "./shell-runway";

const today = new Date(2026, 10, 30, 9, 30);
const units = (n: number) => 1_000_000_000n * BigInt(n);
const ymd = (date: Date | undefined) => date && [date.getFullYear(), date.getMonth() + 1, date.getDate()];

// A 7-day spend of 70 is 10 a day: the balance lasts balance/10 days, rounded down.
it.each([
  { name: "runs out in 20 days", available: 200, out: [2026, 12, 20], fill: 20 / 35 },
  { name: "rounds the days down", available: 209, out: [2026, 12, 20], fill: 20 / 35 },
  { name: "fills the timeline when it lasts past it", available: 400, out: [2027, 1, 9], fill: 1 },
  { name: "runs out today when under a day is left", available: 5, out: [2026, 11, 30], fill: 0 },
])("$name", ({ available, out, fill }) => {
  const found = runway(units(available), units(70), today);
  expect(ymd(found?.out)).toEqual(out);
  expect(found?.fill).toBeCloseTo(fill);
});

it.each([
  { name: "no spend history", available: units(200), spent: 0n },
  { name: "nothing left to run out", available: 0n, spent: units(70) },
  { name: "overdrawn", available: -units(1), spent: units(70) },
  { name: "so little spent that the date means nothing", available: units(1_000_000), spent: 7n },
])("says nothing: $name", ({ available, spent }) => {
  expect(runway(available, spent, today)).toBeUndefined();
});

it("marks the month starts inside the timeline, as fractions of it", () => {
  const found = runway(units(400), units(70), today);
  // 1 Dec is 1 day after 30 Nov and 1 Jan is 32 days after; 1 Feb is outside the 35 days.
  expect(found?.marks.map((mark) => [mark.month, Math.round(mark.at * 35)])).toEqual([
    [12, 1],
    [1, 32],
  ]);
});
