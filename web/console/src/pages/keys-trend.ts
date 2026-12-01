import type { Schemas } from "@axiom/api";

type Key = Schemas["Key"];
type Bucket = Schemas["UsageBucket"];

// What a key's detail says about its spending, from data the console already has: the usage statistics of the key for
// the month's sparkline, and the key's own last 14 settled days (`daily_spend`) and what is left of its limit for the
// burn rate.

export const trendDays = 30;
const hour = 3_600_000;
const day = 24 * hour;
const recentDays = 7;

// The statistics window of the sparkline: the 30 days that end with the latest closed UTC hour, whole hours as the
// statistics ask.
export function monthWindow(now: number) {
  const until = Math.floor(now / hour) * hour;
  return { since: new Date(until - trendDays * day).toISOString(), until: new Date(until).toISOString() };
}

// The key's spend on each of the 30 UTC days up to and including today, oldest first. A day without a bucket is a day
// without spending. Currencies are never added together: only the first the statistics name is drawn.
export function dailySeries(buckets: readonly Bucket[] | undefined, now: number) {
  const currency = buckets?.find((bucket) => bucket.metrics?.spend?.currency)?.metrics?.spend?.currency;
  const today = Math.floor(now / day) * day;
  const values = Array<number>(trendDays).fill(0);
  for (const bucket of buckets ?? []) {
    const spend = bucket.metrics?.spend;
    if (!bucket.at || !spend?.amount || spend.currency !== currency) {
      continue;
    }
    const index = Math.round((today - Math.floor(Date.parse(bucket.at) / day) * day) / day);
    if (index >= 0 && index < trendDays) {
      values[trendDays - 1 - index] = (values[trendDays - 1 - index] ?? 0) + Number(spend.amount);
    }
  }
  return { values, currency, total: values.reduce((sum, value) => sum + value, 0) };
}

// When a limit's count starts again after now, in UTC, as the contract's limit_reset says; a limit that never resets has
// none.
function nextReset(reset: Key["limit_reset"], now: number) {
  const date = new Date(now);
  if (reset === "weekly") {
    const sinceMonday = (date.getUTCDay() + 6) % 7;
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - sinceMonday + 7);
  }
  if (reset === "monthly") {
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
  }
  return undefined;
}

// What the key spent a day on average over the last seven UTC days up to today, from its settled daily spend.
function recentPace(key: Key, now: number) {
  const today = Math.floor(now / day) * day;
  let spent = 0;
  for (const { date, amount } of key.daily_spend ?? []) {
    const age = (today - Date.parse(date)) / day;
    if (age >= 0 && age < recentDays) {
      spent += Number(amount.amount);
    }
  }
  return spent / recentDays;
}

// How many days the rest of a key's limit lasts at its recent pace: what is left of the limit over the average of the
// last seven UTC days up to today. None when there is nothing to say: no limit, no spending lately, a limit already
// used up (the bar says so), a limit that resets daily (it is never used up for good), or one that resets before the
// pace would use it up.
export function daysLeft(key: Key, now: number): number | undefined {
  if (!key.spend_limit || !key.limit_remaining || key.limit_reset === "daily" || key.kind === "management") {
    return undefined;
  }
  const left = Number(key.limit_remaining.amount);
  const pace = recentPace(key, now);
  if (left <= 0 || pace <= 0) {
    return undefined;
  }
  const days = left / pace;
  const reset = nextReset(key.limit_reset, now);
  return reset !== undefined && now + days * day >= reset ? undefined : days;
}
