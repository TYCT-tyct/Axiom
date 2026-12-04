import type { Schemas } from "@axiom/api";
import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import { ttftOf } from "./overview-extras";
import { keyAlertOf } from "./overview-key-alert";
import { hourlyRequests, isAbnormal, lastHour, liveBars, liveWindows, midStyle } from "./overview-live";
import { drawPhoneYear, drawYear, yearDays, yearWindow } from "./overview-year";

type Call = Schemas["Call"];
type Key = Schemas["Key"];
const t = ((key: string, values?: Record<string, unknown>) =>
  values ? `${key} ${JSON.stringify(values)}` : key) as unknown as TFunction;
const call = (over: Partial<Call>) => ({ error_kind: "", attempt_count: 1, finish_reason: "stop", ...over }) as Call;

describe("the live bar", () => {
  it("reads the last hour as abnormal only when enough calls failed", () => {
    const calls = (failed: number, ok: number) => [
      ...Array.from({ length: failed }, () => call({ error_kind: "upstream" })),
      ...Array.from({ length: ok }, () => call({})),
    ];
    expect(isAbnormal(lastHour(calls(1, 3), false))).toBe(false); // too quiet to say
    expect(isAbnormal(lastHour(calls(2, 8), false))).toBe(false); // a fifth is not more than a fifth
    expect(isAbnormal(lastHour(calls(3, 7), false))).toBe(true);
    expect(lastHour([call({ attempt_count: 3 }), call({})], true)).toEqual({
      calls: 2,
      failed: 0,
      switched: 1,
      more: true,
    });
  });

  it("puts the hours in 24 slots, oldest first, with the current hour as now and empty hours flat", () => {
    const now = new Date("2026-11-30T10:20:00Z");
    const windows = liveWindows(now);
    expect(windows.day).toEqual({
      since: "2026-11-29T11:00:00.000Z",
      until: "2026-11-30T11:00:00.000Z",
      granularity: "hour",
    });
    const hours = hourlyRequests(
      {
        buckets: [
          { at: "2026-11-30T10:00:00Z", metrics: { requests: "40" } },
          { at: "2026-11-30T09:00:00Z", metrics: { requests: "10" } },
        ],
      },
      now,
    );
    expect(hours).toHaveLength(24);
    const bars = liveBars(hours ?? []);
    expect(bars[23]).toMatchObject({ cls: "now", style: "height: 100%;" });
    expect(bars[22]).toMatchObject({ cls: "", style: "height: 25%;" });
    expect(bars[0]).toMatchObject({ cls: "z" });
  });

  it("puts the middle label under midnight, or hides it when midnight is in the first half", () => {
    expect(midStyle(13 / 24)).toBe("margin-left: min(18%, calc(100% - 14em));");
    expect(midStyle(0.2)).toBe("visibility: hidden;");
  });

  // Midnight in the last hours of the line would push the label past the line's end, where the flex row squeezes the
  // labels to one character per line and the card grows by 66px on a phone (the vitals' CLS, at 00:00-04:00 local).
  it("keeps the middle label's room before the end of the line", () => {
    expect(midStyle(21 / 24)).toBe("margin-left: min(85%, calc(100% - 14em));");
  });
});

describe("the median first token", () => {
  it("says the median in seconds beside the share of calls that succeeded", () => {
    const statistics = { first_token_median_ms: 820, totals: [{ requests: "1000", successes: "998" }] };
    expect(ttftOf(statistics, t)).toEqual({
      ttft: 'overview.ttftValue {"seconds":"0.82"}',
      ttftNote: 'overview.successRate {"rate":"99.80"}',
    });
    expect(ttftOf({ totals: [] }, t)).toMatchObject({ ttft: "—", ttftNote: "overview.ttftNone" });
  });
});

describe("the year heatmap", () => {
  it("starts on the Sunday 51 weeks before this week's and puts each day in its slot", () => {
    const now = new Date("2026-11-30T10:20:00Z"); // a Monday
    const window = yearWindow(now);
    expect(new Date(window.start).toISOString()).toBe("2025-12-07T00:00:00.000Z");
    const days = yearDays(
      {
        buckets: [
          {
            at: "2026-11-30T00:00:00Z",
            metrics: { requests: "5", successes: "4", spend: { amount: "70", currency: "USD" } },
          },
          {
            at: "2025-12-07T00:00:00Z",
            metrics: { requests: "1", successes: "1", spend: { amount: "30", currency: "EUR" } },
          },
        ],
      },
      "USD",
      window.start,
    );
    expect(days?.[0]).toEqual({ requests: 1, spend: 0n, failed: false });
    expect(days?.[51 * 7 + 1]).toEqual({ requests: 5, spend: 70n, failed: true });
  });

  it("draws flat squares at 0 and towers, as high as a day's share of the busiest, at 1", () => {
    const days = Array.from({ length: 364 }, (_, i) => ({
      requests: i === 3 ? 10 : i === 4 ? 5 : 0,
      spend: 0n,
      failed: false,
    }));
    const start = Date.UTC(2025, 11, 7);
    const flat = drawYear(days, "requests", 0, start);
    expect(flat.cells[3]?.flat.size).not.toBe("0");
    expect(flat.cells[3]?.faces).toBeUndefined();
    expect(flat.viewBox).toMatch(/^0 0 1000 /);
    const towers = drawYear(days, "requests", 1, start);
    expect(towers.cells[3]?.flat.size).toBe("0");
    const top = (i: number) => Number(towers.cells[i]?.faces?.left.split(" ")[0]?.split(",")[1]);
    const bottom = (i: number) => Number(towers.cells[i]?.faces?.left.split(" ")[3]?.split(",")[1]);
    // the busiest day's top is higher above its own base than the half-busy day's
    const rise = (i: number) => bottom(i) - top(i);
    expect(rise(3)).toBeGreaterThan(rise(4));
    expect(towers.cells[5]?.faces?.left).toBe("");
  });
});

describe("the phone's year card", () => {
  it("shows the last 17 weeks as 119 squares on a 19 pitch, with their requests and the months that begin in them", () => {
    const start = Date.UTC(2025, 11, 7);
    const days = Array.from({ length: 364 }, (_, i) => ({ requests: i === 363 ? 7 : 1, spend: 0n, failed: i === 245 }));
    const card = drawPhoneYear(days, start);
    expect(card.cells).toHaveLength(119);
    expect(card.cells[0]).toMatchObject({ x: "2.0", y: "20.0", fill: "var(--bad)" });
    expect(card.cells[118]).toMatchObject({ x: "306.0", y: "134.0" });
    expect(card.requests).toBe(118 + 7);
    expect(card.months.every((month) => month.week > 0)).toBe(true);
    expect(card.months.map((month) => month.month)).toEqual([...new Set(card.months.map((month) => month.month))]);
  });
});

describe("the key near its limit", () => {
  const now = new Date("2026-11-30T00:00:00Z");
  const key = (over: Partial<Key>): Key =>
    ({
      id: "k",
      name: "production",
      spend_limit: { amount: "500000000000", currency: "USD" },
      limit_remaining: { amount: "70000000000", currency: "USD" },
      disabled: false,
      daily_spend: Array.from({ length: 7 }, (_, i) => ({
        date: `2026-11-${24 + i}`,
        amount: { amount: "10000000000", currency: "USD" },
      })),
      ...over,
    }) as Key;

  it("names the most used key past 80%, with the day it runs out at the last week's pace", () => {
    const alert = keyAlertOf(
      [key({ name: "quiet", limit_remaining: { amount: "300000000000", currency: "USD" } }), key({})],
      now,
    );
    expect(alert?.key.name).toBe("production");
    expect(alert?.percent).toBe(86);
    expect(alert?.runsOutOn?.toISOString()).toBe("2026-12-07T00:00:00.000Z");
  });

  it.each([
    ["a disabled key", { disabled: true }],
    ["a management key", { kind: "management" as const }],
    ["an expired key", { expires_at: "2026-11-01T00:00:00Z" }],
    ["a key with no limit", { spend_limit: undefined, limit_remaining: undefined }],
    ["a key under 80%", { limit_remaining: { amount: "200000000000", currency: "USD" } }],
  ])("does not name %s", (_name, over) => {
    expect(keyAlertOf([key(over)], now)).toBeUndefined();
  });

  it("counts the last seven calendar days, not the last seven rows, because a day without spend has no row", () => {
    // The only spend was ten days before: the rows are few, the week was quiet, and no date is promised.
    const december = new Date("2026-12-01T00:00:00Z");
    const old = [{ date: "2026-11-21", amount: { amount: "70000000000", currency: "USD" } }];
    expect(keyAlertOf([key({ daily_spend: old })], december)?.runsOutOn).toBeUndefined();
    // Spend inside the week counts over seven days wherever its rows fall in it.
    const week = [{ date: "2026-11-30", amount: { amount: "70000000000", currency: "USD" } }];
    expect(keyAlertOf([key({ daily_spend: week })], december)?.runsOutOn?.toISOString()).toBe(
      "2026-12-08T00:00:00.000Z",
    );
  });

  it("shows no date a Date cannot hold or a key cannot reach", () => {
    // Ten dollars left and seven smallest units spent in the week: a pace of one unit a day.
    const tiny = key({
      spend_limit: { amount: "100000000000", currency: "USD" },
      limit_remaining: { amount: "10000000000", currency: "USD" },
      daily_spend: [{ date: "2026-11-30", amount: { amount: "7", currency: "USD" } }],
    });
    const alert = keyAlertOf([tiny], now);
    expect(alert?.key.name).toBe("production");
    expect(alert?.runsOutOn).toBeUndefined();
  });

  it("promises no date when the limit starts over", () => {
    expect(keyAlertOf([key({ limit_reset: "monthly" })], now)?.runsOutOn).toBeUndefined();
  });
});
