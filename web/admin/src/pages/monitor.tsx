import { Cluster, DataState, EmptyState, Grid, SegmentedControl, Stack } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { LinesCard } from "../lines-card";
import enMonitor from "../locales/en/monitor";
import enOps from "../locales/en/ops";
import zhMonitor from "../locales/zh/monitor";
import zhOps from "../locales/zh/ops";
import type { Monitor } from "../monitor";
import { CausesCard, FailedCard, FirstTokenCard, RequestsCard, SpreadCard } from "../monitor-cards";
import { Figures } from "../monitor-figures";
import { HealthCard } from "../monitor-health";
import { type MonitorWindow, monitorQuery, notBuilt } from "../monitor-queries";
import { Freshness, MonitorTabs } from "../monitor-tabs";
import { PageBody } from "../parts";
import { BalancesCard } from "../upstream-balances";

export const namespaces = {
  monitor: { zh: zhMonitor, en: enMonitor },
  ops: { zh: zhOps, en: enOps },
};

const windows: readonly MonitorWindow[] = ["1h", "24h"];

// The page's controls: when the window was read, a button to read it again, and the window itself.
function Controls({ window, readAt }: { window: MonitorWindow; readAt: number }) {
  const { t } = useTranslation("monitor");
  const navigate = useNavigate();
  return (
    <Cluster gap={8}>
      <Freshness readAt={readAt} read="operations-monitor" />
      <SegmentedControl<MonitorWindow>
        label={t("windowLabel")}
        value={window}
        options={windows.map((value) => ({ value, label: t(`window.${value}`) }))}
        onChange={(value) => navigate({ to: "/monitor", search: { window: value }, replace: true })}
      />
    </Cluster>
  );
}

function Overview({ monitor }: { monitor: Monitor }) {
  return (
    <>
      <Grid columns="1:1">
        <HealthCard monitor={monitor} />
        <Figures monitor={monitor} />
      </Grid>
      <Grid columns="1:1:1">
        <RequestsCard monitor={monitor} />
        <FirstTokenCard monitor={monitor} />
        <SpreadCard monitor={monitor} />
      </Grid>
      <Grid columns="2:1">
        <LinesCard monitor={monitor} detailed />
        <Stack>
          <CausesCard monitor={monitor} />
          <FailedCard monitor={monitor} />
          <BalancesCard />
        </Stack>
      </Grid>
    </>
  );
}

// 运维监控, the overview tab: the platform's health as a score with the reasons it lost points, the six numbers of the
// window, the calls, the first token and how long the completed ones took in a row of three charts, then the lines beside
// why calls failed, the last that did not succeed and what the suppliers have left. The window is the last hour (a point
// a minute, two minutes on a phone) or day (a point an hour); the whole page is one request of the monitor, and a node that has none says so without an error. A window with no request keeps every card, each saying on its own that it has no data.
export default function MonitorPage() {
  const { t } = useTranslation("monitor");
  const { window } = useSearch({ from: "/app/monitor" });
  const query = useQuery(monitorQuery(window));
  return (
    <PageBody
      route="ops"
      title={t("title")}
      actions={<Controls window={window} readAt={query.dataUpdatedAt} />}
      tabs={<MonitorTabs current="overview" />}
    >
      {notBuilt(query.error) ? (
        <EmptyState title={t("notBuilt.title")}>{t("notBuilt.body")}</EmptyState>
      ) : (
        <DataState query={query}>{(monitor) => <Overview monitor={monitor} />}</DataState>
      )}
    </PageBody>
  );
}
