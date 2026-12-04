import type { Schemas } from "@axiom/api";

// The price trend of a model's page: per day, the vendor's list price in force (listModelPriceChanges) and, for input,
// what calls actually paid once cache hits are counted (the day's cached share of input from getModelStats.cache, at
// the cache-read price in force). A day before the first known price, or without cache figures, has no point.

type Change = Schemas["ModelPriceChange"];
export type TrendKind = "input" | "output";

const headline = (pricing: Schemas["ModelPricing"], item: Schemas["ModelItem"]) => {
  const text = pricing.rates.find((rate) => rate.item === item && rate.headline)?.display_amount;
  return text === undefined ? undefined : Number(text);
};

function inForce(changes: readonly Change[], day: string) {
  const end = Date.parse(`${day}T23:59:59Z`);
  let found: Change | undefined;
  for (const change of changes) {
    if (Date.parse(change.at) <= end) found = change;
  }
  return found?.pricing?.currency === "USD" ? found.pricing : undefined;
}

export function priceTrend(
  changes: readonly Change[],
  cache: readonly Schemas["DailyCache"][],
  kind: TrendKind,
  days: readonly string[],
) {
  const hits = new Map(cache.map((row) => [row.day, row.input > 0 ? row.cache_read / row.input : undefined]));
  const list: (number | undefined)[] = [];
  const paid: (number | undefined)[] = [];
  const marks: { at: number; value: number; change: number }[] = [];
  days.forEach((day, at) => {
    const pricing = inForce(changes, day);
    const price = pricing ? headline(pricing, kind) : undefined;
    list.push(price);
    const hit = hits.get(day);
    const cached = pricing ? headline(pricing, "cache_read") : undefined;
    paid.push(
      kind === "input" && price !== undefined && hit !== undefined && cached !== undefined
        ? price * (1 - hit) + cached * hit
        : undefined,
    );
    const before = list[at - 1];
    if (at > 0 && before !== undefined && price !== undefined && before !== price && before > 0) {
      marks.push({ at, value: price, change: price / before - 1 });
    }
  });
  const known = paid.filter((value): value is number => value !== undefined);
  const hitsKnown = days.map((day) => hits.get(day)).filter((value): value is number => value !== undefined);
  const average = (values: readonly number[]) =>
    values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : undefined;
  return { list, paid, marks, paidAverage: average(known), hitAverage: average(hitsKnown) };
}

// The day the price last changed, among every change after the first known price.
export function lastChange(changes: readonly Change[]) {
  return changes.length > 1 ? changes[changes.length - 1]?.at.slice(0, 10) : undefined;
}

// What a month of the given daily use costs at the list prices: input partly from cache when a cache price exists, over
// 30 days, cache writes left out.
export function monthly(
  daily: { input: number; output: number; hit: number },
  price: { input: number; output: number; cacheRead?: number },
) {
  const hit = price.cacheRead === undefined ? 0 : Math.min(Math.max(daily.hit, 0), 100) / 100;
  const input = Math.max(daily.input, 0);
  const day =
    input * (1 - hit) * price.input + input * hit * (price.cacheRead ?? 0) + Math.max(daily.output, 0) * price.output;
  return day * 30;
}
