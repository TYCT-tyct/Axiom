import { useTranslation } from "react-i18next";
import type { Price } from "./catalog";

// How the models pages write their figures, in the design's forms: 200K, $0.075, 12 亿 token, 0.8 秒, 99.95%, 2026 年 9 月
// 29 日. A figure the API did not give is「—」. Each form is a plain function of the language so it can be tested; the
// hook binds the page's language.
type Lang = "zh" | "en";
export const missing = "—";

const trim = (text: string) => text.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");

// 128000 → 128K, 1000000 → 1M, 1048576 → 1M.
export function contextText(n: number | undefined) {
  if (!n) return missing;
  if (n >= 1e6) return `${trim((n / 1e6).toFixed(1))}M`;
  return `${Math.round(n / 1000)}K`;
}

// The API's exact decimal, shown as the vendor writes it: whole dollars bare, cents to at least two places.
export function usdText(price: Price | undefined) {
  if (!price) return missing;
  const [whole = "0", fraction = ""] = price.text.split(".");
  const kept = fraction.replace(/0+$/, "");
  if (kept === "") return `$${whole}`;
  return `$${whole}.${kept.padEnd(2, "0")}`;
}

// A month's estimate: whole dollars, grouped, from $100; cents below.
export const monthText = (dollars: number) =>
  `$${dollars >= 100 ? Math.round(dollars).toLocaleString("en-US") : dollars.toFixed(2)}`;

// Two digits after the point under 10, one under 100, none above, grouped: the design's mdNum.
function shortNumber(value: number, lang: Lang) {
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en-US", { maximumFractionDigits: digits }).format(value);
}

const tokenSteps: Record<Lang, readonly [number, string][]> = {
  zh: [
    [1e12, " 万亿"],
    [1e8, " 亿"],
    [1e4, " 万"],
  ],
  en: [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ],
};

export function tokenText(n: number | undefined, lang: Lang) {
  if (n === undefined) return missing;
  const step = tokenSteps[lang].find(([size]) => n >= size);
  return step ? `${shortNumber(n / step[0], lang)}${step[1]}` : shortNumber(n, lang);
}

export function secondsText(ms: number | undefined, lang: Lang) {
  if (ms === undefined) return missing;
  const s = ms / 1000;
  const text = s >= 10 ? String(Math.round(s)) : s.toFixed(1);
  return lang === "zh" ? `${text} 秒` : `${text} s`;
}

export const pctText = (ratio: number | undefined, digits = 1) =>
  ratio === undefined || !Number.isFinite(ratio) ? missing : `${(ratio * 100).toFixed(digits)}%`;

export function changeText(ratio: number) {
  const pct = Math.round(ratio * 100);
  return `${pct > 0 ? "+" : ""}${pct}%`;
}

// A day (YYYY-MM-DD, a UTC day) in full or short.
export function dayText(day: string | undefined, lang: Lang, short = false) {
  if (!day) return missing;
  const [y, m, d] = day.split("-").map(Number);
  if (lang === "zh") return short ? `${m}/${d}` : `${y} 年 ${m} 月 ${d} 日`;
  const at = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  const options: Intl.DateTimeFormatOptions = short
    ? { month: "short", day: "numeric", timeZone: "UTC" }
    : { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" };
  return new Intl.DateTimeFormat("en-US", options).format(at);
}

export function useModelFormat() {
  const { t, i18n } = useTranslation();
  const lang: Lang = i18n.language.startsWith("zh") ? "zh" : "en";
  // A price per million tokens is bare; another unit is written after it, as the list's note says.
  const price = (value: Price | undefined, free = false) => {
    if (free) return t("modelList.free");
    if (!value) return missing;
    return value.unit === "mtok" ? usdText(value) : `${usdText(value)}/${t(`modelList.unit.${value.unit}`)}`;
  };
  return {
    lang,
    context: contextText,
    price,
    tokens: (n: number | undefined) => tokenText(n, lang),
    seconds: (ms: number | undefined) => secondsText(ms, lang),
    pct: pctText,
    day: (day: string | undefined, short?: boolean) => dayText(day, lang, short),
    number: (n: number) => shortNumber(n, lang),
  };
}

export type ModelFormat = ReturnType<typeof useModelFormat>;
