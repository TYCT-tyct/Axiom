import { describe, expect, it } from "vitest";
import { monthForecast } from "./month-forecast";

const spend = (entries: [number, number][]) => new Map(entries.map(([day, amount]) => [day, BigInt(amount)]));

describe("monthForecast", () => {
  it("projects the complete days' mean over the days to come, and keeps today's spend as spent", () => {
    // days 1-3 spent 300 in all, today (4) 50 so far; 6 days of a 10-day month are still to come
    const forecast = monthForecast(
      spend([
        [1, 100],
        [3, 200],
        [4, 50],
      ]),
      4,
      10,
    );
    expect(forecast).toEqual({ average: 100n, projected: 50n + 300n + 600n, comingDays: [5, 6, 7, 8, 9, 10] });
  });

  it.each([
    ["no daily data", undefined, 5, 30],
    ["the first day", spend([[1, 100]]), 1, 30],
    [
      "the last day",
      spend([
        [1, 100],
        [30, 5],
      ]),
      30,
      30,
    ],
    ["nothing spent in the complete days", spend([[4, 50]]), 4, 30],
  ])("says nothing for %s", (_name, daily, day, days) => {
    expect(monthForecast(daily, day, days)).toBeUndefined();
  });
});
