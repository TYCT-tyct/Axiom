import type { Schemas } from "@axiom/api";

// The strip above the overview for the key closest to its spend limit, from the keys the page already has: no query of
// its own. A key that cannot call (disabled, expired, a management key) or has no limit is not asked about.

type ApiKey = Schemas["Key"];

// A key that has used this much of its limit is named; the one with the most used is the one the strip names.
const NEAR_LIMIT = 0.8;
const BURN_DAYS = 7;
// A runway longer than this is no forecast: it would only name a date no key outlives, or, at a pace of a few units a
// day, one a Date cannot hold.
const MAX_RUNWAY_DAYS = 3650;
const DAY_MS = 86_400_000;

export type KeyAlert = {
  key: ApiKey;
  limit: Schemas["Money"];
  remaining: Schemas["Money"];
  percent: number;
  // the day the limit runs out at the last days' pace; absent when the limit starts over first, or nothing was spent
  runsOutOn: Date | undefined;
};

const usedShare = (limit: Schemas["Money"], remaining: Schemas["Money"]): number | undefined => {
  const total = BigInt(limit.amount);
  return total <= 0n ? undefined : Number(((total - BigInt(remaining.amount)) * 10_000n) / total) / 10_000;
};

const callable = (key: ApiKey, now: number) =>
  key.kind !== "management" && !key.disabled && !(key.expires_at && Date.parse(key.expires_at) <= now);

// The pace is the spend of the last 7 UTC calendar days, today included, over 7. The API leaves out a day that spent
// nothing, so the days are counted by date, not by rows: the last seven rows may reach back weeks.
function dailyPace(key: ApiKey, now: Date): bigint {
  const first = new Date(now.getTime() - (BURN_DAYS - 1) * DAY_MS).toISOString().slice(0, 10);
  const last = now.toISOString().slice(0, 10);
  const total = (key.daily_spend ?? [])
    .filter((day) => day.date >= first && day.date <= last)
    .reduce((sum, day) => sum + BigInt(day.amount.amount), 0n);
  return total / BigInt(BURN_DAYS);
}

// alertOf is what a key says when it is callable and has used the share of its limit that is named.
function alertOf(key: ApiKey, now: Date): { alert: KeyAlert; share: number } | undefined {
  const { spend_limit: limit, limit_remaining: remaining } = key;
  const share = limit && remaining ? usedShare(limit, remaining) : undefined;
  if (!limit || !remaining || share === undefined || share < NEAR_LIMIT || !callable(key, now.getTime())) {
    return undefined;
  }
  const pace = dailyPace(key, now);
  // with a reset, the count starts over before a slow pace would use it up, so no date is promised
  const days = pace > 0n && !key.limit_reset ? Number(BigInt(remaining.amount) / pace) : undefined;
  const percent = Math.min(100, Math.floor(share * 100));
  const runsOutOn = days !== undefined && days <= MAX_RUNWAY_DAYS ? new Date(now.getTime() + days * DAY_MS) : undefined;
  return { alert: { key, limit, remaining, percent, runsOutOn }, share };
}

export function keyAlertOf(keys: ApiKey[], now = new Date()): KeyAlert | undefined {
  let best: KeyAlert | undefined;
  for (const key of keys) {
    const found = alertOf(key, now);
    if (found && (!best || found.share > best.percent / 100)) {
      best = found.alert;
    }
  }
  return best;
}
