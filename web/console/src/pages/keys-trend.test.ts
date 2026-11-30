import type { Schemas } from "@axiom/api";
import { describe, expect, it } from "vitest";
import { dailySeries, daysLeft, monthWindow, trendDays } from "./keys-trend";

type Key = Schemas["Key"];
const money = (amount: number) => ({ amount: String(amount), currency: "USD" });
const now = Date.parse("2026-11-18T10:30:00Z");
const aKey = (over: Partial<Key>): Key =>
  ({
    id: "key_1",
    name: "k",
    kind: "call",
    spend_limit: money(1000),
    limit_remaining: money(600),
    limit_reset: "monthly",
    daily_spend: [{ date: "2026-11-18", amount: money(70) }],
    ...over,
  }) as Key;

describe("monthWindow", () => {
  it("ends at the latest closed hour and spans 30 days", () => {
    expect(monthWindow(now)).toEqual({ since: "2026-10-19T10:00:00.000Z", until: "2026-11-18T10:00:00.000Z" });
  });
});

describe("dailySeries", () => {
  const bucket = (at: string, amount: string, currency = "USD") => ({ at, metrics: { spend: { amount, currency } } });
  it("puts each day's spend on its day, today last, and leaves a day without a bucket at zero", () => {
    const { values, total, currency } = dailySeries(
      [bucket("2026-11-18T00:00:00Z", "5"), bucket("2026-11-16T00:00:00Z", "3"), bucket("2026-10-01T00:00:00Z", "9")],
      now,
    );
    expect(values).toHaveLength(trendDays);
    expect(values.slice(-3)).toEqual([3, 0, 5]);
    expect(total).toBe(8);
    expect(currency).toBe("USD");
  });
  it("adds two buckets of one day and ignores another currency", () => {
    const { values } = dailySeries(
      [
        bucket("2026-11-18T00:00:00Z", "5"),
        bucket("2026-11-18T00:00:00Z", "2"),
        bucket("2026-11-18T00:00:00Z", "7", "CNY"),
      ],
      now,
    );
    expect(values.at(-1)).toBe(7);
  });
  it("is flat for no statistics", () => {
    expect(dailySeries(undefined, now).total).toBe(0);
  });
});

describe("daysLeft", () => {
  // 70 spent in the last seven days is 10 a day; 600 is left.
  const old = { date: "2026-11-01", amount: money(9999) };
  const cases: [string, Partial<Key>, number | undefined][] = [
    ["what is left over the pace of the last 7 days", { limit_reset: undefined }, 60],
    [
      "only the last 7 days count",
      { limit_reset: undefined, daily_spend: [{ date: "2026-11-18", amount: money(70) }, old] },
      60,
    ],
    ["no limit", { spend_limit: undefined, limit_remaining: undefined }, undefined],
    ["nothing spent lately", { daily_spend: [] }, undefined],
    ["a limit used up", { limit_remaining: money(0) }, undefined],
    ["a daily limit is never used up for good", { limit_reset: "daily" }, undefined],
    ["a monthly limit that resets first (12 days left in the month)", { limit_remaining: money(600) }, undefined],
    ["a weekly limit used up before it resets (Monday 23rd)", { limit_reset: "weekly", limit_remaining: money(20) }, 2],
    ["a management key", { kind: "management", limit_reset: undefined }, undefined],
  ];
  it.each(cases)("%s", (_name, over, want) => {
    expect(daysLeft(aKey(over), now)).toBe(want);
  });
});
