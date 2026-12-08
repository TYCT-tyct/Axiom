import { ApiError, type Schemas } from "@axiom/api";
import Logs from "@axiom/boards/AxApp/regions/Logs";
import logsZh from "@axiom/boards/AxApp/regions/Logs.zh";
import LogsSeg from "@axiom/boards/AxApp/regions/LogsSeg";
import segZh from "@axiom/boards/AxApp/regions/LogsSeg.zh";
import { Disclosure, useFormat } from "@axiom/ui";
import type { InfiniteData, UseInfiniteQueryResult, UseQueryResult } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import type { CallGroupBy } from "../queries";
import { buildAggregateRows, buildSessionRows, buildSummaryItems } from "./calls-rows";
import { CallsAlertBanner, CallsCardNotice, CallsLoaded, PlainBoardCell, segClickIndex } from "./calls-states";
import "../locales/lazy/calls";

const groupOptions: readonly CallGroupBy[] = ["day", "model", "key"];

function SummaryGroupBar({
  t,
  groupBy,
  onGroupBy,
}: {
  t: TFunction;
  groupBy: CallGroupBy;
  onGroupBy: (next: CallGroupBy) => void;
}) {
  const groupIdx = Math.max(0, groupOptions.indexOf(groupBy));
  return (
    <LogsSeg
      t={(k) => segZh[k]}
      values={{
        ariaLabel: t("callsBoard.summary.groupBy"),
        segStyle: `--n: 3; --i: ${groupIdx}; margin-bottom: 8px;`,
        onClick: (e) => {
          const picked = groupOptions[segClickIndex(e)];
          if (picked) onGroupBy(picked);
        },
      }}
      rows={{
        items0: groupOptions.map((g) => ({
          key: g,
          kind: "0",
          f0: "button",
          f1: g === groupBy ? "on" : "",
          f2: t(`callsBoard.summary.groups.${g}`),
        })),
      }}
    />
  );
}

function summaryWindowItems(
  data: Schemas["CallAggregates"],
  loadedCalls: Schemas["Call"][],
  loadedReady: boolean,
  format: ReturnType<typeof useFormat>,
  t: TFunction,
) {
  const base = buildSummaryItems(data, loadedCalls, loadedReady, format, t);
  if (!data.since || !data.until) return base;
  const label = t("callsBoard.summary.window", {
    since: format.shortDateTime(new Date(data.since)),
    until: format.shortDateTime(new Date(data.until)),
  });
  return [...base, { key: "sum-win", kind: "1" as const, f0: label, f1: "" }];
}

function SummaryAggTable({ t, aggTable }: { t: TFunction; aggTable: ReturnType<typeof buildAggregateRows> }) {
  if (aggTable.rows0.length === 0) return <CallsCardNotice message={t("callsBoard.summary.empty")} />;
  return (
    <Logs
      t={(k) => logsZh[k]}
      link={PlainBoardCell}
      values={{
        hideHeader: true,
        hideFilters: true,
        hideSummary: true,
        hideMore: true,
        hideStatusDot: true,
        rowStyle: "cursor: default;",
        unbuilt: true,
        tableLabel: t("callsBoard.summary.tableLabel"),
      }}
      rows={{ summaryItems0: [], ...aggTable }}
      text={{ heading: "", moreLabel: "" }}
    />
  );
}

export function SummarySection(p: {
  t: TFunction;
  narrow: boolean;
  report: UseQueryResult<Schemas["CallAggregates"], Error>;
  loadedCalls: Schemas["Call"][];
  loadedReady: boolean;
  groupBy: CallGroupBy;
  fellBackActive: boolean;
  keyNames: Map<string, string>;
  onGroupBy: (next: CallGroupBy) => void;
}) {
  const format = useFormat();
  const unavailable = p.report.error instanceof ApiError && p.report.error.status === 404;
  if (unavailable) {
    return (
      <CallsAlertBanner
        lead={p.t("calls.summary.unavailable")}
        body={p.t("calls.summary.unavailableBody")}
        role="status"
      />
    );
  }
  return (
    <CallsLoaded t={p.t} query={p.report}>
      {() => p.report.data && <SummaryShown {...p} report={p.report.data} format={format} />}
    </CallsLoaded>
  );
}

function SummaryShown({
  report,
  format,
  ...p
}: Omit<Parameters<typeof SummarySection>[0], "report"> & {
  report: Schemas["CallAggregates"];
  format: ReturnType<typeof useFormat>;
}) {
  const aggTable = buildAggregateRows(report, p.keyNames, p.groupBy, format, p.t, p.narrow);
  const groups = <SummaryGroupBar t={p.t} groupBy={p.groupBy} onGroupBy={p.onGroupBy} />;
  const table = <SummaryAggTable t={p.t} aggTable={aggTable} />;
  const totals = (
    <Logs
      t={(k) => logsZh[k]}
      values={{
        hideHeader: true,
        hideFilters: true,
        hideList: true,
        unbuilt: true,
        summaryStyle: "margin-bottom: 8px;",
      }}
      rows={{
        summaryItems0: summaryWindowItems(report, p.loadedCalls, p.loadedReady, format, p.t),
        headers0: [],
        rows0: [],
      }}
      text={{ heading: "", moreLabel: "" }}
    />
  );
  return (
    <section aria-label={p.t("callsBoard.summary.title")}>
      {p.fellBackActive ? <CallsCardNotice message={p.t("callsBoard.summary.fallbackNote")} /> : null}
      {p.narrow ? (
        // On a phone the totals are what the first screen keeps; the split by day, model or key is one press away, so
        // the calls are still on it.
        <>
          {totals}
          <Disclosure summary={p.t("callsBoard.summary.title")}>
            {groups}
            {table}
          </Disclosure>
        </>
      ) : (
        <>
          {groups}
          {totals}
          {table}
        </>
      )}
    </section>
  );
}

export function SessionsSection({
  t,
  narrow,
  sessions,
  filtered,
  onClear,
}: {
  t: TFunction;
  narrow: boolean;
  sessions: UseInfiniteQueryResult<InfiniteData<Schemas["CallSessionList"]>, Error>;
  filtered: boolean;
  onClear: () => void;
}) {
  const format = useFormat();
  const unavailable = sessions.error instanceof ApiError && sessions.error.status === 404;
  if (unavailable) {
    return (
      <CallsAlertBanner
        lead={t("callsBoard.sessions.unsupportedTitle")}
        body={t("callsBoard.sessions.unsupportedBody")}
        role="status"
      />
    );
  }
  return (
    <CallsLoaded t={t} query={sessions}>
      {() => (
        <SessionsShown
          t={t}
          narrow={narrow}
          sessions={sessions}
          filtered={filtered}
          onClear={onClear}
          format={format}
        />
      )}
    </CallsLoaded>
  );
}

function SessionsShown({
  t,
  narrow,
  sessions,
  filtered,
  onClear,
  format,
}: Omit<Parameters<typeof SessionsSection>[0], never> & { format: ReturnType<typeof useFormat> }) {
  const items = sessions.data?.pages.flatMap((p) => p.data ?? []) ?? [];
  if (items.length === 0) {
    return (
      <CallsCardNotice
        message={filtered ? t("callsBoard.sessions.emptyFiltered") : t("callsBoard.sessions.emptyTitle")}
        actionLabel={filtered ? t("callsBoard.filter.clear") : undefined}
        onAction={filtered ? onClear : undefined}
      />
    );
  }
  const table = buildSessionRows(items, format, t, narrow);
  return (
    <Logs
      t={(k) => logsZh[k]}
      link={PlainBoardCell}
      values={{
        hideHeader: true,
        hideFilters: true,
        hideSummary: true,
        hideStatusDot: true,
        rowStyle: "cursor: default;",
        unbuilt: true,
        tableLabel: t("callsBoard.sessions.tableLabel"),
        hideMore: !sessions.hasNextPage,
        moreDisabled: sessions.isFetchingNextPage,
        onMore: () => void sessions.fetchNextPage(),
      }}
      rows={{ summaryItems0: [], ...table }}
      text={{
        heading: "",
        moreLabel: sessions.isFetchingNextPage ? t("callsBoard.list.loadingMore") : t("callsBoard.list.loadMore"),
      }}
    />
  );
}
