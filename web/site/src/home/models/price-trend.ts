import type { Schemas } from "@axiom/api";

// The price trend of a model's page: per day, the vendor's list price in force (listModelPriceChanges). A day before the
// first known price has no point. What calls actually paid is not drawn: the list is in US dollars and the payments are
// in the site's currency, and how the two compare is undecided, so the page says 待定 instead of a stand-in.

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

export function priceTrend(changes: readonly Change[], kind: TrendKind, days: readonly string[]) {
  const list: (number | undefined)[] = [];
  const marks: { at: number; value: number; change: number }[] = [];
  days.forEach((day, at) => {
    const pricing = inForce(changes, day);
    const price = pricing ? headline(pricing, kind) : undefined;
    list.push(price);
    const before = list[at - 1];
    if (at > 0 && before !== undefined && price !== undefined && before !== price && before > 0) {
      marks.push({ at, value: price, change: price / before - 1 });
    }
  });
  return { list, marks };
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
