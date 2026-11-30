import type { Schemas } from "@axiom/api";

// The strip above the overview for the key closest to its spend limit, from the keys the page already has: no query of
// its own. A key that cannot call (disabled, expired, a management key) or has no limit is not asked about.

type ApiKey = Schemas["Key"];

// A key that has used this much of its limit is named; the one with the most used is the one the strip names.
const NEAR_LIMIT = 0.8;
const BURN_DAYS = 7;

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

// The pace is the last 7 days' spend (today included, a day without a row spent nothing) over 7.
function dailyPace(key: ApiKey): bigint {
  const days = (key.daily_spend ?? []).slice(-BURN_DAYS);
  const total = days.reduce((sum, day) => sum + BigInt(day.amount.amount), 0n);
  return total / BigInt(BURN_DAYS);
}

export function keyAlertOf(keys: ApiKey[], now = new Date()): KeyAlert | undefined {
  let best: KeyAlert | undefined;
  for (const key of keys) {
    const { spend_limit: limit, limit_remaining: remaining } = key;
    const share = limit && remaining ? usedShare(limit, remaining) : undefined;
    if (!limit || !remaining || share === undefined || share < NEAR_LIMIT || !callable(key, now.getTime())) {
      continue;
    }
    if (best && share <= best.percent / 100) {
      continue;
    }
    const pace = dailyPace(key);
    // with a reset, the count starts over before a slow pace would use it up, so no date is promised
    const days = pace > 0n && !key.limit_reset ? Number(BigInt(remaining.amount) / pace) : undefined;
    best = {
      key,
      limit,
      remaining,
      percent: Math.min(100, Math.floor(share * 100)),
      runsOutOn: days === undefined ? undefined : new Date(now.getTime() + days * 86_400_000),
    };
  }
  return best;
}
