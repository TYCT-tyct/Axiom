import type { useFormat } from "@axiom/ui";
import { monthForecast } from "./month-forecast";
import { DAY_MS, type GroupAggregate } from "./usage-model";

// The month-end forecast of the usage page: the sum the board's chart heading states, for "this month" read by day. The
// formula and its edges are monthForecast's; the days come from the page's own groups, in the page's currency.

type Params = {
  resolved: { preset: string };
  granularity: string;
  todayDay: number;
  currGroups: readonly GroupAggregate[];
  currency: string;
  format: Pick<ReturnType<typeof useFormat>, "rounded">;
};

export function usageForecast(p: Params): string | undefined {
  if (p.resolved.preset !== "month" || p.granularity !== "day") {
    return undefined;
  }
  const today = new Date(p.todayDay * DAY_MS);
  const daily = new Map<number, bigint>();
  for (const group of p.currGroups) {
    for (const [slotMs, totals] of group.bySlot) {
      const day = new Date(slotMs).getUTCDate();
      daily.set(day, (daily.get(day) ?? 0n) + totals.spendNano);
    }
  }
  const days = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)).getUTCDate();
  const forecast = monthForecast(daily, today.getUTCDate(), days);
  return forecast && p.format.rounded({ amount: forecast.projected.toString(), currency: p.currency });
}
