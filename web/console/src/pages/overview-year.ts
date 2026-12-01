import type { Schemas } from "@axiom/api";

// The one-year heatmap of the overview: 52 weeks of 7 days, a week a column, Sunday on top, the last column being the
// current week. The days are UTC days, as everywhere the rollups are read. The drawing's geometry is the board's own
// (AxApp.logic yrGeo and yrPaint) at a line 1000 wide, which the card scales to its width: flat squares, or, at mix 1,
// the same days as isometric towers as high as the day's share of the busiest.

type Statistics = Schemas["UsageStatistics"];

const DAY_MS = 86_400_000;
const YEAR_DAYS = 364;
const WIDTH = 1000;

export type YearDay = { requests: number; spend: bigint; failed: boolean };
export type YearMetric = "requests" | "spend";

// yearWindow is the 52 weeks ending with the current week: from the Sunday 51 weeks before this week's, to the end of
// the current UTC hour. It is at most 364 days, inside the 366 the rollups answer.
export function yearWindow(now = new Date()) {
  const midnight = Math.floor(now.getTime() / DAY_MS) * DAY_MS;
  const sunday = midnight - new Date(midnight).getUTCDay() * DAY_MS;
  const start = sunday - 51 * 7 * DAY_MS;
  const until = (Math.floor(now.getTime() / 3_600_000) + 1) * 3_600_000;
  return { start, since: new Date(start).toISOString(), until: new Date(until).toISOString() };
}

// yearDays puts the daily buckets in the grid, one slot per day of the window; a day after today, or without calls, is
// a day with none. Only the account's currency counts as spend.
export function yearDays(
  statistics: Statistics | undefined,
  currency: string | undefined,
  start: number,
): YearDay[] | undefined {
  if (!statistics || !currency) {
    return undefined;
  }
  const days: YearDay[] = Array.from({ length: YEAR_DAYS }, () => ({ requests: 0, spend: 0n, failed: false }));
  for (const bucket of statistics.buckets ?? []) {
    const day = days[Math.round((Date.parse(bucket.at ?? "") - start) / DAY_MS)];
    if (day && bucket.metrics) {
      addMetrics(day, bucket.metrics, currency);
    }
  }
  return days;
}

function addMetrics(day: YearDay, metrics: NonNullable<Statistics["buckets"]>[number]["metrics"], currency: string) {
  const requests = BigInt(metrics?.requests ?? "0");
  day.requests += Number(requests);
  day.failed ||= BigInt(metrics?.successes ?? "0") < requests;
  if (metrics?.spend?.currency === currency) {
    day.spend += BigInt(metrics.spend.amount ?? "0");
  }
}

export function yearTotals(days: YearDay[]) {
  return days.reduce((sum, day) => ({ requests: sum.requests + day.requests, spend: sum.spend + day.spend }), {
    requests: 0,
    spend: 0n,
  });
}

// share is each day's part of the busiest day, 0 for a day without any.
function shares(days: YearDay[], metric: YearMetric): number[] {
  const value = (day: YearDay) => (metric === "requests" ? BigInt(day.requests) : day.spend);
  const max = days.reduce((m, day) => (value(day) > m ? value(day) : m), 0n);
  return days.map((day) => (max === 0n || value(day) <= 0n ? 0 : Number((value(day) * 10_000n) / max) / 10_000));
}

const mix = (a: string, percent: number, b: string) => `color-mix(in srgb, ${a} ${percent}%, ${b})`;
const levels = [
  "var(--line)",
  mix("var(--accentSolid)", 30, "var(--cardBg)"),
  mix("var(--accentSolid)", 55, "var(--cardBg)"),
  mix("var(--accentSolid)", 80, "var(--cardBg)"),
  "var(--accentSolid)",
];

function geometry(mixed: number) {
  const lab = 24;
  const top = 20;
  const gap = 3;
  const cell = (WIDTH - lab) / 52;
  const flatHeight = top + 7 * cell;
  const tall = Math.max(240, Math.min(400, WIDTH * 0.38));
  const scale = Math.min((WIDTH - 40) / 59, (tall - 24) / 36.1);
  const ox = (WIDTH - 59 * scale) / 2 + 7 * scale;
  const oy = (tall - 36.1 * scale) / 2 + 6.6 * scale;
  return { lab, top, gap, cell, scale, ox, oy, height: flatHeight + (tall - flatHeight) * mixed };
}

type YearCell = {
  i: number;
  week: number;
  flat: { x: string; y: string; size: string };
  fill: string;
  faces: { left: string; right: string; top: string } | undefined;
  sides: { left: string; right: string };
};

export type YearDrawing = {
  viewBox: string;
  cells: YearCell[];
  months: { week: number; x: string; y: string; transform: string; month: number }[];
  weekdays: { day: number; y: string; opacity: string }[];
};

const fixed = (n: number) => n.toFixed(1);

type Frame = {
  g: ReturnType<typeof geometry>;
  mixed: number;
  lerp: (a: number, b: number) => number;
  point: (w: number, d: number, h: number) => string;
  edge: number;
};

function frameOf(mixed: number): Frame {
  const g = geometry(mixed);
  const lerp = (a: number, b: number) => a + (b - a) * mixed;
  return {
    g,
    mixed,
    lerp,
    point: (w, d, h) =>
      `${fixed(lerp(g.lab + w * g.cell, g.ox + (w - d) * g.scale))},${fixed(lerp(g.top + d * g.cell, g.oy + ((w + d) * g.scale) / 2) - h)}`,
    edge: lerp((g.cell - g.gap) / g.cell, 0.82),
  };
}

function fillOf(day: YearDay, share: number): string {
  if (day.failed && day.requests > 0) {
    return "var(--bad)";
  }
  return levels[share > 0 ? Math.min(4, 1 + Math.floor(share * 4)) : 0] as string;
}

// facesOf are the tower's three faces as polygon points; a tower lower than a third of a pixel has no sides.
function facesOf(f: Frame, w: number, d: number, h: number): YearCell["faces"] {
  const { point, edge } = f;
  const side = (w0: number, d0: number, w1: number, d1: number) =>
    h > 0.3 ? [point(w0, d0, h), point(w1, d1, h), point(w1, d1, 0), point(w0, d0, 0)].join(" ") : "";
  return {
    left: side(w, d + edge, w + edge, d + edge),
    right: side(w + edge, d, w + edge, d + edge),
    top: [point(w, d, h), point(w + edge, d, h), point(w + edge, d + edge, h), point(w, d + edge, h)].join(" "),
  };
}

function cellOf(f: Frame, day: YearDay, share: number, i: number): YearCell {
  const { g, mixed } = f;
  const w = Math.floor(i / 7);
  const d = i % 7;
  const fill = fillOf(day, share);
  const h = share > 0 ? Math.max(2, share * 6.6 * g.scale) * mixed : 0;
  return {
    i,
    week: w,
    flat: {
      x: fixed(g.lab + w * g.cell),
      y: fixed(g.top + d * g.cell),
      size: mixed === 0 ? fixed(g.cell - g.gap) : "0",
    },
    fill,
    faces: mixed === 0 ? undefined : facesOf(f, w, d, h),
    sides: { left: mix(fill, 80, "#000"), right: mix(fill, 62, "#000") },
  };
}

// monthLabels name a month at the first week that starts in it, after the first column.
function monthLabels(f: Frame, start: number): YearDrawing["months"] {
  const { g, lerp, mixed } = f;
  const months: YearDrawing["months"] = [];
  for (let w = 1; w < 52; w++) {
    const at = new Date(start + w * 7 * DAY_MS);
    if (at.getUTCMonth() === new Date(start + (w - 1) * 7 * DAY_MS).getUTCMonth()) {
      continue;
    }
    const x = lerp(g.lab + w * g.cell, g.ox + (w - 7.9) * g.scale);
    const y = lerp(13, g.oy + ((w + 7.9) * g.scale) / 2 + 10);
    months.push({
      week: w,
      x: fixed(x),
      y: fixed(y),
      transform: `rotate(${(26.57 * mixed).toFixed(2)} ${fixed(x)} ${fixed(y)})`,
      month: at.getUTCMonth() + 1,
    });
  }
  return months;
}

// drawYear lays the grid out for `mixed` between 0 (flat) and 1 (towers), so the page can tween the two. A day after
// today is drawn as a day without calls.
export function drawYear(days: YearDay[], metric: YearMetric, mixed: number, start: number): YearDrawing {
  const f = frameOf(mixed);
  const share = shares(days, metric);
  return {
    viewBox: `0 0 ${WIDTH} ${f.g.height.toFixed(1)}`,
    cells: days.map((day, i) => cellOf(f, day, share[i] ?? 0, i)),
    months: monthLabels(f, start),
    weekdays: [1, 3, 5].map((d) => ({
      day: d,
      y: fixed(f.g.top + d * f.g.cell + f.g.cell * 0.72),
      opacity: Math.max(0, 1 - mixed * 2).toFixed(2),
    })),
  };
}

const PHONE_WEEKS = 17;

export type PhoneYear = {
  cells: { i: number; x: string; y: string; fill: string }[];
  months: { week: number; x: string; month: number }[];
  requests: number;
};

// drawPhoneYear is the phone board's card: the last 17 weeks of the same grid as flat squares 16 wide on a 19 pitch,
// each day's shade against the busiest day of those weeks, and the requests they hold.
export function drawPhoneYear(days: YearDay[], start: number): PhoneYear {
  const first = (52 - PHONE_WEEKS) * 7;
  const shown = days.slice(first);
  const share = shares(shown, "requests");
  const monthAt = (w: number) => new Date(start + (first + w * 7) * DAY_MS).getUTCMonth();
  return {
    cells: shown.map((day, i) => ({
      i,
      x: fixed(2 + 19 * Math.floor(i / 7)),
      y: fixed(20 + 19 * (i % 7)),
      fill: fillOf(day, share[i] ?? 0),
    })),
    months: Array.from({ length: PHONE_WEEKS }, (_, w) => w)
      .filter((w) => w > 0 && monthAt(w) !== monthAt(w - 1))
      .map((w) => ({ week: w, x: fixed(2 + 19 * w), month: monthAt(w) + 1 })),
    requests: shown.reduce((sum, day) => sum + day.requests, 0),
  };
}
