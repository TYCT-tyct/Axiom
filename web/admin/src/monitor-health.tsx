import type { AdminSchemas } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { Card, DataState, RingChart, RowList, useFormat } from "@axiom/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useAllSuppliers } from "./all-suppliers";
import { type Cause, type Deduction, type Health, healthOf } from "./health";
import { lineKey, useLineNames } from "./lines";
import s from "./monitor-health.module.css";
import { useAllCredentials } from "./monitor-queries";
import { alertEventsQuery } from "./policy-queries";

type Monitor = AdminSchemas["OperationsMonitor"];

// The score of the shown window, from what the page shows (health.ts): the window's lines, the suppliers' balances, the
// alerts not yet resolved and the credentials at their ceiling. What the session may not read takes nothing off; what it
// may read and has not yet (suppliers, a list the score cannot be made without) is told by suppliers, so no score is
// shown from a part of the list.
function useHealth(monitor: Monitor) {
  const session = useSession();
  const read = useAllSuppliers(can(session, "suppliers.view"));
  const all = read.suppliers;
  const alerts = useInfiniteQuery({ ...alertEventsQuery, enabled: can(session, "sites.manage") });
  const { credentials } = useAllCredentials(can(session, "suppliers.view"));
  const health = healthOf({
    lines: monitor.lines.map((line) => ({
      supplier: line.supplier_id,
      group: line.group_id,
      calls: line.calls,
      failures: line.failures,
    })),
    suppliers: all.map((one) => ({ id: one.id, status: one.status, balanceDays: one.balance_days })),
    unresolvedAlerts: (alerts.data?.pages[0]?.data ?? []).filter((event) => event.state !== "resolved").length,
    credentials,
  });
  return {
    health,
    supplier: (id: string) => all.find((one) => one.id === id)?.name,
    suppliers: { needed: can(session, "suppliers.view"), ready: read.ready, query: read.query },
  };
}

// The rows of the points taken off: what each cost, why, and where its cause is.
function useRows(monitor: Monitor, health: Health, supplier: (id: string) => string | undefined) {
  const { t } = useTranslation("monitor");
  const name = useLineNames();
  const lineOf = (cause: Extract<Cause, { kind: "line" }>) =>
    monitor.lines.find((line) => lineKey(line) === `${cause.supplier}:${cause.group}`);
  const row = ({ points, cause }: Deduction, at: number) => {
    const key = `${cause.kind}:${at}`;
    const end = `−${points}`;
    switch (cause.kind) {
      case "line": {
        const line = lineOf(cause);
        const rate = ((1 - cause.failures / cause.calls) * 100).toFixed(1);
        return {
          key,
          end,
          title: t("health.line", {
            name: line ? name(line) : cause.group.slice(0, 8),
            rate,
          }),
          link: <Link to="/suppliers/$supplierId" params={{ supplierId: cause.supplier }} />,
        };
      }
      case "balance":
        return {
          key,
          end,
          title: t("health.balance", { name: supplier(cause.supplier) ?? "", count: cause.days }),
          link: <Link to="/suppliers/$supplierId" params={{ supplierId: cause.supplier }} />,
        };
      case "alerts":
        return {
          key,
          end,
          title: t("health.alerts", { count: cause.count }),
          link: <Link to="/alert-events" />,
        };
      default:
        return {
          key,
          end,
          title: t("health.concurrency", { count: cause.count }),
          link: <Link to="/suppliers" search={{}} />,
        };
    }
  };
  return health.deductions.map(row);
}

// HealthCard is the score as a ring and, beside it, every point taken off and why (the board's 健康分). Each reason leads
// to the thing that caused it.
export function HealthCard({ monitor }: { monitor: Monitor }) {
  const { t } = useTranslation("monitor");
  const format = useFormat();
  const { health, supplier, suppliers } = useHealth(monitor);
  const rows = useRows(monitor, health, supplier);
  const { verdict } = health;
  if (suppliers.needed && !suppliers.ready) {
    return (
      <Card title={t("health.title")}>
        <DataState query={suppliers.query}>{() => null}</DataState>
      </Card>
    );
  }
  return (
    <Card title={t("health.title")}>
      <RingChart
        label={t("health.ring", { score: health.score, verdict: t(`health.${verdict}`) })}
        size={148}
        parts={[
          { key: "score", label: "", value: health.score, share: "", colour: verdict === "watch" ? "warn" : verdict },
          { key: "rest", label: "", value: 100 - health.score, share: "", colour: "track" },
        ]}
        centre={format.number(health.score)}
        centreLabel={t(`health.${verdict}`)}
        aside={
          <div className={s.reasons}>
            <RowList label={t("health.deductions")} empty={t("health.none")} items={rows} />
          </div>
        }
      />
    </Card>
  );
}
