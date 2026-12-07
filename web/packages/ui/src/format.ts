import { useTranslation } from "react-i18next";
import { type Language, locales } from "./i18n";

// Money is an exact signed integer in billionths of one unit of a currency, as decimal text, because a JSON number would
// round it in the browser (docs/domains/billing.md「钱的表示」).
export type Money = { amount: string; currency: string };
const moneyDigits = 9;

// decimalOf writes the integer as the decimal it stands for, "1500000000" as "1.500000000", which Intl formats without
// going through a floating point number.
function decimalOf(amount: string) {
  const negative = amount.startsWith("-");
  const digits = (negative ? amount.slice(1) : amount).padStart(moneyDigits + 1, "0");
  return `${negative ? "-" : ""}${digits.slice(0, -moneyDigits)}.${digits.slice(-moneyDigits)}`;
}

// moneyInput writes an amount the way a person would type it back into a field: "1.5", not "1.500000000".
export function moneyInput(amount: string) {
  return decimalOf(amount).replace(/\.?0+$/, "");
}

// scaleAmount writes a chart's scale value, a floating point number of units, as an amount in billionths for money().
// toFixed spells the double's decimal digits, where multiplying by 1e9 would add noise below the unit. The scale is for
// drawing, never a balance; its values are finite and under 1e21, where toFixed turns to exponents.
export function scaleAmount(value: number) {
  return value
    .toFixed(moneyDigits)
    .replace(".", "")
    .replace(/^0+(?=\d)/, "");
}

// minorOf writes an amount in minor units as the decimal it means: "1030" in USD as "10.30", "1000" in JPY as "1000".
// It shifts digits in text, never through a floating point number.
function minorOf(amount: string, digits: number) {
  if (digits === 0) {
    return amount;
  }
  const negative = amount.startsWith("-");
  const value = (negative ? amount.slice(1) : amount).padStart(digits + 1, "0");
  return `${negative ? "-" : ""}${value.slice(0, -digits)}.${value.slice(-digits)}`;
}

// parseMoney reads what a person typed, such as "12.5", as an amount in the contract's unit; null when it is not a
// non-negative decimal with at most nine places that fits maxDigits, by default the contract's 19.
export function parseMoney(text: string, maxDigits = 19): string | null {
  const match = /^(\d+)(?:\.(\d{1,9}))?$/.exec(text.trim());
  if (!match) {
    return null;
  }
  const amount = `${match[1]}${(match[2] ?? "").padEnd(moneyDigits, "0")}`.replace(/^0+(?=\d)/, "");
  return amount.length <= maxDigits ? amount : null;
}

// A calendar month is a month, not an instant: both formats read it as UTC so the viewer's zone cannot move it to the
// previous or next day. The picker needs the month alone; a title needs the month and year.
function monthFormats(locale: string) {
  const months = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" });
  const labels = new Intl.DateTimeFormat(locale, { year: "numeric", month: "long", timeZone: "UTC" });
  return {
    monthName: (month: number) => months.format(new Date(Date.UTC(2000, month - 1, 1))),
    monthLabel: (month: string) => {
      const year = Number(month.slice(0, 4));
      const number = Number(month.slice(5, 7));
      return labels.format(new Date(Date.UTC(year, number - 1, 1)));
    },
  };
}

// dateTimes writes a moment as date and 24-hour clock time, with or without the seconds.
function dateTimes(locale: string, zone: { timeZone: string }, seconds: boolean) {
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: seconds ? "2-digit" : undefined,
    hourCycle: "h23",
    ...zone,
  });
}

// Numbers and times are always formatted for the page's language. A time shows in the viewer's time zone unless one is
// given, such as an account's setting, and says which zone it is in, so a time read off a screenshot is never ambiguous.
// The clock has 24 two-digit hours, so times line up in a column, and the zone comes last: Chinese would otherwise put
// it between the date and the time.
//
// Building the Intl formats costs over a millisecond on a fast core, and a page calls useFormat in every row and every
// time it shows: rebuilt per component, the 50 rows of the admin's calls list took 0.7 s to render after their data
// arrived, and over 5 s on a starved CI runner. So each language builds them once for the page's lifetime, the ones a
// zone decides once per zone, and each only when it is first used: the first Intl format a page builds also loads the
// engine's locale and zone data, about 100 ms of a phone's main thread at the budget's 4x CPU, which the console's shell
// paid in its first render for a balance it showed as a placeholder, before the page could paint (#747).
const built = new Map<string, ReturnType<typeof build>>();

export function formatters(language: Language, timeZone?: string) {
  const key = `${language} ${timeZone ?? ""}`;
  let format = built.get(key);
  if (!format) {
    format = build(language, timeZone);
    built.set(key, format);
  }
  return format;
}

// The viewer's zone can change while the page is open, when the system's does. Resolving it builds an Intl format,
// half the cost the cache above saves if every row did it, so one task resolves it once: a render of a whole list runs
// in one task, and the next task reads the zone afresh.
let viewer: string | undefined;
// The zone the viewer chose in the console's settings; unset follows the system. It decides how a time is shown and
// never which day a bucket of data belongs to: those formats name UTC themselves.
let chosenZone: string | undefined;

export function setViewerTimeZone(zone: string | undefined) {
  chosenZone = zone;
  viewer = undefined;
}

function viewerZone() {
  if (viewer === undefined) {
    viewer = chosenZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    queueMicrotask(() => {
      viewer = undefined;
    });
  }
  return viewer;
}

// once builds a value the first time it is asked for.
function once<T>(make: () => T): () => T {
  let value: T | undefined;
  return () => {
    value ??= make();
    return value;
  };
}

// shortMoments writes a moment as a list's older times are written, "11-23 13:41" or "Nov 23 13:41", the year first when it
// is not the current one in that zone. No zone name: a list's column is one zone, and the full moment is in its title.
function shortMoments(locale: string, zone: { timeZone: string }) {
  const chinese = locale.startsWith("zh");
  const parts = new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: chinese ? "2-digit" : "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    ...zone,
  });
  const fields = (value: Date) =>
    Object.fromEntries(parts.formatToParts(value).map(({ type, value }) => [type, value])) as Record<string, string>;
  return (value: Date, now: Date) => {
    const { year, month, day, hour, minute } = fields(value);
    const clock = `${hour}:${minute}`;
    const dated = chinese ? `${month}-${day}` : `${month} ${Number(day)}`;
    if (year === fields(now).year) return `${dated} ${clock}`;
    return chinese ? `${year}-${dated} ${clock}` : `${dated}, ${year} ${clock}`;
  };
}

// The formats a zone decides. A chart's axis and tooltip name a day or an hour, not a full moment, so they carry no zone
// name; a tooltip that needs one uses dateTimeMinute.
function zonedFormats(locale: string, timeZone: string) {
  const zone = { timeZone };
  const zones = new Intl.DateTimeFormat(locale, { timeZoneName: "short", ...zone });
  return {
    timeZone,
    days: new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", ...zone }),
    daysFull: new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric", ...zone }),
    hours: new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", ...zone }),
    times: dateTimes(locale, zone, true),
    // The same moment to the minute, for a list where seconds are noise; the page keeps the exact time in a title.
    minutes: dateTimes(locale, zone, false),
    // Built when a list first writes a short moment: most pages never do.
    shorts: once(() => shortMoments(locale, zone)),
    zoneName: (value: Date) => zones.formatToParts(value).find((part) => part.type === "timeZoneName")?.value,
  };
}

// The formats of amounts of money, each currency's built on its first amount.
function moneyFormats(locale: string) {
  const currencies = new Map<string, Intl.NumberFormat>();
  // A payment's minor unit is the currency's, not always two digits (JPY, KWD), and is resolved once per currency.
  const payDigits = new Map<string, number>();
  const payFormats = new Map<string, Intl.NumberFormat>();
  const roundedFormats = new Map<string, Intl.NumberFormat>();
  const averageFormats = new Map<string, Intl.NumberFormat>();
  return {
    // A price in the currency a payment method is paid in, in that currency's minor units (cents, fen, or none): the
    // payment contract's PayAmount, not the site's billionths. The fraction digits are the currency's own.
    pay: ({ amount, currency }: Money) => {
      let digits = payDigits.get(currency);
      if (digits === undefined) {
        digits =
          new Intl.NumberFormat(locale, { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
        payDigits.set(currency, digits);
      }
      let format = payFormats.get(currency);
      if (!format) {
        format = new Intl.NumberFormat(locale, {
          style: "currency",
          currency,
          minimumFractionDigits: digits,
          maximumFractionDigits: digits,
        });
        payFormats.set(currency, format);
      }
      return format.format(minorOf(amount, digits) as `${number}`);
    },
    // An amount of money exactly as the server holds it: never rounded, and at least the currency's two decimals.
    money: ({ amount, currency }: Money) => {
      let format = currencies.get(currency);
      if (!format) {
        format = new Intl.NumberFormat(locale, {
          style: "currency",
          currency,
          minimumFractionDigits: 2,
          maximumFractionDigits: moneyDigits,
        });
        currencies.set(currency, format);
      }
      return format.format(decimalOf(amount) as `${number}`);
    },
    // An amount for a figure that is read, not reconciled: rounded to two decimals, from the digits and not through a
    // floating point number. The exact amount is what `money` shows.
    rounded: ({ amount, currency }: Money) => {
      let format = roundedFormats.get(currency);
      if (!format) {
        format = new Intl.NumberFormat(locale, {
          style: "currency",
          currency,
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        });
        roundedFormats.set(currency, format);
      }
      return format.format(decimalOf(amount) as `${number}`);
    },
    // An average amount, such as the spend per call: cents, except that an amount under a tenth keeps two significant
    // digits, so an average of ¥0.00031 is not shown as ¥0.00 ("¥0.092", "¥0.00031", "¥241.48").
    average: ({ amount, currency }: Money) => {
      let format = averageFormats.get(currency);
      if (!format) {
        format = new Intl.NumberFormat(locale, {
          style: "currency",
          currency,
          minimumSignificantDigits: 2,
          maximumSignificantDigits: 2,
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
          roundingPriority: "morePrecision",
        });
        averageFormats.set(currency, format);
      }
      return format.format(decimalOf(amount) as `${number}`);
    },
  };
}

function build(language: Language, timeZone: string | undefined) {
  const locale = locales[language];
  const numbers = once(() => ({
    integers: new Intl.NumberFormat(locale),
    // A large count in the language's own units, "1.2亿" or "1.2B", for a figure whose digits would not fit.
    compacts: new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }),
    // An exact decimal in text, such as a ratio or a supplier's own balance: grouped for the language, every digit kept.
    decimals: new Intl.NumberFormat(locale, { maximumFractionDigits: 100 }),
    // A change is a signed share: "+12.5%", "-3%", and a bare "0%" when nothing moved.
    shares: new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" }),
  }));
  const months = once(() => monthFormats(locale));
  const zoned = new Map<string, ReturnType<typeof zonedFormats>>();
  // The formats of the zone a time shows in now: the one given, or the viewer's.
  const at = () => {
    const zone = timeZone ?? viewerZone();
    let formats = zoned.get(zone);
    if (!formats) {
      formats = zonedFormats(locale, zone);
      zoned.set(zone, formats);
    }
    return formats;
  };
  return {
    number: (value: number | bigint) => numbers().integers.format(value),
    compact: (value: number) => numbers().compacts.format(value),
    percent: (ratio: number) => numbers().shares.format(ratio),
    day: (value: Date) => at().days.format(value),
    dayFull: (value: Date) => at().daysFull.format(value),
    hour: (value: Date) => at().hours.format(value),
    decimal: (text: string) => numbers().decimals.format(text as `${number}`),
    ...moneyFormats(locale),
    dateTime: (value: Date) => {
      const formats = at();
      return `${formats.times.format(value)} ${formats.zoneName(value)}`;
    },
    dateTimeMinute: (value: Date) => {
      const formats = at();
      return `${formats.minutes.format(value)} ${formats.zoneName(value)}`;
    },
    // A moment as a list writes one that is not recent: "11-23 13:41", with the year when it is not this one.
    shortDateTime: (value: Date, now = new Date()) => at().shorts()(value, now),
    // The short name of the zone dateTime uses, for a sentence that says which zone the page's times are in.
    zone: () => {
      const formats = at();
      return formats.zoneName(new Date()) ?? formats.timeZone;
    },
    // The month's name alone for a picker's options, and "YYYY-MM" as a month and year for a title.
    monthName: (month: number) => months().monthName(month),
    monthLabel: (month: string) => months().monthLabel(month),
  };
}

export function useFormat(timeZone?: string) {
  const { i18n } = useTranslation("common");
  const language = i18n.language as Language;
  return formatters(language, timeZone);
}
