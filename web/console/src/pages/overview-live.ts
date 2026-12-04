import type { Schemas } from "@axiom/api";
import type { TFunction } from "i18next";

// The live status bar: what the account's own calls say about the last hour and day. The hour is the calls themselves
// (a rolling hour, newest first, one page at most), the day and the week are the hourly and daily rollups.

type Call = Schemas["Call"];
type Statistics = Schemas["UsageStatistics"];

const HOUR_MS = 3_600_000;
export const LIVE_CALLS = 200;
// A last hour with at least this many calls, of which more than a fifth failed, reads as abnormal: a single failure in a
// quiet hour is not an incident.
const ABNORMAL_MIN_CALLS = 5;
const ABNORMAL_SHARE = 0.2;

// liveWindows are the whole UTC hours the rollups take: the last 24 hours ending with the current one, and 7 days.
export function liveWindows(now = new Date()) {
  const until = (Math.floor(now.getTime() / HOUR_MS) + 1) * HOUR_MS;
  const iso = (ms: number) => new Date(ms).toISOString();
  return {
    day: { since: iso(until - 24 * HOUR_MS), until: iso(until), granularity: "hour" as const },
    week: { since: iso(until - 7 * 24 * HOUR_MS), until: iso(until), granularity: "day" as const },
    hourAgo: iso(now.getTime() - HOUR_MS),
  };
}

export type LiveHour = { at: number; requests: bigint };

// hourlyRequests puts the hour buckets in a fixed 24-slot line, oldest first; an hour without calls is a slot of zero.
export function hourlyRequests(statistics: Statistics | undefined, now = new Date()): LiveHour[] | undefined {
  if (!statistics) {
    return undefined;
  }
  const last = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
  const byHour = new Map<number, bigint>();
  for (const bucket of statistics.buckets ?? []) {
    const at = Date.parse(bucket.at ?? "");
    byHour.set(at, (byHour.get(at) ?? 0n) + BigInt(bucket.metrics?.requests ?? "0"));
  }
  return Array.from({ length: 24 }, (_, i) => {
    const at = last - (23 - i) * HOUR_MS;
    return { at, requests: byHour.get(at) ?? 0n };
  });
}

export type LiveBar = { key: string; cls: string; style: string };

// liveBars scales the hours to the busiest; an hour with calls is never drawn flatter than 4%, and the current hour is
// the board's "now" bar.
export function liveBars(hours: LiveHour[]): LiveBar[] {
  const max = hours.reduce((m, hour) => (hour.requests > m ? hour.requests : m), 0n);
  return hours.map((hour, i) => {
    const height = max === 0n ? 0 : Math.max(4, Number((hour.requests * 100n) / max));
    const cls = [i === hours.length - 1 ? "now" : "", hour.requests === 0n ? "z" : ""].filter(Boolean).join(" ");
    return { key: String(hour.at), cls, style: `height: ${height || 4}%;` };
  });
}

export type LastHour = { calls: number; failed: number; switched: number; more: boolean };

// lastHour counts the rolling hour's calls the way the log page names them: a failure has an error kind, and a call that
// took more than one attempt was moved to another route. A full page may be only part of the hour, which it says.
export function lastHour(calls: Call[], more: boolean): LastHour {
  return {
    calls: calls.length,
    failed: calls.filter((call) => call.error_kind).length,
    switched: calls.filter((call) => (call.attempt_count ?? 1) > 1).length,
    more,
  };
}

export function isAbnormal(hour: LastHour): boolean {
  return hour.calls >= ABNORMAL_MIN_CALLS && hour.failed / hour.calls > ABNORMAL_SHARE;
}

// axisLabels name the first bar's hour, the day's turn at midnight, and now, in the reader's own clock. The middle label
// stands under the first bar of today, which the page offsets with the share of the line it falls at.
export function axisLabels(hours: LiveHour[], t: TFunction, now = new Date()) {
  const first = new Date(hours[0]?.at ?? now.getTime());
  const sameDay = first.toDateString() === now.toDateString();
  const midnight = hours.findIndex((hour) => new Date(hour.at).getHours() === 0);
  return {
    first: t(sameDay ? "overview.axisToday" : "overview.axisYesterday", { hour: first.getHours() }),
    middle: t("overview.axisToday", { hour: 0 }),
    now: t("overview.axisNow"),
    // the share of the line the midnight bar starts at; -1 when the day's first hour is not among the 24
    midnightShare: midnight < 0 ? -1 : midnight / hours.length,
  };
}

// midStyle moves the board's middle label under the midnight bar. The board centres it with a margin of 22%; for a
// label of about a tenth of the line between two others, a left edge at share p takes a margin of 200p - 90 percent. The
// margin stops 14em short of the line's end, the room of the three labels, so that late in the line the row is not
// squeezed into one character per line.
export function midStyle(share: number): string {
  if (share < 0.45) {
    return "visibility: hidden;";
  }
  return `margin-left: min(${Math.max(0, Math.round(200 * share - 90))}%, calc(100% - 14em));`;
}
