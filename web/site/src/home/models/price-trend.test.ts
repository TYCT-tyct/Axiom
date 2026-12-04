import type { Schemas } from "@axiom/api";
import { expect, it } from "vitest";
import { daysBack, strip, stripRatio } from "./days";
import { lastChange, monthly, priceTrend } from "./price-trend";

const pricing = (input: string, output: string, cache: string): Schemas["ModelPricing"] => ({
  currency: "USD",
  basis: [],
  rates: [
    ["input", input],
    ["output", output],
    ["cache_read", cache],
  ].map(([item, amount]) => ({
    service_tier: "standard" as const,
    item: item as Schemas["ModelItem"],
    unit: "token" as const,
    amount: "0",
    headline: true,
    display_amount: amount,
    display_per: 1_000_000 as const,
  })),
});

it("follows the list price in force each day, marks a change and weighs in the cache hits", () => {
  const changes = [
    { at: "2026-11-01T00:00:00Z", pricing: pricing("4", "20", "0.4") },
    { at: "2026-11-03T12:00:00Z", pricing: pricing("3", "15", "0.3") },
  ];
  const days = daysBack("2026-11-04", 5);
  expect(days).toEqual(["2026-10-31", "2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04"]);
  const trend = priceTrend(changes, [{ day: "2026-11-04", cache_read: 50, input: 100 }], "input", days);
  expect(trend.list).toEqual([undefined, 4, 4, 3, 3]);
  expect(trend.marks).toEqual([{ at: 3, value: 3, change: -0.25 }]);
  expect(trend.paid).toEqual([undefined, undefined, undefined, undefined, 1.65]);
  expect(trend.hitAverage).toBe(0.5);
  expect(priceTrend(changes, [], "output", days).list.at(-1)).toBe(15);
  expect(lastChange(changes)).toBe("2026-11-03");
  expect(lastChange(changes.slice(0, 1))).toBeUndefined();
});

it("leaves a gap while the price is withdrawn", () => {
  const changes = [
    { at: "2026-11-01T00:00:00Z", pricing: pricing("2", "8", "0.2") },
    { at: "2026-11-02T00:00:00Z" },
    { at: "2026-11-03T00:00:00Z", pricing: pricing("3", "12", "0.3") },
  ];
  const days = daysBack("2026-11-03", 3);
  expect(priceTrend(changes, [], "input", days).list).toEqual([2, undefined, 3]);
});

it.each([
  [{ input: 2, output: 0.5, hit: 0 }, 2 * 3 * 30 + 0.5 * 15 * 30],
  [{ input: 2, output: 0, hit: 50 }, (1 * 3 + 1 * 0.3) * 30],
  [{ input: -1, output: 1, hit: 500 }, 15 * 30],
])("prices a month of %o", (daily, want) => {
  expect(monthly(daily, { input: 3, output: 15, cacheRead: 0.3 })).toBeCloseTo(want);
});

it("draws a day strip with empty days and the share over the counted days", () => {
  const rows: Schemas["DailyAvailability"][] = [
    { day: "2026-11-03", counted: 100, failed: 2, line: "north" },
    { day: "2026-11-04", counted: 100, failed: 0, line: "north" },
    { day: "2026-11-04", counted: 300, failed: 0 },
  ];
  const days = daysBack("2026-11-04", 3);
  expect(strip(rows, days, "north").map((cell) => cell?.failed)).toEqual([undefined, 2, 0]);
  expect(stripRatio(rows, days, "north")).toBeCloseTo(0.99);
  expect(stripRatio(rows, days)).toBe(1);
  expect(stripRatio(rows, days, "south")).toBeUndefined();
});
