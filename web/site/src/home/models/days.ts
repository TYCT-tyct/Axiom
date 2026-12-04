import type { Schemas } from "@axiom/api";

// Days counted back from the statistics' last whole UTC day (`through`), oldest first: the cells of an availability
// strip and the slots of a daily chart, each with whatever rows the answer had for it.
export function daysBack(through: string, n: number): string[] {
  const end = Date.parse(`${through}T00:00:00Z`);
  return Array.from({ length: n }, (_, k) => new Date(end - (n - 1 - k) * 86_400_000).toISOString().slice(0, 10));
}

type Daily = Schemas["DailyAvailability"];

// One cell per day for a line, or for every call through Axiom when `line` is undefined: the day's share of calls that
// succeeded, and whether any failed; a day without counted calls is undefined.
export function strip(rows: readonly Daily[], days: readonly string[], line?: string) {
  const mine = new Map(rows.filter((row) => row.line === line).map((row) => [row.day, row]));
  return days.map((day) => {
    const row = mine.get(day);
    if (!row || row.counted === 0) return undefined;
    return { day, ratio: (row.counted - row.failed) / row.counted, failed: row.failed };
  });
}

export type Cell = ReturnType<typeof strip>[number];

// The share of every counted call over the cells that had some, the strip's headline figure.
export function stripRatio(rows: readonly Daily[], days: readonly string[], line?: string) {
  const wanted = new Set(days);
  let counted = 0;
  let failed = 0;
  for (const row of rows) {
    if (row.line !== line || !wanted.has(row.day)) continue;
    counted += row.counted;
    failed += row.failed;
  }
  return counted > 0 ? (counted - failed) / counted : undefined;
}
