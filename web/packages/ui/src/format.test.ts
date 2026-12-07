import { createInstance } from "i18next";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { describe, expect, it, vi } from "vitest";
import { formatters, moneyInput, parseMoney, scaleAmount, setViewerTimeZone, useFormat } from "./format";

describe("money", () => {
  // Amounts are billionths of a unit; none may pass through a floating point number. `exact` never rounds.
  it.each([
    { zh: "$1.50", en: "$1.50", amount: "1500000000" },
    { zh: "$0.00", en: "$0.00", amount: "0" },
    { zh: "$0.000000001", en: "$0.000000001", amount: "1" },
    { zh: "$0.000031", en: "$0.000031", amount: "31000" },
    { zh: "-$2.25", en: "-$2.25", amount: "-2250000000" },
    { zh: "$9,223,372,036.854775807", en: "$9,223,372,036.854775807", amount: "9223372036854775807" },
    { zh: "$10,000,000,000.00", en: "$10,000,000,000.00", amount: "10000000000000000000" },
  ])("writes $amount exactly in both languages", ({ zh, en, amount }) => {
    const money = { amount, currency: "USD" };
    expect(formatters("zh").exact(money)).toBe(zh);
    expect(formatters("en").exact(money)).toBe(en);
  });

  // A page shows cents from the digits, never rounding at the 9th place, and keeps two significant digits below a tenth
  // so a cheap call's cost does not read $0.00.
  it.each([
    { amount: "12345678901234", want: "$12,345.68" },
    { amount: "1005000000", want: "$1.01" },
    { amount: "0", want: "$0.00" },
    { amount: "-2250000000", want: "-$2.25" },
    { amount: "91974865", want: "$0.092" },
    { amount: "312000", want: "$0.00031" },
    { amount: "31000", want: "$0.000031" },
    { amount: "241483913038", want: "$241.48" },
    { amount: "500000000", want: "$0.50" },
  ])("shows $amount as $want in both languages", ({ amount, want }) => {
    const money = { amount, currency: "USD" };
    expect(formatters("zh").money(money)).toBe(want);
    expect(formatters("en").money(money)).toBe(want);
  });

  // The narrow symbol is the board's: ¥ for yuan in English, where the language's own reads CN¥.
  it.each(["zh", "en"] as const)("writes yuan as ¥ in %s", (language) => {
    const money = { amount: "8034285714", currency: "CNY" };
    expect(formatters(language).money(money)).toBe("¥8.03");
    expect(formatters(language).exact(money)).toBe("¥8.034285714");
    expect(formatters(language).pay({ amount: "1030", currency: "CNY" })).toBe("¥10.30");
  });
});

describe("compact counts", () => {
  it.each([
    { value: 345_600_000, zh: "3.5亿", en: "345.6M" },
    { value: 12_000, zh: "1.2万", en: "12K" },
    { value: 950, zh: "950", en: "950" },
  ])("writes $value in the language's own units", ({ value, zh, en }) => {
    expect(formatters("zh").compact(value)).toBe(zh);
    expect(formatters("en").compact(value)).toBe(en);
  });
});

describe("decimal", () => {
  // Decimal text from the API is shown grouped for the language, without rounding a digit.
  it.each([
    { text: "1520.5", want: "1,520.5" },
    { text: "0.0000142", want: "0.0000142" },
    { text: "-3", want: "-3" },
    { text: "999999999999999999.999999999999999", want: "999,999,999,999,999,999.999999999999999" },
  ])("formats $text exactly", ({ text, want }) => {
    expect(formatters("zh").decimal(text)).toBe(want);
    expect(formatters("en").decimal(text)).toBe(want);
  });
});

describe("parseMoney", () => {
  it.each([
    { text: "12.5", want: "12500000000" },
    { text: " 0.000000001 ", want: "1" },
    { text: "007", want: "7000000000" },
    { text: "0", want: "0" },
    { text: "9223372036.854775807", want: "9223372036854775807" },
    { text: "10000000000.000000000", want: null },
    { text: "1.0000000001", want: null },
    { text: "-1", want: null },
    { text: "1,5", want: null },
    { text: "1e3", want: null },
    { text: "", want: null },
  ])("reads $text as $want", ({ text, want }) => {
    expect(parseMoney(text)).toBe(want);
  });
});

describe("moneyInput", () => {
  // What a field is filled with must read back as the same amount.
  it.each(["0", "1", "1500000000", "100000000000", "9223372036854775807", "123456789"])("round-trips %s", (amount) => {
    expect(parseMoney(moneyInput(amount))).toBe(amount);
  });
});

describe("pay", () => {
  // A payment amount is in the currency's minor units, so the point moves by that currency's own digits.
  it.each([
    { currency: "USD", amount: "1030", en: "$10.30" },
    { currency: "USD", amount: "1", en: "$0.01" },
    { currency: "JPY", amount: "1000", en: "¥1,000" },
    { currency: "KWD", amount: "1500", en: "KWD\u00a01.500" },
  ])("formats $amount $currency as $en", ({ currency, amount, en }) => {
    expect(formatters("en").pay({ amount, currency })).toBe(en);
  });
  it("formats in the page's language", () => {
    expect(formatters("zh").pay({ amount: "1030", currency: "USD" })).toBe("$10.30");
  });
});

describe("dateTimeMinute", () => {
  // A list shows a moment to the minute with its zone; the exact time stays in a title.
  it("drops the seconds and keeps the zone", () => {
    const at = new Date("2026-11-06T03:14:59Z");
    expect(formatters("en", "UTC").dateTimeMinute(at)).toBe("Nov 6, 2026, 03:14 UTC");
    expect(formatters("zh", "Asia/Shanghai").dateTimeMinute(at)).toBe("2026年11月6日 11:14 GMT+8");
  });
});

describe("shortDateTime", () => {
  // A list writes an older moment as month-day and clock, in the viewer's zone, with the year only when it is not this one.
  it.each([
    ["zh", "2026-12-06T08:00:00Z", "11-23 13:41"],
    ["zh", "2027-01-02T08:00:00Z", "2026-11-23 13:41"],
    ["en", "2026-12-06T08:00:00Z", "Nov 23 13:41"],
    ["en", "2027-01-02T08:00:00Z", "Nov 23, 2026 13:41"],
  ] as const)("%s, now %s: %s", (language, now, expected) => {
    const at = new Date("2026-11-23T05:41:59Z");
    expect(formatters(language, "Asia/Shanghai").shortDateTime(at, new Date(now))).toBe(expected);
  });
});

describe("the viewer's chosen zone", () => {
  // A time shows in the zone the viewer chose, an explicit zone (a UTC day bucket) is not moved by it, and clearing the
  // choice goes back to the system's.
  it("moves times that name no zone, not those that do", () => {
    const at = new Date("2026-11-06T03:14:59Z");
    try {
      setViewerTimeZone("Asia/Tokyo");
      expect(formatters("en").dateTimeMinute(at)).toBe("Nov 6, 2026, 12:14 GMT+9");
      expect(formatters("en", "UTC").dateTimeMinute(at)).toBe("Nov 6, 2026, 03:14 UTC");
    } finally {
      setViewerTimeZone(undefined);
    }
    expect(formatters("en").zone()).toBe(formatters("en", Intl.DateTimeFormat().resolvedOptions().timeZone).zone());
  });
});

// Building the Intl formats per component made the admin's 50-row calls list take seconds to render on a starved CI
// runner after its data arrived: a page's rows and times must share one set per language and zone.
it("builds the formats once, however many rows use them", () => {
  const i18n = createInstance();
  i18n.init({ lng: "en", defaultNS: "common", initAsync: false, resources: { en: { common: {} } } });
  const Row = () => useFormat().dateTime(new Date("2026-10-14T12:30:00Z"));
  const rows = Array.from({ length: 50 }, (_, index) => createElement(Row, { key: index }));
  const built = vi.spyOn(Intl, "DateTimeFormat");
  try {
    renderToStaticMarkup(createElement(I18nextProvider, { i18n }, rows));
    expect(built.mock.calls.length).toBeLessThan(rows.length);
  } finally {
    built.mockRestore();
  }
});

// The first Intl format a page builds also loads the engine's locale and zone data, about 100 ms of a phone's main thread
// at 4x CPU: a render that writes nothing, such as the shell's before the balance arrives, must not pay it (#747).
it("builds no format until one is used", () => {
  const dates = vi.spyOn(Intl, "DateTimeFormat");
  const numbers = vi.spyOn(Intl, "NumberFormat");
  try {
    const format = formatters("en", "Asia/Kolkata");
    expect(dates).not.toHaveBeenCalled();
    expect(numbers).not.toHaveBeenCalled();
    expect(format.money({ amount: "1500000000", currency: "USD" })).toBe("$1.50");
    expect(dates).not.toHaveBeenCalled();
  } finally {
    dates.mockRestore();
    numbers.mockRestore();
  }
});

// The cache must not keep the viewer in the zone the page opened in: after the system's zone changes, a time shows in
// the new one, even between zones that print the same offset and name today but keep different summer times.
it("follows the viewer's zone when the system's changes", async () => {
  const instant = new Date("2026-10-14T12:30:00Z");
  try {
    vi.stubEnv("TZ", "America/Phoenix");
    expect(formatters("en").dateTime(instant)).toBe("Oct 14, 2026, 05:30:00 MST");
    await Promise.resolve(); // the change arrives in a later task than the render
    vi.stubEnv("TZ", "America/Denver");
    expect(formatters("en").dateTime(instant)).toBe("Oct 14, 2026, 06:30:00 MDT");
  } finally {
    vi.unstubAllEnvs();
  }
});

describe("chart formats", () => {
  // 2026-11-09 20:00 UTC is the 10th in Shanghai: the zone decides the date and the hour, the language the words.
  const moment = new Date(Date.UTC(2026, 10, 9, 20));
  it.each([
    { language: "zh" as const, zone: "Asia/Shanghai", day: "11月10日", full: "2026年11月10日", hour: "04:00" },
    { language: "en" as const, zone: "America/New_York", day: "Nov 9", full: "Nov 9, 2026", hour: "15:00" },
  ])("names a $language moment in $zone", ({ language, zone, day, full, hour }) => {
    const format = formatters(language, zone);
    expect(format.day(moment)).toBe(day);
    expect(format.dayFull(moment)).toBe(full);
    expect(format.hour(moment)).toBe(hour);
  });

  it.each([
    { ratio: 0.125, zh: "+12.5%", en: "+12.5%" },
    { ratio: -0.032, zh: "-3.2%", en: "-3.2%" },
    { ratio: 0, zh: "0%", en: "0%" },
  ])("writes a change of $ratio as a signed share", ({ ratio, zh, en }) => {
    expect(formatters("zh").percent(ratio)).toBe(zh);
    expect(formatters("en").percent(ratio)).toBe(en);
  });

  it.each([
    { value: 20, want: "20000000000" },
    { value: 0.0005, want: "500000" },
    { value: 0.1 + 0.2, want: "300000000" },
    { value: 1e16, want: "10000000000000000000000000" },
  ])("writes the scale value $value as an amount in billionths", ({ value, want }) => {
    expect(scaleAmount(value)).toBe(want);
  });
});
