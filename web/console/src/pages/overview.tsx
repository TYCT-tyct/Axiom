import DesktopOverview from "@axiom/boards/AxApp/regions/Overview";
import DesktopEN from "@axiom/boards/AxApp/regions/Overview.en";
import DesktopZH from "@axiom/boards/AxApp/regions/Overview.zh";
import PhoneOverview from "@axiom/boards/AxAppPhone/regions/Overview";
import PhoneEN from "@axiom/boards/AxAppPhone/regions/Overview.en";
import PhoneZH from "@axiom/boards/AxAppPhone/regions/Overview.zh";
import { DataState, Disclosure, Notice, PageFrame, useFormat, usePageTitle } from "@axiom/ui";
import { Link, useNavigate } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Announcements } from "../announcements";
import { useTabletUp } from "../board";
import { useBoardData } from "./overview-data";
import type { KeyAlert } from "./overview-key-alert";
import { phoneYearOf, useYear } from "./overview-year-view";

// the route's loader asks for the page's first screen with its code (warm.ts)
export { warmOverview as warm } from "./overview-data";

// The console's overview is the board's Overview slice (#747). The Shell slice that carries the board's frame and its
// page padding lands in its own change; until then the page keeps the frame classes the slice's CSS scopes itself with.
// When the shell replaces layout.tsx, the wrapper and the padding go with it. The year card is drawn by the slice from
// the page's rows (overview-year-view.tsx); the phone board has its own, smaller year card.
export default function Overview() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const wide = useTabletUp();
  const format = useFormat();
  const utc = useFormat("UTC");
  const data = useBoardData(t);
  const { copy, copyBase } = useCopy(data.apiBase);
  // a day of the heatmap opens that UTC day in the log
  const year = useYear(
    data.year.days,
    data.year.start,
    data.year.currency,
    format,
    utc.dayFull,
    t,
    (since) =>
      void navigate({ to: "/calls", search: { since, until: new Date(Date.parse(since) + 86_400_000).toISOString() } }),
  );
  const english = (i18n.resolvedLanguage ?? i18n.language).startsWith("en");
  usePageTitle(t("nav.overview"));
  const labels = boardLabels(t, copy, data.apiBase, data.siteError, data.forecast?.amount);
  const desktopT = (key: keyof typeof DesktopZH) => labels(key) ?? (english ? DesktopEN[key] : DesktopZH[key]);
  const phoneT = (key: keyof typeof PhoneZH) => labels(key) ?? (english ? PhoneEN[key] : PhoneZH[key]);
  const values = {
    liveAnnouncements: true,
    copyBase,
    nkx: () => void navigate({ to: "/keys" }),
    go_usage: () => void navigate({ to: "/usage" }),
    go_logs: () => void navigate({ to: "/calls" }),
    hideForecast: data.forecast === undefined,
    liveMidStyle: data.liveMidStyle,
  };
  const text = { ...data.text, ...year.text };
  const phoneYear = phoneYearOf(data.year.days, data.year.start, format, t);
  return (
    <PageFrame board>
      <KeyAlertNotice alert={data.keyAlert} t={t} />
      <Failures data={data} />
      {copy === "failed" ? <CopyFailure apiBase={data.apiBase} t={t} /> : null}
      {wide ? (
        <DesktopOverview
          announcements={<Announcements />}
          t={desktopT}
          values={{ ...values, ...year.values }}
          text={text}
          rows={{ ...data.rows, ...year.rows }}
          yearTip={year.tip}
        />
      ) : (
        <PhoneOverview
          announcements={<Announcements />}
          t={phoneT}
          values={values}
          text={{ ...data.text, ...phoneYear.text }}
          rows={{ ...data.rows, ...phoneYear.rows }}
        />
      )}
      <DailySpend rows={data.dayTable} month={format.monthLabel(data.period.month)} t={t} />
      <ErrorLinks list={data.errorList} t={t} />
    </PageFrame>
  );
}

type BoardData = ReturnType<typeof useBoardData>;
type CopyState = "idle" | "copied" | "failed";

// Failures give a failed query the shared state, with its reason, request ID, permission branch and retry, while the
// cards it feeds keep their own placeholders.
function Failures({ data }: { data: BoardData }) {
  return (
    <>
      {data.balance.isError ? (
        <DataState query={data.balance} compact>
          {() => null}
        </DataState>
      ) : null}
      {data.keys.isError ? (
        <DataState query={data.keys} compact>
          {() => null}
        </DataState>
      ) : null}
      {data.errors.isError ? (
        <DataState query={data.errors} compact>
          {() => null}
        </DataState>
      ) : null}
      {data.recent.isError ? (
        <DataState query={data.recent} compact>
          {() => null}
        </DataState>
      ) : null}
      {data.liveDay.isError ? (
        <DataState query={data.liveDay} compact>
          {() => null}
        </DataState>
      ) : null}
      {data.year.query.isError ? (
        <DataState query={data.year.query} compact>
          {() => null}
        </DataState>
      ) : null}
      {data.aggregate ? (
        <DataState query={data.aggregate} compact>
          {() => null}
        </DataState>
      ) : null}
    </>
  );
}

// KeyAlertNotice names the key closest to its spend limit, with a link to it.
function KeyAlertNotice({ alert, t }: { alert: KeyAlert | undefined; t: TFunction }) {
  const format = useFormat();
  if (!alert) {
    return null;
  }
  const { key, limit, remaining } = alert;
  const used = BigInt(limit.amount) - BigInt(remaining.amount);
  const money = (amount: bigint) => format.money({ amount: amount.toString(), currency: limit.currency });
  return (
    <Notice
      action={
        <Link to="/keys" search={{ name: key.name }}>
          {t("overview.keyAlertAction")}
        </Link>
      }
    >
      {[
        t("overview.keyAlertTitle", { name: key.name, percent: alert.percent }),
        t("overview.keyAlertBody", { used: money(used), limit: money(BigInt(limit.amount)) }),
        alert.runsOutOn ? t("overview.keyAlertRunsOut", { date: format.day(alert.runsOutOn) }) : "",
      ]
        .filter(Boolean)
        .join(" ")}
    </Notice>
  );
}

// CopyFailure leaves the address on the page, because the clipboard may be refused and the only way to the address is
// then to select it by hand.
function CopyFailure({ apiBase, t }: { apiBase: string | undefined; t: TFunction }) {
  return (
    <p role="alert">
      {apiBase ? t("overview.copyFailedBody") : t("overview.copyUnavailableBody")}
      {apiBase ? <code>{apiBase}</code> : null}
    </p>
  );
}

// DailySpend is the accessible form of the daily chart: the slice draws bars without an axis or a tooltip, so a reader
// gets each day's calls and amount here, in the account's currency.
function DailySpend({ rows, month, t }: { rows: BoardData["dayTable"]; month: string; t: TFunction }) {
  if (rows.length === 0) {
    return null;
  }
  return (
    <Disclosure summary={t("overview.dailySpend")}>
      <p>{month}</p>
      <dl>
        {rows.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd>{`${row.calls} · ${row.amount}`}</dd>
          </div>
        ))}
      </dl>
    </Disclosure>
  );
}

// ErrorLinks gives the exact time, model, reason and cost of each recent error and a link to the call itself: the slice's
// rows are not links, and the status column is hidden when the page is narrow.
function ErrorLinks({ list, t }: { list: BoardData["errorList"]; t: TFunction }) {
  if (list.length === 0) {
    return null;
  }
  return (
    <Disclosure summary={t("overview.errorDetails")}>
      <ul>
        {list.map((error) => (
          <li key={error.id}>
            <Link to="/calls/$callId" params={{ callId: error.id }}>
              {error.label}
            </Link>
          </li>
        ))}
      </ul>
    </Disclosure>
  );
}

function useCopy(apiBase: string | undefined) {
  const [copy, setCopy] = useState<CopyState>("idle");
  // A success is worth showing for a moment; a failure stays until the next attempt, so the address it leaves on the
  // page is still there to select by hand.
  useEffect(() => {
    if (copy !== "copied") {
      return;
    }
    const timer = setTimeout(() => setCopy("idle"), 3000);
    return () => clearTimeout(timer);
  }, [copy]);
  const copyBase = () => {
    if (!apiBase || !navigator.clipboard) {
      setCopy("failed");
      return;
    }
    navigator.clipboard.writeText(apiBase).then(
      () => setCopy("copied"),
      () => setCopy("failed"),
    );
  };
  return { copy, copyBase };
}

// The board's labels name the panels of its demo account. The fourth figure is the board's budget, which waits for the
// guardrails (#816 D2), so the page shows what the account can spend; the copy button says how its last copy went,
// since the slice has no place for a message of its own; the forecast's legend names the sum.
function boardLabels(
  t: TFunction,
  copy: CopyState,
  apiBase: string | undefined,
  siteError: boolean,
  forecast: string | undefined,
) {
  return (key: string): string | undefined => {
    switch (key) {
      case "mbd8dbd5724":
        return t("overview.balanceAvailable");
      case "mf339ee9ef2":
        return forecast ? t("overview.forecastLegend", { amount: forecast }) : undefined;
      case "m569c43d6cc":
        if (copy === "copied") {
          return t("overview.copied");
        }
        if (copy === "failed") {
          return t("overview.copyFailed");
        }
        return apiBase === undefined && siteError ? t("overview.copyUnavailable") : undefined;
      default:
        return undefined;
    }
  };
}
