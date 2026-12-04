import type { Schemas } from "@axiom/api";
import { can, useSession } from "@axiom/app";
import { Button, Cluster, Loading, Sparkline, Stack, Text, useFormat } from "@axiom/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { usageStatisticsQuery } from "../queries";
import { dailySeries, daysLeft, monthWindow } from "./keys-trend";
import "../locales/lazy/keys";

type Key = Schemas["Key"];

// What a key's detail says about its spending as the board's drawer draws it: the month's spending as a sparkline, how
// long what is left of its limit lasts at the recent pace, and the usage and the logs filtered to the key. All of it is
// read from the usage statistics (`calls.view`) and from the key itself; a management key calls no model and has none.
export function KeyUsage({ apiKey }: { apiKey: Key }) {
  const { t } = useTranslation();
  const format = useFormat();
  const allowed = can(useSession(), "calls.view");
  // The window is fixed when the dialog opens: the statistics are whole hours, and the dialog is short-lived.
  const [now] = useState(Date.now);
  const stats = useQuery(usageStatisticsQuery({ ...monthWindow(now), key_id: apiKey.id, granularity: "day" }, allowed));
  if (!allowed) {
    return (
      <Text size="sm" tone="faint">
        {t("keys.detail.noPermission")}
      </Text>
    );
  }
  const series = dailySeries(stats.data?.buckets, now);
  const days = daysLeft(apiKey, now);
  return (
    <Stack gap={8}>
      <Cluster justify="between">
        <Text medium>{t("keys.detail.month")}</Text>
        {stats.isSuccess && series.currency ? (
          <Text size="sm" tone="muted" numeric>
            {t("keys.detail.monthTotal", {
              amount: format.money({ amount: String(Math.round(series.total)), currency: series.currency }),
            })}
          </Text>
        ) : null}
      </Cluster>
      {stats.isError ? (
        <Text size="sm" tone="bad">
          {t("keys.detail.monthFailed")}
        </Text>
      ) : (
        <Loading
          pending={stats.isPending}
          skeleton={<Sparkline values={[0, 0]} width={320} height={40} label={t("keys.detail.monthLabel")} />}
        >
          {() => <Sparkline values={series.values} width={320} height={40} label={t("keys.detail.monthLabel")} />}
        </Loading>
      )}
      {stats.isSuccess && series.total === 0 ? (
        <Text size="sm" tone="faint">
          {t("keys.detail.monthEmpty")}
        </Text>
      ) : null}
      {days === undefined ? null : (
        <Text size="sm" tone={days < 7 ? "warn" : "muted"}>
          {days < 1 ? t("keys.detail.runwayToday") : t("keys.detail.runway", { count: Math.round(days) })}
        </Text>
      )}
      <Links keyId={apiKey.id} />
    </Stack>
  );
}

// The usage and the logs, each narrowed to the key.
function Links({ keyId }: { keyId: string }) {
  const { t } = useTranslation();
  return (
    <Cluster>
      <Button size="sm" asChild>
        <Link to="/usage" search={usageOf(keyId)}>
          {t("keys.detail.viewUsage")}
        </Link>
      </Button>
      <Button size="sm" asChild>
        <Link to="/calls" search={callsOf(keyId)}>
          {t("keys.detail.viewLogs")}
        </Link>
      </Button>
    </Cluster>
  );
}

// The two pages' addresses narrowed to the key: the router's search is the pages' whole set of fields, each left unset.
const usageOf = (keyId: string) => ({
  range: undefined,
  since: undefined,
  until: undefined,
  granularity: undefined,
  metric: undefined,
  group_by: undefined,
  currency: undefined,
  model: undefined,
  key_id: keyId,
  workspace_id: undefined,
});

const callsOf = (keyId: string) => ({
  since: undefined,
  until: undefined,
  preset: undefined,
  model: undefined,
  client_app: undefined,
  key_id: keyId,
  workspace_id: undefined,
  status: undefined,
  fell_back: undefined,
  request_id: undefined,
  group_by: undefined,
  tab: undefined,
  call: undefined,
});
