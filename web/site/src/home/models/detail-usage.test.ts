import { describe, expect, it } from "vitest";
import { usageSeries } from "./detail-usage";

const row = { day: "2026-12-01", line: "a", requests: 4, input: 50, cache_read: 20, cache_write: 30, output: 10 };
const total = (series: { values: number[] }[]) =>
  series.reduce((sum, one) => sum + one.values.reduce((a, b) => a + b, 0), 0);

describe("usageSeries", () => {
  it.each(["line", "kind"] as const)("counts every kind of token, cache writes included, by %s", (by) => {
    expect(total(usageSeries([row], ["2026-12-01"], by, "tokens"))).toBe(110);
  });

  it("splits by kind into input, cache read, cache write and output", () => {
    const series = usageSeries([row], ["2026-12-01"], "kind", "tokens");
    expect(series.map((one) => [one.key, one.values[0]])).toEqual([
      ["input", 50],
      ["cache_read", 20],
      ["cache_write", 30],
      ["output", 10],
    ]);
  });
});
