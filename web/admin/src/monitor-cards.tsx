import { can, useSession } from "@axiom/app";
import {
  ActionButton,
  BarChart,
  BarRows,
  boardMedia,
  Card,
  ChartLegend,
  Cluster,
  LineChart,
  RowList,
  StatusDot,
  Text,
  useBoardMedia,
  useFormat,
} from "@axiom/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { type Monitor, pairCounts, ranges } from "./monitor";
import { callsDrill } from "./overview";
import { adminCallsQuery } from "./queries";

const phone = boardMedia("(max-width: 599px)");

// A window with no request has no points to draw: the two charts say so rather than draw a floor of zeros.
// RequestsCard is the calls of each minute or hour, the part that failed in red at the bottom (the board's 请求量). The
// last hour on a phone has two minutes to a bar, and the card says so.
export function RequestsCard({ monitor }: { monitor: Monitor }) {
  const { t } = useTranslation("monitor");
  const label = t("requests.title");
  const paired = useBoardMedia(phone) && monitor.window === "1h";
  const buckets = paired ? pairCounts(monitor.buckets) : monitor.buckets;
  return (
    <Card
      title={label}
      lede={t(paired ? "requests.per.2m" : `requests.per.${monitor.window}`)}
      actions={
        <ChartLegend
          head
          series={[
            { key: "ok", label: t("requests.ok"), colour: "data" },
            { key: "failed", label: t("requests.failed"), colour: "bad" },
          ]}
        />
      }
    >
      <BarChart
        label={label}
        empty={t("requests.empty")}
        legend={false}
        series={[
          { key: "failed", label: t("requests.failed"), colour: "bad" },
          { key: "ok", label: t("requests.ok"), colour: "data" },
        ]}
        points={(monitor.calls === 0 ? [] : buckets).map((bucket) => ({
          at: new Date(bucket.at),
          values: { failed: bucket.failures, ok: Math.max(0, bucket.calls - bucket.failures) },
        }))}
        unit="count"
        step="hour"
        zero
      />
    </Card>
  );
}

// FirstTokenCard is how long the first token took in each minute or hour, the median and the 95th percentile (the
// board's 首字时间), in seconds as the design writes them (the API counts milliseconds). A minute or hour in which no call had a first token is a gap
// in the line, never 0 ms; and it keeps the API's own points on a phone too, since two percentiles cannot be merged.
export function FirstTokenCard({ monitor }: { monitor: Monitor }) {
  const { t } = useTranslation("monitor");
  const label = t("firstTokenChart.title");
  return (
    <Card
      title={label}
      lede={t("firstTokenChart.unit")}
      actions={
        <ChartLegend
          head
          series={[
            { key: "p50", label: t("firstTokenChart.p50"), colour: "data" },
            { key: "p95", label: t("firstTokenChart.p95"), colour: "data3" },
          ]}
        />
      }
    >
      <LineChart
        label={label}
        empty={t("requests.empty")}
        legend={false}
        series={[
          { key: "p95", label: t("firstTokenChart.p95"), colour: "data3" },
          { key: "p50", label: t("firstTokenChart.p50"), colour: "data" },
        ]}
        points={(monitor.calls === 0 ? [] : monitor.buckets).map((bucket) => ({
          at: new Date(bucket.at),
          values: {
            ...(bucket.first_token_ms_p50 === undefined ? {} : { p50: bucket.first_token_ms_p50 / 1000 }),
            ...(bucket.first_token_ms_p95 === undefined ? {} : { p95: bucket.first_token_ms_p95 / 1000 }),
          },
        }))}
        unit="count"
        step="hour"
        zero
      />
    </Card>
  );
}

// The failure kinds the platform names itself; any other is shown as the call log wrote it.
const known = ["upstream_error", "timeout", "no_endpoint"] as const;
const named = (kind: string): kind is (typeof known)[number] => (known as readonly string[]).includes(kind);

// CausesCard is why calls failed, most first: the supplier's side in red, the request's own in grey, which the legend at
// the card's top right says (the board's 失败原因).
export function CausesCard({ monitor }: { monitor: Monitor }) {
  const { t } = useTranslation("monitor");
  const format = useFormat();
  return (
    <Card
      title={t("causes.title")}
      lede={t("causes.total", { n: format.number(monitor.failures) })}
      actions={
        monitor.failure_causes.length === 0 ? undefined : (
          <Cluster gap={12}>
            <StatusDot tone="bad">{t("causes.upstream")}</StatusDot>
            <StatusDot tone="neutral">{t("causes.own")}</StatusDot>
          </Cluster>
        )
      }
    >
      {monitor.failure_causes.length === 0 ? (
        <Text tone="faint">{t("causes.none")}</Text>
      ) : (
        <BarRows
          label={t("causes.title")}
          rows={monitor.failure_causes.map((cause) => ({
            key: cause.error_kind,
            label: named(cause.error_kind) ? t(`causes.kind.${cause.error_kind}`) : cause.error_kind,
            value: cause.calls,
            end: t("causes.count", { count: cause.calls, n: format.number(cause.calls) }),
            tone: cause.upstream ? "bad" : "muted",
            link: (
              <Link
                to="/calls"
                search={callsDrill({ since: monitor.since, until: monitor.until }, { status: "error" })}
              />
            ),
          }))}
        />
      )}
    </Card>
  );
}

// SpreadCard is how long the completed calls took from the request to the last word, as shares of them (the board's
// 完成耗时分布).
export function SpreadCard({ monitor }: { monitor: Monitor }) {
  const { t } = useTranslation("monitor");
  const format = useFormat();
  const rows = ranges(monitor.durations);
  const name = (from: number, to: number | undefined) =>
    to === undefined
      ? t("spread.over", { from: format.number(from) })
      : from === 0
        ? t("spread.under", { to: format.number(to) })
        : t("spread.between", { from: format.number(from), to: format.number(to) });
  return (
    <Card title={t("spread.title")}>
      {rows.every((row) => row.share === 0) ? (
        <Text tone="faint">{t("spread.none")}</Text>
      ) : (
        <BarRows
          label={t("spread.title")}
          rows={rows.map((row) => ({
            key: row.from,
            label: name(row.from, row.to),
            value: row.share,
            end: `${row.share.toFixed(1)}%`,
          }))}
        />
      )}
    </Card>
  );
}

// FailedCard is the last calls of the window that did not succeed, each opening its full trace (the board's 最近没有成功的请求).
// It needs the call log's permission; without it the card is left out.
export function FailedCard({ monitor }: { monitor: Monitor }) {
  const { t } = useTranslation("monitor");
  const format = useFormat();
  const allowed = can(useSession(), "calls.search");
  const query = useInfiniteQuery({
    ...adminCallsQuery({ status: "error", since: monitor.since, until: monitor.until }),
    enabled: allowed,
  });
  if (!allowed) {
    return null;
  }
  const calls = (query.data?.pages[0]?.data ?? []).slice(0, 4);
  return (
    <Card
      layout="flush"
      title={t("failed.title")}
      actions={
        <ActionButton asChild size="sm">
          <Link to="/calls" search={callsDrill({ since: monitor.since, until: monitor.until }, { status: "error" })}>
            {t("failed.all")}
          </Link>
        </ActionButton>
      }
    >
      <RowList
        label={t("failed.title")}
        empty={query.isSuccess ? t("failed.none") : undefined}
        items={calls.flatMap((call) =>
          call.id
            ? [
                {
                  key: call.id,
                  tone: "bad" as const,
                  title: call.model ?? call.id,
                  sub: call.error_kind,
                  end: call.at ? format.hour(new Date(call.at)) : undefined,
                  link: <Link to="/calls/$callId" params={{ callId: call.id }} />,
                },
              ]
            : [],
        )}
      />
    </Card>
  );
}
