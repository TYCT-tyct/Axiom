import type { AdminSchemas } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { ActionButton, Card, DataTable, EmptyState, PaceBar, StatusDot, Text, TextLink, useFormat } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { rateTone } from "./health";
import { idleCount, type LineRow, lineRows } from "./line-rows";
import { type Line, useLines } from "./lines";
import { credentialsQuery } from "./monitor-queries";
import { SubLine } from "./parts";
import { modeOf } from "./suppliers/upstream";

type Monitor = AdminSchemas["OperationsMonitor"];
type MonitorLine = AdminSchemas["MonitorLine"];

// How full each line's credentials are now: the calls they hold against the calls they may hold, summed over the
// line's credentials, by the line's group.
function useConcurrency() {
  const query = useQuery({ ...credentialsQuery, enabled: can(useSession(), "suppliers.view") });
  const byGroup = new Map<string, { used: number; max: number }>();
  for (const credential of query.data?.data ?? []) {
    const own = byGroup.get(credential.group_id) ?? { used: 0, max: 0 };
    byGroup.set(credential.group_id, {
      used: own.used + (credential.in_flight ?? 0),
      max: own.max + credential.max_concurrency,
    });
  }
  return byGroup;
}

const okRate = (line: MonitorLine) => (line.calls > 0 ? (1 - line.failures / line.calls) * 100 : undefined);

// The columns every table of lines has: how a line's calls went, and how fast the first token came.
function rateColumns(t: TFunction<"ops">) {
  const none = (
    <Text as="span" tone="faint">
      {t("lines.none")}
    </Text>
  );
  return {
    rate: {
      key: "rate",
      header: t("lines.rate"),
      hint: t("lines.rateHint"),
      sort: (row: LineRow) => (row.traffic ? okRate(row.traffic) : undefined),
      cell: (row: LineRow) => {
        if (row.idle) {
          return (
            <Text as="span" tone="faint">
              {t(`lines.idle.${row.idle}`)}
            </Text>
          );
        }
        const value = okRate(row.traffic);
        return value === undefined ? (
          none
        ) : (
          <StatusDot tone={rateTone(row.traffic)}>{`${value.toFixed(1)}%`}</StatusDot>
        );
      },
    },
    first: {
      key: "first",
      header: t("lines.first"),
      align: "end" as const,
      sort: (row: LineRow) => row.traffic?.first_token_ms_p50,
      cell: (row: LineRow) =>
        row.traffic?.first_token_ms_p50 === undefined
          ? t("lines.none")
          : t("lines.seconds", { value: (row.traffic.first_token_ms_p50 / 1000).toFixed(2) }),
    },
  };
}

// A line is its supplier's name with the group under it (and, in the monitor, how the supplier is reached); a group no
// longer taken in, or a session that may not read the suppliers, has the one name the pages give it.
function useLineCells(detailed: boolean) {
  const { t } = useTranslation("ops");
  const { byGroup, anyGroup } = useLines();
  const lineOf = (row: LineRow): Line | undefined => row.line ?? byGroup.get(row.traffic?.group_id ?? "");
  const supplierOf = (row: LineRow) => lineOf(row)?.supplier.id ?? row.traffic?.supplier_id;
  // The line in one string, for what a screen reader says of its bar.
  const plain = (row: LineRow) => {
    const group = row.traffic?.group_id ?? "";
    return lineOf(row)?.name ?? anyGroup.get(group) ?? group.slice(0, 8);
  };
  return {
    lineOf,
    supplierOf,
    plain,
    name: (row: LineRow) => {
      const line = lineOf(row);
      if (!line) return plain(row);
      const mode = t(`lines.mode.${modeOf(line.supplier)}`);
      return (
        <>
          {line.supplier.name}
          <SubLine>{detailed ? t("lines.groupMode", { group: line.group.name, mode }) : line.group.name}</SubLine>
        </>
      );
    },
    mode: (row: LineRow) => {
      const line = lineOf(row);
      return line ? t(`lines.mode.${modeOf(line.supplier)}`) : t("lines.none");
    },
  };
}

// The columns of the two tables of lines: the dashboard's has where each line is reached and its share of the traffic;
// the monitor's has the counts, and how full the line's credentials are.
function useColumns(monitor: Monitor, detailed: boolean) {
  const { t } = useTranslation("ops");
  const format = useFormat();
  const busy = useConcurrency();
  const cells = useLineCells(detailed);
  const { rate, first } = rateColumns(t);
  const line = { key: "line", header: t("lines.line"), cell: cells.name };
  const count = (key: "calls" | "failures") => ({
    key,
    header: t(`lines.${key}`),
    align: "end" as const,
    sort: (row: LineRow) => row.traffic?.[key],
    cell: (row: LineRow) => (row.traffic ? format.number(row.traffic[key]) : t("lines.none")),
  });
  const busyColumn = {
    key: "busy",
    header: t("lines.busy"),
    cell: (row: LineRow) => {
      const own = busy.get(row.traffic?.group_id ?? row.line?.groupId ?? "");
      return own ? (
        <>
          <PaceBar label={t("lines.busyBar", { name: cells.plain(row) })} value={own.used} max={own.max} width={56} />
          <Text as="span" size="sm" tone="faint" numeric>
            {t("lines.busyOf", { used: own.used, max: own.max })}
          </Text>
        </>
      ) : (
        t("lines.none")
      );
    },
  };
  const shareColumn = {
    key: "share",
    header: t("lines.share"),
    cell: (row: LineRow) => {
      const share = monitor.calls > 0 && row.traffic ? (row.traffic.calls / monitor.calls) * 100 : 0;
      return (
        <>
          <PaceBar label={t("lines.shareBar", { name: cells.plain(row) })} value={share} max={100} width={72} />
          <Text as="span" size="sm" tone="faint" numeric>
            {`${share.toFixed(share < 10 ? 1 : 0)}%`}
          </Text>
        </>
      );
    },
  };
  const source = { key: "source", header: t("lines.source"), from: "md" as const, cell: cells.mode };
  return {
    cells,
    columns: detailed
      ? [
          line,
          count("calls"),
          { ...count("failures"), from: "sm" as const },
          rate,
          { ...first, from: "lg" as const },
          { ...busyColumn, from: "lg" as const },
        ]
      : [line, source, rate, { ...first, from: "md" as const }, shareColumn],
  };
}

// LinesCard lists the platform's lines over the window the monitor was asked for (the board's 线路). The dashboard's
// lists the lines that took calls, how they went, how fast the first token came and their share of the traffic, and under
// them how many took none; the monitor's lists every line, those with calls first, and says of one with none whether it
// is a standby, stopped or not yet checked. A row opens its upstream account.
export function LinesCard({ monitor, detailed = false }: { monitor: Monitor; detailed?: boolean }) {
  const { t } = useTranslation("ops");
  const navigate = useNavigate();
  const { all, ready, allowed } = useLines();
  const { columns, cells } = useColumns(monitor, detailed);
  const rows = lineRows(monitor.lines, detailed ? all : []);
  const idle = ready && allowed ? idleCount(monitor.lines, all) : 0;
  return (
    <Card
      layout="flush"
      title={t("lines.title")}
      lede={t(`lines.window.${monitor.window}`)}
      actions={
        <ActionButton asChild size="sm">
          {detailed ? (
            <Link to="/routing-presets">{t("lines.routing")}</Link>
          ) : (
            <Link to="/monitor" search={{ window: "1h" }}>
              {t("lines.monitor")}
            </Link>
          )}
        </ActionButton>
      }
      foot={
        !detailed && idle > 0 ? (
          <>
            <span>{t("lines.others", { count: idle })}</span>
            <TextLink>
              <Link to="/monitor" search={{ window: "1h" }}>
                {t("lines.all")}
              </Link>
            </TextLink>
          </>
        ) : undefined
      }
    >
      {rows.length === 0 ? (
        <EmptyState compact title={t("lines.empty")} />
      ) : (
        <DataTable
          label={t("lines.title")}
          columns={columns}
          rows={rows}
          rowKey={(row) => row.key}
          onOpen={(row) => {
            const supplierId = cells.supplierOf(row);
            if (supplierId) void navigate({ to: "/suppliers/$supplierId", params: { supplierId } });
          }}
        />
      )}
    </Card>
  );
}
