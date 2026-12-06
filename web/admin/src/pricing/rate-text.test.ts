import { describe, expect, it } from "vitest";
import { rateText, way } from "./rate-text";

describe("rateText", () => {
  it.each([
    { n: 36n, d: 5n, want: "7.2000" },
    { n: 72n, d: 10n, want: "7.2000" },
    { n: 781n, d: 100n, want: "7.8100" },
    { n: 1n, d: 1n, want: "1.0000" },
    { n: 7165n, d: 1000n, want: "7.1650" },
    { n: 1n, d: 32n, want: "0.03125" },
    { n: 71n, d: 10n * 10n ** 17n, want: "0.000000000000000071" },
    { n: 72n, d: 7n, want: "72 / 7" },
    { n: 10n, d: 72n, want: "5 / 36" },
  ])("writes $n / $d as $want", ({ n, d, want }) => {
    expect(rateText(n, d)).toBe(want);
  });
});

describe("way", () => {
  it("reads a pair the way one base buys at least one quote", () => {
    const kept = { base: "CNY", quote: "USD", numerator: "10", denominator: "72" };
    expect(way(kept)).toEqual({ from: "USD", to: "CNY", numerator: 72n, denominator: 10n });
    expect(way({ ...kept, numerator: "72", denominator: "10" })).toEqual({
      from: "CNY",
      to: "USD",
      numerator: 72n,
      denominator: 10n,
    });
  });
});
