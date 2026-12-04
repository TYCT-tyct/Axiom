import { describe, expect, it } from "vitest";
import { availabilityFloor, linePath, niceStep, scaleOf, slotAt, stack } from "./chart-scale";
import { contextText, dayText, secondsText, tokenText, usdText } from "./format";

const price = (text: string) => ({ text, value: Number(text), unit: "mtok" as const });

describe("figures", () => {
  it.each([
    [undefined, "—"],
    [128_000, "128K"],
    [200_000, "200K"],
    [1_000_000, "1M"],
    [1_048_576, "1M"],
    [2_000_000, "2M"],
  ])("writes a context of %s as %s", (n, want) => expect(contextText(n)).toBe(want));

  it.each([
    ["3", "$3"],
    ["15.000000", "$15"],
    ["1.5", "$1.50"],
    ["0.075000", "$0.075"],
    ["0.04", "$0.04"],
  ])("writes the decimal %s as %s", (text, want) => expect(usdText(price(text))).toBe(want));

  it.each([
    [1_200_000_000, "zh", "12 亿"],
    [123_400_000_000, "zh", "1,234 亿"],
    [35_000, "zh", "3.5 万"],
    [2.5e12, "zh", "2.5 万亿"],
    [1_200_000_000, "en", "1.2B"],
    [999, "en", "999"],
    [undefined, "en", "—"],
  ] as const)("writes %s tokens in %s as %s", (n, lang, want) => expect(tokenText(n, lang)).toBe(want));

  it.each([
    [820, "zh", "0.8 秒"],
    [12_400, "zh", "12 秒"],
    [820, "en", "0.8 s"],
  ] as const)("writes %s ms in %s as %s", (ms, lang, want) => expect(secondsText(ms, lang)).toBe(want));

  it("writes a day in either language", () => {
    expect(dayText("2026-09-29", "zh")).toBe("2026 年 9 月 29 日");
    expect(dayText("2026-09-29", "zh", true)).toBe("9/29");
    expect(dayText("2026-09-29", "en")).toBe("Sep 29, 2026");
  });
});

describe("chart scale", () => {
  it.each([
    [0.7, 1],
    [1.5, 2],
    [2.2, 2.5],
    [3, 5],
    [7, 10],
    [140, 200],
    [0, 1],
  ])("rounds a step of %s up to %s", (raw, want) => expect(niceStep(raw)).toBeCloseTo(want));

  it("puts the top over the largest value on round ticks", () => {
    expect(scaleOf(100)).toEqual({ top: 150, ticks: [50, 100, 150] });
    expect(scaleOf(80)).toEqual({ top: 100, ticks: [25, 50, 75, 100] });
    expect(scaleOf(0)).toEqual({ top: 1, ticks: [1] });
    const scale = scaleOf(0.37);
    expect(scale.top).toBeGreaterThanOrEqual(0.37);
    expect(scale.ticks.length).toBeGreaterThanOrEqual(2);
  });

  it("stacks series with missing values as 0", () => {
    expect(
      stack([
        [1, 2],
        [3, undefined],
        [1, 1],
      ]),
    ).toEqual([
      [1, 2],
      [4, 2],
      [5, 3],
    ]);
  });

  it("lifts the pen over a gap and draws a lone point as a dot", () => {
    expect(linePath([100, undefined, 50], 100)).toBe("M0.0 0.0h0M1000.0 100.0h0");
    expect(linePath([0, 100], 100)).toBe("M0.0 200.0L1000.0 0.0");
  });

  it("reads the slot under the pointer and the floor of the availability axis", () => {
    expect(slotAt(0.49, 3)).toBe(1);
    expect(slotAt(2, 3)).toBe(2);
    expect(availabilityFloor([0.9995, 0.981])).toBe(98);
    expect(availabilityFloor([1])).toBe(99);
  });
});
