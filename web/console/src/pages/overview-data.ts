import type { Schemas } from "@axiom/api";
import type DesktopOverview from "@axiom/boards/AxApp/regions/Overview";
import { siteQuery } from "@axiom/login";
import { useFormat } from "@axiom/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useCallback, useEffect, useState } from "react";
import {
  balanceQuery,
  callAggregateQuery,
  keysQuery,
  lastHourCallsQuery,
  recentCallsQuery,
  recentErrorsQuery,
  usageStatisticsQuery,
} from "../queries";
import { ask, type Warm } from "../warm";
import { monthForecast } from "./month-forecast";
import { chartOf, spendChart, statisticsWindows } from "./overview-chart";
import { HELD, liveOf, recentRowsOf, ttftOf } from "./overview-extras";
import { keyAlertOf } from "./overview-key-alert";
import { liveWindows } from "./overview-live";
import { yearDays, yearWindow } from "./overview-year";
import { seriesColor } from "./usage-model";

// Everything the overview shows that is not a piece of markup: the month the figures cover, the board's rows and texts
// from the APIs, and the small sentences a card uses when its own query gave nothing.

export type MonthWindow = { since: string; until: string; month: string; monthNumber: number; days: number };

// monthWindow is the UTC calendar month the figures cover, as docs/frontend.md defines a month (the balance's month is
// UTC too), and the window the aggregation accepts is at most the month's own days.
export function monthWindow(now = new Date()): MonthWindow {
  const year = now.getUTCFullYear();
  const monthNumber = now.getUTCMonth() + 1;
  return {
    since: new Date(Date.UTC(year, monthNumber - 1, 1)).toISOString(),
    until: now.toISOString(),
    month: `${year}-${String(monthNumber).padStart(2, "0")}`,
    monthNumber,
    days: new Date(Date.UTC(year, monthNumber, 0)).getUTCDate(),
  };
}

// useMonthWindow keeps the window current: every focus or return to the tab moves it to that moment, and across a UTC
// month boundary it moves the month, its days and its start too. It always moves, not once a minute: a refetch at 10:00:45
// must cover a call at 10:00:20, and the query's own freshness window is 30 seconds.
function useMonthWindow() {
  const [period, setPeriod] = useState(monthWindow);
  const advance = useCallback(() => setPeriod(monthWindow()), []);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "hidden") {
        advance();
      }
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [advance]);
  return { period, advance };
}

// useLocalMidnight renders the page again at each local midnight, so a time shown as today's becomes its date when the
// day ends while the page stays open. Nothing is fetched: the rows are the same, only the day they are read against
// moves. The timer re-arms from the moment it fired, so one that fires early waits out the rest of the day.
function useLocalMidnight() {
  const [tick, setTick] = useState(() => new Date());
  useEffect(() => {
    const midnight = new Date(tick);
    midnight.setHours(24, 0, 0, 0);
    const timer = setTimeout(() => setTick(new Date()), midnight.getTime() - Date.now());
    return () => clearTimeout(timer);
  }, [tick]);
}

type DesktopProps = Parameters<typeof DesktopOverview>[0];
type ModelRow = DesktopProps["rows"]["models0"][number];
type Aggregate = Schemas["CallAggregate"];
type Call = Schemas["Call"];
type Format = Pick<
  ReturnType<typeof useFormat>,
  "money" | "rounded" | "average" | "number" | "hour" | "monthLabel" | "monthName" | "shortDateTime"
>;
type Totals = { calls: bigint; amount: bigint };

export function sumTotals(rows: Aggregate[] | undefined, currency: string | undefined): Totals | undefined {
  if (!rows || !currency) {
    return undefined;
  }
  return rows.reduce<Totals>(
    (total, row) =>
      row.price?.currency === currency
        ? {
            calls: total.calls + BigInt(row.calls ?? "0"),
            amount: total.amount + BigInt(row.price.amount ?? "0"),
          }
        : total,
    { calls: 0n, amount: 0n },
  );
}

export type DayRow = { day: number; calls: bigint; amount: bigint };

// dailyRows keeps a day whose calls cost nothing: the calls happened, so the day is part of the shape of the month even
// when its price is zero.
export function dailyRows(rows: Aggregate[] | undefined, currency: string | undefined): DayRow[] | undefined {
  if (!rows || !currency) {
    return undefined;
  }
  const daily = new Map<number, DayRow>();
  for (const row of rows) {
    if (row.price?.currency !== currency) {
      continue;
    }
    const day = Number((row.bucket ?? "").slice(8, 10));
    const entry = daily.get(day) ?? { day, calls: 0n, amount: 0n };
    entry.calls += BigInt(row.calls ?? "0");
    entry.amount += BigInt(row.price.amount ?? "0");
    daily.set(day, entry);
  }
  return [...daily.values()].sort((a, b) => a.day - b.day);
}

export function dailyTotals(
  rows: Aggregate[] | undefined,
  currency: string | undefined,
): Map<number, bigint> | undefined {
  const daily = dailyRows(rows, currency);
  return daily && new Map(daily.map((row) => [row.day, row.amount]));
}

// splitMoney puts the currency and integer digits beside the fraction, which the board sets smaller; the page's amount
// is the account's whole formatted sum, so the currency the account uses never becomes the board's .
export function splitMoney(text: string): [string, string] {
  const point = text.lastIndexOf(".");
  return point < 0 ? [text, ""] : [text.slice(0, point), text.slice(point)];
}

// spendOf writes the month's spend, and under it its change from the same span of last month, or the month's name when
// there is no change to give.
function spendOf(
  balance: Schemas["Balance"] | undefined,
  format: Format,
  t: TFunction,
  month: string,
  change: { value: string | undefined; lastMonth: number },
) {
  if (!balance) {
    return { spendWhole: "—", spendFraction: "", spendNote: HELD };
  }
  const [whole, fraction] = splitMoney(format.money(balance.spent_this_month));
  const note = change.value
    ? t("overview.spendChange", {
        change: change.value,
        month: change.lastMonth,
        monthName: format.monthName(change.lastMonth),
      })
    : format.monthLabel(month);
  return { spendWhole: whole, spendFraction: fraction, spendNote: note };
}

function requestsOf(totals: Totals | undefined, currency: string | undefined, format: Format, t: TFunction) {
  if (!totals) {
    return { requestTotal: "—", requestAverage: HELD };
  }
  const average =
    totals.calls > 0n && currency
      ? format.average({ amount: (totals.amount / totals.calls).toString(), currency })
      : "";
  return {
    requestTotal: format.number(totals.calls),
    requestAverage: average ? t("overview.averagePerCall", { amount: average }) : "—",
  };
}

function balanceOf(balance: Schemas["Balance"] | undefined, format: Format, t: TFunction) {
  return {
    balance: balance ? format.money(balance.available) : "—",
    balanceNote: t("overview.balanceNote"),
  };
}

// rankedModels orders the month's models with calls by spend, then by calls: the model card's order, and the colours
// the chart gives the models.
export function rankedModels(rows: Aggregate[] | undefined, currency: string | undefined): Aggregate[] {
  return (rows ?? [])
    .filter((row) => row.price?.currency === currency && BigInt(row.calls ?? "0") > 0n)
    .sort((a, b) => {
      const amountA = BigInt(a.price?.amount ?? "0");
      const amountB = BigInt(b.price?.amount ?? "0");
      if (amountA !== amountB) {
        return amountB > amountA ? 1 : -1;
      }
      const callsA = BigInt(a.calls ?? "0");
      const callsB = BigInt(b.calls ?? "0");
      return callsB > callsA ? 1 : callsB < callsA ? -1 : 0;
    });
}

// The rows a model card holds open while its answer comes: the board's own four.
const HELD_MODELS = 4;

// modelRowsOf keeps the models with calls even when their calls cost nothing: a free or failed call is still a call, and
// the card shows its zero spend rather than saying the month is empty.
export function modelRowsOf(
  called: Aggregate[] | undefined,
  currency: string | undefined,
  note: string,
  format: Format,
  t: TFunction,
): ModelRow[] {
  if (note) {
    return [placeholderModel(note)];
  }
  if (!called || !currency) {
    // the card keeps the room of its rows while they come, so they fill it instead of pushing what follows down
    return Array.from({ length: HELD_MODELS }, (_, i) => ({ ...placeholderModel(HELD), key: `held${i}` }));
  }
  if (called.length === 0) {
    return [placeholderModel(t("overview.chartEmpty"))];
  }
  const total = called.reduce((sum, row) => sum + BigInt(row.price?.amount ?? "0"), 0n);
  return called.slice(0, 5).map((row, index) => {
    const amount = row.price?.amount ?? "0";
    const share = total === 0n ? 0 : Number((BigInt(amount) * 10000n) / total) / 100;
    return {
      key: row.bucket ?? "",
      kind: "0" as const,
      f0: "ovmr",
      f1: `background: ${seriesColor(index)};`,
      f2: "ovmn",
      f3: row.bucket ?? "",
      f4: "pc num",
      f5: `${format.number(Math.round(share))}%`,
      f6: "num",
      f7: format.money({ amount, currency }),
      f8: `--p: ${share.toFixed(1)}%; --c: ${seriesColor(index)};`,
    };
  });
}

function placeholderModel(note: string): ModelRow {
  return {
    key: "empty",
    kind: "0",
    f0: "ovmr",
    f1: "background: var(--line);",
    f2: "ovmn",
    f3: note,
    f4: "pc num",
    f5: "",
    f6: "num",
    f7: "",
    f8: "--p: 0%; --c: var(--line);",
  };
}

// notesOf names what a card says when its own query gave nothing: a failure says so, an account without calls says the
// month is empty, and an account whose calls cost nothing says there is no spending, without dropping the calls.
function notesOf(
  t: TFunction,
  days: { isError: boolean; isSuccess: boolean },
  models: { isError: boolean; isSuccess: boolean },
  totals: Totals | undefined,
  modelCalls: bigint,
) {
  const dayNote = days.isError
    ? t("overview.chartFailed")
    : days.isSuccess
      ? totals?.calls
        ? totals.amount > 0n
          ? ""
          : t("overview.chartNoSpend")
        : t("overview.chartEmpty")
      : "";
  const modelNote = models.isError
    ? t("overview.modelsFailed")
    : models.isSuccess && modelCalls === 0n
      ? t("overview.chartEmpty")
      : "";
  return { dayNote, modelNote };
}

// recentNoteOf says what the recent list says when it has no rows: its own failure, or that nothing has been called.
function recentNoteOf(t: TFunction, recent: { isError: boolean; isSuccess: boolean; data?: { data: Call[] } }) {
  if (recent.isError) {
    return t("overview.recentFailed");
  }
  return recent.isSuccess && recent.data?.data.length === 0 ? t("overview.noCalls") : "";
}

function errorCallsOf(data: { status_filter?: string; data: Call[] } | undefined): Call[] {
  return data?.status_filter === "error" ? data.data : [];
}

function dayTableOf(rows: DayRow[] | undefined, period: MonthWindow, currency: string | undefined, format: Format) {
  if (!rows || !currency) {
    return [];
  }
  return rows.map((row) => ({
    label: `${period.monthNumber}/${row.day}`,
    calls: format.number(row.calls),
    amount: format.money({ amount: row.amount.toString(), currency }),
  }));
}

function errorListOf(calls: Call[], format: Format, t: TFunction) {
  return calls.map((call) => ({
    id: call.id,
    label: `${format.shortDateTime(new Date(call.at))} · ${call.model} · ${call.error_kind || t("overview.callStatus.fail")} · ${format.money(call.price)}`,
  }));
}

// aggregateFailure answers one retry for both aggregates: they come from the same endpoint, and a reader who retries
// wants the chart and the model card back together.
function aggregateFailure(
  days: { isError: boolean; error: unknown; errorUpdatedAt: number },
  models: { isError: boolean; error: unknown; errorUpdatedAt: number },
  advance: () => void,
) {
  if (!days.isError && !models.isError) {
    return undefined;
  }
  return {
    status: "error" as const,
    data: undefined,
    error: days.error ?? models.error,
    errorUpdatedAt: Math.max(days.errorUpdatedAt, models.errorUpdatedAt),
    // The retry moves the window first: the new query keys fetch both aggregates from that moment.
    refetch: advance,
  };
}

// answer is what a query's last fetch gave: a failed refetch keeps its old data, which is no longer the account's.
const answer = <T>(query: { isSuccess: boolean; data?: T }) => (query.isSuccess ? query.data : undefined);

// The board's queries for a month window: its hook reads them, and its route's loader asks for them ahead (warm.ts).
function boardQueries(period: MonthWindow) {
  const windows = statisticsWindows(period);
  const live = liveWindows(new Date(period.until));
  const year = yearWindow(new Date(period.until));
  return {
    keys: keysQuery(),
    errors: recentErrorsQuery,
    days: callAggregateQuery(windows.month, "day"),
    models: callAggregateQuery(windows.month, "model"),
    // Only the chart's split by model and the spend's comparison wait on these, in parallel with the rest.
    byModel: usageStatisticsQuery({ ...windows.month, granularity: "day", group_by: "model", first_token: true }),
    // the same query as byModel unless last month is the shorter and cuts this month's side
    month: usageStatisticsQuery({ ...windows.comparison.month, granularity: "day", group_by: "model" }),
    lastMonth: usageStatisticsQuery({ ...windows.comparison.lastMonth, granularity: "week" }),
    balance: balanceQuery,
    site: siteQuery,
    recent: recentCallsQuery,
    lastHour: lastHourCallsQuery,
    liveDay: usageStatisticsQuery(live.day),
    liveWeek: usageStatisticsQuery(live.week),
    year: usageStatisticsQuery({ since: year.since, until: year.until, granularity: "day" }),
  };
}

export const warmOverview: Warm = (client) => ask(client, Object.values(boardQueries(monthWindow())));

// useBoardQueries reads every query of the board's frame.
function useBoardQueries(period: MonthWindow) {
  const q = boardQueries(period);
  return {
    keys: useInfiniteQuery(q.keys),
    errors: useQuery(q.errors),
    days: useQuery(q.days),
    models: useQuery(q.models),
    byModel: useQuery(q.byModel),
    month: useQuery(q.month),
    lastMonth: useQuery(q.lastMonth),
    balance: useQuery(q.balance),
    site: useQuery(q.site),
    recent: useQuery(q.recent),
    lastHour: useQuery(q.lastHour),
    liveDay: useQuery(q.liveDay),
    liveWeek: useQuery(q.liveWeek),
    yearStatistics: useQuery(q.year),
  };
}

const forecastAmount = (forecast: { projected: bigint }, currency: string, format: Format) =>
  format.rounded({ amount: forecast.projected.toString(), currency });

type Results = ReturnType<typeof useBoardQueries>;
type Context = {
  period: MonthWindow;
  advance: ReturnType<typeof useMonthWindow>["advance"];
  format: Format;
  t: TFunction;
};

// monthChartOf is the month's spend as the board draws it: the days, the models ranked by spend, the forecast and the
// chart that carries them.
function monthChartOf(r: Results, currency: string | undefined, period: MonthWindow, format: Format) {
  const daily = dailyTotals(answer(r.days)?.data, currency);
  const ranked = answer(r.models) && rankedModels(answer(r.models)?.data, currency);
  const forecast = monthForecast(daily, new Date(period.until).getUTCDate(), period.days);
  const chart = spendChart(
    daily,
    { byModel: answer(r.byModel), month: answer(r.month), lastMonth: answer(r.lastMonth) },
    answer(r.balance)?.spent_this_month,
    currency,
    ranked,
    period.days,
    forecast,
    format,
  );
  return { daily, ranked, forecast, chart };
}

export function useBoardData(t: TFunction) {
  const format = useFormat();
  const { period, advance } = useMonthWindow();
  useLocalMidnight();
  return boardOf(useBoardQueries(period), { period, advance, format, t });
}

function boardOf(r: Results, { period, advance, format, t }: Context) {
  const currency = r.balance.data?.balance.currency ?? r.site.data?.currency;
  const keyList = r.keys.data?.pages[0]?.data ?? [];
  const month = monthChartOf(r, currency, period, format);
  const live = liveOf(
    { day: answer(r.liveDay), week: answer(r.liveWeek), hour: { data: answer(r.lastHour) }, currency },
    format,
    t,
  );
  const year = yearWindow(new Date(period.until));
  const { forecast } = month;
  return {
    balance: r.balance,
    apiBase: r.site.data?.api_base_url,
    siteError: r.site.isError,
    period,
    keys: r.keys,
    errors: r.errors,
    recent: r.recent,
    liveDay: r.liveDay,
    keyAlert: keyAlertOf(keyList),
    forecast: forecast && currency ? { ...forecast, amount: forecastAmount(forecast, currency, format) } : undefined,
    liveMidStyle: live.liveMidStyle,
    year: {
      days: yearDays(answer(r.yearStatistics), currency, year.start),
      start: year.start,
      currency,
      query: r.yearStatistics,
    },
    aggregate: aggregateFailure(r.days, r.models, advance),
    ...textAndRows(r, { currency, keyList, month, live }, { period, format, t }),
    dayTable: dayTableOf(dailyRows(answer(r.days)?.data, currency), period, currency, format),
    errorList: errorListOf(errorCallsOf(r.errors.data), format, t),
  };
}

// textAndRows are the board's words and rows from the answers.
function textAndRows(
  r: Results,
  figures: {
    currency: string | undefined;
    keyList: Schemas["Key"][];
    month: ReturnType<typeof monthChartOf>;
    live: ReturnType<typeof liveOf>;
  },
  { period, format, t }: Omit<Context, "advance">,
) {
  const { currency, keyList, month, live } = figures;
  const dayRowsData = answer(r.days)?.data;
  const totals = sumTotals(dayRowsData, currency);
  const modelTotals = sumTotals(answer(r.models)?.data, currency);
  const { dayNote, modelNote } = notesOf(t, r.days, r.models, totals, modelTotals?.calls ?? 0n);
  return {
    text: {
      ...spendOf(r.balance.data, format, t, period.month, {
        value: month.chart.change,
        lastMonth: statisticsWindows(period).lastMonthNumber,
      }),
      ...requestsOf(totals, currency, format, t),
      ...balanceOf(r.balance.data, format, t),
      ...ttftOf(answer(r.byModel), t),
      ...live.text,
      ...chartOf(month.daily, dayNote, period),
    },
    rows: {
      models0: modelRowsOf(month.ranked, currency, modelNote, format, t),
      requests0: recentRowsOf(
        answer(r.recent)?.data,
        recentNoteOf(t, r.recent),
        new Map(keyList.map((key) => [key.id, key.name])),
        format,
        t,
      ),
      yTicks0: month.chart.yTicks,
      gridLines0: month.chart.gridLines,
      bars0: month.chart.bars,
      forecast0: month.chart.forecast,
      liveBars0: live.liveBars0,
    },
  };
}
