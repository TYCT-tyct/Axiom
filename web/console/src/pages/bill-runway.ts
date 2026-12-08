import type { Props as BillProps } from "@axiom/boards/AxApp/regions/Bill";
import { useFormat } from "@axiom/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { browserTimeZone, type Money, statementDailyQuery } from "./bill-data";
import "../locales/lazy/statement";

const DAY_MS = 86_400_000;
const SPEND_DAYS = 7;

// Treat local calendar days as UTC dates from here on so daylight saving never changes the length of the window.
export function useRunwaySpend(balance: Money | undefined) {
  const query = useInfiniteQuery({ ...statementDailyQuery(browserTimeZone()), enabled: balance !== undefined });
  const now = new Date(Date.now());
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const day = (at: number) => new Date(at).toISOString().slice(0, 10);
  const since = day(today - SPEND_DAYS * DAY_MS);
  const until = day(today);
  let total = 0n;
  for (const row of query.data?.pages[0]?.data ?? []) {
    if (row.day >= since && row.day < until && row.spent.currency === balance?.currency) {
      total += BigInt(row.spent.amount);
    }
  }
  return total > 0n && balance ? { today, total, currency: balance.currency } : undefined;
}

export function projectRunway(balance: Money | null, spend: ReturnType<typeof useRunwaySpend>) {
  if (!spend || !balance) return undefined;
  const amount = BigInt(balance.amount);
  // Keep the fractional day for bar positions and floor the calendar estimate.
  const days = Number((1_000n * BigInt(SPEND_DAYS) * (amount > 0n ? amount : 0n)) / spend.total) / 1_000;
  const date = new Date(spend.today + Math.floor(days) * DAY_MS);
  if (!Number.isFinite(date.getTime())) return undefined;
  return { date, days };
}

export function runwayDate(date: Date, today: number, format: ReturnType<typeof useFormat>) {
  return date.getUTCFullYear() === new Date(today).getUTCFullYear() ? format.day(date) : format.dayFull(date);
}

export function useBalanceRunway(balance: Money) {
  const { t } = useTranslation();
  const format = useFormat("UTC");
  const spend = useRunwaySpend(balance);
  const runway = projectRunway(balance, spend);
  if (!runway || !spend) return undefined;
  const today = new Date(spend.today);
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth();
  const nextMonth = (offset: number) => (Date.UTC(year, month + offset, 1) - spend.today) / DAY_MS;
  const horizon = Math.max(42, nextMonth(2) / 0.9, runway.days / 0.9);
  const percent = (days: number) => (100 * days) / horizon;
  const end = percent(runway.days);
  const labelAt = Math.min(83, Math.max(end, 25));
  const labelStyle = (tick: number, previous: number) => {
    const left = percent(tick);
    return left - previous < 17 || Math.abs(left - labelAt) < 17 ? "display: none" : `left: ${left}%`;
  };
  const date = runwayDate(runway.date, spend.today, format);
  const daily = (spend.total + BigInt(Math.floor(SPEND_DAYS / 2))) / BigInt(SPEND_DAYS);
  const amount = format.average({ amount: daily.toString(), currency: spend.currency });
  const text = {
    runwayLine0: t("statement.bill.runway.lead", { amount }),
    runwayLine1: t("statement.bill.runway.end"),
    runwayDate: date,
    runwayLabels0: t("statement.bill.runway.today"),
    runwayLabels1: format.monthName(((month + 1) % 12) + 1),
    runwayLabels2: format.monthName(((month + 2) % 12) + 1),
    runwayLabels3: date,
    runwayFill: `width: ${end}%`,
    runwayTicks0: `left: ${percent(nextMonth(1))}%`,
    runwayTicks1: `left: ${percent(nextMonth(2))}%`,
    runwayEnd: `left: ${labelAt}%`,
  } satisfies Partial<BillProps["text"]>;
  const values = {
    firstMonthStyle: labelStyle(nextMonth(1), 0),
    secondMonthStyle: labelStyle(nextMonth(2), percent(nextMonth(1))),
  } satisfies BillProps["values"];
  return { text, values };
}
